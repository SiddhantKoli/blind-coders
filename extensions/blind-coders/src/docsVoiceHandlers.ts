/**
 * Comments / TODOs / docstrings by voice (loop 7, FEATURE O).
 *
 * "Add a comment above this line saying …" and "add a TODO …" insert
 * a comment in the file's own syntax directly above the cursor line,
 * at that line's indent, and leave the cursor on the line it was on
 * (now one line lower) so the user keeps their place. "List TODOs"
 * reads the markers in this file, or across the workspace, with file
 * and line for each. "Add a docstring for this function" drops a
 * skeleton — JSDoc above a JavaScript/TypeScript function, a
 * triple-quoted docstring inside a Python one — with the real
 * parameter names and TODO placeholders to dictate over; it refuses
 * when a docstring is already there instead of stacking a second.
 *
 * The workspace TODO scan reads files as bytes (never opens them in
 * the editor), skips dependency/build folders, binary-looking files
 * and anything over half a megabyte, and caps how many files it
 * reads — the spoken list says when the cap cut the scan short, so
 * a partial list is never passed off as complete.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import { detectLanguage, indentUnit } from './codegen';
import {
  buildCommentLine,
  buildDocstringSkeleton,
  commentStyleFor,
  formatTodoList,
  hasDocstring,
  scanTodos,
  todoCommentBody,
} from './docsVoicePure';
import type { TodoItem } from './docsVoicePure';
import { parseFunctionSignature } from './testgen';
import { documentSymbols, enclosingSymbol } from './understand';

/** Files read in one workspace TODO scan before it stops and says so. */
export const TODO_SCAN_FILE_LIMIT = 200;
/** Largest file the workspace TODO scan will read, in bytes. */
export const TODO_SCAN_BYTE_LIMIT = 512 * 1024;

const BINARY_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'pdf', 'zip', 'gz',
  'tar', 'exe', 'dll', 'so', 'dylib', 'class', 'jar', 'woff', 'woff2',
  'ttf', 'otf', 'mp3', 'mp4', 'wav', 'mov', 'vsix', 'node',
]);

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).pop() ?? fsPath;
}

function leadingWhitespace(text: string): string {
  return text.match(/^\s*/)?.[0] ?? '';
}

function allLines(doc: vscode.TextDocument): string[] {
  const lines: string[] = [];
  for (let i = 0; i < doc.lineCount; i++) {
    lines.push(doc.lineAt(i).text);
  }
  return lines;
}

/**
 * Insert one comment line above the cursor line and keep the cursor
 * on its original line. Returns the 1-based line the comment landed
 * on, or undefined when there is no editor or the edit failed.
 */
async function insertCommentAbove(
  body: string,
  speak: SpeakFn,
): Promise<number | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return undefined;
  }
  const doc = editor.document;
  const cursor = editor.selection.active;
  const style = commentStyleFor(
    doc.fileName,
    (doc as { languageId?: string }).languageId,
  );
  const indent = leadingWhitespace(doc.lineAt(cursor.line).text);
  const comment = buildCommentLine(body, style, indent);
  const applied = await editor.edit((edit) => {
    edit.insert(new vscode.Position(cursor.line, 0), `${comment}\n`);
  });
  if (!applied) {
    await speak('I could not add that comment.');
    return undefined;
  }
  const landed = new vscode.Position(cursor.line + 1, cursor.character);
  editor.selection = new vscode.Selection(landed, landed);
  editor.revealRange(new vscode.Range(landed, landed));
  return cursor.line + 1;
}

/** "add a comment above this line saying fix this later" */
export async function addCommentAbove(
  text: string,
  speak: SpeakFn,
): Promise<void> {
  const line = await insertCommentAbove(text, speak);
  if (line !== undefined) {
    await speak(`Comment added above, on line ${line}: ${text.trim()}`);
  }
}

/** "add a TODO fix the token check" — above the cursor line. */
export async function addTodo(
  text: string | undefined,
  speak: SpeakFn,
): Promise<void> {
  const body = todoCommentBody(text);
  const line = await insertCommentAbove(body, speak);
  if (line !== undefined) {
    await speak(
      body === 'TODO:'
        ? `TODO added above, on line ${line}. Dictate what it is for.`
        : `TODO added above, on line ${line}: ${body.slice('TODO: '.length)}`,
    );
  }
}

/** TODOs in the active file, spoken with line numbers. */
async function listTodosInFile(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open. Say "list TODOs in the workspace" to search everywhere.');
    return;
  }
  const doc = editor.document;
  const items = scanTodos(allLines(doc));
  await speak(formatTodoList(items, `in ${baseName(doc.fileName)}`));
}

