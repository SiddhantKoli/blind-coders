/**
 * Test-results triage reader — pure TypeScript, no VS Code
 * dependency.
 *
 * Parses a results file that already exists on disk — JUnit XML
 * (testsuites/testsuite/testcase with failure/error/skipped and
 * time) or a JSON results shape (vitest/jest-style
 * numTotalTests/testResults/assertionResults, or a simple array
 * of test objects) — into one spoken triage: totals passed /
 * failed / error / skipped, failures grouped by file or class
 * (capped), the slowest tests (capped), and the first failure's
 * message summarized to its first line, length-capped, with
 * secret-looking content redacted. Nothing here runs tests.
 * A malformed file is refused, never guessed at; JSON in an
 * unrecognized shape is named as such; a file over the 1 MB cap
 * is refused rather than read whole. Totals always cover every
 * case; only the kept failure/slowest/group rows are capped.
 */

import { redactSecrets } from './redact';

export type TestResultsLanguage = 'en' | 'hi';
export type TestResultsFormat = 'junit-xml' | 'jest-json' | 'json-array';
export type TestCaseStatus = 'passed' | 'failed' | 'error' | 'skipped';

export interface TestCaseResult {
  name: string;
  /** File path or class name the case belongs to, when known. */
  group?: string;
  status: TestCaseStatus;
  durationSeconds?: number;
  /** First line only, redacted and length-capped. */
  message?: string;
}

export interface FailureGroup {
  group: string;
  count: number;
}

export interface TestResultsReport {
  format: TestResultsFormat;
  /** Basename of the file read, when the caller knows it. */
  sourceName?: string;
  total: number;
  passed: number;
  failed: number;
  errors: number;
  skipped: number;
  durationSeconds?: number;
  /** Failed + error cases kept, in file order, capped. */
  failures: TestCaseResult[];
  /** Slowest cases kept, slowest first, capped. */
  slowest: TestCaseResult[];
  /** Failures grouped by file/class, most first, capped. */
  failureGroups: FailureGroup[];
  firstFailure?: TestCaseResult;
  /** True when kept rows were dropped by a cap (totals intact). */
  truncated: boolean;
}

export type TestResultsParse =
  | { kind: 'report'; report: TestResultsReport }
  | { kind: 'malformed' }
  | { kind: 'unknown-shape' }
  | { kind: 'too-large' };

