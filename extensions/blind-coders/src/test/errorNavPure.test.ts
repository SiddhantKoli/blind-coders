import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  countSeverities,
  edgeError,
  formatCounts,
  formatErrorItem,
  formatErrorList,
  formatErrorStep,
  nearestError,
  pickCurrentError,
  severityFromVscode,
  sortErrors,
  stepError,
} from '../errorNavPure';
import type { ErrorItem } from '../errorNavPure';

function item(partial: Partial<ErrorItem>): ErrorItem {
  return {
    line: 0,
    character: 0,
    endLine: partial.line ?? 0,
    endCharacter: (partial.character ?? 0) + 5,
    severity: 'error',
    message: 'boom',
    ...partial,
  };
}

const FILE: ErrorItem[] = [
  item({ line: 20, character: 4, severity: 'warning', message: 'Unused variable' }),
  item({ line: 4, character: 2, message: 'Missing semicolon' }),
  item({ line: 11, character: 0, message: "'user' is not defined", source: 'ts', code: '2304' }),
];

test('sortErrors orders by position and drops exact duplicates', () => {
  const sorted = sortErrors([...FILE, FILE[1], { ...FILE[1] }]);
  assert.deepEqual(
    sorted.map((i) => i.line),
    [4, 11, 20],
  );
  // Same spot: worst severity first.
  const sameSpot = sortErrors([
    item({ line: 1, severity: 'hint', message: 'h' }),
    item({ line: 1, severity: 'error', message: 'e' }),
  ]);
  assert.equal(sameSpot[0].severity, 'error');
});

test('counts never call information or hints warnings', () => {
  const items = [
    item({ severity: 'error' }),
    item({ line: 1, severity: 'information' }),
    item({ line: 2, severity: 'hint' }),
  ];
  assert.deepEqual(countSeverities(items), {
    error: 1,
    warning: 0,
    information: 1,
    hint: 1,
    total: 3,
  });
  assert.equal(formatCounts(items), '1 error, 1 information note, 1 hint');
  assert.equal(formatCounts(FILE), '2 errors, 1 warning');
  assert.equal(formatCounts([]), 'no problems');
});

test('formatErrorItem speaks 1-based line/column, source and code', () => {
  assert.equal(
    formatErrorItem(sortErrors(FILE)[1], { index: 1, total: 3 }),
    "Problem 2 of 3. Error, line 12, column 1, from ts, code 2304: 'user' is not defined",
  );
  const long = formatErrorItem(item({ message: `x ${'y'.repeat(400)}` }));
  assert.ok(long.length < 340);
  assert.match(long, /\.\.\.$/);
});

test('formatErrorList: file scope, empty, and the cap', () => {
  const spoken = formatErrorList(FILE, { scope: 'file', fileName: 'auth.js' });
  assert.match(spoken, /^3 problems in auth\.js: 2 errors, 1 warning\./);
  assert.match(spoken, /Problem 1 of 3\. Error, line 5, column 3: Missing semicolon/);
  assert.match(spoken, /Say next error to jump to one\.$/);
  assert.equal(
    formatErrorList([], { scope: 'file', fileName: 'auth.js' }),
    'No problems in auth.js.',
  );
  const many = Array.from({ length: 14 }, (_, i) =>
    item({ line: i, message: `e${i}` }),
  );
  const capped = formatErrorList(many, { scope: 'file', fileName: 'a.js' });
  assert.match(capped, /Problem 10 of 14/);
  assert.doesNotMatch(capped, /Problem 11 of 14/);
  assert.match(capped, /And 4 more problems\. Say next error/);
});

test('formatErrorList: workspace scope names files and counts them', () => {
  const spoken = formatErrorList(
    [
      item({ file: 'src/math.js', line: 2, message: 'bad math' }),
      item({ file: 'src/auth.js', line: 4, message: 'Missing semicolon' }),
      item({ file: 'src/auth.js', line: 11, severity: 'warning', message: 'unused' }),
    ],
    { scope: 'workspace' },
  );
  assert.match(
    spoken,
    /^3 problems in the workspace: 2 errors, 1 warning, across 2 files\./,
  );
  assert.match(spoken, /Error, src\/auth\.js, line 5/);
  assert.equal(
    formatErrorList([], { scope: 'workspace' }),
    'No problems in the workspace. Everything is clean.',
  );
});

