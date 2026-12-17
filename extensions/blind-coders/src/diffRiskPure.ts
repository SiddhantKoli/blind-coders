/**
 * Spoken diff risk review — pure TypeScript, no VS Code
 * dependency. Parses unified diff text (the handler runs
 * read-only `git diff HEAD`) and flags what looks risky
 * before committing: secret-looking additions, debug
 * leftovers, TODO/FIXME additions, large deletions,
 * binary files, generated/lockfile changes,
 * whitespace-only changes, and source/test imbalance
 * (a stated heuristic, never a certainty).
 *
 * Secret safety: added line contents are inspected here
 * and never stored in the report or spoken. A secret flag
 * carries only the file, the kind of match, and a count —
 * never the value.
 */

import { redactSecrets } from './redact';

export type DiffRiskLanguage = 'en' | 'hi';

export type RiskKind =
  | 'secret'
  | 'debug'
  | 'todo'
  | 'largeDeletion'
  | 'binary'
  | 'generated'
  | 'whitespaceOnly'
  | 'untracked'
  | 'sourceWithoutTests'
  | 'testsWithoutSource';

export type RiskSeverity = 'high' | 'medium' | 'low';

export interface RiskFlag {
  kind: RiskKind;
  severity: RiskSeverity;
  /** File the flag belongs to, when it is per-file. */
  path?: string;
  /** Safe spoken detail: kind and count only, never content. */
  detail: string;
  detailHi: string;
}

export interface DiffFileChange {
  path: string;
  added: number;
  removed: number;
  binary: boolean;
  isNew: boolean;
  isDeleted: boolean;
  flags: RiskFlag[];
  /** Ranking score; higher is riskier. */
  riskScore: number;
}

export interface DiffRiskReport {
  files: DiffFileChange[];
  insertions: number;
  deletions: number;
  /** All flags, riskiest first. */
  flags: RiskFlag[];
  untracked: string[];
  truncated: boolean;
}

/** Diffs longer than this are analysed up to the cap only. */
export const MAX_DIFF_CHARS = 2_000_000;
/** A deletion this big (or lopsided, see below) is flagged. */
export const LARGE_DELETION_LINES = 100;
export const MAX_SPOKEN_FLAGS = 8;
export const MAX_SPOKEN_FILES = 5;

const LOCKFILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'pnpm-lock.yml',
  'cargo.lock',
  'go.sum',
  'gemfile.lock',
  'poetry.lock',
  'composer.lock',
  'pipfile.lock',
  'flake.lock',
  'bun.lockb',
]);

function isGeneratedPath(path: string): boolean {
  const lower = path.toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  return (
    LOCKFILES.has(base) ||
    base.endsWith('.min.js') ||
    base.endsWith('.min.css') ||
    base.endsWith('.pb.go') ||
    base.endsWith('_pb2.py') ||
    base.includes('.generated.') ||
    /(^|\/)(dist|build|out|generated|__generated__)\//.test(lower)
  );
}

const TEST_PATH =
  /(^|\/)(tests?|__tests__|spec|specs|e2e|fixtures?)\//i;
const TEST_FILE =
  /\.(test|spec)\.[a-z]+$|_test\.[a-z]+$|^test_[^/]+$|Test\.(java|kt|cs)$/i;
const SOURCE_EXT =
  /\.(ts|tsx|js|jsx|mjs|cjs|py|java|kt|kts|cs|go|rs|rb|php|c|h|cpp|cc|hpp|swift|dart|scala|ex|exs|erl|hs|lua|sh|bash|zsh|ps1)$/i;

export function isTestPath(path: string): boolean {
  return TEST_PATH.test(path) || TEST_FILE.test(path.split('/').pop() ?? path);
}

export function isSourcePath(path: string): boolean {
  return SOURCE_EXT.test(path) && !isTestPath(path) && !isGeneratedPath(path);
}

// --- Secret-looking additions -------------------------------------
// Only the kind of match is ever reported. Placeholder values
// (env lookups, examples, templates) are not flagged.

