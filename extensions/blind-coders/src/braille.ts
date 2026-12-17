/**
  * Braille display output (Phase 3, access stream).
  *
  * Honest limit, researched first: there is NO VS Code extension API
  * that drives a refreshable braille display. Braille displays are
  * driven by the operating system's screen reader — NVDA, JAWS or
  * VoiceOver on Windows/macOS, BRLTTY/Orca on Linux — which reads the
  * text VS Code exposes through its accessibility tree. An extension
  * cannot send dot patterns to the hardware, and this module does not
  * pretend to.
  *
  * What an extension CAN genuinely do, and what this module does:
  * 1. Produce clean, structured plain text — numbered lines, no ANSI
  *    codes, no box-drawing, no decoration — in a plain-text document
  *    the screen reader can route to the braille display line by line.
  *    (VS Code's own "accessible view" does the same thing for the same
  *    reason: plain text is what reads well on a braille display.)
  * 2. Turn on `editor.accessibilitySupport` ("turn on screen reader
  *    mode", in display.ts), which populates the accessibility tree
  *    the screen reader reads from.
  *
  * "Read for braille" copies the current selection — or the current
  * line when nothing is selected — into a new untitled plain-text
  * document, formatted as `name — lines A to B of N` followed by
  * `line: text` rows, tabs expanded and trailing whitespace trimmed
  * (braille cells are precious; trailing spaces waste them).
  */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import type { BrailleGrade } from './brailleCells';
import { stripAnsi } from './terminal';
import {
  BrailleSession,
  ScreenReaderBrailleDisplay,
  clampBrailleWidth,
  describeBrailleTransport,
  type BrailleDisplay,
} from './brailleDisplay';

/** One numbered line of source, for the formatter. */
export interface BrailleLine {
  line: number;
  text: string;
}

/**
  * Format lines as clean structured plain text for a screen reader /
  * braille display. Pure function — unit-testable without VS Code.
  */
export function formatForBraille(
  fileName: string,
  lines: BrailleLine[],
  totalLines: number,
): string {
  if (lines.length === 0) {
    return `${fileName} — no lines selected.`;
  }
  const first = lines[0].line;
  const last = lines[lines.length - 1].line;
  const header = `${fileName} — lines ${first} to ${last} of ${totalLines}`;
  const rows = lines.map((l) => {
    // Plain text only: escape sequences and control bytes have no
    // braille meaning and waste cells / confuse the screen reader.
    const clean = stripAnsi(l.text)
      .replace(/\t/g, '  ')
      .replace(/[ \t]+$/, '');
    return clean ? `${l.line}: ${clean}` : `${l.line}:`;
  });
  return [header, ...rows].join('\n');
}

/**
  * Copy the selection (or the current line) into a new plain-text
  * document formatted for braille, and confirm aloud how many lines
  * it holds. The document is untitled: the user reads it through
  * their screen reader, which sends it to the braille display.
  */
export async function readForBraille(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const doc = editor.document;
  const name = doc.fileName.split(/[\\/]/).pop() ?? doc.fileName;
  const selection = editor.selection;
  const startLine = selection.isEmpty
    ? selection.active.line
    : selection.start.line;
  // A selection ending at column 0 does not include that last line.
  const endLine = selection.isEmpty
    ? selection.active.line
    : selection.end.character === 0 && selection.end.line > startLine
      ? selection.end.line - 1
      : selection.end.line;
  const lines: BrailleLine[] = [];
  for (let i = startLine; i <= endLine; i++) {
    lines.push({ line: i + 1, text: doc.lineAt(i).text });
  }
  const content = formatForBraille(name, lines, doc.lineCount);
  const brailleDoc = await vscode.workspace.openTextDocument({
    content,
    language: 'plaintext',
  });
  await vscode.window.showTextDocument(brailleDoc);
  const count = lines.length;
  await speak(
    `Braille copy ready: ${count} ${count === 1 ? 'line' : 'lines'} from ${name} in a new document. Your screen reader can send it to your braille display.`,
  );
}

// ---------------------------------------------------------------------------
// Live braille view: the current line (or selection) as braille cells,
// panned one display-width at a time, with routing back to the source.
// ---------------------------------------------------------------------------

/** Settings for the live braille view. */
export interface BrailleViewSettings {
  width: number;
  grade: BrailleGrade;
}

/** Read the live-view settings, with safe defaults. */
export function brailleViewSettings(): BrailleViewSettings {
  const config = vscode.workspace.getConfiguration('blindCoders');
  const width = clampBrailleWidth(
    config.get<number>('brailleDisplayWidth', 40),
  );
  const grade = config.get<string>('brailleGrade', 'computer');
  return { width, grade: grade === 'grade1' ? 'grade1' : 'computer' };
}

/** Live-view state: the session, its document, and its source. */
let liveSession: BrailleSession | undefined;
let liveDisplay: BrailleDisplay | undefined;
let liveDoc: vscode.TextDocument | undefined;
let liveSource:
  | { uri: vscode.Uri; startLine: number; fileName: string }
  | undefined;

