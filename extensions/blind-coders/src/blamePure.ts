/**
 * Git blame by voice — pure parsing and spoken formatting.
 *
 * "Who wrote this line" is the question every sighted developer
 * answers with the blame gutter; none of that reads aloud, so this
 * feature speaks it: author name (never the email — it is dropped
 * at parse time and never stored), how long ago, the calendar date,
 * the short commit hash and the commit summary. "Who wrote this
 * function" summarises a whole range: the main authors by line
 * count, plus the most recent change. The VS Code / git wiring
 * lives in blameHandlers.ts; everything here is plain data in,
 * speakable strings out, unit-testable with fixtures — no real git.
 *
 * Asked in Hindi, the same answers are spoken back in Hindi (the
 * author name and commit summary stay as written — they are names
 * and messages, not prose we may rewrite).
 */

import { speakableGitText } from './gitDetailPure';

export type BlameLanguage = 'en' | 'hi';

/** Authors named in one function summary before the rest are counted. */
export const BLAME_AUTHORS_SPOKEN_LIMIT = 3;

/** One blamed line, from `git blame --porcelain`. No email, ever. */
export interface BlameLine {
  /** Full commit hash; all zeros for an uncommitted line. */
  hash: string;
  /** 1-based line number in the blamed file. */
  line: number;
  author: string;
  /** Author time, seconds since the epoch. */
  authorTime: number;
  /** Author timezone as git prints it, e.g. "+0530". */
  authorTz: string;
  /** Commit subject line. */
  summary: string;
  /** True when the line is not in any commit yet. */
  uncommitted: boolean;
}

const HEADER = /^([0-9a-f]{40}) (\d+) (\d+)(?: (\d+))?$/;
const ZERO_HASH = /^0{40}$/;

/**
 * Parse `git blame --porcelain` output. The first line of each
 * commit carries the full header block (author, time, summary…);
 * later lines from the same commit carry only the header and the
 * content, so commit details are cached by hash and reused.
 * `author-mail` / `committer-mail` are deliberately never read:
 * the spoken answer names the author, never their email address.
 * Malformed input yields whatever complete entries could be read —
 * an empty list, never a throw.
 */
export function parseBlamePorcelain(output: string): BlameLine[] {
  const commits = new Map<
    string,
    { author: string; authorTime: number; authorTz: string; summary: string }
  >();
  const lines: BlameLine[] = [];
  let current:
    | { hash: string; line: number; fields: Record<string, string> }
    | undefined;

  const flush = (): void => {
    if (!current) {
      return;
    }
    const cached = commits.get(current.hash);
    const author = current.fields['author'] ?? cached?.author ?? '';
    const authorTime =
      Number(current.fields['author-time'] ?? cached?.authorTime) || 0;
    const authorTz = current.fields['author-tz'] ?? cached?.authorTz ?? '+0000';
    const summary = current.fields['summary'] ?? cached?.summary ?? '';
    if (current.fields['author'] !== undefined) {
      commits.set(current.hash, { author, authorTime, authorTz, summary });
    }
    lines.push({
      hash: current.hash,
      line: current.line,
      author,
      authorTime,
      authorTz,
      summary,
      // A line git cannot attribute: the zero hash, plain blame's
      // "Not Committed Yet", or --contents blame's stand-in author
      // for unsaved buffer text. All three mean: not committed.
      uncommitted:
        ZERO_HASH.test(current.hash) ||
        author === 'Not Committed Yet' ||
        author === 'External file (--contents)',
    });
    current = undefined;
  };

  for (const rawLine of output.split('\n')) {
    const header = rawLine.match(HEADER);
    if (header) {
      flush();
      current = { hash: header[1], line: Number(header[3]), fields: {} };
      continue;
    }
    if (!current) {
      continue;
    }
    if (rawLine.startsWith('\t')) {
      flush();
      continue;
    }
    const space = rawLine.indexOf(' ');
    if (space > 0) {
      const key = rawLine.slice(0, space);
      // Emails are dropped here, at the door — nothing downstream
      // can speak what was never stored.
      if (key !== 'author-mail' && key !== 'committer-mail') {
        current.fields[key] = rawLine.slice(space + 1);
      }
    }
  }
  flush();
  return lines;
}