/** A results file larger than this is refused, never read whole. */
export const MAX_TEST_RESULTS_BYTES = 1024 * 1024;
/** Failed/error cases kept for the spoken list. */
export const MAX_FAILURES_KEPT = 50;
/** Slowest cases kept. */
export const MAX_SLOWEST_KEPT = 10;
/** Failure groups kept. */
export const MAX_GROUPS_KEPT = 20;
/** Failure names spoken in one answer. */
export const FAILURES_SPOKEN = 8;
/** Slowest tests spoken in one answer. */
export const SLOWEST_SPOKEN = 5;
/** Failure groups spoken in the summary. */
export const GROUPS_SPOKEN = 5;
/** First-failure message cap, in characters. */
export const MAX_MESSAGE_CHARS = 160;
const MAX_NAME_CHARS = 120;
const MAX_GROUP_CHARS = 160;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function cap(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function baseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/**
 * Redact secret-looking content from one line of failure text:
 * password/token/key/secret assignments (bare, quoted or JSON),
 * bearer tokens, URLs carrying credentials, known credential
 * shapes (via redact.ts), and long opaque blobs. Ordinary words,
 * file names and short identifiers survive.
 */
export function redactFailureText(text: string): string {
  let out = redactSecrets(text, []);
  // scheme://user:password@host — credentials never spoken.
  out = out.replace(
    /\b([a-z][a-z0-9+.-]*):\/\/[^\s/@:]+(?::[^\s/@]*)?@/gi,
    '$1://[redacted]@',
  );
  // Bearer tokens redact.ts missed (shorter / odd characters).
  out = out.replace(/\bBearer\s+(?!\[redacted\])[^\s,;]+/g, 'Bearer [redacted]');
  // password=…, token: …, "api_key": "…", secret = '…' and kin.
  // The value may not be "Bearer"/"[redacted]" itself, so
  // "Authorization: Bearer [redacted]" stays readable.
  out = out.replace(
    /\b(password|passwd|pwd|token|api[_-]?key|secret|authorization|auth|credential|private[_-]?key|access[_-]?key)\b(\s*["']?\s*[:=]\s*)(?!(?:Bearer|\[redacted\])\b)(?:"[^"]*"|'[^']*'|[^\s,;}\]]+)/gi,
    '$1$2[redacted]',
  );
  // Long opaque blobs: JWTs and 32+ char letter+digit tokens.
  out = out.replace(
    /\beyJ[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]+){1,2}\b/g,
    '[redacted]',
  );
  out = out.replace(/[A-Za-z0-9+/=_-]{32,}/g, (blob) =>
    /[A-Za-z]/.test(blob) && /[0-9]/.test(blob) ? '[redacted]' : blob,
  );
  return out;
}

/**
 * Summarize a failure message for speech: first non-empty line
 * only, secret-looking content redacted, length capped.
 */
export function summarizeFailureMessage(
  raw: string | undefined,
): string | undefined {
  if (!raw) {
    return undefined;
  }
  const line = raw
    .split(/\r?\n/)
    .map((part) => part.trim())
    .find((part) => part.length > 0);
  if (!line) {
    return undefined;
  }
  return cap(redactFailureText(line).replace(/\s+/g, ' '), MAX_MESSAGE_CHARS);
}

function cleanName(raw: string | undefined, fallback: string): string {
  const name = raw?.replace(/\s+/g, ' ').trim();
  return cap(redactFailureText(name || fallback), MAX_NAME_CHARS);
}

function cleanGroup(raw: string | undefined): string | undefined {
  const group = raw?.replace(/\s+/g, ' ').trim();
  return group
    ? cap(redactFailureText(group), MAX_GROUP_CHARS)
    : undefined;
}

interface Totals {
  total: number;
  passed: number;
  failed: number;
  errors: number;
  skipped: number;
}

function buildReport(
  format: TestResultsFormat,
  cases: TestCaseResult[],
  sourceName: string | undefined,
  totalsOverride?: Totals,
  durationOverride?: number,
): TestResultsReport {
  const totals: Totals = totalsOverride ?? {
    total: cases.length,
    passed: cases.filter((c) => c.status === 'passed').length,
    failed: cases.filter((c) => c.status === 'failed').length,
    errors: cases.filter((c) => c.status === 'error').length,
    skipped: cases.filter((c) => c.status === 'skipped').length,
  };
  const allFailures = cases.filter(
    (c) => c.status === 'failed' || c.status === 'error',
  );
  const failures = allFailures.slice(0, MAX_FAILURES_KEPT);
  const timed = cases
    .filter((c) => c.durationSeconds !== undefined)
    .sort((a, b) => (b.durationSeconds ?? 0) - (a.durationSeconds ?? 0));
  const slowest = timed.slice(0, MAX_SLOWEST_KEPT);
  const groupCounts = new Map<string, number>();
  for (const failure of allFailures) {
    const group = failure.group ?? 'unknown file or class';
    groupCounts.set(group, (groupCounts.get(group) ?? 0) + 1);
  }
  const allGroups = [...groupCounts.entries()]
    .map(([group, count]) => ({ group, count }))
    .sort((a, b) => b.count - a.count || a.group.localeCompare(b.group));
  const durationSeconds =
    durationOverride ??
    (timed.length > 0
      ? timed.reduce((sum, c) => sum + (c.durationSeconds ?? 0), 0)
      : undefined);
  return {
    format,
    sourceName: sourceName ? baseName(sourceName) : undefined,
    ...totals,
    durationSeconds,
    failures,
    slowest,
    failureGroups: allGroups.slice(0, MAX_GROUPS_KEPT),
    firstFailure: allFailures[0],
    truncated:
      allFailures.length > failures.length ||
      timed.length > slowest.length ||
      allGroups.length > MAX_GROUPS_KEPT,
  };
}

// --- JUnit XML -------------------------------------------------------------

function decodeEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    )
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function parseAttrs(attrText: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(attrText)) !== null) {
    attrs.set(match[1].toLowerCase(), decodeEntities(match[2] ?? match[3] ?? ''));
  }
  return attrs;
}