/**
  * Render the live braille document: a header line, the visible braille
  * cells, and a status line. Always exactly three lines, so panning can
  * replace the whole document in place.
  */
async function renderLiveBraille(cells: string): Promise<void> {
  if (!liveSession || !liveSource) {
    return;
  }
  const lines = [
    `${liveSource.fileName} — braille view`,
    cells,
    `${liveSession.statusText()} · ${describeBrailleTransport(process.platform)}`,
  ];
  const content = lines.join('\n');
  if (liveDoc) {
    const edit = new vscode.WorkspaceEdit();
    const lastLine = liveDoc.lineAt(liveDoc.lineCount - 1);
    edit.set(liveDoc.uri, [
      new vscode.TextEdit(
        new vscode.Range(new vscode.Position(0, 0), lastLine.range.end),
        content,
      ),
    ]);
    const applied = await vscode.workspace.applyEdit(edit);
    if (applied) {
      return;
    }
    liveDoc = undefined;
  }
  liveDoc = await vscode.workspace.openTextDocument({
    content,
    language: 'plaintext',
  });
  await vscode.window.showTextDocument(liveDoc);
}

/**
  * "Show braille": render the selection (or the current line) as
  * braille cells in a live document, one display-width at a time.
  * The document is the screen-reader path: NVDA, JAWS or Narrator
  * reads it and drives the display. Pan with `panBraille`, route the
  * cursor to a cell with `routeBrailleCursorToCell`.
  */
export async function showBraille(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const doc = editor.document;
  const name = doc.fileName.split(/[\\/]/).pop() ?? doc.fileName;
  const selection = editor.selection;
  const startLine = selection.isEmpty
    ? selection.active.line
    : selection.start.line;
  // A selection ending at column 0 does not include that last line.
  const endLine = selection.isEmpty
    ? selection.active.line
    : selection.end.character === 0 && selection.end.line > startLine
      ? selection.end.line - 1
      : selection.end.line;
  const lines: string[] = [];
  for (let i = startLine; i <= endLine; i++) {
    lines.push(doc.lineAt(i).text.replace(/\t/g, '  '));
  }
  const settings = brailleViewSettings();
  const session = new BrailleSession(settings.width);
  session.setText(lines, settings.grade);
  liveSession = session;
  liveSource = { uri: doc.uri, startLine, fileName: name };
  liveDoc = undefined;
  liveDisplay = new ScreenReaderBrailleDisplay(
    async (cells) => {
      await renderLiveBraille(cells);
    },
  );
  await liveDisplay.connect();
  const written = await liveDisplay.write(session.windowCells(), 0);
  if (!written.connected) {
    await speak(written.detail);
    return;
  }
  const gradeName =
    settings.grade === 'grade1' ? 'grade 1 braille' : 'computer braille';
  await speak(
    `Braille view ready: ${session.totalCells} cells from ${name}, ${gradeName}. Your screen reader sends this to your braille display. Say "pan braille forward" to move along the line.`,
  );
}

/** Pan the live braille view one display-width forward or back. */
export async function panBraille(
  direction: 'forward' | 'back',
  speak: SpeakFn,
): Promise<void> {
  if (!liveSession || !liveDisplay) {
    await speak('No braille view open. Say "show braille" first.');
    return;
  }
  const moved =
    direction === 'forward'
      ? liveSession.panForward()
      : liveSession.panBack();
  if (!moved) {
    await speak(
      direction === 'forward'
        ? 'Already at the end of the braille text.'
        : 'Already at the start of the braille text.',
    );
    return;
  }
  const written = await liveDisplay.write(liveSession.windowCells(), 0);
  if (!written.connected) {
    await speak(written.detail);
    return;
  }
  await speak(`Braille: ${liveSession.statusText()}.`);
}

/**
  * Route the editor cursor to a braille cell: `cellNumber` is 1-based
  * within the visible window, the way cells are counted on the
  * display. The cursor lands on the source character that cell came
  * from, and the source file is shown again.
  */
export async function routeBrailleCursorToCell(
  cellNumber: number,
  speak: SpeakFn,
): Promise<void> {
  if (!liveSession || !liveSource) {
    await speak('No braille view open. Say "show braille" first.');
    return;
  }
  if (!Number.isInteger(cellNumber) || cellNumber < 1) {
    await speak('Which cell? Say route to cell, followed by a cell number from 1.');
    return;
  }
  const globalCell = liveSession.windowStart + cellNumber - 1;
  const pos = liveSession.routeToCell(globalCell);
  if (!pos) {
    await speak(
      `Cell ${cellNumber} is past the end of the braille text.`,
    );
    return;
  }
  const line = liveSource.startLine + pos.line;
  const sourceDoc = await vscode.workspace.openTextDocument(liveSource.uri);
  const sourceEditor = await vscode.window.showTextDocument(sourceDoc);
  const at = new vscode.Position(line, pos.character);
  sourceEditor.selection = new vscode.Selection(at, at);
  await speak(`Cursor at line ${line + 1}, column ${pos.character + 1}.`);
}
