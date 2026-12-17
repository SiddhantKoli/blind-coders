/**
 * CSV/TSV table handlers — VS Code wiring for csvTablePure.ts
 * (loop 15, FEATURE AH).
 *
 * "How many rows and columns", "read this / next / previous
 * row", "go to row 5", "read column age" and "find row where
 * city is Mumbai". The cursor moves to the start of the row
 * read, so the next step continues from there and other
 * commands (read this line, spell this word) agree with what
 * was just heard. Stepping past either end says so and nothing
 * moves. Anything that is not .csv/.tsv is refused by name.
 * Asked in Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  MAX_CSV_CHARS,
  csvFailure,
  detectCsvKind,
  findCsvColumn,
  findCsvRows,
  formatColumnLookupFailure,
  formatCsvColumn,
  formatCsvEdge,
  formatCsvFind,
  formatCsvRow,
  formatCsvRowMissing,
  formatCsvStats,
  parseCsvTable,
  resolveCsvRow,
} from './csvTablePure';
import type { CsvDirection, CsvLanguage, CsvTable } from './csvTablePure';

interface EditorTable {
  editor: vscode.TextEditor;
  table: CsvTable;
  cursorLine: number;
}

async function editorTable(
  speak: SpeakFn,
  language: CsvLanguage,
): Promise<EditorTable | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(csvFailure('noFile', language));
    return undefined;
  }
  const doc = editor.document;
  const kind = detectCsvKind(doc.fileName, doc.languageId);
  if (!kind) {
    const baseName = doc.fileName.split(/[\\/]/).pop() ?? doc.fileName;
    await speak(csvFailure('notCsv', language, baseName));
    return undefined;
  }
  // Join only up to just past the parser's character cap, so a
  // huge file is capped (and announced partial) instead of being
  // copied whole; line numbers inside the cap stay exact.
  const lines: string[] = [];
  let chars = 0;
  for (let i = 0; i < doc.lineCount && chars <= MAX_CSV_CHARS; i++) {
    const line = doc.lineAt(i).text;
    lines.push(line);
    chars += line.length + 1;
  }
  const table = parseCsvTable(lines.join('\n'), kind);
  if (!table) {
    await speak(csvFailure('empty', language));
    return undefined;
  }
  return {
    editor,
    table,
    cursorLine: editor.selection.active.line,
  };
}

function moveToRow(context: EditorTable, rowNumber: number): void {
  const row =
    rowNumber === 0
      ? context.table.headerRow
      : context.table.rows[rowNumber - 1];
  const position = new vscode.Position(row.startLine, 0);
  context.editor.selection = new vscode.Selection(position, position);
  context.editor.revealRange(new vscode.Range(position, position));
}

/**
 * In a capped huge file, a cursor past the rows read cannot be
 * answered honestly as "this row" — say where the read stopped.
 */
async function beyondCap(
  context: EditorTable,
  speak: SpeakFn,
  language: CsvLanguage,
): Promise<boolean> {
  const { table, cursorLine } = context;
  const last = table.rows[table.rows.length - 1] ?? table.headerRow;
  if (!table.truncated || cursorLine <= last.endLine) {
    return false;
  }
  await speak(
    language === 'hi'
      ? `Cursor पढ़ी गई rows से आगे है। यह फ़ाइल बहुत बड़ी है: सिर्फ़ पहली ${table.rows.length} rows पढ़ी गईं।`
      : `The cursor is past the rows read. This file is huge: only the first ${table.rows.length} rows were read.`,
  );
  return true;
}

/** "Read this / next / previous row" — move and speak. */
export async function readCsvRow(
  direction: CsvDirection,
  speak: SpeakFn,
  language: CsvLanguage = 'en',
): Promise<void> {
  const context = await editorTable(speak, language);
  if (!context || (await beyondCap(context, speak, language))) {
    return;
  }
  const rowNumber = resolveCsvRow(
    context.table,
    context.cursorLine,
    direction,
  );
  if (rowNumber === undefined) {
    await speak(
      formatCsvEdge(
        context.table,
        direction === 'next' ? 'next' : 'previous',
        language,
      ),
    );
    return;
  }
  moveToRow(context, rowNumber);
  await speak(formatCsvRow(context.table, rowNumber, language));
}

/** "Go to row 5" (0 is the header, -1 the last data row). */
export async function goToCsvRow(
  row: number,
  speak: SpeakFn,
  language: CsvLanguage = 'en',
): Promise<void> {
  const context = await editorTable(speak, language);
  if (!context) {
    return;
  }
  const rowNumber = row === -1 ? context.table.rows.length : row;
  if (rowNumber < 0 || rowNumber > context.table.rows.length) {
    await speak(formatCsvRowMissing(context.table, row, language));
    return;
  }
  if (row === -1 && context.table.rows.length === 0) {
    await speak(formatCsvRowMissing(context.table, 1, language));
    return;
  }
  moveToRow(context, rowNumber);
  await speak(formatCsvRow(context.table, rowNumber, language));
}

/** "How many rows and columns" / "list columns". */
export async function csvStats(
  speak: SpeakFn,
  language: CsvLanguage = 'en',
): Promise<void> {
  const context = await editorTable(speak, language);
  if (!context) {
    return;
  }
  await speak(formatCsvStats(context.table, language));
}

/** "Read column age" — values capped, numeric summary if earned. */
export async function readCsvColumn(
  name: string,
  speak: SpeakFn,
  language: CsvLanguage = 'en',
): Promise<void> {
  const context = await editorTable(speak, language);
  if (!context) {
    return;
  }
  const lookup = findCsvColumn(context.table, name);
  if (lookup.kind !== 'found') {
    await speak(
      formatColumnLookupFailure(context.table, name, lookup, language),
    );
    return;
  }
  await speak(formatCsvColumn(context.table, lookup.index, language));
}

/** "Find row where city is Mumbai" — exact match, first row read. */
export async function findCsvRow(
  column: string,
  value: string,
  speak: SpeakFn,
  language: CsvLanguage = 'en',
): Promise<void> {
  const context = await editorTable(speak, language);
  if (!context) {
    return;
  }
  const lookup = findCsvColumn(context.table, column);
  if (lookup.kind !== 'found') {
    await speak(
      formatColumnLookupFailure(context.table, column, lookup, language),
    );
    return;
  }
  const { matches } = findCsvRows(context.table, lookup.index, value);
  if (matches.length > 0) {
    moveToRow(context, matches[0]);
  }
  await speak(
    formatCsvFind(context.table, lookup.index, value, matches, language),
  );
}
