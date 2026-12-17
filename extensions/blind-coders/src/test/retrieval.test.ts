/**
 * Retrieval unit tests — plain node:test, no VS Code host.
 * Run with: npm run test:unit   (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractErrorSymbol,
  extractLeadingComment,
  findSymbolOccurrences,
  formatRetrievalHits,
  formatSymbolOccurrences,
  retrieve,
  scoreDoc,
  tokenize,
} from '../retrieval';
import type { RetrievalDoc } from '../retrieval';

const DOCS: RetrievalDoc[] = [
  {
    id: 'readme',
    kind: 'readme',
    title: 'README.md',
    text: 'Login signs the user in with a password and returns a session token. Call login after the user types their credentials.',
    line: 3,
  },
  {
    id: 'comment',
    kind: 'comment',
    title: 'auth.js',
    text: 'Logs a user in and returns a token.',
    line: 1,
  },
  {
    id: 'unrelated',
    kind: 'doc',
    title: 'deploy.md',
    text: 'Deploy the app with the release script on Fridays.',
  },
];

test('tokenize splits camelCase and drops stopwords', () => {
  const tokens = tokenize('Explain what loginUser does in this file');
  assert.ok(tokens.includes('loginuser'));
  assert.ok(tokens.includes('login'));
  assert.ok(tokens.includes('user'));
  assert.ok(!tokens.includes('explain'));
  assert.ok(!tokens.includes('what'));
  assert.ok(!tokens.includes('this'));
});

test('scoreDoc ranks a title match above a body-only match', () => {
  const query = tokenize('login returns token');
  const readme = scoreDoc(query, DOCS[0]);
  const deploy = scoreDoc(query, DOCS[2]);
  assert.ok(readme > deploy);
  assert.equal(deploy, 0);
});

test('retrieve returns the best docs first and caps the list', () => {
  const hits = retrieve('login returns a token', DOCS, 2);
  assert.equal(hits.length, 2);
  // The README matches all three query words; the comment matches two.
  assert.equal(hits[0].doc.id, 'readme');
  assert.equal(hits[1].doc.id, 'comment');
  assert.ok(hits[0].matched.includes('token'));
});

test('retrieve returns nothing when the workspace says nothing', () => {
  assert.deepEqual(retrieve('quantum flux capacitor', DOCS), []);
  assert.deepEqual(retrieve('', DOCS), []);
  assert.deepEqual(retrieve('login', []), []);
});

test('retrieve dedups docs with the same id', () => {
  const dupes: RetrievalDoc[] = [
    { id: 'same', kind: 'readme', title: 'README.md', text: 'login returns token' },
    { id: 'same', kind: 'readme', title: 'README.md', text: 'login returns token' },
  ];
  assert.equal(retrieve('login token', dupes).length, 1);
});

test('extractLeadingComment collects // lines above a symbol', () => {
  const lines = [
    'function helper() {',
    '  return 1;',
    '}',
    '',
    '// Logs a user in',
    '// and returns a token.',
    'function login(user) {',
  ];
  assert.equal(
    extractLeadingComment(lines, 6),
    'Logs a user in and returns a token.',
  );
});

test('extractLeadingComment collects a JSDoc block', () => {
  const lines = [
    '/**',
    ' * Signs the user in.',
    ' * @param user the user name',
    ' */',
    'function login(user) {',
  ];
  assert.equal(
    extractLeadingComment(lines, 4),
    'Signs the user in. @param user the user name',
  );
});

test('extractLeadingComment returns empty when there is no comment', () => {
  const lines = ['const x = 1;', 'function login(user) {'];
  assert.equal(extractLeadingComment(lines, 1), '');
});

test('extractLeadingComment stops at a gap of two blank lines', () => {
  const lines = [
    '// Old note about something else.',
    '',
    '',
    'function login(user) {',
  ];
  assert.equal(extractLeadingComment(lines, 3), '');
});

