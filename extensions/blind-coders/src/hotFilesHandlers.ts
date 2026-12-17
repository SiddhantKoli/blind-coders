/**
 * Hot-files / churn reader — VS Code wiring for
 * hotFilesPure.ts.
 *
 * Read-only: one bounded `git log --numstat` over the most
 * recent commits (one extra read to detect truncation, and
 * truncation is stated) via execFile with a fixed argument
 * array — no shell, nothing spoken ever reaches the command
 * line, timeout and output capped. The log format carries a
 * commit marker and the hash only: no author, no message,
 * no email. No folder, a folder that is not a git
 * repository, and a repository with no commits all get
 * honest answers. Changes nothing.
 */

import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { SpeakFn } from './commands';
import {
  analyseHotFiles,
  formatCoChange,
  formatHotFiles,
  formatHotFolders,
  formatNoFolderForHotFiles,
  formatNotGitRepoForHotFiles,
} from './hotFilesPure';
import type {
  HotFilesLanguage,
  HotFilesMeta,
  HotFilesReport,
} from './hotFilesPure';

const execFileAsync = promisify(execFile);

/** Commit cap; one extra is read to detect truncation. */
export const HOT_FILES_COMMIT_CAP = 200;

/**
 * Fixed log format: a \x01 commit marker plus the hash, then
 * --numstat rows (`added<TAB>deleted<TAB>path`, `-`/`-` for
 * binary). Merge commits list no numstat rows; they still
 * count as examined, which the answer states.
 */
const LOG_FORMAT = '--pretty=format:%x01%H';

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
  | { kind: 'report'; report: HotFilesReport; meta: HotFilesMeta }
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
    // No HEAD yet (first commit not made): honest empty.
    let hasHead = true;
    try {
      await runGitReadOnly(['rev-parse', '--verify', 'HEAD'], cwd);
    } catch {
      hasHead = false;
    }
    if (!hasHead) {
      return { kind: 'report', report: analyseHotFiles(''), meta: {} };
    }
    const log = await runGitReadOnly(
      [
        'log',
        '-n',
        String(HOT_FILES_COMMIT_CAP + 1),
        '--numstat',
        LOG_FORMAT,
      ],
      cwd,
    );
    const full = analyseHotFiles(log);
    if (full.commitsExamined > HOT_FILES_COMMIT_CAP) {
      // Re-analyse only the capped prefix so every number
      // spoken is about the stated window, never the extra
      // commit read just to detect truncation.
      const markers: number[] = [];
      for (let i = 0; i < log.length; i += 1) {
        if (log[i] === '\x01') {
          markers.push(i);
        }
      }
      const cut = markers[HOT_FILES_COMMIT_CAP] ?? log.length;
      return {
        kind: 'report',
        report: analyseHotFiles(log.slice(0, cut)),
        meta: { truncated: true, cap: HOT_FILES_COMMIT_CAP },
      };
    }
    return { kind: 'report', report: full, meta: {} };
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { stderr?: string };
    if (e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
      return {
        kind: 'failed',
        message:
          'The git history is too large to read by voice. Read-only: I changed nothing.',
      };
    }
    return {
      kind: 'failed',
      message: 'Git failed while reading the history, so I cannot rank hot files.',
    };
  }
}

async function speakReport(
  speak: SpeakFn,
  language: HotFilesLanguage,
  format: (
    report: HotFilesReport,
    meta: HotFilesMeta,
    language: HotFilesLanguage,
  ) => string,
): Promise<void> {
  const loaded = await loadReport();
  if (loaded.kind === 'noFolder') {
    await speak(formatNoFolderForHotFiles(language));
    return;
  }
  if (loaded.kind === 'notRepo') {
    await speak(formatNotGitRepoForHotFiles(language));
    return;
  }
  if (loaded.kind === 'failed') {
    await speak(loaded.message);
    return;
  }
  await speak(format(loaded.report, loaded.meta, language));
}

/** "Which files change the most" / "hot files in this repo". */
export async function hotFilesAloud(
  speak: SpeakFn,
  language: HotFilesLanguage = 'en',
): Promise<void> {
  await speakReport(speak, language, formatHotFiles);
}

/** "Which folders change the most". */
export async function hotFoldersAloud(
  speak: SpeakFn,
  language: HotFilesLanguage = 'en',
): Promise<void> {
  await speakReport(speak, language, formatHotFolders);
}

/** "What files change together". */
export async function coChangeFilesAloud(
  speak: SpeakFn,
  language: HotFilesLanguage = 'en',
): Promise<void> {
  await speakReport(speak, language, formatCoChange);
}
