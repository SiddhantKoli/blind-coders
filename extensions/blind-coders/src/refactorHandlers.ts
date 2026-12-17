/**
 * Refactor-by-voice handlers: rename, format, organize imports,
 * quick fixes.
 *
 * Everything goes through real VS Code provider APIs — the rename
 * provider, the document/range formatting providers, and the code
 * action provider — and nothing is reported as done unless the edit
 * actually applied (or, for a command-style action, the document
 * actually changed).
 *
 * Rename and quick-fix are two-step flows on purpose, like replace:
 * the first command only previews aloud — how many places in how
 * many files, and where — and nothing changes until the user says
 * yes. A preview expires after two minutes, and confirming re-asks
 * the provider and compares fingerprints, so a preview made stale
 * by an edit in between applies nothing. Format and organize
 * imports apply at once (both are single undoable edits) but say
 * honestly when the provider changed nothing.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import { toCamelCase, toSnakeCase } from './codegen';
import { clearPendingConfirm, setPendingConfirm } from './pendingConfirm';
import {
  cleanActionTitle,
  filterQuickFixes,
  findOrganizeImportsAction,
  formatEditSummary,
  formatFormatOutcome,
  formatQuickFixList,
  formatQuickFixPreview,
  formatRenamePreview,
  isRefactorPreviewExpired,
  resolveQuickFixChoice,
  summarizeEditSites,
  type CodeActionLike,
  type EditSite,
  type EditSummary,
} from './refactorPure';

function fileNameOf(uri: vscode.Uri): string {
  return uri.fsPath.split(/[\\/]/).pop() ?? uri.fsPath;
}

function relativeName(uri: vscode.Uri): string {
  try {
    return vscode.workspace.asRelativePath(uri, false) || fileNameOf(uri);
  } catch {
    return fileNameOf(uri);
  }
}

async function activeEditorOrSpeak(
  speak: SpeakFn,
): Promise<vscode.TextEditor | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return undefined;
  }
  return editor;
}

/** The identifier under the cursor, if the cursor is on one. */
function wordAtCursor(editor: vscode.TextEditor): string | undefined {
  const range = editor.document.getWordRangeAtPosition(
    editor.selection.active,
  );
  return range ? editor.document.getText(range) : undefined;
}

/** Every place a workspace edit would touch, as spoken sites. */
function sitesOfEdit(edit: vscode.WorkspaceEdit): EditSite[] {
  const sites: EditSite[] = [];
  for (const [uri, edits] of edit.entries()) {
    for (const textEdit of edits) {
      sites.push({
        file: relativeName(uri),
        line: textEdit.range.start.line + 1,
      });
    }
  }
  return sites;
}

/**
 * A comparable fingerprint of an edit: file, range and new text of
 * every change, order-independent. Confirming compares the fresh
 * provider answer against the previewed one with this.
 */
function fingerprintOfEdit(edit: vscode.WorkspaceEdit): string {
  const parts: string[] = [];
  for (const [uri, edits] of edit.entries()) {
    for (const textEdit of edits) {
      const r = textEdit.range;
      parts.push(
        [
          uri.fsPath,
          r.start.line,
          r.start.character,
          r.end.line,
          r.end.character,
          textEdit.newText,
        ].join(':'),
      );
    }
  }
  return parts.sort().join('|');
}

// --- Rename: preview, then confirm -----------------------------------------

interface PendingRename {
  oldName: string;
  newName: string;
  uri: vscode.Uri;
  position: vscode.Position;
  summary: EditSummary;
  fingerprint: string;
  createdAt: number;
}

let pendingRename: PendingRename | undefined;

function dropPendingRename(): void {
  pendingRename = undefined;
  clearPendingConfirm('renameSymbol');
}

async function askRenameProvider(
  uri: vscode.Uri,
  position: vscode.Position,
  newName: string,
): Promise<vscode.WorkspaceEdit | undefined> {
  return vscode.commands.executeCommand<vscode.WorkspaceEdit | undefined>(
    'vscode.executeDocumentRenameProvider',
    uri,
    position,
    newName,
  );
}

