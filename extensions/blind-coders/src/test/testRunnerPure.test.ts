/**
 * Test-runner-by-voice pure tests: runner detection, scoped command
 * building (file / single name / rerun failed), shell-quoting safety,
 * unknown-runner confirmation plans, and summary-history bookkeeping.
 * Plain node:test, no VS Code host. Run with: npm run test:unit
 * (after `npm run compile`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTestCommand,
  detectTestRunner,
  escapeTestNamePattern,
  fingerprintTestSummary,
  formatTestHistory,
  isTestCommandConfirmExpired,
  recordTestRun,
  recordTestSummary,
  sanitizeTestHistory,
  shellQuote,
  validateTestFilePath,
} from '../testRunnerPure';
import type { TestRunSummary } from '../testResults';

const JEST = {
  packageJson: JSON.stringify({
    scripts: { test: 'jest --watchAll=false' },
    devDependencies: { jest: '^29.0.0' },
  }),
};
const VITEST = {
  packageJson: JSON.stringify({
    scripts: { test: 'vitest run' },
    devDependencies: { vitest: '^2.0.0' },
  }),
};
const MOCHA = {
  packageJson: JSON.stringify({ scripts: { test: 'mocha test/**/*.js' } }),
};
const NODE_TEST = {
  packageJson: JSON.stringify({ scripts: { test: 'node --test out/test/' } }),
};
const OPAQUE = {
  packageJson: JSON.stringify({
    scripts: { test: 'npm run test:unit && npm run test:e2e' },
    devDependencies: { jest: '^29.0.0' },
  }),
};

function summary(overrides: Partial<TestRunSummary> = {}): TestRunSummary {
  return {
    passed: 3,
    failed: 1,
    skipped: 0,
    total: 4,
    failures: [{ name: 'login rejects a bad password', file: 'src/auth.test.js' }],
    suitesFailed: [],
    detected: true,
    ...overrides,
  };
}

test('detectTestRunner reads the test script and dependencies', () => {
  assert.deepEqual(detectTestRunner(JEST, 'src/auth.test.js'), {
    runner: 'jest',
    known: true,
    reason: '',
  });
  assert.equal(detectTestRunner(VITEST).runner, 'vitest');
  assert.equal(detectTestRunner(MOCHA).runner, 'mocha');
  assert.equal(detectTestRunner(NODE_TEST).runner, 'node');
  // Installed runner, no script to bypass: still identified.
  assert.equal(
    detectTestRunner({
      packageJson: JSON.stringify({ devDependencies: { vitest: '^2.0.0' } }),
    }).runner,
    'vitest',
  );
  // An opaque script is unknown even with jest installed: a filter
  // appended to `npm test` would never reach jest.
  const opaque = detectTestRunner(OPAQUE, 'src/auth.test.js');
  assert.equal(opaque.runner, 'unknown');
  assert.equal(opaque.known, false);
  // Broken package.json never throws; it is simply unknown.
  assert.equal(detectTestRunner({ packageJson: '{nope' }).known, false);
});

test('detectTestRunner follows the file language and markers', () => {
  assert.deepEqual(
    detectTestRunner({ ...JEST, markerFiles: ['pytest.ini'] }, 'test_auth.py'),
    { runner: 'pytest', known: true, reason: '' },
  );
  const unconfigured = detectTestRunner(JEST, 'test_auth.py');
  assert.equal(unconfigured.runner, 'pytest');
  assert.equal(unconfigured.known, false);
  assert.equal(
    detectTestRunner({ markerFiles: ['go.mod'] }, 'auth_test.go').known,
    true,
  );
  assert.equal(
    detectTestRunner({ markerFiles: ['Cargo.toml'] }, 'src/lib.rs').runner,
    'cargo',
  );
  assert.equal(
    detectTestRunner({ pyproject: '[tool.pytest.ini_options]\n' }).runner,
    'pytest',
  );
  // A JS file with no package.json at all is only a node guess.
  const guess = detectTestRunner({}, 'auth.test.js');
  assert.equal(guess.runner, 'node');
  assert.equal(guess.known, false);
});

test('run tests in a file builds each known runner command', () => {
  const jest = buildTestCommand({ kind: 'file', file: 'src/auth.test.js' }, JEST);
  assert.ok(jest.ok && jest.known);
  assert.equal(jest.command, "npx --no-install jest './src/auth.test.js'");
  const vitest = buildTestCommand({ kind: 'file', file: 'src/auth.test.ts' }, VITEST);
  assert.ok(vitest.ok && vitest.command === "npx --no-install vitest run './src/auth.test.ts'");
  const mocha = buildTestCommand({ kind: 'file', file: 'test/auth.js' }, MOCHA);
  assert.ok(mocha.ok && mocha.command === "npx --no-install mocha './test/auth.js'");
  const node = buildTestCommand({ kind: 'file', file: 'out/auth.test.js' }, NODE_TEST);
  assert.ok(node.ok && node.command === "node --test './out/auth.test.js'");
  const pytest = buildTestCommand(
    { kind: 'file', file: 'tests/test_auth.py' },
    { markerFiles: ['pytest.ini'] },
  );
  assert.ok(pytest.ok && pytest.known && pytest.command === "python -m pytest './tests/test_auth.py'");
  const cargo = buildTestCommand(
    { kind: 'file', file: 'tests/auth.rs' },
    { markerFiles: ['Cargo.toml'] },
  );
  assert.ok(cargo.ok && cargo.known && cargo.command === "cargo test --test 'auth'");
});

