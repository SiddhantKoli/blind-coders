/**
 * Test-gap finder — VS Code wiring for testGapPure.ts.
 *
 * Lists workspace files bounded (one more than the cap, so
 * truncation is stated honestly), excluding dependency,
 * VCS and build folders in the glob, and speaks which
 * source files have no matching test file by name, what
 * share of the project has one, or which test files are
 * orphans. Read-only and offline: only file names are
 * listed, no contents are read, nothing is run, and
 * secret-looking paths are excluded by name in the pure
 * analyser before anything is counted or spoken.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  TEST_GAP_PATH_CAP,
  analyseTestGaps,
  formatNoWorkspaceForTestGaps,
  formatOrphanTests,
  formatTestGaps,
  formatTestedShare,
} from './testGapPure';
import type { TestGapLanguage, TestGapReport } from './testGapPure';

const EXCLUDE_GLOB = '**/{node_modules,.git,dist,out,vendor}/**';

async function loadReport(): Promise<TestGapReport | undefined> {
  if (!vscode.workspace.workspaceFolders?.length) {
    return undefined;
  }
  let uris: vscode.Uri[] = [];
  try {
    uris = await vscode.workspace.findFiles(
      '**/*',
      EXCLUDE_GLOB,
      TEST_GAP_PATH_CAP + 1,
    );
  } catch {
    uris = [];
  }
  const relativePaths = uris.map((uri) =>
    vscode.workspace.asRelativePath(uri, false),
  );
  return analyseTestGaps(relativePaths);
}

async function speakReport(
  speak: SpeakFn,
  language: TestGapLanguage,
  render: (report: TestGapReport) => string,
): Promise<void> {
  const report = await loadReport();
  if (!report) {
    await speak(formatNoWorkspaceForTestGaps(language));
    return;
  }
  await speak(render(report));
}

export async function whichFilesHaveNoTests(
  speak: SpeakFn,
  language: TestGapLanguage = 'en',
): Promise<void> {
  await speakReport(speak, language, (report) =>
    formatTestGaps(report, language),
  );
}

export async function howMuchProjectHasTests(
  speak: SpeakFn,
  language: TestGapLanguage = 'en',
): Promise<void> {
  await speakReport(speak, language, (report) =>
    formatTestedShare(report, language),
  );
}

export async function areThereOrphanTests(
  speak: SpeakFn,
  language: TestGapLanguage = 'en',
): Promise<void> {
  await speakReport(speak, language, (report) =>
    formatOrphanTests(report, language),
  );
}