/**
 * The exact `git blame` argument array (execFile, never a shell
 * string, so a file name can never become an option or a command).
 * `--contents -` blames the editor buffer from stdin instead of the
 * file on disk, so an unsaved edit still maps the cursor line to
 * the right history. The path goes after `--` for the same reason.
 */
export function buildBlameArgs(
  relativePath: string,
  startLine: number,
  endLine: number,
  fromBuffer: boolean,
): string[] {
  return [
    'blame',
    '--porcelain',
    ...(fromBuffer ? ['--contents', '-'] : []),
    '-L',
    `${startLine},${endLine}`,
    '--',
    relativePath,
  ];
}

export type BlameFailureKind =
  | 'noEditor'
  | 'untitled'
  | 'notRepo'
  | 'untracked'
  | 'noCommits'
  | 'noFunction'
  | 'gitMissing'
  | 'failed';

/** Classify a failed `git` run from its stderr, honestly. */
export function classifyBlameError(stderr: string): BlameFailureKind {
  if (/not a git repository/i.test(stderr)) {
    return 'notRepo';
  }
  if (/no such path .* in HEAD/i.test(stderr)) {
    return 'untracked';
  }
  if (
    /no such ref: HEAD|does not have any commits|unknown revision.*HEAD/i.test(
      stderr,
    )
  ) {
    return 'noCommits';
  }
  if (/is outside repository/i.test(stderr)) {
    return 'notRepo';
  }
  return 'failed';
}

/** Spoken refusal for every way blame can honestly not answer. */
export function blameFailure(
  kind: BlameFailureKind,
  language: BlameLanguage = 'en',
  file?: string,
): string {
  const name = file ? speakableGitText(file, 80) : '';
  if (language === 'hi') {
    switch (kind) {
      case 'noEditor':
        return 'कोई फ़ाइल खुली नहीं है, इसलिए ब्लेम नहीं बता सकता। पहले कोई फ़ाइल खोलो।';
      case 'untitled':
        return 'यह फ़ाइल अभी सेव नहीं हुई है, इसलिए इसका कोई ब्लेम इतिहास नहीं है।';
      case 'notRepo':
        return 'यह फ़ाइल किसी गिट रिपॉज़िटरी में नहीं है, इसलिए ब्लेम नहीं बता सकता।';
      case 'untracked':
        return `${name || 'यह फ़ाइल'} अभी गिट में ट्रैक नहीं है — HEAD में नहीं है — इसलिए इसका ब्लेम इतिहास नहीं है। पहले इसे कमिट करो।`;
      case 'noCommits':
        return 'इस रिपॉज़िटरी में अभी कोई कमिट नहीं है, इसलिए ब्लेम इतिहास नहीं है।';
      case 'noFunction':
        return 'कर्सर किसी फंक्शन के अंदर नहीं है। कर्सर फंक्शन में ले जाकर फिर पूछो।';
      case 'gitMissing':
        return 'गिट इंस्टॉल नहीं है या पाथ पर नहीं है, इसलिए ब्लेम नहीं बता सकता।';
      default:
        return 'ब्लेम नहीं चल पाया।';
    }
  }
  switch (kind) {
    case 'noEditor':
      return 'No file is open, so I cannot blame a line. Open a file first.';
    case 'untitled':
      return 'This file has not been saved yet, so it has no blame history.';
    case 'notRepo':
      return 'This file is not in a git repository, so there is no blame to read.';
    case 'untracked':
      return `${name || 'This file'} is not tracked by git yet — it is not in HEAD — so it has no blame history. Commit it first.`;
    case 'noCommits':
      return 'This repository has no commits yet, so there is no blame history.';
    case 'noFunction':
      return 'The cursor is not inside a function. Move into a function and ask again.';
    case 'gitMissing':
      return 'Git is not installed or not on the path, so I cannot read blame.';
    default:
      return 'Git blame failed.';
  }
}

// ---------------------------------------------------------------------------
// Dates: relative ("3 days ago") plus the calendar date, both spoken.
// ---------------------------------------------------------------------------

const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const MONTHS_HI = [
  'जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून',
  'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर',
];

