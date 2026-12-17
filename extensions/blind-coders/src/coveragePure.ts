/**
 * Test coverage reader — pure TypeScript, no VS Code dependency.
 *
 * Parses coverage reports that already exist in the workspace
 * (istanbul coverage-summary.json / coverage-final.json, lcov.info,
 * cobertura XML) into one spoken shape: total lines / statements /
 * functions / branches percent, the worst-covered files (capped),
 * how many files sit at 100 percent, this file's numbers, and the
 * files with no coverage at all. Nothing here runs tests or
 * generates a report — a missing report is answered honestly with a
 * generic hint for producing one. Malformed reports are refused
 * (undefined), never guessed at, and a huge report is capped: totals
 * and counts still cover every file, but only a bounded number of
 * per-file rows are kept, worst first.
 */

export type CoverageLanguage = 'en' | 'hi';
export type CoverageFormat =
  | 'istanbul-summary'
  | 'istanbul-final'
  | 'lcov'
  | 'cobertura';

export interface CoverageMetric {
  total: number;
  covered: number;
  /** 0–100, one decimal at most. */
  pct: number;
}

export interface FileCoverage {
  path: string;
  lines: CoverageMetric;
  statements?: CoverageMetric;
  functions?: CoverageMetric;
  branches?: CoverageMetric;
}

export interface CoverageReport {
  format: CoverageFormat;
  totals: {
    lines: CoverageMetric;
    statements?: CoverageMetric;
    functions?: CoverageMetric;
    branches?: CoverageMetric;
  };
  /** Kept per-file rows, worst lines-percent first, capped. */
  files: FileCoverage[];
  /** Every file in the report, including rows dropped by the cap. */
  fileCount: number;
  perfectCount: number;
  zeroCount: number;
  truncated: boolean;
}

/** Per-file rows kept from one report; totals/counts cover all. */
export const MAX_COVERAGE_FILES = 500;
/** Worst-covered files spoken in the summary. */
export const WORST_SPOKEN = 5;
/** No-coverage files spoken by name. */
export const ZERO_SPOKEN = 8;

function metric(total: number, covered: number): CoverageMetric {
  const t = Math.max(0, Math.floor(total));
  const c = Math.min(t, Math.max(0, Math.floor(covered)));
  return { total: t, covered: c, pct: t === 0 ? 100 : round1((c / t) * 100) };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

/** One istanbul summary metric: {total, covered, skipped, pct}. */
function summaryMetric(value: unknown): CoverageMetric | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const total = num(value.total);
  const covered = num(value.covered);
  if (total === undefined || covered === undefined || covered > total) {
    return undefined;
  }
  return metric(total, covered);
}

interface TotalsAcc {
  lines: { total: number; covered: number };
  statements: { total: number; covered: number; seen: boolean };
  functions: { total: number; covered: number; seen: boolean };
  branches: { total: number; covered: number; seen: boolean };
}

function newAcc(): TotalsAcc {
  return {
    lines: { total: 0, covered: 0 },
    statements: { total: 0, covered: 0, seen: false },
    functions: { total: 0, covered: 0, seen: false },
    branches: { total: 0, covered: 0, seen: false },
  };
}

function addFile(acc: TotalsAcc, file: FileCoverage): void {
  acc.lines.total += file.lines.total;
  acc.lines.covered += file.lines.covered;
  for (const key of ['statements', 'functions', 'branches'] as const) {
    const m = file[key];
    if (m) {
      acc[key].total += m.total;
      acc[key].covered += m.covered;
      acc[key].seen = true;
    }
  }
}

function finishReport(
  format: CoverageFormat,
  files: FileCoverage[],
  acc: TotalsAcc,
  totalOverride?: CoverageReport['totals'],
): CoverageReport {
  const sorted = [...files].sort(
    (a, b) => a.lines.pct - b.lines.pct || a.path.localeCompare(b.path),
  );
  return {
    format,
    totals: totalOverride ?? {
      lines: metric(acc.lines.total, acc.lines.covered),
      ...(acc.statements.seen
        ? { statements: metric(acc.statements.total, acc.statements.covered) }
        : {}),
      ...(acc.functions.seen
        ? { functions: metric(acc.functions.total, acc.functions.covered) }
        : {}),
      ...(acc.branches.seen
        ? { branches: metric(acc.branches.total, acc.branches.covered) }
        : {}),
    },
    files: sorted.slice(0, MAX_COVERAGE_FILES),
    fileCount: files.length,
    perfectCount: files.filter((f) => f.lines.total > 0 && f.lines.pct >= 100)
      .length,
    zeroCount: files.filter((f) => f.lines.total > 0 && f.lines.covered === 0)
      .length,
    truncated: files.length > MAX_COVERAGE_FILES,
  };
}

