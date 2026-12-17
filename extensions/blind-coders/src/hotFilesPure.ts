/**
 * Hot-files / churn reader — pure TypeScript, no VS Code
 * dependency. The handler supplies raw `git log --numstat`
 * output in one fixed shape (a commit marker line, then
 * `added<TAB>deleted<TAB>path` lines; binary files report
 * `-`/`-`); this module aggregates per file, per folder and
 * per co-changing pair, and formats the spoken answers.
 *
 * Churn score, stated in every answer: lines changed
 * (insertions + deletions) plus 20 per commit that touched
 * the file, so a file edited in many commits outranks a
 * one-off rewrite of the same size, and a huge rewrite
 * still outranks a file touched often but barely changed.
 *
 * Secret-path files (the shared isSecretPath policy) are
 * excluded entirely and never named — only their touch
 * count is spoken. Generated output and lockfiles are set
 * aside from the ranking, the folder rollup and the
 * co-change pairs (they churn mechanically and would bury
 * the code a developer should look at first) and are named
 * separately, capped. Read-only: nothing here runs git.
 */

import { isGeneratedPath, isSecretPath } from './codebase';
import { redactSecrets } from './redact';

export type HotFilesLanguage = 'en' | 'hi';

/** Files spoken in the hot-files ranking. */
export const HOT_FILES_CAP = 10;
/** Folders spoken in the folder rollup. */
export const HOT_FOLDERS_CAP = 8;
/** Co-change pairs spoken. */
export const CO_CHANGE_CAP = 8;
/** A pair must share at least this many commits to be spoken. */
export const CO_CHANGE_MIN_SUPPORT = 2;
/**
 * Commits touching more eligible files than this are skipped
 * for co-change pairs (a repo-wide rename would pair
 * everything with everything); the skip is counted and stated.
 */
export const CO_CHANGE_MAX_FILES_PER_COMMIT = 30;
/** Generated/lockfiles named in the set-aside note. */
export const SET_ASIDE_CAP = 3;
/** Churn points per commit touching a file (see header). */
export const CHURN_PER_COMMIT = 20;
/** Per-row line-count ceiling; absurd counts clamp, never Infinity. */
export const HOT_FILES_MAX_LINES_PER_ROW = 1_000_000_000;
/** Characters of one path/folder that may be spoken. */
export const HOT_FILES_SPOKEN_PATH_CAP = 120;

/** Commit marker prefix the handler's log format emits. */
export const HOT_FILES_COMMIT_MARKER = '\x01';

export interface HotFileEntry {
  path: string;
  commits: number;
  insertions: number;
  deletions: number;
  binaryTouches: number;
  churn: number;
}

export interface HotFolderEntry {
  folder: string;
  files: number;
  commits: number;
  insertions: number;
  deletions: number;
  churn: number;
}

export interface CoChangePair {
  a: string;
  b: string;
  together: number;
  /** together as a percentage of the less-touched file's commits. */
  sharePercent: number;
}

export interface HotFilesReport {
  commitsExamined: number;
  /** Distinct eligible (non-secret, non-generated) files touched. */
  filesTouched: number;
  hotFiles: HotFileEntry[];
  hotFolders: HotFolderEntry[];
  coChange: CoChangePair[];
  /** Generated/lockfiles set aside, hottest first, capped. */
  setAside: HotFileEntry[];
  setAsideCount: number;
  /** Secret-path touches excluded, never named. */
  secretTouches: number;
  binaryTouches: number;
  /** Oversized commits skipped for co-change pairs. */
  hugeCommitsSkipped: number;
}

export interface HotFilesMeta {
  /** More history exists past the handler's commit cap. */
  truncated?: boolean;
  cap?: number;
}

const LOCKFILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'pnpm-lock.yml',
  'cargo.lock',
  'gemfile.lock',
  'poetry.lock',
  'composer.lock',
  'pipfile.lock',
  'go.sum',
  'bun.lockb',
  'bun.lock',
  'flake.lock',
  'deno.lock',
  'pubspec.lock',
  'mix.lock',
  'uv.lock',
]);

/**
 * Generated output and lockfiles: churn mechanically, so they
 * are flagged separately instead of mixed into the ranking.
 */
