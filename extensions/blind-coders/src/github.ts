/**
 * Voice GitHub — handlers for the GitHub intents (github.ts).
 *
 * Create a pull request from the branch's commits (with a spoken
 * title/description and a confirm step), review a PR hunk by hunk
 * (reusing the local diff-review hunk shape), resolve merge conflicts
 * by voice, and merge — all through the GitHub REST API.
 *
 * Auth: the token lives ONLY in VS Code SecretStorage
 * (`blindCoders.githubToken`, set via "set GitHub token") or in a
 * VS Code GitHub auth session (`vscode.authentication`, provider
 * `github`). It is never written to a file, a setting or a log, and
 * no live GitHub call is made without one — every call path is tested
 * with a mocked fetch instead. The local git work (branch, commits,
 * conflicted files) runs through the `git` CLI in the workspace
 * folder; the PR itself is created/reviewed/merged via the API.
 */

import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { SpeakFn } from './commands';
import {
  GitHubApiError,
  GitHubClient,
  buildPrTitleBody,
  formatConflictBlock,
  formatPrSummary,
  parseConflictMarkers,
  parseRepoSlug,
  prFilesToHunks,
  redactUrlCredentials,
  safeWorkspaceRelativePath,
  resolveConflictContent,
} from './githubApi';
import type {
  ConflictBlock,
  ConflictChoice,
  PullRequest,
  RepoSlug,
} from './githubApi';
import { formatDiffSummary, formatHunk } from './diffReview';
import type { DiffHunk } from './diffReview';

const execFileAsync = promisify(execFile);

/** SecretStorage key for the GitHub token. Never logged or printed. */
export const GITHUB_TOKEN_SECRET = 'blindCoders.githubToken';

const TOKEN_NEEDED =
  'I need a GitHub token. Say set GitHub token to save one, or sign in to GitHub in VS Code and try again.';

/** Minimal SecretStorage shape, so tests can pass a fake. */
export interface SecretStorageLike {
  get(key: string): PromiseLike<string | undefined>;
  store(key: string, value: string): PromiseLike<void>;
  delete(key: string): PromiseLike<void>;
}

export interface GitHubDeps {
  secrets?: SecretStorageLike;
  /** Override for `vscode.authentication` (tests pass a fake). */
  getSession?: () => Promise<string | undefined>;
  /** Override for the global fetch (tests pass a mock). */
  fetchFn?: typeof fetch;
  /** Override for running `git` (tests use the real CLI via execFile). */
  runGit?: (args: string[], input?: string) => Promise<string>;
  workspacePath?: string;
}

/** Store a GitHub token in SecretStorage. Returns false on failure. */
export async function storeGitHubToken(
  secrets: SecretStorageLike,
  token: string,
): Promise<boolean> {
  if (!token.trim()) {
    return false;
  }
  try {
    await secrets.store(GITHUB_TOKEN_SECRET, token.trim());
    return true;
  } catch {
    return false;
  }
}

/** Delete the stored GitHub token. Returns false on failure. */
export async function clearGitHubToken(
  secrets: SecretStorageLike,
): Promise<boolean> {
  try {
    await secrets.delete(GITHUB_TOKEN_SECRET);
    return true;
  } catch {
    return false;
  }
}

/** Run `git <args>` in the workspace folder. Throws on failure. */
async function defaultRunGit(
  args: string[],
  cwd: string,
  input?: string,
): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    timeout: 15000,
    maxBuffer: 1024 * 1024,
    ...(input !== undefined ? { input } : {}),
  });
  return stdout;
}

function workspacePath(deps: GitHubDeps): string | undefined {
  return (
    deps.workspacePath ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
  );
}

function runGit(
  deps: GitHubDeps,
  folder: string,
  args: string[],
  input?: string,
): Promise<string> {
  if (deps.runGit) {
    return deps.runGit(args, input);
  }
  return defaultRunGit(args, folder, input);
}

/**
 * Resolve the token: SecretStorage first, then an existing VS Code
 * GitHub auth session (never prompts — the user signs in on their
 * own, or saves a token with "set GitHub token").
 */