/** "14 December 2026" in the author's own timezone offset. */
export function formatBlameDate(
  authorTime: number,
  authorTz: string,
  language: BlameLanguage = 'en',
): string {
  const match = authorTz.match(/^([+-])(\d{2})(\d{2})$/);
  const offsetSeconds = match
    ? (match[1] === '-' ? -1 : 1) *
      (Number(match[2]) * 3600 + Number(match[3]) * 60)
    : 0;
  const date = new Date((authorTime + offsetSeconds) * 1000);
  const months = language === 'hi' ? MONTHS_HI : MONTHS_EN;
  return `${date.getUTCDate()} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** "today", "yesterday", "3 days ago", "2 months ago" — and Hindi. */
export function formatRelativeTime(
  authorTime: number,
  nowMs: number,
  language: BlameLanguage = 'en',
): string {
  const seconds = Math.floor(nowMs / 1000) - authorTime;
  if (seconds < 0) {
    // Clock skew or a future-dated commit: say the date, not "-3 days".
    return language === 'hi' ? 'आने वाले समय में' : 'in the future';
  }
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (language === 'hi') {
    if (minutes < 1) return 'अभी-अभी';
    if (minutes < 60) return `${minutes} मिनट पहले`;
    if (hours < 24) return `${hours} घंटे पहले`;
    if (days === 1) return 'कल';
    if (days < 7) return `${days} दिन पहले`;
    if (days < 30) {
      const weeks = Math.floor(days / 7);
      return weeks === 1 ? '1 हफ़्ता पहले' : `${weeks} हफ़्ते पहले`;
    }
    if (days < 365) {
      const months = Math.floor(days / 30);
      return months === 1 ? '1 महीना पहले' : `${months} महीने पहले`;
    }
    const years = Math.floor(days / 365);
    return years === 1 ? '1 साल पहले' : `${years} साल पहले`;
  }
  if (minutes < 1) return 'just now';
  if (minutes < 60) return minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`;
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 30) {
    const weeks = Math.floor(days / 7);
    return weeks === 1 ? '1 week ago' : `${weeks} weeks ago`;
  }
  if (days < 365) {
    const months = Math.floor(days / 30);
    return months === 1 ? '1 month ago' : `${months} months ago`;
  }
  const years = Math.floor(days / 365);
  return years === 1 ? '1 year ago' : `${years} years ago`;
}

function spokenAuthor(entry: BlameLine): string {
  return speakableGitText(entry.author, 80) || 'an unknown author';
}

function spokenCommit(entry: BlameLine, language: BlameLanguage): string {
  const summary = speakableGitText(entry.summary);
  const hash = entry.hash.slice(0, 7);
  if (language === 'hi') {
    return summary ? `कमिट ${hash}: ${summary}।` : `कमिट ${hash}।`;
  }
  return summary ? `Commit ${hash}: ${summary}.` : `Commit ${hash}.`;
}

/**
 * One line's blame, spoken. `when` leads with the date (the user
 * asked "when was this line last changed"); otherwise the author
 * leads ("who wrote this line"). An uncommitted line says so
 * plainly instead of inventing an author.
 */
export function formatBlameLine(
  entry: BlameLine,
  nowMs: number,
  language: BlameLanguage = 'en',
  when = false,
): string {
  if (entry.uncommitted) {
    return language === 'hi'
      ? `लाइन ${entry.line} अभी कमिट नहीं हुई है — यह तुम्हारा अपना बिना कमिट किया बदलाव है, इसलिए इसका कोई लेखक या कमिट नहीं है।`
      : `Line ${entry.line} is not committed yet — it is an uncommitted change, so it has no author or commit yet.`;
  }
  const relative = formatRelativeTime(entry.authorTime, nowMs, language);
  const date = formatBlameDate(entry.authorTime, entry.authorTz, language);
  const author = spokenAuthor(entry);
  if (language === 'hi') {
    const lead = when
      ? `लाइन ${entry.line} आखिरी बार ${relative}, ${date} को बदली गई थी, ${author} द्वारा।`
      : `लाइन ${entry.line} ${author} ने लिखी थी, ${relative}, ${date} को।`;
    return `${lead} ${spokenCommit(entry, language)}`;
  }
  const lead = when
    ? `Line ${entry.line} was last changed ${relative}, on ${date}, by ${author}.`
    : `Line ${entry.line} was written by ${author}, ${relative}, on ${date}.`;
  return `${lead} ${spokenCommit(entry, language)}`;
}

