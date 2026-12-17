/**
 * AI selection explain / fix preview — voice wiring (loop 8, FEATURE R).
 *
 * "Explain the selection" sends exactly the selected code to the AI
 * provider (Gemini or Muse, see aiProvider.ts) and speaks the answer
 * with the lines it was about — unlike "explain with Muse" it never
 * falls back to the function at the cursor, because the user named
 * the selection.
 *
 * "Simplify the selection" and "add error handling" ask the provider
 * for a rewrite and only *preview* it aloud: summary, line counts,
 * and the replacement itself when it is short. Nothing changes until
 * "confirm preview" (or a bare "yes"); confirming re-checks that the
 * exact original text still sits at the exact previewed range, so a
 * preview can never land on code that moved or changed meanwhile.
 * Error handling targets the selection, or the function at the
 * cursor when nothing is selected. A selection too large to send in
 * full is refused rather than rewritten from an excerpt, which would
 * silently drop the rest.
 *
 * "Preview tests for this function" generates tests — with the AI
 * provider when one answers, else the deterministic sketch, said
 * plainly — and previews them without writing anything. Confirming
 * writes the test file next to the source and opens it; an existing
 * test file is never overwritten, checked both at preview and at
 * confirm. One AI preview waits at a time; a new one replaces the
 * old and says so.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import { aiUnavailableMessage, resolveAiSettings } from './aiProvider';
import {
  AI_PREVIEW_LABELS,
  AI_SELECTION_LIMIT,
  formatRewritePreview,
  formatSelectionExplanation,
  formatTestsPreview,
  rewriteProblem,
} from './aiSelectionPure';
import type { AiPreviewKind } from './aiSelectionPure';
import { detectLanguage } from './codegen';
import {
  aiProviderLabel,
  isAiErrorMessage,
  requestAiSelectionRewrite,
  requestMuseExplanation,
  requestMuseTests,
} from './museExplain';
import type { AiSettings } from './museExplain';
import { clearPendingConfirm, setPendingConfirm } from './pendingConfirm';
import {
  enclosingClassName,
  generateTests,
  parseFunctionSignature,
  testFileNameFor,
} from './testgen';
import { documentSymbols, enclosingSymbol } from './understand';

/** A rewrite preview waiting for "confirm preview" / "cancel preview". */
interface PendingRewrite {
  kind: 'simplify' | 'errorHandling';
  uri: string;
  fileName: string;
  range: vscode.Range;
  oldText: string;
  newText: string;
  summary: string;
}

/** A generated-tests preview waiting for confirm / cancel. */
interface PendingTests {
  kind: 'tests';
  testUri: vscode.Uri;
  fileName: string;
  functionName: string;
  text: string;
}

type PendingAiPreview = PendingRewrite | PendingTests;

let pendingPreview: PendingAiPreview | undefined;

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).pop() ?? fsPath;
}

function dirName(fsPath: string): string {
  const parts = fsPath.split(/[\\/]/);
  parts.pop();
  return parts.join('/') || '/';
}

/**
 * Resolve the AI provider settings, speaking the reason when no AI
 * brain is available. Returns the settings, or undefined after
 * speaking.
 */
async function aiSettingsOrSpeak(
  speak: SpeakFn,
  secrets?: vscode.SecretStorage,
): Promise<AiSettings | undefined> {
  const resolution = await resolveAiSettings(
    secrets,
    vscode.workspace.getConfiguration('blindCoders'),
  );
  if ('problem' in resolution) {
    await speak(aiUnavailableMessage(resolution.problem));
    return undefined;
  }
  return resolution.settings;
}

/** The selection as a normalized range plus its text, if non-empty. */
function selectionTarget(
  editor: vscode.TextEditor,
): { range: vscode.Range; text: string } | undefined {
  const { selection, document } = editor;
  if (selection.isEmpty) {
    return undefined;
  }
  const startFirst =
    selection.start.line < selection.end.line ||
    (selection.start.line === selection.end.line &&
      selection.start.character <= selection.end.character);
  const start = startFirst ? selection.start : selection.end;
  const end = startFirst ? selection.end : selection.start;
  const range = new vscode.Range(start, end);
  const text = document.getText(range);
  return text.trim() ? { range, text } : undefined;
}

/** "explain the selection" — the selected code only, named by line. */
export async function explainSelection(
  speak: SpeakFn,
  secrets?: vscode.SecretStorage,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const target = selectionTarget(editor);
  if (!target) {
    await speak(
      'Nothing is selected. Select code first, then say explain the selection.',
    );
    return;
  }
  const settings = await aiSettingsOrSpeak(speak, secrets);
  if (!settings) {
    return;
  }
  const answer = await requestMuseExplanation(settings, { code: target.text });
  if (isAiErrorMessage(answer)) {
    await speak(answer);
    return;
  }
  await speak(
    formatSelectionExplanation(
      target.range.start.line + 1,
      target.range.end.line + 1,
      answer,
    ),
  );
}