export function isGeneratedOrLockfile(path: string): boolean {
  const lower = path.replace(/\\/g, '/').toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  if (LOCKFILES.has(base) || isGeneratedPath(lower)) {
    return true;
  }
  return (
    lower.includes('/vendor/') ||
    lower.startsWith('vendor/') ||
    lower.includes('/coverage/') ||
    lower.startsWith('coverage/') ||
    /\.min\.(js|css)$/.test(base) ||
    base.endsWith('.map') ||
    base.endsWith('.snap') ||
    /\.generated\.[^.]+$/.test(base) ||
    base.endsWith('_pb2.py') ||
    base.endsWith('.pb.go')
  );
}

/**
 * The new path of a numstat rename: `old => new`, or the
 * brace form `src/{old => new}/file.ts` (either side may be
 * empty). Plain paths pass through unchanged.
 */
export function numstatPath(raw: string): string {
  const path = raw.trim();
  // Brace rename, scanned linearly: the equivalent regex
  // backtracks quadratically on a path full of "{" (audit40
  // fuzz hung past 10s on 200k braces). Same choice the
  // greedy regex made: the rightmost "{" that still has an
  // " => " and a closing "}" after it, first arrow and
  // first close after that brace.
  const lastClose = path.lastIndexOf('}');
  if (lastClose >= 0) {
    const lastArrow = path.lastIndexOf(' => ', lastClose - 4);
    if (lastArrow >= 0) {
      let brace = path.lastIndexOf('{');
      if (brace > lastArrow) {
        brace = path.lastIndexOf('{', lastArrow - 1);
      }
      if (brace >= 0) {
        const arrow = path.indexOf(' => ', brace);
        const close = path.indexOf('}', arrow + 4);
        if (arrow >= 0 && close >= 0) {
          return (
            path.slice(0, brace) +
            path.slice(arrow + 4, close) +
            path.slice(close + 1)
          ).replace(/\/{2,}/g, '/');
        }
      }
    }
  }
  const arrow = path.indexOf(' => ');
  if (arrow >= 0) {
    return path.slice(arrow + 4).trim();
  }
  return path;
}

/**
 * A path safe to store in a report and speak: known
 * credential shapes, secret assignments and long opaque
 * mixed-case token segments redacted, control characters
 * (NUL included) removed. Secret-path files are excluded
 * before this runs; this covers a credential pasted into
 * an ordinary file or folder name, which isSecretPath
 * cannot see. Ordinary long names survive: a segment is
 * only treated as an opaque token when its stem is at
 * least 24 characters with upper, lower and digit mixed.
 */
function sanitisePath(path: string): string {
  // Fast path: short ordinary paths (the overwhelming
  // majority in a large log) need no redaction pass.
  if (
    path.length < 24 &&
    !/sk-|gh[pousr]_|github_pat_|AIza|Bearer|AKIA|ASIA|xox|api[_-]?key|secret|token|password|passwd|credential|[\0-\x1f\x7f]/i.test(
      path,
    )
  ) {
    return path;
  }
  let clean = redactSecrets(path, []);
  clean = clean
    .replace(/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, '[redacted]')
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, '[redacted]')
    .replace(
      /\b(api[_-]?key|secret|token|password|passwd|credential)s?\b\s*[:=]\s*\S+/gi,
      '$1 [redacted]',
    );
  clean = clean
    .split('/')
    .map((segment) => {
      const dot = segment.indexOf('.');
      const stem = dot >= 0 ? segment.slice(0, dot) : segment;
      const rest = dot >= 0 ? segment.slice(dot) : '';
      return stem.length >= 24 &&
        /^[A-Za-z0-9+/=_-]+$/.test(stem) &&
        /[0-9]/.test(stem) &&
        /[a-z]/.test(stem) &&
        /[A-Z]/.test(stem)
        ? `[redacted]${rest}`
        : segment;
    })
    .join('/');
  return clean.replace(/[\0-\x1f\x7f]/g, '');
}

/** One path/folder as spoken: length-capped, never a lecture. */
function spokenPath(path: string): string {
  return path.length > HOT_FILES_SPOKEN_PATH_CAP
    ? `${path.slice(0, HOT_FILES_SPOKEN_PATH_CAP - 1)}…`
    : path;
}

interface MutableEntry {
  path: string;
  commitIds: Set<number>;
  insertions: number;
  deletions: number;
  binaryTouches: number;
}

