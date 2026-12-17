/**
  * Git by voice — handlers for the git intents (git.ts).
  *
  * Prefers the built-in git extension API (vscode.git, getAPI(1)):
  * repositories, status, stage, commit, push and checkout. When the API
  * is unavailable (extension not installed / not activated / no repo),
  * falls back to running `git` via child_process in the workspace folder.
  * If neither works, the handler says so clearly — it never crashes and
  * never runs a destructive command it did not mean to.
  *
  * Checkout only switches to a branch that already exists; it never
  * creates one. Commit stages everything first, as the voice command
  * promises ("commit this"). No Gradium key is involved here.
  */

import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { SpeakFn } from './commands';
import {
  parseDiff,
  formatHunk,
  formatDiffSummary,
  buildHunkPatch,
} from './diffReview';
import type { DiffHunk } from './diffReview';
import { redactUrlCredentials } from './githubApi';
import {
  parsePorcelainV2,
  formatStatusDetail,
  parseNumstat,
  formatDiffSummaryPerFile,
  parseCommitLog,
  clampCommitCount,
  formatLastCommits,
  parseBranchList,
  formatBranchList,
  parseStashList,
  formatStashList,
  dirtyCount,
} from './gitDetailPure';
import type { GitStatusDetail } from './gitDetailPure';
import { sessionTracker } from './sessionRecap';
import { clearPendingConfirm, setPendingConfirm } from './pendingConfirm';

const execFileAsync = promisify(execFile);

/** Minimal shape of the built-in git extension API (v1) we rely on. */
interface GitChange {
  uri: vscode.Uri;
}

interface GitBranch {
  name?: string;
}

interface GitRepositoryState {
  HEAD?: GitBranch;
  workingTreeChanges: GitChange[];
  indexChanges: GitChange[];
  mergeChanges: GitChange[];
}

interface GitRepository {
  rootUri: vscode.Uri;
  state: GitRepositoryState;
  status(): Promise<void>;
  add(paths: string[]): Promise<void>;
  commit(message: string, opts?: { all?: boolean }): Promise<void>;
  push(
    remoteName?: string,
    branchName?: string,
    setUpstream?: boolean,
  ): Promise<void>;
  checkout(treeish: string): Promise<void>;
  getBranches(): Promise<GitBranch[]>;
}

interface GitApi {
  repositories: GitRepository[];
}

/** Branch names come from speech: allow only safe characters. */
const SAFE_BRANCH = /^[A-Za-z0-9._/-]+$/;

/**
 * A spoken branch name must also be a plausible ref: never starting
 * with `-` (git would read it as an option, e.g. `--force` discards
 * local changes), no `..`, `//`, trailing `/` or `.lock`.
 */
function isSafeBranchName(name: string): boolean {
  return (
    SAFE_BRANCH.test(name) &&
    !name.startsWith('-') &&
    !name.startsWith('.') &&
    !name.includes('..') &&
    !name.includes('//') &&
    !name.endsWith('/') &&
    !name.endsWith('.lock')
  );
}

/** First workspace folder — where git commands run. */
function workspaceFolder(): vscode.WorkspaceFolder | undefined {
  return vscode.workspace.workspaceFolders?.[0];
}

/** The built-in git extension's API, or undefined when unavailable. */
async function getGitApi(): Promise<GitApi | undefined> {
  try {
    const ext = vscode.extensions.getExtension<{
      getAPI(version: number): GitApi;
    }>('vscode.git');
    if (!ext) {
      return undefined;
    }
    if (!ext.isActive) {
      await ext.activate();
    }
    return ext.exports.getAPI(1);
  } catch {
    return undefined;
  }
}

/** First repository of the git API, or undefined when there is none. */
async function getRepository(): Promise<GitRepository | undefined> {
  const api = await getGitApi();
  return api?.repositories?.[0];
}