async function resolveGitHubToken(
  deps: GitHubDeps,
): Promise<string | undefined> {
  try {
    const stored = (await deps.secrets?.get(GITHUB_TOKEN_SECRET))?.trim();
    if (stored) {
      return stored;
    }
  } catch {
    // Fall through to the auth session below.
  }
  try {
    if (deps.getSession) {
      return await deps.getSession();
    }
    const session = await vscode.authentication.getSession('github', ['repo'], {
      createIfNone: false,
    });
    return session?.accessToken;
  } catch {
    return undefined;
  }
}

function clientFor(token: string, deps: GitHubDeps): GitHubClient {
  return new GitHubClient(token, deps.fetchFn);
}

function apiFailureMessage(err: unknown): string {
  if (err instanceof GitHubApiError) {
    if (err.status === 401) {
      return 'GitHub rejected the token. Say set GitHub token to save a new one.';
    }
    if (err.status === 404) {
      return 'GitHub could not find that pull request or repository. Check the number and the remote.';
    }
    return `GitHub failed: ${redactUrlCredentials(err.message)}`;
  }
  return 'GitHub failed.';
}

// --- Repository context ---------------------------------------------------

interface RepoContext {
  folder: string;
  slug: RepoSlug;
  branch: string;
  base: string;
  commits: string[];
}

/** Branch, remote, base branch and ahead-commits for a PR draft. */
async function getRepoContext(
  deps: GitHubDeps,
): Promise<{ ctx: RepoContext } | { error: string }> {
  const folder = workspacePath(deps);
  if (!folder) {
    return { error: 'No folder is open.' };
  }
  let remote: string;
  try {
    remote = (await runGit(deps, folder, ['remote', 'get-url', 'origin'])).trim();
  } catch {
    return {
      error:
        'This folder has no GitHub remote. Add an origin remote pointing at github.com first.',
    };
  }
  const slug = parseRepoSlug(remote);
  if (!slug) {
    return {
      error:
        'The origin remote is not a GitHub repository, so I cannot make a pull request for it.',
    };
  }
  const branch = (
    await runGit(deps, folder, ['branch', '--show-current']).catch(() => '')
  ).trim();
  if (!branch) {
    return { error: 'You are not on a branch, so there is no branch to make a pull request from.' };
  }
  let base = 'main';
  try {
    const originHead = (
      await runGit(deps, folder, [
        'symbolic-ref',
        '--short',
        'refs/remotes/origin/HEAD',
      ])
    ).trim();
    if (originHead.startsWith('origin/')) {
      base = originHead.slice('origin/'.length);
    }
  } catch {
    // No origin/HEAD (never fetched, or no default branch): 'main'.
  }
  let commits: string[] = [];
  try {
    const log = await runGit(deps, folder, [
      'log',
      `origin/${base}..HEAD`,
      '--format=%s',
    ]);
    commits = log.split('\n').map((l) => l.trim()).filter(Boolean);
  } catch {
    try {
      const log = await runGit(deps, folder, [
        'log',
        `${base}..HEAD`,
        '--format=%s',
      ]);
      commits = log.split('\n').map((l) => l.trim()).filter(Boolean);
    } catch {
      commits = [];
    }
  }
  return { ctx: { folder, slug, branch, base, commits } };
}

// --- Pull request creation (draft + confirm) -------------------------------

interface PrDraft {
  slug: RepoSlug;
  head: string;
  base: string;
  title: string;
  body: string;
}

let pendingDraft: PrDraft | undefined;
/** True while a confirm/merge/review submit is in flight (double-say guard). */
let githubWriteInFlight = false;
let activePr:
  | { slug: RepoSlug; number: number; title: string; url: string }
  | undefined;

/** "create a pull request" — build the draft and ask for confirmation. */
export async function createPullRequest(
  speak: SpeakFn,
  deps: GitHubDeps = {},
): Promise<void> {
  const result = await getRepoContext(deps);
  if ('error' in result) {
    await speak(result.error);
    return;
  }
  const { ctx } = result;
  if (ctx.branch === ctx.base) {
    await speak(
      `You are on ${ctx.base}. Switch to a feature branch first, then say create a pull request.`,
    );
    return;
  }
  const { title, body } = buildPrTitleBody(ctx.commits);
  if (!title) {
    await speak(
      `Branch ${ctx.branch} has no new commits compared to ${ctx.base}, so there is nothing to put in a pull request.`,
    );
    return;
  }
  pendingDraft = {
    slug: ctx.slug,
    head: ctx.branch,
    base: ctx.base,
    title,
    body,
  };
  await speak(
    `Draft pull request from ${ctx.branch} into ${ctx.base}. ` +
      `Title: ${title}. ` +
      (body
        ? `Description: ${body}. `
        : 'No description yet. ') +
      'Say confirm pull request to create it, title it followed by a new title to change it, or cancel the pull request.',
  );
}

