/**
  * Voice editing handlers: refactor, find/replace, and selection.
  *
  * Everything here goes through real VS Code APIs — the rename provider,
  * the refactor code-action provider, workspace text search, and the
  * editor's own edit/selection APIs — and nothing is reported as done
  * unless the edit actually applied. No network, no LLM, no API key.
  *
  * Workspace replace is a two-step flow on purpose: the first command
  * only searches and asks aloud, and nothing changes until the user says
  * "confirm replace". A pending replace is forgotten as soon as it is
  * applied or cancelled, or when a new one is started.
  */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import { toCamelCase, toSnakeCase } from './codegen';
import {
  describeMatchLines,
  findOccurrencesInLines,
  type TextMatch,
} from './editUtils';
import {
  edgeMatch,
  formatMatchCount,
  formatMatchStep,
  formatReplacePreview,
  isPreviewExpired,
  matchFingerprint,
  sortMatches,
  stepMatch,
  validateReplace,
  SEARCH_MATCH_LIMIT,
  type SearchMatch,
  type SearchScope,
} from './searchPure';
import { clearPendingConfirm, setPendingConfirm } from './pendingConfirm';

const MAX_SPOKEN_FILES = 5;

function fileNameOf(uri: vscode.Uri): string {
  return uri.fsPath.split(/[\\/]/).pop() ?? uri.fsPath;
}

function activeEditorOrSpeak(
  speak: SpeakFn,
): Promise<vscode.TextEditor | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    void speak('No file is open.');
    return Promise.resolve(undefined);
  }
  return Promise.resolve(editor);
}

/** The identifier under the cursor, if the cursor is on one. */
function wordAtCursor(
  editor: vscode.TextEditor,
): string | undefined {
  const range = editor.document.getWordRangeAtPosition(
    editor.selection.active,
  );
  return range ? editor.document.getText(range) : undefined;
}

// --- Rename ---------------------------------------------------------------

/**
  * Rename the symbol under the cursor via the language server's rename
  * provider. When `expectedOldName` is given ("rename login to signin")
  * the cursor must actually be on that symbol, so a stray cursor never
  * renames the wrong thing. Success is only reported when the returned
  * edit applied.
  */
export async function renameSymbol(
  newName: string,
  speak: SpeakFn,
  expectedOldName?: string,
): Promise<void> {
  const editor = await activeEditorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const trimmed = newName.trim();
  if (!trimmed) {
    await speak('Rename to what? Say a new name.');
    return;
  }
  // Spoken names arrive as words ("sign in") — turn them into a real
  // identifier in the file's convention before asking the provider.
  const languageId = (editor.document as { languageId?: string }).languageId;
  const identifier =
    languageId === 'python' ? toSnakeCase(trimmed) : toCamelCase(trimmed);
  if (!identifier) {
    await speak(`I could not turn ${trimmed} into a name.`);
    return;
  }
  const oldName = wordAtCursor(editor);
  if (!oldName) {
    await speak('Put the cursor on the name to rename first.');
    return;
  }
  if (
    expectedOldName &&
    oldName.toLowerCase() !== expectedOldName.toLowerCase()
  ) {
    await speak(
      `The cursor is on ${oldName}, not ${expectedOldName}. Move the cursor to ${expectedOldName} first.`,
    );
    return;
  }
  if (oldName === identifier) {
    await speak(`That is already called ${identifier}.`);
    return;
  }
  const edit = await vscode.commands.executeCommand<
    vscode.WorkspaceEdit | undefined
  >(
    'vscode.executeDocumentRenameProvider',
    editor.document.uri,
    editor.selection.active,
    identifier,
  );
  if (!edit || edit.size === 0) {
    await speak(
      `Could not rename ${oldName} — the language server does not offer rename here.`,
    );
    return;
  }
  const applied = await vscode.workspace.applyEdit(edit);
  if (applied) {
    await speak(`Renamed ${oldName} to ${identifier}.`);
  } else {
    await speak(`Rename failed — the edit could not be applied.`);
  }
}

// --- Extract function -----------------------------------------------------

interface CodeActionLike {
  title: string;
  kind?: vscode.CodeActionKind;
  edit?: vscode.WorkspaceEdit;
  command?: vscode.Command;
}

function isExtractAction(
  action: vscode.CodeAction | vscode.Command,
): action is CodeActionLike {
  if (!action || typeof action !== 'object') {
    return false;
  }
  const kind = (action as CodeActionLike).kind?.value;
  return typeof kind === 'string' && kind.startsWith('refactor.extract');
}

