/**
 * Muse code review and fix suggestions — voice wiring.
 *
 * "Review this file with Muse" reads the whole active file aloud as
 * findings, in the same spoken shape as the existing Muse explanations.
 * "Suggest a fix" asks Muse for one fix for the diagnostic at the cursor
 * (or the selection / function at the cursor) and only *proposes* it
 * aloud. Nothing is changed until the user says "confirm fix" — and the
 * proposal is re-checked at that moment: the exact text must still occur
 * exactly once in the file, otherwise the fix is dropped, never applied
 * to the wrong place. "Cancel fix" drops the proposal unchanged.
 *
 * The Muse API key lives in VS Code SecretStorage only (same secret as
 * the explain commands) and is never written to a file, setting, or log.
 * A new proposal replaces any earlier one that is still waiting.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  MUSE_KEY_NEEDED,
  locateFixTarget,
  offsetToPosition,
  requestMuseFixSuggestion,
  requestMuseReview,
} from './museExplain';
import { MUSE_API_KEY_SECRET } from './understand';
import { clearPendingConfirm, setPendingConfirm } from './pendingConfirm';

/** A fix Muse proposed, waiting for "confirm fix" or "cancel fix". */
interface PendingFix {
  uri: string;
  fileName: string;
  oldText: string;
  newText: string;
  summary: string;
}

let pendingFix: PendingFix | undefined;

/** Read the Muse key from SecretStorage: the key, or why it is missing. */
async function readMuseApiKey(
  secrets?: vscode.SecretStorage,
): Promise<string | 'unreadable' | undefined> {
  try {
    return (await secrets?.get(MUSE_API_KEY_SECRET))?.trim() || undefined;
  } catch {
    return 'unreadable';
  }
}

/**
 * Read the Muse key and speak the reason when it cannot be used.
 * Returns the key, or undefined after speaking.
 */
async function museApiKeyOrSpeak(
  speak: SpeakFn,
  secrets?: vscode.SecretStorage,
): Promise<string | undefined> {
  const apiKey = await readMuseApiKey(secrets);
  if (apiKey === 'unreadable') {
    await speak('Could not read the Muse API key from secure storage.');
    return undefined;
  }
  if (!apiKey) {
    await speak(MUSE_KEY_NEEDED);
    return undefined;
  }
  return apiKey;
}

function museSettings(): { model?: string; baseUrl?: string } {
  const config = vscode.workspace.getConfiguration('blindCoders');
  return {
    model: config.get<string>('museModel'),
    baseUrl: config.get<string>('museBaseUrl'),
  };
}

/** Whole document text, via an explicit range (works for any EOL style). */
function fullDocumentText(document: vscode.TextDocument): string {
  if (document.lineCount === 0) {
    return '';
  }
  const end = document.lineAt(document.lineCount - 1).range.end;
  return document.getText(new vscode.Range(new vscode.Position(0, 0), end));
}

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).pop() ?? fsPath;
}

async function documentSymbols(
  uri: vscode.Uri,
): Promise<vscode.DocumentSymbol[] | undefined> {
  return vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
    'vscode.executeDocumentSymbolProvider',
    uri,
  );
}

function isFunctionLike(symbol: vscode.DocumentSymbol): boolean {
  return symbol.kind === vscode.SymbolKind.Function ||
    symbol.kind === vscode.SymbolKind.Method ||
    symbol.kind === vscode.SymbolKind.Constructor;
}

/** Smallest function-like symbol whose range contains `position`. */
function enclosingFunction(
  symbols: vscode.DocumentSymbol[],
  position: vscode.Position,
): vscode.DocumentSymbol | undefined {
  let best: vscode.DocumentSymbol | undefined;
  let bestSpan = Number.POSITIVE_INFINITY;
  const visit = (symbol: vscode.DocumentSymbol): void => {
    if (symbol.range.contains(position) && isFunctionLike(symbol)) {
      const span = symbol.range.end.line - symbol.range.start.line;
      if (span < bestSpan) {
        best = symbol;
        bestSpan = span;
      }
    }
    for (const child of symbol.children) {
      visit(child);
    }
  };
  for (const symbol of symbols) {
    visit(symbol);
  }
  return best;
}

function currentDiagnostic(editor: vscode.TextEditor): vscode.Diagnostic | undefined {
  // Only the diagnostic on the cursor line counts for a fix: a problem
  // elsewhere in the file must not hijack a fix for the selected code.
  const line = editor.selection.active.line;
  return vscode.languages.getDiagnostics(editor.document.uri).find(
    (d) => d.range.start.line <= line && line <= d.range.end.line,
  );
}

/**
 * Code a fix should target: the diagnostic at the cursor (with five
 * lines of context each side), else the selection, else the function at
 * the cursor. Returns undefined when there is nothing to fix.
 */