/**
 * "rename this to sign in" / "rename login to signin": ask the
 * language server what would change and read the preview back.
 * Nothing is renamed until `confirmRename`. When `expectedOldName`
 * is given the cursor must actually be on that symbol, so a stray
 * cursor never previews renaming the wrong thing.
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
  const position = editor.selection.active;
  const edit = await askRenameProvider(editor.document.uri, position, identifier);
  if (!edit || edit.size === 0) {
    dropPendingRename();
    await speak(
      `Could not rename ${oldName} — the language server does not offer rename here.`,
    );
    return;
  }
  const summary = summarizeEditSites(sitesOfEdit(edit));
  if (summary.total === 0) {
    // An edit with no text changes (file moves only) cannot be
    // previewed place by place, so it is refused rather than
    // applied blind.
    dropPendingRename();
    await speak(
      `Renaming ${oldName} would move files without changing text I can read back, so I will not do it by voice. Nothing was changed.`,
    );
    return;
  }
  pendingRename = {
    oldName,
    newName: identifier,
    uri: editor.document.uri,
    position,
    summary,
    fingerprint: fingerprintOfEdit(edit),
    createdAt: Date.now(),
  };
  setPendingConfirm('renameSymbol');
  await speak(formatRenamePreview(oldName, identifier, summary));
}

/**
 * Apply the previewed rename — only if the preview is fresh and the
 * language server still proposes exactly what was read back. Any
 * drift applies nothing and asks for a fresh preview.
 */
export async function confirmRename(speak: SpeakFn): Promise<void> {
  const pending = pendingRename;
  if (!pending) {
    await speak('Nothing to confirm — no rename is waiting.');
    return;
  }
  dropPendingRename();
  if (isRefactorPreviewExpired(pending.createdAt, Date.now())) {
    await speak(
      'That rename preview has expired, so nothing was renamed. Say the rename again to preview it fresh.',
    );
    return;
  }
  const fresh = await askRenameProvider(
    pending.uri,
    pending.position,
    pending.newName,
  );
  if (!fresh || fingerprintOfEdit(fresh) !== pending.fingerprint) {
    await speak(
      'The code changed since that preview, so nothing was renamed. Say the rename again to preview the current places.',
    );
    return;
  }
  const applied = await vscode.workspace.applyEdit(fresh);
  if (!applied) {
    await speak('Rename failed — the edit could not be applied.');
    return;
  }
  await speak(
    `Renamed ${pending.oldName} to ${pending.newName}: ` +
      `${formatEditSummary(pending.summary)}. Say undo to take it back.`,
  );
}

/** Drop the previewed rename without changing anything. */
export async function cancelRename(speak: SpeakFn): Promise<void> {
  if (!pendingRename) {
    await speak('Nothing to cancel — no rename is waiting.');
    return;
  }
  const { oldName } = pendingRename;
  dropPendingRename();
  await speak(`Rename cancelled. ${oldName} keeps its name.`);
}

// --- Format document / selection -------------------------------------------

function formattingOptions(editor: vscode.TextEditor): vscode.FormattingOptions {
  const options = editor.options as {
    tabSize?: number | string;
    insertSpaces?: boolean | string;
  };
  return {
    tabSize: typeof options.tabSize === 'number' ? options.tabSize : 2,
    insertSpaces: options.insertSpaces !== false,
  };
}

/**
 * Apply formatting edits, dropping no-op edits first so the spoken
 * change count is real. Returns the number of edits applied, or
 * undefined when applying failed.
 */
async function applyFormattingEdits(
  editor: vscode.TextEditor,
  edits: vscode.TextEdit[],
): Promise<number | undefined> {
  const real = edits.filter(
    (edit) => editor.document.getText(edit.range) !== edit.newText,
  );
  if (real.length === 0) {
    return 0;
  }
  const workspaceEdit = new vscode.WorkspaceEdit();
  workspaceEdit.set(editor.document.uri, real);
  const applied = await vscode.workspace.applyEdit(workspaceEdit);
  return applied ? real.length : undefined;
}

/** "format document" / "format this file", via the format provider. */
export async function formatDocument(speak: SpeakFn): Promise<void> {
  const editor = await activeEditorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const name = fileNameOf(editor.document.uri);
  const edits = await vscode.commands.executeCommand<
    vscode.TextEdit[] | undefined
  >(
    'vscode.executeDocumentFormatProvider',
    editor.document.uri,
    formattingOptions(editor),
  );
  if (!edits || edits.length === 0) {
    await speak(
      `No formatter changed ${name} — it is already formatted, or no formatter is installed for this file type.`,
    );
    return;
  }
  const applied = await applyFormattingEdits(editor, edits);
  if (applied === undefined) {
    await speak(`Formatting ${name} failed — the edit could not be applied.`);
    return;
  }
  if (applied === 0) {
    await speak(`${name} is already formatted. Nothing changed.`);
    return;
  }
  await speak(formatFormatOutcome('document', applied, name));
}