test('stepError follows the cursor, not a remembered index', () => {
  // Cursor hand-moved to line 15: next is the line-21 warning.
  const next = stepError(FILE, { line: 14, character: 0 }, 1);
  assert.equal(next?.item.line, 20);
  assert.equal(next?.index, 2);
  assert.equal(next?.wrapped, false);
  // Previous from there is the line-12 error.
  assert.equal(stepError(FILE, { line: 14, character: 0 }, -1)?.item.line, 11);
  // From the top, next lands on the first; previous wraps to the last.
  assert.equal(stepError(FILE, { line: 0, character: 0 }, 1)?.index, 0);
  const wrappedPrev = stepError(FILE, { line: 0, character: 0 }, -1);
  assert.equal(wrappedPrev?.index, 2);
  assert.equal(wrappedPrev?.wrapped, true);
  // Past the end, next wraps to the first and says so.
  const wrappedNext = stepError(FILE, { line: 99, character: 0 }, 1);
  assert.equal(wrappedNext?.index, 0);
  assert.match(formatErrorStep(wrappedNext!, 1), /^Wrapped back to the first problem\./);
  assert.equal(stepError([], { line: 0, character: 0 }, 1), undefined);
});

test('stepError steps past the diagnostic the cursor landed on', () => {
  // Landed on problem 1 (line 5, column 3): next is problem 2,
  // previous wraps to problem 3.
  const cursor = { line: 4, character: 2 };
  assert.equal(stepError(FILE, cursor, 1, 0)?.index, 1);
  const prev = stepError(FILE, cursor, -1, 0);
  assert.equal(prev?.index, 2);
  assert.equal(prev?.wrapped, true);
  // Several diagnostics at one start: the hint walks the siblings.
  const siblings = [
    item({ line: 3, character: 1, message: 'first' }),
    item({ line: 3, character: 1, severity: 'warning', message: 'second' }),
    item({ line: 9, message: 'later' }),
  ];
  const at = { line: 3, character: 1 };
  assert.equal(stepError(siblings, at, 1, 0)?.item.message, 'second');
  assert.equal(stepError(siblings, at, 1, 1)?.item.message, 'later');
  assert.equal(stepError(siblings, at, -1, 1)?.item.message, 'first');
});

test('edgeError gives first and last', () => {
  assert.equal(edgeError(FILE, 'first')?.item.line, 4);
  assert.equal(edgeError(FILE, 'last')?.item.line, 20);
  assert.equal(edgeError([], 'first'), undefined);
});

test('pickCurrentError: containing range, same line, or honestly none', () => {
  assert.equal(
    pickCurrentError(FILE, { line: 11, character: 3 })?.message,
    "'user' is not defined",
  );
  // Same line but outside the range still counts as this line's error.
  assert.equal(
    pickCurrentError(FILE, { line: 4, character: 40 })?.message,
    'Missing semicolon',
  );
  // Not on any diagnostic line: undefined, never a silent substitute.
  assert.equal(pickCurrentError(FILE, { line: 7, character: 0 }), undefined);
  // Overlapping: worst severity wins.
  const overlap = [
    item({ line: 2, character: 0, endCharacter: 10, severity: 'hint', message: 'h' }),
    item({ line: 2, character: 2, endCharacter: 8, severity: 'error', message: 'e' }),
  ];
  assert.equal(pickCurrentError(overlap, { line: 2, character: 4 })?.message, 'e');
});

test('nearestError prefers the diagnostic below on a tie', () => {
  assert.equal(nearestError(FILE, { line: 7, character: 0 })?.line, 4);
  assert.equal(nearestError(FILE, { line: 8, character: 0 })?.line, 11);
  assert.equal(nearestError([], { line: 0, character: 0 }), undefined);
});

test('severityFromVscode maps VS Code severities, unknown is information', () => {
  assert.equal(severityFromVscode(0), 'error');
  assert.equal(severityFromVscode(1), 'warning');
  assert.equal(severityFromVscode(2), 'information');
  assert.equal(severityFromVscode(3), 'hint');
  assert.equal(severityFromVscode(99), 'information');
});
