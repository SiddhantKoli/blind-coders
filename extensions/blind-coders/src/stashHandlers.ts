/**
 * Git stash reader by voice — VS Code / git wiring for
 * stashPure.ts.
 *
 * "List stashes", "how many stashes" and "what is in stash 0"
 * run read-only `git stash list` / `git stash show` and speak
 * index, branch, message and age, or the files changed with
 * insertions/deletions. Git runs through execFile with an
 * argument array — no shell, no string interpolation, a timeout
 * — the same exec safety as git.ts / blameHandlers.ts. The only
 * variable argument is the stash index, validated as a plain
 * integer in stashPure before it becomes `stash@{n}`.
 *
 * Nothing here can apply, pop, drop, clear or create a stash,
 * and no file content is ever requested: name-status, numstat
 * and stat only. A folder that is not a repository, a missing
 * git, no stashes at all and a stash number that does not exist
 * are all refused aloud, never guessed at. Asked in Hindi, the
 * answers are spoken back in Hinglish.
 */

import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { SpeakFn } from './commands';
import {
  buildStashListArgs,
  buildStashShowArgs,
  classifyStashError,
  formatStashEntries,
  formatStashRefusal,
  formatStashShow,
  mergeStashFiles,
  parseStashEntries,
  parseStashNameStatus,
  parseStashNumstat,
  parseStashStat,
  stashFailure,
} from './stashPure';
import type {
  StashEntry,
  StashLanguage,
  StashMutation,
} from './stashPure';

const execFileAsync = promisify(execFile);

interface GitRunError {
  code?: string;
  stderr?: string;
  stdout?: string;
}

/** Run `git <args>` in `cwd`. Throws on failure. Argument array only. */
async function runGit(args: string[], cwd: string): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    timeout: 15000,
    maxBuffer: 4 * 1024 * 1024,
  });
  return stdout;
}

/** First workspace folder — where git commands run. */
function workspaceFolder(): vscode.WorkspaceFolder | undefined {
  return vscode.workspace.workspaceFolders?.[0];
}

/**
 * The stash entries in the workspace folder, or the spoken
 * refusal (no folder, not a repository, no git) and undefined.
 */
async function loadStashes(
  language: StashLanguage,
  speak: SpeakFn,
): Promise<StashEntry[] | undefined> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak(stashFailure('noFolder', language));
    return undefined;
  }
  try {
    const stdout = await runGit(buildStashListArgs(), folder.uri.fsPath);
    return parseStashEntries(stdout);
  } catch (err) {
    const e = err as GitRunError;
    await speak(
      stashFailure(
        e.code === 'ENOENT'
          ? 'gitMissing'
          : classifyStashError(e.stderr ?? ''),
        language,
      ),
    );
    return undefined;
  }
}

/** "list stashes" / "how many stashes" — read-only listing. */
export async function listStashes(
  speak: SpeakFn,
  language: StashLanguage = 'en',
  countOnly = false,
): Promise<void> {
  const entries = await loadStashes(language, speak);
  if (!entries) {
    return;
  }
  await speak(formatStashEntries(entries, language, countOnly));
}

/**
 * "what is in stash 0" — files changed plus insertions/deletions
 * from `stash show --name-status / --numstat / --stat`, capped.
 * The list is read first so a number that does not exist is
 * refused with the real count instead of a raw git error.
 */
export async function showStash(
  speak: SpeakFn,
  index: number,
  language: StashLanguage = 'en',
): Promise<void> {
  const nameStatusArgs = buildStashShowArgs(index, 'name-status');
  const numstatArgs = buildStashShowArgs(index, 'numstat');
  const statArgs = buildStashShowArgs(index, 'stat');
  if (!nameStatusArgs || !numstatArgs || !statArgs) {
    await speak(stashFailure('noSuchStash', language, index));
    return;
  }
  const entries = await loadStashes(language, speak);
  if (!entries) {
    return;
  }
  const entry = entries.find((e) => e.index === index);
  if (!entry) {
    await speak(
      stashFailure('noSuchStash', language, index, entries.length),
    );
    return;
  }
  const folder = workspaceFolder();
  if (!folder) {
    await speak(stashFailure('noFolder', language));
    return;
  }
  try {
    const cwd = folder.uri.fsPath;
    const [nameStatus, numstat, stat] = await Promise.all([
      runGit(nameStatusArgs, cwd),
      runGit(numstatArgs, cwd),
      runGit(statArgs, cwd),
    ]);
    const statSummary = parseStashStat(stat);
    const files = mergeStashFiles(
      parseStashNameStatus(nameStatus),
      parseStashNumstat(numstat),
      statSummary,
    );
    await speak(formatStashShow(entry, files, statSummary, language));
  } catch (err) {
    const e = err as GitRunError;
    await speak(
      stashFailure(
        e.code === 'ENOENT'
          ? 'gitMissing'
          : classifyStashError(e.stderr ?? ''),
        language,
        index,
        entries.length,
      ),
    );
  }
}

/** Apply/pop/drop/clear/create asks: refused aloud, never run. */
export async function refuseStashMutation(
  speak: SpeakFn,
  action: StashMutation,
  language: StashLanguage = 'en',
): Promise<void> {
  await speak(formatStashRefusal(action, language));
}
