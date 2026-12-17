/**
 * Imports by voice — VS Code wiring for importVoicePure.ts
 * (loop 14, FEATURE AG).
 *
 * "List imports" speaks the open file's imports grouped
 * built-in / external packages / local files, "go to import
 * react" jumps to that import line and reads it, and "any
 * unused imports" answers from the editor's own diagnostics
 * first and a labelled name-usage scan second. Nothing here
 * edits the file: removal is the existing "organize imports"
 * language-server action, which the unused answer points at
 * instead of duplicating. Asked in Hindi, answers are spoken
 * in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  findUnusedByScan,
  formatImportAmbiguous,
  formatImportJump,
  formatImportList,
  formatImportMissing,
  formatNoEditor,
  formatUnsupported,
  formatUnusedImports,
  importFamilyFor,
  parseImports,
  resolveImport,
  unusedFromDiagnostics,
} from './importVoicePure';
import type {
  DiagnosticLike,
  ImportEntry,
  ImportFamily,
  ImportLanguage,
} from './importVoicePure';

interface ImportContext {
  editor: vscode.TextEditor;
  fileName: string;
  family: ImportFamily;
  text: string;
  entries: ImportEntry[];
}

async function importContext(
  speak: SpeakFn,
  language: ImportLanguage,
): Promise<ImportContext | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(formatNoEditor(language));
    return undefined;
  }
  const fileName =
    editor.document.fileName.split(/[\\/]/).pop() ?? editor.document.fileName;
  const family = importFamilyFor(
    editor.document.languageId,
    editor.document.fileName,
  );
  if (!family) {
    await speak(formatUnsupported(fileName, language));
    return undefined;
  }
  const text = editor.document.getText();
  return {
    editor,
    fileName,
    family,
    text,
    entries: parseImports(text, family),
  };
}

/** "List imports / what does this file import". */
export async function listImports(
  speak: SpeakFn,
  language: ImportLanguage = 'en',
): Promise<void> {
  const context = await importContext(speak, language);
  if (!context) {
    return;
  }
  await speak(
    formatImportList(
      context.fileName,
      context.family,
      context.entries,
      language,
    ),
  );
}

function jumpTo(context: ImportContext, entry: ImportEntry): string {
  const lineText = context.editor.document.lineAt(entry.line).text;
  const column = lineText.length - lineText.trimStart().length;
  const position = new vscode.Position(entry.line, column);
  context.editor.selection = new vscode.Selection(position, position);
  context.editor.revealRange(new vscode.Range(position, position));
  return lineText;
}

/**
 * "Go to import react / go to the fs import". With no name
 * (the palette command) it lands on the first import and says
 * how many there are. Ambiguous and missing names move nothing.
 */
export async function goToImport(
  name: string | undefined,
  speak: SpeakFn,
  language: ImportLanguage = 'en',
): Promise<void> {
  const context = await importContext(speak, language);
  if (!context) {
    return;
  }
  if (!name) {
    const first = context.entries[0];
    if (!first) {
      await speak(
        formatImportList(
          context.fileName,
          context.family,
          context.entries,
          language,
        ),
      );
      return;
    }
    const lineText = jumpTo(context, first);
    const count =
      language === 'hi'
        ? ` ${context.fileName} में कुल ${context.entries.length} imports हैं; किसी खास import के लिए कहें: go to import, फिर नाम।`
        : ` ${context.fileName} has ${context.entries.length} imports in all; say go to import and a name for a specific one.`;
    await speak(`${formatImportJump(first, lineText, language)}.${count}`);
    return;
  }
  const resolution = resolveImport(context.entries, name);
  if (resolution.kind === 'ambiguous') {
    await speak(formatImportAmbiguous(name, resolution.candidates, language));
    return;
  }
  if (resolution.kind === 'missing') {
    await speak(formatImportMissing(name, context.entries, language));
    return;
  }
  const lineText = jumpTo(context, resolution.entry);
  await speak(formatImportJump(resolution.entry, lineText, language));
}

function diagnosticLikes(uri: vscode.Uri): DiagnosticLike[] {
  let diagnostics: readonly vscode.Diagnostic[] = [];
  try {
    diagnostics = vscode.languages.getDiagnostics(uri) ?? [];
  } catch {
    diagnostics = [];
  }
  return diagnostics.map((diagnostic) => ({
    message: diagnostic.message,
    line: diagnostic.range.start.line,
    tags: diagnostic.tags ? [...diagnostic.tags] : undefined,
    code:
      typeof diagnostic.code === 'object'
        ? diagnostic.code.value
        : diagnostic.code,
  }));
}

/**
 * "Any unused imports" — diagnostics first, name scan second,
 * the answer always says which. Never deletes anything.
 */
export async function checkUnusedImports(
  speak: SpeakFn,
  language: ImportLanguage = 'en',
): Promise<void> {
  const context = await importContext(speak, language);
  if (!context) {
    return;
  }
  const fromDiagnostics = unusedFromDiagnostics(
    context.entries,
    diagnosticLikes(context.editor.document.uri),
  );
  const fromScan = findUnusedByScan(
    context.text,
    context.family,
    context.entries,
  );
  await speak(
    formatUnusedImports(
      context.fileName,
      context.family,
      context.entries,
      fromDiagnostics,
      fromScan,
      language,
    ),
  );
}