/** Run `git <args>` in the workspace folder. Throws on failure. */
async function runGit(
  args: string[],
  cwd: string,
  input?: string,
): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync('git', args, {
    cwd,
    timeout: 15000,
    maxBuffer: 1024 * 1024,
    ...(input !== undefined ? { input } : {}),
  });
}

/** Classify a failed `git` run into something speakable. */
function gitFailureMessage(err: unknown): string {
  const e = err as NodeJS.ErrnoException & { stdout?: string; stderr?: string };
  const output = `${e.stdout ?? ''} ${e.stderr ?? ''}`;
  if (e.code === 'ENOENT') {
    return 'Git is not installed or not on the path.';
  }
  if (/not a git repository/i.test(output)) {
    return 'This folder is not a git repository.';
  }
  if (/nothing to commit/i.test(output)) {
    return 'Nothing to commit.';
  }
  if (/no upstream/i.test(output) || /has no upstream branch/i.test(output)) {
    return 'Push failed: the current branch has no upstream branch set.';
  }
  const detail = redactUrlCredentials(
    (e.stderr ?? e.stdout ?? e.message ?? '').trim().split('\n')[0],
  );
  return detail ? `Git failed: ${detail}` : 'Git failed.';
}

/** Changed files (working tree + index + merge), relative paths. */
function changedPaths(repo: GitRepository): string[] {
  const root = repo.rootUri.fsPath.replace(/\\/g, '/');
  const all = [
    ...repo.state.workingTreeChanges,
    ...repo.state.indexChanges,
    ...repo.state.mergeChanges,
  ];
  const seen = new Set<string>();
  for (const change of all) {
    const p = change.uri.fsPath.replace(/\\/g, '/');
    const rel = p.startsWith(root + '/') ? p.slice(root.length + 1) : p;
    seen.add(rel);
  }
  return [...seen];
}

function baseName(p: string): string {
  return p.split('/').pop() ?? p;
}

/** "what changed" / "git status" — count + first 5 files + branch. */
export async function gitStatus(speak: SpeakFn): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak('No folder is open.');
    return;
  }
  const repo = await getRepository();
  if (repo) {
    try {
      await repo.status();
      const branch = repo.state.HEAD?.name ?? 'unknown branch';
      const changed = changedPaths(repo);
      if (changed.length === 0) {
        await speak(`On branch ${branch}. Nothing changed.`);
      } else {
        const names = changed.slice(0, 5).join(', ');
        const more =
          changed.length > 5 ? `, and ${changed.length - 5} more` : '';
        await speak(
          `On branch ${branch}. ${changed.length} changed file${changed.length === 1 ? '' : 's'}: ${names}${more}.`,
        );
      }
      return;
    } catch {
      // Fall through to the CLI below.
    }
  }
  try {
    const { stdout } = await runGit(
      ['status', '--porcelain=v1', '-z', '-b'],
      folder.uri.fsPath,
    );
    // -z: NUL-separated, paths unquoted (spaces/unicode survive);
    // a rename/copy entry is followed by its original path field.
    const fields = stdout.split('\0').filter(Boolean);
    const header = fields[0] ?? '';
    const branch =
      header.replace(/^##\s*/, '').split('...')[0].split(' ')[0] || 'unknown branch';
    const changed: string[] = [];
    for (let i = 1; i < fields.length; i++) {
      const entry = fields[i];
      changed.push(entry.slice(3));
      if (/^[RC]/.test(entry) || /^.[RC]/.test(entry)) {
        i += 1; // Skip the rename's original-path field.
      }
    }
    if (changed.length === 0) {
      await speak(`On branch ${branch}. Nothing changed.`);
    } else {
      const names = changed.slice(0, 5).join(', ');
      const more =
        changed.length > 5 ? `, and ${changed.length - 5} more` : '';
      await speak(
        `On branch ${branch}. ${changed.length} changed file${changed.length === 1 ? '' : 's'}: ${names}${more}.`,
      );
    }
  } catch (err) {
    await speak(gitFailureMessage(err));
  }
}


