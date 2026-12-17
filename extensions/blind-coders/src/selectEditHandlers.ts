/**
 * Selection / line editing by voice (loop 8, FEATURE P).
 *
 * "Select this line / function / block" selects whole lines and
 * speaks the exact span, so what is selected is never a guess.
 * Function selection prefers the language's symbol provider and
 * falls back to the brace/indentation scan in selectEditPure.ts.
 *
 * Line editing acts on the selected lines when there is a
 * selection, else the cursor line: duplicate, move up/down,
 * comment toggle (in the file's own comment syntax), indent and
 * outdent. Each is one undoable edit and speaks where it landed.
 *
 * Delete is destructive, so it never happens on the first ask:
 * "delete this line" reads the line back and waits — a bare
 * "yes" (or "हाँ") deletes, "no" keeps it. The pending delete
 * remembers the file, the lines and their exact text; if the
 * text changed while waiting, confirming refuses instead of
 * deleting something the user did not hear.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import { indentUnit } from './codegen';
import { commentStyleFor } from './docsVoicePure';
import {
  clearPendingConfirm,
  setPendingConfirm,
} from './pendingConfirm';
import {
  deleteConfirmPrompt,
  describeLineRange,
  findBlockRange,
  findFunctionRange,
  indentLines,
  lineRangeCount,
  outdentLines,
  planDeleteLines,
  planDuplicateLines,
  planMoveLines,
  previewLine,
  selectionLineRange,
  toggleCommentLines,
} from './selectEditPure';
import type { LineRange } from './selectEditPure';
import { documentSymbols, enclosingSymbol } from './understand';

function allLines(doc: vscode.TextDocument): string[] {
  const lines: string[] = [];
  for (let i = 0; i < doc.lineCount; i++) {
    lines.push(doc.lineAt(i).text);
  }
  return lines;
}

async function editorOrSpeak(
  speak: SpeakFn,
): Promise<vscode.TextEditor | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return undefined;
  }
  return editor;
}

/** Selected whole lines, or the cursor line when nothing is selected. */
function targetRange(editor: vscode.TextEditor): LineRange {
  const selection = editor.selection;
  return selectionLineRange(
    selection.start.line,
    selection.end.line,
    selection.end.character,
  );
}

function selectRange(editor: vscode.TextEditor, range: LineRange): void {
  const from = new vscode.Position(range.start, 0);
  const to = new vscode.Position(
    range.end,
    editor.document.lineAt(range.end).text.length,
  );
  editor.selection = new vscode.Selection(from, to);
  editor.revealRange(new vscode.Range(from, to));
}

/** Replace whole lines [range] with `lines`, as one undoable edit. */
async function replaceLines(
  editor: vscode.TextEditor,
  range: LineRange,
  lines: string[],
): Promise<boolean> {
  const from = new vscode.Position(range.start, 0);
  const to = new vscode.Position(
    range.end,
    editor.document.lineAt(range.end).text.length,
  );
  return editor.edit((edit) => {
    edit.replace(new vscode.Range(from, to), lines.join('\n'));
  });
}

/** "select this line" — the cursor line, whole. */
export async function selectThisLine(speak: SpeakFn): Promise<void> {
  const editor = await editorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const line = editor.selection.active.line;
  selectRange(editor, { start: line, end: line });
  await speak(
    `Selected line ${line + 1}: ${previewLine(editor.document.lineAt(line).text)}`,
  );
}

/**
 * "select this function" — the innermost function/method around
 * the cursor, from the symbol provider when the language has one,
 * else the signature + brace/indentation scan. Speaks the name
 * and the exact lines either way.
 */