const PLACEHOLDER =
  /^(?:process\.env|os\.environ|os\.getenv|env\[|getenv|config\.|settings\.|secrets\.|vault|undefined|null|none|true|false|''|""|``|<[^>]*>|\$\{[^}]*\}|\{\{[^}]*\}\}|x{3,}|\*{3,}|\.{3}|your[-_]|example|placeholder|changeme|redacted|todo\b)/i;

interface SecretMatch {
  label: string;
  labelHi: string;
}

function secretKindOf(line: string): SecretMatch | undefined {
  if (/-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/.test(line)) {
    return { label: 'a private key header', labelHi: 'private key header' };
  }
  if (/\bAKIA[0-9A-Z]{16}\b/.test(line)) {
    return { label: 'an AWS access key id', labelHi: 'AWS access key id' };
  }
  if (/\b(?:ghp|gho|github_pat)_[A-Za-z0-9_]{20,}\b/.test(line)) {
    return { label: 'a GitHub token', labelHi: 'GitHub token' };
  }
  if (/\bsk-[A-Za-z0-9_-]{20,}\b/.test(line)) {
    return { label: 'an API key', labelHi: 'API key' };
  }
  if (/\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/.test(line)) {
    return { label: 'a bearer token', labelHi: 'bearer token' };
  }
  if (/[a-z][a-z0-9+.-]*:\/\/[^/\s:@'"]+:[^/\s@'"]+@/i.test(line)) {
    return {
      label: 'a credential in a URL',
      labelHi: 'URL में credential',
    };
  }
  const assign =
    /\b(password|passwd|pwd|secret|api[_-]?key|access[_-]?key|private[_-]?key|auth[_-]?token|access[_-]?token|client[_-]?secret)\b\s*[:=]\s*(.+)$/i.exec(
      line,
    );
  if (assign) {
    const value = assign[2].trim().replace(/[,;]$/, '');
    const unquoted = value.replace(/^['"`]|['"`]$/g, '');
    if (
      unquoted.length >= 4 &&
      !PLACEHOLDER.test(value) &&
      !PLACEHOLDER.test(unquoted)
    ) {
      return {
        label: `a ${assign[1].toLowerCase()} assignment`,
        labelHi: `${assign[1].toLowerCase()} assignment`,
      };
    }
  }
  return undefined;
}

const DEBUG_LINE =
  /\bconsole\.(?:log|debug|trace)\s*\(|^\s*debugger\s*;?|\bprint\s*\(|\bSystem\.out\.print|\bpdb\.set_trace\s*\(|\bbinding\.pry\b/;
const TODO_LINE = /\b(TODO|FIXME|XXX|HACK)\b/;

interface RawFile {
  path: string;
  addedLines: string[];
  removedLines: string[];
  binary: boolean;
  isNew: boolean;
  isDeleted: boolean;
}

function cleanDiffPath(raw: string): string {
  let p = raw.trim();
  if (p.startsWith('"') && p.endsWith('"')) {
    p = p.slice(1, -1);
  }
  // Strip the a/ b/ prefix git puts on paths.
  if (/^[ab]\//.test(p)) {
    p = p.slice(2);
  }
  return p;
}

/** Parse unified diff text into per-file raw changes. */
export function parseUnifiedDiff(diff: string): RawFile[] {
  const files: RawFile[] = [];
  let current: RawFile | undefined;
  let inHunk = false;
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      const match = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
      current = {
        path: match ? match[2] : 'unknown file',
        addedLines: [],
        removedLines: [],
        binary: false,
        isNew: false,
        isDeleted: false,
      };
      files.push(current);
      inHunk = false;
      continue;
    }
    if (!current) {
      continue;
    }
    if (line.startsWith('new file mode')) {
      current.isNew = true;
      continue;
    }
    if (line.startsWith('deleted file mode')) {
      current.isDeleted = true;
      continue;
    }
    if (
      line.startsWith('Binary files ') ||
      line.startsWith('GIT binary patch')
    ) {
      current.binary = true;
      continue;
    }
    if (line.startsWith('--- ')) {
      const p = cleanDiffPath(line.slice(4));
      if (p === '/dev/null') {
        current.isNew = true;
      }
      continue;
    }
    if (line.startsWith('+++ ')) {
      const p = cleanDiffPath(line.slice(4));
      if (p === '/dev/null') {
        current.isDeleted = true;
      } else if (p) {
        current.path = p;
      }
      continue;
    }
    if (line.startsWith('@@')) {
      inHunk = true;
      continue;
    }
    if (!inHunk) {
      continue;
    }
    if (line.startsWith('+')) {
      current.addedLines.push(line.slice(1));
    } else if (line.startsWith('-')) {
      current.removedLines.push(line.slice(1));
    }
  }
  return files;
}

function isWhitespaceOnly(raw: RawFile): boolean {
  const changed = [...raw.addedLines, ...raw.removedLines];
  if (changed.length === 0 || raw.binary) {
    return false;
  }
  if (changed.every((l) => l.trim() === '')) {
    return true;
  }
  // Same lines, only indentation/spacing moved.
  if (raw.addedLines.length !== raw.removedLines.length) {
    return false;
  }
  const added = raw.addedLines.map((l) => l.trim()).sort();
  const removed = raw.removedLines.map((l) => l.trim()).sort();
  return added.every((l, i) => l === removed[i]);
}

const SEVERITY_SCORE: Record<RiskSeverity, number> = {
  high: 100,
  medium: 40,
  low: 10,
};

function analyseFile(raw: RawFile): DiffFileChange {
  const flags: RiskFlag[] = [];
  // A credential-shaped file name is a value too: never
  // store or speak it (audit39 fuzz).
  const path = redactSecrets(raw.path, []);

  const secretKinds = new Map<string, { match: SecretMatch; count: number }>();
  let debugCount = 0;
  let todoCount = 0;
  for (const line of raw.addedLines) {
    const secret = secretKindOf(line);
    if (secret) {
      const entry = secretKinds.get(secret.label) ?? { match: secret, count: 0 };
      entry.count += 1;
      secretKinds.set(secret.label, entry);
    }
    if (DEBUG_LINE.test(line)) {
      debugCount += 1;
    }
    if (TODO_LINE.test(line)) {
      todoCount += 1;
    }
  }
  for (const { match, count } of secretKinds.values()) {
    flags.push({
      kind: 'secret',
      severity: 'high',
      path,
      detail: `possible secret added in ${path}: ${match.label}${count > 1 ? `, ${count} times` : ''}. I will not speak the value`,
      detailHi: `${path} में possible secret जुड़ा है: ${match.labelHi}${count > 1 ? `, ${count} बार` : ''}। मैं value नहीं बोलूँगा`,
    });
  }
  if (debugCount > 0) {
    flags.push({
      kind: 'debug',
      severity: 'medium',
      path,
      detail: `${debugCount} debug leftover${debugCount === 1 ? '' : 's'} added in ${path}, like console.log, debugger, or print`,
      detailHi: `${path} में ${debugCount} debug leftover जुड़े हैं, जैसे console.log, debugger या print`,
    });
  }
  if (todoCount > 0) {
    flags.push({
      kind: 'todo',
      severity: 'low',
      path,
      detail: `${todoCount} new TODO or FIXME marker${todoCount === 1 ? '' : 's'} in ${path}`,
      detailHi: `${path} में ${todoCount} नए TODO या FIXME marker हैं`,
    });
  }
  const removed = raw.removedLines.length;
  const added = raw.addedLines.length;
  if (
    removed >= LARGE_DELETION_LINES ||
    (removed >= 50 && removed > 3 * Math.max(added, 1))
  ) {
    flags.push({
      kind: 'largeDeletion',
      severity: 'medium',
      path,
      detail: `large deletion in ${path}: ${removed} lines removed, ${added} added`,
      detailHi: `${path} में बड़ी deletion है: ${removed} lines हटाई गईं, ${added} जुड़ीं`,
    });
  }
  if (raw.binary) {
    flags.push({
      kind: 'binary',
      severity: 'medium',
      path,
      detail: `${path} is a binary file change, which I cannot review line by line`,
      detailHi: `${path} binary file change है, जिसे मैं line by line review नहीं कर सकता`,
    });
  }
  if (isGeneratedPath(path)) {
    flags.push({
      kind: 'generated',
      severity: 'low',
      path,
      detail: `${path} looks like a lockfile or generated file; check it changed on purpose`,
      detailHi: `${path} lockfile या generated file लगती है; जाँच लीजिए कि यह जानबूझकर बदली है`,
    });
  }
  if (isWhitespaceOnly(raw)) {
    flags.push({
      kind: 'whitespaceOnly',
      severity: 'low',
      path,
      detail: `${path} changed only in whitespace`,
      detailHi: `${path} सिर्फ़ whitespace में बदली है`,
    });
  }

  const churn = Math.min(20, Math.floor((added + removed) / 50));
  const riskScore =
    flags.reduce((sum, f) => sum + SEVERITY_SCORE[f.severity], 0) + churn;
  return {
    path,
    added,
    removed,
    binary: raw.binary,
    isNew: raw.isNew,
    isDeleted: raw.isDeleted,
    flags,
    riskScore,
  };
}

/**
 * Analyse unified diff text. `untracked` lists untracked
 * file paths from git status (they are not in the diff, so
 * their contents were not scanned).
 */
export function analyseDiffRisk(
  diff: string,
  untracked: string[] = [],
): DiffRiskReport {
  const truncated = diff.length > MAX_DIFF_CHARS;
  const rawFiles = parseUnifiedDiff(
    truncated ? diff.slice(0, MAX_DIFF_CHARS) : diff,
  );
  const files = rawFiles.map(analyseFile);
  const flags: RiskFlag[] = files.flatMap((f) => f.flags);

  const safeUntracked = untracked.map((p) => redactSecrets(p, []));
  if (untracked.length > 0) {
    const shown = safeUntracked.slice(0, 3).join(', ');
    const more =
      untracked.length > 3 ? `, and ${untracked.length - 3} more` : '';
    flags.push({
      kind: 'untracked',
      severity: 'medium',
      detail: `${untracked.length} untracked file${untracked.length === 1 ? '' : 's'} not in the diff, so not scanned: ${shown}${more}`,
      detailHi: `${untracked.length} untracked files diff में नहीं हैं, इसलिए scan नहीं हुईं: ${shown}${more}`,
    });
  }

  // Source/test balance is a heuristic: a source change with
  // no test change may be fine, and the answer says so.
  const sourceChanged = files.filter((f) => isSourcePath(f.path));
  const testsChanged = files.filter((f) => isTestPath(f.path));
  if (sourceChanged.length > 0 && testsChanged.length === 0) {
    flags.push({
      kind: 'sourceWithoutTests',
      severity: 'low',
      detail: `heuristic: ${sourceChanged.length} source file${sourceChanged.length === 1 ? '' : 's'} changed but no test files changed`,
      detailHi: `heuristic: ${sourceChanged.length} source files बदलीं लेकिन कोई test file नहीं बदली`,
    });
  } else if (testsChanged.length > 0 && sourceChanged.length === 0) {
    flags.push({
      kind: 'testsWithoutSource',
      severity: 'low',
      detail: `heuristic: ${testsChanged.length} test file${testsChanged.length === 1 ? '' : 's'} changed but no source files changed`,
      detailHi: `heuristic: ${testsChanged.length} test files बदलीं लेकिन कोई source file नहीं बदली`,
    });
  }

  flags.sort(
    (a, b) => SEVERITY_SCORE[b.severity] - SEVERITY_SCORE[a.severity],
  );
  return {
    files,
    insertions: files.reduce((s, f) => s + f.added, 0),
    deletions: files.reduce((s, f) => s + f.removed, 0),
    flags,
    untracked: safeUntracked,
    truncated,
  };
}

/** Files ranked riskiest first, then by churn. */
export function riskiestFiles(report: DiffRiskReport): DiffFileChange[] {
  return [...report.files].sort(
    (a, b) =>
      b.riskScore - a.riskScore ||
      b.added + b.removed - (a.added + a.removed),
  );
}

/** Files ranked by total lines changed, biggest first. */
export function biggestChangedFiles(
  report: DiffRiskReport,
): DiffFileChange[] {
  return [...report.files].sort(
    (a, b) => b.added + b.removed - (a.added + a.removed),
  );
}

function flagText(flag: RiskFlag, language: DiffRiskLanguage): string {
  return language === 'hi' ? flag.detailHi : flag.detail;
}

function cappedFlags(
  report: DiffRiskReport,
  language: DiffRiskLanguage,
): string {
  const shown = report.flags
    .slice(0, MAX_SPOKEN_FLAGS)
    .map((f, i) => `${i + 1}: ${flagText(f, language)}.`)
    .join(' ');
  const rest = report.flags.length - MAX_SPOKEN_FLAGS;
  if (rest <= 0) {
    return shown;
  }
  return (
    shown +
    (language === 'hi'
      ? ` और ${rest} और flags हैं।`
      : ` And ${rest} more flag${rest === 1 ? '' : 's'}.`)
  );
}

const REVIEW_ONLY_EN =
  'Review only: I did not commit, stage, or change anything.';
const REVIEW_ONLY_HI =
  'सिर्फ़ review है: मैंने कुछ commit, stage या change नहीं किया।';

export function formatCleanTree(language: DiffRiskLanguage = 'en'): string {
  return language === 'hi'
    ? `आपके uncommitted changes साफ़ हैं: कोई diff नहीं है, इसलिए commit करना safe लगता है। ${REVIEW_ONLY_HI}`
    : `Your uncommitted changes are clean: there is no diff, so there is nothing risky to commit. ${REVIEW_ONLY_EN}`;
}

export function formatNotGitRepo(language: DiffRiskLanguage = 'en'): string {
  return language === 'hi'
    ? 'यह folder git repository नहीं है, इसलिए review करने के लिए कोई diff नहीं है।'
    : 'This folder is not a git repository, so there is no diff to review.';
}

export function formatNoFolderForDiffRisk(
  language: DiffRiskLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई folder खुला नहीं है, इसलिए review करने के लिए कोई diff नहीं है।'
    : 'No folder is open, so there is no diff to review.';
}

function summaryLine(
  report: DiffRiskReport,
  language: DiffRiskLanguage,
): string {
  if (language === 'hi') {
    return `${report.files.length} files बदलीं, ${report.insertions} lines जुड़ीं, ${report.deletions} lines हटीं।`;
  }
  return `${report.files.length} file${report.files.length === 1 ? '' : 's'} changed, ${report.insertions} insertion${report.insertions === 1 ? '' : 's'}, ${report.deletions} deletion${report.deletions === 1 ? '' : 's'}.`;
}

function truncationNote(
  report: DiffRiskReport,
  language: DiffRiskLanguage,
): string {
  if (!report.truncated) {
    return '';
  }
  return language === 'hi'
    ? ' Diff बहुत बड़ा था, इसलिए सिर्फ़ पहला हिस्सा scan हुआ।'
    : ' The diff was very large, so only the first part was scanned.';
}

/** "Review my changes for risks" / "is it safe to commit". */
export function formatDiffRiskReview(
  report: DiffRiskReport,
  language: DiffRiskLanguage = 'en',
): string {
  if (report.files.length === 0 && report.untracked.length === 0) {
    return formatCleanTree(language);
  }
  const hasSecret = report.flags.some((f) => f.kind === 'secret');
  const hasMedium = report.flags.some((f) => f.severity === 'medium');
  let verdict: string;
  if (language === 'hi') {
    verdict = hasSecret
      ? 'अभी commit करना safe नहीं है: possible secret मिला है।'
      : hasMedium
        ? 'commit से पहले सावधानी बरतिए: कुछ risky चीज़ें मिलीं।'
        : report.flags.length > 0
          ? 'कोई बड़ा risk नहीं मिला, सिर्फ़ छोटी बातें हैं; commit करना ठीक लगता है।'
          : 'कोई risk नहीं मिला; commit करना safe लगता है। यह heuristic review है, guarantee नहीं।';
  } else {
    verdict = hasSecret
      ? 'Not safe to commit yet: a possible secret was found.'
      : hasMedium
        ? 'Be careful before committing: some risky things were found.'
        : report.flags.length > 0
          ? 'No serious risks found, only minor notes; it looks safe to commit.'
          : 'No risks found; it looks safe to commit. This is a heuristic review, not a guarantee.';
  }
  const riskiest = riskiestFiles(report)
    .filter((f) => f.flags.length > 0)
    .slice(0, 3)
    .map((f) => f.path);
  const riskiestLine =
    riskiest.length > 0
      ? language === 'hi'
        ? ` सबसे risky files: ${riskiest.join(', ')}।`
        : ` Riskiest files: ${riskiest.join(', ')}.`
      : '';
  const flagsLine =
    report.flags.length > 0 ? ` ${cappedFlags(report, language)}` : '';
  const reviewOnly = language === 'hi' ? REVIEW_ONLY_HI : REVIEW_ONLY_EN;
  return `${verdict} ${summaryLine(report, language)}${riskiestLine}${flagsLine}${truncationNote(report, language)} ${reviewOnly}`;
}

/** "What risky things are in my changes" — flags only. */
export function formatDiffRiskFlags(
  report: DiffRiskReport,
  language: DiffRiskLanguage = 'en',
): string {
  if (report.files.length === 0 && report.untracked.length === 0) {
    return formatCleanTree(language);
  }
  const reviewOnly = language === 'hi' ? REVIEW_ONLY_HI : REVIEW_ONLY_EN;
  if (report.flags.length === 0) {
    return language === 'hi'
      ? `आपके changes में कोई risky चीज़ नहीं मिली। ${summaryLine(report, language)} ${reviewOnly}`
      : `No risky things found in your changes. ${summaryLine(report, language)} ${reviewOnly}`;
  }
  const head =
    language === 'hi'
      ? `आपके changes में ${report.flags.length} risky बातें मिलीं।`
      : `Found ${report.flags.length} risky thing${report.flags.length === 1 ? '' : 's'} in your changes.`;
  return `${head} ${cappedFlags(report, language)}${truncationNote(report, language)} ${reviewOnly}`;
}

/** "Which files changed the most" — churn ranking. */
export function formatBiggestChangedFiles(
  report: DiffRiskReport,
  language: DiffRiskLanguage = 'en',
): string {
  if (report.files.length === 0) {
    return formatCleanTree(language);
  }
  const ranked = biggestChangedFiles(report).slice(0, MAX_SPOKEN_FILES);
  const list = ranked
    .map((f, i) => {
      const binary =
        f.binary && language === 'hi'
          ? ', binary'
          : f.binary
            ? ', binary'
            : '';
      return language === 'hi'
        ? `${i + 1}: ${f.path}, ${f.added} जुड़ीं, ${f.removed} हटीं${binary}`
        : `${i + 1}: ${f.path}, ${f.added} added, ${f.removed} removed${binary}`;
    })
    .join('. ');
  const rest = report.files.length - ranked.length;
  const more =
    rest > 0
      ? language === 'hi'
        ? ` और ${rest} और files बदलीं।`
        : ` And ${rest} more file${rest === 1 ? '' : 's'} changed.`
      : '';
  const head =
    language === 'hi'
      ? 'सबसे ज़्यादा बदली files:'
      : 'Files that changed the most:';
  return `${head} ${list}.${more} ${summaryLine(report, language)}`;
}