/** "format selection", via the range format provider. */
export async function formatSelection(speak: SpeakFn): Promise<void> {
  const editor = await activeEditorOrSpeak(speak);
  if (!editor) {
    return;
  }
  if (editor.selection.isEmpty) {
    await speak(
      'Nothing is selected. Select the code first, or say format document to format the whole file.',
    );
    return;
  }
  const name = fileNameOf(editor.document.uri);
  const edits = await vscode.commands.executeCommand<
    vscode.TextEdit[] | undefined
  >(
    'vscode.executeDocumentRangeFormatProvider',
    editor.document.uri,
    editor.selection,
    formattingOptions(editor),
  );
  if (!edits || edits.length === 0) {
    await speak(
      `No formatter changed the selection in ${name} — it is already formatted, or this file type has no range formatter. Say format document to format the whole file.`,
    );
    return;
  }
  const applied = await applyFormattingEdits(editor, edits);
  if (applied === undefined) {
    await speak('Formatting the selection failed — the edit could not be applied.');
    return;
  }
  if (applied === 0) {
    await speak('The selection is already formatted. Nothing changed.');
    return;
  }
  await speak(formatFormatOutcome('selection', applied, name));
}

// --- Code actions (organize imports + quick fixes) --------------------------

interface StoredAction extends CodeActionLike {
  edit?: vscode.WorkspaceEdit;
  command?: vscode.Command;
}

/**
 * Normalize what the code-action provider returns: CodeActions carry
 * kind/edit/command-object; plain Commands carry a command string.
 */
function normalizeActions(
  actions: (vscode.CodeAction | vscode.Command)[] | undefined,
): StoredAction[] {
  const normalized: StoredAction[] = [];
  for (const action of actions ?? []) {
    if (!action || typeof action !== 'object' || !action.title) {
      continue;
    }
    const asCodeAction = action as vscode.CodeAction;
    const asCommand = action as vscode.Command;
    normalized.push({
      title: action.title,
      kind: asCodeAction.kind?.value,
      isPreferred: asCodeAction.isPreferred,
      disabled: Boolean(asCodeAction.disabled),
      edit: asCodeAction.edit,
      command:
        typeof asCommand.command === 'string'
          ? asCommand
          : asCodeAction.command,
    });
  }
  return normalized;
}

async function askCodeActions(
  uri: vscode.Uri,
  range: vscode.Range,
  kind: string,
): Promise<StoredAction[]> {
  const actions = await vscode.commands.executeCommand<
    (vscode.CodeAction | vscode.Command)[] | undefined
  >('vscode.executeCodeActionProvider', uri, range, kind);
  return normalizeActions(actions);
}

function fingerprintOfAction(action: StoredAction): string {
  if (action.edit) {
    return `edit:${fingerprintOfEdit(action.edit)}`;
  }
  if (action.command) {
    let args = '';
    try {
      args = JSON.stringify(action.command.arguments ?? []);
    } catch {
      args = 'unserializable';
    }
    return `command:${action.command.command}:${args}`;
  }
  return 'none';
}

/**
 * Run a command-style action and report honestly: a document version
 * that did not move means nothing visibly changed.
 */
async function runActionCommand(
  action: StoredAction,
  editor: vscode.TextEditor,
): Promise<boolean> {
  if (!action.command) {
    return false;
  }
  const before = editor.document.version;
  await vscode.commands.executeCommand(
    action.command.command,
    ...(action.command.arguments ?? []),
  );
  return editor.document.version !== before;
}