/**
  * Extract the current selection into a function via the language
  * server's refactor code actions. When the server offers nothing, says
  * so instead of pretending. `name` is only a hint for the follow-up
  * message — the server picks the new function's name.
  */
export async function extractFunction(
  speak: SpeakFn,
  name?: string,
): Promise<void> {
  const editor = await activeEditorOrSpeak(speak);
  if (!editor) {
    return;
  }
  if (editor.selection.isEmpty) {
    await speak('Select the code to extract first, then say extract function.');
    return;
  }
  const actions = await vscode.commands.executeCommand<
    (vscode.CodeAction | vscode.Command)[] | undefined
  >(
    'vscode.executeCodeActionProvider',
    editor.document.uri,
    editor.selection,
    vscode.CodeActionKind.RefactorExtract.value,
  );
  const extract = (actions ?? []).find(isExtractAction);
  if (!extract) {
    await speak(
      'No extract action is available here — the language server does not offer it for this selection.',
    );
    return;
  }
  let applied = false;
  if (extract.edit) {
    applied = await vscode.workspace.applyEdit(extract.edit);
  } else if (extract.command) {
    await vscode.commands.executeCommand(
      extract.command.command,
      ...(extract.command.arguments ?? []),
    );
    // A command performs its own edit; there is no boolean to check,
    // so report what ran rather than claiming a verified edit.
    await speak(
      `Ran ${extract.title}.` +
        (name
          ? ` To name it ${name}, put the cursor on the new function name and say rename this to ${name}.`
          : ''),
    );
    return;
  }
  if (applied) {
    await speak(
      'Extracted into a function.' +
        (name
          ? ` To name it ${name}, put the cursor on the new function name and say rename this to ${name}.`
          : ''),
    );
  } else {
    await speak('Extract failed — the edit could not be applied.');
  }
}

// --- Find / count / walk matches -------------------------------------------

/** A match plus the document it lives in, for opening and editing. */
interface LocatedMatch extends SearchMatch {
  uri: vscode.Uri;
}

interface ScanResult {
  matches: LocatedMatch[];
  /** Files that contain at least one match. */
  fileCount: number;
  /** True when the scan stopped early; counts are then a floor. */
  truncated: boolean;
  /** Document version per fileKey at scan time (stale-preview check). */
  versions: Map<string, number>;
}

function relativeName(uri: vscode.Uri): string {
  try {
    return vscode.workspace.asRelativePath(uri, false) || fileNameOf(uri);
  } catch {
    return fileNameOf(uri);
  }
}

function scanDocument(
  doc: vscode.TextDocument,
  query: string,
): LocatedMatch[] {
  const lines: string[] = [];
  for (let i = 0; i < doc.lineCount; i++) {
    lines.push(doc.lineAt(i).text);
  }
  return findOccurrencesInLines(lines, query).map((m) => ({
    uri: doc.uri,
    file: relativeName(doc.uri),
    fileKey: doc.uri.fsPath,
    line: m.line,
    character: m.character,
    length: m.length,
    lineText: lines[m.line],
  }));
}

const WORKSPACE_SEARCH_MAX_FILES = 300;
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.webp', '.bmp', '.svg',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.pdf', '.zip', '.tar', '.gz', '.exe', '.dll', '.so', '.dylib',
  '.mp3', '.wav', '.ogg', '.mp4', '.mov', '.wasm', '.map',
]);

/**
 * Workspace search without the (untyped in this SDK) findTextInFiles
 * API: list text files in path order (so match walking is stable),
 * open each one, and scan it with the same case-insensitive literal
 * matcher the file search uses. Binary files are skipped by
 * extension, unreadable files are skipped silently. The scan stops
 * at SEARCH_MATCH_LIMIT matches or WORKSPACE_SEARCH_MAX_FILES files
 * and says so via `truncated` — a count past the cap is spoken as
 * "at least", and a replace past the cap is refused, never
 * partially applied.
 */
