/**
 * Test coverage reader — VS Code wiring for coveragePure.ts.
 *
 * Finds an existing coverage report in the workspace
 * (coverage/coverage-summary.json, coverage-final.json, lcov.info,
 * cobertura XML, in that priority) and speaks it. It never runs
 * tests and never generates a report: no report, or only a
 * malformed one, is answered honestly with a generic hint.
 * Nothing here edits anything.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatCoverageNoEditor,
  formatCoverageSummary,
  formatFileCoverage,
  formatMalformedCoverageReport,
  formatNoCoverageFiles,
  formatNoCoverageReport,
  parseCoverageReport,
} from './coveragePure';
import type { CoverageLanguage, CoverageReport } from './coveragePure';

/** Report basenames in priority order, most informative first. */
const REPORT_NAMES = [
  'coverage-summary.json',
  'coverage-final.json',
  'lcov.info',
  'cobertura-coverage.xml',
  'cobertura.xml',
  'coverage.xml',
];
const EXCLUDE_GLOB = '**/{node_modules,.git,dist,out,vendor}/**';
/** A report larger than this is refused rather than read whole. */
const MAX_REPORT_BYTES = 16 * 1024 * 1024;

type LoadResult =
  | { kind: 'report'; report: CoverageReport }
  | { kind: 'none' }
  | { kind: 'malformed'; fileName: string };

async function loadCoverageReport(): Promise<LoadResult> {
  let malformedName: string | undefined;
  for (const name of REPORT_NAMES) {
    let uris: vscode.Uri[] = [];
    try {
      uris = await vscode.workspace.findFiles(`**/${name}`, EXCLUDE_GLOB, 20);
    } catch {
      uris = [];
    }
    const candidates = uris
      .filter((uri) => !/[\\/]node_modules[\\/]/.test(uri.fsPath))
      // Shallowest first: a root coverage/ report beats a nested one,
      // and a path inside a coverage folder beats a stray same-name file.
      .sort((a, b) => {
        const score = (path: string): number =>
          path.split(/[\\/]/).length -
          (/[\\/]coverage[\\/]/.test(path) ? 100 : 0);
        return score(a.fsPath) - score(b.fsPath);
      });
    for (const uri of candidates) {
      try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        if (bytes.byteLength > MAX_REPORT_BYTES) {
          malformedName ??= name;
          continue;
        }
        const report = parseCoverageReport(
          Buffer.from(bytes).toString('utf8'),
          name,
        );
        if (report) {
          return { kind: 'report', report };
        }
        malformedName ??= name;
      } catch {
        // Unreadable candidate: try the next one.
      }
    }
  }
  return malformedName
    ? { kind: 'malformed', fileName: malformedName }
    : { kind: 'none' };
}

async function speakLoaded(
  speak: SpeakFn,
  language: CoverageLanguage,
  render: (report: CoverageReport) => string,
): Promise<void> {
  const loaded = await loadCoverageReport();
  if (loaded.kind === 'report') {
    await speak(render(loaded.report));
  } else if (loaded.kind === 'malformed') {
    await speak(formatMalformedCoverageReport(loaded.fileName, language));
  } else {
    await speak(formatNoCoverageReport(language));
  }
}

export async function readCoverageSummary(
  speak: SpeakFn,
  language: CoverageLanguage = 'en',
): Promise<void> {
  await speakLoaded(speak, language, (report) =>
    formatCoverageSummary(report, language),
  );
}

export async function readCoverageThisFile(
  speak: SpeakFn,
  language: CoverageLanguage = 'en',
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(formatCoverageNoEditor(language));
    return;
  }
  const currentPath = vscode.workspace.asRelativePath(editor.document.uri);
  await speakLoaded(speak, language, (report) =>
    formatFileCoverage(report, currentPath, language),
  );
}

export async function readCoverageNoFiles(
  speak: SpeakFn,
  language: CoverageLanguage = 'en',
): Promise<void> {
  await speakLoaded(speak, language, (report) =>
    formatNoCoverageFiles(report, language),
  );
}
