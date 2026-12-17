/**
 * Skaffold config reader — VS Code wiring for skaffoldPure.ts.
 *
 * Discovery: skaffold.yaml or skaffold.yml beside the open
 * file, walking up folder by folder to the workspace root
 * (the open file itself counts when it is one of those
 * names; its editor text is used so unsaved changes count).
 * With no file open, the workspace root is checked. The
 * file is read with a 1 MB cap, refused honestly by name
 * when over it. Read-only and offline: skaffold is never
 * run, nothing is built or deployed, and no cluster is
 * contacted. Only the skaffold file itself is opened —
 * manifests, charts and dockerfiles are named, never read.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  SKAFFOLD_FILE_NAMES,
  SKAFFOLD_MAX_BYTES,
  formatExplainSkaffold,
  formatSkaffoldArtifacts,
  formatSkaffoldNoWorkspace,
  formatSkaffoldProfiles,
  formatNoSkaffold,
  parseSkaffold,
} from './skaffoldPure';
import type {
  SkaffoldFileData,
  SkaffoldLanguage,
} from './skaffoldPure';

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function dirName(path: string): string {
  const flat = path.replace(/\\/g, '/');
  const cut = flat.lastIndexOf('/');
  return cut <= 0 ? '/' : flat.slice(0, cut);
}

function parentDir(path: string): string {
  const flat = path.replace(/\\/g, '/').replace(/\/$/, '');
  const cut = flat.lastIndexOf('/');
  return cut <= 0 ? '/' : flat.slice(0, cut);
}

/** Path label for speech: workspace-relative when inside it. */
function pathLabel(filePath: string): string {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (folder) {
    const root = folder.uri.fsPath.replace(/\\/g, '/').replace(/\/$/, '');
    const flat = filePath.replace(/\\/g, '/');
    if (flat.startsWith(root + '/')) {
      return flat.slice(root.length + 1);
    }
  }
  return `${baseName(dirName(filePath))}/${baseName(filePath)}`;
}

/** Folder label for speech: workspace-relative when inside it. */
function folderLabel(dirPath: string): string {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (folder) {
    const root = folder.uri.fsPath.replace(/\\/g, '/').replace(/\/$/, '');
    const flat = dirPath.replace(/\\/g, '/');
    if (flat === root) {
      return baseName(root) || 'the workspace root';
    }
    if (flat.startsWith(root + '/')) {
      return flat.slice(root.length + 1);
    }
  }
  return baseName(dirPath) || dirPath;
}

type ReadResult =
  | { status: 'ok'; text: string }
  | { status: 'missing' }
  | { status: 'too-large' };

async function readCapped(uri: vscode.Uri): Promise<ReadResult> {
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.type & vscode.FileType.Directory) {
      return { status: 'missing' };
    }
    if (stat.size > SKAFFOLD_MAX_BYTES) {
      return { status: 'too-large' };
    }
  } catch {
    return { status: 'missing' };
  }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    if (bytes.byteLength > SKAFFOLD_MAX_BYTES) {
      return { status: 'too-large' };
    }
    return { status: 'ok', text: Buffer.from(bytes).toString('utf8') };
  } catch {
    return { status: 'missing' };
  }
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    return !(stat.type & vscode.FileType.Directory);
  } catch {
    return false;
  }
}

/**
 * Find the skaffold file: beside the open file, walking up
 * to the workspace root (or, outside a workspace, up to 20
 * folders). In each folder skaffold.yaml is tried before
 * skaffold.yml. Undefined when there is nowhere to look or
 * no skaffold file on the way up.
 */
async function findSkaffoldFile(
  startDir: string,
  workspaceRoot: string | undefined,
): Promise<string | undefined> {
  let dir = startDir.replace(/\\/g, '/').replace(/\/$/, '') || '/';
  const root = workspaceRoot
    ?.replace(/\\/g, '/')
    .replace(/\/$/, '');
  const insideWorkspace =
    root !== undefined && (dir === root || dir.startsWith(root + '/'));
  for (let depth = 0; depth < 20; depth++) {
    for (const name of SKAFFOLD_FILE_NAMES) {
      if (
        await exists(vscode.Uri.joinPath(vscode.Uri.file(dir), name))
      ) {
        return `${dir}/${name}`;
      }
    }
    if (insideWorkspace && dir === root) {
      return undefined;
    }
    const parent = parentDir(dir);
    if (parent === dir) {
      return undefined;
    }
    dir = parent;
  }
  return undefined;
}

interface Loaded {
  label: string;
  data: SkaffoldFileData;
}

async function loadSkaffold(
  speak: SpeakFn,
  language: SkaffoldLanguage,
): Promise<Loaded | undefined> {
  const editor = vscode.window.activeTextEditor;
  const workspaceRoot =
    vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  let startDir: string | undefined;
  let activePath: string | undefined;
  let activeText: string | undefined;
  if (editor && editor.document.uri.scheme === 'file') {
    activePath = editor.document.uri.fsPath.replace(/\\/g, '/');
    startDir = dirName(activePath);
    activeText = editor.document.getText();
  } else {
    startDir = workspaceRoot;
  }
  if (!startDir) {
    await speak(formatSkaffoldNoWorkspace(language));
    return undefined;
  }
  // The open file itself counts when it is a skaffold file,
  // even before it exists on disk; its editor text is used
  // so unsaved changes count.
  const activeIsSkaffold =
    activePath !== undefined &&
    (SKAFFOLD_FILE_NAMES as readonly string[]).includes(
      baseName(activePath),
    );
  const filePath = activeIsSkaffold
    ? activePath
    : await findSkaffoldFile(startDir, workspaceRoot);
  if (!filePath) {
    await speak(formatNoSkaffold(folderLabel(startDir), language));
    return undefined;
  }
  const label = pathLabel(filePath);
  const file: ReadResult =
    activeText !== undefined && activePath === filePath
      ? Buffer.byteLength(activeText, 'utf8') > SKAFFOLD_MAX_BYTES
        ? { status: 'too-large' }
        : { status: 'ok', text: activeText }
      : await readCapped(vscode.Uri.file(filePath));
  if (file.status === 'too-large') {
    return { label, data: { problem: 'too-large' } };
  }
  if (file.status !== 'ok') {
    return { label, data: { problem: 'malformed' } };
  }
  const configs = parseSkaffold(file.text);
  return {
    label,
    data: configs ? { configs } : { problem: 'malformed' },
  };
}

export async function explainSkaffoldConfig(
  speak: SpeakFn,
  language: SkaffoldLanguage = 'en',
): Promise<void> {
  const loaded = await loadSkaffold(speak, language);
  if (loaded) {
    await speak(
      formatExplainSkaffold(loaded.data, loaded.label, language),
    );
  }
}

export async function skaffoldArtifacts(
  speak: SpeakFn,
  language: SkaffoldLanguage = 'en',
): Promise<void> {
  const loaded = await loadSkaffold(speak, language);
  if (loaded) {
    await speak(
      formatSkaffoldArtifacts(loaded.data, loaded.label, language),
    );
  }
}

export async function skaffoldProfiles(
  speak: SpeakFn,
  language: SkaffoldLanguage = 'en',
): Promise<void> {
  const loaded = await loadSkaffold(speak, language);
  if (loaded) {
    await speak(
      formatSkaffoldProfiles(loaded.data, loaded.label, language),
    );
  }
}
