/**
 * Git stash reader — pure parsing and spoken formatting.
 *
 * Read-only by construction: the only git argument arrays built
 * here are `stash list` and `stash show` (with --name-status /
 * --numstat / --stat). Nothing in this module can apply, pop,
 * drop, clear or create a stash, and no file content is ever
 * requested — a stash is described by file names, change kinds
 * and plus/minus line counts only. Secret-looking files (the
 * shared isSecretPath list) are named like any other file, with
 * a note that their contents are not read; in fact no file's
 * contents are read.
 *
 * Stash messages are free text a user typed once, so they pass
 * through speakableGitText (secret/URL-credential redaction +
 * truncation) before being spoken. Asked in Hindi/Hinglish, the
 * answers are spoken back in Hinglish.
 */

import { isSecretPath } from './codebase';
import { speakableGitText } from './gitDetailPure';

export type StashLanguage = 'en' | 'hi';
export type StashMutation = 'apply' | 'pop' | 'drop' | 'clear' | 'create';

/** Stashes named in one list answer before the rest are counted. */
export const STASH_LIST_SPOKEN_LIMIT = 6;
/** Files named in one show answer before the rest are counted. */
export const STASH_FILES_SPOKEN_LIMIT = 8;

export interface StashEntry {
  /** The number in stash@{n}; 0 is the most recent. */
  index: number;
  /** e.g. "stash@{0}" */
  ref: string;
  /** Branch the stash was made on, when git recorded one. */
  branch?: string;
  /** The user's message (or the WIP subject), redacted + capped. */
  message: string;
  /** Relative age as git prints it, e.g. "2 days ago". */
  age: string;
}

export interface StashFileChange {
  /** A / M / D / R / C / T / U as git prints it. */
  status: string;
  path: string;
  /** Original path for a rename/copy. */
  origPath?: string;
  /** Insertions; undefined for a binary file or unknown. */
  added?: number;
  /** Deletions; undefined for a binary file or unknown. */
  deleted?: number;
  binary: boolean;
  /** Secret-looking path: named, contents never read. */
  secret: boolean;
}

export interface StashStatSummary {
  fileCount?: number;
  insertions: number;
  deletions: number;
  /** File paths from the stat body, in git's order. */
  files: string[];
}

/** `git stash list` arguments — listing only, unit-separator fields. */
export function buildStashListArgs(): string[] {
  return ['stash', 'list', '--format=%gd%x1f%gs%x1f%ar'];
}

/**
 * `git stash show` arguments for one stash. The index is the only
 * variable part and must be a plain non-negative integer, so the
 * ref can never smuggle an option or another revision in.
 * --include-untracked makes untracked files stashed with -u show
 * up in the summary; without it they would be silently omitted.
 */
export function buildStashShowArgs(
  index: number,
  kind: 'name-status' | 'numstat' | 'stat',
): string[] | undefined {
  if (!Number.isInteger(index) || index < 0 || index > 9999) {
    return undefined;
  }
  const ref = `stash@{${index}}`;
  if (kind === 'stat') {
    return ['stash', 'show', '--include-untracked', '--stat=200', ref];
  }
  return ['stash', 'show', '--include-untracked', `--${kind}`, '-z', ref];
}

const ON_BRANCH = /^On (.+?): (.*)$/;
const WIP_ON_BRANCH = /^WIP on (.+?): ([0-9a-f]{7,40}) (.*)$/;

/**
 * Parse `git stash list --format=%gd%x1f%gs%x1f%ar` output.
 * The reflog subject carries the branch: "On main: wip login"
 * for a named stash, "WIP on main: abc1234 subject" for a plain
 * one. Both are split so the answer can say index, branch,
 * message and age separately. Malformed lines are skipped.
 */
