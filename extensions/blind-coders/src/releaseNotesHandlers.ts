/**
 * Spoken release-notes drafter — VS Code wiring for
 * releaseNotesPure.ts.
 *
 * Read-only: finds the last tag with `git describe --tags
 * --abbrev=0` (falling back to the whole history when
 * there is no tag, and saying so), then reads commits
 * since that tag with one fixed `git log` format via
 * execFile with fixed argument arrays — no shell, nothing
 * spoken ever reaches the command line, timeout and
 * output capped, at most 200 commits with truncation
 * stated. The log format carries the author NAME only,
 * never an email. Draft only: it never writes the
 * changelog, never creates a tag, never pushes, and the
 * spoken answers say so. No folder, a folder that is not
 * a git repository, and a repository with no commits all
 * get honest answers.
 */

import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { SpeakFn } from './commands';
import {
  analyseReleaseNotes,
  formatBreakingChangesSinceRelease,
  formatNewFeaturesSinceRelease,
  formatNoFolderForReleaseNotes,
  formatNotGitRepoForReleaseNotes,
  formatReleaseNotesDraft,
  parseGitLog,
} from './releaseNotesPure';
import type {
  ReleaseNotesLanguage,
  ReleaseNotesMeta,
  ReleaseNotesReport,
} from './releaseNotesPure';

const execFileAsync = promisify(execFile);

/** Commit cap; one extra is read to detect truncation. */
export const RELEASE_NOTES_COMMIT_CAP = 200;

/**
 * Fixed log format: hash, parents, author name (never
 * email), author date, subject, body — unit/record
 * separated for releaseNotesPure.parseGitLog.
 */
const LOG_FORMAT = '--pretty=format:%H%x1f%P%x1f%an%x1f%ad%x1f%s%x1f%b%x1e';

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
  | { kind: 'report'; report: ReleaseNotesReport; meta: ReleaseNotesMeta }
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
      return {
        kind: 'report',
        report: analyseReleaseNotes([]),
        meta: { sinceTag: null },
      };
    }
    // Last tag reachable from HEAD; no tag means the whole
    // history from the root, stated in the answer.
    let sinceTag: string | null = null;
    try {
      const described = (
        await runGitReadOnly(
          ['describe', '--tags', '--abbrev=0'],
          cwd,
        )
      ).trim();
      // A tag name goes back into an argument array (never
      // a shell), but refuse anything that could read as
      // an option or a range trick.
      if (
        /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(described) &&
        !described.includes('..')
      ) {
        sinceTag = described;
      }
    } catch {
      sinceTag = null;
    }
    const range = sinceTag ? `${sinceTag}..HEAD` : 'HEAD';
    const log = await runGitReadOnly(
      [
        'log',
        range,
        `-n`,
        String(RELEASE_NOTES_COMMIT_CAP + 1),
        '--date=short',
        LOG_FORMAT,
      ],
      cwd,
    );
    const commits = parseGitLog(log);
    const truncated = commits.length > RELEASE_NOTES_COMMIT_CAP;
    return {
      kind: 'report',
      report: analyseReleaseNotes(
        truncated ? commits.slice(0, RELEASE_NOTES_COMMIT_CAP) : commits,
      ),
      meta: {
        sinceTag,
        truncated,
        cap: RELEASE_NOTES_COMMIT_CAP,
      },
    };
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { stderr?: string };
    if (e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
      return {
        kind: 'failed',
        message:
          'The git history is too large to draft from by voice. Draft only: I did not write the changelog, create a tag, or push anything.',
      };
    }
    return {
      kind: 'failed',
      message: 'Git failed while reading the history, so I cannot draft release notes.',
    };
  }
}

async function speakReport(
  speak: SpeakFn,
  language: ReleaseNotesLanguage,
  format: (
    report: ReleaseNotesReport,
    meta: ReleaseNotesMeta,
    language: ReleaseNotesLanguage,
  ) => string,
): Promise<void> {
  const loaded = await loadReport();
  if (loaded.kind === 'noFolder') {
    await speak(formatNoFolderForReleaseNotes(language));
    return;
  }
  if (loaded.kind === 'notRepo') {
    await speak(formatNotGitRepoForReleaseNotes(language));
    return;
  }
  if (loaded.kind === 'failed') {
    await speak(loaded.message);
    return;
  }
  await speak(format(loaded.report, loaded.meta, language));
}

/** "Draft release notes" / "what changed since the last release". */
export async function draftReleaseNotes(
  speak: SpeakFn,
  language: ReleaseNotesLanguage = 'en',
): Promise<void> {
  await speakReport(speak, language, formatReleaseNotesDraft);
}

/** "What new features since the last release". */
export async function newFeaturesSinceRelease(
  speak: SpeakFn,
  language: ReleaseNotesLanguage = 'en',
): Promise<void> {
  await speakReport(speak, language, formatNewFeaturesSinceRelease);
}

/** "Any breaking changes since the last release". */
export async function breakingChangesSinceRelease(
  speak: SpeakFn,
  language: ReleaseNotesLanguage = 'en',
): Promise<void> {
  await speakReport(speak, language, formatBreakingChangesSinceRelease);
}
