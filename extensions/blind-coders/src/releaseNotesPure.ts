/**
 * Release-notes drafter — pure TypeScript, no VS Code
 * dependency. The handler supplies raw `git log` output in
 * one fixed format and this module classifies, groups and
 * speaks it:
 *
 *   git log --date=short \
 *     --pretty=format:%H%x1f%P%x1f%an%x1f%ad%x1f%s%x1f%b%x1e
 *
 * Fields are unit-separated (\x1f), records are
 * record-separated (\x1e): hash, parent hashes, author
 * NAME (never an email — the format has no %ae), author
 * date, subject, body. The body is read only to spot a
 * BREAKING CHANGE footer; it is never spoken.
 *
 * Conventional-commit types (feat, fix, perf, refactor,
 * docs, test, chore, build, ci, style, revert) are
 * recognised with an optional scope and a breaking `!`;
 * git's own `Revert "..."` and `Merge ...` subjects are
 * recognised too, and anything else is honestly grouped as
 * other. Spoken order: breaking changes first, then new
 * features, fixes, performance, other. Merge commits are
 * counted and skipped, duplicate subjects are counted and
 * spoken once, and every group is capped with "and N
 * more". Subjects pass through secret redaction (token/key
 * shapes and credential URLs) before they can be spoken.
 *
 * Draft only: nothing here writes a changelog, creates a
 * tag, or pushes, and every spoken answer says so.
 */

import { redactSecrets } from './redact';

export type ReleaseNotesLanguage = 'en' | 'hi';

export type CommitType =
  | 'feat'
  | 'fix'
  | 'perf'
  | 'refactor'
  | 'docs'
  | 'test'
  | 'chore'
  | 'build'
  | 'ci'
  | 'style'
  | 'revert'
  | 'other';

export interface ReleaseCommit {
  hash: string;
  /** Parent hashes; more than one means a merge commit. */
  parents: string[];
  authorName: string;
  /** Author date as supplied (YYYY-MM-DD), '' if absent. */
  date: string;
  subject: string;
  body: string;
}

export interface ClassifiedCommit {
  hash: string;
  type: CommitType;
  scope?: string;
  breaking: boolean;
  merge: boolean;
  /** Subject with the conventional prefix stripped, redacted. */
  title: string;
  authorName: string;
  date: string;
}

export interface ReleaseNotesReport {
  /** Every commit supplied, merges and duplicates included. */
  total: number;
  mergeCount: number;
  duplicateCount: number;
  /** Non-merge, de-duplicated commits, in log order. */
  commits: ClassifiedCommit[];
  breaking: ClassifiedCommit[];
  features: ClassifiedCommit[];
  fixes: ClassifiedCommit[];
  performance: ClassifiedCommit[];
  other: ClassifiedCommit[];
  typeCounts: Partial<Record<CommitType, number>>;
  authorCount: number;
  /** Earliest / latest author date supplied, if any. */
  earliestDate?: string;
  latestDate?: string;
}

export interface ReleaseNotesMeta {
  /** Tag the range starts after; null = no tag, whole history. */
  sinceTag: string | null;
  /** True when the handler hit its commit cap. */
  truncated?: boolean;
  cap?: number;
}

/** Spoken cap per group; the rest is "and N more". */
export const RELEASE_NOTES_GROUP_CAP = 8;

const FIELD = '\x1f';
const RECORD = '\x1e';

const KNOWN_TYPES = new Set<string>([
  'feat',
  'fix',
  'perf',
  'refactor',
  'docs',
  'test',
  'chore',
  'build',
  'ci',
  'style',
  'revert',
]);

/**
 * Parse the handler's fixed git-log format. Malformed
 * records (too few fields, empty subject) are skipped, so a
 * truncated final record can never crash the draft.
 */
export function parseGitLog(text: string): ReleaseCommit[] {
  const commits: ReleaseCommit[] = [];
  for (const record of text.split(RECORD)) {
    const trimmed = record.replace(/^\n+/, '');
    if (!trimmed.trim()) {
      continue;
    }
    const fields = trimmed.split(FIELD);
    if (fields.length < 5) {
      continue;
    }
    const [hash, parents, authorName, date, subject] = fields;
    if (!subject.trim()) {
      continue;
    }
    commits.push({
      hash: hash.trim(),
      parents: parents.trim() ? parents.trim().split(/\s+/) : [],
      authorName: authorName.trim(),
      date: date.trim(),
      subject: subject.trim(),
      body: fields.slice(5).join(FIELD).trim(),
    });
  }
  return commits;
}