function churnOf(insertions: number, deletions: number, commits: number): number {
  return insertions + deletions + CHURN_PER_COMMIT * commits;
}

function toEntry(entry: MutableEntry): HotFileEntry {
  const commits = entry.commitIds.size;
  return {
    path: entry.path,
    commits,
    insertions: entry.insertions,
    deletions: entry.deletions,
    binaryTouches: entry.binaryTouches,
    churn: churnOf(entry.insertions, entry.deletions, commits),
  };
}

function rankEntries(entries: HotFileEntry[]): HotFileEntry[] {
  return entries.sort(
    (a, b) =>
      b.churn - a.churn ||
      b.commits - a.commits ||
      b.insertions + b.deletions - (a.insertions + a.deletions) ||
      a.path.localeCompare(b.path),
  );
}

/**
 * Parse the handler's numstat log and aggregate. Lines that
 * are neither a commit marker nor a well-formed numstat row
 * are ignored, so a stray blank line can never invent a file.
 */
export function analyseHotFiles(log: string): HotFilesReport {
  const eligible = new Map<string, MutableEntry>();
  const setAside = new Map<string, MutableEntry>();
  let commitsExamined = 0;
  let secretTouches = 0;
  let binaryTouches = 0;
  let hugeCommitsSkipped = 0;
  let commitId = -1;
  // Per-commit eligible files, capped at the pairing limit:
  // past it the commit is huge and its list is dropped, so
  // a 200k-file commit costs no sort and no pair work.
  // Pairing itself is a second pass (below) over only the
  // files touched in at least CO_CHANGE_MIN_SUPPORT
  // commits — a pair of one-touch files can never reach
  // the minimum, and pairing them anyway made a 1.1MB log
  // of distinct files take seconds and millions of pair
  // entries (audit40 fuzz).
  const commitLists: string[][] = [];
  let commitFiles: string[] = [];
  let commitFileSet = new Set<string>();
  let commitHuge = false;

  const flushCommit = (): void => {
    if (commitId < 0) {
      return;
    }
    if (commitHuge) {
      hugeCommitsSkipped += 1;
    } else if (commitFiles.length >= 2) {
      commitLists.push(commitFiles);
    }
  };

  for (const rawLine of log.split('\n')) {
    // CRLF output (Windows git): a trailing \r defeats the
    // numstat row regex, whose dot cannot match it, and the
    // whole history silently read as empty (audit40).
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line.startsWith(HOT_FILES_COMMIT_MARKER)) {
      flushCommit();
      commitsExamined += 1;
      commitId += 1;
      commitFiles = [];
      commitFileSet = new Set<string>();
      commitHuge = false;
      continue;
    }
    const match = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line);
    if (!match || commitId < 0) {
      continue;
    }
    const rawPath = numstatPath(match[3]);
    if (!rawPath) {
      continue;
    }
    if (isSecretPath(rawPath)) {
      secretTouches += 1;
      continue;
    }
    const path = sanitisePath(rawPath);
    if (!path) {
      continue;
    }
    const binary = match[1] === '-' || match[2] === '-';
    const target = isGeneratedOrLockfile(path) ? setAside : eligible;
    const entry =
      target.get(path) ??
      ({
        path,
        commitIds: new Set<number>(),
        insertions: 0,
        deletions: 0,
        binaryTouches: 0,
      } satisfies MutableEntry);
    entry.commitIds.add(commitId);
    if (binary) {
      entry.binaryTouches += 1;
      if (target === eligible) {
        binaryTouches += 1;
      }
    } else {
      entry.insertions += Math.min(
        Number(match[1]),
        HOT_FILES_MAX_LINES_PER_ROW,
      );
      entry.deletions += Math.min(
        Number(match[2]),
        HOT_FILES_MAX_LINES_PER_ROW,
      );
    }
    target.set(path, entry);
    if (target === eligible && !commitHuge && !commitFileSet.has(path)) {
      if (commitFileSet.size >= CO_CHANGE_MAX_FILES_PER_COMMIT) {
        commitHuge = true;
        commitFiles = [];
        commitFileSet.clear();
      } else {
        commitFileSet.add(path);
        commitFiles.push(path);
      }
    }
  }
  flushCommit();

  // Second pass: pair only files that can reach the
  // minimum support. Pair order is alphabetical, as before.
  const pairs = new Map<string, { a: string; b: string; together: number }>();
  for (const files of commitLists) {
    const repeat = files
      .filter(
        (file) =>
          (eligible.get(file)?.commitIds.size ?? 0) >=
          CO_CHANGE_MIN_SUPPORT,
      )
      .sort();
    for (let i = 0; i < repeat.length; i += 1) {
      for (let j = i + 1; j < repeat.length; j += 1) {
        const key = `${repeat[i]}\x1f${repeat[j]}`;
        const pair =
          pairs.get(key) ?? { a: repeat[i], b: repeat[j], together: 0 };
        pair.together += 1;
        pairs.set(key, pair);
      }
    }
  }

  const hotFiles = rankEntries([...eligible.values()].map(toEntry));

  // Folder rollup by immediate parent folder; root files
  // group under "(repo root)". Folder commits are distinct
  // commits touching the folder, not a sum over files.
  const folders = new Map<
    string,
    { files: Set<string>; commitIds: Set<number>; insertions: number; deletions: number }
  >();
  for (const entry of eligible.values()) {
    const slash = entry.path.lastIndexOf('/');
    const folder = slash >= 0 ? entry.path.slice(0, slash) : '(repo root)';
    const roll =
      folders.get(folder) ??
      { files: new Set<string>(), commitIds: new Set<number>(), insertions: 0, deletions: 0 };
    roll.files.add(entry.path);
    for (const id of entry.commitIds) {
      roll.commitIds.add(id);
    }
    roll.insertions += entry.insertions;
    roll.deletions += entry.deletions;
    folders.set(folder, roll);
  }
  const hotFolders: HotFolderEntry[] = [...folders.entries()]
    .map(([folder, roll]) => ({
      folder,
      files: roll.files.size,
      commits: roll.commitIds.size,
      insertions: roll.insertions,
      deletions: roll.deletions,
      churn: churnOf(roll.insertions, roll.deletions, roll.commitIds.size),
    }))
    .sort(
      (a, b) =>
        b.churn - a.churn ||
        b.commits - a.commits ||
        a.folder.localeCompare(b.folder),
    )
    .slice(0, HOT_FOLDERS_CAP);

  const commitsOf = new Map(hotFiles.map((entry) => [entry.path, entry.commits]));
  const coChange: CoChangePair[] = [...pairs.values()]
    .filter((pair) => pair.together >= CO_CHANGE_MIN_SUPPORT)
    .map((pair) => ({
      ...pair,
      sharePercent: Math.round(
        (pair.together /
          Math.max(1, Math.min(commitsOf.get(pair.a) ?? 1, commitsOf.get(pair.b) ?? 1))) *
          100,
      ),
    }))
    .sort(
      (a, b) =>
        b.together - a.together ||
        b.sharePercent - a.sharePercent ||
        a.a.localeCompare(b.a) ||
        a.b.localeCompare(b.b),
    )
    .slice(0, CO_CHANGE_CAP);

  const setAsideRanked = rankEntries([...setAside.values()].map(toEntry));

  return {
    commitsExamined,
    filesTouched: eligible.size,
    hotFiles: hotFiles.slice(0, HOT_FILES_CAP),
    hotFolders,
    coChange,
    setAside: setAsideRanked.slice(0, SET_ASIDE_CAP),
    setAsideCount: setAside.size,
    secretTouches,
    binaryTouches,
    hugeCommitsSkipped,
  };
}

