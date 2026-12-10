/**
  * Structured test readback — pure TypeScript, no VS Code dependency.
  *
  * Parses test-runner output (jest / mocha / npm-style pass-fail lines)
  * captured from the terminal into a spoken summary: how many passed and
  * failed, which tests failed, and the first failure reason per test.
  * This is structured parsing, NOT a raw terminal dump — the user asks
  * "which tests failed and why?" and hears an answer, not a log.
  *
  * Recognised shapes:
  * - jest: `FAIL path/to/file.test.ts`, `✓ name`, `✕ name`, `○ name`,
  *   `● suite › name` failure headers, `Tests: 2 failed, 3 passed, 5 total`
  * - mocha: `✔ name` / `✗ name`, `  5 passing`, `  2 failing`, `  1 pending`,
  *   numbered failure blocks `1) name:` followed by an error line
  * - assertion reasons: `Expected: …`, `Received: …`, `Error: …`,
  *   `AssertionError: …`, and `file:line:col` locations from `at … (...)`
  */

export interface TestFailure {
  /** Test name, as printed by the runner. */
  name: string;
  /** Test file, when a FAIL line (jest) or a stack frame gave one. */
  file?: string;
  /** 1-based line of the failure, when a stack frame gave one. */
  line?: number;
  /** First assertion / error line after the failure marker, if any. */
  reason?: string;
}

export interface TestRunSummary {
  passed: number;
  failed: number;
  skipped: number;
  /** Total tests, when the runner printed one (0 when it did not). */
  total: number;
  /** Failing tests, in the order the runner reported them (max 10). */
  failures: TestFailure[];
  /** Files with failing suites (jest FAIL lines). */
  suitesFailed: string[];
  /** True when at least one test-runner line was recognised. */
  detected: boolean;
}

const MAX_FAILURES = 10;

/** `Tests: 2 failed, 3 passed, 5 total` (jest summary line). */
const JEST_SUMMARY =
  /tests:\s*(?:(\d+)\s+failed,?\s*)?(?:(\d+)\s+passed,?\s*)?(?:(\d+)\s+total)?/i;
/** `  5 passing (12ms)` / `  2 failing` / `  1 pending` (mocha). */
const MOCHA_COUNT = /^\s*(\d+)\s+(passing|failing|pending)\b/;
/** `FAIL src/foo.test.ts` (jest suite line). */
const JEST_FAIL_FILE = /^\s*FAIL\s+(\S+)/;
/** `PASS src/foo.test.ts` (jest suite line — resets the current file). */
const JEST_PASS_FILE = /^\s*PASS\s+(\S+)/;
/** `  ✓ name` / `  ✕ name` / `  ○ name` (jest per-test markers). */
const JEST_TEST =
  /^\s*[✓✕○✔✗]\s+(.+?)(?:\s+\(\d+\s*m?s\))?\s*$/;
