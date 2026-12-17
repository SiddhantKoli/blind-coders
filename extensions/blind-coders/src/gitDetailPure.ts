/**
 * Git spoken detail — pure TypeScript, no VS Code dependency.
 *
 * Parses the machine-readable git output the detailed voice commands
 * ask for (`status --porcelain=v2 --branch -z`, `diff HEAD --numstat
 * -z`, `log` with unit/record separators, `for-each-ref`, and
 * `stash list`) and formats it as bounded spoken summaries: totals
 * first, then a capped list, so a huge repo never becomes a huge
 * utterance. Everything here is read-only — no function in this module
 * can stage, switch, stash, apply or drop anything.
 *
 * Commit subjects and stash messages are free text a user typed once;
 * they are passed through the secret/URL-credential redactors before
 * being spoken, and truncated, so a pasted token in a commit message
 * is not read back aloud.
 */

import { redactSecrets } from './redact';
import { redactUrlCredentials } from './githubApi';

/** Cap a spoken list, keeping the total honest ("…and 7 more"). */
function capped(names: string[], cap: number): string {
  const shown = names.slice(0, cap).join(', ');
  return names.length > cap ? `${shown}, and ${names.length - cap} more` : shown;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Make free text (commit subject, stash message) safe to speak. */
export function speakableGitText(text: string, maxLength = 120): string {
  const cleaned = redactSecrets(redactUrlCredentials(text), [])
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > maxLength
    ? `${cleaned.slice(0, maxLength - 1).trimEnd()}…`
    : cleaned;
}

// --- Detailed status (porcelain v2) ------------------------------------

export interface GitStatusEntry {
  path: string;
  /** Original path for a rename/copy. */
  origPath?: string;
  /** Index (staged) status letter, '.' when unchanged. */
  index: string;
  /** Worktree (unstaged) status letter, '.' when unchanged. */
  worktree: string;
  untracked: boolean;
  conflicted: boolean;
}

export interface GitStatusDetail {
  /** Current branch name; undefined when detached / unborn. */
  branch?: string;
  detached: boolean;
  upstream?: string;
  ahead: number;
  behind: number;
  entries: GitStatusEntry[];
}

const CONFLICT_PAIRS = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);

/**
 * Parse `git status --porcelain=v2 --branch -z` output.
 *
 * With `-z`, fields are NUL-separated and paths are unquoted, so
 * spaces and unicode survive; a rename entry (`2 …`) is followed by
 * its original path as a separate field. Malformed lines are skipped
 * rather than guessed at.
 */
export function parsePorcelainV2(output: string): GitStatusDetail {
  const detail: GitStatusDetail = {
    detached: false,
    ahead: 0,
    behind: 0,
    entries: [],
  };
  const fields = output.split('\0');
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i].replace(/^\n+/, '');
    if (!field) {
      continue;
    }
    if (field.startsWith('# branch.head ')) {
      const head = field.slice('# branch.head '.length).trim();
      if (head === '(detached from)' || head.startsWith('(detached')) {
        detail.detached = true;
      } else if (head && head !== '(no branch)') {
        detail.branch = head;
      }
      continue;
    }
    if (field.startsWith('# branch.upstream ')) {
      detail.upstream = field.slice('# branch.upstream '.length).trim();
      continue;
    }
    if (field.startsWith('# branch.ab ')) {
      const match = field.match(/\+(\d+)\s+-(\d+)/);
      if (match) {
        detail.ahead = parseInt(match[1], 10);
        detail.behind = parseInt(match[2], 10);
      }
      continue;
    }
    if (field.startsWith('# ')) {
      continue; // branch.oid and anything newer: not spoken.
    }
    if (field.startsWith('? ')) {
      detail.entries.push({
        path: field.slice(2),
        index: '?',
        worktree: '?',
        untracked: true,
        conflicted: false,
      });
      continue;
    }
    if (field.startsWith('! ')) {
      continue; // Ignored files are never spoken.
    }
    // Ordinary `1 XY … path`, rename `2 XY … R100 path` (+ orig field),
    // unmerged `u XY … path`. XY is always the second token.
    const kind = field[0];
    if (kind !== '1' && kind !== '2' && kind !== 'u') {
      continue;
    }
    const xy = field.slice(2, 4);
    if (!/^[MADRCU.]{2}$/.test(xy)) {
      continue;
    }
    // Path is after the fixed metadata tokens: 8 for `1`, 9 for `2`
    // (extra score token), 10 for `u`. Paths may contain spaces, so
    // split off exactly that many leading tokens and keep the rest.
    const metaTokens = kind === '1' ? 8 : kind === '2' ? 9 : 10;
    const rest = field.split(' ').slice(metaTokens).join(' ');
    if (!rest) {
      continue;
    }
    const entry: GitStatusEntry = {
      path: rest,
      index: xy[0],
      worktree: xy[1],
      untracked: false,
      conflicted: kind === 'u' || CONFLICT_PAIRS.has(xy),
    };
    if (kind === '2') {
      const orig = fields[i + 1];
      if (orig) {
        entry.origPath = orig;
        i += 1; // Consume the original-path field.
      }
    }
    detail.entries.push(entry);
  }
  return detail;
}