// ---------------------------------------------------------------------------
// Range summary: "who wrote this function"
// ---------------------------------------------------------------------------

export interface BlameRangeSummary {
  totalLines: number;
  uncommittedLines: number;
  /** Committed authors by line count, most lines first. */
  authors: { author: string; lines: number }[];
  /** The most recent committed line in the range, if any. */
  latest?: BlameLine;
}

/** Main authors + most recent change over a blamed range. */
export function summarizeBlameRange(entries: BlameLine[]): BlameRangeSummary {
  const byAuthor = new Map<string, number>();
  let uncommittedLines = 0;
  let latest: BlameLine | undefined;
  for (const entry of entries) {
    if (entry.uncommitted) {
      uncommittedLines += 1;
      continue;
    }
    const author = spokenAuthor(entry);
    byAuthor.set(author, (byAuthor.get(author) ?? 0) + 1);
    if (!latest || entry.authorTime > latest.authorTime) {
      latest = entry;
    }
  }
  const authors = [...byAuthor.entries()]
    .map(([author, lines]) => ({ author, lines }))
    .sort((a, b) => b.lines - a.lines || a.author.localeCompare(b.author));
  return { totalLines: entries.length, uncommittedLines, authors, latest };
}

/**
 * A function's blame, spoken: who wrote most of it, who else
 * touched it, and the most recent change with its commit. Lines
 * not yet committed are counted apart, never attributed.
 */
export function formatBlameRange(
  entries: BlameLine[],
  label: string,
  startLine: number,
  endLine: number,
  nowMs: number,
  language: BlameLanguage = 'en',
): string {
  const summary = summarizeBlameRange(entries);
  const name = speakableGitText(label, 80);
  if (summary.totalLines === 0) {
    return language === 'hi'
      ? `${name} के लिए ब्लेम में कोई लाइन नहीं मिली।`
      : `Blame found no lines for ${name}.`;
  }
  if (!summary.latest) {
    return language === 'hi'
      ? `${name}, लाइन ${startLine} से ${endLine}: कोई भी लाइन अभी कमिट नहीं हुई है, इसलिए कोई लेखक नहीं है।`
      : `${name}, lines ${startLine} to ${endLine}: none of it is committed yet, so it has no author yet.`;
  }
  const shown = summary.authors.slice(0, BLAME_AUTHORS_SPOKEN_LIMIT);
  const rest = summary.authors.length - shown.length;
  const latest = summary.latest;
  const relative = formatRelativeTime(latest.authorTime, nowMs, language);
  const date = formatBlameDate(latest.authorTime, latest.authorTz, language);

  if (language === 'hi') {
    const authorText = shown
      .map((a) => `${a.author} (${a.lines} लाइन)`)
      .join(', ');
    const more = rest > 0 ? `, और ${rest} अन्य लेखक` : '';
    const uncommitted =
      summary.uncommittedLines > 0
        ? ` ${summary.uncommittedLines} लाइन अभी कमिट नहीं हुई हैं।`
        : '';
    return (
      `${name}, लाइन ${startLine} से ${endLine}: ज़्यादातर ${authorText}${more}। ` +
      `सबसे हाल का बदलाव ${spokenAuthor(latest)} का था, ${relative}, ${date} को। ` +
      `${spokenCommit(latest, language)}${uncommitted}`
    );
  }
  const authorText = shown
    .map(
      (a) =>
        `${a.author} (${a.lines} of ${summary.totalLines} line${summary.totalLines === 1 ? '' : 's'})`,
    )
    .join(', ');
  const more =
    rest > 0 ? `, and ${rest} more author${rest === 1 ? '' : 's'}` : '';
  const uncommitted =
    summary.uncommittedLines > 0
      ? ` ${summary.uncommittedLines} line${summary.uncommittedLines === 1 ? ' is' : 's are'} not committed yet.`
      : '';
  return (
    `${name}, lines ${startLine} to ${endLine}: mostly written by ${authorText}${more}. ` +
    `Most recent change by ${spokenAuthor(latest)}, ${relative}, on ${date}. ` +
    `${spokenCommit(latest, language)}${uncommitted}`
  );
}