function attrNum(attrs: Map<string, string>, name: string): number | undefined {
  const raw = attrs.get(name);
  if (raw === undefined) {
    return undefined;
  }
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

function innerTag(
  inner: string,
  tag: 'failure' | 'error' | 'skipped',
): { message?: string } | undefined {
  const re = new RegExp(
    `<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`,
  );
  const match = re.exec(inner);
  if (!match) {
    return undefined;
  }
  const attrs = parseAttrs(match[1]);
  // CDATA content is literal text (angle brackets and all);
  // tags outside CDATA are markup and are stripped.
  const cdata: string[] = [];
  const body = (match[2] ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, inner: string) => {
      cdata.push(inner);
      return `\u0000${cdata.length - 1}\u0000`;
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\u0000(\d+)\u0000/g, (_, index: string) => cdata[Number(index)]);
  return {
    message: attrs.get('message') || decodeEntities(body).trim() || undefined,
  };
}

export function parseJUnitXml(
  text: string,
  sourceName?: string,
): TestResultsParse {
  if (!/<testsuites?\b/.test(text)) {
    return { kind: 'malformed' };
  }
  const cases: TestCaseResult[] = [];
  const caseRe = /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g;
  let match: RegExpExecArray | null;
  while ((match = caseRe.exec(text)) !== null) {
    const attrs = parseAttrs(match[1]);
    const inner = match[2] ?? '';
    const error = innerTag(inner, 'error');
    const failure = innerTag(inner, 'failure');
    const skipped = innerTag(inner, 'skipped');
    const status: TestCaseStatus = error
      ? 'error'
      : failure
        ? 'failed'
        : skipped
          ? 'skipped'
          : 'passed';
    cases.push({
      name: cleanName(attrs.get('name'), 'unnamed test'),
      group: cleanGroup(attrs.get('file') || attrs.get('classname')),
      status,
      durationSeconds: attrNum(attrs, 'time'),
      message: summarizeFailureMessage(
        error?.message || failure?.message || skipped?.message,
      ),
    });
  }
  // An unclosed <testcase> means the file was truncated or is not
  // really JUnit: refuse rather than triage a partial guess.
  const openings = (text.match(/<testcase\b/g) ?? []).length;
  if (openings !== cases.length) {
    return { kind: 'malformed' };
  }
  if (cases.length > 0) {
    return { kind: 'report', report: buildReport('junit-xml', cases, sourceName) };
  }
  // Aggregate-only JUnit: suite totals with no testcase rows.
  const suiteRe = /<testsuite\b([^>]*?)(?:\/>|>)/g;
  let total = 0;
  let failed = 0;
  let errors = 0;
  let skipped = 0;
  let duration = 0;
  let sawSuite = false;
  let sawTime = false;
  while ((match = suiteRe.exec(text)) !== null) {
    const attrs = parseAttrs(match[1]);
    const tests = attrNum(attrs, 'tests');
    if (tests === undefined) {
      continue;
    }
    sawSuite = true;
    total += Math.floor(tests);
    failed += Math.floor(attrNum(attrs, 'failures') ?? 0);
    errors += Math.floor(attrNum(attrs, 'errors') ?? 0);
    skipped += Math.floor(
      (attrNum(attrs, 'skipped') ?? 0) + (attrNum(attrs, 'disabled') ?? 0),
    );
    const time = attrNum(attrs, 'time');
    if (time !== undefined) {
      sawTime = true;
      duration += time;
    }
  }
  if (!sawSuite) {
    return { kind: 'malformed' };
  }
  const totals: Totals = {
    total,
    failed,
    errors,
    skipped,
    passed: Math.max(0, total - failed - errors - skipped),
  };
  return {
    kind: 'report',
    report: buildReport(
      'junit-xml',
      [],
      sourceName,
      totals,
      sawTime ? duration : undefined,
    ),
  };
}

// --- JSON results ----------------------------------------------------------

function mapStatus(raw: unknown): TestCaseStatus | undefined {
  const value = str(raw)?.toLowerCase();
  switch (value) {
    case 'passed':
    case 'pass':
    case 'ok':
    case 'success':
    case 'succeeded':
      return 'passed';
    case 'failed':
    case 'fail':
    case 'failure':
      return 'failed';
    case 'error':
    case 'errored':
      return 'error';
    case 'skipped':
    case 'skip':
    case 'pending':
    case 'todo':
    case 'disabled':
    case 'ignored':
    case 'xfail':
      return 'skipped';
    default:
      return undefined;
  }
}

/**
 * Duration from a JSON case: durationMs / duration are
 * milliseconds (the jest/vitest convention); time, timeSeconds
 * and durationSeconds are seconds.
 */
function jsonDurationSeconds(record: Record<string, unknown>): number | undefined {
  const ms = num(record.durationMs) ?? num(record.duration);
  if (ms !== undefined) {
    return ms / 1000;
  }
  return (
    num(record.durationSeconds) ?? num(record.timeSeconds) ?? num(record.time)
  );
}

function jsonMessage(record: Record<string, unknown>): string | undefined {
  const messages = record.failureMessages;
  if (Array.isArray(messages)) {
    const first = messages.find((m) => typeof m === 'string' && m.trim());
    if (typeof first === 'string') {
      return summarizeFailureMessage(first);
    }
  }
  const error = record.error;
  const raw =
    str(record.message) ||
    str(record.failureMessage) ||
    str(record.failure) ||
    (isRecord(error) ? str(error.message) : str(error));
  return summarizeFailureMessage(raw);
}

function parseJestJson(
  data: Record<string, unknown>,
  sourceName?: string,
): TestResultsParse {
  const suites = data.testResults;
  if (!Array.isArray(suites)) {
    return { kind: 'unknown-shape' };
  }
  const cases: TestCaseResult[] = [];
  for (const suite of suites) {
    if (!isRecord(suite)) {
      continue;
    }
    const group = cleanGroup(
      str(suite.name) || str(suite.testFilePath) || str(suite.file),
    );
    const assertions = suite.assertionResults;
    if (Array.isArray(assertions) && assertions.length > 0) {
      for (const assertion of assertions) {
        if (!isRecord(assertion)) {
          continue;
        }
        const ancestors = Array.isArray(assertion.ancestorTitles)
          ? assertion.ancestorTitles.filter(
              (t): t is string => typeof t === 'string' && t.trim() !== '',
            )
          : [];
        const title =
          str(assertion.fullName) ||
          [...ancestors, str(assertion.title) || 'unnamed test'].join(' ');
        cases.push({
          name: cleanName(title, 'unnamed test'),
          group,
          status: mapStatus(assertion.status) ?? 'error',
          durationSeconds: jsonDurationSeconds(assertion),
          message: jsonMessage(assertion),
        });
      }
    } else if (mapStatus(suite.status) === 'failed' || str(suite.message)) {
      // A suite that failed to run at all: one error, named by file.
      cases.push({
        name: cleanName(group ? baseName(group) : undefined, 'test suite'),
        group,
        status: 'error',
        message: jsonMessage(suite),
      });
    }
  }
  if (cases.length > 0) {
    return { kind: 'report', report: buildReport('jest-json', cases, sourceName) };
  }
  const total = num(data.numTotalTests);
  if (total !== undefined) {
    const totals: Totals = {
      total: Math.floor(total),
      passed: Math.floor(num(data.numPassedTests) ?? 0),
      failed: Math.floor(num(data.numFailedTests) ?? 0),
      errors: 0,
      skipped: Math.floor(
        (num(data.numPendingTests) ?? 0) + (num(data.numTodoTests) ?? 0),
      ),
    };
    return {
      kind: 'report',
      report: buildReport('jest-json', [], sourceName, totals),
    };
  }
  // testResults: [] with no totals is a known, empty shape.
  return { kind: 'report', report: buildReport('jest-json', [], sourceName) };
}

function parseSimpleArray(
  items: unknown[],
  sourceName?: string,
): TestResultsParse {
  const cases: TestCaseResult[] = [];
  for (const item of items) {
    if (!isRecord(item)) {
      return { kind: 'unknown-shape' };
    }
    const name = str(item.name) || str(item.title) || str(item.test);
    const status =
      mapStatus(item.status) ?? mapStatus(item.result) ?? mapStatus(item.state);
    if (!name || !status) {
      return { kind: 'unknown-shape' };
    }
    cases.push({
      name: cleanName(name, 'unnamed test'),
      group: cleanGroup(
        str(item.file) ||
          str(item.classname) ||
          str(item.className) ||
          str(item.suite),
      ),
      status,
      durationSeconds: jsonDurationSeconds(item),
      message: jsonMessage(item),
    });
  }
  return {
    kind: 'report',
    report: buildReport('json-array', cases, sourceName),
  };
}

export function parseJsonResults(
  text: string,
  sourceName?: string,
): TestResultsParse {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { kind: 'malformed' };
  }
  if (Array.isArray(data)) {
    return parseSimpleArray(data, sourceName);
  }
  if (isRecord(data)) {
    if (Array.isArray(data.testResults) || num(data.numTotalTests) !== undefined) {
      return parseJestJson(data, sourceName);
    }
    for (const key of ['tests', 'results', 'testCases']) {
      const items = data[key];
      if (Array.isArray(items)) {
        return parseSimpleArray(items, sourceName);
      }
    }
  }
  return { kind: 'unknown-shape' };
}

