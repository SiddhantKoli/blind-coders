/**
 * Voice file explorer — VS Code handlers.
 *
 * Listing, recent files and fuzzy open-by-name act at once (they
 * change nothing on disk). Create, rename and delete never do: each
 * one resolves the exact workspace-relative path, reads it back, and
 * registers a pending confirmation — only a spoken yes (in English
 * or Hindi) acts, and the confirm handler re-checks the disk first,
 * so a stale yes can never create over, rename over, or delete a
 * file that changed since the proposal. Deletes go to the trash /
 * recycle bin, never permanent, and folders are never deleted by
 * voice. All matching, path-safety and spoken formatting logic is
 * pure and lives in fileExplorer.ts.
 *
 * Recent files persist in workspaceState (per workspace, survives
 * restarts), passed in by extension.ts through IntentHooks — the
 * same store bookmarks use. Every handler ends with a spoken
 * confirmation or a clear spoken reason, and none throws.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  RECENT_FILES_STATE_KEY,
  baseNameOf,
  formatAmbiguousFiles,
  formatEntryList,
  formatRecentFiles,
  isProtectedPath,
  parentPathOf,
  resolveFileMatch,
  sanitizeRecentFiles,
  upsertRecentFile,
} from './fileExplorer';
import type { FileEntry, RecentFile } from './fileExplorer';

/**
 * The slice of vscode.Memento recent files need. extension.ts passes
 * context.workspaceState; tests pass a fake.
 */
export interface FileExplorerStore {
  get(key: string): unknown;
  update(key: string, value: unknown): PromiseLike<void>;
}

const NO_WORKSPACE =
  'No project folder is open. Open a folder first, then ask me to list its files.';

/** Cap on files considered for fuzzy matching in a huge workspace. */
const MAX_ENUMERATED_FILES = 2000;

/**
 * The workspace folder voice file commands act on: the one holding
 * the active file, else the first folder. Multi-root workspaces are
 * named in the spoken answer when it matters (the root listing).
 */
function workspaceRoot(): vscode.WorkspaceFolder | undefined {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return undefined;
  }
  const active = vscode.window.activeTextEditor?.document.uri;
  if (active && active.scheme === 'file') {
    const containing = folders.find(
      (folder) =>
        active.fsPath === folder.uri.fsPath ||
        active.fsPath.startsWith(`${folder.uri.fsPath}/`) ||
        active.fsPath.startsWith(`${folder.uri.fsPath}\\`),
    );
    if (containing) {
      return containing;
    }
  }
  return folders[0];
}

/** Workspace-relative label ("src/auth.js") for a URI inside `root`. */
function relativeLabel(uri: vscode.Uri, root: vscode.Uri): string {
  const fsPath = uri.fsPath.replace(/\\/g, '/');
  const rootPath = root.fsPath.replace(/\\/g, '/').replace(/\/$/, '');
  if (fsPath === rootPath) {
    return '';
  }
  if (fsPath.startsWith(`${rootPath}/`)) {
    return fsPath.slice(rootPath.length + 1);
  }
  try {
    const relative = vscode.workspace.asRelativePath(uri, false);
    if (relative && !relative.startsWith('..')) {
      return relative.replace(/\\/g, '/');
    }
  } catch {
    // Fall through to the base name.
  }
  return baseNameOf(fsPath);
}

function uriForRelative(root: vscode.Uri, relativePath: string): vscode.Uri {
  return relativePath
    ? vscode.Uri.joinPath(root, ...relativePath.split('/'))
    : root;
}

async function statKind(
  uri: vscode.Uri,
): Promise<'file' | 'folder' | 'link' | undefined> {
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.type & vscode.FileType.Directory) {
      return 'folder';
    }
    if (stat.type & vscode.FileType.SymbolicLink) {
      return 'link';
    }
    return 'file';
  } catch {
    return undefined;
  }
}

/**
 * Every file in the workspace (relative paths), for fuzzy matching.
 * node_modules and .git are excluded — opening a dependency's file
 * by a fuzzy name is never what was meant, and their thousands of
 * files would drown the real matches.
 */
async function enumerateWorkspaceFiles(
  root: vscode.Uri,
): Promise<string[]> {
  const uris = await vscode.workspace.findFiles(
    '**/*',
    '**/{node_modules,.git}/**',
    MAX_ENUMERATED_FILES,
  );
  const paths = new Set<string>();
  for (const uri of uris) {
    const label = relativeLabel(uri, root);
    if (label && !label.startsWith('..') && !isProtectedPath(label)) {
      paths.add(label);
    }
  }
  return [...paths].sort();
}

/**
 * Every folder in the workspace up to a few levels deep (relative
 * paths), including empty ones findFiles cannot see. Bounded so a
 * huge tree cannot stall a voice command.
 */