export function parseStashEntries(output: string): StashEntry[] {
  const entries: StashEntry[] = [];
  for (const line of output.split('\n')) {
    if (!line.trim()) {
      continue;
    }
    const fields = line.split('\x1f');
    const refMatch = /^stash@\{(\d+)\}$/.exec((fields[0] ?? '').trim());
    if (fields.length < 3 || !refMatch) {
      continue;
    }
    const subject = (fields[1] ?? '').trim();
    let branch: string | undefined;
    let message = subject;
    const wip = WIP_ON_BRANCH.exec(subject);
    const on = wip ? undefined : ON_BRANCH.exec(subject);
    if (wip) {
      branch = wip[1];
      message = `WIP: ${wip[3]}`;
    } else if (on) {
      branch = on[1];
      message = on[2];
    }
    if (branch === '(no branch)') {
      branch = undefined;
    }
    entries.push({
      index: Number(refMatch[1]),
      ref: `stash@{${refMatch[1]}}`,
      ...(branch ? { branch: speakableGitText(branch, 80) } : {}),
      message: speakableGitText(message, 100) || '(no message)',
      age: speakableGitText(fields[2] ?? '', 40),
    });
  }
  return entries;
}

function cappedList(items: string[], cap: number, language: StashLanguage): string {
  const shown = items.slice(0, cap).join('. ');
  if (items.length <= cap) {
    return shown;
  }
  const rest = items.length - cap;
  return language === 'hi'
    ? `${shown}. Aur ${rest} aur hain`
    : `${shown}. And ${rest} more`;
}

/** "list stashes" / "how many stashes" — index, branch, message, age. */
export function formatStashEntries(
  entries: StashEntry[],
  language: StashLanguage = 'en',
  countOnly = false,
): string {
  if (entries.length === 0) {
    return language === 'hi'
      ? 'Koi stash nahi hai. Kuch bhi stash nahi kiya gaya hai.'
      : 'No stashes. Nothing is stashed.';
  }
  const count = entries.length;
  if (countOnly) {
    if (language === 'hi') {
      return count === 1
        ? '1 stash hai. "Stash 0 mein kya hai" bolkar uski files sun sakte ho.'
        : `${count} stash hain. Sabse naya stash 0 hai; "stash 0 mein kya hai" bolkar uski files sun sakte ho.`;
    }
    return count === 1
      ? 'There is 1 stash. Say "what is in stash 0" to hear its files.'
      : `There are ${count} stashes. The newest is stash 0; say "what is in stash 0" to hear its files.`;
  }
  const labels = entries.map((entry) => {
    const branch = entry.branch
      ? language === 'hi'
        ? `branch ${entry.branch} par, `
        : `on branch ${entry.branch}, `
      : '';
    return `Stash ${entry.index}: ${branch}${entry.message}, ${entry.age}`;
  });
  const head =
    language === 'hi'
      ? count === 1
        ? '1 stash hai'
        : `${count} stash hain, sabse naya pehle`
      : count === 1
        ? '1 stash'
        : `${count} stashes, newest first`;
  const tail =
    language === 'hi'
      ? 'Main stash sirf padhta hoon; apply, pop ya drop nahi karta.'
      : 'I only read stashes; I will not apply, pop or drop one.';
  return `${head}. ${cappedList(labels, STASH_LIST_SPOKEN_LIMIT, language)}. ${tail}`;
}

/**
 * Parse `git stash show --name-status` output, with or without
 * -z. With -z the fields are NUL-separated (status, path, and
 * for a rename/copy: status, old path, new path) and paths are
 * unquoted; without it each line is status, tab, path(s).
 */
