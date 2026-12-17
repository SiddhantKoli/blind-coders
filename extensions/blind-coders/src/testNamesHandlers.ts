/**
 * Test-names outline reader — VS Code wiring for
 * testNamesPure.ts.
 *
 * Reads the active editor's text (unsaved changes included)
 * and speaks its test outline, its test counts, or its
 * skipped/focused tests. Read-only and offline: nothing is
 * run, no other file is opened, and a secret-looking or
 * binary path is refused by name before its text is looked
 * at. Test names themselves are redacted and capped in the
 * pure layer before anything is spoken.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  analyseTestNames,
  formatNoFileForTestNames,
  formatSkippedFocused,
  formatTestCount,
  formatTestOutline,
  speakableTestFileName,
} from './testNamesPure';
import type { TestNamesLanguage, TestNamesReport } from './testNamesPure';
import {
  isWorkspaceSearchablePath,
  looksBinaryText,
} from './workspaceSearchPure';

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

async function speakReport(
  speak: SpeakFn,
  language: TestNamesLanguage,
  render: (report: TestNamesReport, fileName: string) => string,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(formatNoFileForTestNames(language));
    return;
  }
  const fileName = baseName(editor.document.fileName);
  const text = editor.document.getText();
  if (!isWorkspaceSearchablePath(fileName) || looksBinaryText(text)) {
    await speak(
      language === 'hi'
        ? `${speakableTestFileName(fileName)} के test names मैं नहीं पढ़ूँगा — यह secret या binary file लगती है।`
        : `I won't read test names from ${speakableTestFileName(fileName)}; it looks like a secret or binary file.`,
    );
    return;
  }
  await speak(render(analyseTestNames(text, fileName), fileName));
}

export async function whatTestsAreInThisFile(
  speak: SpeakFn,
  language: TestNamesLanguage = 'en',
): Promise<void> {
  await speakReport(speak, language, (report, fileName) =>
    formatTestOutline(report, fileName, language),
  );
}

export async function howManyTestsInThisFile(
  speak: SpeakFn,
  language: TestNamesLanguage = 'en',
): Promise<void> {
  await speakReport(speak, language, (report, fileName) =>
    formatTestCount(report, fileName, language),
  );
}

export async function skippedOrFocusedTestsHere(
  speak: SpeakFn,
  language: TestNamesLanguage = 'en',
): Promise<void> {
  await speakReport(speak, language, (report, fileName) =>
    formatSkippedFocused(report, fileName, language),
  );
}