async function scanWorkspace(query: string): Promise<ScanResult> {
  const files = await vscode.workspace.findFiles(
    '**/*',
    '{**/node_modules/**,**/.git/**,**/out/**,**/dist/**,**/build/**}',
    WORKSPACE_SEARCH_MAX_FILES,
  );
  const ordered = [...files].sort((a, b) =>
    a.fsPath.localeCompare(b.fsPath),
  );
  const matches: LocatedMatch[] = [];
  const versions = new Map<string, number>();
  const filesWithMatches = new Set<string>();
  let truncated = ordered.length >= WORKSPACE_SEARCH_MAX_FILES;
  for (const uri of ordered) {
    if (matches.length >= SEARCH_MATCH_LIMIT) {
      truncated = true;
      break;
    }
    const ext = uri.fsPath.slice(uri.fsPath.lastIndexOf('.')).toLowerCase();
    if (BINARY_EXTENSIONS.has(ext)) {
      continue;
    }
    // Prefer the live document when the file is open, so unsaved
    // edits are searched (and previewed) as they really are.
    const open = vscode.workspace.textDocuments?.find(
      (d) => d.uri.fsPath === uri.fsPath,
    );
    let doc: vscode.TextDocument;
    try {
      doc = open ?? (await vscode.workspace.openTextDocument(uri));
    } catch {
      continue;
    }
    const found = scanDocument(doc, query);
    if (found.length === 0) {
      continue;
    }
    filesWithMatches.add(uri.fsPath);
    versions.set(uri.fsPath, doc.version);
    for (const match of found) {
      if (matches.length >= SEARCH_MATCH_LIMIT) {
        truncated = true;
        break;
      }
      matches.push(match);
    }
  }
  return {
    matches: sortMatches(matches) as LocatedMatch[],
    fileCount: filesWithMatches.size,
    truncated,
    versions,
  };
}

async function scanScope(
  query: string,
  scope: SearchScope,
  speak: SpeakFn,
): Promise<ScanResult | undefined> {
  if (scope === 'workspace') {
    return scanWorkspace(query);
  }
  const editor = await activeEditorOrSpeak(speak);
  if (!editor) {
    return undefined;
  }
  const all = scanDocument(editor.document, query);
  const matches = all.slice(0, SEARCH_MATCH_LIMIT);
  return {
    matches,
    fileCount: matches.length > 0 ? 1 : 0,
    truncated: all.length > SEARCH_MATCH_LIMIT,
    versions: new Map([
      [editor.document.uri.fsPath, editor.document.version],
    ]),
  };
}

/** The remembered search "next match" / "how many matches" refer to. */
interface LastSearch {
  text: string;
  scope: SearchScope;
  /** Index last landed on, to disambiguate same-position matches. */
  index?: number;
}

let lastSearch: LastSearch | undefined;

/** Select a match in its editor (opening the file when needed). */
async function landOnMatch(match: LocatedMatch): Promise<void> {
  const active = vscode.window.activeTextEditor;
  let editor: vscode.TextEditor;
  if (!active || active.document.uri.fsPath !== match.uri.fsPath) {
    const doc = await vscode.workspace.openTextDocument(match.uri);
    editor = await vscode.window.showTextDocument(doc);
  } else {
    editor = active;
  }
  const start = new vscode.Position(match.line, match.character);
  const end = new vscode.Position(match.line, match.character + match.length);
  // Reversed selection: the match is selected, but the cursor
  // (active end) sits at its start, so "next match" steps past it
  // and "previous match" steps before it — never back onto itself.
  editor.selection = new vscode.Selection(end, start);
  editor.revealRange(new vscode.Range(start, end));
}

/**
 * "find all <text>" / "find <text>": in the current file or across
 * the workspace. Speaks the count and places, lands on the first
 * match at or after the cursor (file scope), and remembers the
 * search so "next match" keeps walking it.
 */