/** "organize imports": the source action, applied and verified. */
export async function organizeImports(speak: SpeakFn): Promise<void> {
  const editor = await activeEditorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const name = fileNameOf(editor.document.uri);
  const wholeDocument = new vscode.Range(
    new vscode.Position(0, 0),
    new vscode.Position(Math.max(0, editor.document.lineCount - 1), 0),
  );
  const actions = await askCodeActions(
    editor.document.uri,
    wholeDocument,
    'source.organizeImports',
  );
  const action = findOrganizeImportsAction(actions);
  if (!action) {
    await speak(
      `No organize imports action is offered for ${name} — the language server does not provide one for this file type.`,
    );
    return;
  }
  if (action.edit) {
    const summary = summarizeEditSites(sitesOfEdit(action.edit));
    if (summary.total === 0) {
      await speak(`Imports in ${name} are already organized. Nothing changed.`);
      return;
    }
    const applied = await vscode.workspace.applyEdit(action.edit);
    if (!applied) {
      await speak('Organize imports failed — the edit could not be applied.');
      return;
    }
    await speak(
      `Organized imports in ${name}: ${formatEditSummary(summary)}. ` +
        'Say undo to take it back.',
    );
    return;
  }
  const changed = await runActionCommand(action, editor);
  await speak(
    changed
      ? `Organized imports in ${name}. Say undo to take it back.`
      : `Ran organize imports in ${name}, but nothing changed — the imports may already be organized.`,
  );
}

// --- Quick fixes: list, choose, preview, confirm ----------------------------

interface QuickFixList {
  actions: StoredAction[];
  uri: vscode.Uri;
  range: vscode.Range;
  documentVersion: number;
  createdAt: number;
}

interface PendingQuickFix {
  action: StoredAction;
  uri: vscode.Uri;
  range: vscode.Range;
  fingerprint: string;
  createdAt: number;
}

let lastQuickFixList: QuickFixList | undefined;
let pendingQuickFix: PendingQuickFix | undefined;

/**
 * Where quick fixes are asked for: the selection, or — with a bare
 * cursor — the diagnostic under it, so "list quick fixes" on an
 * error offers that error's fixes.
 */
function quickFixRange(editor: vscode.TextEditor): {
  range: vscode.Range;
  where: string;
} {
  if (!editor.selection.isEmpty) {
    return { range: editor.selection, where: 'for the selection' };
  }
  const cursor = editor.selection.active;
  const diagnostics =
    vscode.languages.getDiagnostics?.(editor.document.uri) ?? [];
  const atCursor = diagnostics.find(
    (d) =>
      cursor.line >= d.range.start.line &&
      cursor.line <= d.range.end.line &&
      (cursor.line !== d.range.start.line ||
        cursor.character >= d.range.start.character) &&
      (cursor.line !== d.range.end.line ||
        cursor.character <= d.range.end.character),
  );
  if (atCursor) {
    return {
      range: atCursor.range,
      where: `for the problem on line ${atCursor.range.start.line + 1}`,
    };
  }
  return {
    range: new vscode.Range(cursor, cursor),
    where: `on line ${cursor.line + 1}`,
  };
}

async function fetchQuickFixes(
  editor: vscode.TextEditor,
): Promise<{ list: QuickFixList; where: string }> {
  const { range, where } = quickFixRange(editor);
  const actions = filterQuickFixes(
    await askCodeActions(editor.document.uri, range, 'quickfix'),
    true,
  );
  return {
    list: {
      actions,
      uri: editor.document.uri,
      range,
      documentVersion: editor.document.version,
      createdAt: Date.now(),
    },
    where,
  };
}

/** "list quick fixes": numbered, spoken, waiting for a choice. */
export async function listQuickFixes(speak: SpeakFn): Promise<void> {
  const editor = await activeEditorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const { list, where } = await fetchQuickFixes(editor);
  if (list.actions.length === 0) {
    lastQuickFixList = undefined;
    clearPendingConfirm('quickFixChoice');
    await speak(
      `No quick fixes ${where} in ${fileNameOf(editor.document.uri)}. ` +
        'Move the cursor onto an error, or select code, and ask again.',
    );
    return;
  }
  lastQuickFixList = list;
  setPendingConfirm('quickFixChoice');
  await speak(
    formatQuickFixList(
      list.actions.map((action) => action.title),
      where,
    ),
  );
}

function listIsFresh(
  list: QuickFixList | undefined,
  editor: vscode.TextEditor,
): list is QuickFixList {
  return (
    list !== undefined &&
    list.uri.fsPath === editor.document.uri.fsPath &&
    list.documentVersion === editor.document.version &&
    !isRefactorPreviewExpired(list.createdAt, Date.now())
  );
}

/**
 * "apply quick fix 2" / "apply the first quick fix" / a bare number
 * after a list: resolve the choice against the real fixes and read
 * the chosen one back. Choosing is not applying — `confirmQuickFix`
 * does that after a yes.
 */
