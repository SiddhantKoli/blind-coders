/**
 * GitHub API client + pure helpers for voice GitHub — pure TypeScript,
 * no VS Code dependency.
 *
 * `GitHubClient` talks to the GitHub REST API with an injected `fetch`
 * (defaults to the global one). It never logs, prints or stores the
 * token: the token only ever appears in the `Authorization` header of
 * the request itself. Every call path is therefore testable with a
 * visibly mocked fetch (see src/test/githubApi.test.ts) — no live
 * GitHub call is ever faked as real.
 *
 * The voice handlers live in github.ts; this module holds everything
 * that can be proven without VS Code: repo-slug parsing, PR title/body
 * building, conflict-marker parsing/resolution, turning a PR's file
 * patches into reviewable hunks, and the REST calls.
 */

import { parseDiff } from './diffReview';
import type { DiffHunk } from './diffReview';

export const GITHUB_API_BASE = 'https://api.github.com';

/** A token value is never logged; this error carries status only. */
export class GitHubApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
  }
}

export interface RepoSlug {
  owner: string;
  repo: string;
}

/**
 * Parse `owner/repo` out of a git remote URL. Accepts
 * `https://github.com/<owner>/<repo>[.git]`,
 * `git@github.com:<owner>/<repo>[.git]` and
 * `ssh://git@github.com/<owner>/<repo>[.git]`. Anything else
 * (non-GitHub host, malformed) returns undefined.
 */
