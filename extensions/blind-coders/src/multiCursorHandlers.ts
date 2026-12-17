/**
 * Multi-cursor editing by voice (loop 12, FEATURE Y).
 *
 * "Add cursor above/below" stacks another cursor one line past
 * the outermost one, copying a single-line selection's span, so
 * typing then edits every cursor line at once. Bare "select all
 * occurrences" selects every whole-word occurrence of the word at
 * the cursor (or of the current selection) — the multi-cursor
 * rename gesture, without having to speak the word. "How many
 * cursors" reads the count and lines back, and "collapse
 * cursors" drops back to the primary cursor.
 *
 * Every result is spoken with its line numbers: a blind user
 * cannot see the extra carets, so a silent success would leave
 * them typing into lines they do not know about. Planning lives
 * in multiCursorPure.ts; this module only moves editor state.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  findExactOccurrences,
  findWholeWordOccurrences,
  formatAddedCursor,
  formatAddCursorRefusal,
  formatCursorCount,
  isIdentifier,
  planAddCursor,
  selectionStart,
  wordAtColumn,
  type CursorDirection,
  type CursorSelection,
} from './multiCursorPure';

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

function toPure(sel: vscode.Selection): CursorSelection {
  return {
    anchor: { line: sel.anchor.line, character: sel.anchor.character },
    active: { line: sel.active.line, character: sel.active.character },
  };
}

function toVscode(sel: CursorSelection): vscode.Selection {
  return new vscode.Selection(
    new vscode.Position(sel.anchor.line, sel.anchor.character),
    new vscode.Position(sel.active.line, sel.active.character),
  );
}

/**
 * Set every selection at once, keeping `primary` as the editor's
 * main selection (the one "where am I" and friends report).
 */
function applySelections(
  editor: vscode.TextEditor,
  selections: CursorSelection[],
  primary: CursorSelection,
): void {
  editor.selections = selections.map(toVscode);
  editor.selection = toVscode(primary);
}

function allLines(doc: vscode.TextDocument): string[] {
  const lines: string[] = [];
  for (let i = 0; i < doc.lineCount; i++) {
    lines.push(doc.lineAt(i).text);
  }
  return lines;
}

/** "Add cursor above/below": stack one more cursor, speak where. */
export async function addCursor(
  direction: CursorDirection,
  speak: SpeakFn,
): Promise<void> {
  const editor = await editorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const current = editor.selections.map(toPure);
  const primary = toPure(editor.selection);
  const lineLengths = allLines(editor.document).map((line) => line.length);
  const plan = planAddCursor(current, direction, lineLengths);
  if (!plan.ok) {
    await speak(formatAddCursorRefusal(direction, plan.reason, current.length));
    return;
  }
  applySelections(editor, plan.selections, primary);
  const addedLine = selectionStart(plan.added).line;
  editor.revealRange(
    new vscode.Range(
      new vscode.Position(addedLine, 0),
      new vscode.Position(addedLine, lineLengths[addedLine]),
    ),
  );
  await speak(formatAddedCursor(direction, plan.added, plan.selections.length));
}

/**
 * Bare "select all occurrences": every occurrence of the current
 * selection, or of the word at the cursor when nothing is
 * selected. Identifiers match whole-word and case-sensitively
 * (rename-style); other selected text matches exactly. The
 * primary selection lands on the occurrence the cursor was on,
 * so "where am I" does not jump to the top of the file.
 */
export async function selectAllOccurrencesAtCursor(
  speak: SpeakFn,
): Promise<void> {
  const editor = await editorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const doc = editor.document;
  const selection = editor.selection;
  let query: string;
  if (!selection.isEmpty) {
    if (selection.start.line !== selection.end.line) {
      await speak(
        'That selection spans several lines. Select a word on one line, ' +
          'or say select all occurrences of, and then the text.',
      );
      return;
    }
    query = doc.getText(selection);
    if (!query.trim()) {
      await speak('Only whitespace is selected. Put the cursor on a word first.');
      return;
    }
  } else {
    const lineText = doc.lineAt(selection.active.line).text;
    const word = wordAtColumn(lineText, selection.active.character);
    if (!word) {
      await speak(
        'No word at the cursor. Move onto a word, or say select all ' +
          'occurrences of, and then the text.',
      );
      return;
    }
    query = word.text;
  }
  const lines = allLines(doc);
  const matches = isIdentifier(query)
    ? findWholeWordOccurrences(lines, query)
    : findExactOccurrences(lines, query);
  if (matches.length === 0) {
    // The word/selection came from the document, so this is only
    // reachable if it changed under us; say so plainly.
    await speak(`No occurrences of ${query} in this file.`);
    return;
  }
  const selections: CursorSelection[] = matches.map((match) => ({
    anchor: { line: match.line, character: match.character },
    active: { line: match.line, character: match.character + match.length },
  }));
  const cursorLine = selection.active.line;
  const primary =
    selections.find((sel) => sel.anchor.line === cursorLine) ?? selections[0];
  applySelections(editor, selections, primary);
  editor.revealRange(
    new vscode.Range(
      new vscode.Position(primary.anchor.line, primary.anchor.character),
      new vscode.Position(primary.active.line, primary.active.character),
    ),
  );
  const noun = matches.length === 1 ? 'occurrence' : 'occurrences';
  await speak(
    matches.length === 1
      ? `Only one occurrence of ${query}, on line ${matches[0].line + 1}. It is selected.`
      : `Selected ${matches.length} ${noun} of ${query}, one cursor on each. ` +
          'Type to edit them all at once, or say collapse cursors to go back to one.',
  );
}

/** "How many cursors": count, lines, and selection state, aloud. */
export async function cursorCount(speak: SpeakFn): Promise<void> {
  const editor = await editorOrSpeak(speak);
  if (!editor) {
    return;
  }
  await speak(formatCursorCount(editor.selections.map(toPure)));
}

/**
 * "Collapse cursors": drop every cursor but the primary, keeping
 * its selection as it is (the Escape-key gesture).
 */
export async function collapseCursors(speak: SpeakFn): Promise<void> {
  const editor = await editorOrSpeak(speak);
  if (!editor) {
    return;
  }
  const primary = toPure(editor.selection);
  const total = editor.selections.length;
  const line = selectionStart(primary).line + 1;
  if (total <= 1) {
    await speak(`Already one cursor, on line ${line}.`);
    return;
  }
  applySelections(editor, [primary], primary);
  await speak(
    `Collapsed ${total} cursors to one, on line ${line}.`,
  );
}