export function parseStashNameStatus(
  output: string,
): { status: string; path: string; origPath?: string }[] {
  const changes: { status: string; path: string; origPath?: string }[] = [];
  if (output.includes('\0')) {
    const fields = output.split('\0');
    for (let i = 0; i < fields.length; i++) {
      const status = fields[i].trim();
      if (!/^[A-Z]\d*$/.test(status)) {
        continue;
      }
      if (/^[RC]/.test(status)) {
        const origPath = fields[i + 1];
        const path = fields[i + 2];
        if (origPath && path) {
          changes.push({ status: status[0], path, origPath });
        }
        i += 2;
      } else {
        const path = fields[i + 1];
        if (path) {
          changes.push({ status: status[0], path });
        }
        i += 1;
      }
    }
    return changes;
  }
  for (const line of output.split('\n')) {
    const fields = line.split('\t');
    if (fields.length < 2 || !/^[A-Z]\d*$/.test(fields[0].trim())) {
      continue;
    }
    const status = fields[0].trim()[0];
    if (/^[RC]/.test(status) && fields.length >= 3) {
      changes.push({ status, origPath: fields[1], path: fields[2] });
    } else {
      changes.push({ status, path: fields[1] });
    }
  }
  return changes;
}

/**
 * Parse `git stash show --numstat` output, with or without -z.
 * A binary file prints "-<tab>-<tab>path". With -z a rename is
 * "added<tab>deleted<tab><NUL>old<NUL>new<NUL>".
 */
export function parseStashNumstat(
  output: string,
): { path: string; origPath?: string; added?: number; deleted?: number; binary: boolean }[] {
  const rows: {
    path: string;
    origPath?: string;
    added?: number;
    deleted?: number;
    binary: boolean;
  }[] = [];
  const push = (
    addedText: string,
    deletedText: string,
    path: string,
    origPath?: string,
  ) => {
    if (!path) {
      return;
    }
    const binary = addedText === '-' || deletedText === '-';
    rows.push({
      path,
      ...(origPath ? { origPath } : {}),
      ...(binary
        ? {}
        : { added: Number(addedText) || 0, deleted: Number(deletedText) || 0 }),
      binary,
    });
  };
  if (output.includes('\0')) {
    const fields = output.split('\0');
    for (let i = 0; i < fields.length; i++) {
      const match = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(fields[i]);
      if (!match) {
        continue;
      }
      if (match[3]) {
        push(match[1], match[2], match[3]);
      } else {
        // Rename/copy: the two paths follow as their own fields.
        push(match[1], match[2], fields[i + 2] ?? '', fields[i + 1]);
        i += 2;
      }
    }
    return rows;
  }
  for (const line of output.split('\n')) {
    const match = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line);
    if (!match) {
      continue;
    }
    // Without -z a rename prints "old => new" (possibly with a
    // shared prefix/suffix in braces); keep the new side.
    let path = match[3];
    let origPath: string | undefined;
    const brace = /^(.*)\{(.*) => (.*)\}(.*)$/.exec(path);
    if (brace) {
      origPath = `${brace[1]}${brace[2]}${brace[4]}`;
      path = `${brace[1]}${brace[3]}${brace[4]}`;
    } else if (path.includes(' => ')) {
      [origPath, path] = path.split(' => ');
    }
    push(match[1], match[2], path, origPath);
  }
  return rows;
}

/**
 * Parse `git stash show --stat` output: the per-file lines and
 * the "N files changed, X insertions(+), Y deletions(-)" summary
 * (either half may be absent when it is zero).
 */
export function parseStashStat(output: string): StashStatSummary {
  const summary: StashStatSummary = { insertions: 0, deletions: 0, files: [] };
  for (const line of output.split('\n')) {
    const total =
      /(\d+) files? changed(?:, (\d+) insertions?\(\+\))?(?:, (\d+) deletions?\(-\))?/.exec(
        line,
      );
    if (total) {
      summary.fileCount = Number(total[1]);
      summary.insertions = Number(total[2] ?? 0);
      summary.deletions = Number(total[3] ?? 0);
      continue;
    }
    const fileLine = /^\s+(.+?)\s+\|\s+(?:\d+ [+-]*|Bin \d+ -> \d+ bytes)\s*$/.exec(
      line,
    );
    if (fileLine) {
      let path = fileLine[1].trim();
      const brace = /^(.*)\{(.*) => (.*)\}(.*)$/.exec(path);
      if (brace) {
        path = `${brace[1]}${brace[3]}${brace[4]}`;
      } else if (path.includes(' => ')) {
        path = path.split(' => ')[1];
      }
      summary.files.push(path);
    }
  }
  return summary;
}