/**
 * istanbul coverage-summary.json: a "total" entry plus one entry per
 * file, each {lines, statements, functions, branches} of
 * {total, covered, pct}. The total entry wins when present; the
 * per-file rows still drive worst/zero/perfect.
 */
export function parseIstanbulSummary(
  text: string,
): CoverageReport | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(data)) {
    return undefined;
  }
  const files: FileCoverage[] = [];
  const acc = newAcc();
  let totals: CoverageReport['totals'] | undefined;
  for (const [path, entry] of Object.entries(data)) {
    if (!isRecord(entry)) {
      return undefined;
    }
    const lines = summaryMetric(entry.lines);
    if (!lines) {
      return undefined;
    }
    const file: FileCoverage = {
      path,
      lines,
      statements: summaryMetric(entry.statements),
      functions: summaryMetric(entry.functions),
      branches: summaryMetric(entry.branches),
    };
    if (path === 'total') {
      totals = {
        lines,
        ...(file.statements ? { statements: file.statements } : {}),
        ...(file.functions ? { functions: file.functions } : {}),
        ...(file.branches ? { branches: file.branches } : {}),
      };
      continue;
    }
    files.push(file);
    addFile(acc, file);
  }
  if (files.length === 0 && !totals) {
    return undefined;
  }
  return finishReport('istanbul-summary', files, acc, totals);
}

/**
 * istanbul coverage-final.json: per file, hit counts in s (statements),
 * f (functions) and b (branch arms), with statementMap giving the line
 * each statement sits on — lines are derived from those, a line counts
 * covered when any statement on it ran.
 */
export function parseIstanbulFinal(text: string): CoverageReport | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(data) || Object.keys(data).length === 0) {
    return undefined;
  }
  const files: FileCoverage[] = [];
  const acc = newAcc();
  for (const [path, entry] of Object.entries(data)) {
    if (!isRecord(entry) || !isRecord(entry.s)) {
      return undefined;
    }
    const hits = Object.values(entry.s);
    if (!hits.every((h) => num(h) !== undefined)) {
      return undefined;
    }
    const statements = metric(
      hits.length,
      hits.filter((h) => (h as number) > 0).length,
    );
    let lines = statements;
    if (isRecord(entry.statementMap)) {
      const byLine = new Map<number, boolean>();
      for (const [id, loc] of Object.entries(entry.statementMap)) {
        const start = isRecord(loc) ? loc.start : undefined;
        const line = isRecord(start) ? num(start.line) : undefined;
        const hit = num(entry.s[id]);
        if (line === undefined || hit === undefined) {
          continue;
        }
        byLine.set(line, (byLine.get(line) ?? false) || hit > 0);
      }
      if (byLine.size > 0) {
        lines = metric(
          byLine.size,
          [...byLine.values()].filter(Boolean).length,
        );
      }
    }
    let functions: CoverageMetric | undefined;
    if (isRecord(entry.f)) {
      const fHits = Object.values(entry.f);
      if (fHits.every((h) => num(h) !== undefined)) {
        functions = metric(
          fHits.length,
          fHits.filter((h) => (h as number) > 0).length,
        );
      }
    }
    let branches: CoverageMetric | undefined;
    if (isRecord(entry.b)) {
      let total = 0;
      let covered = 0;
      let ok = true;
      for (const arms of Object.values(entry.b)) {
        if (!Array.isArray(arms) || !arms.every((h) => num(h) !== undefined)) {
          ok = false;
          break;
        }
        total += arms.length;
        covered += arms.filter((h) => (h as number) > 0).length;
      }
      if (ok) {
        branches = metric(total, covered);
      }
    }
    const file: FileCoverage = { path, lines, statements, functions, branches };
    files.push(file);
    addFile(acc, file);
  }
  return finishReport('istanbul-final', files, acc);
}

/**
 * lcov.info: SF:<path> records with LF/LH (lines found/hit),
 * FNF/FNH (functions), BRF/BRH (branches), closed by end_of_record.
 * DA/FN detail lines are ignored — the summary counts are enough and
 * a huge trace stays cheap. A record without SF or LF is malformed.
 */
