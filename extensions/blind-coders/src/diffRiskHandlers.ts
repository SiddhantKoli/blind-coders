/**
 * Spoken diff risk review — VS Code wiring for
 * diffRiskPure.ts.
 *
 * Read-only: runs `git diff HEAD` (staged plus unstaged,
 * so it matches what a commit of everything would take)
 * and `git status --porcelain` for untracked files via
 * execFile with fixed argument arrays — no shell, nothing
 * spoken ever reaches the command line, output capped.
 * It never commits, stages, or modifies anything, and the
 * spoken answers say so. A folder that is not a git
 * repository and a clean tree both get honest answers.
 * Secret values are never spoken: the pure module reports
 * only file, kind, and count.
 */

import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { SpeakFn } from './commands';
import {
  analyseDiffRisk,
  formatBiggestChangedFiles,
  formatDiffRiskFlags,
  formatDiffRiskReview,
  formatNoFolderForDiffRisk,
  formatNotGitRepo,
} from './diffRiskPure';
import type { DiffRiskLanguage, DiffRiskReport } from './diffRiskPure';

const execFileAsync = promisify(execFile);

/** Fixed read-only git invocation, same shape as git.ts. */
async function runGitReadOnly(
  args: string[],
  cwd: string,
): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    timeout: 15000,
    maxBuffer: 4 * 1024 * 1024,
  });
  return stdout;
}

type LoadResult =
  | { kind: 'report'; report: DiffRiskReport }
  | { kind: 'noFolder' }
  | { kind: 'notRepo' }
  | { kind: 'failed'; message: string };

async function loadReport(): Promise<LoadResult> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    return { kind: 'noFolder' };
  }
  const cwd = folder.uri.fsPath;
  try {
    await runGitReadOnly(['rev-parse', '--is-inside-work-tree'], cwd);
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { stderr?: string };
    if (e.code === 'ENOENT') {
      return {
        kind: 'failed',
        message: 'Git is not installed or not on the path.',
      };
    }
    return { kind: 'notRepo' };
  }
  try {
    // No HEAD yet (first commit not made): staged plus
    // unstaged diffs together are the uncommitted changes.
    let diff: string;
    let hasHead = true;
    try {
      await runGitReadOnly(['rev-parse', '--verify', 'HEAD'], cwd);
    } catch {
      hasHead = false;
    }
    if (hasHead) {
      diff = await runGitReadOnly(
        ['diff', 'HEAD', '--no-color', '--unified=0'],
        cwd,
      );
    } else {
      const staged = await runGitReadOnly(
        ['diff', '--cached', '--no-color', '--unified=0'],
        cwd,
      );
      const unstaged = await runGitReadOnly(
        ['diff', '--no-color', '--unified=0'],
        cwd,
      );
      diff = staged + unstaged;
    }
    const status = await runGitReadOnly(
      ['status', '--porcelain=v1', '-z', '--untracked-files=normal'],
      cwd,
    );
    const untracked = status
      .split('\0')
      .filter((entry) => entry.startsWith('?? '))
      .map((entry) => entry.slice(3));
    return { kind: 'report', report: analyseDiffRisk(diff, untracked) };
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { stderr?: string };
    if (e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
      return {
        kind: 'failed',
        message:
          'The diff is too large to review by voice. Review only: I did not commit, stage, or change anything.',
      };
    }
    return {
      kind: 'failed',
      message: 'Git failed while reading the diff, so I cannot review it.',
    };
  }
}

async function speakReport(
  speak: SpeakFn,
  language: DiffRiskLanguage,
  format: (report: DiffRiskReport, language: DiffRiskLanguage) => string,
): Promise<void> {
  const loaded = await loadReport();
  if (loaded.kind === 'noFolder') {
    await speak(formatNoFolderForDiffRisk(language));
    return;
  }
  if (loaded.kind === 'notRepo') {
    await speak(formatNotGitRepo(language));
    return;
  }
  if (loaded.kind === 'failed') {
    await speak(loaded.message);
    return;
  }
  await speak(format(loaded.report, language));
}

/** "Review my changes for risks" / "is it safe to commit". */
export async function reviewDiffRisks(
  speak: SpeakFn,
  language: DiffRiskLanguage = 'en',
): Promise<void> {
  await speakReport(speak, language, formatDiffRiskReview);
}

/** "What risky things are in my changes" — flags only. */
export async function diffRiskFlags(
  speak: SpeakFn,
  language: DiffRiskLanguage = 'en',
): Promise<void> {
  await speakReport(speak, language, formatDiffRiskFlags);
}

/** "Which files changed the most" — churn ranking. */
export async function biggestChangedFilesAloud(
  speak: SpeakFn,
  language: DiffRiskLanguage = 'en',
): Promise<void> {
  await speakReport(speak, language, formatBiggestChangedFiles);
}