// ---------------------------------------------------------------------------
// Spoken answers
// ---------------------------------------------------------------------------

function scopeNote(
  report: HotFilesReport,
  meta: HotFilesMeta,
  language: HotFilesLanguage,
): string {
  const cap =
    meta.cap !== undefined && Number.isFinite(meta.cap)
      ? meta.cap
      : report.commitsExamined;
  if (language === 'hi') {
    return meta.truncated
      ? `सबसे हाल के ${cap} commits देखे गए, उससे पुरानी history नहीं देखी गई`
      : `${report.commitsExamined} commits देखे गए`;
  }
  return meta.truncated
    ? `the most recent ${cap} commits; older history was not read`
    : `${report.commitsExamined} commits examined`;
}

function secretNote(report: HotFilesReport, language: HotFilesLanguage): string {
  if (report.secretTouches === 0) {
    return '';
  }
  return language === 'hi'
    ? ` Secret-path files के ${report.secretTouches} touches छोड़े गए और उनके नाम नहीं बोले गए।`
    : ` ${report.secretTouches} secret-path file touches were excluded and not named.`;
}

function setAsideNote(report: HotFilesReport, language: HotFilesLanguage): string {
  if (report.setAsideCount === 0) {
    return '';
  }
  const named = report.setAside.map((entry) => spokenPath(entry.path)).join(', ');
  const more = report.setAsideCount - report.setAside.length;
  if (language === 'hi') {
    return (
      ` Generated और lockfiles ranking से अलग रखी गईं (${report.setAsideCount}): ${named}` +
      `${more > 0 ? `, और ${more} और` : ''}।`
    );
  }
  return (
    ` Generated files and lockfiles were set aside from the ranking ` +
    `(${report.setAsideCount}): ${named}${more > 0 ? `, and ${more} more` : ''}.`
  );
}