async function codeForFix(
  editor: vscode.TextEditor,
): Promise<{ code: string; diagnostic?: string } | undefined> {
  const { document, selection } = editor;
  const diagnostic = currentDiagnostic(editor);
  if (diagnostic) {
    const startLine = Math.max(0, diagnostic.range.start.line - 5);
    const endLine = Math.min(document.lineCount - 1, diagnostic.range.start.line + 5);
    return {
      code: document.getText(new vscode.Range(
        new vscode.Position(startLine, 0),
        document.lineAt(endLine).range.end,
      )),
      diagnostic: diagnostic.message,
    };
  }
  if (!selection.isEmpty) {
    return { code: document.getText(selection) };
  }
  const symbols = await documentSymbols(document.uri);
  const symbol = enclosingFunction(symbols ?? [], selection.active);
  if (!symbol) {
    return undefined;
  }
  return { code: document.getText(symbol.range) };
}

/**
 * "Review this file with Muse" — hear the file's findings aloud. Reads
 * the whole file (up to 4,000 characters are sent); nothing is changed.
 */
export async function reviewFileWithMuse(
  speak: SpeakFn,
  secrets?: vscode.SecretStorage,
): Promise<void> {
  const apiKey = await museApiKeyOrSpeak(speak, secrets);
  if (!apiKey) {
    return;
  }
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const code = fullDocumentText(editor.document);
  if (!code.trim()) {
    await speak('This file is empty, so there is nothing to review.');
    return;
  }
  await speak(await requestMuseReview(
    { apiKey, ...museSettings() },
    { code },
  ));
}

/**
 * "Suggest a fix" — first step of the two-step flow. Proposes one fix
 * aloud and waits. The fix is stored only when the exact text it
 * replaces still occurs exactly once in the file; otherwise it is
 * dropped on the spot and the user is told why.
 */
export async function suggestFix(
  speak: SpeakFn,
  secrets?: vscode.SecretStorage,
): Promise<void> {
  const apiKey = await museApiKeyOrSpeak(speak, secrets);
  if (!apiKey) {
    return;
  }
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const target = await codeForFix(editor);
  if (!target) {
    await speak('Select code or move the cursor inside a function to ask Muse for a fix.');
    return;
  }
  const result = await requestMuseFixSuggestion(
    { apiKey, ...museSettings() },
    target,
  );
  if (!result.ok) {
    await speak(result.message);
    return;
  }
  const { suggestion } = result;
  const text = fullDocumentText(editor.document);
  if (!locateFixTarget(text, suggestion.oldText)) {
    await speak(
      'Muse suggested a fix, but the code it refers to is missing or appears more than once, ' +
        'so I did not keep it. Ask again to suggest a new fix.',
    );
    return;
  }
  const replaced = pendingFix !== undefined;
  setPendingConfirm('museFix');
  pendingFix = {
    uri: editor.document.uri.toString(),
    fileName: baseName(editor.document.fileName),
    oldText: suggestion.oldText,
    newText: suggestion.newText,
    summary: suggestion.summary,
  };
  await speak(
    `${replaced ? 'This replaces the earlier proposed fix. ' : ''}` +
      `Proposed fix: ${suggestion.summary} ` +
      'Say confirm fix to apply it, or cancel fix to drop it.',
  );
}

/**
 * "Confirm fix" — second step of the two-step flow. Applies the pending
 * fix only if it is still for the active file and its exact text still
 * occurs exactly once. Any mismatch drops the proposal without changing
 * anything.
 */
export async function confirmFix(speak: SpeakFn): Promise<void> {
  const pending = pendingFix;
  if (!pending) {
    await speak('Nothing to confirm — no fix is waiting.');
    return;
  }
  clearPendingConfirm('museFix');
  pendingFix = undefined;
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open. The proposed fix was dropped — ask again to suggest a new one.');
    return;
  }
  if (editor.document.uri.toString() !== pending.uri) {
    await speak(
      `That fix was proposed for ${pending.fileName}, which is no longer the active file. ` +
        'The fix was dropped — open that file and ask again to suggest a new one.',
    );
    return;
  }
  const text = fullDocumentText(editor.document);
  const target = locateFixTarget(text, pending.oldText);
  if (!target) {
    await speak(
      'The code that fix referred to has changed or appears more than once now. ' +
        'The fix was dropped without changing anything — ask again to suggest a new one.',
    );
    return;
  }
  const start = offsetToPosition(text, target.start);
  const end = offsetToPosition(text, target.end);
  const applied = await editor.edit((edit) => {
    edit.replace(
      new vscode.Range(
        new vscode.Position(start.line, start.character),
        new vscode.Position(end.line, end.character),
      ),
      pending.newText,
    );
  });
  if (!applied) {
    await speak('Fix failed — the edit could not be applied.');
    return;
  }
  await speak(`Fix applied. ${pending.summary}`);
}

/** "Cancel fix" — drop the pending proposal without changing anything. */
export async function cancelFix(speak: SpeakFn): Promise<void> {
  if (!pendingFix) {
    await speak('Nothing to cancel — no fix is waiting.');
    return;
  }
  clearPendingConfirm('museFix');
  pendingFix = undefined;
  await speak('Fix cancelled. Nothing was changed.');
}
