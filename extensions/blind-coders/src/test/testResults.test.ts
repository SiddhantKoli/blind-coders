/**
  * Test-results parser unit tests — plain node:test, no VS Code host.
  * Run with: npm run test:unit   (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTestOutput,
  formatTestSummary,
} from '../testResults';

const JEST_OUTPUT = [
  'FAIL src/auth.test.ts',
  '  ● auth › rejects a bad password',
  '    Expected: false',
  '    Received: true',
  '    at Object.<anonymous> (src/auth.test.ts:12:15)',
  '  ✕ rejects a bad password (5 ms)',
  '  ✓ accepts a good password',
  'PASS src/index.test.ts',
  '  ✓ loads the config',
  '  ✓ handles a missing file',
  'Tests:       1 failed, 3 passed, 4 total',
  'Test Suites: 1 failed, 1 passed, 2 total',
];

const MOCHA_OUTPUT = [
  '  login',
  '    ✔ accepts a good password',
  '    ✗ rejects a bad password',
  '    - skips the slow network test',
  '',
  '  1 passing (12ms)',
  '  1 failing',
  '  1 pending',
  '',
  '  1) login rejects a bad password:',
  '     Error: expected false, got true',
  '     at Context.<anonymous> (test/login.test.js:8:10)',
];

test('parseTestOutput reads a jest run: counts, failures, reason, location', () => {
  const summary = parseTestOutput(JEST_OUTPUT);
  assert.equal(summary.detected, true);
  assert.equal(summary.passed, 3);
  assert.equal(summary.failed, 1);
  assert.equal(summary.total, 4);
  assert.deepEqual(summary.suitesFailed, ['src/auth.test.ts']);
  assert.equal(summary.failures.length, 1);
  const failure = summary.failures[0];
  assert.equal(failure.name, 'rejects a bad password');
  assert.equal(failure.file, 'src/auth.test.ts');
  assert.equal(failure.line, 12);
  assert.equal(failure.reason, 'Expected: false');
});

test('parseTestOutput reads a mocha run: counts, failure block, reason', () => {
  const summary = parseTestOutput(MOCHA_OUTPUT);
  assert.equal(summary.detected, true);
  assert.equal(summary.passed, 1);
  assert.equal(summary.failed, 1);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.total, 3);
  assert.equal(summary.failures.length, 1);
  const failure = summary.failures[0];
  assert.equal(failure.name, 'login rejects a bad password');
  assert.equal(failure.reason, 'Error: expected false, got true');
  assert.equal(failure.line, 8);
});

test('parseTestOutput tallies markers when no summary line is printed', () => {
  const summary = parseTestOutput([
    '  ✓ one',
    '  ✕ two',
    '  ○ three',
  ]);
  assert.equal(summary.detected, true);
  assert.equal(summary.passed, 1);
  assert.equal(summary.failed, 1);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.total, 3);
  assert.equal(summary.failures[0].name, 'two');
});

test('parseTestOutput reports nothing detected for plain terminal output', () => {
  const summary = parseTestOutput([
    '$ npm run build',
    'Compiled successfully.',
  ]);
  assert.equal(summary.detected, false);
  assert.equal(summary.failures.length, 0);
});

test('formatTestSummary speaks counts, failures and reasons', () => {
  const spoken = formatTestSummary(parseTestOutput(JEST_OUTPUT));
  assert.match(spoken, /1 failed, 3 passed, 4 total/);
  assert.match(spoken, /rejects a bad password/);
  assert.match(spoken, /auth\.test\.ts line 12/);
  assert.match(spoken, /Expected: false/);
});

test('formatTestSummary says all passed when nothing failed', () => {
  const spoken = formatTestSummary(
    parseTestOutput(['  ✓ one', '  ✓ two', 'Tests: 2 passed, 2 total']),
  );
  assert.match(spoken, /0 failed, 2 passed, 2 total/);
  assert.match(spoken, /All tests passed/);
});

test('formatTestSummary says so when no test output was found', () => {
  const spoken = formatTestSummary(
    parseTestOutput(['Compiled successfully.']),
  );
  assert.match(spoken, /could not find any test results/);
});

const PYTEST_VERBOSE_OUTPUT = [
  'test_auth.py::test_rejects_bad_password FAILED                               [ 33%]',
  'test_auth.py::test_accepts_good_password PASSED                              [ 66%]',
  'test_auth.py::test_slow SKIPPED                                              [100%]',
  '===== 1 failed, 1 passed, 1 skipped in 0.10s =====',
];

test('parseTestOutput reads a pytest -v run: per-test lines and summary', () => {
  const summary = parseTestOutput(PYTEST_VERBOSE_OUTPUT);
  assert.equal(summary.detected, true);
  assert.equal(summary.passed, 1);
  assert.equal(summary.failed, 1);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.total, 3);
  assert.equal(summary.failures.length, 1);
  assert.equal(summary.failures[0].name, 'test_rejects_bad_password');
  assert.equal(summary.failures[0].file, 'test_auth.py');
});

const PYTEST_OUTPUT = [
  '============================= test session starts ==============================',
  'platform linux -- Python 3.12.0, pytest-8.3.0',
  'collected 3 items',
  '',
  'test_auth.py .F.                                                           [100%]',
  '',
  '=================================== FAILURES ===================================',
  '_________________________ test_rejects_bad_password _________________________',
  '',
  '    def test_rejects_bad_password():',
  '>       assert False',
  'E       AssertionError: assert False',
  '',
  'test_auth.py:12: AssertionError',
  '=========================== short test summary info ============================',
  'FAILED test_auth.py::test_rejects_bad_password - AssertionError: assert False',
  '========================= 1 failed, 2 passed in 0.42s =========================',
];

test('parseTestOutput reads a pytest run (default output): counts, failure, reason, location', () => {
  const summary = parseTestOutput(PYTEST_OUTPUT);
  assert.equal(summary.detected, true);
  assert.equal(summary.passed, 2);
  assert.equal(summary.failed, 1);
  assert.equal(summary.total, 3);
  assert.equal(summary.failures.length, 1);
  const failure = summary.failures[0];
  assert.equal(failure.name, 'test_rejects_bad_password');
  assert.equal(failure.file, 'test_auth.py');
  assert.equal(failure.line, 12);
  assert.equal(failure.reason, 'AssertionError: assert False');
});

test('parseTestOutput counts a pytest failure once without a summary line', () => {
  // Truncated output: progress line tallies the failure, the FAILURES
  // header only names it — the two must not add up to 2 failed.
  const summary = parseTestOutput([
    'test_auth.py .F. [100%]',
    '_____ test_rejects_bad_password _____',
    'test_auth.py:12: AssertionError',
  ]);
  assert.equal(summary.detected, true);
  assert.equal(summary.passed, 2);
  assert.equal(summary.failed, 1);
  assert.equal(summary.total, 3);
  assert.equal(summary.failures[0].name, 'test_rejects_bad_password');
  assert.equal(summary.failures[0].line, 12);
});

const GO_OUTPUT = [
  '=== RUN   TestRejectsBadPassword',
  '=== RUN   TestAcceptsGoodPassword',
  '=== RUN   TestSlow',
  '--- PASS: TestAcceptsGoodPassword (0.00s)',
  '--- FAIL: TestRejectsBadPassword (0.00s)',
  '    auth_test.go:12: expected false, got true',
  '--- SKIP: TestSlow (0.00s)',
  'FAIL',
  'FAIL\texample.com/auth\t0.123s',
  'ok  \texample.com/other\t0.045s',
];

test('parseTestOutput reads a go test run: counts, failure, reason, location, package', () => {
  const summary = parseTestOutput(GO_OUTPUT);
  assert.equal(summary.detected, true);
  assert.equal(summary.passed, 1);
  assert.equal(summary.failed, 1);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.total, 3);
  assert.deepEqual(summary.suitesFailed, ['example.com/auth']);
  assert.equal(summary.failures.length, 1);
  const failure = summary.failures[0];
  assert.equal(failure.name, 'TestRejectsBadPassword');
  assert.equal(failure.file, 'auth_test.go');
  assert.equal(failure.line, 12);
  assert.equal(failure.reason, 'expected false, got true');
});

test('parseTestOutput reads non-verbose go test output (no PASS lines)', () => {
  // Without -v, go prints no per-test PASS lines, so passing tests are
  // invisible: the counts only cover what the runner actually reported.
  // Run `go test -v` for full counts.
  const summary = parseTestOutput([
    '--- FAIL: TestRejectsBadPassword (0.00s)',
    '    auth_test.go:12: expected false, got true',
    'FAIL',
    'FAIL\texample.com/auth\t0.123s',
    'ok  \texample.com/other\t0.045s',
  ]);
  assert.equal(summary.detected, true);
  assert.equal(summary.failed, 1);
  assert.equal(summary.passed, 0);
  assert.equal(summary.failures[0].name, 'TestRejectsBadPassword');
});

const CARGO_OUTPUT = [
  '   Compiling auth v0.1.0',
  '    Finished `test` profile',
  '     Running unittests src/lib.rs',
  '',
  'running 3 tests',
  'test auth::accepts_good_password ... ok',
  'test auth::rejects_bad_password ... FAILED',
  'test auth::slow_test ... ignored',
  '',
  'failures:',
  '',
  '---- auth::rejects_bad_password stdout ----',
  "thread 'auth::rejects_bad_password' panicked at src/auth.rs:12:5:",
  'assertion `left == right` failed',
  '  left: true',
  ' right: false',
  'note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace',
  '',
  'failures:',
  '    auth::rejects_bad_password',
  '',
  'test result: FAILED. 1 passed; 1 failed; 1 ignored; 0 measured; 0 filtered out; finished in 0.01s',
];

test('parseTestOutput reads a cargo test run: counts, failure, panic location, assertion', () => {
  const summary = parseTestOutput(CARGO_OUTPUT);
  assert.equal(summary.detected, true);
  assert.equal(summary.passed, 1);
  assert.equal(summary.failed, 1);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.total, 3);
  assert.equal(summary.failures.length, 1);
  const failure = summary.failures[0];
  assert.equal(failure.name, 'auth::rejects_bad_password');
  assert.equal(failure.file, 'src/auth.rs');
  assert.equal(failure.line, 12);
  assert.equal(failure.reason, 'assertion `left == right` failed');
});

test('parseTestOutput accumulates cargo test result lines across targets', () => {
  const summary = parseTestOutput([
    'test result: ok. 2 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s',
    'test result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.02s',
  ]);
  assert.equal(summary.detected, true);
  assert.equal(summary.passed, 2);
  assert.equal(summary.failed, 1);
  assert.equal(summary.total, 3);
});

test('formatTestSummary speaks a pytest run in the same shape as jest', () => {
  const spoken = formatTestSummary(parseTestOutput(PYTEST_OUTPUT));
  assert.match(spoken, /1 failed, 2 passed, 3 total/);
  assert.match(spoken, /test_rejects_bad_password/);
  assert.match(spoken, /test_auth\.py line 12/);
  assert.match(spoken, /AssertionError: assert False/);
});

test('formatTestSummary speaks a cargo run in the same shape as jest', () => {
  const spoken = formatTestSummary(parseTestOutput(CARGO_OUTPUT));
  assert.match(spoken, /1 failed, 1 passed, 1 skipped, 3 total/);
  assert.match(spoken, /auth::rejects_bad_password/);
  assert.match(spoken, /auth\.rs line 12/);
  assert.match(spoken, /assertion `left == right` failed/);
});

test('parseTestOutput counts a jest failure once without a summary line', () => {
  // A ● header and its ✕ line name the same failure; without a summary
  // line they must not add up to 2 failed.
  const summary = parseTestOutput([
    '  ● auth › rejects a bad password',
    '    Expected: false',
    '  ✕ rejects a bad password (5 ms)',
    '  ✓ accepts a good password',
  ]);
  assert.equal(summary.detected, true);
  assert.equal(summary.passed, 1);
  assert.equal(summary.failed, 1);
  assert.equal(summary.total, 2);
  assert.equal(summary.failures.length, 1);
});

test('parseTestOutput reads jest skipped/todo counts in any order', () => {
  const summary = parseTestOutput([
    'Tests:       1 skipped, 1 todo, 2 passed, 4 total',
  ]);
  assert.equal(summary.passed, 2);
  assert.equal(summary.failed, 0);
  assert.equal(summary.skipped, 2);
  assert.equal(summary.total, 4);
  const failedFirst = parseTestOutput([
    'Tests:       1 failed, 1 skipped, 2 passed, 4 total',
  ]);
  assert.equal(failedFirst.failed, 1);
  assert.equal(failedFirst.skipped, 1);
  assert.equal(failedFirst.total, 4);
});

test('parseTestOutput reads a vitest summary line', () => {
  const summary = parseTestOutput([
    ' Test Files  1 failed | 1 passed (2)',
    '      Tests  1 failed | 3 passed (4)',
  ]);
  assert.equal(summary.failed, 1);
  assert.equal(summary.passed, 3);
  assert.equal(summary.total, 4);
});

test('pytest failed plus error both count, and a repeated summary replaces', () => {
  const summary = parseTestOutput([
    '===== 1 failed, 1 error, 2 passed, 1 skipped in 0.10s =====',
  ]);
  assert.equal(summary.failed, 2);
  assert.equal(summary.passed, 2);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.total, 5);
  const repeated = parseTestOutput([
    '===== 1 failed, 1 skipped in 0.10s =====',
    '===== 1 failed, 1 skipped in 0.10s =====',
  ]);
  assert.equal(repeated.failed, 1);
  assert.equal(repeated.skipped, 1);
});

test('pytest no tests ran is detected and spoken as such', () => {
  const summary = parseTestOutput(['===== no tests ran in 0.01s =====']);
  assert.equal(summary.detected, true);
  assert.equal(summary.total, 0);
  assert.match(formatTestSummary(summary), /No tests ran/);
  assert.doesNotMatch(formatTestSummary(summary), /All tests passed/);
});

test('cargo measured benchmarks count in the total, not as skipped', () => {
  const summary = parseTestOutput([
    'test result: ok. 1 passed; 0 failed; 0 ignored; 2 measured; 0 filtered out; finished in 0.01s',
  ]);
  assert.equal(summary.passed, 1);
  assert.equal(summary.skipped, 0);
  assert.equal(summary.total, 3);
});

test('formatTestSummary extra count uses the runner failed count', () => {
  const lines = Array.from({ length: 12 }, (_, i) => `  ✕ fail ${i}`);
  lines.push('Tests: 12 failed, 0 passed, 12 total');
  const spoken = formatTestSummary(parseTestOutput(lines));
  assert.match(spoken, /And 7 more\./);
});

test('go subtests are captured with their reason, parent included', () => {
  const summary = parseTestOutput([
    '=== RUN   TestAuth',
    '=== RUN   TestAuth/bad_password',
    '    --- FAIL: TestAuth/bad_password (0.00s)',
    '        auth_test.go:12: expected false, got true',
    '--- FAIL: TestAuth (0.00s)',
    'FAIL',
    'FAIL\texample.com/auth\t0.123s',
  ]);
  const sub = summary.failures.find((f) => f.name === 'TestAuth/bad_password');
  assert.ok(sub, 'subtest failure captured');
  assert.equal(sub.reason, 'expected false, got true');
  assert.equal(sub.file, 'auth_test.go');
  assert.equal(sub.line, 12);
});

test('cargo doc-test failures keep their spaced name', () => {
  const summary = parseTestOutput([
    'test src/lib.rs - foo (line 5) ... FAILED',
    'test result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; finished in 0.10s',
  ]);
  assert.equal(summary.failed, 1);
  assert.equal(summary.failures[0].name, 'src/lib.rs - foo (line 5)');
});

test('duplicate and substring test names are distinct failures', () => {
  const dup = parseTestOutput(['  ✕ same name', '  ✕ same name', '  ✓ ok']);
  assert.equal(dup.failed, 2);
  assert.equal(dup.failures.length, 2);
  const sub = parseTestOutput([
    '  ✕ login',
    '  ✕ user login',
    '  ✓ ok',
  ]);
  assert.equal(sub.failed, 2);
  assert.deepEqual(
    sub.failures.map((f) => f.name),
    ['login', 'user login'],
  );
});

test('jest Console section is not a failure and ANSI codes are stripped', () => {
  const summary = parseTestOutput([
    '\x1b[31mFAIL\x1b[39m src/auth.test.ts',
    '  ● Console',
    '    console.log hello',
    '  ● auth › rejects a bad password',
    '    Expected: false',
    '  ✕ rejects a bad password (5 ms)',
    'Tests: 1 failed, 1 total',
  ]);
  assert.equal(summary.failed, 1);
  assert.equal(summary.failures.length, 1);
  assert.equal(summary.failures[0].name, 'rejects a bad password');
  assert.deepEqual(summary.suitesFailed, ['src/auth.test.ts']);
});

test('pytest ERROR at setup names the test, not the section', () => {
  const summary = parseTestOutput([
    '_____ ERROR at setup of test_login _____',
    'E       fixture not found',
    'ERROR test_auth.py::test_login - fixture not found',
    '===== 1 error in 0.10s =====',
  ]);
  assert.equal(summary.failed, 1);
  assert.equal(summary.failures[0].name, 'test_login');
  assert.equal(summary.failures[0].reason, 'fixture not found');
});