// --- Spoken git detail (read-only) ---------------------------------------
// Detailed status, per-file diff summary, last commits, branch list and
// stash list. Every command here only reads: the stash is listed, never
// applied/popped/dropped, and branches are listed, never created or
// deleted. The CLI is preferred (it carries upstream distance, numstat
// and stash data the git API does not); status and branch list fall
// back to the git API when the CLI cannot run in the folder.

/** Detailed status built from the git API state (CLI fallback). */
function apiStatusDetail(repo: GitRepository): GitStatusDetail {
  const root = repo.rootUri.fsPath.replace(/\\/g, '/');
  const rel = (change: GitChange): string => {
    const p = change.uri.fsPath.replace(/\\/g, '/');
    return p.startsWith(root + '/') ? p.slice(root.length + 1) : p;
  };
  const entry = (
    change: GitChange,
    index: string,
    worktree: string,
    conflicted = false,
  ) => ({
    path: rel(change),
    index,
    worktree,
    untracked: false,
    conflicted,
  });
  return {
    branch: repo.state.HEAD?.name,
    detached: !repo.state.HEAD?.name,
    ahead: 0,
    behind: 0,
    entries: [
      ...repo.state.indexChanges.map((c) => entry(c, 'M', '.')),
      ...repo.state.workingTreeChanges.map((c) => entry(c, '.', 'M')),
      ...repo.state.mergeChanges.map((c) => entry(c, 'U', 'U', true)),
    ],
  };
}

/** "detailed git status" — staged/unstaged/untracked/conflicted groups. */
export async function gitStatusDetailed(speak: SpeakFn): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak('No folder is open.');
    return;
  }
  try {
    const { stdout } = await runGit(
      ['status', '--porcelain=v2', '--branch', '-z'],
      folder.uri.fsPath,
    );
    await speak(formatStatusDetail(parsePorcelainV2(stdout)));
    return;
  } catch (err) {
    const repo = await getRepository();
    if (repo) {
      try {
        await repo.status();
        await speak(formatStatusDetail(apiStatusDetail(repo)));
        return;
      } catch {
        // Speak the CLI failure below.
      }
    }
    await speak(gitFailureMessage(err));
  }
}

/** "diff summary" — per-file +added/-deleted against HEAD. */
export async function gitDiffSummary(speak: SpeakFn): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak('No folder is open.');
    return;
  }
  try {
    await runGit(['rev-parse', '--verify', '--quiet', 'HEAD'], folder.uri.fsPath);
  } catch (err) {
    // Distinguish "repo with no commits" from "not a repo / no git":
    // only the first gets the no-HEAD explanation.
    try {
      await runGit(['rev-parse', '--git-dir'], folder.uri.fsPath);
    } catch {
      await speak(gitFailureMessage(err));
      return;
    }
    await speak(
      'No commits yet, so there is no HEAD to diff against. Say detailed git status to hear the changed files.',
    );
    return;
  }
  try {
    const { stdout } = await runGit(
      ['diff', 'HEAD', '--numstat', '-z'],
      folder.uri.fsPath,
    );
    // Untracked files are not in `git diff HEAD`; count them so the
    // summary never silently omits work the user just created.
    let untracked = 0;
    try {
      const status = await runGit(
        ['status', '--porcelain=v2', '--branch', '-z'],
        folder.uri.fsPath,
      );
      untracked = parsePorcelainV2(status.stdout).entries.filter(
        (e) => e.untracked,
      ).length;
    } catch {
      untracked = 0;
    }
    await speak(formatDiffSummaryPerFile(parseNumstat(stdout), untracked));
  } catch (err) {
    await speak(gitFailureMessage(err));
  }
}