const INDEX_WORDS: Record<string, string> = {
  M: 'modified',
  A: 'added',
  D: 'deleted',
  R: 'renamed',
  C: 'copied',
  U: 'conflicted',
};

/** One entry as a short spoken label, e.g. "renamed old.ts to new.ts". */
function entryLabel(entry: GitStatusEntry): string {
  if (entry.origPath) {
    return `${entry.origPath} to ${entry.path}`;
  }
  return entry.path;
}

/**
 * Detailed spoken status: branch + upstream distance, then staged,
 * unstaged, untracked and conflicted groups (counts always, names
 * capped per group). A file changed in both index and worktree is
 * named in both groups — that is the point of asking in detail.
 */
export function formatStatusDetail(detail: GitStatusDetail): string {
  const where = detail.branch
    ? `On branch ${detail.branch}.`
    : detail.detached
      ? 'Detached HEAD, not on a branch.'
      : 'No branch yet.';
  const sync: string[] = [];
  if (detail.upstream) {
    if (detail.ahead > 0) {
      sync.push(`${plural(detail.ahead, 'commit', 'commits')} ahead of ${detail.upstream}`);
    }
    if (detail.behind > 0) {
      sync.push(`${plural(detail.behind, 'commit', 'commits')} behind ${detail.upstream}`);
    }
    if (sync.length === 0) {
      sync.push(`up to date with ${detail.upstream}`);
    }
  }
  const syncText = sync.length ? ` ${sync.join(', ')}.` : '';
  if (detail.entries.length === 0) {
    return `${where}${syncText} Working tree clean, nothing changed.`;
  }
  const staged = detail.entries.filter(
    (e) => !e.untracked && !e.conflicted && e.index !== '.',
  );
  const unstaged = detail.entries.filter(
    (e) => !e.untracked && !e.conflicted && e.worktree !== '.',
  );
  const untracked = detail.entries.filter((e) => e.untracked);
  const conflicted = detail.entries.filter((e) => e.conflicted);
  const parts: string[] = [
    `${where}${syncText}`,
    `${plural(detail.entries.length, 'changed file', 'changed files')} in total.`,
  ];
  const group = (label: string, entries: GitStatusEntry[], statusOf: (e: GitStatusEntry) => string) => {
    if (entries.length === 0) {
      return;
    }
    const names = entries.map((e) => {
      const word = INDEX_WORDS[statusOf(e)];
      return word && word !== 'modified' ? `${entryLabel(e)} (${word})` : entryLabel(e);
    });
    parts.push(`${label}: ${plural(entries.length, 'file', 'files')}: ${capped(names, 5)}.`);
  };
  group('Staged', staged, (e) => e.index);
  group('Unstaged', unstaged, (e) => e.worktree);
  group('Untracked', untracked, () => '?');
  if (conflicted.length > 0) {
    parts.push(
      `Conflicted: ${plural(conflicted.length, 'file', 'files')}: ${capped(conflicted.map(entryLabel), 5)}. Resolve these before committing.`,
    );
  }
  return parts.join(' ');
}