async function enumerateWorkspaceFolders(
  root: vscode.Uri,
): Promise<string[]> {
  const folders: string[] = [];
  const queue: { relativePath: string; depth: number }[] = [
    { relativePath: '', depth: 0 },
  ];
  let visited = 0;
  while (queue.length > 0 && visited < 1000) {
    const current = queue.shift()!;
    visited++;
    let entries: [string, vscode.FileType][];
    try {
      entries = await vscode.workspace.fs.readDirectory(
        uriForRelative(root, current.relativePath),
      );
    } catch {
      continue;
    }
    for (const [name, type] of entries) {
      if (!(type & vscode.FileType.Directory)) {
        continue;
      }
      if (name === '.git' || name === 'node_modules') {
        continue;
      }
      const relativePath = current.relativePath
        ? `${current.relativePath}/${name}`
        : name;
      folders.push(relativePath);
      if (current.depth < 4) {
        queue.push({ relativePath, depth: current.depth + 1 });
      }
    }
  }
  return folders.sort();
}

function loadRecent(store: FileExplorerStore | undefined): RecentFile[] {
  if (!store) {
    return [];
  }
  try {
    return sanitizeRecentFiles(store.get(RECENT_FILES_STATE_KEY));
  } catch {
    return [];
  }
}

async function saveRecent(
  store: FileExplorerStore | undefined,
  recent: RecentFile[],
): Promise<void> {
  if (!store) {
    return;
  }
  try {
    await store.update(RECENT_FILES_STATE_KEY, recent);
  } catch {
    // Recent files are a convenience; a storage failure must never
    // break opening the file the user asked for.
  }
}

/**
 * Remember a file as most-recently opened. Called by the open
 * handlers and by extension.ts whenever the active editor changes,
 * so files opened by mouse or palette are recent too. Only real
 * files inside the workspace are remembered.
 */
export async function recordRecentFile(
  uri: vscode.Uri,
  store: FileExplorerStore | undefined,
): Promise<void> {
  if (!store || uri.scheme !== 'file') {
    return;
  }
  const root = workspaceRoot();
  if (!root) {
    return;
  }
  const label = relativeLabel(uri, root.uri);
  if (!label || label.startsWith('..') || isProtectedPath(label)) {
    return;
  }
  await saveRecent(
    store,
    upsertRecentFile(loadRecent(store), {
      uri: uri.toString(),
      label,
      at: Date.now(),
    }),
  );
}

/**
 * Recent files with vanished ones pruned (and the pruned list
 * persisted, so the spoken list never names a deleted file twice).
 * Without a store, falls back to the currently open documents.
 */
async function currentRecentFiles(
  store: FileExplorerStore | undefined,
): Promise<RecentFile[]> {
  if (!store) {
    const root = workspaceRoot();
    return vscode.workspace.textDocuments
      .filter((doc) => doc.uri.scheme === 'file')
      .map((doc, index) => ({
        uri: doc.uri.toString(),
        label: root
          ? relativeLabel(doc.uri, root.uri)
          : baseNameOf(doc.fileName),
        at: Date.now() - index,
      }));
  }
  const recent = loadRecent(store);
  const alive: RecentFile[] = [];
  for (const entry of recent) {
    let uri: vscode.Uri;
    try {
      uri = vscode.Uri.parse(entry.uri);
    } catch {
      continue;
    }
    const kind = await statKind(uri);
    if (kind === 'file' || kind === 'link') {
      alive.push(entry);
    }
  }
  if (alive.length !== recent.length) {
    await saveRecent(store, alive);
  }
  return alive;
}

/** "recent files" — speak the remembered list, most recent first. */
export async function listRecentFiles(
  speak: SpeakFn,
  store: FileExplorerStore | undefined,
): Promise<void> {
  await speak(formatRecentFiles(await currentRecentFiles(store)));
}

/** Open a resolved relative path, remember it, and say so. */
async function openRelativePath(
  root: vscode.Uri,
  relativePath: string,
  speak: SpeakFn,
  store: FileExplorerStore | undefined,
): Promise<boolean> {
  const uri = uriForRelative(root, relativePath);
  let doc: vscode.TextDocument;
  try {
    doc = await vscode.workspace.openTextDocument(uri);
  } catch {
    await speak(
      `I could not open ${relativePath}. It may have moved or been deleted. Say list files to hear what is here.`,
    );
    return false;
  }
  await vscode.window.showTextDocument(doc);
  await recordRecentFile(uri, store);
  await speak(`Opened ${relativePath}.`);
  return true;
}

/**
 * "open file <name>" — fuzzy open. The spoken name is matched
 * against every workspace file (exact stem first, then prefix,
 * substring, partial-name and typo matches); near-equal matches are
 * read back as candidates instead of guessed, because opening the
 * wrong file silently is how edits land in the wrong place.
 */