export async function selectThisFunction(speak: SpeakFn): Promise<void> {
  const editor = await editorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const doc = editor.document;
  const cursor = editor.selection.active;
  const symbols = await documentSymbols(doc.uri);
  const symbol = symbols
    ? enclosingSymbol(symbols, cursor, true)
    : undefined;
  if (symbol) {
    const range = {
      start: symbol.range.start.line,
      end: symbol.range.end.line,
    };
    selectRange(editor, range);
    await speak(
      `Selected function ${symbol.name}, ${describeLineRange(range)}, ` +
        `${lineRangeCount(range)} lines.`,
    );
    return;
  }
  const found = findFunctionRange(allLines(doc), cursor.line);
  if (!found) {
    await speak(
      'Move the cursor inside a function, then ask again — I could not find a function here.',
    );
    return;
  }
  selectRange(editor, found.range);
  await speak(
    `Selected function ${found.name}, ${describeLineRange(found.range)}, ` +
      `${lineRangeCount(found.range)} lines.`,
  );
}

/**
 * "select this block" — the innermost brace block around the
 * cursor, or the indentation block in Python-style code.
 */
export async function selectThisBlock(speak: SpeakFn): Promise<void> {
  const editor = await editorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const doc = editor.document;
  const range = findBlockRange(allLines(doc), editor.selection.active.line);
  if (!range) {
    await speak(
      'I could not find a block around the cursor. Move inside a function, ' +
        'an if, or a loop, then ask again.',
    );
    return;
  }
  selectRange(editor, range);
  await speak(
    `Selected the block, ${describeLineRange(range)}, ` +
      `${lineRangeCount(range)} lines.`,
  );
}

interface PendingDelete {
  uri: string;
  range: LineRange;
  /** Exact text of the lines when the question was asked. */
  snapshot: string[];
}

let pendingDelete: PendingDelete | undefined;

/**
 * "delete this line" / "delete the selected lines" — reads the
 * lines back and waits for yes. Nothing is deleted yet.
 */
export async function proposeDeleteLine(speak: SpeakFn): Promise<void> {
  const editor = await editorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const doc = editor.document;
  const range = targetRange(editor);
  const lines = allLines(doc);
  pendingDelete = {
    uri: doc.uri.toString(),
    range,
    snapshot: lines.slice(range.start, range.end + 1),
  };
  setPendingConfirm('deleteLine');
  await speak(deleteConfirmPrompt(lines, range));
}

/** "yes" after a delete was read back — delete exactly those lines. */
export async function confirmDeleteLine(speak: SpeakFn): Promise<void> {
  const pending = pendingDelete;
  pendingDelete = undefined;
  clearPendingConfirm('deleteLine');
  if (!pending) {
    await speak('There is no delete waiting for confirmation.');
    return;
  }
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.uri.toString() !== pending.uri) {
    await speak(
      'That delete was for a different file, so I did not delete anything. ' +
        'Ask again in the file you mean.',
    );
    return;
  }
  const doc = editor.document;
  const lines = allLines(doc);
  const current = lines.slice(pending.range.start, pending.range.end + 1);
  if (
    current.length !== pending.snapshot.length ||
    current.some((line, i) => line !== pending.snapshot[i])
  ) {
    await speak(
      'Those lines changed since I read them back, so I did not delete ' +
        'anything. Ask again and I will read the new text.',
    );
    return;
  }
  const plan = planDeleteLines(lines, pending.range);
  const applied = await editor.edit((edit) => {
    // Replace-with-empty rather than delete: the same edit in the
    // real editor, and the span already includes the newline.
    edit.replace(
      new vscode.Range(
        new vscode.Position(plan.startLine, plan.startCharacter),
        new vscode.Position(plan.endLine, plan.endCharacter),
      ),
      '',
    );
  });
  if (!applied) {
    await speak('I could not delete that.');
    return;
  }
  const landedLine = Math.min(
    pending.range.start,
    Math.max(0, editor.document.lineCount - 1),
  );
  const landed = new vscode.Position(landedLine, 0);
  editor.selection = new vscode.Selection(landed, landed);
  editor.revealRange(new vscode.Range(landed, landed));
  const what =
    pending.snapshot.length === 1
      ? `line ${pending.range.start + 1}: ${previewLine(pending.snapshot[0])}`
      : `${describeLineRange(pending.range)}`;
  await speak(`Deleted ${what}. Say undo to bring it back.`);
}