test('extractErrorSymbol names the symbol in common diagnostics', () => {
  assert.equal(
    extractErrorSymbol("TS2304: Cannot find name 'userName'."),
    'userName',
  );
  assert.equal(extractErrorSymbol("'user' is not defined"), 'user');
  assert.equal(
    extractErrorSymbol("TS2339: Property 'token' does not exist on type 'User'."),
    'token',
  );
  assert.equal(
    extractErrorSymbol('ReferenceError: count is not defined'),
    'count',
  );
  assert.equal(extractErrorSymbol('Missing semicolon'), undefined);
  assert.equal(extractErrorSymbol(''), undefined);
});

test('findSymbolOccurrences finds whole-word matches and skips the error line', () => {
  const lines = [
    'function login(user) {',
    '  const token = authenticate(user);',
    '  return user;',
    '}',
    '// usernames differ here',
  ];
  const found = findSymbolOccurrences('user', lines, 'auth.js', 0);
  assert.deepEqual(
    found.map((o) => o.line),
    [2, 3],
  );
  // 'username' on line 5 is not a whole-word match for 'user'.
  assert.ok(!found.some((o) => o.line === 5));
});

test('formatRetrievalHits labels where each hit came from', () => {
  const hits = retrieve('login returns a token', DOCS, 2);
  const spoken = formatRetrievalHits(hits);
  assert.match(spoken, /From the comment above it/);
  assert.match(spoken, /From the README/);
  assert.match(spoken, /Logs a user in/);
  assert.equal(formatRetrievalHits([]), '');
});

test('formatSymbolOccurrences lists files and lines', () => {
  const spoken = formatSymbolOccurrences('user', [
    { file: 'auth.js', line: 1, text: 'function login(user) {' },
    { file: 'index.ts', line: 2, text: 'login("siddhant");' },
  ]);
  assert.match(spoken, /The name user appears in 2 places/);
  assert.match(spoken, /auth\.js, line 1/);
  assert.equal(formatSymbolOccurrences('nope', []), '');
});

test('findSymbolOccurrences handles $ symbols and empty input', () => {
  const lines = ['const $el = get();', 'use($el);', 'const $element = 1;'];
  const hits = findSymbolOccurrences('$el', lines, 'a.js');
  assert.deepEqual(hits.map((h) => h.line), [1, 2]);
  assert.deepEqual(findSymbolOccurrences('', lines, 'a.js'), []);
  assert.deepEqual(findSymbolOccurrences('  ', lines, 'a.js'), []);
});

test('extractLeadingComment does not swallow code ending in a comment', () => {
  const lines = [
    'const config = load();',
    'const x = 1; /* inline note */',
    'function target() {}',
  ];
  assert.equal(extractLeadingComment(lines, 2), '');
  const block = ['/*', ' * Does the thing.', ' */', 'function target() {}'];
  assert.match(extractLeadingComment(block, 3), /Does the thing/);
});

test('extractErrorSymbol does not return module paths', () => {
  assert.equal(
    extractErrorSymbol("Cannot find module './utils/helpers'"),
    undefined,
  );
  assert.equal(extractErrorSymbol("'save' is not a function"), 'save');
});

test('retrieve clamps a non-positive limit', () => {
  const docs = [{ id: '1', kind: 'doc' as const, title: 'Login', text: 'login flow' }];
  assert.deepEqual(retrieve('login', docs, 0), []);
  assert.deepEqual(retrieve('login', docs, -2), []);
});

test('tokenize keeps whole identifier plus parts, deduped in order', () => {
  assert.deepEqual(tokenize('login_user loginUser login'), [
    'login_user',
    'login',
    'user',
    'loginuser',
  ]);
});

test('cached doc tokens never score a mutated doc from stale text', () => {
  const doc = { id: '1', kind: 'doc' as const, title: 'Notes', text: 'login flow' };
  assert.ok(scoreDoc(['login'], doc) > 0);
  doc.text = 'deploy pipeline';
  assert.equal(scoreDoc(['login'], doc), 0);
  assert.ok(scoreDoc(['deploy'], doc) > 0);
  doc.text = 'login flow';
  const bodyOnly = scoreDoc(['login'], doc);
  doc.title = 'Login';
  assert.ok(scoreDoc(['login'], doc) > bodyOnly);
});