/** "title it ..." — change the draft title. */
export async function setPrTitle(
  title: string,
  speak: SpeakFn,
): Promise<void> {
  if (!pendingDraft) {
    await speak('No pull request draft. Say create a pull request first.');
    return;
  }
  if (!title.trim()) {
    await speak('The title cannot be empty. Say title it, followed by the new title.');
    return;
  }
  pendingDraft.title = title.trim();
  await speak(
    `Title is now: ${pendingDraft.title}. Say confirm pull request to create it.`,
  );
}

/** "describe it as ..." — change the draft description. */
export async function setPrDescription(
  description: string,
  speak: SpeakFn,
): Promise<void> {
  if (!pendingDraft) {
    await speak('No pull request draft. Say create a pull request first.');
    return;
  }
  pendingDraft.body = description.trim();
  await speak(
    `Description is now: ${pendingDraft.body}. Say confirm pull request to create it.`,
  );
}

/** "cancel the pull request" — drop the draft, create nothing. */
export async function cancelPullRequest(speak: SpeakFn): Promise<void> {
  if (!pendingDraft) {
    await speak('No pull request draft to cancel.');
    return;
  }
  pendingDraft = undefined;
  await speak('Cancelled the pull request draft.');
}

/** "confirm pull request" — create the drafted PR on GitHub. */
export async function confirmPullRequest(
  speak: SpeakFn,
  deps: GitHubDeps = {},
): Promise<void> {
  if (!pendingDraft) {
    await speak('No pull request draft. Say create a pull request first.');
    return;
  }
  const token = await resolveGitHubToken(deps);
  if (!token) {
    await speak(TOKEN_NEEDED);
    return;
  }
  if (githubWriteInFlight) {
    await speak('Already working on that — give it a moment.');
    return;
  }
  githubWriteInFlight = true;
  const draft = pendingDraft;
  try {
    const created = await clientFor(token, deps).createPullRequest({
      owner: draft.slug.owner,
      repo: draft.slug.repo,
      head: draft.head,
      base: draft.base,
      title: draft.title,
      body: draft.body,
    });
    pendingDraft = undefined;
    activePr = {
      slug: draft.slug,
      number: created.number,
      title: created.title,
      url: created.html_url,
    };
    await speak(
      `Created pull request ${created.number}, titled ${created.title}.`,
    );
  } catch (err) {
    await speak(apiFailureMessage(err));
  } finally {
    githubWriteInFlight = false;
  }
}

// --- Pull request review (hunk by hunk) ------------------------------------
// Reuses the local diff-review hunk shape (formatHunk / formatDiffSummary
// from diffReview.ts): a PR review walks the PR's file patches exactly
// like "review changes" walks `git diff HEAD`. The difference is what
// approve/undo mean here: approve marks the hunk approved, undo marks
// it as needing changes. When every hunk is decided, the review is
// submitted to GitHub — approve if all approved, request-changes
// otherwise — and only then is it reported as submitted.

interface PrReviewState {
  slug: RepoSlug;
  pr: PullRequest;
  hunks: DiffHunk[];
  index: number;
  decisions: ('approved' | 'needs-changes' | 'undecided')[];
}

let prReview: PrReviewState | undefined;

export function isPrReviewActive(): boolean {
  return prReview !== undefined;
}

function speakPrHunk(state: PrReviewState, speak: SpeakFn): Promise<void> {
  return speak(
    formatHunk(state.hunks[state.index], state.index, state.hunks.length),
  );
}

function noPrReview(speak: SpeakFn): Promise<void> {
  return speak(
    'No pull request review in progress. Say review the pull request first.',
  );
}

/**
 * "review the pull request" / "review pull request 12" — fetch the PR
 * and its files, then read the first hunk aloud.
 */