/**
 * Shared first step for the two rewrite previews: resolve the target
 * (selection, or for error handling the function at the cursor), ask
 * the provider, guard the answer, then store and speak the preview.
 */
async function proposeRewrite(
  kind: 'simplify' | 'errorHandling',
  speak: SpeakFn,
  secrets?: vscode.SecretStorage,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  let target = selectionTarget(editor);
  if (!target && kind === 'errorHandling') {
    const symbols = await documentSymbols(editor.document.uri);
    const symbol = symbols
      ? enclosingSymbol(symbols, editor.selection.active, true)
      : undefined;
    if (symbol) {
      target = {
        range: symbol.range,
        text: editor.document.getText(symbol.range),
      };
    }
  }
  if (!target) {
    await speak(
      kind === 'simplify'
        ? 'Nothing is selected. Select code first, then say simplify the selection.'
        : 'Select code or move the cursor inside a function, then say add error handling.',
    );
    return;
  }
  if (target.text.length > AI_SELECTION_LIMIT) {
    await speak(
      `That is ${target.text.length} characters, more than the ${AI_SELECTION_LIMIT} I can send in full. ` +
        'Select a smaller piece, so the preview cannot drop the rest.',
    );
    return;
  }
  const settings = await aiSettingsOrSpeak(speak, secrets);
  if (!settings) {
    return;
  }
  const result = await requestAiSelectionRewrite(settings, kind, target.text);
  if (!result.ok) {
    await speak(result.message);
    return;
  }
  const { summary, newText } = result.suggestion;
  const problem = rewriteProblem(target.text, newText);
  if (problem) {
    await speak(
      `${aiProviderLabel(settings)} returned a preview I cannot use, because ${problem}. ` +
        'Nothing was changed. Ask again.',
    );
    return;
  }
  const replaced = pendingPreview !== undefined;
  pendingPreview = {
    kind,
    uri: editor.document.uri.toString(),
    fileName: baseName(editor.document.fileName),
    range: target.range,
    oldText: target.text,
    newText,
    summary,
  };
  setPendingConfirm('aiPreview');
  await speak(
    formatRewritePreview(kind, summary, target.text, newText, replaced),
  );
}

/** "simplify the selection" — preview only, confirm to apply. */
export async function proposeSimplifySelection(
  speak: SpeakFn,
  secrets?: vscode.SecretStorage,
): Promise<void> {
  await proposeRewrite('simplify', speak, secrets);
}

/** "add error handling" — preview only, confirm to apply. */
export async function proposeAddErrorHandling(
  speak: SpeakFn,
  secrets?: vscode.SecretStorage,
): Promise<void> {
  await proposeRewrite('errorHandling', speak, secrets);
}

/**
 * "preview tests for this function" — generate, preview aloud, write
 * nothing. The AI provider writes the tests when one answers; with
 * no key, or when the call fails, the deterministic sketch is
 * previewed instead and the spoken preview says which happened.
 */
export async function proposeGenerateTestsPreview(
  speak: SpeakFn,
  secrets?: vscode.SecretStorage,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const doc = editor.document;
  const symbols = await documentSymbols(doc.uri);
  const symbol = symbols
    ? enclosingSymbol(symbols, editor.selection.active, true)
    : undefined;
  if (!symbol) {
    await speak(
      'Move the cursor inside a function, then ask again — I could not find a function here.',
    );
    return;
  }
  const language = detectLanguage(
    doc.fileName,
    (doc as { languageId?: string }).languageId,
  );
  const sourceLines: string[] = [];
  for (
    let i = symbol.range.start.line;
    i <= symbol.range.end.line && sourceLines.length < 500;
    i++
  ) {
    sourceLines.push(doc.lineAt(i).text);
  }
  const signature = parseFunctionSignature(sourceLines.join('\n'), language);
  if (!signature) {
    await speak(
      `I could not read the signature of ${symbol.name}, so I cannot generate tests for it.`,
    );
    return;
  }
  if (signature.isMethod) {
    const allLines: string[] = [];
    for (let i = 0; i <= symbol.range.start.line; i++) {
      allLines.push(doc.lineAt(i).text);
    }
    signature.className = enclosingClassName(allLines, symbol.range.start.line);
  }
  if (doc.isUntitled || (!doc.fileName.includes('/') && !doc.fileName.includes('\\'))) {
    await speak('Save this file first, then I can put a test file next to it.');
    return;
  }
  const fileName = testFileNameFor(doc.fileName);
  const testUri = vscode.Uri.joinPath(
    vscode.Uri.file(dirName(doc.fileName)),
    fileName,
  );
  // Checked before any AI call: never burn quota previewing tests
  // that could not be written without overwriting an existing file.
  try {
    await vscode.workspace.fs.stat(testUri);
    await speak(
      `Tests for ${signature.name} already exist in ${fileName}, so there is nothing to preview. I will not overwrite them.`,
    );
    return;
  } catch {
    // Still absent — preview below.
  }

  let text: string;
  let source: string;
  let leadIn = '';
  const resolution = await resolveAiSettings(
    secrets,
    vscode.workspace.getConfiguration('blindCoders'),
  );
  if ('problem' in resolution) {
    if (resolution.problem === 'unreadable') {
      await speak(aiUnavailableMessage('unreadable'));
      return;
    }
    text = generateTests(signature, baseName(doc.fileName), language).text;
    source = 'The deterministic test sketch';
    leadIn = `${aiUnavailableMessage(resolution.problem)} I previewed the deterministic test sketch instead. `;
  } else {
    const result = await requestMuseTests(resolution.settings, {
      code: sourceLines.join('\n'),
      name: signature.name,
      language,
    });
    if ('code' in result) {
      text = result.code;
      source = aiProviderLabel(resolution.settings);
    } else {
      text = generateTests(signature, baseName(doc.fileName), language).text;
      source = 'The deterministic test sketch';
      leadIn = `${result.error} I previewed the deterministic test sketch instead. `;
    }
  }

  const replaced = pendingPreview !== undefined;
  pendingPreview = {
    kind: 'tests',
    testUri,
    fileName,
    functionName: signature.name,
    text,
  };
  setPendingConfirm('aiPreview');
  await speak(
    leadIn +
      formatTestsPreview(signature.name, fileName, text, source, replaced),
  );
}

