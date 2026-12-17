import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_FIX_ATTEMPTS,
  cancelFix,
  createTddSession,
  findExpectedReceived,
  firstYes,
  proposeFix,
  recordFixResult,
  secondYes,
  suggestFix,
} from '../tddLoop';
import type { TestFailure } from '../testResults';

const JS_SKETCH = [
  "import test from 'node:test';",
  "import assert from 'node:assert/strict';",
  "import { add } from './math.js';",
  '',
  "test('add returns the expected result', () => {",
  '  // TODO: replace 0 with the value add(1, 1) should return.',
  '  assert.equal(add(1, 1), 0);',
  '});',
  '',
  "test('add handles empty input', () => {",
  '  // TODO: replace 0 with the value add(0, 0) should return.',
  '  assert.equal(add(0, 0), 0);',
  '});',
];

const JS_OUTPUT = [
  'FAIL src/math.test.js',
  '  ● math › add returns the expected result',
  '    Expected: 0',
  '    Received: 2',
  '    at Object.<anonymous> (src/math.test.js:7:3)',
  '  ✕ add returns the expected result (4 ms)',
  '  ✓ add handles empty input',
  'Tests:       1 failed, 1 passed, 2 total',
];

const failure: TestFailure = {
  name: 'add returns the expected result',
  file: 'src/math.test.js',
  line: 7,
  reason: 'Expected: 0',
};

test('findExpectedReceived reads both values from the failure block', () => {
  assert.deepEqual(
    findExpectedReceived(JS_OUTPUT, 'add returns the expected result'),
    { expected: '0', received: '2' },
  );
  assert.equal(
    findExpectedReceived(JS_OUTPUT, 'add handles empty input'),
    undefined,
  );
});

test('suggestFix replaces the TODO placeholder with the received value', () => {
  const suggestion = suggestFix(failure, JS_OUTPUT, JS_SKETCH);
  assert.equal(suggestion.applicable, true);
  assert.match(suggestion.summary, /expects 0 but the function returned 2/);
  assert.deepEqual(suggestion.edit, {
    fileName: 'math.test.js',
    lineIndex: 6,
    oldText: '  assert.equal(add(1, 1), 0);',
    newText: '  assert.equal(add(1, 1), 2);',
  });
});

test('suggestFix picks the failing test block, not the other assertion', () => {
  const edgeFailure: TestFailure = {
    name: 'add handles empty input',
    file: 'src/math.test.js',
    line: 12,
    reason: 'Expected: 0',
  };
  const edgeOutput = [
    'FAIL src/math.test.js',
    '  ● math › add handles empty input',
    '    Expected: 0',
    '    Received: 0',
    '  ✕ add handles empty input (3 ms)',
    'Tests:       1 failed, 1 passed, 2 total',
  ];
  // Received 0 equals the placeholder, so the edit is still the edge line.
  const suggestion = suggestFix(edgeFailure, edgeOutput, JS_SKETCH);
  assert.equal(suggestion.applicable, true);
  assert.equal(suggestion.edit?.lineIndex, 11);
});

test('suggestFix is not applicable without the test file or the received value', () => {
  assert.equal(suggestFix(failure, JS_OUTPUT).applicable, false);
  assert.equal(suggestFix(failure, [], JS_SKETCH).applicable, false);
});

test('suggestFix explains an undefined name instead of guessing an edit', () => {
  const suggestion = suggestFix({
    name: 'uses the helper',
    reason: "ReferenceError: helper is not defined",
  });
  assert.equal(suggestion.applicable, false);
  assert.match(suggestion.summary, /helper is not defined/);
  assert.match(suggestion.detail, /no safe automatic fix/);
});

test('suggestFix explains not-a-function, syntax and missing-module failures', () => {
  for (const [reason, pattern] of [
    ['TypeError: count is not a function', /called as a function/],
    ['SyntaxError: Unexpected token', /syntax error/i],
    ["Cannot find module './missing'", /cannot be found/i],
  ] as const) {
    const suggestion = suggestFix({ name: 'fails', reason });
    assert.equal(suggestion.applicable, false);
    assert.match(suggestion.summary, pattern);
  }
});

test('suggestFix falls back to asking the user for unknown failures', () => {
  const suggestion = suggestFix({ name: 'flaky thing', reason: 'timeout of 2000ms exceeded' });
  assert.equal(suggestion.applicable, false);
  assert.match(suggestion.summary, /do not have a safe automatic fix/);
});

test('proposeFix asks for the first yes, firstYes asks for the second', () => {
  const session = createTddSession();
  const suggestion = suggestFix(failure, JS_OUTPUT, JS_SKETCH);
  const proposal = proposeFix(session, failure, suggestion, 'math.test.js');
  assert.equal(session.phase, 'awaitingFirstYes');
  assert.match(proposal, /add returns the expected result failed/);
  assert.match(proposal, /math\.test\.js line 7/);
  assert.match(proposal, /Say yes if that sounds right/);
  assert.equal(secondYes(session), false);
  assert.match(firstYes(session), /Say yes again/);
  assert.equal(session.phase, 'awaitingSecondYes');
  assert.equal(secondYes(session), true);
});

