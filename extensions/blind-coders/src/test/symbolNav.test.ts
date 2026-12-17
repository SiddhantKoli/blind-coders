/**
 * Symbol navigation tests — pure helpers only, plain node:test.
 * Covers spoken-name matching, function/class lists, next/previous
 * stepping, and the no-provider line scan.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findSymbolMatches,
  formatSymbolList,
  nextSymbolAfter,
  normalizeSpokenName,
  prevSymbolBefore,
  scanSymbolsFromLines,
  scoreSymbolMatch,
  symbolsInGroup,
} from '../symbolNavPure';
import type { NavSymbol } from '../symbolNavPure';

const SYMBOLS: NavSymbol[] = [
  { name: 'Auth', kindLabel: 'class', line: 1 },
  { name: 'login', kindLabel: 'method', line: 2, container: 'Auth' },
  { name: 'fetchUser', kindLabel: 'function', line: 10 },
  { name: 'fetch_user_list', kindLabel: 'function', line: 20 },
  { name: 'User', kindLabel: 'interface', line: 30 },
  { name: 'count', kindLabel: 'variable', line: 35 },
];

test('normalizeSpokenName folds spoken separators and case', () => {
  assert.equal(normalizeSpokenName('fetch user'), 'fetchuser');
  assert.equal(normalizeSpokenName('fetchUser'), 'fetchuser');
  assert.equal(normalizeSpokenName('fetch_user'), 'fetchuser');
  assert.equal(normalizeSpokenName('fetch-user'), 'fetchuser');
});

test('scoreSymbolMatch ranks exact above prefix above substring', () => {
  assert.equal(scoreSymbolMatch('fetch user', 'fetchUser'), 100);
  assert.equal(scoreSymbolMatch('fetch', 'fetchUser'), 80);
  assert.equal(scoreSymbolMatch('user', 'fetchUser'), 60);
  assert.equal(scoreSymbolMatch('user fetch', 'fetchUser'), 40);
  assert.equal(scoreSymbolMatch('logout', 'fetchUser'), -1);
  assert.equal(scoreSymbolMatch('', 'fetchUser'), -1);
});

test('findSymbolMatches finds camelCase from a spoken name', () => {
  const matches = findSymbolMatches(SYMBOLS, 'fetch user', 'function');
  assert.equal(matches[0].name, 'fetchUser');
  assert.equal(matches[0].line, 10);
});

test('findSymbolMatches with a group never crosses kinds', () => {
  // "user" as a function must not land on the User interface.
  const functions = findSymbolMatches(SYMBOLS, 'user', 'function');
  assert.ok(functions.every((s) => s.kindLabel !== 'interface'));
  const classes = findSymbolMatches(SYMBOLS, 'user', 'class');
  assert.equal(classes[0].name, 'User');
});

test('symbolsInGroup counts methods as functions, interfaces as classes', () => {
  assert.deepEqual(
    symbolsInGroup(SYMBOLS, 'function').map((s) => s.name),
    ['login', 'fetchUser', 'fetch_user_list'],
  );
  assert.deepEqual(
    symbolsInGroup(SYMBOLS, 'class').map((s) => s.name),
    ['Auth', 'User'],
  );
});

test('formatSymbolList speaks names, containers and lines', () => {
  const spoken = formatSymbolList(SYMBOLS, 'function', 'auth.ts');
  assert.match(spoken, /auth\.ts has 3 functions:/);
  assert.match(spoken, /method login in Auth, line 2/);
  assert.match(spoken, /function fetchUser, line 10/);
  assert.match(spoken, /Say go to function, then a name/);
});

test('formatSymbolList says plainly when a group is empty', () => {
  assert.equal(
    formatSymbolList(SYMBOLS, 'class', 'x.ts').includes('has 2 classes'),
    true,
  );
  assert.equal(
    formatSymbolList([], 'function', 'empty.ts'),
    'No functions found in empty.ts.',
  );
});

test('formatSymbolList cuts a long list with an "and N more" tail', () => {
  const many: NavSymbol[] = Array.from({ length: 30 }, (_, i) => ({
    name: `fn${i}`,
    kindLabel: 'function',
    line: i + 1,
  }));
  const spoken = formatSymbolList(many, 'function', 'big.ts');
  assert.match(spoken, /has 30 functions:/);
  assert.match(spoken, /And 5 more\./);
});

test('nextSymbolAfter steps from before, inside, and past the end', () => {
  assert.equal(nextSymbolAfter(SYMBOLS, 'function', 1)?.symbol.name, 'login');
  assert.equal(
    nextSymbolAfter(SYMBOLS, 'function', 2)?.symbol.name,
    'fetchUser',
  );
  assert.equal(
    nextSymbolAfter(SYMBOLS, 'function', 15)?.symbol.name,
    'fetch_user_list',
  );
  const last = nextSymbolAfter(SYMBOLS, 'function', 10);
  assert.equal(last?.position, 3);
  assert.equal(last?.total, 3);
  assert.equal(nextSymbolAfter(SYMBOLS, 'function', 20), undefined);
  assert.equal(nextSymbolAfter(SYMBOLS, 'function', 99), undefined);
});

test('prevSymbolBefore steps to the start above the cursor', () => {
  assert.equal(prevSymbolBefore(SYMBOLS, 'function', 25)?.symbol.name, 'fetch_user_list');
  // Inside fetchUser (starts line 10): previous is its own start.
  assert.equal(prevSymbolBefore(SYMBOLS, 'function', 12)?.symbol.name, 'fetchUser');
  assert.equal(prevSymbolBefore(SYMBOLS, 'function', 2), undefined);
  assert.equal(prevSymbolBefore(SYMBOLS, 'function', 1), undefined);
});

test('scanSymbolsFromLines finds JS/TS declarations', () => {
  const scanned = scanSymbolsFromLines([
    'export class AuthService {',
    '  async login(user) {',
    '    if (user) {',
    '    }',
    '  }',
    '}',
    'export function fetchUser(id) {',
    'const logout = () => {',
    'interface User {',
    'enum Role {',
  ]);
  assert.deepEqual(
    scanned.map((s) => `${s.kindLabel} ${s.name} ${s.line}`),
    [
      'class AuthService 1',
      'method login 2',
      'function fetchUser 7',
      'function logout 8',
      'interface User 9',
      'enum Role 10',
    ],
  );
});

test('scanSymbolsFromLines finds Python, Go and Rust declarations', () => {
  const scanned = scanSymbolsFromLines([
    'class Auth:',
    '    def login(self, user):',
    'async def fetch_user(uid):',
    'func Logout() {',
    'func (s *Server) Start() {',
    'pub fn fetch_user(id: u32) {',
    'struct User {',
  ]);
  assert.deepEqual(
    scanned.map((s) => `${s.kindLabel} ${s.name}`),
    [
      'class Auth',
      'function login',
      'function fetch_user',
      'function Logout',
      'function Start',
      'function fetch_user',
      'struct User',
    ],
  );
});

test('scanSymbolsFromLines keeps duplicate names at different lines', () => {
  const scanned = scanSymbolsFromLines([
    'class A {',
    '  run() {',
    '  }',
    '}',
    'class B {',
    '  run() {',
    '  }',
    '}',
  ]);
  assert.deepEqual(
    scanned.filter((s) => s.name === 'run').map((s) => s.line),
    [2, 6],
  );
});

test('scanSymbolsFromLines ignores calls and control flow', () => {
  const scanned = scanSymbolsFromLines([
    'login(user);',
    '  if (ready) {',
    '  while (waiting) {',
    '  return compute(x);',
  ]);
  assert.deepEqual(scanned, []);
});

test('scanSymbolsFromLines handles a constructor method line', () => {
  assert.deepEqual(scanSymbolsFromLines(['  constructor() {']), [
    { name: 'constructor', kindLabel: 'method', line: 1 },
  ]);
});