/**
 * Parse a results file's text. The shape is sniffed from the
 * content (leading "<" is XML, "{" / "[" is JSON), so a misnamed
 * file still reads; anything else is malformed, and JSON in an
 * unrecognized shape is named unknown-shape, never guessed at.
 */
export function parseTestResultsFile(
  text: string,
  sourceName?: string,
): TestResultsParse {
  if (text.length > MAX_TEST_RESULTS_BYTES) {
    return { kind: 'too-large' };
  }
  const trimmed = text.replace(/^\uFEFF/, '').trimStart();
  if (trimmed.startsWith('<')) {
    return parseJUnitXml(trimmed, sourceName);
  }
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return parseJsonResults(trimmed, sourceName);
  }
  return { kind: 'malformed' };
}

/** Does this file name look like a test-results file? */
export function isTestResultsFileName(fileName: string): boolean {
  const base = baseName(fileName).toLowerCase();
  return (
    /^(?:test-?results?|junit(?:-results?)?|results?|test-?report|vitest-results?|jest-results?)\.(?:xml|json)$/.test(
      base,
    ) || /^junit.*\.xml$/.test(base)
  );
}

// --- Spoken triage ---------------------------------------------------------

function spokenSeconds(seconds: number): string {
  const rounded =
    seconds >= 10
      ? Math.round(seconds * 10) / 10
      : Math.round(seconds * 100) / 100;
  return `${rounded} ${rounded === 1 ? 'second' : 'seconds'}`;
}