/** "last commits" / "last 3 commits" — subject, author, age, hash. */
export async function gitLastCommits(
  count: number | undefined,
  speak: SpeakFn,
): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak('No folder is open.');
    return;
  }
  try {
    const { stdout } = await runGit(
      [
        'log',
        '-n',
        String(clampCommitCount(count)),
        '--format=%h%x1f%s%x1f%an%x1f%ar%x1e',
      ],
      folder.uri.fsPath,
    );
    await speak(formatLastCommits(parseCommitLog(stdout)));
  } catch (err) {
    const message = gitFailureMessage(err);
    await speak(
      /does not have any commits|unknown revision|bad default revision/i.test(
        message,
      )
        ? 'No commits yet.'
        : message,
    );
  }
}

/** "list branches" — local branches only, current one marked. */
export async function gitListBranches(speak: SpeakFn): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak('No folder is open.');
    return;
  }
  try {
    const { stdout } = await runGit(
      [
        'for-each-ref',
        '--format=%(refname:short)%09%(HEAD)%09%(upstream:short)%09%(upstream:track)',
        'refs/heads/',
      ],
      folder.uri.fsPath,
    );
    await speak(formatBranchList(parseBranchList(stdout)));
    return;
  } catch (err) {
    const repo = await getRepository();
    if (repo) {
      try {
        const branches = await repo.getBranches();
        const current = repo.state.HEAD?.name;
        await speak(
          formatBranchList(
            branches
              .filter((b) => b.name)
              .map((b) => ({ name: b.name as string, current: b.name === current })),
          ),
        );
        return;
      } catch {
        // Speak the CLI failure below.
      }
    }
    await speak(gitFailureMessage(err));
  }
}

/** "list stashes" — read-only; never applies, pops or drops a stash. */
export async function gitStashList(speak: SpeakFn): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak('No folder is open.');
    return;
  }
  try {
    const { stdout } = await runGit(
      ['stash', 'list', '--format=%gd%x1f%gs%x1f%ar'],
      folder.uri.fsPath,
    );
    await speak(formatStashList(parseStashList(stdout)));
  } catch (err) {
    await speak(gitFailureMessage(err));
  }
}

/** "what branch am I on" — speak the current branch. */
export async function gitBranch(speak: SpeakFn): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak('No folder is open.');
    return;
  }
  const repo = await getRepository();
  const apiBranch = repo?.state.HEAD?.name;
  if (apiBranch) {
    await speak(`You are on branch ${apiBranch}.`);
    return;
  }
  try {
    const { stdout } = await runGit(
      ['branch', '--show-current'],
      folder.uri.fsPath,
    );
    const branch = stdout.trim();
    if (branch) {
      await speak(`You are on branch ${branch}.`);
      return;
    }
    const head = await runGit(
      ['rev-parse', '--abbrev-ref', 'HEAD'],
      folder.uri.fsPath,
    );
    await speak(`You are on branch ${head.stdout.trim()}.`);
  } catch (err) {
    await speak(gitFailureMessage(err));
  }
}

/**
  * "commit this with message <msg>" — stage everything, then commit.
  * Says so when there is nothing to commit.
  */
export async function gitCommit(message: string, speak: SpeakFn): Promise<void> {
  const trimmed = message.trim();
  if (!trimmed) {
    await speak('What message? Say commit this with message, followed by the message.');
    return;
  }
  const folder = workspaceFolder();
  if (!folder) {
    await speak('No folder is open.');
    return;
  }
  const repo = await getRepository();
  if (repo) {
    let committed = false;
    let nothingToCommit = false;
    try {
      await repo.status();
      const changed = changedPaths(repo);
      if (changed.length === 0) {
        nothingToCommit = true;
      } else {
        await repo.add(changed);
        await repo.commit(trimmed);
        committed = true;
      }
    } catch {
      // Fall through to the CLI below. The speak calls stay outside
      // this try: a speech failure after a successful commit must
      // not fall through and commit a second time via the CLI.
    }
    if (nothingToCommit) {
      await speak('Nothing to commit.');
      return;
    }
    if (committed) {
      sessionTracker.recordCommit(trimmed);
      await speak(`Committed: ${trimmed}.`);
      return;
    }
  }
  try {
    await runGit(['add', '-A'], folder.uri.fsPath);
    await runGit(['commit', '-m', trimmed], folder.uri.fsPath);
    sessionTracker.recordCommit(trimmed);
    await speak(`Committed: ${trimmed}.`);
  } catch (err) {
    await speak(gitFailureMessage(err));
  }
}