export async function reviewPullRequest(
  number: number | undefined,
  speak: SpeakFn,
  deps: GitHubDeps = {},
): Promise<void> {
  const prNumber = number ?? activePr?.number;
  if (!prNumber) {
    await speak(
      'Which pull request? Say review pull request followed by the number, or create one first.',
    );
    return;
  }
  const token = await resolveGitHubToken(deps);
  if (!token) {
    await speak(TOKEN_NEEDED);
    return;
  }
  const folder = workspacePath(deps);
  if (!folder) {
    await speak('No folder is open.');
    return;
  }
  let remote: string;
  try {
    remote = (await runGit(deps, folder, ['remote', 'get-url', 'origin'])).trim();
  } catch {
    await speak('This folder has no GitHub remote.');
    return;
  }
  const slug = parseRepoSlug(remote);
  if (!slug) {
    await speak('The origin remote is not a GitHub repository.');
    return;
  }
  const client = clientFor(token, deps);
  try {
    const pr = await client.getPullRequest(slug.owner, slug.repo, prNumber);
    const files = await client.listPullRequestFiles(
      slug.owner,
      slug.repo,
      prNumber,
    );
    activePr = {
      slug,
      number: pr.number,
      title: pr.title,
      url: pr.html_url,
    };
    const hunks = prFilesToHunks(files);
    if (hunks.length === 0) {
      prReview = undefined;
      await speak(`${formatPrSummary(pr)} It has no reviewable changes.`);
      return;
    }
    prReview = {
      slug,
      pr,
      hunks,
      index: 0,
      decisions: hunks.map(() => 'undecided'),
    };
    await speak(
      `${formatPrSummary(pr)} ${formatDiffSummary(hunks)} ${formatHunk(hunks[0], 0, hunks.length)}`,
    );
  } catch (err) {
    await speak(apiFailureMessage(err));
  } finally {
    githubWriteInFlight = false;
  }
}

/** "next hunk" during a PR review. */
export async function nextPrHunk(speak: SpeakFn): Promise<void> {
  if (!prReview) {
    await noPrReview(speak);
    return;
  }
  if (prReview.index + 1 >= prReview.hunks.length) {
    await speak(
      `That was the last change. ${prReview.hunks.length} ${prReview.hunks.length === 1 ? 'change' : 'changes'} in total.`,
    );
    return;
  }
  prReview.index += 1;
  await speakPrHunk(prReview, speak);
}

/** "previous hunk" during a PR review. */
export async function prevPrHunk(speak: SpeakFn): Promise<void> {
  if (!prReview) {
    await noPrReview(speak);
    return;
  }
  if (prReview.index === 0) {
    await speak('This is the first change.');
    return;
  }
  prReview.index -= 1;
  await speakPrHunk(prReview, speak);
}

/** Submit the review once every hunk has a decision. */
async function submitPrReview(
  state: PrReviewState,
  speak: SpeakFn,
  deps: GitHubDeps,
): Promise<void> {
  const token = await resolveGitHubToken(deps);
  if (!token) {
    await speak(
      'All changes decided, but I could not submit the review. ' +
        TOKEN_NEEDED +
        ' Then say approve this change to try submitting again.',
    );
    return;
  }
  const needsChanges = state.decisions
    .map((d, i) => (d === 'needs-changes' ? i : -1))
    .filter((i) => i >= 0);
  const allApproved = needsChanges.length === 0;
  const body = allApproved
    ? undefined
    : 'Changes requested on:\n' +
      needsChanges
        .map((i) => {
          const h = state.hunks[i];
          return `- Change ${i + 1} of ${state.hunks.length}, file ${h.file}, old lines ${h.oldStart} to ${h.oldStart + Math.max(h.oldCount, 1) - 1}`;
        })
        .join('\n');
  if (githubWriteInFlight) {
    return;
  }
  githubWriteInFlight = true;
  try {
    await clientFor(token, deps).createReview(
      state.slug.owner,
      state.slug.repo,
      state.pr.number,
      allApproved ? 'APPROVE' : 'REQUEST_CHANGES',
      body,
    );
    prReview = undefined;
    await speak(
      allApproved
        ? `Review submitted: approved pull request ${state.pr.number}. Say merge the pull request to merge it.`
        : `Review submitted: changes requested on ${needsChanges.length} ${needsChanges.length === 1 ? 'change' : 'changes'} in pull request ${state.pr.number}.`,
    );
  } catch (err) {
    // Keep the decisions so the user can retry instead of re-walking
    // every hunk: saying approve/undo on the current hunk resubmits.
    await speak(
      `I decided all the changes but could not submit the review. ${apiFailureMessage(err)} Say approve this change to try submitting again.`,
    );
  } finally {
    githubWriteInFlight = false;
  }
}

