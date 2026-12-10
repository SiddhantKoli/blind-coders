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
    const clean = l.text.replace(/\t/g, '  ').replace(/[ \t]+$/, '');
    return `${l.line}: ${clean}`;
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
  const endLine = selection.isEmpty
    ? selection.active.line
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