const READ_ONLY_EN = ' Read-only: I changed nothing.';
const READ_ONLY_HI = ' यह सिर्फ़ पढ़ा गया है; मैंने कुछ बदला नहीं।';

export function formatNoFolderForHotFiles(
  language: HotFilesLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई folder खुला नहीं है, इसलिए git history नहीं पढ़ी जा सकती। पहले project folder खोलिए।'
    : 'No folder is open, so I cannot read git history. Open a project folder first.';
}

export function formatNotGitRepoForHotFiles(
  language: HotFilesLanguage = 'en',
): string {
  return language === 'hi'
    ? 'यह folder git repository नहीं है, इसलिए change history नहीं है। मैंने कुछ बदला नहीं।'
    : 'This folder is not a git repository, so there is no change history to read. I changed nothing.';
}

function emptyAnswer(
  report: HotFilesReport,
  meta: HotFilesMeta,
  language: HotFilesLanguage,
): string | undefined {
  if (report.commitsExamined === 0) {
    return language === 'hi'
      ? 'इस repository में अभी कोई commit नहीं है, इसलिए hot files नहीं हैं। मैंने कुछ बदला नहीं।'
      : 'This repository has no commits yet, so there are no hot files. I changed nothing.';
  }
  if (report.filesTouched === 0) {
    const base =
      language === 'hi'
        ? `कोई code file नहीं बदली (${scopeNote(report, meta, language)})।`
        : `No code files changed (${scopeNote(report, meta, language)}).`;
    return (
      base +
      setAsideNote(report, language) +
      secretNote(report, language) +
      (language === 'hi' ? READ_ONLY_HI : READ_ONLY_EN)
    );
  }
  return undefined;
}

/** "Which files change the most" / "hot files in this repo". */
export function formatHotFiles(
  report: HotFilesReport,
  meta: HotFilesMeta = {},
  language: HotFilesLanguage = 'en',
): string {
  const empty = emptyAnswer(report, meta, language);
  if (empty) {
    return empty;
  }
  const lines = report.hotFiles.map((entry, index) => {
    const binary =
      entry.binaryTouches > 0
        ? language === 'hi'
          ? `, ${entry.binaryTouches} binary touches`
          : `, ${entry.binaryTouches} binary touches`
        : '';
    return language === 'hi'
      ? `${index + 1}. ${spokenPath(entry.path)}: ${entry.commits} commits, +${entry.insertions} −${entry.deletions} lines${binary}, churn ${entry.churn}`
      : `${index + 1}. ${spokenPath(entry.path)}: ${entry.commits} commits, +${entry.insertions} −${entry.deletions} lines${binary}, churn ${entry.churn}`;
  });
  const more =
    report.filesTouched > report.hotFiles.length
      ? language === 'hi'
        ? ` कुल ${report.filesTouched} files बदलीं; सिर्फ़ सबसे ऊपर की ${report.hotFiles.length} बोली गईं।`
        : ` ${report.filesTouched} files changed in total; only the top ${report.hotFiles.length} are spoken.`
      : '';
  if (language === 'hi') {
    return (
      `Hot files (${scopeNote(report, meta, language)}; churn = बदली lines + ${CHURN_PER_COMMIT} प्रति commit): ` +
      `${lines.join('; ')}।${more}` +
      setAsideNote(report, language) +
      secretNote(report, language) +
      READ_ONLY_HI
    );
  }
  return (
    `Hot files (${scopeNote(report, meta, language)}; churn is lines changed plus ${CHURN_PER_COMMIT} per commit): ` +
    `${lines.join('; ')}.${more}` +
    setAsideNote(report, language) +
    secretNote(report, language) +
    READ_ONLY_EN
  );
}