async function decidePrHunk(
  decision: 'approved' | 'needs-changes',
  speak: SpeakFn,
  deps: GitHubDeps,
): Promise<void> {
  if (!prReview) {
    await noPrReview(speak);
    return;
  }
  const state = prReview;
  state.decisions[state.index] = decision;
  const total = state.hunks.length;
  const current = state.index + 1;
  if (state.decisions.every((d) => d !== 'undecided')) {
    await submitPrReview(state, speak, deps);
    return;
  }
  // Move to the next undecided hunk (usually the next one).
  let next = state.index + 1;
  while (next < total && state.decisions[next] !== 'undecided') {
    next += 1;
  }
  if (next >= total) {
    next = state.decisions.findIndex((d) => d === 'undecided');
  }
  state.index = next;
  const verb =
    decision === 'approved'
      ? 'Approved'
      : 'Marked as needing changes';
  await speak(
    `${verb} change ${current} of ${total}. ${formatHunk(state.hunks[state.index], state.index, total)}`,
  );
}

/** "approve this hunk" during a PR review. */
export async function approvePrHunk(
  speak: SpeakFn,
  deps: GitHubDeps = {},
): Promise<void> {
  await decidePrHunk('approved', speak, deps);
}

/** "undo this hunk" during a PR review — marks it as needing changes. */
export async function undoPrHunk(
  speak: SpeakFn,
  deps: GitHubDeps = {},
): Promise<void> {
  await decidePrHunk('needs-changes', speak, deps);
}

// --- Merge conflicts -------------------------------------------------------
// Conflicts are resolved on the local checkout (the merge state lives
// there, not in the API): read the conflicted file, resolve each
// `<<<<<<<` / `=======` / `>>>>>>>` block with the spoken choice, write
// it back and `git add` it. "resolve the conflict" with no choice walks
// the blocks one at a time; "resolve the conflict keep ours" (or
// "in <file> keep theirs") resolves a whole file at once.

interface ConflictSession {
  folder: string;
  files: string[];
  fileIndex: number;
  content: string;
  blocks: ConflictBlock[];
  blockIndex: number;
  choices: ConflictChoice[];
}

let conflictSession: ConflictSession | undefined;

async function listConflictedFiles(
  deps: GitHubDeps,
  folder: string,
): Promise<string[]> {
  try {
    const out = await runGit(deps, folder, [
      'diff',
      '--name-only',
      '-z',
      '--diff-filter=U',
    ]);
    return out
      .split('\0')
      .map((l) => safeWorkspaceRelativePath(l))
      .filter((l): l is string => l !== undefined);
  } catch {
    return [];
  }
}

async function readWorkspaceFile(
  folder: string,
  file: string,
): Promise<string> {
  const uri = vscode.Uri.file(`${folder}/${file}`);
  const bytes = await vscode.workspace.fs.readFile(uri);
  return new TextDecoder().decode(bytes);
}

async function writeWorkspaceFile(
  folder: string,
  file: string,
  content: string,
): Promise<void> {
  const uri = vscode.Uri.file(`${folder}/${file}`);
  await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(content));
}

function baseName(p: string): string {
  return p.split('/').pop() ?? p;
}

async function startConflictSession(
  _deps: GitHubDeps,
  folder: string,
  files: string[],
  speak: SpeakFn,
): Promise<void> {
  const file = files[0];
  const content = await readWorkspaceFile(folder, file);
  const blocks = parseConflictMarkers(content);
  if (blocks.length === 0) {
    await speak(`No conflict markers in ${baseName(file)}.`);
    return;
  }
  conflictSession = {
    folder,
    files,
    fileIndex: 0,
    content,
    blocks,
    blockIndex: 0,
    choices: [],
  };
  await speak(
    `${files.length} ${files.length === 1 ? 'file has' : 'files have'} conflicts, starting with ${baseName(file)}. ` +
      formatConflictBlock(blocks[0], baseName(file), blocks.length),
  );
}