export async function openFileByFuzzyName(
  query: string,
  speak: SpeakFn,
  store: FileExplorerStore | undefined,
): Promise<void> {
  const trimmed = query.trim();
  if (!trimmed) {
    await speak('Which file? Say open file, then a name.');
    return;
  }
  const root = workspaceRoot();
  if (!root) {
    await speak(NO_WORKSPACE);
    return;
  }
  const paths = await enumerateWorkspaceFiles(root.uri);
  if (paths.length === 0) {
    await speak('This project has no files I can open yet.');
    return;
  }
  const resolution = resolveFileMatch(trimmed, paths);
  if (resolution.kind === 'ambiguous') {
    await speak(formatAmbiguousFiles(trimmed, resolution.candidates));
    return;
  }
  if (resolution.kind === 'missing') {
    await speak(
      resolution.suggestion
        ? `No file matching "${trimmed}". The closest is ${resolution.suggestion}. Say open file ${baseNameOf(resolution.suggestion)} if that is the one, or list files to hear them all.`
        : `No file matching "${trimmed}" found. Say list files to hear what is here.`,
    );
    return;
  }
  await openRelativePath(root.uri, resolution.path, speak, store);
}

/** "open most recent file" — the last file opened before this one. */
export async function openRecentFile(
  speak: SpeakFn,
  store: FileExplorerStore | undefined,
): Promise<void> {
  const root = workspaceRoot();
  if (!root) {
    await speak(NO_WORKSPACE);
    return;
  }
  const recent = await currentRecentFiles(store);
  if (recent.length === 0) {
    await speak(formatRecentFiles(recent));
    return;
  }
  const activeUri =
    vscode.window.activeTextEditor?.document.uri.toString();
  const target = recent.find((entry) => entry.uri !== activeUri);
  if (!target) {
    await speak(
      `${recent[0].label} is the only recent file, and it is already open.`,
    );
    return;
  }
  await openRelativePath(root.uri, target.label, speak, store);
}

/**
 * Resolve a spoken folder name to a relative folder path ('' is the
 * project root). Exact paths win; otherwise fuzzy matching over the
 * folder list, with ambiguity spoken rather than guessed. Returns
 * undefined after speaking the reason.
 */
async function resolveFolder(
  root: vscode.Uri,
  spoken: string,
  speak: SpeakFn,
): Promise<string | undefined> {
  const wanted = spoken.trim().replace(/\\/g, '/').replace(/\/$/, '');
  if (
    !wanted ||
    wanted === 'root' ||
    wanted === 'project root' ||
    wanted === 'the project root'
  ) {
    return '';
  }
  if (isProtectedPath(wanted)) {
    await speak(
      'I will not list inside .git or node_modules by voice. Say list files for the project root.',
    );
    return undefined;
  }
  if ((await statKind(uriForRelative(root, wanted))) === 'folder') {
    return wanted;
  }
  const folders = await enumerateWorkspaceFolders(root);
  const resolution = resolveFileMatch(wanted, folders);
  if (resolution.kind === 'found') {
    return resolution.path;
  }
  if (resolution.kind === 'ambiguous') {
    const names = resolution.candidates
      .map((candidate) => candidate.path)
      .join(', ');
    await speak(
      `More than one folder matches "${wanted}": ${names}. Say list files in, then the fuller folder name.`,
    );
    return undefined;
  }
  await speak(
    `No folder matching "${wanted}" found. Say list folders to hear the folders here.`,
  );
  return undefined;
}

/**
 * "list files" / "list folders" / "list files in src" / "list files
 * here" — one folder level at a time, counts first, folders before
 * files, capped with an honest remainder. .git and node_modules are
 * skipped and the skip is announced, never silent.
 */
export async function listEntries(
  speak: SpeakFn,
  options: {
    folder?: string;
    here?: boolean;
    only?: 'files' | 'folders';
  } = {},
): Promise<void> {
  const root = workspaceRoot();
  if (!root) {
    await speak(NO_WORKSPACE);
    return;
  }
  let relativeFolder = '';
  let prefix = '';
  if (options.here) {
    const active = vscode.window.activeTextEditor?.document;
    if (active && active.uri.scheme === 'file') {
      relativeFolder = parentPathOf(relativeLabel(active.uri, root.uri));
    } else {
      prefix = 'No file is open, so here is the project root. ';
    }
  } else if (options.folder) {
    const resolved = await resolveFolder(root.uri, options.folder, speak);
    if (resolved === undefined) {
      return;
    }
    relativeFolder = resolved;
  }
  let rawEntries: [string, vscode.FileType][];
  try {
    rawEntries = await vscode.workspace.fs.readDirectory(
      uriForRelative(root.uri, relativeFolder),
    );
  } catch {
    await speak(
      `I could not read ${relativeFolder || 'the project root'}. It may have moved. Say list files for the project root.`,
    );
    return;
  }
  const entries: FileEntry[] = [];
  const skipped: string[] = [];
  for (const [name, type] of rawEntries) {
    if (name === '.git' || name === 'node_modules') {
      skipped.push(name);
      continue;
    }
    entries.push({
      name,
      relativePath: relativeFolder ? `${relativeFolder}/${name}` : name,
      kind:
        type & vscode.FileType.Directory
          ? 'folder'
          : type & vscode.FileType.SymbolicLink
            ? 'link'
            : 'file',
    });
  }
  const folderLabel = relativeFolder || 'the project root';
  await speak(
    prefix +
      formatEntryList({
        folderLabel,
        entries,
        only: options.only,
        skipped,
      }),
  );
}

// Re-exported for the create/rename/delete handlers below, so the
// pending-confirmation registry has one owner in this module.
