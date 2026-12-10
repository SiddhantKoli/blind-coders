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

const MAX_SEARCH_RESULTS = 200;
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

// --- Find -----------------------------------------------------------------

/** All matches of `text` in the active file's lines. */
function matchesInDocument(
  editor: vscode.TextEditor,
  text: string,
): TextMatch[] {
  const lines: string[] = [];
  for (let i = 0; i < editor.document.lineCount; i++) {
    lines.push(editor.document.lineAt(i).text);
  }
  return findOccurrencesInLines(lines, text);
}

interface WorkspaceMatch {
  uri: vscode.Uri;
  ranges: vscode.Range[];
}

/**
  * Workspace search without the (untyped in this SDK) findTextInFiles
  * API: list text files, open each one, and scan it with the same
  * case-insensitive matcher the file search uses. Binary files are
  * skipped by extension, unreadable files are skipped silently, and the
  * scan stops at MAX_SEARCH_RESULTS matches so a huge workspace cannot
  * stall the voice loop.
  */
const WORKSPACE_SEARCH_MAX_FILES = 300;
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.webp', '.bmp', '.svg',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.pdf', '.zip', '.tar', '.gz', '.exe', '.dll', '.so', '.dylib',
  '.mp3', '.wav', '.ogg', '.mp4', '.mov', '.wasm', '.map',
]);

async function searchWorkspace(
  text: string,
): Promise<WorkspaceMatch[]> {
  const files = await vscode.workspace.findFiles(
    '**/*',
    '{**/node_modules/**,**/.git/**,**/out/**,**/dist/**,**/build/**}',
    WORKSPACE_SEARCH_MAX_FILES,
  );
  const found: WorkspaceMatch[] = [];
  let total = 0;
  for (const uri of files) {
    if (total >= MAX_SEARCH_RESULTS) {
      break;
    }
    const ext = uri.fsPath.slice(uri.fsPath.lastIndexOf('.')).toLowerCase();
    if (BINARY_EXTENSIONS.has(ext)) {
      continue;
    }
    let doc: vscode.TextDocument;
    try {
      doc = await vscode.workspace.openTextDocument(uri);
    } catch {
      continue;
    }
    const lines: string[] = [];
    for (let i = 0; i < doc.lineCount; i++) {
      lines.push(doc.lineAt(i).text);
    }
    const matches = findOccurrencesInLines(lines, text);
    if (matches.length === 0) {
      continue;
    }
    found.push({
      uri,
      ranges: matches.map(
        (m) =>
          new vscode.Range(
            new vscode.Position(m.line, m.character),
            new vscode.Position(m.line, m.character + m.length),
          ),
      ),
    });
    total += matches.length;
  }
  return found;
}

/**
  * "find all <text>": in the current file, or across the workspace
  * (the default). Reads the match count and locations aloud and moves
  * the cursor to the first match in the file case.
  */
export async function findAll(
  text: string,
  scope: 'file' | 'workspace',
  speak: SpeakFn,
): Promise<void> {
  const query = text.trim();
  if (!query) {
    await speak('Find all of what? Say the text to find.');
    return;
  }
  if (scope === 'file') {
    const editor = await activeEditorOrSpeak(speak);
    if (!editor) {
      return;
    }
    const matches = matchesInDocument(editor, query);
    if (matches.length === 0) {
      await speak(`No matches for ${query} in this file.`);
      return;
    }
    const first = matches[0];
    const pos = new vscode.Position(first.line, first.character);
    editor.selection = new vscode.Selection(pos, pos);
    editor.revealRange(new vscode.Range(pos, pos));
    const noun = matches.length === 1 ? 'match' : 'matches';
    await speak(
      `${matches.length} ${noun} for ${query} in this file: ${describeMatchLines(matches)}.`,
    );
    return;
  }
  const found = await searchWorkspace(query);
  const total = found.reduce((n, f) => n + f.ranges.length, 0);
  if (total === 0) {
    await speak(`No matches for ${query} in the workspace.`);
    return;
  }
  const files = found
    .slice(0, MAX_SPOKEN_FILES)
    .map(
      (f) =>
        `${fileNameOf(f.uri)} (${f.ranges.length})`,
    )
    .join(', ');
  const extra = found.length - MAX_SPOKEN_FILES;
  const noun = total === 1 ? 'match' : 'matches';
  const fileNoun = found.length === 1 ? 'file' : 'files';
  await speak(
    `${total} ${noun} for ${query} in ${found.length} ${fileNoun}: ${files}` +
      (extra > 0 ? `, and ${extra} more ${extra === 1 ? 'file' : 'files'}` : '.'),
  );
}