export async function applyQuickFix(
  choice: string | number | undefined,
  speak: SpeakFn,
): Promise<void> {
  const editor = await activeEditorOrSpeak(speak);
  if (!editor) {
    return;
  }
  if (choice === undefined) {
    await listQuickFixes(speak);
    return;
  }
  const list = listIsFresh(lastQuickFixList, editor)
    ? lastQuickFixList
    : (await fetchQuickFixes(editor)).list;
  if (list.actions.length === 0) {
    lastQuickFixList = undefined;
    clearPendingConfirm('quickFixChoice');
    await speak(
      `No quick fixes here in ${fileNameOf(editor.document.uri)}, so there is nothing to apply.`,
    );
    return;
  }
  lastQuickFixList = list;
  const titles = list.actions.map((action) => action.title);
  const resolved = resolveQuickFixChoice(choice, titles);
  if (resolved.status === 'ambiguous') {
    setPendingConfirm('quickFixChoice');
    const matches = resolved.indices
      .map((index) => `${index + 1}: ${cleanActionTitle(titles[index])}`)
      .join('. ');
    await speak(
      `That matches more than one quick fix. ${matches}. Say the number of the one you want. Nothing was applied.`,
    );
    return;
  }
  if (resolved.status === 'none') {
    setPendingConfirm('quickFixChoice');
    await speak(
      `I could not match that to a quick fix. ${formatQuickFixList(titles)}`,
    );
    return;
  }
  const action = list.actions[resolved.index];
  pendingQuickFix = {
    action,
    uri: list.uri,
    range: list.range,
    fingerprint: fingerprintOfAction(action),
    createdAt: Date.now(),
  };
  setPendingConfirm('quickFix');
  const summary = action.edit
    ? summarizeEditSites(sitesOfEdit(action.edit))
    : undefined;
  await speak(formatQuickFixPreview(action.title, summary));
}

/**
 * Apply the previewed quick fix — only if the preview is fresh and
 * the provider still offers the same fix with the same edit.
 */
export async function confirmQuickFix(speak: SpeakFn): Promise<void> {
  const pending = pendingQuickFix;
  if (!pending) {
    await speak('Nothing to confirm — no quick fix is waiting.');
    return;
  }
  pendingQuickFix = undefined;
  clearPendingConfirm('quickFix');
  if (isRefactorPreviewExpired(pending.createdAt, Date.now())) {
    await speak(
      'That quick-fix preview has expired, so nothing was applied. Say list quick fixes to hear the current ones.',
    );
    return;
  }
  const freshActions = filterQuickFixes(
    await askCodeActions(pending.uri, pending.range, 'quickfix'),
    true,
  );
  const fresh = freshActions.find(
    (action) =>
      cleanActionTitle(action.title).toLowerCase() ===
        cleanActionTitle(pending.action.title).toLowerCase() &&
      fingerprintOfAction(action) === pending.fingerprint,
  );
  if (!fresh) {
    await speak(
      'The code changed since that preview, so nothing was applied. Say list quick fixes to hear the current ones.',
    );
    return;
  }
  const title = cleanActionTitle(fresh.title);
  if (fresh.edit) {
    const applied = await vscode.workspace.applyEdit(fresh.edit);
    if (!applied) {
      await speak(`Quick fix failed — ${title} could not be applied.`);
      return;
    }
    await speak(`Applied quick fix: ${title}. Say undo to take it back.`);
    return;
  }
  const editor = vscode.window.activeTextEditor;
  if (!editor || !fresh.command) {
    await speak(`Quick fix failed — ${title} has no edit or command to run.`);
    return;
  }
  const changed = await runActionCommand(fresh, editor);
  await speak(
    changed
      ? `Applied quick fix: ${title}. Say undo to take it back.`
      : `Ran quick fix: ${title}, but the file did not change.`,
  );
}

/** Drop a previewed (or merely listed) quick fix, applying nothing. */
export async function cancelQuickFix(speak: SpeakFn): Promise<void> {
  if (pendingQuickFix) {
    const title = cleanActionTitle(pendingQuickFix.action.title);
    pendingQuickFix = undefined;
    clearPendingConfirm('quickFix');
    await speak(`Quick fix cancelled. ${title} was not applied.`);
    return;
  }
  if (lastQuickFixList) {
    lastQuickFixList = undefined;
    clearPendingConfirm('quickFixChoice');
    await speak('Quick fixes dismissed. Nothing was applied.');
    return;
  }
  await speak('Nothing to cancel — no quick fix is waiting.');
}
