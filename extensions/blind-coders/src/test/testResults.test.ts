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