/**
 * Redact secret shapes from a commit subject before it is
 * spoken: the shared token/key shapes, credential URLs
 * (https://user:pass@host), key=value assignments, JWTs,
 * AWS access keys and Slack tokens.
 */
export function redactSubject(subject: string): string {
  // Spoken titles are capped at 140 chars in classifyCommit,
  // so only the head of a subject is ever read aloud. Cap
  // before the regexes: the credential-URL pattern backtracks
  // quadratically on a huge single-token subject (audit39
  // fuzz: 100k chars hung past 10s), and a commit subject is
  // free text a repository can make arbitrarily long.
  const bounded =
    subject.length > 2000 ? `${subject.slice(0, 2000)}…` : subject;
  let out = redactSecrets(bounded, []);
  out = out
    .replace(
      /([a-z][a-z0-9+.-]{0,31}:\/\/)[^\s/@]+(?::[^\s/@]*)?@/gi,
      '$1[redacted]@',
    )
    .replace(
      /\b(token|api[_-]?key|secret|password|passwd|auth|credential)s?\s*[:=]\s*\S+/gi,
      '$1=[redacted]',
    )
    .replace(/\beyJ[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]+){1,2}\b/g, '[redacted]')
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, '[redacted]')
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, '[redacted]');
  return out;
}

const CONVENTIONAL =
  /^([a-zA-Z]+)(?:\(([^)]{1,60})\))?(!)?:\s+(.+)$/;
// [ \t]*, not \s*: after a newline, \s* greedily eats every
// following blank line and backtracks per line, which is
// quadratic on a whitespace-heavy commit body (audit39 fuzz).
const BREAKING_FOOTER = /(^|\n)[ \t]*BREAKING[ -]CHANGE\s*:/;

/** Classify one commit: type, scope, breaking, merge, title. */
export function classifyCommit(commit: ReleaseCommit): ClassifiedCommit {
  const subject = commit.subject.trim();
  const merge =
    commit.parents.length > 1 || /^Merge\b/.test(subject);
  let type: CommitType = 'other';
  let scope: string | undefined;
  let title = subject;
  let breaking = BREAKING_FOOTER.test(commit.body);

  const revert = subject.match(/^Revert\s+"(.+)"\s*$/);
  const conventional = subject.match(CONVENTIONAL);
  if (revert) {
    type = 'revert';
    title = `Revert ${revert[1]}`;
  } else if (
    conventional &&
    KNOWN_TYPES.has(conventional[1].toLowerCase())
  ) {
    type = conventional[1].toLowerCase() as CommitType;
    scope = conventional[2]?.trim() || undefined;
    if (conventional[3] === '!') {
      breaking = true;
    }
    title = conventional[4].trim();
  }
  if (scope) {
    title = `${scope}: ${title}`;
  }
  title = redactSubject(title);
  if (title.length > 140) {
    title = `${title.slice(0, 137)}…`;
  }
  return {
    hash: commit.hash,
    type,
    scope,
    breaking,
    merge,
    title,
    authorName: commit.authorName,
    date: commit.date,
  };
}

/**
 * Group commits for speaking: merges counted and skipped,
 * duplicate titles (same type, same normalised title)
 * counted and spoken once, the rest grouped with breaking
 * changes also listed first.
 */