export function parseRepoSlug(remoteUrl: string): RepoSlug | undefined {
  const trimmed = remoteUrl.trim();
  const match =
    trimmed.match(
      /^https?:\/\/github\.com\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/,
    ) ??
    trimmed.match(
      /^(?:git@github\.com:|ssh:\/\/git@github\.com\/)([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/,
    );
  if (!match) {
    return undefined;
  }
  return { owner: match[1], repo: match[2] };
}

/**
 * Build a PR title/body from the branch's commit subjects.
 * A spoken title replaces the first commit's subject; a spoken
 * description replaces the commit list. With no commits and no spoken
 * title the title is empty — the caller must refuse to create a PR
 * from nothing instead of inventing a title.
 */
export function buildPrTitleBody(
  commits: string[],
  spokenTitle?: string,
  spokenDescription?: string,
): { title: string; body: string } {
  const subjects = commits.map((c) => c.trim()).filter(Boolean);
  const title = spokenTitle?.trim() || subjects[0] || '';
  const body =
    spokenDescription?.trim() ||
    (subjects.length > 0
      ? subjects.map((s) => `- ${s}`).join('\n')
      : '');
  return { title, body };
}

// --- Conflict markers ----------------------------------------------------
// A conflict block in a file looks like:
//   <<<<<<< HEAD (or ours)
//   ...our lines...
//   =======
//   ...their lines...
//   >>>>>>> branch (or theirs)

export type ConflictChoice = 'ours' | 'theirs' | 'both';

export interface ConflictBlock {
  /** 0-based block number in the file. */
  index: number;
  /** 0-based line number of the `<<<<<<<` marker. */
  startLine: number;
  /** 0-based line number of the `>>>>>>>` marker. */
  endLine: number;
  ours: string[];
  theirs: string[];
}

/** Find every conflict block in file content, in order. */
export function parseConflictMarkers(content: string): ConflictBlock[] {
  const lines = content.split('\n');
  const blocks: ConflictBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    if (!lines[i].startsWith('<<<<<<<')) {
      i += 1;
      continue;
    }
    const startLine = i;
    const ours: string[] = [];
    i += 1;
    while (i < lines.length && !lines[i].startsWith('=======')) {
      ours.push(lines[i]);
      i += 1;
    }
    if (i >= lines.length) {
      break; // Unterminated marker — not a real conflict block.
    }
    i += 1; // Skip the ======= line.
    const theirs: string[] = [];
    while (i < lines.length && !lines[i].startsWith('>>>>>>>')) {
      theirs.push(lines[i]);
      i += 1;
    }
    if (i >= lines.length) {
      break;
    }
    blocks.push({
      index: blocks.length,
      startLine,
      endLine: i,
      ours,
      theirs,
    });
    i += 1;
  }
  return blocks;
}

const MAX_SPOKEN_CONFLICT_LINES = 5;

/** Spoken form of one conflict block: both sides, capped. */
export function formatConflictBlock(
  block: ConflictBlock,
  fileName: string,
  total: number,
): string {
  const short = (lines: string[]): string => {
    const shown = lines.slice(0, MAX_SPOKEN_CONFLICT_LINES);
    return shown.length > 0
      ? shown.join('; ') +
          (lines.length > MAX_SPOKEN_CONFLICT_LINES ? '; and more' : '')
      : '(nothing)';
  };
  return (
    `Conflict ${block.index + 1} of ${total} in ${fileName}. ` +
    `Ours: ${short(block.ours)}. Theirs: ${short(block.theirs)}. ` +
    `Say keep ours, keep theirs, or keep both.`
  );
}

/**
 * Resolve every conflict block in `content` using `choices[i]` for
 * block i. A missing choice leaves that block untouched (markers
 * kept), so a half-decided file is never silently resolved. 'both'
 * keeps our lines followed by their lines.
 */
export function resolveConflictContent(
  content: string,
  choices: ConflictChoice[],
): string {
  const lines = content.split('\n');
  const out: string[] = [];
  let i = 0;
  let blockIndex = 0;
  while (i < lines.length) {
    if (!lines[i].startsWith('<<<<<<<')) {
      out.push(lines[i]);
      i += 1;
      continue;
    }
    const start = i;
    const ours: string[] = [];
    i += 1;
    while (i < lines.length && !lines[i].startsWith('=======')) {
      ours.push(lines[i]);
      i += 1;
    }
    if (i >= lines.length) {
      out.push(...lines.slice(start));
      break;
    }
    i += 1;
    const theirs: string[] = [];
    while (i < lines.length && !lines[i].startsWith('>>>>>>>')) {
      theirs.push(lines[i]);
      i += 1;
    }
    if (i >= lines.length) {
      out.push(...lines.slice(start));
      break;
    }
    i += 1; // Skip the >>>>>>> line.
    const choice = choices[blockIndex];
    blockIndex += 1;
    if (choice === 'ours') {
      out.push(...ours);
    } else if (choice === 'theirs') {
      out.push(...theirs);
    } else if (choice === 'both') {
      out.push(...ours, ...theirs);
    } else {
      // No decision for this block: keep the markers as they were.
      out.push(...lines.slice(start, i));
    }
  }
  return out.join('\n');
}

// --- PR files -> reviewable hunks ----------------------------------------
// The files API returns each file's `patch` (unified hunks, no file
// headers). Wrap each patch with the headers parseDiff expects, then
// reuse the local diff-review parser — a PR review walks exactly the
// same hunk shape as "review changes".

export interface PrFile {
  filename: string;
  /** Unified diff for this file; absent for binary / too-large files. */
  patch?: string;
}

/** Turn a PR's file patches into hunks, in API order. */
export function prFilesToHunks(files: PrFile[]): DiffHunk[] {
  const hunks: DiffHunk[] = [];
  for (const file of files) {
    if (!file.patch) {
      continue;
    }
    const text =
      `diff --git a/${file.filename} b/${file.filename}\n` +
      `--- a/${file.filename}\n` +
      `+++ b/${file.filename}\n` +
      file.patch;
    hunks.push(...parseDiff(text));
  }
  return hunks;
}

// --- REST client ----------------------------------------------------------

export interface PullRequest {
  number: number;
  title: string;
  state: string;
  /** True once merged; false otherwise. */
  merged: boolean;
  /** Null while GitHub is still computing mergeability. */
  mergeable: boolean | null;
  mergeable_state?: string;
  head: { ref: string };
  base: { ref: string };
  html_url: string;
}

export interface CreatedPullRequest {
  number: number;
  title: string;
  html_url: string;
}

export interface MergeResult {
  merged: boolean;
  sha?: string;
  message?: string;
}

export type FetchFn = typeof fetch;

/**
 * Minimal GitHub REST client. `fetchFn` is injectable so tests can
 * pass a mock; production passes the global fetch. The token is held
 * in memory only, for the life of this object.
 */
export class GitHubClient {
  private readonly token: string;
  private readonly fetchFn: FetchFn;
  private readonly base: string;

  constructor(token: string, fetchFn: FetchFn = globalThis.fetch, base = GITHUB_API_BASE) {
    this.token = token;
    this.fetchFn = fetchFn;
    this.base = base;
  }

  private async request<T>(
    path: string,
    method: string,
    body?: unknown,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const response = await this.fetchFn(`${this.base}${path}`, {
        method,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${this.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/json',
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: controller.signal,
      });
      if (!response.ok) {
        let detail = '';
        try {
          const parsed = (await response.json()) as { message?: string };
          detail = parsed.message ?? '';
        } catch {
          detail = '';
        }
        throw new GitHubApiError(
          response.status,
          detail || `GitHub request failed with status ${response.status}.`,
        );
      }
      return (await response.json()) as T;
    } catch (err) {
      if (err instanceof GitHubApiError) {
        throw err;
      }
      if ((err as Error).name === 'AbortError') {
        throw new GitHubApiError(0, 'GitHub request timed out.');
      }
      throw new GitHubApiError(0, 'Could not reach GitHub. Check the network.');
    } finally {
      clearTimeout(timer);
    }
  }

  /** POST /repos/{owner}/{repo}/pulls */
  async createPullRequest(input: {
    owner: string;
    repo: string;
    head: string;
    base: string;
    title: string;
    body: string;
  }): Promise<CreatedPullRequest> {
    return this.request<CreatedPullRequest>(
      `/repos/${input.owner}/${input.repo}/pulls`,
      'POST',
      {
        title: input.title,
        head: input.head,
        base: input.base,
        body: input.body,
      },
    );
  }

  /** GET /repos/{owner}/{repo}/pulls/{number} */
  async getPullRequest(
    owner: string,
    repo: string,
    number: number,
  ): Promise<PullRequest> {
    return this.request<PullRequest>(
      `/repos/${owner}/${repo}/pulls/${number}`,
      'GET',
    );
  }

  /**
   * GET /repos/{owner}/{repo}/pulls/{number}/files, following
   * pagination (100 per page) until the last page.
   */
  async listPullRequestFiles(
    owner: string,
    repo: string,
    number: number,
  ): Promise<PrFile[]> {
    const files: PrFile[] = [];
    let url: string | undefined =
      `/repos/${owner}/${repo}/pulls/${number}/files?per_page=100`;
    while (url) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30_000);
      try {
        const response = await this.fetchFn(`${this.base}${url}`, {
          method: 'GET',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${this.token}`,
            'X-GitHub-Api-Version': '2022-11-28',
          },
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new GitHubApiError(
            response.status,
            `GitHub request failed with status ${response.status}.`,
          );
        }
        const page = (await response.json()) as PrFile[];
        files.push(...page);
        const link = response.headers.get('link') ?? '';
        const next = link.match(/<([^>]+)>;\s*rel="next"/);
        url = next ? next[1].replace(this.base, '') : undefined;
      } finally {
        clearTimeout(timer);
      }
    }
    return files;
  }

  /**
   * POST /repos/{owner}/{repo}/pulls/{number}/reviews — approve the PR
   * or request changes. `body` is required for request-changes (it
   * lists the hunks that need work); GitHub rejects a body-less
   * request-changes review.
   */
  async createReview(
    owner: string,
    repo: string,
    number: number,
    event: 'APPROVE' | 'REQUEST_CHANGES',
    body?: string,
  ): Promise<{ id: number; state: string }> {
    return this.request<{ id: number; state: string }>(
      `/repos/${owner}/${repo}/pulls/${number}/reviews`,
      'POST',
      { event, ...(body !== undefined ? { body } : {}) },
    );
  }

  /** PUT /repos/{owner}/{repo}/pulls/{number}/merge */
  async mergePullRequest(
    owner: string,
    repo: string,
    number: number,
    mergeMethod: 'merge' | 'squash' | 'rebase' = 'merge',
  ): Promise<MergeResult> {
    return this.request<MergeResult>(
      `/repos/${owner}/${repo}/pulls/${number}/merge`,
      'PUT',
      { merge_method: mergeMethod },
    );
  }
}

/** Spoken one-liner for a PR: number, title, state, mergeability. */
export function formatPrSummary(pr: PullRequest): string {
  const state = pr.merged
    ? 'merged'
    : pr.state === 'closed'
      ? 'closed'
      : pr.mergeable === false
        ? 'open but has conflicts'
        : pr.mergeable === true
          ? 'open and mergeable'
          : 'open, mergeability still being checked';
  return `Pull request ${pr.number}, ${pr.title}. ${state}.`;
}