export async function findAll(
  text: string,
  scope: SearchScope,
  speak: SpeakFn,
): Promise<void> {
  const query = text.trim();
  if (!query) {
    await speak('Find what? Say the text to find.');
    return;
  }
  const editor = vscode.window.activeTextEditor;
  const scan = await scanScope(query, scope, speak);
  if (!scan) {
    return;
  }
  lastSearch = { text: query, scope };
  if (scan.matches.length === 0) {
    await speak(formatMatchCount({ query, scope, count: 0 }));
    return;
  }
  if (scope === 'file') {
    const cursor = editor?.selection.active;
    let index = scan.matches.findIndex(
      (m) =>
        !cursor ||
        m.line > cursor.line ||
        (m.line === cursor.line &&
          m.character + m.length > cursor.character),
    );
    if (index === -1) {
      index = 0;
    }
    lastSearch.index = index;
    await landOnMatch(scan.matches[index]);
    const noun = scan.matches.length === 1 ? 'match' : 'matches';
    await speak(
      `${scan.matches.length} ${noun} for ${query} in this file: ` +
        `${describeMatchLines(scan.matches)}. ` +
        formatMatchStep(
          {
            match: scan.matches[index],
            index,
            total: scan.matches.length,
            wrapped: false,
          },
          0,
          query,
        ),
    );
    return;
  }
  const perFile = new Map<string, number>();
  for (const match of scan.matches) {
    const name = match.file ?? '';
    perFile.set(name, (perFile.get(name) ?? 0) + 1);
  }
  const files = [...perFile.entries()]
    .slice(0, MAX_SPOKEN_FILES)
    .map(([name, count]) => `${name} (${count})`)
    .join(', ');
  const extra = perFile.size - MAX_SPOKEN_FILES;
  const atLeast = scan.truncated ? 'at least ' : '';
  const noun = scan.matches.length === 1 ? 'match' : 'matches';
  const fileNoun = scan.fileCount === 1 ? 'file' : 'files';
  await speak(
    `${atLeast}${scan.matches.length} ${noun} for ${query} in ` +
      `${scan.fileCount} ${fileNoun}: ${files}` +
      (extra > 0 ? `, and ${extra} more ${extra === 1 ? 'file' : 'files'}` : '') +
      (scan.truncated
        ? `. The search stopped at ${SEARCH_MATCH_LIMIT} matches, so there may be more.`
        : '. Say next match to jump to one.'),
  );
}

/**
 * "how many matches [for <text>]": a fresh count, never a
 * remembered number. With a query it also becomes the remembered
 * search; without one it counts the remembered search again.
 */
export async function countMatches(
  text: string | undefined,
  scope: SearchScope | undefined,
  speak: SpeakFn,
): Promise<void> {
  const query = text?.trim() || lastSearch?.text;
  if (!query) {
    await speak(
      'Count matches for what? Say find, then the text, or how many matches for, then the text.',
    );
    return;
  }
  const effectiveScope =
    scope ??
    (lastSearch && lastSearch.text === query ? lastSearch.scope : 'file');
  const scan = await scanScope(query, effectiveScope, speak);
  if (!scan) {
    return;
  }
  lastSearch = { text: query, scope: effectiveScope };
  await speak(
    formatMatchCount({
      query,
      scope: effectiveScope,
      count: scan.matches.length,
      fileCount: scan.fileCount,
      truncated: scan.truncated,
    }),
  );
}

/**
 * "next match" / "previous match" / "first match" / "last match":
 * re-scan the remembered search and step from where the cursor
 * actually is, opening the match's file in workspace scope. The
 * landing selects the match and speaks its place and line.
 */
export async function stepToMatch(
  direction: 1 | -1 | 'first' | 'last',
  speak: SpeakFn,
): Promise<void> {
  if (!lastSearch) {
    await speak(
      'No search yet. Say find, then the text to find, in this file or in the workspace.',
    );
    return;
  }
  const { text: query, scope } = lastSearch;
  const scan = await scanScope(query, scope, speak);
  if (!scan) {
    return;
  }
  if (scan.matches.length === 0) {
    await speak(
      `No matches for ${query} ${scope === 'workspace' ? 'in the workspace' : 'in this file'} anymore.`,
    );
    return;
  }
  const editor = vscode.window.activeTextEditor;
  const cursor = {
    fileKey:
      scope === 'workspace' ? editor?.document.uri.fsPath : undefined,
    line: editor?.selection.active.line ?? 0,
    character: editor?.selection.active.character ?? 0,
  };
  const step =
    direction === 'first' || direction === 'last'
      ? edgeMatch(scan.matches, direction)
      : stepMatch(scan.matches, cursor, direction, lastSearch.index);
  if (!step) {
    await speak(`No matches for ${query}.`);
    return;
  }
  lastSearch.index = step.index;
  await landOnMatch(step.match as LocatedMatch);
  const truncatedNote = scan.truncated
    ? ` The search stopped at ${SEARCH_MATCH_LIMIT} matches, so there may be more.`
    : '';
  await speak(
    formatMatchStep(
      step,
      direction === 'first' || direction === 'last' ? 0 : direction,
      query,
    ) + truncatedNote,
  );
}

export async function nextMatch(speak: SpeakFn): Promise<void> {
  await stepToMatch(1, speak);
}