/** "Which folders change the most". */
export function formatHotFolders(
  report: HotFilesReport,
  meta: HotFilesMeta = {},
  language: HotFilesLanguage = 'en',
): string {
  const empty = emptyAnswer(report, meta, language);
  if (empty) {
    return empty;
  }
  const lines = report.hotFolders.map((entry, index) =>
    language === 'hi'
      ? `${index + 1}. ${spokenPath(entry.folder)}: ${entry.files} files, ${entry.commits} commits, +${entry.insertions} −${entry.deletions} lines, churn ${entry.churn}`
      : `${index + 1}. ${spokenPath(entry.folder)}: ${entry.files} files, ${entry.commits} commits, +${entry.insertions} −${entry.deletions} lines, churn ${entry.churn}`,
  );
  if (language === 'hi') {
    return (
      `सबसे ज़्यादा बदलने वाले folders (${scopeNote(report, meta, language)}; churn = बदली lines + ${CHURN_PER_COMMIT} प्रति commit; generated और lockfiles अलग रखी गईं): ` +
      `${lines.join('; ')}।` +
      secretNote(report, language) +
      READ_ONLY_HI
    );
  }
  return (
    `Hottest folders (${scopeNote(report, meta, language)}; churn is lines changed plus ${CHURN_PER_COMMIT} per commit; generated files and lockfiles set aside): ` +
    `${lines.join('; ')}.` +
    secretNote(report, language) +
    READ_ONLY_EN
  );
}

/** "What files change together". */
export function formatCoChange(
  report: HotFilesReport,
  meta: HotFilesMeta = {},
  language: HotFilesLanguage = 'en',
): string {
  const empty = emptyAnswer(report, meta, language);
  if (empty) {
    return empty;
  }
  const huge =
    report.hugeCommitsSkipped > 0
      ? language === 'hi'
        ? ` ${report.hugeCommitsSkipped} बहुत बड़े commits (${CO_CHANGE_MAX_FILES_PER_COMMIT} से ज़्यादा files) pairs के लिए छोड़े गए।`
        : ` ${report.hugeCommitsSkipped} very large commits (over ${CO_CHANGE_MAX_FILES_PER_COMMIT} files) were skipped for pairing.`
      : '';
  if (report.coChange.length === 0) {
    return language === 'hi'
      ? `कोई दो files कम से कम ${CO_CHANGE_MIN_SUPPORT} commits में साथ नहीं बदलीं (${scopeNote(report, meta, language)})।${huge}` +
          secretNote(report, language) +
          READ_ONLY_HI
      : `No two files changed together in at least ${CO_CHANGE_MIN_SUPPORT} commits (${scopeNote(report, meta, language)}).${huge}` +
          secretNote(report, language) +
          READ_ONLY_EN;
  }
  const lines = report.coChange.map((pair, index) =>
    language === 'hi'
      ? `${index + 1}. ${spokenPath(pair.a)} और ${spokenPath(pair.b)}: ${pair.together} commits साथ (कम बदलने वाली file के ${pair.sharePercent}%)`
      : `${index + 1}. ${spokenPath(pair.a)} and ${spokenPath(pair.b)}: together in ${pair.together} commits (${pair.sharePercent}% of the less-touched file)`,
  );
  if (language === 'hi') {
    return (
      `साथ बदलने वाली files (${scopeNote(report, meta, language)}; कम से कम ${CO_CHANGE_MIN_SUPPORT} साझा commits; generated और lockfiles अलग रखी गईं): ` +
      `${lines.join('; ')}।${huge}` +
      secretNote(report, language) +
      READ_ONLY_HI
    );
  }
  return (
    `Files that change together (${scopeNote(report, meta, language)}; at least ${CO_CHANGE_MIN_SUPPORT} shared commits; generated files and lockfiles set aside): ` +
    `${lines.join('; ')}.${huge}` +
    secretNote(report, language) +
    READ_ONLY_EN
  );
}