/** "push" — push to the current upstream. */
export async function gitPush(speak: SpeakFn): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak('No folder is open.');
    return;
  }
  const repo = await getRepository();
  if (repo) {
    let pushed = false;
    try {
      await repo.push();
      pushed = true;
    } catch {
      // Fall through to the CLI below (speak stays outside the try,
      // so a speech failure cannot trigger a second push).
    }
    if (pushed) {
      await speak('Pushed.');
      return;
    }
  }
  try {
    await runGit(['push'], folder.uri.fsPath);
    await speak('Pushed.');
  } catch (err) {
    await speak(gitFailureMessage(err));
  }
}

/**
  * A branch switch waiting for a spoken yes: the tree was dirty, so
  * nothing switched yet. Cleared on confirm, cancel, or a new switch
  * request; the parser routes bare yes/no here via pendingConfirm.
  */
let pendingCheckout: { branch: string; from?: string; dirty: number } | undefined;

function clearPendingCheckout(): void {
  pendingCheckout = undefined;
  clearPendingConfirm('branchSwitch');
}

/**
  * "switch to branch <name>" — checkout, but only if the branch exists.
  * Never creates a branch, never forces: with uncommitted changes the
  * switch waits for a spoken confirmation ("yes switch" / "no, stay
  * here") because git would carry those changes onto the other branch
  * or refuse mid-switch. A clean tree switches straight away.
  */
