/**
 * Test-results triage reader — VS Code wiring for
 * testResultsFilePure.ts.
 *
 * Finds a results file that already exists: the active file
 * first when it is a results file, otherwise a bounded list of
 * common locations in the workspace root (test-results.xml,
 * junit.xml, test-results.json, reports/…, test-results/…).
 * There is no recursive crawl. It never runs tests: no file, a
 * malformed file, an unrecognized JSON shape, or a file over
 * the 1 MB cap is answered honestly, naming where it looked.
 * Nothing here edits anything.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatFailedTests,
  formatMalformedTestResultsFile,
  formatNoTestResultsFile,
  formatSlowestTests,
  formatTestResultsSummary,
  isTestResultsFileName,
  MAX_TEST_RESULTS_BYTES,
  parseTestResultsFile,
} from './testResultsFilePure';
import type {
  TestResultsLanguage,
  TestResultsReport,
} from './testResultsFilePure';

/**
 * Bounded candidate locations, relative to the workspace root,
 * most common first. No recursive search beyond this list.
 */
export const TEST_RESULTS_CANDIDATES = [
  'test-results.xml',
  'junit.xml',
  'test-results.json',
  'junit-results.xml',
  'results.xml',
  'results.json',
  'reports/test-results.xml',
  'reports/junit.xml',
  'reports/test-results.json',
  'reports/junit-results.xml',
  'reports/results.xml',
  'reports/results.json',
  'test-results/junit.xml',
  'test-results/results.xml',
  'test-results/results.json',
  'vitest-results.json',
  'jest-results.json',
  'test-report.xml',
  'test-report.json',
] as const;

type LoadResult =
  | { kind: 'report'; report: TestResultsReport }
  | { kind: 'none' }
  | {
      kind: 'unreadable';
      fileName: string;
      reason: 'malformed' | 'unknown-shape' | 'too-large';
    };

async function tryRead(uri: vscode.Uri): Promise<LoadResult | undefined> {
  const fileName = uri.fsPath.split(/[\\/]/).pop() ?? uri.fsPath;
  let stat: vscode.FileStat;
  try {
    stat = await vscode.workspace.fs.stat(uri);
  } catch {
    return undefined;
  }
  if (stat.type & vscode.FileType.Directory) {
    return undefined;
  }
  if (stat.size > MAX_TEST_RESULTS_BYTES) {
    return { kind: 'unreadable', fileName, reason: 'too-large' };
  }
  let bytes: Uint8Array;
  try {
    bytes = await vscode.workspace.fs.readFile(uri);
  } catch {
    return undefined;
  }
  if (bytes.byteLength > MAX_TEST_RESULTS_BYTES) {
    return { kind: 'unreadable', fileName, reason: 'too-large' };
  }
  const parsed = parseTestResultsFile(
    Buffer.from(bytes).toString('utf8'),
    fileName,
  );
  if (parsed.kind === 'report') {
    return { kind: 'report', report: parsed.report };
  }
  return { kind: 'unreadable', fileName, reason: parsed.kind };
}

async function loadTestResults(): Promise<LoadResult> {
  // The active file wins when it is itself a results file, so
  // "explain these test results" reads what is on screen.
  const editor = vscode.window.activeTextEditor;
  if (editor && isTestResultsFileName(editor.document.uri.fsPath)) {
    const active = await tryRead(editor.document.uri);
    if (active) {
      return active;
    }
  }
  const root = vscode.workspace.workspaceFolders?.[0]?.uri;
  if (!root) {
    return { kind: 'none' };
  }
  let unreadable: LoadResult | undefined;
  for (const relative of TEST_RESULTS_CANDIDATES) {
    const uri = vscode.Uri.joinPath(root, ...relative.split('/'));
    const loaded = await tryRead(uri);
    if (!loaded) {
      continue;
    }
    if (loaded.kind === 'report') {
      return loaded;
    }
    // A malformed/unknown candidate does not hide a readable
    // one later in the list; remember the first to name it if
    // nothing readable turns up.
    unreadable ??= loaded;
  }
  return unreadable ?? { kind: 'none' };
}

async function speakLoaded(
  speak: SpeakFn,
  language: TestResultsLanguage,
  render: (report: TestResultsReport) => string,
): Promise<void> {
  const loaded = await loadTestResults();
  if (loaded.kind === 'report') {
    await speak(render(loaded.report));
  } else if (loaded.kind === 'unreadable') {
    await speak(
      formatMalformedTestResultsFile(loaded.fileName, loaded.reason, language),
    );
  } else {
    await speak(
      formatNoTestResultsFile([...TEST_RESULTS_CANDIDATES], language),
    );
  }
}

export async function explainTestResultsFile(
  speak: SpeakFn,
  language: TestResultsLanguage = 'en',
): Promise<void> {
  await speakLoaded(speak, language, (report) =>
    formatTestResultsSummary(report, language),
  );
}

export async function failedTestsInResultsFile(
  speak: SpeakFn,
  language: TestResultsLanguage = 'en',
): Promise<void> {
  await speakLoaded(speak, language, (report) =>
    formatFailedTests(report, language),
  );
}

export async function slowestTestsInResultsFile(
  speak: SpeakFn,
  language: TestResultsLanguage = 'en',
): Promise<void> {
  await speakLoaded(speak, language, (report) =>
    formatSlowestTests(report, language),
  );
}