test('go and cargo file scope that cannot be exact asks first', () => {
  const go = buildTestCommand(
    { kind: 'file', file: 'pkg/auth_test.go' },
    { markerFiles: ['go.mod'] },
  );
  assert.ok(go.ok);
  assert.equal(go.command, "go test './pkg' -v");
  assert.equal(go.known, false);
  assert.match(go.reason, /whole package/);
  const cargo = buildTestCommand(
    { kind: 'file', file: 'src/auth.rs' },
    { markerFiles: ['Cargo.toml'] },
  );
  assert.ok(cargo.ok);
  assert.equal(cargo.command, 'cargo test');
  assert.equal(cargo.known, false);
  assert.match(cargo.reason, /whole crate/);
});

test('run a single test by name escapes the name filter', () => {
  const jest = buildTestCommand(
    { kind: 'single', name: 'login (admin) rejects $5' },
    JEST,
  );
  assert.ok(jest.ok && jest.known);
  assert.equal(
    jest.command,
    "npx --no-install jest -t 'login \\(admin\\) rejects \\$5'",
  );
  const inFile = buildTestCommand(
    { kind: 'single', name: 'rejects a bad password', file: 'src/auth.test.js' },
    JEST,
  );
  assert.ok(inFile.ok);
  assert.equal(
    inFile.command,
    "npx --no-install jest './src/auth.test.js' -t 'rejects a bad password'",
  );
  const node = buildTestCommand({ kind: 'single', name: 'adds numbers' }, NODE_TEST);
  assert.ok(node.ok && node.command === "node --test --test-name-pattern 'adds numbers'");
  const go = buildTestCommand(
    { kind: 'single', name: 'TestLogin', file: 'pkg/auth_test.go' },
    { markerFiles: ['go.mod'] },
  );
  assert.ok(go.ok && go.command === "go test './pkg' -run '^(TestLogin)$' -v");
  const cargo = buildTestCommand(
    { kind: 'single', name: 'login_rejects' },
    { markerFiles: ['Cargo.toml'] },
  );
  assert.ok(cargo.ok && cargo.command === "cargo test 'login_rejects'");
});

test('pytest single test uses a node id or a -k word search', () => {
  const hints = { markerFiles: ['pytest.ini'] };
  const nodeId = buildTestCommand(
    { kind: 'single', name: 'test_rejects_bad_password', file: 'test_auth.py' },
    hints,
  );
  assert.ok(nodeId.ok && nodeId.command === "python -m pytest './test_auth.py::test_rejects_bad_password'");
  const search = buildTestCommand(
    { kind: 'single', name: 'rejects bad password' },
    hints,
  );
  assert.ok(search.ok && search.command === "python -m pytest -k 'rejects and bad and password'");
});

test('rerun failed builds one filter for every failure, capped', () => {
  const jest = buildTestCommand(
    {
      kind: 'failed',
      failures: [
        { name: 'login rejects' },
        { name: 'logout clears (session)' },
        { name: 'login rejects' },
      ],
    },
    JEST,
  );
  assert.ok(jest.ok);
  assert.equal(
    jest.command,
    "npx --no-install jest -t 'login rejects|logout clears \\(session\\)'",
  );
  const pytest = buildTestCommand(
    {
      kind: 'failed',
      failures: [
        { name: 'test_login', file: 'test_auth.py' },
        { name: 'test_logout', file: 'test_auth.py' },
      ],
    },
    { markerFiles: ['pytest.ini'] },
  );
  assert.ok(pytest.ok);
  assert.equal(
    pytest.command,
    "python -m pytest './test_auth.py::test_login' './test_auth.py::test_logout'",
  );
  const cargo = buildTestCommand(
    { kind: 'failed', failures: [{ name: 'a' }, { name: 'b' }] },
    { markerFiles: ['Cargo.toml'] },
  );
  assert.ok(cargo.ok && cargo.command === "cargo test 'a' ; cargo test 'b'");
  const many = buildTestCommand(
    {
      kind: 'failed',
      failures: Array.from({ length: 9 }, (_, i) => ({ name: `test ${i}` })),
    },
    JEST,
  );
  assert.ok(many.ok);
  assert.match(many.label, /5 failed tests/);
  assert.equal(buildTestCommand({ kind: 'failed', failures: [] }, JEST).ok, false);
});

test('unknown runner plans are proposals, never known', () => {
  const file = buildTestCommand({ kind: 'file', file: 'src/auth.test.js' }, OPAQUE);
  assert.ok(file.ok);
  assert.equal(file.known, false);
  assert.equal(file.command, "npm test -- './src/auth.test.js'");
  assert.match(file.reason, /could not tell which test runner/);
  const single = buildTestCommand({ kind: 'single', name: 'login' }, {});
  assert.ok(single.ok && !single.known);
  assert.equal(single.command, "npm test -- -t 'login'");
});

