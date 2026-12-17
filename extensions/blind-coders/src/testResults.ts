/**
  * Structured test readback — pure TypeScript, no VS Code dependency.
  *
  * Parses test-runner output (jest / mocha / npm-style pass-fail lines,
  * pytest, go test, cargo test) captured from the terminal into a spoken
  * summary: how many passed and failed, which tests failed, and the first
  * failure reason per test. This is structured parsing, NOT a raw
  * terminal dump — the user asks "which tests failed and why?" and hears
  * an answer, not a log.
  *
  * Recognised shapes:
  * - jest: `FAIL path/to/file.test.ts`, `✓ name`, `✕ name`, `○ name`,
  *   `● suite › name` failure headers, `Tests: 2 failed, 3 passed, 5 total`
  * - mocha: `✔ name` / `✗ name`, `  5 passing`, `  2 failing`, `  1 pending`,
  *   numbered failure blocks `1) name:` followed by an error line
  * - pytest: `file.py::test_name PASSED|FAILED|SKIPPED` (`-v`), progress
  *   lines `file.py .F. [100%]`, `_____ test_name _____` failure sections,
  *   `file.py:12: AssertionError: …` / `E   assert …` detail lines,
  *   `FAILED file.py::test_name - reason` short-summary lines, and the
  *   `===== 1 failed, 2 passed in 0.42s =====` summary line
  * - go test: `--- PASS|FAIL|SKIP: TestName (0.00s)`,
  *   `file_test.go:12: message` detail lines, `ok` / `FAIL` package lines
  * - cargo test: `test path::name ... ok|FAILED|ignored`,
  *   `---- path::name stdout ----` detail blocks,
  *   `thread '…' panicked at src/file.rs:12:5:` plus the assertion line,
  *   `test result: FAILED. 1 passed; 1 failed; 0 ignored; …`
  *
  * Counts: a runner summary line (`Tests: …`, pytest `=== … ===`,
  * cargo `test result: …`) is authoritative when present; otherwise the
  * per-test markers are tallied. Exception: `go test` without `-v`
  * prints no per-test PASS lines, so passing tests are invisible and the
  * spoken passed count only covers tests the runner actually reported —
  * run `go test -v` for full counts.
  */

import { stripAnsi } from './terminal';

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
const JEST_SUMMARY = /^\s*tests:?\s+(.+)$/i;
/** One `N failed|passed|skipped|todo|total` pair in a jest summary. */
const JEST_SUMMARY_PART =
  /(\d+)\s+(failed|passed|skipped|todo|total)\b/gi;
/** `  5 passing (12ms)` / `  2 failing` / `  1 pending` (mocha). */
const MOCHA_COUNT = /^\s*(\d+)\s+(passing|failing|pending)\b/;
/** `FAIL src/foo.test.ts` (jest suite line). */
const JEST_FAIL_FILE = /^\s*FAIL\s+(\S+)/;
/** `PASS src/foo.test.ts` (jest suite line — resets the current file). */
const JEST_PASS_FILE = /^\s*PASS\s+(\S+)/;
/** `  ✓ name` / `  ✕ name` / `  ○ name` (jest per-test markers). */
const JEST_TEST =
  /^\s*[✓✕○✔✗×✎↓]\s+(.+?)(?:\s+\(\d+\s*m?s\))?\s*$/;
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
  /^(expected|received|error|assertionerror|assertion|typeerror|referenceerror|to be|to equal|to throw|expected value|actual value|want|got|missing|failed|should|panicked)/i;
/** `===== 1 failed, 2 passed, 1 skipped in 0.42s =====` (pytest summary). */
const PYTEST_SUMMARY = /^=+\s*(.+?)\s*=+$/;
/** One `N failed|passed|skipped|error(s)|deselected|xfailed|xpassed` pair. */
const PYTEST_SUMMARY_PART = /(\d+)\s+(failed|passed|skipped|errors?|deselected|xfailed|xpassed)\b/gi;
/** `test_auth.py::test_name PASSED|FAILED|SKIPPED|ERROR|XFAIL|XPASS` (pytest -v). */
const PYTEST_TEST =
  /^(\S+?\.py)::(\S+?)\s+(PASSED|FAILED|SKIPPED|ERROR|XFAIL|XPASS)\b/;