/** Dirty-file count for the branch-switch guard (untracked included). */
export function dirtyCount(detail: GitStatusDetail): number {
  return detail.entries.length;
}

// --- Diff summary per file (numstat) ------------------------------------

export interface GitDiffFile {
  path: string;
  origPath?: string;
  /** Lines added; undefined for a binary file. */
  added?: number;
  /** Lines deleted; undefined for a binary file. */
  deleted?: number;
}

/**
 * Parse `git diff HEAD --numstat -z` output. Each record is
 * `added<TAB>deleted<TAB>path`; binary files use `-` for both counts
 * and a rename has an empty path field followed by orig and new path
 * as separate NUL fields.
 */
export function parseNumstat(output: string): GitDiffFile[] {
  const files: GitDiffFile[] = [];
  const fields = output.split('\0');
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i].replace(/^\n+/, '');
    if (!field) {
      continue;
    }
    const match = field.match(/^(\d+|-)\t(\d+|-)\t(.*)$/s);
    if (!match) {
      continue;
    }
    const file: GitDiffFile = {
      path: match[3],
      added: match[1] === '-' ? undefined : parseInt(match[1], 10),
      deleted: match[2] === '-' ? undefined : parseInt(match[2], 10),
    };
    if (!file.path) {
      // Rename/copy: next two fields are original then new path.
      const orig = fields[i + 1];
      const next = fields[i + 2];
      if (!orig || !next) {
        continue;
      }
      file.origPath = orig;
      file.path = next;
      i += 2;
    }
    files.push(file);
  }
  return files;
}

/**
 * Spoken per-file diff summary vs HEAD (staged + unstaged together):
 * totals, then each file's +added/-deleted, biggest change first,
 * capped. Untracked files are not in `git diff HEAD`, so the caller
 * passes their count and it is announced rather than hidden.
 */
export function formatDiffSummaryPerFile(
  files: GitDiffFile[],
  untrackedCount = 0,
): string {
  const untrackedNote =
    untrackedCount > 0
      ? ` ${plural(untrackedCount, 'untracked file is', 'untracked files are')} not in this diff.`
      : '';
  if (files.length === 0) {
    return `No tracked changes against HEAD.${untrackedNote}`;
  }
  const totalAdded = files.reduce((sum, f) => sum + (f.added ?? 0), 0);
  const totalDeleted = files.reduce((sum, f) => sum + (f.deleted ?? 0), 0);
  const binary = files.filter((f) => f.added === undefined).length;
  const sorted = [...files].sort(
    (a, b) =>
      (b.added ?? 0) + (b.deleted ?? 0) - ((a.added ?? 0) + (a.deleted ?? 0)),
  );
  const labels = sorted.map((f) => {
    const name = f.origPath ? `${f.origPath} to ${f.path}` : f.path;
    return f.added === undefined
      ? `${name}, binary`
      : `${name}, plus ${f.added}, minus ${f.deleted}`;
  });
  const binaryNote = binary
    ? `, including ${plural(binary, 'binary file', 'binary files')}`
    : '';
  return (
    `Diff against HEAD: ${plural(files.length, 'file', 'files')}${binaryNote}, ` +
    `plus ${plural(totalAdded, 'line', 'lines')}, minus ${plural(totalDeleted, 'line', 'lines')} in total. ` +
    `${capped(labels, 10)}.${untrackedNote}`
  );
}

// --- Last commits --------------------------------------------------------

export interface GitCommitInfo {
  hash: string;
  subject: string;
  author: string;
  /** Relative date as git phrased it, e.g. "2 hours ago". */
  when: string;
}

/** `git log --format=%h%x1f%s%x1f%an%x1f%ar%x1e` — unit/record separated. */
export function parseCommitLog(output: string): GitCommitInfo[] {
  const commits: GitCommitInfo[] = [];
  for (const record of output.split('\x1e')) {
    const fields = record.replace(/^\n+/, '').split('\x1f');
    if (fields.length < 4 || !/^[0-9a-f]{4,40}$/i.test(fields[0].trim())) {
      continue;
    }
    commits.push({
      hash: fields[0].trim(),
      subject: speakableGitText(fields[1]) || '(no message)',
      author: speakableGitText(fields[2], 60),
      when: speakableGitText(fields[3], 40),
    });
  }
  return commits;
}