export function parseLcov(text: string): CoverageReport | undefined {
  const files: FileCoverage[] = [];
  const acc = newAcc();
  let current: {
    path?: string;
    lf?: number;
    lh?: number;
    fnf?: number;
    fnh?: number;
    brf?: number;
    brh?: number;
  } = {};
  let sawRecord = false;
  const flush = (): boolean => {
    if (!sawRecord && current.path === undefined) {
      return true;
    }
    if (current.path === undefined || current.lf === undefined) {
      return false;
    }
    const file: FileCoverage = {
      path: current.path,
      lines: metric(current.lf, current.lh ?? 0),
      ...(current.fnf !== undefined
        ? { functions: metric(current.fnf, current.fnh ?? 0) }
        : {}),
      ...(current.brf !== undefined
        ? { branches: metric(current.brf, current.brh ?? 0) }
        : {}),
    };
    files.push(file);
    addFile(acc, file);
    current = {};
    sawRecord = false;
    return true;
  };
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    if (line === 'end_of_record') {
      if (!flush()) {
        return undefined;
      }
      continue;
    }
    const cut = line.indexOf(':');
    if (cut < 0) {
      return undefined;
    }
    const tag = line.slice(0, cut);
    const value = line.slice(cut + 1).trim();
    sawRecord = true;
    if (tag === 'SF') {
      if (!value) {
        return undefined;
      }
      current.path = value;
    } else if (['LF', 'LH', 'FNF', 'FNH', 'BRF', 'BRH'].includes(tag)) {
      const n = /^\d+$/.test(value) ? Number(value) : undefined;
      if (n === undefined) {
        return undefined;
      }
      current[tag.toLowerCase() as 'lf' | 'lh' | 'fnf' | 'fnh' | 'brf' | 'brh'] = n;
    }
    // TN, DA, FN, FNDA, BRDA, VER: known lcov detail, not needed here.
  }
  if (!flush() || files.length === 0) {
    return undefined;
  }
  return finishReport('lcov', files, acc);
}