export function analyseReleaseNotes(
  commits: ReleaseCommit[],
): ReleaseNotesReport {
  const classified = commits.map(classifyCommit);
  const merges = classified.filter((c) => c.merge);
  const seen = new Set<string>();
  const kept: ClassifiedCommit[] = [];
  let duplicateCount = 0;
  for (const commit of classified) {
    if (commit.merge) {
      continue;
    }
    const key = `${commit.type}|${commit.title.toLowerCase().replace(/\s+/g, ' ')}`;
    if (seen.has(key)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(key);
    kept.push(commit);
  }
  const typeCounts: Partial<Record<CommitType, number>> = {};
  for (const commit of kept) {
    typeCounts[commit.type] = (typeCounts[commit.type] ?? 0) + 1;
  }
  const dates = commits
    .map((c) => c.date)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  return {
    total: commits.length,
    mergeCount: merges.length,
    duplicateCount,
    commits: kept,
    breaking: kept.filter((c) => c.breaking),
    features: kept.filter((c) => c.type === 'feat'),
    fixes: kept.filter((c) => c.type === 'fix'),
    performance: kept.filter((c) => c.type === 'perf'),
    other: kept.filter(
      (c) => c.type !== 'feat' && c.type !== 'fix' && c.type !== 'perf',
    ),
    typeCounts,
    authorCount: new Set(
      commits.map((c) => c.authorName).filter(Boolean),
    ).size,
    earliestDate: dates[0],
    latestDate: dates[dates.length - 1],
  };
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function listTitles(
  commits: ClassifiedCommit[],
  language: ReleaseNotesLanguage,
): string {
  const shown = commits.slice(0, RELEASE_NOTES_GROUP_CAP);
  const parts = shown.map((c) => c.title);
  const rest = commits.length - shown.length;
  if (rest > 0) {
    parts.push(
      language === 'hi' ? `और ${rest} अन्य` : `and ${rest} more`,
    );
  }
  return parts.join('; ');
}

function draftOnly(language: ReleaseNotesLanguage): string {
  return language === 'hi'
    ? 'यह सिर्फ़ draft है: मैंने changelog नहीं लिखा, कोई tag नहीं बनाया और कुछ push नहीं किया।'
    : 'Draft only: I did not write the changelog, create a tag, or push anything.';
}

function rangeSentence(
  report: ReleaseNotesReport,
  meta: ReleaseNotesMeta,
  language: ReleaseNotesLanguage,
): string {
  const parts: string[] = [];
  if (language === 'hi') {
    parts.push(
      meta.sinceTag
        ? `${meta.sinceTag} tag के बाद ${plural(report.total, 'commit', 'commits')}`
        : `कोई tag नहीं मिला, इसलिए पूरी history के ${plural(report.total, 'commit', 'commits')}`,
    );
    if (report.earliestDate && report.latestDate) {
      parts.push(
        report.earliestDate === report.latestDate
          ? report.earliestDate
          : `${report.earliestDate} से ${report.latestDate} तक`,
      );
    }
    if (report.authorCount > 0) {
      parts.push(`${report.authorCount} authors`);
    }
    if (report.mergeCount > 0) {
      parts.push(
        `${plural(report.mergeCount, 'merge commit', 'merge commits')} गिने गए लेकिन छोड़े गए`,
      );
    }
    if (report.duplicateCount > 0) {
      parts.push(
        `${plural(report.duplicateCount, 'duplicate', 'duplicates')} एक बार ही बोले गए`,
      );
    }
    if (meta.truncated) {
      parts.push(
        `सिर्फ़ सबसे नए ${meta.cap ?? report.total} commits देखे गए, उससे पुराने छूट गए`,
      );
    }
  } else {
    parts.push(
      meta.sinceTag
        ? `${plural(report.total, 'commit', 'commits')} since tag ${meta.sinceTag}`
        : `no tag found, so all ${plural(report.total, 'commit', 'commits')} in the history`,
    );
    if (report.earliestDate && report.latestDate) {
      parts.push(
        report.earliestDate === report.latestDate
          ? `on ${report.earliestDate}`
          : `from ${report.earliestDate} to ${report.latestDate}`,
      );
    }
    if (report.authorCount > 0) {
      parts.push(plural(report.authorCount, 'author', 'authors'));
    }
    if (report.mergeCount > 0) {
      parts.push(
        `${plural(report.mergeCount, 'merge commit', 'merge commits')} counted and skipped`,
      );
    }
    if (report.duplicateCount > 0) {
      parts.push(
        `${plural(report.duplicateCount, 'duplicate', 'duplicates')} spoken once`,
      );
    }
    if (meta.truncated) {
      parts.push(
        `only the newest ${meta.cap ?? report.total} commits were read, older ones were left out`,
      );
    }
  }
  return parts.join(', ');
}

function noCommits(
  meta: ReleaseNotesMeta,
  language: ReleaseNotesLanguage,
): string {
  if (language === 'hi') {
    return meta.sinceTag
      ? `${meta.sinceTag} tag के बाद कोई commit नहीं है, इसलिए draft करने को कुछ नहीं है। ${draftOnly(language)}`
      : `इस repository में कोई commit नहीं है, इसलिए draft करने को कुछ नहीं है। ${draftOnly(language)}`;
  }
  return meta.sinceTag
    ? `No commits since tag ${meta.sinceTag}, so there is nothing to draft yet. ${draftOnly(language)}`
    : `This repository has no commits yet, so there is nothing to draft. ${draftOnly(language)}`;
}

/** Full spoken draft: breaking first, then the four groups. */
export function formatReleaseNotesDraft(
  report: ReleaseNotesReport,
  meta: ReleaseNotesMeta,
  language: ReleaseNotesLanguage = 'en',
): string {
  if (report.total === 0) {
    return noCommits(meta, language);
  }
  const sentences: string[] = [];
  if (language === 'hi') {
    sentences.push(`Release notes का draft: ${rangeSentence(report, meta, language)}.`);
    if (report.breaking.length > 0) {
      sentences.push(
        `सबसे पहले breaking changes, ${report.breaking.length}: ${listTitles(report.breaking, language)}.`,
      );
    }
    const groups: Array<[string, ClassifiedCommit[]]> = [
      ['नए features', report.features],
      ['fixes', report.fixes],
      ['performance', report.performance],
      ['अन्य बदलाव', report.other],
    ];
    for (const [label, commits] of groups) {
      if (commits.length > 0) {
        sentences.push(
          `${label}, ${commits.length}: ${listTitles(commits, language)}.`,
        );
      }
    }
    if (report.commits.length === 0) {
      sentences.push('सिर्फ़ merge commits हैं, draft में रखने लायक कुछ नहीं।');
    }
  } else {
    sentences.push(
      `Release notes draft: ${rangeSentence(report, meta, language)}.`,
    );
    if (report.breaking.length > 0) {
      sentences.push(
        `Breaking changes first, ${report.breaking.length}: ${listTitles(report.breaking, language)}.`,
      );
    }
    const groups: Array<[string, ClassifiedCommit[]]> = [
      ['New features', report.features],
      ['Fixes', report.fixes],
      ['Performance', report.performance],
      ['Other changes', report.other],
    ];
    for (const [label, commits] of groups) {
      if (commits.length > 0) {
        sentences.push(
          `${label}, ${commits.length}: ${listTitles(commits, language)}.`,
        );
      }
    }
    if (report.commits.length === 0) {
      sentences.push(
        'Only merge commits, so there is nothing to put in the draft.',
      );
    }
  }
  sentences.push(draftOnly(language));
  return sentences.join(' ');
}

/** New features only, honestly none when there are none. */
export function formatNewFeaturesSinceRelease(
  report: ReleaseNotesReport,
  meta: ReleaseNotesMeta,
  language: ReleaseNotesLanguage = 'en',
): string {
  if (report.total === 0) {
    return noCommits(meta, language);
  }
  if (language === 'hi') {
    if (report.features.length === 0) {
      return `${rangeSentence(report, meta, language)} — कोई नया feature नहीं है। ${draftOnly(language)}`;
    }
    return `नए features, ${report.features.length} (${rangeSentence(report, meta, language)}): ${listTitles(report.features, language)}. ${draftOnly(language)}`;
  }
  if (report.features.length === 0) {
    return `No new features: ${rangeSentence(report, meta, language)}. ${draftOnly(language)}`;
  }
  return `New features, ${report.features.length} (${rangeSentence(report, meta, language)}): ${listTitles(report.features, language)}. ${draftOnly(language)}`;
}

/** Breaking changes only, honestly none when there are none. */
export function formatBreakingChangesSinceRelease(
  report: ReleaseNotesReport,
  meta: ReleaseNotesMeta,
  language: ReleaseNotesLanguage = 'en',
): string {
  if (report.total === 0) {
    return noCommits(meta, language);
  }
  if (language === 'hi') {
    if (report.breaking.length === 0) {
      return `कोई breaking change नहीं है (${rangeSentence(report, meta, language)})। ${draftOnly(language)}`;
    }
    return `Breaking changes हैं, ${report.breaking.length} (${rangeSentence(report, meta, language)}): ${listTitles(report.breaking, language)}. ${draftOnly(language)}`;
  }
  if (report.breaking.length === 0) {
    return `No breaking changes (${rangeSentence(report, meta, language)}). ${draftOnly(language)}`;
  }
  return `Yes, ${plural(report.breaking.length, 'breaking change', 'breaking changes')} (${rangeSentence(report, meta, language)}): ${listTitles(report.breaking, language)}. ${draftOnly(language)}`;
}

export function formatNoFolderForReleaseNotes(
  language: ReleaseNotesLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई folder खुला नहीं है, इसलिए release notes का draft नहीं बन सकता। पहले project folder खोलिए।'
    : 'No folder is open, so I cannot draft release notes. Open the project folder first.';
}

export function formatNotGitRepoForReleaseNotes(
  language: ReleaseNotesLanguage = 'en',
): string {
  return language === 'hi'
    ? 'यह folder git repository नहीं है, इसलिए commits से release notes का draft नहीं बन सकता।'
    : 'This folder is not a git repository, so I cannot draft release notes from commits.';
}
