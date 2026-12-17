/**
 * JSON/YAML key-navigation handlers — VS Code wiring for
 * jsonNavPure.ts (loop 14, FEATURE AE).
 *
 * "What keys are here", "go to key scripts", "what is the value of
 * version", "where am I in this JSON", "next key": the structure of
 * a config file, spoken and walked by voice. Only .json, .jsonc,
 * .yaml and .yml files (or those language ids) are navigated —
 * anything else, including object literals in code, is refused
 * plainly rather than guessed at, and a file that does not parse is
 * refused with its line. Secret-looking values are never spoken
 * (see jsonNavPure.ts). Asked in Hindi, answers are spoken back in
 * Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  contextObjectAt,
  detectDataKind,
  entryAtCursor,
  findDataKey,
  formatDataJump,
  formatDataKeys,
  formatDataValue,
  formatDataWhereAmI,
  jsonNavFailure,
  parseDataDocument,
  stepDataKey,
} from './jsonNavPure';
import type { DataNode, JsonNavLanguage } from './jsonNavPure';

interface DataContext {
  editor: vscode.TextEditor;
  root: DataNode;
  line: number;
  column: number;
}

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).pop() ?? fsPath;
}

/**
 * The parsed structure at the cursor, or undefined after speaking
 * why not (no file, not JSON/YAML, or malformed with its line).
 */
async function resolveData(
  language: JsonNavLanguage,
  speak: SpeakFn,
): Promise<DataContext | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(jsonNavFailure('noFile', language));
    return undefined;
  }
  const document = editor.document;
  const kind = detectDataKind(document.fileName, document.languageId);
  if (!kind) {
    await speak(
      jsonNavFailure('notData', language, baseName(document.fileName)),
    );
    return undefined;
  }
  const parsed = parseDataDocument(document.getText(), kind);
  if (!parsed.ok) {
    const detail =
      language === 'hi'
        ? `लाइन ${parsed.line + 1}: ${parsed.error}।`
        : `Line ${parsed.line + 1}: ${parsed.error}.`;
    await speak(jsonNavFailure('malformed', language, detail));
    return undefined;
  }
  const position = editor.selection.active;
  return {
    editor,
    root: parsed.root,
    line: position.line,
    column: position.character,
  };
}

function jumpTo(ctx: DataContext, entry: DataNode): void {
  const position = new vscode.Position(entry.line, entry.column);
  ctx.editor.selection = new vscode.Selection(position, position);
  ctx.editor.revealRange(new vscode.Range(position, position));
}

/** "What keys are here" / "list keys in this object". */
export async function listDataKeys(
  speak: SpeakFn,
  language: JsonNavLanguage = 'en',
): Promise<void> {
  const ctx = await resolveData(language, speak);
  if (!ctx) {
    return;
  }
  const context = contextObjectAt(ctx.root, ctx.line, ctx.column);
  if (!context) {
    await speak(jsonNavFailure('notObject', language));
    return;
  }
  await speak(formatDataKeys(context, language));
}

/** "Go to key scripts" / "go to the name key". */
export async function goToDataKey(
  name: string,
  speak: SpeakFn,
  language: JsonNavLanguage = 'en',
): Promise<void> {
  const ctx = await resolveData(language, speak);
  if (!ctx) {
    return;
  }
  const entry = findDataKey(ctx.root, name, ctx.line, ctx.column);
  if (!entry) {
    await speak(jsonNavFailure('keyNotFound', language, name));
    return;
  }
  jumpTo(ctx, entry);
  await speak(formatDataJump(entry, language));
}

/** "What is the value of version" (or of the key at the cursor). */
export async function dataKeyValue(
  name: string | undefined,
  speak: SpeakFn,
  language: JsonNavLanguage = 'en',
): Promise<void> {
  const ctx = await resolveData(language, speak);
  if (!ctx) {
    return;
  }
  const entry = name
    ? findDataKey(ctx.root, name, ctx.line, ctx.column)
    : entryAtCursor(ctx.root, ctx.line, ctx.column);
  if (!entry) {
    await speak(
      name
        ? jsonNavFailure('keyNotFound', language, name)
        : jsonNavFailure('noEntry', language),
    );
    return;
  }
  await speak(formatDataValue(entry, language));
}

/** "Where am I in this JSON" — the key-path breadcrumb. */
export async function dataWhereAmI(
  speak: SpeakFn,
  language: JsonNavLanguage = 'en',
): Promise<void> {
  const ctx = await resolveData(language, speak);
  if (!ctx) {
    return;
  }
  await speak(formatDataWhereAmI(ctx.root, ctx.line, ctx.column, language));
}

/** "Next key" / "previous key" at the same level. */
export async function stepToDataKey(
  direction: 'next' | 'previous',
  speak: SpeakFn,
  language: JsonNavLanguage = 'en',
): Promise<void> {
  const ctx = await resolveData(language, speak);
  if (!ctx) {
    return;
  }
  const result = stepDataKey(ctx.root, ctx.line, ctx.column, direction);
  if (!result.ok) {
    if (result.reason === 'edge') {
      await speak(
        jsonNavFailure(
          direction === 'next' ? 'edgeNext' : 'edgePrevious',
          language,
          result.entry?.key,
        ),
      );
    } else {
      await speak(jsonNavFailure(result.reason, language));
    }
    return;
  }
  jumpTo(ctx, result.entry);
  await speak(formatDataJump(result.entry, language, direction));
}