export async function prevMatch(speak: SpeakFn): Promise<void> {
  await stepToMatch(-1, speak);
}

export async function firstMatch(speak: SpeakFn): Promise<void> {
  await stepToMatch('first', speak);
}

export async function lastMatch(speak: SpeakFn): Promise<void> {
  await stepToMatch('last', speak);
}

// --- Replace: preview, then confirm ----------------------------------------

/** A previewed replace, awaiting "confirm replace" / "yes". */
interface PendingReplace {
  from: string;
  to: string;
  scope: SearchScope;
  matches: LocatedMatch[];
  fingerprint: string;
  versions: Map<string, number>;
  createdAt: number;
}

let pendingReplace: PendingReplace | undefined;

function dropPendingReplace(): void {
  pendingReplace = undefined;
  clearPendingConfirm('replace');
}

/**
 * First step of every replace: search and preview aloud. Nothing
 * changes until `confirmReplace`. A search too large to preview
 * in full is refused — applying only the previewed part while the
 * user believes everything changed is never acceptable.
 */
async function previewReplace(
  from: string,
  to: string,
  scope: SearchScope,
  speak: SpeakFn,
): Promise<void> {
  const query = from.trim();
  const validation = validateReplace(query, to);
  if (!validation.ok) {
    await speak(validation.reason as string);
    return;
  }
  const scan = await scanScope(query, scope, speak);
  if (!scan) {
    return;
  }
  lastSearch = { text: query, scope };
  if (scan.matches.length === 0) {
    dropPendingReplace();
    await speak(
      `No matches for ${query} ${scope === 'workspace' ? 'in the workspace' : 'in this file'} — nothing to replace.`,
    );
    return;
  }
  if (scan.truncated || scan.matches.length > SEARCH_MATCH_LIMIT) {
    dropPendingReplace();
    await speak(
      `Too many matches for ${query} to preview safely — at least ` +
        `${scan.matches.length}. Nothing was changed. Narrow the text, ` +
        'or replace in one file at a time.',
    );
    return;
  }
  pendingReplace = {
    from: query,
    to,
    scope,
    matches: scan.matches,
    fingerprint: matchFingerprint(scan.matches),
    versions: scan.versions,
    createdAt: Date.now(),
  };
  setPendingConfirm('replace');
  await speak(
    formatReplacePreview({
      from: query,
      to,
      scope,
      matches: scan.matches,
      fileCount: scan.fileCount,
    }),
  );
}

/** Preview replacing every occurrence in the active file. */
export async function replaceInFile(
  from: string,
  to: string,
  speak: SpeakFn,
): Promise<void> {
  await previewReplace(from, to, 'file', speak);
}

/** Preview replacing every occurrence in the workspace. */
export async function replaceInWorkspace(
  from: string,
  to: string,
  speak: SpeakFn,
): Promise<void> {
  await previewReplace(from, to, 'workspace', speak);
}

/** Re-scan exactly what a pending replace previewed. */
async function rescanPending(
  pending: PendingReplace,
): Promise<ScanResult> {
  if (pending.scope === 'workspace') {
    return scanWorkspace(pending.from);
  }
  const uri = pending.matches[0].uri;
  const open = vscode.workspace.textDocuments?.find(
    (d) => d.uri.fsPath === uri.fsPath,
  );
  const doc = open ?? (await vscode.workspace.openTextDocument(uri));
  const matches = scanDocument(doc, pending.from);
  return {
    matches,
    fileCount: matches.length > 0 ? 1 : 0,
    truncated: matches.length > SEARCH_MATCH_LIMIT,
    versions: new Map([[doc.uri.fsPath, doc.version]]),
  };
}

/**
 * Apply the previewed replace — only if the preview is fresh and
 * still true. Expired, or any file changed since the preview:
 * apply nothing and say to preview again.
 */
