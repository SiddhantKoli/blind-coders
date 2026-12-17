/**
 * SQL query reader — VS Code wiring for sqlPure.ts.
 *
 * "Explain this query" reads the selection when it holds SQL,
 * else the statement at the cursor in a .sql file, else the SQL
 * inside the string literal at the cursor (a query built in code),
 * else raw SQL on the cursor line. "What tables does this query
 * use" and "is this query destructive" answer the same query more
 * narrowly. Deterministic and offline: no AI call, and the query
 * is never executed — there is no database connection anywhere in
 * this path, only a description spoken aloud. Asked in Hindi,
 * answers are spoken in Hindi. Nothing here edits anything.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  explainSql as explainParsed,
  extractSqlAtCursor,
  findSqlInSelection,
  formatSqlDestructive,
  formatSqlNoEditor,
  formatSqlNotFound,
  formatSqlTables,
  formatSqlUnsupported,
  parseSql,
} from './sqlPure';
import type { SqlInfo, SqlLanguage } from './sqlPure';

/** The SQL the user means: selection first, then the cursor. */
function sqlAtCursor(): string | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return undefined;
  }
  const selection = editor.selection;
  if (!selection.isEmpty) {
    const selected = findSqlInSelection(
      editor.document.getText(selection),
    );
    if (selected) {
      return selected;
    }
  }
  const document = editor.document;
  const sqlFile =
    document.languageId === 'sql' ||
    document.fileName.toLowerCase().endsWith('.sql');
  const text = document.getText();
  // Offset of the cursor in the full text, counted by lines so it
  // matches the text exactly whatever the line endings are.
  let offset = selection.active.character;
  let line = 0;
  for (let i = 0; i < text.length && line < selection.active.line; i += 1) {
    if (text[i] === '\n') {
      line += 1;
      offset = i + 1 + selection.active.character;
    }
  }
  return extractSqlAtCursor(text, offset, sqlFile);
}

async function withSql(
  speak: SpeakFn,
  language: SqlLanguage,
  use: (info: SqlInfo) => string,
): Promise<void> {
  if (!vscode.window.activeTextEditor) {
    await speak(formatSqlNoEditor(language));
    return;
  }
  const sql = sqlAtCursor();
  if (!sql) {
    await speak(formatSqlNotFound(language));
    return;
  }
  const parsed = parseSql(sql);
  if (!parsed.ok) {
    await speak(formatSqlUnsupported(parsed.error, language));
    return;
  }
  await speak(use(parsed.info));
}

/** "Explain this query" / "what does this SQL do". */
export async function explainSql(
  speak: SpeakFn,
  language: SqlLanguage = 'en',
): Promise<void> {
  await withSql(speak, language, (info) => explainParsed(info, language));
}

/** "What tables does this query use". */
export async function sqlTables(
  speak: SpeakFn,
  language: SqlLanguage = 'en',
): Promise<void> {
  await withSql(speak, language, (info) => formatSqlTables(info, language));
}

/** "Is this query destructive" — delete/drop/truncate/update-no-where. */
export async function sqlDestructive(
  speak: SpeakFn,
  language: SqlLanguage = 'en',
): Promise<void> {
  await withSql(speak, language, (info) =>
    formatSqlDestructive(info, language),
  );
}
