/**
 * File-format info and safe conversion — VS Code wiring for
 * fileFormatPure.ts (loop 15, FEATURE AI).
 *
 * "What indentation does this file use", "what line endings" and
 * "file info" are spoken from the document text itself (encoding
 * from the editor's own `document.encoding`, spoken as unknown when
 * the editor does not report one). Conversions never apply on the
 * ask: they preview the exact line count (and indent width) and
 * register a pending confirmation, so a bare yes/no — Hindi
 * included — answers the preview. The yes re-checks that the file
 * is unchanged since the preview, then applies one editor edit, so
 * a single undo takes the whole conversion back. Asked in Hindi,
 * answers are spoken in Hindi.
 *
 * Honest limit: VS Code normalises a document to one line ending
 * when it opens, so a mixed-ending file usually reads as its
 * majority ending here; the pure detector counts mixed endings
 * whenever the text it is given really contains both.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  analyzeFileFormat,
  formatConversionCancelled,
  formatConversionDone,
  formatConversionPreview,
  formatConversionStale,
  formatFileFormatNoEditor,
  formatFileInfo,
  formatIndentation,
  formatLineEndings,
  formatNoPendingConversion,
  formatNothingToConvert,
  planConversion,
} from './fileFormatPure';
import type {
  ConversionPlan,
  FileFormatConversionKind,
  FileFormatLanguage,
} from './fileFormatPure';
import { clearPendingConfirm, setPendingConfirm } from './pendingConfirm';

interface PendingConversion {
  uri: string;
  fileName: string;
  version: number;
  text: string;
  plan: ConversionPlan;
  language: FileFormatLanguage;
}

let pendingConversion: PendingConversion | undefined;

interface FormatContext {
  editor: vscode.TextEditor;
  fileName: string;
  text: string;
  languageId: string;
}

async function formatContext(
  speak: SpeakFn,
  language: FileFormatLanguage,
): Promise<FormatContext | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(formatFileFormatNoEditor(language));
    return undefined;
  }
  const fileName =
    editor.document.fileName.split(/[\\/]/).pop() ?? editor.document.fileName;
  return {
    editor,
    fileName,
    text: editor.document.getText(),
    languageId: effectiveLanguageId(editor.document),
  };
}

/**
 * Language for the content-aware skips. The editor's language id
 * wins, except that a .md/.yaml file is treated as markdown/YAML
 * for hard-break and block-scalar purposes even if some other
 * language mode was forced onto it.
 */
function effectiveLanguageId(document: vscode.TextDocument): string {
  const name = document.fileName.toLowerCase();
  if (/\.(md|markdown)$/.test(name)) {
    return 'markdown';
  }
  if (/\.(yml|yaml)$/.test(name)) {
    return 'yaml';
  }
  return document.languageId;
}

/** "What indentation does this file use / tabs or spaces". */
export async function indentationInfo(
  speak: SpeakFn,
  language: FileFormatLanguage = 'en',
): Promise<void> {
  const context = await formatContext(speak, language);
  if (!context) {
    return;
  }
  await speak(
    formatIndentation(
      context.fileName,
      analyzeFileFormat(context.text).indentation,
      language,
    ),
  );
}

/** "What line endings / LF or CRLF". */
export async function lineEndingsInfo(
  speak: SpeakFn,
  language: FileFormatLanguage = 'en',
): Promise<void> {
  const context = await formatContext(speak, language);
  if (!context) {
    return;
  }
  await speak(
    formatLineEndings(
      context.fileName,
      analyzeFileFormat(context.text).lineEndings,
      language,
    ),
  );
}

/** "File info" — language, lines, size, encoding, format facts. */
export async function fileInfo(
  speak: SpeakFn,
  language: FileFormatLanguage = 'en',
): Promise<void> {
  const context = await formatContext(speak, language);
  if (!context) {
    return;
  }
  const encoding = (
    context.editor.document as { encoding?: string }
  ).encoding;
  await speak(
    formatFileInfo(
      {
        fileName: context.fileName,
        languageId: context.editor.document.languageId,
        encoding,
      },
      analyzeFileFormat(context.text),
      language,
    ),
  );
}