/** `  ● suite › name` (jest failure header). */
const JEST_FAILURE_HEADER = /^\s*●\s+(.+?)\s*$/;
/** `  1) test name:` (mocha numbered failure block). */
const MOCHA_FAILURE_BLOCK = /^\s*\d+\)\s+(.+?):\s*$/;
/** `  ✔ name` / `  ✗ name` (mocha per-test markers). */
const MOCHA_TEST = /^\s*[✔✗✓✕-]\s+(.+?)\s*$/;
/** `at … (path:line:col)` or `at path:line:col` (stack frame). */
const STACK_LOCATION = /\(?([^\s():'"]+\.[a-z]+):(\d+)(?::\d+)?\)?/i;
/** A line that reads like an assertion / error reason. */
const REASON_LINE =
  /^(expected|received|error|assertionerror|typeerror|referenceerror|to be|to equal|to throw|expected value|actual value|want|got|missing|failed|should)/i;

function cleanName(raw: string): string {
  return raw
    .replace(/\s+\(\d+\s*m?s\)\s*$/, '')
    .replace(/\s+$/, '')
    .trim();
}

/** Parse captured terminal lines into a structured test summary. */
export function parseTestOutput(lines: string[]): TestRunSummary {
  const summary: TestRunSummary = {
    passed: 0,
    failed: 0,
    skipped: 0,
    total: 0,
    failures: [],
    suitesFailed: [],
    detected: false,
  };
  let currentFile: string | undefined;
  /** The failure currently collecting a reason / location. */
  let openFailure: TestFailure | undefined;
  /** Tallied markers, used only when no summary line gave counts. */
  let talliedPassed = 0;
  let talliedFailed = 0;
  let talliedSkipped = 0;
  let sawSummaryCounts = false;

  const addFailure = (name: string): TestFailure => {
    const failure: TestFailure = { name: cleanName(name) };
    if (currentFile) {
      failure.file = currentFile;
    }
    if (summary.failures.length < MAX_FAILURES) {
      summary.failures.push(failure);
    }
    openFailure = failure;
    return failure;
  };

  /**
    * Runners report the same failure twice — a per-test marker (`✕
    * name`) and a detail block (`● suite › name`, `1) suite name:`) —
    * with the detail name carrying a suite prefix the marker lacks.
    * Match on either exact equality or one name ending with the other.
    */
  const findFailure = (name: string): TestFailure | undefined =>
    summary.failures.find(
      (f) =>
        f.name === name ||
        name.endsWith(f.name) ||
        f.name.endsWith(name),
    );

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      continue;
    }

    const jestSummary = line.match(JEST_SUMMARY);
    if (jestSummary && /tests:/i.test(line)) {
      summary.detected = true;
      sawSummaryCounts = true;
      summary.failed = jestSummary[1] ? parseInt(jestSummary[1], 10) : 0;
      summary.passed = jestSummary[2] ? parseInt(jestSummary[2], 10) : 0;
      summary.total = jestSummary[3]
        ? parseInt(jestSummary[3], 10)
        : summary.failed + summary.passed;
      openFailure = undefined;
      continue;
    }

    const mochaCount = line.match(MOCHA_COUNT);
    if (mochaCount) {
      summary.detected = true;
      sawSummaryCounts = true;
      const n = parseInt(mochaCount[1], 10);
      if (mochaCount[2] === 'passing') {
        summary.passed = n;
      } else if (mochaCount[2] === 'failing') {
        summary.failed = n;
      } else {
        summary.skipped = n;
      }
      openFailure = undefined;
      continue;
    }

    const failFile = line.match(JEST_FAIL_FILE);
    if (failFile) {
      summary.detected = true;
      currentFile = failFile[1];
      if (!summary.suitesFailed.includes(currentFile)) {
        summary.suitesFailed.push(currentFile);
      }
      openFailure = undefined;
      continue;
    }
    const passFile = line.match(JEST_PASS_FILE);
    if (passFile) {
      summary.detected = true;
      currentFile = passFile[1];
      openFailure = undefined;
      continue;
    }

    const mochaBlock = line.match(MOCHA_FAILURE_BLOCK);
    if (mochaBlock) {
      summary.detected = true;
      const name = cleanName(mochaBlock[1]);
      const existing = findFailure(name);
      if (existing) {
        // The ✗ marker already tallied this failure; the block adds
        // the fuller name and the reason lines that follow it.
        existing.name = name;
        openFailure = existing;
      } else {
        talliedFailed += 1;
        addFailure(name);
      }
      continue;
    }

    const jestHeader = line.match(JEST_FAILURE_HEADER);
    if (jestHeader) {
      summary.detected = true;
      // Jest prints the same failure twice (● header + ✕ line); only
      // record the header when no ✕ line already opened this failure.
      // The header carries a `suite › ` prefix the ✕ line does not.
      const name = cleanName(jestHeader[1]).split('›').pop()!.trim();
      const already = findFailure(name);
      if (!already) {
        talliedFailed += 1;
        addFailure(name);
      } else {
        openFailure = already;
      }
      continue;
    }

    const jestTest = line.match(JEST_TEST);
    if (jestTest) {
      summary.detected = true;
      const marker = line.trim()[0];
      const name = cleanName(jestTest[1]);
      if (marker === '✕' || marker === '✗') {
        talliedFailed += 1;
        // A ● header may already have opened this failure (with a
        // `suite › ` prefix on its name).
        const existing = findFailure(name);
        openFailure = existing ?? addFailure(name);
      } else if (marker === '○') {
        talliedSkipped += 1;
        openFailure = undefined;
      } else {
        talliedPassed += 1;
        openFailure = undefined;
      }
      continue;
    }

    // A mocha per-test marker that is not a jest marker line. Jest
    // markers were already handled above; mocha uses ✔ / ✗ and `-`
    // for pending, with no summary-line file context.
    const mochaTest = line.match(MOCHA_TEST);
    if (mochaTest && /^[✔✗-]/.test(line.trim())) {
      summary.detected = true;
      const marker = line.trim()[0];
      if (marker === '✗') {
        talliedFailed += 1;
        const name = cleanName(mochaTest[1]);
        openFailure = findFailure(name) ?? addFailure(name);
      } else if (marker === '-') {
        talliedSkipped += 1;
        openFailure = undefined;
      } else {
        talliedPassed += 1;
        openFailure = undefined;
      }
      continue;
    }

    // Inside a failure: first reason-looking line wins; a stack frame
    // gives the file:line. Anything else is ignored.
    if (openFailure) {
      const loc = line.match(STACK_LOCATION);
      if (loc && openFailure.line === undefined) {
        openFailure.line = parseInt(loc[2], 10);
        if (!openFailure.file) {
          openFailure.file = loc[1];
        }
        continue;
      }
      if (!openFailure.reason && REASON_LINE.test(line.trim())) {
        openFailure.reason = line.trim().slice(0, 200);
        continue;
      }
    }
  }

  if (!sawSummaryCounts) {
    summary.passed = talliedPassed;
    summary.failed = talliedFailed;
    summary.skipped = talliedSkipped;
  }
  // Mocha prints counts but no total; jest prints a total. Derive it
  // whenever the runner did not give one.
  if (summary.total === 0) {
    summary.total = summary.passed + summary.failed + summary.skipped;
  }
  // The summary line is authoritative for counts; the tallied failures
  // list is authoritative for names. If the runner reported failures
  // but no failure line was captured, say so via the count alone.
  return summary;
}

/** Spoken form of a parsed test run. */
export function formatTestSummary(summary: TestRunSummary): string {
  if (!summary.detected) {
    return 'I could not find any test results in the terminal output. Run the tests first, then ask again.';
  }
  const total = summary.total || summary.passed + summary.failed + summary.skipped;
  const parts = [`${summary.failed} failed`, `${summary.passed} passed`];
  if (summary.skipped > 0) {
    parts.push(`${summary.skipped} skipped`);
  }
  let out = `${parts.join(', ')}, ${total} total.`;
  if (summary.failed === 0) {
    return `${out} All tests passed.`;
  }
  const named = summary.failures.slice(0, 5).map((f) => {
    const where = f.file
      ? ` in ${f.file.split(/[\\/]/).pop()}${f.line ? ` line ${f.line}` : ''}`
      : '';
    const why = f.reason ? ` — ${f.reason}` : '';
    return `${f.name}${where}${why}`;
  });
  if (named.length > 0) {
    out += ` Failed: ${named.join('; ')}.`;
  } else if (summary.suitesFailed.length > 0) {
    out += ` Failing suites: ${summary.suitesFailed.map((f) => f.split(/[\\/]/).pop()).join(', ')}.`;
  }
  const extra = summary.failures.length - named.length;
  if (extra > 0) {
    out += ` And ${extra} more.`;
  }
  return out;
}