export async function gitCheckout(
  branch: string,
  speak: SpeakFn,
  confirmed = false,
): Promise<void> {
  const name = branch.trim().replace(/\s+branch$/, '');
  if (!name || name === 'HEAD' || !isSafeBranchName(name)) {
    await speak(`I cannot switch to a branch named ${branch}.`);
    return;
  }
  const folder = workspaceFolder();
  if (!folder) {
    await speak('No folder is open.');
    return;
  }
  const repo = await getRepository();
  if (repo) {
    let outcome:
      | { kind: 'missing' }
      | { kind: 'already' }
      | { kind: 'dirty'; dirty: number; from?: string }
      | { kind: 'switched' }
      | undefined;
    try {
      const branches = await repo.getBranches();
      if (!branches.some((b) => b.name === name)) {
        outcome = { kind: 'missing' };
      } else if (repo.state.HEAD?.name === name) {
        outcome = { kind: 'already' };
      } else {
        await repo.status();
        const dirty = changedPaths(repo).length;
        if (dirty > 0 && !confirmed) {
          outcome = { kind: 'dirty', dirty, from: repo.state.HEAD?.name };
        } else {
          await repo.checkout(name);
          outcome = { kind: 'switched' };
        }
      }
    } catch {
      // Fall through to the CLI below (speak stays outside the try, so
      // a speech failure cannot trigger a second checkout).
    }
    if (outcome?.kind === 'missing') {
      clearPendingCheckout();
      await speak(`No branch named ${name}. Say list branches to hear the branches.`);
      return;
    }
    if (outcome?.kind === 'already') {
      clearPendingCheckout();
      await speak(`You are already on branch ${name}.`);
      return;
    }
    if (outcome?.kind === 'dirty') {
      pendingCheckout = { branch: name, from: outcome.from, dirty: outcome.dirty };
      setPendingConfirm('branchSwitch');
      await speak(
        `You have ${outcome.dirty} uncommitted changed file${outcome.dirty === 1 ? '' : 's'}. ` +
          `Switching to ${name} would carry them onto that branch. Nothing switched yet. ` +
          'Say yes switch to go ahead, or no, stay here.',
      );
      return;
    }
    if (outcome?.kind === 'switched') {
      clearPendingCheckout();
      await speak(`Switched to branch ${name}.`);
      return;
    }
  }
  try {
    await runGit(
      ['show-ref', '--verify', '--quiet', `refs/heads/${name}`],
      folder.uri.fsPath,
    );
  } catch {
    clearPendingCheckout();
    await speak(`No branch named ${name}. Say list branches to hear the branches.`);
    return;
  }
  let current = '';
  let dirty = 0;
  try {
    const head = await runGit(['branch', '--show-current'], folder.uri.fsPath);
    current = head.stdout.trim();
    const status = await runGit(
      ['status', '--porcelain=v2', '--branch', '-z'],
      folder.uri.fsPath,
    );
    dirty = dirtyCount(parsePorcelainV2(status.stdout));
  } catch {
    // Existence is proven; if current/dirty cannot be read, git itself
    // still refuses a checkout that would overwrite local changes.
  }
  if (current === name) {
    clearPendingCheckout();
    await speak(`You are already on branch ${name}.`);
    return;
  }
  if (dirty > 0 && !confirmed) {
    pendingCheckout = { branch: name, from: current || undefined, dirty };
    setPendingConfirm('branchSwitch');
    await speak(
      `You have ${dirty} uncommitted changed file${dirty === 1 ? '' : 's'}. ` +
        `Switching to ${name} would carry them onto that branch. Nothing switched yet. ` +
        'Say yes switch to go ahead, or no, stay here.',
    );
    return;
  }
  try {
    await runGit(['checkout', name], folder.uri.fsPath);
    clearPendingCheckout();
    await speak(`Switched to branch ${name}.`);
  } catch (err) {
    clearPendingCheckout();
    await speak(gitFailureMessage(err));
  }
}

/** "yes switch" — carry out the dirty-tree switch that was offered. */
export async function gitConfirmCheckout(speak: SpeakFn): Promise<void> {
  if (!pendingCheckout) {
    await speak('No branch switch is waiting. Say switch to branch, then a name.');
    return;
  }
  const { branch } = pendingCheckout;
  clearPendingCheckout();
  // Re-checked inside: the branch may have vanished, or already be
  // current, since the offer was spoken.
  await gitCheckout(branch, speak, true);
}

/** "no, stay here" — drop the offered switch; nothing changes. */
export async function gitCancelCheckout(speak: SpeakFn): Promise<void> {
  if (!pendingCheckout) {
    await speak('No branch switch is waiting.');
    return;
  }
  const { branch, from } = pendingCheckout;
  clearPendingCheckout();
  await speak(
    from
      ? `Staying on branch ${from}. Did not switch to ${branch}.`
      : `Staying here. Did not switch to ${branch}.`,
  );
}

// --- Diff review ---------------------------------------------------------
// "review changes" walks `git diff HEAD` hunk by hunk, reading each one
// aloud; "approve" keeps a hunk and moves on, "undo" reverts exactly
// that hunk with `git apply --reverse` on a single-hunk patch. A revert
// is only ever reported after the apply actually succeeds, and the diff
// is reloaded afterwards because the remaining hunks' line numbers
// shifted.

/** Diff review state: parsed hunks + which one is being read. */
interface DiffReviewState {
  hunks: DiffHunk[];
  index: number;
}

let diffReview: DiffReviewState | undefined;

/** Load the current diff (staged + unstaged, vs HEAD) as hunks. */
async function loadDiff(folder: vscode.WorkspaceFolder): Promise<DiffHunk[]> {
  const { stdout } = await runGit(
    ['diff', 'HEAD', '--no-color'],
    folder.uri.fsPath,
  );
  return parseDiff(stdout);
}