/**
 * Merge name-status (what kind of change), numstat (plus/minus)
 * and stat (fallback file list) into one change list. Name-status
 * order wins; files only the stat knows about are appended as
 * modified with unknown counts rather than dropped.
 */
export function mergeStashFiles(
  nameStatus: ReturnType<typeof parseStashNameStatus>,
  numstat: ReturnType<typeof parseStashNumstat>,
  stat: StashStatSummary,
): StashFileChange[] {
  const counts = new Map(numstat.map((row) => [row.path, row]));
  const seen = new Set<string>();
  const files: StashFileChange[] = [];
  const add = (
    status: string,
    path: string,
    origPath?: string,
  ): void => {
    if (!path || seen.has(path)) {
      return;
    }
    seen.add(path);
    const row = counts.get(path);
    files.push({
      status,
      path: speakableGitText(path, 160),
      ...(origPath ? { origPath: speakableGitText(origPath, 160) } : {}),
      ...(row && !row.binary
        ? { added: row.added ?? 0, deleted: row.deleted ?? 0 }
        : {}),
      binary: row?.binary ?? false,
      secret: isSecretPath(path),
    });
  };
  for (const change of nameStatus) {
    add(change.status, change.path, change.origPath);
  }
  for (const row of numstat) {
    add('M', row.path, row.origPath);
  }
  for (const path of stat.files) {
    add('M', path);
  }
  return files;
}

const STATUS_WORDS: Record<string, { en: string; hi: string }> = {
  A: { en: 'Added', hi: 'Added' },
  M: { en: 'Modified', hi: 'Modified' },
  D: { en: 'Deleted', hi: 'Deleted' },
  R: { en: 'Renamed', hi: 'Renamed' },
  C: { en: 'Copied', hi: 'Copied' },
  T: { en: 'Type changed', hi: 'Type changed' },
  U: { en: 'Unmerged', hi: 'Unmerged' },
};

/** "what is in stash 0" — files changed + insertions/deletions, capped. */
export function formatStashShow(
  entry: StashEntry,
  files: StashFileChange[],
  stat: StashStatSummary,
  language: StashLanguage = 'en',
): string {
  const insertions =
    stat.fileCount !== undefined
      ? stat.insertions
      : files.reduce((sum, f) => sum + (f.added ?? 0), 0);
  const deletions =
    stat.fileCount !== undefined
      ? stat.deletions
      : files.reduce((sum, f) => sum + (f.deleted ?? 0), 0);
  const branch = entry.branch
    ? language === 'hi'
      ? `branch ${entry.branch} par, `
      : `on branch ${entry.branch}, `
    : '';
  const head = `Stash ${entry.index}: ${branch}${entry.message}, ${entry.age}.`;
  if (files.length === 0) {
    return language === 'hi'
      ? `${head} Isme koi file change nahi dikh raha.`
      : `${head} No file changes show in it.`;
  }
  const totals =
    language === 'hi'
      ? `${files.length} ${files.length === 1 ? 'file' : 'files'} badli, ${insertions} insertions, ${deletions} deletions.`
      : `${files.length} ${files.length === 1 ? 'file' : 'files'} changed, ${insertions} ${insertions === 1 ? 'insertion' : 'insertions'}, ${deletions} ${deletions === 1 ? 'deletion' : 'deletions'}.`;
  const labels = files.map((file) => {
    const word = (STATUS_WORDS[file.status] ?? STATUS_WORDS.M)[language];
    const from = file.origPath
      ? language === 'hi'
        ? ` ${file.origPath} se`
        : ` from ${file.origPath}`
      : '';
    const counts = file.binary
      ? language === 'hi'
        ? ', binary file'
        : ', binary file'
      : file.added !== undefined
        ? `, plus ${file.added} minus ${file.deleted ?? 0}`
        : '';
    const secret = file.secret
      ? language === 'hi'
        ? ' (secret-looking file; iska content nahi padha gaya)'
        : ' (secret-looking file; its contents were not read)'
      : '';
    return `${word} ${file.path}${from}${counts}${secret}`;
  });
  return `${head} ${totals} ${cappedList(labels, STASH_FILES_SPOKEN_LIMIT, language)}.`;
}