async function finishConflictFile(
  session: ConflictSession,
  deps: GitHubDeps,
  speak: SpeakFn,
): Promise<void> {
  const file = session.files[session.fileIndex];
  const resolved = resolveConflictContent(session.content, session.choices);
  // Overwrite protection: if the file changed on disk while the user
  // was deciding, writing the stale resolution would clobber that edit.
  const current = await readWorkspaceFile(session.folder, file).catch(
    () => undefined,
  );
  if (current !== session.content) {
    conflictSession = undefined;
    await speak(
      `${baseName(file)} changed while you were deciding, so I did not overwrite it. Say resolve the conflict to start again.`,
    );
    return;
  }
  try {
    await writeWorkspaceFile(session.folder, file, resolved);
  } catch {
    conflictSession = undefined;
    await speak(
      `I resolved the conflicts in ${baseName(file)} but could not save it.`,
    );
    return;
  }
  try {
    await runGit(deps, session.folder, ['add', '--', file]);
  } catch {
    conflictSession = undefined;
    await speak(
      `I saved the resolved ${baseName(file)}, but could not stage it with git add.`,
    );
    return;
  }
  const nextFileIndex = session.fileIndex + 1;
  if (nextFileIndex >= session.files.length) {
    conflictSession = undefined;
    await speak(
      `Resolved the conflicts in ${baseName(file)}. All conflicts resolved — you can commit and push now.`,
    );
    return;
  }
  const nextFile = session.files[nextFileIndex];
  try {
    const content = await readWorkspaceFile(session.folder, nextFile);
    const blocks = parseConflictMarkers(content);
    if (blocks.length === 0) {
      conflictSession = undefined;
      await speak(
        `Resolved the conflicts in ${baseName(file)}. ${baseName(nextFile)} has no conflict markers left.`,
      );
      return;
    }
    conflictSession = {
      ...session,
      fileIndex: nextFileIndex,
      content,
      blocks,
      blockIndex: 0,
      choices: [],
    };
    await speak(
      `Resolved the conflicts in ${baseName(file)}. Next file: ${baseName(nextFile)}. ` +
        formatConflictBlock(blocks[0], baseName(nextFile), blocks.length),
    );
  } catch {
    conflictSession = undefined;
    await speak(
      `Resolved the conflicts in ${baseName(file)}, but I could not read ${baseName(nextFile)}.`,
    );
  }
}

/**
 * "resolve the conflict" — with a choice (and optionally a file)
 * resolves a whole file at once; with no choice, walks the conflict
 * blocks one at a time and asks for each one.
 */
export async function resolveConflict(
  choice: ConflictChoice | undefined,
  file: string | undefined,
  speak: SpeakFn,
  deps: GitHubDeps = {},
): Promise<void> {
  const folder = workspacePath(deps);
  if (!folder) {
    await speak('No folder is open.');
    return;
  }
  // A choice spoken mid-walk belongs to the current block.
  if (choice && conflictSession) {
    await resolveConflictChoice(choice, speak, deps);
    return;
  }
  if (file) {
    const safeFile = safeWorkspaceRelativePath(file);
    if (!safeFile) {
      await speak('That file is outside this workspace, so I will not touch it.');
      return;
    }
    file = safeFile;
    const content = await readWorkspaceFile(folder, file).catch(() => undefined);
    if (content === undefined) {
      await speak(`I could not read ${baseName(file)}.`);
      return;
    }
    const blocks = parseConflictMarkers(content);
    if (blocks.length === 0) {
      await speak(`No conflict markers in ${baseName(file)}.`);
      return;
    }
    if (!choice) {
      conflictSession = {
        folder,
        files: [file],
        fileIndex: 0,
        content,
        blocks,
        blockIndex: 0,
        choices: [],
      };
      await speak(formatConflictBlock(blocks[0], baseName(file), blocks.length));
      return;
    }
    const resolved = resolveConflictContent(
      content,
      blocks.map(() => choice),
    );
    try {
      await writeWorkspaceFile(folder, file, resolved);
      await runGit(deps, folder, ['add', '--', file]);
      await speak(
        `Resolved ${blocks.length} ${blocks.length === 1 ? 'conflict' : 'conflicts'} in ${baseName(file)}, keeping ${choice}.`,
      );
    } catch {
      await speak(`I could not save ${baseName(file)}.`);
    }
    return;
  }
  const files = await listConflictedFiles(deps, folder);
  if (files.length === 0) {
    await speak('No conflicts. Nothing to resolve.');
    return;
  }
  if (choice) {
    // One choice for the first conflicted file; the rest wait their turn.
    const first = files[0];
    const content = await readWorkspaceFile(folder, first).catch(() => undefined);
    if (content === undefined) {
      await speak(`I could not read ${baseName(first)}.`);
      return;
    }
    const blocks = parseConflictMarkers(content);
    const resolved = resolveConflictContent(
      content,
      blocks.map(() => choice),
    );
    try {
      await writeWorkspaceFile(folder, first, resolved);
      await runGit(deps, folder, ['add', '--', first]);
    } catch {
      await speak(`I could not save ${baseName(first)}.`);
      return;
    }
    const remaining = files.length - 1;
    await speak(
      `Resolved the conflicts in ${baseName(first)}, keeping ${choice}.` +
        (remaining > 0
          ? ` ${remaining} ${remaining === 1 ? 'file still has' : 'files still have'} conflicts. Say resolve the conflict to continue.`
          : ' All conflicts resolved — you can commit and push now.'),
    );
    return;
  }
  if (conflictSession) {
    const block = conflictSession.blocks[conflictSession.blockIndex];
    await speak(
      formatConflictBlock(
        block,
        baseName(conflictSession.files[conflictSession.fileIndex]),
        conflictSession.blocks.length,
      ),
    );
    return;
  }
  try {
    await startConflictSession(deps, folder, files, speak);
  } catch {
    conflictSession = undefined;
    await speak(`I could not read ${baseName(files[0])}.`);
  }
}