function editorTabSize(editor: vscode.TextEditor): number {
  const fromOptions = Number(editor.options.tabSize);
  if (Number.isFinite(fromOptions) && fromOptions >= 1) {
    return Math.min(8, Math.round(fromOptions));
  }
  const configured = vscode.workspace
    .getConfiguration('editor')
    .get<number>('tabSize', 4);
  return Number.isFinite(configured) && configured >= 1
    ? Math.min(8, Math.round(configured))
    : 4;
}

/**
 * A conversion ask — preview only. The width is the file's own
 * detected space width when it has one, else the editor's tab
 * size; the preview says which number will be used either way.
 * Nothing changes until the user answers yes.
 */
export async function proposeConversion(
  kind: FileFormatConversionKind,
  speak: SpeakFn,
  language: FileFormatLanguage = 'en',
): Promise<void> {
  const context = await formatContext(speak, language);
  if (!context) {
    return;
  }
  const detectedWidth = analyzeFileFormat(context.text).indentation.width;
  const plan = planConversion(context.text, kind, {
    width: detectedWidth ?? editorTabSize(context.editor),
    languageId: context.languageId,
  });
  if (plan.linesChanged === 0) {
    // A fresh ask supersedes any older preview, even when the
    // answer is "nothing to change" — a later yes must not apply
    // a stale plan the user has moved on from.
    pendingConversion = undefined;
    clearPendingConfirm('fileFormatConversion');
    await speak(formatNothingToConvert(plan, context.fileName, language));
    return;
  }
  const replaced = pendingConversion !== undefined;
  pendingConversion = {
    uri: context.editor.document.uri.toString(),
    fileName: context.fileName,
    version: context.editor.document.version,
    text: context.text,
    plan,
    language,
  };
  setPendingConfirm('fileFormatConversion');
  const replacedNote = replaced
    ? language === 'hi'
      ? ' यह पिछले प्रीव्यू की जगह लेता है।'
      : ' This replaces the earlier preview.'
    : '';
  await speak(
    formatConversionPreview(plan, context.fileName, language) + replacedNote,
  );
}

/**
 * "Yes / confirm conversion" — apply the previewed conversion as
 * one undoable edit, after re-checking the file is exactly as it
 * was at preview time. Any change drops the preview untouched.
 */
export async function confirmConversion(
  speak: SpeakFn,
  language: FileFormatLanguage = 'en',
): Promise<void> {
  const pending = pendingConversion;
  if (!pending) {
    await speak(formatNoPendingConversion(language));
    return;
  }
  pendingConversion = undefined;
  clearPendingConfirm('fileFormatConversion');
  const editor = vscode.window.activeTextEditor;
  if (
    !editor ||
    editor.document.uri.toString() !== pending.uri ||
    editor.document.version !== pending.version ||
    editor.document.getText() !== pending.text
  ) {
    await speak(formatConversionStale(pending.fileName, pending.language));
    return;
  }
  const applied = await editor.edit((builder) => {
    if (pending.plan.targetEol) {
      builder.setEndOfLine(
        pending.plan.targetEol === 'crlf'
          ? vscode.EndOfLine.CRLF
          : vscode.EndOfLine.LF,
      );
      return;
    }
    for (const edit of pending.plan.edits) {
      builder.replace(
        new vscode.Range(
          new vscode.Position(edit.line, edit.start),
          new vscode.Position(edit.line, edit.end),
        ),
        edit.newText,
      );
    }
  });
  if (!applied) {
    await speak(
      pending.language === 'hi'
        ? 'रूपांतरण लगाया नहीं जा सका — edit असफल रहा। कुछ नहीं बदला।'
        : 'The conversion could not be applied — the edit failed. Nothing was changed.',
    );
    return;
  }
  await speak(
    formatConversionDone(pending.plan, pending.fileName, pending.language),
  );
}

/** "No / cancel conversion" — drop the preview, change nothing. */
export async function cancelConversion(
  speak: SpeakFn,
  language: FileFormatLanguage = 'en',
): Promise<void> {
  const pending = pendingConversion;
  if (!pending) {
    await speak(formatNoPendingConversion(language));
    return;
  }
  pendingConversion = undefined;
  clearPendingConfirm('fileFormatConversion');
  await speak(formatConversionCancelled(pending.language));
}