/** Position after inserting `text` at `start` (for re-selecting it). */
function positionAfter(
  start: vscode.Position,
  text: string,
): vscode.Position {
  const lines = text.split('\n');
  return lines.length === 1
    ? new vscode.Position(start.line, start.character + text.length)
    : new vscode.Position(
        start.line + lines.length - 1,
        lines[lines.length - 1].length,
      );
}

/**
 * "confirm preview" — apply or write the pending preview, re-checking
 * first: a rewrite's exact original text must still sit at its exact
 * range in the active file, and a tests preview's file must still
 * not exist. Any mismatch drops the preview without changing
 * anything.
 */
export async function confirmAiPreview(speak: SpeakFn): Promise<void> {
  const pending = pendingPreview;
  if (!pending) {
    await speak('Nothing to confirm — no AI preview is waiting.');
    return;
  }
  clearPendingConfirm('aiPreview');
  pendingPreview = undefined;

  if (pending.kind === 'tests') {
    try {
      await vscode.workspace.fs.stat(pending.testUri);
      await speak(
        `${pending.fileName} was created since the preview, so I left it alone instead of overwriting. The preview was dropped.`,
      );
      return;
    } catch {
      // Still absent — write it below.
    }
    try {
      await vscode.workspace.fs.writeFile(
        pending.testUri,
        Buffer.from(pending.text, 'utf8'),
      );
    } catch {
      await speak(`I could not write ${pending.fileName} — the folder may be read-only.`);
      return;
    }
    try {
      const testDoc = await vscode.workspace.openTextDocument(pending.testUri);
      await vscode.window.showTextDocument(testDoc);
    } catch {
      // Written but not opened; the spoken summary still applies.
    }
    await speak(
      `Tests for ${pending.functionName} written to ${pending.fileName} and opened. Review them, then run the tests.`,
    );
    return;
  }

  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open. The AI preview was dropped — ask again for a new one.');
    return;
  }
  if (editor.document.uri.toString() !== pending.uri) {
    await speak(
      `That preview was for ${pending.fileName}, which is no longer the active file. ` +
        'The preview was dropped — open that file and ask again.',
    );
    return;
  }
  if (editor.document.getText(pending.range) !== pending.oldText) {
    await speak(
      'The code that preview referred to has changed since it was made. ' +
        'The preview was dropped without changing anything — ask again for a new one.',
    );
    return;
  }
  const applied = await editor.edit((edit) => {
    edit.replace(pending.range, pending.newText);
  });
  if (!applied) {
    await speak('The preview could not be applied — the edit failed.');
    return;
  }
  const landed = positionAfter(pending.range.start, pending.newText);
  editor.selection = new vscode.Selection(pending.range.start, landed);
  editor.revealRange(new vscode.Range(pending.range.start, landed));
  await speak(
    `Applied the ${AI_PREVIEW_LABELS[pending.kind]} preview. ${pending.summary} ` +
      'The new code is selected, so say read selection to hear it.',
  );
}

/** "cancel preview" — drop the pending preview, change nothing. */
export async function cancelAiPreview(speak: SpeakFn): Promise<void> {
  const pending = pendingPreview;
  if (!pending) {
    await speak('Nothing to cancel — no AI preview is waiting.');
    return;
  }
  clearPendingConfirm('aiPreview');
  pendingPreview = undefined;
  await speak(
    `AI preview cancelled (${AI_PREVIEW_LABELS[pending.kind as AiPreviewKind]}). Nothing was changed.`,
  );
}