function xmlAttr(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`).exec(tag);
  return match?.[1];
}

function rateMetric(rate: string | undefined): CoverageMetric | undefined {
  if (rate === undefined) {
    return undefined;
  }
  const value = Number(rate);
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    return undefined;
  }
  // Cobertura rates carry no counts at class level; speak the percent
  // from a 1000-unit scale so rounding stays honest to one decimal.
  return { total: 1000, covered: Math.round(value * 1000), pct: round1(value * 100) };
}

/**
 * Cobertura XML (coverage.py / jacoco-style): <coverage line-rate
 * branch-rate> over <class name filename line-rate branch-rate>.
 * Rates are fractions; per-class line counts come from <line> hits
 * when present, else the rate alone.
 */
export function parseCobertura(text: string): CoverageReport | undefined {
  if (!/<coverage[\s>]/.test(text)) {
    return undefined;
  }
  const rootTag = /<coverage\b[^>]*>/.exec(text)?.[0] ?? '';
  const files: FileCoverage[] = [];
  const acc = newAcc();
  const classRe = /<class\b[^>]*>([\s\S]*?)<\/class>|<class\b[^>]*\/>/g;
  let match: RegExpExecArray | null;
  while ((match = classRe.exec(text)) !== null) {
    const openTag = /<class\b[^>]*>/.exec(match[0])?.[0] ?? '';
    const filename = xmlAttr(openTag, 'filename') ?? xmlAttr(openTag, 'name');
    if (!filename) {
      return undefined;
    }
    const body = match[1] ?? '';
    const lineTags = [...body.matchAll(/<line\b[^>]*>/g)].map((m) => m[0]);
    let lines: CoverageMetric | undefined;
    if (lineTags.length > 0) {
      const hits = lineTags.map((tag) => Number(xmlAttr(tag, 'hits') ?? '0'));
      if (!hits.every((h) => Number.isFinite(h) && h >= 0)) {
        return undefined;
      }
      lines = metric(lineTags.length, hits.filter((h) => h > 0).length);
    } else {
      lines = rateMetric(xmlAttr(openTag, 'line-rate'));
    }
    if (!lines) {
      return undefined;
    }
    const branches = rateMetric(xmlAttr(openTag, 'branch-rate'));
    const file: FileCoverage = {
      path: filename,
      lines,
      ...(branches ? { branches } : {}),
    };
    files.push(file);
    addFile(acc, file);
  }
  if (files.length === 0) {
    return undefined;
  }
  const rootLines = rateMetric(xmlAttr(rootTag, 'line-rate'));
  const rootBranches = rateMetric(xmlAttr(rootTag, 'branch-rate'));
  const totals = rootLines
    ? {
        lines: rootLines,
        ...(rootBranches ? { branches: rootBranches } : {}),
      }
    : undefined;
  return finishReport('cobertura', files, acc, totals);
}

/**
 * Dispatch on the file name when known, else on content shape.
 * Returns undefined for anything malformed or unrecognised.
 */
export function parseCoverageReport(
  text: string,
  fileName = '',
): CoverageReport | undefined {
  const name = fileName.toLowerCase();
  if (name.endsWith('coverage-summary.json')) {
    return parseIstanbulSummary(text);
  }
  if (name.endsWith('coverage-final.json')) {
    return parseIstanbulFinal(text);
  }
  if (name.endsWith('.info') || name.endsWith('lcov')) {
    return parseLcov(text);
  }
  if (name.endsWith('.xml')) {
    return parseCobertura(text);
  }
  const trimmed = text.trimStart();
  if (trimmed.startsWith('<')) {
    return parseCobertura(text);
  }
  if (trimmed.startsWith('{')) {
    return parseIstanbulSummary(text) ?? parseIstanbulFinal(text);
  }
  if (/^SF:/m.test(text)) {
    return parseLcov(text);
  }
  return undefined;
}

export function spokenPct(pct: number): string {
  return `${Number.isInteger(pct) ? pct : pct.toFixed(1)} percent`;
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
}

/**
 * The report row for the open file: exact or suffix path match first
 * (reports carry absolute or project-relative paths), then a unique
 * basename match. Ambiguous basename matches nothing — never guess.
 */
export function findFileCoverage(
  report: CoverageReport,
  currentPath: string,
): FileCoverage | undefined {
  const wanted = normalizePath(currentPath);
  const suffix = report.files.filter((file) => {
    const candidate = normalizePath(file.path);
    return (
      candidate === wanted ||
      // A bare basename is not a suffix match: two util.js files
      // would both match and one would be guessed. That case falls
      // to the unique-basename rule below.
      (wanted.includes('/') && candidate.endsWith(`/${wanted}`)) ||
      (candidate.includes('/') && wanted.endsWith(`/${candidate}`))
    );
  });
  if (suffix.length === 1) {
    return suffix[0];
  }
  if (suffix.length > 1) {
    return suffix.sort((a, b) => b.path.length - a.path.length)[0];
  }
  const base = baseName(wanted);
  const byBase = report.files.filter(
    (file) => baseName(normalizePath(file.path)) === base,
  );
  return byBase.length === 1 ? byBase[0] : undefined;
}

function metricPhrase(
  label: string,
  m: CoverageMetric,
  language: CoverageLanguage,
): string {
  return language === 'hi'
    ? `${label} ${spokenPct(m.pct)}`
    : `${label} ${spokenPct(m.pct)}`;
}

function totalsPhrase(
  report: CoverageReport,
  language: CoverageLanguage,
): string {
  const parts = [metricPhrase('lines', report.totals.lines, language)];
  if (report.totals.statements) {
    parts.push(metricPhrase('statements', report.totals.statements, language));
  }
  if (report.totals.functions) {
    parts.push(metricPhrase('functions', report.totals.functions, language));
  }
  if (report.totals.branches) {
    parts.push(metricPhrase('branches', report.totals.branches, language));
  }
  return parts.join(', ');
}

export function formatCoverageSummary(
  report: CoverageReport,
  language: CoverageLanguage = 'en',
): string {
  const worst = report.files
    .filter((f) => f.lines.total > 0 && f.lines.pct < 100)
    .slice(0, WORST_SPOKEN);
  const worstText = worst
    .map((f) => `${baseName(f.path)} ${spokenPct(f.lines.pct)}`)
    .join(', ');
  if (language === 'hi') {
    let out = `Test coverage: ${totalsPhrase(report, language)}. Kul ${report.fileCount} files, ${report.perfectCount} files 100 percent par hain.`;
    if (worst.length > 0) {
      out += ` Sabse kam coverage wali files: ${worstText}.`;
    } else if (report.fileCount > 0) {
      out += ' Har file 100 percent par hai.';
    }
    if (report.zeroCount > 0) {
      out += ` ${report.zeroCount} files ka coverage bilkul nahi hai, "kaunsi files ka coverage nahi hai" bolkar naam sun sakte ho.`;
    }
    return out;
  }
  let out = `Test coverage: ${totalsPhrase(report, language)}. ${report.fileCount} files in the report, ${report.perfectCount} at 100 percent.`;
  if (worst.length > 0) {
    out += ` Worst covered: ${worstText}.`;
  } else if (report.fileCount > 0) {
    out += ' Every file is at 100 percent.';
  }
  if (report.zeroCount > 0) {
    out += ` ${report.zeroCount} ${report.zeroCount === 1 ? 'file has' : 'files have'} no coverage at all; say "which files have no coverage" for the names.`;
  }
  return out;
}

export function formatFileCoverage(
  report: CoverageReport,
  currentPath: string,
  language: CoverageLanguage = 'en',
): string {
  const name = baseName(currentPath);
  const file = findFileCoverage(report, currentPath);
  if (!file) {
    return language === 'hi'
      ? `${name} coverage report mein nahi hai. Ho sakta hai ye file tests mein shamil hi na ho, ya report purani ho.`
      : `${name} is not in the coverage report. It may not be included in the tests, or the report may be out of date.`;
  }
  const parts = [`lines ${spokenPct(file.lines.pct)}`];
  if (file.statements) {
    parts.push(`statements ${spokenPct(file.statements.pct)}`);
  }
  if (file.functions) {
    parts.push(`functions ${spokenPct(file.functions.pct)}`);
  }
  if (file.branches) {
    parts.push(`branches ${spokenPct(file.branches.pct)}`);
  }
  const counts =
    file.lines.total > 0 && file.lines.total !== 1000
      ? language === 'hi'
        ? `, ${file.lines.total} lines mein se ${file.lines.covered} covered`
        : `, ${file.lines.covered} of ${file.lines.total} lines covered`
      : '';
  return language === 'hi'
    ? `${name} ka coverage: ${parts.join(', ')}${counts}.`
    : `Coverage of ${name}: ${parts.join(', ')}${counts}.`;
}

export function formatNoCoverageFiles(
  report: CoverageReport,
  language: CoverageLanguage = 'en',
): string {
  const zero = report.files.filter(
    (f) => f.lines.total > 0 && f.lines.covered === 0,
  );
  if (report.zeroCount === 0) {
    return language === 'hi'
      ? 'Har file ka kuch na kuch coverage hai, koi file bilkul zero par nahi hai.'
      : 'Every file in the report has some coverage; none is at zero.';
  }
  const names = zero.slice(0, ZERO_SPOKEN).map((f) => baseName(f.path));
  const more = report.zeroCount - names.length;
  if (language === 'hi') {
    return `${report.zeroCount} files ka coverage bilkul nahi hai: ${names.join(', ')}${more > 0 ? `, aur ${more} aur` : ''}.`;
  }
  return `${report.zeroCount} ${report.zeroCount === 1 ? 'file has' : 'files have'} no coverage: ${names.join(', ')}${more > 0 ? `, and ${more} more` : ''}.`;
}

export function formatNoCoverageReport(
  language: CoverageLanguage = 'en',
): string {
  return language === 'hi'
    ? 'Workspace mein koi coverage report nahi mili. Main tests nahi chalata, sirf report padhta hoon. Apne test tool se coverage generate karo, jaise jest ya vitest ke saath --coverage, pytest ke saath pytest-cov, ya go test -coverprofile, phir coverage folder mein coverage-summary.json, lcov.info ya cobertura xml ban jayegi aur main use padh dunga.'
    : 'I found no coverage report in the workspace. I never run tests or generate coverage, I only read a report that already exists. Generate one with your test tool, for example jest or vitest with --coverage, pytest with pytest-cov, or go test -coverprofile, so a coverage-summary.json, lcov.info, or cobertura xml lands in a coverage folder, then ask again.';
}

export function formatMalformedCoverageReport(
  fileName: string,
  language: CoverageLanguage = 'en',
): string {
  const name = baseName(fileName).slice(0, 60);
  return language === 'hi'
    ? `${name} mili, lekin main use padh nahi paya, woh kharab ya adhoori lagti hai. Coverage dobara generate karke phir poochho.`
    : `I found ${name}, but I could not read it; it looks malformed or incomplete. Regenerate the coverage report and ask again.`;
}

export function formatCoverageNoEditor(
  language: CoverageLanguage = 'en',
): string {
  return language === 'hi'
    ? 'Koi file khuli nahi hai, isliye is file ka coverage nahi bata sakta. Pehle file kholo.'
    : 'No file is open, so I cannot give this file\'s coverage. Open the file first.';
}