/** `test_auth.py .F. [100%]` (pytest default progress line). */
const PYTEST_PROGRESS = /^(\S+?\.py)\s+([.FsExX]+)\s+\[\s*\d+%\]/;
/** `FAILED test_auth.py::test_name - assert False` (pytest short summary). */
const PYTEST_SHORT_SUMMARY =
  /^(FAILED|ERROR)\s+(\S+?\.py)::(\S+?)(?:\s+-\s+(.+))?$/;
/** `_____ test_name _____` (pytest FAILURES section header). */
const PYTEST_FAILURE_HEADER = /^_+\s*(.+?)\s*_+$/;
/** `E       assert False` (pytest assertion detail line). */
const PYTEST_ASSERT_LINE = /^E\s+(.+)$/;
/** `file.py:12: message` / `file_test.go:12: message` (detail line with reason). */
const FILE_LINE_MESSAGE = /^\s*([^\s:]+\.[a-z]+):(\d+):\s*(.+)$/i;
/** `--- PASS|FAIL|SKIP: TestName (0.00s)` (go test, also indented subtests). */
const GO_TEST = /^\s*---\s+(PASS|FAIL|SKIP):\s+(\S+)(?:\s+\(.*\))?\s*$/;
/** `ok  \tpkg\t0.045s` / `FAIL\tpkg\t0.123s` / `?  \tpkg [no test files]` (go test). */
const GO_PACKAGE = /^(ok|FAIL|\?)\s+(\S+)(?:\s+[\d.]+s|\s+\[no test files\])?\s*$/;
/** `test path::name ... ok|FAILED|ignored` (cargo test). */
const CARGO_TEST = /^test\s+(.+?)\s+\.\.\.\s+(ok|FAILED|ignored)\b/;
/** `---- path::name stdout ----` (cargo test failure detail block). */
const CARGO_FAILURE_HEADER = /^----\s+(\S+)\s+stdout\s+----$/;
/** `test result: FAILED. 1 passed; 1 failed; 0 ignored; …` (cargo test). */
const CARGO_RESULT = /^test result:\s+(ok|FAILED|failed)\.\s*(.+)$/;
/** One `N passed|failed|ignored` pair inside a cargo `test result:` line. */
const CARGO_RESULT_PART = /(\d+)\s+(passed|failed|ignored|measured)\b/gi;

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
  /** Cargo prints one `test result:` line per test target; accumulate them. */
  let sawCargoResult = false;
  /** Cargo benchmarks: in the total, but neither passed nor skipped. */
  let cargoMeasured = 0;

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
  // Failures a per-test marker already claimed. A second marker with the
  // same name is a second failing test (two suites, same test name),
  // not the detail block of the first — detail blocks reuse any match,
  // markers only reuse an unclaimed one.
  const markerClaimed = new Set<TestFailure>();
  const detailClaimed = new Set<TestFailure>();
  const findFailure = (
    name: string,
    exclude?: Set<TestFailure>,
  ): TestFailure | undefined => {
    // Boundary-aware suffix match: `suite › login` matches `login`,
    // but `user login` does not — it is a different test.
    const boundary = (longer: string, shorter: string): boolean =>
      longer === shorter ||
      longer.endsWith(` ${shorter}`) ||
      longer.endsWith(`› ${shorter}`) ||
      longer.endsWith(`::${shorter}`);
    return summary.failures
      .filter(
        (f) =>
          !exclude?.has(f) &&
          (boundary(name, f.name) || boundary(f.name, name)),
      )
      .sort((a, b) => b.name.length - a.name.length)[0];
  };

  for (const rawLine of lines) {
    const line = stripAnsi(rawLine).trimEnd();
    if (!line.trim()) {
      continue;
    }

    // Jest `Tests: 1 failed, 1 skipped, 2 passed, 4 total` (any order,
    // skipped/todo included) and vitest `Tests 1 failed | 3 passed (4)`.
    const jestSummary = line.match(JEST_SUMMARY);
    if (jestSummary) {
      const parts = [...jestSummary[1].matchAll(JEST_SUMMARY_PART)];
      const parenTotal = jestSummary[1].match(/\((\d+)\)\s*$/);
      if (parts.length > 0) {
        summary.detected = true;
        sawSummaryCounts = true;
        let passed = 0;
        let failed = 0;
        let skipped = 0;
        let total = 0;
        for (const [, n, kind] of parts) {
          const count = parseInt(n, 10);
          if (kind.toLowerCase() === 'failed') {
            failed = count;
          } else if (kind.toLowerCase() === 'passed') {
            passed = count;
          } else if (kind.toLowerCase() === 'total') {
            total = count;
          } else {
            skipped += count;
          }
        }
        summary.passed = passed;
        summary.failed = failed;
        summary.skipped = skipped;
        summary.total =
          total || (parenTotal ? parseInt(parenTotal[1], 10) : 0);
        openFailure = undefined;
        continue;
      }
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

    // Pytest summary: `===== 1 failed, 2 passed in 0.42s =====`. Other
    // `=== … ===` banners (session start, FAILURES, short test summary
    // info) carry no counts and fall through.
    const pytestSummary = line.match(PYTEST_SUMMARY);
    if (pytestSummary) {
      const parts = [...pytestSummary[1].matchAll(PYTEST_SUMMARY_PART)];
      if (parts.length > 0) {
        summary.detected = true;
        sawSummaryCounts = true;
        // Accumulate within this line (`1 failed, 1 error` is 2 failed),
        // then assign: a repeated summary replaces, never doubles.
        let passed = 0;
        let failed = 0;
        let skipped = 0;
        for (const [, n, kind] of parts) {
          const count = parseInt(n, 10);
          if (kind === 'failed' || kind === 'error' || kind === 'errors') {
            failed += count;
          } else if (kind === 'passed') {
            passed = count;
          } else {
            skipped += count;
          }
        }
        summary.passed = passed;
        summary.failed = failed;
        summary.skipped = skipped;
        openFailure = undefined;
        continue;
      }
      if (/no tests ran/i.test(pytestSummary[1])) {
        summary.detected = true;
        sawSummaryCounts = true;
        summary.passed = 0;
        summary.failed = 0;
        summary.skipped = 0;
        summary.total = 0;
        openFailure = undefined;
        continue;
      }
    }

    // Cargo `test result:` line. One per test target, so accumulate
    // across lines instead of replacing.
    const cargoResult = line.match(CARGO_RESULT);
    if (cargoResult) {
      const parts = [...cargoResult[2].matchAll(CARGO_RESULT_PART)];
      if (parts.length > 0) {
        summary.detected = true;
        sawSummaryCounts = true;
        if (!sawCargoResult) {
          sawCargoResult = true;
          summary.passed = 0;
          summary.failed = 0;
          summary.skipped = 0;
        }
        for (const [, n, kind] of parts) {
          const count = parseInt(n, 10);
          if (kind === 'passed') {
            summary.passed += count;
          } else if (kind === 'failed') {
            summary.failed += count;
          } else if (kind === 'ignored') {
            summary.skipped += count;
          } else {
            // Benchmarks (`measured`) ran but neither passed nor failed;
            // they belong in the total, not in "skipped".
            cargoMeasured += count;
          }
        }
        openFailure = undefined;
        continue;
      }
    }

    // Go package lines: `ok  \tpkg\t0.045s`, `FAIL\tpkg\t0.123s`,
    // `?  \tpkg [no test files]`. A tab, a duration, or the no-test-files
    // marker distinguishes them from ordinary words starting with `ok`.
    // A failing package joins the failing suites; the package path is
    // not a test file, so it never becomes the current file. Checked
    // before the jest FAIL line, which would otherwise claim `FAIL\tpkg`.
    const goPackage = line.match(GO_PACKAGE);
    if (
      goPackage &&
      (line.includes('\t') ||
        /[\d.]+s\s*$/.test(line) ||
        line.includes('[no test files]'))
    ) {
      summary.detected = true;
      if (goPackage[1] === 'FAIL' && !summary.suitesFailed.includes(goPackage[2])) {
        summary.suitesFailed.push(goPackage[2]);
      }
      openFailure = undefined;
      continue;
    }
    // Bare `FAIL` (go test prints one after a failing package's detail).
    if (line.trim() === 'FAIL') {
      summary.detected = true;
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

    // Pytest short test summary info: `FAILED file.py::test_name - reason`.
    // The FAILURES section usually already opened this failure; the line
    // then only fills in a missing reason. Otherwise it creates it.
    const pytestShort = line.match(PYTEST_SHORT_SUMMARY);
    if (pytestShort) {
      summary.detected = true;
      const name = pytestShort[3];
      const existing = findFailure(name);
      if (existing) {
        if (!existing.file) {
          existing.file = pytestShort[2];
        }
        if (!existing.reason && pytestShort[4]) {
          existing.reason = pytestShort[4].trim().slice(0, 200);
        }
        openFailure = existing;
      } else {
        talliedFailed += 1;
        const failure = addFailure(name);
        failure.file = pytestShort[2];
        if (pytestShort[4]) {
          failure.reason = pytestShort[4].trim().slice(0, 200);
        }
      }
      continue;
    }

    // Pytest verbose per-test line: `file.py::test_name PASSED|FAILED|…`.
    const pytestTest = line.match(PYTEST_TEST);
    if (pytestTest) {
      summary.detected = true;
      const name = pytestTest[2];
      const outcome = pytestTest[3];
      if (outcome === 'FAILED' || outcome === 'ERROR') {
        talliedFailed += 1;
        const existing = findFailure(name, markerClaimed);
        if (existing) {
          if (!existing.file) {
            existing.file = pytestTest[1];
          }
          markerClaimed.add(existing);
          openFailure = existing;
        } else {
          const failure = addFailure(name);
          failure.file = pytestTest[1];
          markerClaimed.add(failure);
        }
      } else if (outcome === 'SKIPPED' || outcome === 'XFAIL') {
        // XFAIL is a test expected to fail — it did not pass, and it
        // does not fail the run, so it reads as skipped.
        talliedSkipped += 1;
        openFailure = undefined;
      } else {
        talliedPassed += 1;
        openFailure = undefined;
      }
      continue;
    }

    // Pytest default progress line: `file.py .F. [100%]`. Counts only —
    // names come from the FAILURES section and the short summary below.
    const pytestProgress = line.match(PYTEST_PROGRESS);
    if (pytestProgress) {
      summary.detected = true;
      for (const ch of pytestProgress[2]) {
        if (ch === '.') {
          talliedPassed += 1;
        } else if (ch === 'F' || ch === 'E') {
          talliedFailed += 1;
        } else if (ch === 's' || ch === 'x') {
          talliedSkipped += 1;
        } else if (ch === 'X') {
          talliedPassed += 1;
        }
      }
      continue;
    }

    // Pytest FAILURES section header: `_____ test_name _____` (or
    // `_____ file.py::test_name _____`). The `test … FAILED` line or the
    // progress line may already have tallied this failure, so the header
    // never tallies — it only creates the failure so the detail lines
    // that follow have somewhere to attach. (The end-of-parse reconcile
    // lifts the failed count to at least the named failures, which covers
    // output truncated to just this section.)
    const pytestHeader = line.match(PYTEST_FAILURE_HEADER);
    if (pytestHeader) {
      summary.detected = true;
      const raw = pytestHeader[1].trim();
      const bare = raw.replace(/^ERROR at (?:setup|teardown) of /, '');
      const name = bare.includes('::') ? bare.split('::').pop()! : bare;
      const existing = findFailure(name);
      if (existing) {
        openFailure = existing;
      } else {
        const failure = addFailure(name);
        if (bare.includes('::')) {
          failure.file = bare.split('::')[0];
        }
        openFailure = failure;
      }
      continue;
    }

    // Go test per-test line: `--- PASS|FAIL|SKIP: TestName (0.00s)`.
    const goTest = line.match(GO_TEST);
    if (goTest) {
      summary.detected = true;
      const name = goTest[2];
      if (goTest[1] === 'FAIL') {
        talliedFailed += 1;
        const existing = findFailure(name, markerClaimed);
        openFailure = existing ?? addFailure(name);
        markerClaimed.add(openFailure);
      } else if (goTest[1] === 'SKIP') {
        talliedSkipped += 1;
        openFailure = undefined;
      } else {
        talliedPassed += 1;
        openFailure = undefined;
      }
      continue;
    }

    // Cargo per-test line: `test path::name ... ok|FAILED|ignored`.
    const cargoTest = line.match(CARGO_TEST);
    if (cargoTest) {
      summary.detected = true;
      const name = cargoTest[1];
      if (cargoTest[2] === 'FAILED') {
        talliedFailed += 1;
        const existing = findFailure(name, markerClaimed);
        openFailure = existing ?? addFailure(name);
        markerClaimed.add(openFailure);
      } else if (cargoTest[2] === 'ignored') {
        talliedSkipped += 1;
        openFailure = undefined;
      } else {
        talliedPassed += 1;
        openFailure = undefined;
      }
      continue;
    }

    // Cargo failure detail block: `---- path::name stdout ----`. The
    // `test … FAILED` line usually already tallied this failure, so the
    // header never tallies — it only opens the failure for the panic and
    // assertion lines that follow (end-of-parse reconcile covers output
    // truncated to just this block).
    const cargoHeader = line.match(CARGO_FAILURE_HEADER);
    if (cargoHeader) {
      summary.detected = true;
      const name = cargoHeader[1];
      const existing = findFailure(name);
      openFailure = existing ?? addFailure(name);
      continue;
    }

    const mochaBlock = line.match(MOCHA_FAILURE_BLOCK);
    if (mochaBlock) {
      summary.detected = true;
      const name = cleanName(mochaBlock[1]);
      const existing = findFailure(name, detailClaimed);
      if (existing) {
        // The ✗ marker already tallied this failure; the block adds
        // the fuller name and the reason lines that follow it.
        existing.name = name;
        detailClaimed.add(existing);
        openFailure = existing;
      } else {
        talliedFailed += 1;
        detailClaimed.add(addFailure(name));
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
      if (name === 'Console') {
        // `● Console` heads captured console output, not a failure.
        openFailure = undefined;
        continue;
      }
      const already = findFailure(name, detailClaimed);
      if (!already) {
        talliedFailed += 1;
        detailClaimed.add(addFailure(name));
      } else {
        detailClaimed.add(already);
        openFailure = already;
      }
      continue;
    }

    const jestTest = line.match(JEST_TEST);
    if (jestTest) {
      summary.detected = true;
      const marker = line.trim()[0];
      const name = cleanName(jestTest[1]);
      if (marker === '✕' || marker === '✗' || marker === '×') {
        // A ● header may already have opened this failure (with a
        // `suite › ` prefix on its name); only tally a newly seen one,
        // so the same failure is not counted twice without a summary
        // line. A second identical marker is a second failure.
        const existing = findFailure(name, markerClaimed);
        if (!existing) {
          talliedFailed += 1;
        }
        openFailure = existing ?? addFailure(name);
        markerClaimed.add(openFailure);
      } else if (marker === '○' || marker === '✎' || marker === '↓') {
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
        const name = cleanName(mochaTest[1]);
        // A numbered failure block may already have opened this failure;
        // only tally a newly seen one.
        const existing = findFailure(name, markerClaimed);
        if (!existing) {
          talliedFailed += 1;
        }
        openFailure = existing ?? addFailure(name);
        markerClaimed.add(openFailure);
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
      // `file:line: message` (pytest `test_x.py:12: AssertionError: …`,
      // go `auth_test.go:12: expected false, got true`): the message
      // after the location IS the reason. A bare `file:line:col` (digits
      // only after the second colon) is a location, not a reason.
      const fileLineMsg = line.match(FILE_LINE_MESSAGE);
      if (fileLineMsg && !/^\d+$/.test(fileLineMsg[3].trim())) {
        if (openFailure.line === undefined) {
          openFailure.line = parseInt(fileLineMsg[2], 10);
        }
        if (!openFailure.file) {
          openFailure.file = fileLineMsg[1];
        }
        if (!openFailure.reason) {
          openFailure.reason = fileLineMsg[3].trim().slice(0, 200);
        }
        continue;
      }
      // `E       assert False` (pytest assertion detail line).
      const pytestAssert = line.match(PYTEST_ASSERT_LINE);
      if (pytestAssert && !openFailure.reason) {
        openFailure.reason = pytestAssert[1].trim().slice(0, 200);
        continue;
      }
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
    // A failure named only by a detail header (pytest `_____ … _____`,
    // cargo `---- … stdout ----`) was tallied by its marker line or not
    // at all when output was truncated; the failed count is at least the
    // number of named failures.
    summary.failed = Math.max(talliedFailed, summary.failures.length);
    summary.skipped = talliedSkipped;
  }
  // Mocha prints counts but no total; jest prints a total. Derive it
  // whenever the runner did not give one.
  summary.total = Math.max(
    summary.total,
    summary.passed + summary.failed + summary.skipped + cargoMeasured,
  );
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
  if (total === 0) {
    return 'No tests ran. Check the test command and try again.';
  }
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
  // Failures are capped for speech, but the count spoken must be the
  // runner's failed count, not just the named ones we kept.
  const extra = Math.max(summary.failed, summary.failures.length) - named.length;
  if (extra > 0) {
    out += ` And ${extra} more.`;
  }
  return out;
}