/** "no" after a delete was read back — keep the lines. */
export async function cancelDeleteLine(speak: SpeakFn): Promise<void> {
  const pending = pendingDelete;
  pendingDelete = undefined;
  clearPendingConfirm('deleteLine');
  await speak(
    pending
      ? `Kept ${describeLineRange(pending.range)}. Nothing was deleted.`
      : 'There is no delete waiting for confirmation.',
  );
}

/**
 * "duplicate this line" — copy the cursor line (or selected
 * lines) directly below, and select the copy.
 */
export async function duplicateLine(speak: SpeakFn): Promise<void> {
  const editor = await editorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const range = targetRange(editor);
  const plan = planDuplicateLines(allLines(editor.document), range);
  if (!(await replaceLines(editor, range, plan.segmentLines))) {
    await speak('I could not duplicate that.');
    return;
  }
  selectRange(editor, plan.copyRange);
  await speak(
    range.start === range.end
      ? `Duplicated line ${range.start + 1}. The copy is on line ` +
          `${plan.copyRange.start + 1} and is selected.`
      : `Duplicated ${describeLineRange(range)}. The copy is on ` +
          `${describeLineRange(plan.copyRange)} and is selected.`,
  );
}

/** "move this line up/down" — swap with the neighbouring line. */
export async function moveLine(
  direction: 'up' | 'down',
  speak: SpeakFn,
): Promise<void> {
  const editor = await editorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const range = targetRange(editor);
  const plan = planMoveLines(allLines(editor.document), range, direction);
  if (!plan) {
    await speak(
      direction === 'up'
        ? 'Already at the top of the file, so there is nowhere to move up to.'
        : 'Already at the bottom of the file, so there is nowhere to move down to.',
    );
    return;
  }
  if (!(await replaceLines(editor, plan.segment, plan.segmentLines))) {
    await speak('I could not move that.');
    return;
  }
  selectRange(editor, plan.newRange);
  await speak(
    `Moved ${describeLineRange(range)} ${direction}. ` +
      `Now on ${describeLineRange(plan.newRange)}, still selected.`,
  );
}

/**
 * "comment out this line" / "toggle comment" — comment or
 * uncomment the cursor line (or selected lines) in the file's
 * own comment syntax, keeping the selection on the same lines.
 */
export async function toggleComment(speak: SpeakFn): Promise<void> {
  const editor = await editorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const doc = editor.document;
  const range = targetRange(editor);
  const style = commentStyleFor(
    doc.fileName,
    (doc as { languageId?: string }).languageId,
  );
  const lines = allLines(doc).slice(range.start, range.end + 1);
  const result = toggleCommentLines(lines, style);
  if (result.changed === 0) {
    await speak('That line is blank, so there is nothing to comment.');
    return;
  }
  if (!(await replaceLines(editor, range, result.lines))) {
    await speak('I could not change that comment.');
    return;
  }
  selectRange(editor, range);
  await speak(
    result.action === 'commented'
      ? `Commented out ${describeLineRange(range)}. Say toggle comment again to undo it.`
      : `Uncommented ${describeLineRange(range)}.`,
  );
}

/** "indent this line" / "outdent" — one level, selection kept. */
export async function indentOrOutdent(
  direction: 'indent' | 'outdent',
  speak: SpeakFn,
): Promise<void> {
  const editor = await editorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const range = targetRange(editor);
  const options = editor.options ?? {};
  const tabSize = typeof options.tabSize === 'number' ? options.tabSize : 2;
  const unit = indentUnit(options.insertSpaces !== false, tabSize);
  const lines = allLines(editor.document).slice(range.start, range.end + 1);
  const result =
    direction === 'indent'
      ? indentLines(lines, unit)
      : outdentLines(lines, unit, tabSize);
  if (result.changed === 0) {
    await speak(
      direction === 'indent'
        ? 'That line is blank, so there is nothing to indent.'
        : `Already at the left margin, so ${describeLineRange(range)} cannot outdent.`,
    );
    return;
  }
  if (!(await replaceLines(editor, range, result.lines))) {
    await speak('I could not change that indentation.');
    return;
  }
  selectRange(editor, range);
  await speak(
    direction === 'indent'
      ? `Indented ${describeLineRange(range)} by one level.`
      : `Outdented ${describeLineRange(range)} by one level.`,
  );
}