export type StashFailureKind =
  | 'noFolder'
  | 'notRepo'
  | 'gitMissing'
  | 'noStashes'
  | 'noSuchStash'
  | 'failed';

/** Classify a failed git run's stderr; never echoes it raw. */
export function classifyStashError(stderr: string): StashFailureKind {
  if (/not a git repository/i.test(stderr)) {
    return 'notRepo';
  }
  if (/no stash entries|is not a valid reference|unknown revision/i.test(stderr)) {
    return 'noStashes';
  }
  return 'failed';
}

/** Spoken refusal for every way the stash reader honestly cannot answer. */
export function stashFailure(
  kind: StashFailureKind,
  language: StashLanguage = 'en',
  index?: number,
  count?: number,
): string {
  if (language === 'hi') {
    switch (kind) {
      case 'noFolder':
        return 'Koi folder khula nahi hai, isliye stash nahi padh sakta. Pehle project folder kholo.';
      case 'notRepo':
        return 'Yeh folder git repository nahi hai, isliye yahan koi stash nahi ho sakta.';
      case 'gitMissing':
        return 'Git install nahi hai ya path par nahi hai, isliye stash nahi padh sakta.';
      case 'noStashes':
        return 'Koi stash nahi hai. Kuch bhi stash nahi kiya gaya hai.';
      case 'noSuchStash':
        return count !== undefined && count > 0
          ? `Stash ${index} nahi hai; kul ${count} stash hain, 0 se ${count - 1} tak.`
          : 'Koi stash nahi hai. Kuch bhi stash nahi kiya gaya hai.';
      default:
        return 'Stash padh nahi paya.';
    }
  }
  switch (kind) {
    case 'noFolder':
      return 'No folder is open, so I cannot read stashes. Open a project folder first.';
    case 'notRepo':
      return 'This folder is not a git repository, so it cannot have stashes.';
    case 'gitMissing':
      return 'Git is not installed or not on the path, so I cannot read stashes.';
    case 'noStashes':
      return 'No stashes. Nothing is stashed.';
    case 'noSuchStash':
      return count !== undefined && count > 0
        ? `There is no stash ${index}; there ${count === 1 ? 'is 1 stash, stash 0' : `are ${count} stashes, 0 to ${count - 1}`}.`
        : 'No stashes. Nothing is stashed.';
    default:
      return 'I could not read the stashes.';
  }
}

/**
 * The spoken refusal for a mutation ask. Claiming these phrases
 * only to refuse them is deliberate: "pop the stash" must never
 * fall through to some other command that might act on it.
 */
export function formatStashRefusal(
  action: StashMutation,
  language: StashLanguage = 'en',
): string {
  if (language === 'hi') {
    const verb =
      action === 'create'
        ? 'stash banana'
        : action === 'clear'
          ? 'saare stash saaf karna'
          : `stash ${action} karna`;
    return `Main stash sirf padhta hoon, isliye voice se ${verb} nahi karunga. "Stash batao" ya "stash 0 mein kya hai" bolkar sun sakte ho; badlav ke liye terminal use karo.`;
  }
  const verb =
    action === 'create'
      ? 'create a stash'
      : action === 'clear'
        ? 'clear all stashes'
        : `${action} a stash`;
  return `I only read stashes by voice, so I will not ${verb}. Say "list stashes" or "what is in stash 0" to hear them; use a terminal to change them.`;
}
