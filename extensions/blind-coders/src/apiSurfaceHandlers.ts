/**
 * Public API surface reader — VS Code wiring for
 * apiSurfacePure.ts.
 *
 * Reads the active editor's file (unsaved changes
 * included) and speaks its grouped export surface, only
 * its exported functions, or its default export (honestly
 * saying when there is none). Read-only and offline:
 * nothing is run, no AI is called, re-exports are named
 * but never followed, and constant values are never
 * spoken — names and kinds only.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  analyseApiSurface,
  formatApiSurface,
  formatDefaultExport,
  formatExportedFunctions,
  formatNoFileForApiSurface,
  isPythonApiSource,
} from './apiSurfacePure';
import type { ApiSurface, ApiSurfaceLanguage } from './apiSurfacePure';

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function analyseActiveFile():
  | { surface: ApiSurface; fileName: string }
  | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return undefined;
  }
  const fileName = baseName(editor.document.fileName);
  const surface = analyseApiSurface(
    editor.document.getText(),
    isPythonApiSource(editor.document.languageId, fileName),
  );
  return { surface, fileName };
}

export async function explainPublicApi(
  speak: SpeakFn,
  language: ApiSurfaceLanguage = 'en',
): Promise<void> {
  const active = analyseActiveFile();
  if (!active) {
    await speak(formatNoFileForApiSurface(language));
    return;
  }
  await speak(formatApiSurface(active.surface, active.fileName, language));
}

export async function listExportedFunctions(
  speak: SpeakFn,
  language: ApiSurfaceLanguage = 'en',
): Promise<void> {
  const active = analyseActiveFile();
  if (!active) {
    await speak(formatNoFileForApiSurface(language));
    return;
  }
  await speak(
    formatExportedFunctions(active.surface, active.fileName, language),
  );
}

export async function whatIsDefaultExport(
  speak: SpeakFn,
  language: ApiSurfaceLanguage = 'en',
): Promise<void> {
  const active = analyseActiveFile();
  if (!active) {
    await speak(formatNoFileForApiSurface(language));
    return;
  }
  await speak(
    formatDefaultExport(active.surface, active.fileName, language),
  );
}