export async function confirmReplace(speak: SpeakFn): Promise<void> {
  const pending = pendingReplace;
  if (!pending) {
    await speak('Nothing to confirm — no replace is waiting.');
    return;
  }
  dropPendingReplace();
  if (isPreviewExpired(pending.createdAt, Date.now())) {
    await speak(
      'That replace preview has expired, so nothing was changed. Say the replace again to preview it fresh.',
    );
    return;
  }
  const fresh = await rescanPending(pending);
  const versionsChanged = [...pending.versions.entries()].some(
    ([fileKey, version]) => fresh.versions.get(fileKey) !== version,
  );
  if (
    fresh.truncated ||
    versionsChanged ||
    matchFingerprint(fresh.matches) !== pending.fingerprint
  ) {
    await speak(
      'The code changed since that preview, so nothing was replaced. Say the replace again to preview the current matches.',
    );
    return;
  }
  const edit = new vscode.WorkspaceEdit();
  const byFile = new Map<string, LocatedMatch[]>();
  for (const match of pending.matches) {
    const key = match.uri.fsPath;
    byFile.set(key, [...(byFile.get(key) ?? []), match]);
  }
  for (const matches of byFile.values()) {
    edit.set(
      matches[0].uri,
      matches.map(
        (m) =>
          new vscode.TextEdit(
            new vscode.Range(
              new vscode.Position(m.line, m.character),
              new vscode.Position(m.line, m.character + m.length),
            ),
            pending.to,
          ),
      ),
    );
  }
  const applied = await vscode.workspace.applyEdit(edit);
  if (!applied) {
    await speak('Replace failed — the edit could not be applied.');
    return;
  }
  const total = pending.matches.length;
  const noun = total === 1 ? 'occurrence' : 'occurrences';
  const where =
    pending.scope === 'workspace'
      ? ` across ${byFile.size} ${byFile.size === 1 ? 'file' : 'files'}`
      : ` in ${pending.matches[0].file ?? 'this file'}`;
  if (pending.to.trim()) {
    lastSearch = { text: pending.to, scope: pending.scope };
  }
  await speak(
    `Replaced ${total} ${noun} of ${pending.from} with ${pending.to || 'nothing'}${where}. Say undo to take it back.`,
  );
}

/** Drop the previewed replace without changing anything. */
export async function cancelReplace(speak: SpeakFn): Promise<void> {
  if (!pendingReplace) {
    await speak('Nothing to cancel — no replace is waiting.');
    return;
  }
  dropPendingReplace();
  await speak('Replace cancelled. Nothing was changed.');
}

/** All matches of `text` in the active file, for select-occurrences. */
function matchesInDocument(
  editor: vscode.TextEditor,
  text: string,
): TextMatch[] {
  return scanDocument(editor.document, text);
}

// --- Select ---------------------------------------------------------------

/**
  * Select the next / previous `count` lines from the cursor line
  * ("select the next 5 lines"). The selection spans whole lines and
  * the spoken confirmation names the exact lines selected.
  */
export async function selectLines(
  direction: 'next' | 'previous',
  count: number,
  speak: SpeakFn,
): Promise<void> {
  const editor = await activeEditorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const total = editor.document.lineCount;
  const cursor = editor.selection.active.line;
  const n = Math.max(1, count);
  let start: number;
  let end: number;
  if (direction === 'next') {
    start = cursor;
    end = Math.min(cursor + n - 1, total - 1);
  } else {
    end = cursor;
    start = Math.max(cursor - n + 1, 0);
  }
  const from = new vscode.Position(start, 0);
  const to = new vscode.Position(
    end,
    editor.document.lineAt(end).text.length,
  );
  editor.selection = new vscode.Selection(from, to);
  editor.revealRange(new vscode.Range(from, to));
  const picked = end - start + 1;
  await speak(
    picked === 1
      ? `Selected line ${start + 1}.`
      : `Selected lines ${start + 1} to ${end + 1}.`,
  );
}

/**
  * Select every occurrence of `text` in the active file (multi-cursor),
  * and say how many were selected.
  */
export async function selectAllOccurrences(
  text: string,
  speak: SpeakFn,
): Promise<void> {
  const editor = await activeEditorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const query = text.trim();
  if (!query) {
    await speak('Select occurrences of what? Say the text to select.');
    return;
  }
  const matches = matchesInDocument(editor, query);
  if (matches.length === 0) {
    await speak(`No matches for ${query} in this file.`);
    return;
  }
  editor.selections = matches.map(
    (m) =>
      new vscode.Selection(
        new vscode.Position(m.line, m.character),
        new vscode.Position(m.line, m.character + m.length),
      ),
  );
  editor.revealRange(
    new vscode.Range(
      editor.selections[0].start,
      editor.selections[editor.selections.length - 1].end,
    ),
  );
  const noun = matches.length === 1 ? 'occurrence' : 'occurrences';
  await speak(`Selected ${matches.length} ${noun} of ${query}.`);
}