/** Clamp a spoken commit count to a speakable range (default 5). */
export function clampCommitCount(count: number | undefined): number {
  if (count === undefined || !Number.isFinite(count)) {
    return 5;
  }
  return Math.min(10, Math.max(1, Math.floor(count)));
}

export function formatLastCommits(commits: GitCommitInfo[]): string {
  if (commits.length === 0) {
    return 'No commits yet.';
  }
  const labels = commits.map(
    (c, i) =>
      `${i + 1}. ${c.subject}, by ${c.author}, ${c.when}, hash ${c.hash}`,
  );
  return `Last ${plural(commits.length, 'commit', 'commits')}: ${labels.join('. ')}.`;
}

// --- Branch list ----------------------------------------------------------

export interface GitBranchInfo {
  name: string;
  current: boolean;
  upstream?: string;
  /** e.g. "ahead 2, behind 1", "gone"; empty when in sync / no upstream. */
  track?: string;
}

/**
 * Parse `git for-each-ref --format=%(refname:short)%09%(HEAD)%09
 * %(upstream:short)%09%(upstream:track) refs/heads/` — local branches
 * only; remote branches are never listed as switch targets.
 */
export function parseBranchList(output: string): GitBranchInfo[] {
  const branches: GitBranchInfo[] = [];
  for (const line of output.split('\n')) {
    if (!line.trim()) {
      continue;
    }
    const [name, head, upstream, track] = line.split('\t');
    if (!name?.trim()) {
      continue;
    }
    branches.push({
      name: name.trim(),
      current: head?.trim() === '*',
      upstream: upstream?.trim() || undefined,
      track: track?.trim().replace(/^\[|\]$/g, '') || undefined,
    });
  }
  return branches;
}

export function formatBranchList(branches: GitBranchInfo[]): string {
  if (branches.length === 0) {
    return 'No local branches yet.';
  }
  const current = branches.find((b) => b.current);
  const labels = branches.map((b) => {
    const bits = [b.name];
    if (b.current) {
      bits.push('current');
    }
    if (b.upstream) {
      bits.push(
        b.track ? `tracks ${b.upstream}, ${b.track}` : `tracks ${b.upstream}`,
      );
    }
    return bits.join(', ');
  });
  const head = current
    ? `${plural(branches.length, 'local branch', 'local branches')}, you are on ${current.name}: `
    : `${plural(branches.length, 'local branch', 'local branches')}: `;
  return `${head}${capped(labels, 15)}. Say switch to branch, then a name, to change.`;
}

// --- Stash list (read-only) ----------------------------------------------

export interface GitStashInfo {
  /** e.g. "stash@{0}" */
  ref: string;
  message: string;
  when: string;
}

/** `git stash list --format=%gd%x1f%gs%x1f%ar` — listing only. */
export function parseStashList(output: string): GitStashInfo[] {
  const stashes: GitStashInfo[] = [];
  for (const line of output.split('\n')) {
    if (!line.trim()) {
      continue;
    }
    const fields = line.split('\x1f');
    if (fields.length < 3 || !/^stash@\{\d+\}$/.test(fields[0].trim())) {
      continue;
    }
    stashes.push({
      ref: fields[0].trim(),
      message: speakableGitText(fields[1]) || '(no message)',
      when: speakableGitText(fields[2], 40),
    });
  }
  return stashes;
}

export function formatStashList(stashes: GitStashInfo[]): string {
  if (stashes.length === 0) {
    return 'No stashes. Nothing is stashed.';
  }
  const labels = stashes.map(
    (s, i) => `${i + 1}. ${s.ref}, ${s.message}, ${s.when}`,
  );
  return (
    `${plural(stashes.length, 'stash', 'stashes')}: ${capped(labels, 10)}. ` +
    'Listing only: I will not apply, pop or drop a stash by voice.'
  );
}