// --- Replace --------------------------------------------------------------

/** A pending workspace replace, awaiting "confirm replace". */
interface PendingReplace {
  from: string;
  to: string;
  matches: WorkspaceMatch[];
}

let pendingReplace: PendingReplace | undefined;

/** Replace every occurrence in the active file and report the count. */
export async function replaceInFile(
  from: string,
  to: string,
  speak: SpeakFn,
): Promise<void> {
  const editor = await activeEditorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const query = from.trim();
  if (!query) {
    await speak('Replace what? Say the text to replace.');
    return;
  }
  const matches = matchesInDocument(editor, query);
  if (matches.length === 0) {
    await speak(`No matches for ${query} in this file — nothing replaced.`);
    return;
  }
  const applied = await editor.edit((edit) => {
    for (const m of matches) {
      edit.replace(
        new vscode.Range(
          new vscode.Position(m.line, m.character),
          new vscode.Position(m.line, m.character + m.length),
        ),
        to,
      );
    }
  });
  if (!applied) {
    await speak('Replace failed — the edit could not be applied.');
    return;
  }
  const noun = matches.length === 1 ? 'occurrence' : 'occurrences';
  await speak(`Replaced ${matches.length} ${noun} of ${query} with ${to}.`);
}

/**
  * First step of a workspace replace: search only, then ask aloud for
  * confirmation. Nothing is changed until `confirmReplace` runs.
  */
export async function replaceInWorkspace(
  from: string,
  to: string,
  speak: SpeakFn,
): Promise<void> {
  const query = from.trim();
  if (!query) {
    await speak('Replace what? Say the text to replace.');
    return;
  }
  const found = await searchWorkspace(query);
  const total = found.reduce((n, f) => n + f.ranges.length, 0);
  if (total === 0) {
    await speak(`No matches for ${query} in the workspace — nothing to replace.`);
    return;
  }
  pendingReplace = { from: query, to, matches: found };
  const noun = total === 1 ? 'match' : 'matches';
  const fileNoun = found.length === 1 ? 'file' : 'files';
  await speak(
    `Found ${total} ${noun} of ${query} in ${found.length} ${fileNoun}. ` +
      `Say confirm replace to replace them all with ${to}, or cancel replace to stop.`,
  );
}

/** Apply the pending workspace replace, if there is one. */
export async function confirmReplace(speak: SpeakFn): Promise<void> {
  const pending = pendingReplace;
  if (!pending) {
    await speak('Nothing to confirm — no replace is waiting.');
    return;
  }
  pendingReplace = undefined;
  const edit = new vscode.WorkspaceEdit();
  for (const file of pending.matches) {
    edit.set(
      file.uri,
      file.ranges.map(
        (range) => new vscode.TextEdit(range, pending.to),
      ),
    );
  }
  const applied = await vscode.workspace.applyEdit(edit);
  if (!applied) {
    await speak('Replace failed — the edit could not be applied.');
    return;
  }
  const total = pending.matches.reduce((n, f) => n + f.ranges.length, 0);
  const noun = total === 1 ? 'occurrence' : 'occurrences';
  await speak(
    `Replaced ${total} ${noun} of ${pending.from} with ${pending.to} across ${pending.matches.length} ${pending.matches.length === 1 ? 'file' : 'files'}.`,
  );
}

/** Drop the pending workspace replace without changing anything. */
export async function cancelReplace(speak: SpeakFn): Promise<void> {
  if (!pendingReplace) {
    await speak('Nothing to cancel — no replace is waiting.');
    return;
  }
  pendingReplace = undefined;
  await speak('Replace cancelled. Nothing was changed.');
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