test('shellQuote never lets a name break out of its quotes', () => {
  assert.equal(shellQuote('login rejects'), "'login rejects'");
  assert.equal(shellQuote('a; rm -rf /'), "'a; rm -rf /'");
  assert.equal(shellQuote('$(whoami)'), "'$(whoami)'");
  assert.equal(shellQuote("don't stop"), '"don\'t stop"');
  // Both quote kinds plus an expansion character: refused outright.
  assert.equal(shellQuote("it's $HOME"), undefined);
  assert.equal(shellQuote('a\nrm -rf /'), undefined);
  assert.equal(shellQuote(''), undefined);
  const refused = buildTestCommand(
    { kind: 'single', name: "it's $HOME; rm -rf /" },
    JEST,
  );
  assert.equal(refused.ok, false);
  // A failure name read back from terminal output is untrusted too.
  const injected = buildTestCommand(
    { kind: 'failed', failures: [{ name: "x'; rm -rf /; echo '" }] },
    JEST,
  );
  assert.ok(injected.ok);
  assert.equal(
    injected.command,
    'npx --no-install jest -t "x\'; rm -rf /; echo \'"',
  );
});

test('validateTestFilePath refuses escapes and protected folders', () => {
  assert.deepEqual(validateTestFilePath('src\\auth.test.js'), {
    ok: true,
    file: 'src/auth.test.js',
  });
  assert.equal(validateTestFilePath('../secret.test.js').ok, false);
  assert.equal(validateTestFilePath('/etc/passwd').ok, false);
  assert.equal(validateTestFilePath('C:/secret.test.js').ok, false);
  assert.equal(validateTestFilePath('node_modules/x.test.js').ok, false);
  assert.equal(
    buildTestCommand({ kind: 'file', file: '../x.test.js' }, JEST).ok,
    false,
  );
});

test('escapeTestNamePattern and confirm expiry', () => {
  assert.equal(escapeTestNamePattern('a+b (c) [d]'), 'a\\+b \\(c\\) \\[d\\]');
  assert.equal(isTestCommandConfirmExpired(0, 119_000), false);
  assert.equal(isTestCommandConfirmExpired(0, 121_000), true);
});

test('history records a run, then fills its summary exactly once', () => {
  let entries = recordTestRun([], 'tests in src/auth.test.js', 'jest', 1_000);
  entries = recordTestSummary(entries, summary(), 2_000);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].label, 'tests in src/auth.test.js');
  assert.equal(entries[0].failed, 1);
  assert.deepEqual(entries[0].failures, ['login rejects a bad password']);
  // Re-asking about the same output records nothing new.
  const again = recordTestSummary(entries, summary(), 3_000);
  assert.equal(again.length, 1);
  // A different summary with no pending run is a new entry.
  const next = recordTestSummary(
    entries,
    summary({ passed: 4, failed: 0, failures: [] }),
    4_000,
  );
  assert.equal(next.length, 2);
  assert.equal(next[1].label, 'test run');
  // The same summary after a fresh run we started still counts:
  // it really did run again.
  const rerun = recordTestSummary(
    recordTestRun(entries, 'the failed tests', 'jest -t x', 5_000),
    summary(),
    6_000,
  );
  assert.equal(rerun.length, 2);
  assert.equal(rerun[1].label, 'the failed tests');
  // Undetected output is never recorded.
  assert.equal(
    recordTestSummary([], summary({ detected: false }), 1).length,
    0,
  );
  assert.notEqual(
    fingerprintTestSummary(summary()),
    fingerprintTestSummary(summary({ passed: 2 })),
  );
});

test('sanitizeTestHistory drops junk and caps the list', () => {
  const entries = sanitizeTestHistory([
    { at: 1, label: 'ok', failed: 1, failures: ['x', 42, ''] },
    { at: 'no', label: 'bad' },
    null,
    { label: 'no time' },
    ...Array.from({ length: 12 }, (_, i) => ({ at: i + 2, label: `run ${i}` })),
  ]);
  assert.equal(entries.length, 10);
  assert.equal(sanitizeTestHistory('nope').length, 0);
  assert.deepEqual(sanitizeTestHistory([{ at: 1, label: 'ok', failed: -2 }])[0].failed, undefined);
});

test('formatTestHistory speaks recent runs first, honestly', () => {
  assert.match(formatTestHistory([], 0), /No test history yet/);
  const now = 10 * 60_000;
  let entries = recordTestRun([], 'tests in src/auth.test.js', 'jest', 0);
  entries = recordTestSummary(entries, summary(), 60_000);
  entries = recordTestRun(entries, 'the test named login', 'jest -t login', now);
  const spoken = formatTestHistory(entries, now);
  assert.match(spoken, /Test summary history, 2 runs remembered/);
  assert.match(spoken, /Most recent: the test named login, just now, started, no summary captured yet/);
  assert.match(spoken, /Before that: tests in src\/auth\.test\.js, 10 minutes ago: 1 failed, 3 passed, 4 total\. Failed: login rejects a bad password/);
});
