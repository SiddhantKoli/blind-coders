/**
  * editUtils unit tests — plain node:test, no VS Code host, no API key, no mic.
  * Run with: npm run test:unit   (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeMatchLines,
  findOccurrencesInLines,
  groupMatchesByLine,
} from '../editUtils';

test('findOccurrencesInLines matches case-insensitively, per line', () => {
  const lines = [
    'function login(user) {',
    '  const token = authenticate(user);',
    '  if (!token) {',
    '    throw new Error("no token");',
    '  }',
    '  return token;',
    '}',
    'login("siddhant");',
  ];
  const matches = findOccurrencesInLines(lines, 'login');
  assert.deepEqual(matches, [
    { line: 0, character: 9, length: 5 },
    { line: 7, character: 0, length: 5 },
  ]);
  // Mixed case in the code still matches a lower-case voice query.
  assert.deepEqual(findOccurrencesInLines(['const userLogin = 1;'], 'login'), [
    { line: 0, character: 10, length: 5 },
  ]);
  assert.deepEqual(findOccurrencesInLines(lines, 'LOGIN'), [
    { line: 0, character: 9, length: 5 },
    { line: 7, character: 0, length: 5 },
  ]);
  assert.deepEqual(findOccurrencesInLines(lines, 'token'), [
    { line: 1, character: 8, length: 5 },
    { line: 2, character: 7, length: 5 },
    { line: 3, character: 24, length: 5 },
    { line: 5, character: 9, length: 5 },
  ]);
  assert.deepEqual(findOccurrencesInLines(lines, 'missing'), []);
  assert.deepEqual(findOccurrencesInLines(lines, ''), []);
  // Two matches on one line are both found.
  assert.deepEqual(findOccurrencesInLines(['token token token'], 'token'), [
    { line: 0, character: 0, length: 5 },
    { line: 0, character: 6, length: 5 },
    { line: 0, character: 12, length: 5 },
  ]);
});

test('groupMatchesByLine and describeMatchLines summarize locations', () => {
  const matches = findOccurrencesInLines(
    ['token token', 'nothing', 'token'],
    'token',
  );
  assert.deepEqual(groupMatchesByLine(matches), [
    { line: 0, count: 2 },
    { line: 2, count: 1 },
  ]);
  assert.equal(describeMatchLines(matches), 'line 1 (2 times), line 3');
  const many = findOccurrencesInLines(
    ['x', 'x', 'x', 'x', 'x', 'x', 'x'],
    'x',
  );
  assert.equal(
    describeMatchLines(many),
    'line 1, line 2, line 3, line 4, line 5, 2 more lines',
  );
});