/** "keep ours" / "keep theirs" / "keep both" — decide the current block. */
export async function resolveConflictChoice(
  choice: ConflictChoice,
  speak: SpeakFn,
  deps: GitHubDeps = {},
): Promise<void> {
  if (!conflictSession) {
    await speak(
      'No conflict is waiting for a choice. Say resolve the conflict first.',
    );
    return;
  }
  const session = conflictSession;
  session.choices[session.blockIndex] = choice;
  const blockNumber = session.blockIndex + 1;
  const total = session.blocks.length;
  session.blockIndex += 1;
  if (session.blockIndex < total) {
    const file = session.files[session.fileIndex];
    await speak(
      `Kept ${choice} for conflict ${blockNumber} of ${total}. ` +
        formatConflictBlock(
          session.blocks[session.blockIndex],
          baseName(file),
          total,
        ),
    );
    return;
  }
  await finishConflictFile(session, deps, speak);
}

// --- Merge -------------------------------------------------------------------

/** "merge the pull request" — merge the active PR on GitHub. */
export async function mergePullRequest(
  speak: SpeakFn,
  deps: GitHubDeps = {},
): Promise<void> {
  if (!activePr) {
    await speak(
      'No pull request open. Say review the pull request first, or create one.',
    );
    return;
  }
  const token = await resolveGitHubToken(deps);
  if (!token) {
    await speak(TOKEN_NEEDED);
    return;
  }
  if (githubWriteInFlight) {
    await speak('Already working on that — give it a moment.');
    return;
  }
  githubWriteInFlight = true;
  const pr = activePr;
  const client = clientFor(token, deps);
  try {
    const current = await client.getPullRequest(
      pr.slug.owner,
      pr.slug.repo,
      pr.number,
    );
    if (current.merged) {
      await speak(`Pull request ${pr.number} is already merged.`);
      activePr = undefined;
      prReview = undefined;
      return;
    }
    if (current.state === 'closed') {
      await speak(`Pull request ${pr.number} is closed, so it cannot be merged.`);
      activePr = undefined;
      prReview = undefined;
      return;
    }
    if (current.mergeable === false) {
      await speak(
        `Pull request ${pr.number} has conflicts. Say resolve the conflict first, then merge it.`,
      );
      return;
    }
    if (current.mergeable === null) {
      await speak(
        'GitHub is still checking whether this pull request can merge. Try again in a moment.',
      );
      return;
    }
    const result = await client.mergePullRequest(
      pr.slug.owner,
      pr.slug.repo,
      pr.number,
      'merge',
    );
    if (result.merged) {
      activePr = undefined;
      prReview = undefined;
      await speak(`Merged pull request ${pr.number}.`);
    } else {
      await speak(
        `GitHub did not merge pull request ${pr.number}: ${result.message ?? 'unknown reason'}.`,
      );
    }
  } catch (err) {
    await speak(apiFailureMessage(err));
  } finally {
    githubWriteInFlight = false;
  }
}