function groupLabel(group: string): string {
  return baseName(group);
}

function totalsText(report: TestResultsReport, language: TestResultsLanguage): string {
  if (language === 'hi') {
    return `कुल ${report.total} टेस्ट: ${report.passed} पास, ${report.failed} फेल, ${report.errors} एरर, ${report.skipped} स्किप।`;
  }
  return `${report.total} ${report.total === 1 ? 'test' : 'tests'}: ${report.passed} passed, ${report.failed} failed, ${report.errors} ${report.errors === 1 ? 'error' : 'errors'}, ${report.skipped} skipped.`;
}

export function formatTestResultsSummary(
  report: TestResultsReport,
  language: TestResultsLanguage = 'en',
): string {
  const source = report.sourceName;
  const parts: string[] = [];
  if (language === 'hi') {
    parts.push(
      source
        ? `${source} से टेस्ट रिज़ल्ट। ${totalsText(report, language)}`
        : `टेस्ट रिज़ल्ट। ${totalsText(report, language)}`,
    );
    if (report.failureGroups.length > 0) {
      const groups = report.failureGroups
        .slice(0, GROUPS_SPOKEN)
        .map((g) => `${groupLabel(g.group)} में ${g.count}`)
        .join(', ');
      parts.push(`फेल टेस्ट इनमें हैं: ${groups}।`);
    } else if (report.total > 0) {
      parts.push('कोई टेस्ट फेल नहीं हुआ।');
    }
    if (report.firstFailure) {
      const first = report.firstFailure;
      parts.push(
        `पहला फेल टेस्ट: ${first.name}${first.message ? ` — ${first.message}` : ''}।`,
      );
    }
    if (report.slowest.length > 0) {
      const slow = report.slowest
        .slice(0, 3)
        .map((c) => `${c.name} (${spokenSeconds(c.durationSeconds ?? 0)})`)
        .join(', ');
      parts.push(`सबसे धीमे: ${slow}।`);
    }
    parts.push('मैंने सिर्फ रिज़ल्ट फ़ाइल पढ़ी है, टेस्ट नहीं चलाए।');
    return parts.join(' ');
  }
  parts.push(
    source
      ? `Test results from ${source}. ${totalsText(report, language)}`
      : `Test results. ${totalsText(report, language)}`,
  );
  if (report.failureGroups.length > 0) {
    const groups = report.failureGroups
      .slice(0, GROUPS_SPOKEN)
      .map((g) => `${groupLabel(g.group)} ${g.count}`)
      .join(', ');
    const more = report.failureGroups.length - GROUPS_SPOKEN;
    parts.push(
      `Failures grouped by file or class: ${groups}${more > 0 ? `, and ${more} more` : ''}.`,
    );
  } else if (report.total > 0) {
    parts.push('Nothing failed.');
  }
  if (report.firstFailure) {
    const first = report.firstFailure;
    parts.push(
      `First failure: ${first.name}${first.message ? ` — ${first.message}` : ''}.`,
    );
  }
  if (report.slowest.length > 0) {
    const slow = report.slowest
      .slice(0, 3)
      .map((c) => `${c.name} (${spokenSeconds(c.durationSeconds ?? 0)})`)
      .join(', ');
    parts.push(`Slowest: ${slow}.`);
  }
  parts.push('I only read the results file; I did not run tests.');
  return parts.join(' ');
}

