/**
  * Understand unit tests — plain node:test, no VS Code host.
  * Run with: npm run test:unit   (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatOutline,
  flattenOutline,
  summarizeCodeStructure,
  formatStructureSummary,
  stripMarkdown,
  formatUsages,
  type OutlineEntry,
} from '../understandPure';

const OUTLINE: OutlineEntry[] = [
  {
    name: 'login',
    kindLabel: 'function',
    line: 3,
    children: [
      { name: 'validate', kindLabel: 'function', line: 4, children: [] },
    ],
  },
  { name: 'logout', kindLabel: 'function', line: 13, children: [] },
  { name: 'User', kindLabel: 'class', line: 20, children: [] },
];

test('flattenOutline keeps nesting depth', () => {
  const flat = flattenOutline(OUTLINE);
  assert.deepEqual(
    flat.map((f) => [f.name, f.depth]),
    [
      ['login', 0],
      ['validate', 1],
      ['logout', 0],
      ['User', 0],
    ],
  );
});

test('formatOutline lists symbols with lines and the jump hint', () => {
  const spoken = formatOutline(OUTLINE, 'auth.js');
  assert.match(spoken, /auth\.js has 3 top-level symbols, 4 in total/);
  assert.match(spoken, /function login, line 3/);
  assert.match(spoken, /function validate, line 4/);
  assert.match(spoken, /class User, line 20/);
  assert.match(spoken, /Say go to, then a name, to jump to it/);
});

test('formatOutline handles an empty file', () => {
  assert.equal(
    formatOutline([], 'empty.js'),
    'No symbols found in empty.js.',
  );
});

test('formatOutline caps a long list and says how many more', () => {
  const many: OutlineEntry[] = Array.from({ length: 30 }, (_, i) => ({
    name: `fn${i + 1}`,
    kindLabel: 'function',
    line: i + 1,
    children: [],
  }));
  const spoken = formatOutline(many, 'big.js');
  assert.match(spoken, /fn25, line 25/);
  assert.doesNotMatch(spoken, /fn26/);
  assert.match(spoken, /And 5 more/);
});

test('summarizeCodeStructure counts loops, branches, calls and returns', () => {
  const structure = summarizeCodeStructure([
    'function login(user) {',
    '  const token = authenticate(user);',
    '  if (!token) {',
    '    throw new Error("no token");',
    '  }',
    '  for (const role of user.roles) {',
    '    check(role);',
    '  }',
    '  return token;',
    '}',
  ]);
  assert.equal(structure.lines, 10);
  assert.equal(structure.loops, 1);
  // if + the for-loop body has no extra branch; Error( and check( are calls.
  assert.equal(structure.branches, 1);
  assert.equal(structure.calls, 3);
  assert.equal(structure.returns, 1);
});

test('summarizeCodeStructure does not count the signature as a call', () => {
  const structure = summarizeCodeStructure([
    'function login(user) {',
    '  return user;',
    '}',
  ]);
  assert.equal(structure.calls, 0);
  assert.equal(structure.returns, 1);
});

test('summarizeCodeStructure counts else, switch and ternary branches', () => {
  const structure = summarizeCodeStructure([
    'function pick(x) {',
    '  if (x) {',
    '    return 1;',
    '  } else {',
    '    return x > 0 ? 2 : 3;',
    '  }',
    '}',
  ]);
  assert.equal(structure.branches, 3);
  assert.equal(structure.returns, 2);
});

test('summarizeCodeStructure counts while loops and ignores keywords', () => {
  const structure = summarizeCodeStructure([
    'function wait() {',
    '  while (!ready) {',
    '    poll();',
    '  }',
    '}',
  ]);
  assert.equal(structure.loops, 1);
  assert.equal(structure.calls, 1);
});

test('formatStructureSummary uses singular and plural correctly', () => {
  assert.equal(
    formatStructureSummary({ lines: 1, loops: 0, branches: 1, calls: 2, returns: 1 }),
    'It has 1 line, 0 loops, 1 branch, 2 function calls, and 1 return.',
  );
  // Zero branches is "branches", not "branchs".
  assert.equal(
    formatStructureSummary({ lines: 7, loops: 0, branches: 0, calls: 2, returns: 1 }),
    'It has 7 lines, 0 loops, 0 branches, 2 function calls, and 1 return.',
  );
});

test('stripMarkdown keeps text and drops formatting', () => {
  assert.equal(
    stripMarkdown('**Logs** a user in and `returns` a [token](https://x).'),
    'Logs a user in and returns a token.',
  );
  assert.equal(
    stripMarkdown('```ts\nconst x = 1;\n```'),
    'const x = 1;',
  );
  assert.equal(stripMarkdown('# Heading\nSome text'), 'Heading Some text');
});

test('formatUsages lists files and lines, and handles no usages', () => {
  assert.equal(
    formatUsages('login', [
      { file: 'auth.js', line: 1 },
      { file: 'index.ts', line: 2 },
    ]),
    'login is used in 2 places: auth.js, line 1; index.ts, line 2.',
  );
  assert.equal(
    formatUsages('login', [{ file: 'index.ts', line: 2 }]),
    'login is used in 1 place: index.ts, line 2.',
  );
  assert.equal(
    formatUsages('login', []),
    'login is not used anywhere else in the workspace.',
  );
});

test('formatUsages caps a long list', () => {
  const many = Array.from({ length: 25 }, (_, i) => ({
    file: `file${i}.js`,
    line: i + 1,
  }));
  const spoken = formatUsages('helper', many);
  assert.match(spoken, /used in 25 places/);
  assert.match(spoken, /file19\.js, line 20/);
  assert.doesNotMatch(spoken, /file20\.js/);
  assert.match(spoken, /And 5 more/);
});