function speakHunk(state: DiffReviewState, speak: SpeakFn): Promise<void> {
  return speak(
    formatHunk(state.hunks[state.index], state.index, state.hunks.length),
  );
}

/** "review changes" — load the diff and read the first hunk aloud. */
export async function reviewDiff(speak: SpeakFn): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak('No folder is open.');
    return;
  }
  try {
    const hunks = await loadDiff(folder);
    if (hunks.length === 0) {
      diffReview = undefined;
      await speak('No changes.');
      return;
    }
    diffReview = { hunks, index: 0 };
    await speak(
      `${formatDiffSummary(hunks)} ${formatHunk(hunks[0], 0, hunks.length)}`,
    );
  } catch (err) {
    await speak(gitFailureMessage(err));
  }
}

function noReview(speak: SpeakFn): Promise<void> {
  return speak('No diff review in progress. Say review changes first.');
}

/** "next change" — read the next hunk. */
export async function nextDiffHunk(speak: SpeakFn): Promise<void> {
  if (!diffReview) {
    await noReview(speak);
    return;
  }
  if (diffReview.index + 1 >= diffReview.hunks.length) {
    await speak(
      `That was the last change. ${diffReview.hunks.length} ${diffReview.hunks.length === 1 ? 'change' : 'changes'} in total.`,
    );
    return;
  }
  diffReview.index += 1;
  await speakHunk(diffReview, speak);
}

/** "previous change" — read the previous hunk. */
export async function prevDiffHunk(speak: SpeakFn): Promise<void> {
  if (!diffReview) {
    await noReview(speak);
    return;
  }
  if (diffReview.index === 0) {
    await speak('This is the first change.');
    return;
  }
  diffReview.index -= 1;
  await speakHunk(diffReview, speak);
}

/** "approve this change" — keep the hunk and move to the next one. */
export async function approveDiffHunk(speak: SpeakFn): Promise<void> {
  if (!diffReview) {
    await noReview(speak);
    return;
  }
  const total = diffReview.hunks.length;
  const current = diffReview.index + 1;
  if (current >= total) {
    await speak(`Kept change ${current} of ${total}. That was the last change.`);
    return;
  }
  diffReview.index += 1;
  await speak(
    `Kept. ${formatHunk(diffReview.hunks[diffReview.index], diffReview.index, total)}`,
  );
}

/**
  * "undo this change" — revert exactly the current hunk with
  * `git apply --reverse` on a patch built from that hunk alone. The
  * revert is reported only when the apply succeeds; afterwards the diff
  * is reloaded, because the remaining hunks' line numbers shifted.
  */
export async function undoDiffHunk(speak: SpeakFn): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak('No folder is open.');
    return;
  }
  if (!diffReview) {
    await noReview(speak);
    return;
  }
  const state = diffReview;
  const hunk = state.hunks[state.index];
  const number = state.index + 1;
  const fileName = baseName(hunk.file);
  try {
    await runGit(
      ['apply', '--reverse', '-'],
      folder.uri.fsPath,
      buildHunkPatch(hunk),
    );
  } catch (err) {
    // Never claim a revert that did not happen.
    await speak(`I could not revert that change. ${gitFailureMessage(err)}`);
    return;
  }
  try {
    const hunks = await loadDiff(folder);
    if (hunks.length === 0) {
      diffReview = undefined;
      await speak(`Reverted change ${number} in ${fileName}. No changes left.`);
      return;
    }
    diffReview = { hunks, index: 0 };
    await speak(
      `Reverted change ${number} in ${fileName}. ${formatDiffSummary(hunks)} ${formatHunk(hunks[0], 0, hunks.length)}`,
    );
  } catch (err) {
    diffReview = undefined;
    await speak(
      `Reverted change ${number} in ${fileName}, but I could not reload the remaining changes. ${gitFailureMessage(err)}`,
    );
  }
}