test('proposeFix with no applicable fix says so and waits for nothing', () => {
  const session = createTddSession();
  const suggestion = suggestFix({ name: 'fails', reason: 'SyntaxError: bad' });
  const proposal = proposeFix(session, { name: 'fails', reason: 'SyntaxError: bad' }, suggestion);
  assert.equal(session.phase, 'idle');
  assert.match(proposal, /no safe automatic fix/);
  assert.equal(firstYes(session), 'There is no fix waiting for confirmation.');
  assert.equal(secondYes(session), false);
});

test('cancelFix drops the proposal and says nothing changed', () => {
  const session = createTddSession();
  assert.equal(cancelFix(session), 'Nothing to cancel — no fix is waiting.');
  proposeFix(session, failure, suggestFix(failure, JS_OUTPUT, JS_SKETCH));
  assert.match(cancelFix(session), /Cancelled. Nothing was changed/);
  assert.equal(session.phase, 'idle');
  assert.equal(firstYes(session), 'There is no fix waiting for confirmation.');
});

test('recordFixResult passes after one failed fix, then stops at two', () => {
  assert.equal(MAX_FIX_ATTEMPTS, 2);
  const session = createTddSession();
  assert.match(recordFixResult(session, true), /1 of 2 failed fixes/);
  assert.equal(session.phase, 'idle');
  assert.equal(session.fixAttempts, 1);
  const stopped = recordFixResult(session, true);
  assert.match(stopped, /Stopped: I tried 2 fixes/);
  assert.match(stopped, /tests still fail/);
  assert.equal(session.phase, 'stopped');
  assert.equal(session.fixAttempts, 2);
});

test('recordFixResult on a passing re-run says the fix worked', () => {
  const session = createTddSession();
  session.fixAttempts = 1;
  assert.match(recordFixResult(session, false), /All tests pass now/);
  assert.equal(session.phase, 'done');
});

test('suggestFix replaces a Python sketch expected value', () => {
  const pyLines = [
    'from math import add',
    '',
    '',
    'def test_add_returns_expected_result():',
    '    # TODO: replace 0 with the value add(1, 1) should return.',
    '    assert add(1, 1) == 0',
  ];
  const pyOutput = [
    'FAILED test_math.py::test_add_returns_expected_result',
    '    Expected: 0',
    '    Received: 2',
  ];
  const suggestion = suggestFix(
    { name: 'test_add_returns_expected_result', file: 'test_math.py', reason: 'Expected: 0' },
    pyOutput,
    pyLines,
  );
  assert.equal(suggestion.applicable, true);
  assert.equal(suggestion.edit?.lineIndex, 5);
  assert.equal(suggestion.edit?.newText, '    assert add(1, 1) == 2');
});

test('suggestFix never rewrites a real assertion to match the code', () => {
  const realTest = [
    "test('add returns the expected result', () => {",
    '  assert.equal(add(1, 1), 2);',
    '});',
  ];
  const output = [
    '  ● math › add returns the expected result',
    '    Expected: 2',
    '    Received: 3',
  ];
  const suggestion = suggestFix(failure, output, realTest);
  assert.equal(suggestion.applicable, false);
  assert.equal(suggestion.edit, undefined);
});

test('suggestFix refuses a received value that is not a plain literal', () => {
  const output = [
    '  ● math › add returns the expected result',
    '    Expected: 0',
    '    Received: 2); process.exit(1);//',
  ];
  assert.equal(suggestFix(failure, output, JS_SKETCH).applicable, false);
  const objectOutput = [
    '  ● math › add returns the expected result',
    '    Expected: 0',
    '    Received: {"total": 2}',
  ];
  assert.equal(suggestFix(failure, objectOutput, JS_SKETCH).applicable, false);
});

test('findExpectedReceived does not borrow the next failure values', () => {
  const output = [
    '  ● math › first failure',
    '    some detail without values',
    '  ● math › second failure',
    '    Expected: 1',
    '    Received: 9',
  ];
  assert.equal(findExpectedReceived(output, 'first failure'), undefined);
});

test('proposeFix refuses to restart a stopped loop', () => {
  const session = createTddSession();
  session.phase = 'stopped';
  session.fixAttempts = MAX_FIX_ATTEMPTS;
  const spoken = proposeFix(session, failure, {
    summary: 'try this',
    detail: '',
    applicable: true,
    edit: { fileName: 'math.test.js', lineIndex: 0, oldText: 'a', newText: 'b' },
  });
  assert.match(spoken, /Stopped/);
  assert.equal(session.phase, 'stopped');
  assert.equal(session.suggestion, undefined);
});

test('suggestFix can adjust a sketch value again on the second round', () => {
  const filled = JS_SKETCH.map((l) =>
    l.replace('assert.equal(add(1, 1), 0);', 'assert.equal(add(1, 1), 2);'),
  );
  const output = [
    '  ● math › add returns the expected result',
    '    Expected: 2',
    '    Received: 3',
  ];
  const suggestion = suggestFix(failure, output, filled);
  assert.equal(suggestion.applicable, true);
  assert.match(suggestion.edit?.newText ?? '', /, 3\);/);
});
