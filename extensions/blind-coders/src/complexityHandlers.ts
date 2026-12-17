/**
 * Code complexity reader — VS Code wiring for
 * complexityPure.ts.
 *
 * Measures the active editor's file (unsaved changes
 * included) with the heuristic analyser and speaks the
 * file summary, the single most complex function, or the
 * list of complex functions. Read-only and offline:
 * nothing is run, no AI is called, and only function
 * names, line numbers and counts are ever spoken — never
 * line contents, and secret-looking lines contribute
 * nothing to the count.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  analyseComplexity,
  formatComplexFunctions,
  formatFileComplexity,
  formatMostComplex,
  formatNoFileForComplexity,
  isPythonSource,
} from './complexityPure';
import type {
  ComplexityLanguage,
  FileComplexity,
} from './complexityPure';

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function analyseActiveFile():
  | { analysis: FileComplexity; fileName: string }
  | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return undefined;
  }
  const fileName = baseName(editor.document.fileName);
  const analysis = analyseComplexity(
    editor.document.getText(),
    isPythonSource(editor.document.languageId, fileName),
  );
  return { analysis, fileName };
}

export async function explainFileComplexity(
  speak: SpeakFn,
  language: ComplexityLanguage = 'en',
): Promise<void> {
  const active = analyseActiveFile();
  if (!active) {
    await speak(formatNoFileForComplexity(language));
    return;
  }
  await speak(
    formatFileComplexity(active.analysis, active.fileName, language),
  );
}

export async function mostComplexFunction(
  speak: SpeakFn,
  language: ComplexityLanguage = 'en',
): Promise<void> {
  const active = analyseActiveFile();
  if (!active) {
    await speak(formatNoFileForComplexity(language));
    return;
  }
  await speak(
    formatMostComplex(active.analysis, active.fileName, language),
  );
}

export async function listComplexFunctions(
  speak: SpeakFn,
  language: ComplexityLanguage = 'en',
): Promise<void> {
  const active = analyseActiveFile();
  if (!active) {
    await speak(formatNoFileForComplexity(language));
    return;
  }
  await speak(
    formatComplexFunctions(active.analysis, active.fileName, language),
  );
}