export function formatFailedTests(
  report: TestResultsReport,
  language: TestResultsLanguage = 'en',
): string {
  const bad = report.failed + report.errors;
  if (bad === 0) {
    return language === 'hi'
      ? `रिज़ल्ट फ़ाइल में कोई टेस्ट फेल नहीं हुआ: ${report.passed} पास, ${report.skipped} स्किप। मैंने टेस्ट नहीं चलाए, सिर्फ फ़ाइल पढ़ी है।`
      : `No tests failed in the results file: ${report.passed} passed, ${report.skipped} skipped. I did not run tests; I only read the file.`;
  }
  const named = report.failures.slice(0, FAILURES_SPOKEN);
  const more = bad - named.length;
  if (language === 'hi') {
    const list = named
      .map((c) => `${c.name}${c.message ? ` — ${c.message}` : ''}`)
      .join('; ');
    return `${bad} टेस्ट फेल या एरर हुए: ${list}${more > 0 ? `; और ${more} और` : ''}। मैंने टेस्ट नहीं चलाए, सिर्फ रिज़ल्ट फ़ाइल पढ़ी है।`;
  }
  const list = named
    .map(
      (c) =>
        `${c.name}${c.status === 'error' ? ' (error)' : ''}${c.message ? ` — ${c.message}` : ''}`,
    )
    .join('; ');
  return `${bad} ${bad === 1 ? 'test' : 'tests'} failed or errored: ${list}${more > 0 ? `; and ${more} more` : ''}. I did not run tests; I only read the results file.`;
}