/** TODOs across the workspace, spoken with file and line. */
async function listTodosInWorkspace(speak: SpeakFn): Promise<void> {
  const uris = await vscode.workspace.findFiles(
    '**/*',
    '**/{node_modules,.git,out,dist,build,.vscode-test}/**',
    TODO_SCAN_FILE_LIMIT + 1,
  );
  const capped = uris.length > TODO_SCAN_FILE_LIMIT;
  const items: TodoItem[] = [];
  for (const uri of uris.slice(0, TODO_SCAN_FILE_LIMIT)) {
    const ext = (uri.fsPath.split('.').pop() ?? '').toLowerCase();
    if (BINARY_EXTENSIONS.has(ext)) {
      continue;
    }
    let bytes: Uint8Array;
    try {
      bytes = await vscode.workspace.fs.readFile(uri);
    } catch {
      continue;
    }
    if (bytes.length > TODO_SCAN_BYTE_LIMIT || bytes.includes(0)) {
      continue;
    }
    const text = Buffer.from(bytes).toString('utf8');
    const display =
      typeof vscode.workspace.asRelativePath === 'function'
        ? vscode.workspace.asRelativePath(uri)
        : baseName(uri.fsPath);
    items.push(...scanTodos(text.split(/\r?\n/), display));
  }
  items.sort(
    (a, b) =>
      (a.file ?? '').localeCompare(b.file ?? '') || a.line - b.line,
  );
  const scope = capped
    ? `in the first ${TODO_SCAN_FILE_LIMIT} files of the workspace (the scan stopped there)`
    : 'in the workspace';
  await speak(formatTodoList(items, scope));
}

/** "list TODOs" (this file) / "list TODOs in the workspace". */
export async function listTodos(
  scope: 'file' | 'workspace',
  speak: SpeakFn,
): Promise<void> {
  if (scope === 'workspace') {
    await listTodosInWorkspace(speak);
    return;
  }
  await listTodosInFile(speak);
}

/**
 * The function the cursor is in, from the symbol provider when the
 * language has one, else a regex scan upward for the nearest
 * signature at or above the cursor — enough to place a skeleton,
 * never presented as a parse. The scan stops at a dedented line
 * boundary only by distance: 200 lines up is the honest limit.
 */
async function functionAtCursor(
  doc: vscode.TextDocument,
  cursor: vscode.Position,
): Promise<{ name: string; line: number; params: string[] } | undefined> {
  const language = detectLanguage(
    doc.fileName,
    (doc as { languageId?: string }).languageId,
  );
  const symbols = await documentSymbols(doc.uri);
  const symbol = symbols
    ? enclosingSymbol(symbols, cursor, true)
    : undefined;
  if (symbol) {
    const startLine = symbol.range.start.line;
    const head: string[] = [];
    for (let i = startLine; i <= Math.min(startLine + 2, doc.lineCount - 1); i++) {
      head.push(doc.lineAt(i).text);
    }
    const signature = parseFunctionSignature(head.join('\n'), language);
    return {
      name: signature?.name ?? symbol.name,
      line: startLine,
      params: signature?.params ?? [],
    };
  }
  for (let i = cursor.line; i >= Math.max(0, cursor.line - 200); i--) {
    const signature = parseFunctionSignature(
      doc.lineAt(i).text.trim(),
      language,
    );
    if (signature) {
      return { name: signature.name, line: i, params: signature.params };
    }
  }
  return undefined;
}

/** "add a docstring for this function" — a skeleton, never invented prose. */
export async function addDocstring(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const doc = editor.document;
  const cursor = editor.selection.active;
  const fn = await functionAtCursor(doc, cursor);
  if (!fn) {
    await speak(
      'Move the cursor inside a function, then ask again — I could not find a function here.',
    );
    return;
  }
  const language = detectLanguage(
    doc.fileName,
    (doc as { languageId?: string }).languageId,
  );
  const lines = allLines(doc);
  if (hasDocstring(lines, fn.line, language)) {
    await speak(`${fn.name} already has a docstring, so I did not add another.`);
    return;
  }
  const options = editor.options ?? {};
  const unit = indentUnit(
    options.insertSpaces !== false,
    typeof options.tabSize === 'number' ? options.tabSize : 2,
  );
  const indent = leadingWhitespace(doc.lineAt(fn.line).text);
  const skeleton = buildDocstringSkeleton(
    fn.name,
    fn.params,
    language,
    indent,
    unit,
  );
  // Python: the docstring is the first body line, after the def line
  // (and after any continuation of a split signature, which ends at
  // the first line closing with a colon).
  let insertLine = fn.line;
  if (language === 'python') {
    insertLine = fn.line + 1;
    while (
      insertLine < doc.lineCount &&
      !doc.lineAt(insertLine - 1).text.trimEnd().endsWith(':')
    ) {
      insertLine += 1;
    }
  }
  const applied = await editor.edit((edit) => {
    edit.insert(
      new vscode.Position(insertLine, 0),
      `${skeleton.join('\n')}\n`,
    );
  });
  if (!applied) {
    await speak('I could not add that docstring.');
    return;
  }
  const landed = new vscode.Position(insertLine, indent.length);
  editor.selection = new vscode.Selection(landed, landed);
  editor.revealRange(new vscode.Range(landed, landed));
  const paramNote = fn.params.length
    ? ` It lists ${fn.params.length} parameter${fn.params.length === 1 ? '' : 's'}: ${fn.params.join(', ')}.`
    : '';
  await speak(
    `Docstring skeleton added for ${fn.name} on line ${insertLine + 1}.${paramNote} Fill in the TODO lines.`,
  );
}