export function formatSlowestTests(
  report: TestResultsReport,
  language: TestResultsLanguage = 'en',
): string {
  if (report.slowest.length === 0) {
    return language === 'hi'
      ? 'रिज़ल्ट फ़ाइल में किसी टेस्ट का समय नहीं दिया है, इसलिए सबसे धीमे टेस्ट नहीं बता सकता। मैंने टेस्ट नहीं चलाए, सिर्फ फ़ाइल पढ़ी है।'
      : 'The results file records no test durations, so I cannot name the slowest tests. I did not run tests; I only read the file.';
  }
  const named = report.slowest.slice(0, SLOWEST_SPOKEN);
  const list = named
    .map((c) => `${c.name} (${spokenSeconds(c.durationSeconds ?? 0)})`)
    .join(', ');
  return language === 'hi'
    ? `सबसे धीमे टेस्ट: ${list}। मैंने टेस्ट नहीं चलाए, सिर्फ रिज़ल्ट फ़ाइल पढ़ी है।`
    : `Slowest tests: ${list}. I did not run tests; I only read the results file.`;
}

export function formatNoTestResultsFile(
  searched: readonly string[],
  language: TestResultsLanguage = 'en',
): string {
  const places = searched.join(', ');
  return language === 'hi'
    ? `कोई टेस्ट रिज़ल्ट फ़ाइल नहीं मिली। मैंने workspace में ये जगहें देखीं: ${places}। मैं टेस्ट नहीं चलाता, सिर्फ पहले से बनी रिज़ल्ट फ़ाइल पढ़ता हूँ — अपने टेस्ट टूल से JUnit XML या JSON रिज़ल्ट बनाकर फिर पूछिए।`
    : `I found no test results file. I looked in the workspace for: ${places}. I never run tests; I only read a results file that already exists — produce JUnit XML or JSON results with your test tool, then ask again.`;
}

export function formatMalformedTestResultsFile(
  fileName: string,
  reason: 'malformed' | 'unknown-shape' | 'too-large',
  language: TestResultsLanguage = 'en',
): string {
  const name = cap(baseName(fileName), 60);
  if (language === 'hi') {
    if (reason === 'unknown-shape') {
      return `${name} मिली, लेकिन उसका JSON आकार मैं नहीं पहचानता — यह vitest/jest जैसा रिज़ल्ट नहीं लगता। मैं अंदाज़ा नहीं लगाऊँगा; JUnit XML या vitest/jest JSON रिज़ल्ट बनाकर फिर पूछिए।`;
    }
    if (reason === 'too-large') {
      return `${name} मिली, लेकिन वह 1 MB से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा। छोटी रिज़ल्ट फ़ाइल बनाकर फिर पूछिए।`;
    }
    return `${name} मिली, लेकिन मैं उसे पढ़ नहीं पाया; वह खराब या अधूरी लगती है। रिज़ल्ट फिर से बनाकर पूछिए।`;
  }
  if (reason === 'unknown-shape') {
    return `I found ${name}, but I do not recognize its JSON shape; it does not look like vitest/jest results or a simple list of tests. I will not guess — produce JUnit XML or vitest/jest JSON results and ask again.`;
  }
  if (reason === 'too-large') {
    return `I found ${name}, but it is larger than 1 MB, so I did not read it. Produce a smaller results file and ask again.`;
  }
  return `I found ${name}, but I could not read it; it looks malformed or incomplete. Regenerate the results file and ask again.`;
}
