/**
 * Voice test generation unit tests — plain node:test, no VS Code host,
 * no API key, no mic. Run with: npm run test:unit (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  edgeValueForParam,
  enclosingClassName,
  generateTests,
  parseFunctionSignature,
  sampleValueForParam,
  testFileNameFor,
} from '../testgen';

test('test file names follow each language convention', () => {
  assert.equal(testFileNameFor('/workspace/src/auth.js'), 'auth.test.js');
  assert.equal(testFileNameFor('/workspace/src/auth.ts'), 'auth.test.ts');
  assert.equal(testFileNameFor('/workspace/src/auth.tsx'), 'auth.test.tsx');
  assert.equal(testFileNameFor('/workspace/math.py'), 'test_math.py');
  assert.equal(testFileNameFor('notes.txt'), 'notes.txt.test.js');
});

test('signature parsing reads JS function declarations', () => {
  assert.deepEqual(
    parseFunctionSignature('function login(user, password) {', 'javascript'),
    { name: 'login', params: ['user', 'password'], isAsync: false, isMethod: false },
  );
  assert.deepEqual(
    parseFunctionSignature('export async function fetchUser(id) {', 'javascript'),
    { name: 'fetchUser', params: ['id'], isAsync: true, isMethod: false },
  );
  assert.deepEqual(
    parseFunctionSignature('function logout() {', 'javascript'),
    { name: 'logout', params: [], isAsync: false, isMethod: false },
  );
});

test('signature parsing reads arrow functions and strips defaults and types', () => {
  assert.deepEqual(
    parseFunctionSignature('const add = (a, b = 0) => {', 'javascript'),
    { name: 'add', params: ['a', 'b'], isAsync: false, isMethod: false },
  );
  assert.deepEqual(
    parseFunctionSignature('const greet = async (name) => {', 'javascript'),
    { name: 'greet', params: ['name'], isAsync: true, isMethod: false },
  );
  assert.deepEqual(
    parseFunctionSignature('const shout = text => {', 'javascript'),
    { name: 'shout', params: ['text'], isAsync: false, isMethod: false },
  );
  assert.deepEqual(
    parseFunctionSignature('function total(count: number, label: string) {', 'javascript'),
    { name: 'total', params: ['count', 'label'], isAsync: false, isMethod: false },
  );
});

test('signature parsing reads methods and Python defs', () => {
  assert.deepEqual(
    parseFunctionSignature('  async save(record) {', 'javascript'),
    { name: 'save', params: ['record'], isAsync: true, isMethod: true },
  );
  assert.deepEqual(
    parseFunctionSignature('def add(a, b):', 'python'),
    { name: 'add', params: ['a', 'b'], isAsync: false, isMethod: false },
  );
  assert.deepEqual(
    parseFunctionSignature('async def fetch_user(user_id: int) -> dict:', 'python'),
    { name: 'fetch_user', params: ['user_id'], isAsync: true, isMethod: false },
  );
  assert.deepEqual(
    parseFunctionSignature('def save(self, record):', 'python'),
    { name: 'save', params: ['record'], isAsync: false, isMethod: true },
  );
});

test('signature parsing returns undefined for unrecognised code', () => {
  assert.equal(parseFunctionSignature('const x = 42;', 'javascript'), undefined);
  assert.equal(parseFunctionSignature('print("hello")', 'python'), undefined);
  assert.equal(parseFunctionSignature('', 'javascript'), undefined);
});

test('enclosing class name is found above a method', () => {
  const lines = ['class UserStore {', '  constructor() {}', '  save(record) {'];
  assert.equal(enclosingClassName(lines, 2), 'UserStore');
  assert.equal(enclosingClassName(['function free() {'], 0), undefined);
});

test('sample values follow the parameter name', () => {
  assert.equal(sampleValueForParam('count', 'javascript'), '1');
  assert.equal(sampleValueForParam('name', 'javascript'), '"example"');
  assert.equal(sampleValueForParam('name', 'python'), "'example'");
  assert.equal(sampleValueForParam('items', 'javascript'), '[1, 2]');
  assert.equal(sampleValueForParam('isActive', 'javascript'), 'true');
  assert.equal(sampleValueForParam('isActive', 'python'), 'True');
  assert.equal(sampleValueForParam('options', 'javascript'), '{}');
  assert.equal(edgeValueForParam('count', 'javascript'), '0');
  assert.equal(edgeValueForParam('name', 'javascript'), '""');
  assert.equal(edgeValueForParam('items', 'javascript'), '[]');
  assert.equal(edgeValueForParam('isActive', 'python'), 'False');
});

test('JS sketch imports the function and has three marked cases', () => {
  const generated = generateTests(
    { name: 'add', params: ['a', 'b'], isAsync: false, isMethod: false },
    'math.js',
    'javascript',
  );
  assert.equal(generated.fileName, 'math.test.js');
  assert.equal(generated.testCount, 3);
  assert.match(generated.text, /import \{ add \} from '\.\/math\.js';/);
  assert.match(generated.text, /test\('add returns the expected result'/);
  assert.match(generated.text, /assert\.equal\(add\(1, 1\), 0\);/);
  assert.match(generated.text, /test\('add handles empty input'/);
  assert.match(generated.text, /assert\.equal\(add\(0, 0\), 0\);/);
  assert.match(generated.text, /assert\.doesNotThrow\(\(\) => add\(1, 1\)\);/);
  assert.match(generated.text, /TODO: replace 0 with the value add\(1, 1\) should return/);
  assert.match(generated.spoken, /test sketch for add in math\.test\.js: 3 cases/);
});

test('JS sketch awaits async functions and uses doesNotReject', () => {
  const generated = generateTests(
    { name: 'fetchUser', params: ['id'], isAsync: true, isMethod: false },
    'users.ts',
    'javascript',
  );
  assert.equal(generated.fileName, 'users.test.ts');
  assert.match(generated.text, /test\('fetchUser returns the expected result', async \(\) => \{/);
  assert.match(generated.text, /assert\.equal\(await fetchUser\(1\), 0\);/);
  assert.match(generated.text, /await assert\.doesNotReject\(fetchUser\(1\)\);/);
});

test('JS sketch calls methods on a class instance', () => {
  const generated = generateTests(
    { name: 'save', params: ['record'], isAsync: false, isMethod: true, className: 'UserStore' },
    'store.js',
    'javascript',
  );
  assert.match(generated.text, /import \{ UserStore \} from '\.\/store\.js';/);
  assert.match(generated.text, /new UserStore\(\)\.save\(\{\}\)/);
  assert.match(generated.text, /TODO: pass constructor arguments/);
});

test('Python sketch uses pytest style and a test_ module import', () => {
  const generated = generateTests(
    { name: 'add', params: ['a', 'b'], isAsync: false, isMethod: false },
    'math.py',
    'python',
  );
  assert.equal(generated.fileName, 'test_math.py');
  assert.equal(generated.testCount, 3);
  assert.match(generated.text, /from math import add/);
  assert.match(generated.text, /def test_add_returns_expected_result\(\):/);
  assert.match(generated.text, /assert add\(1, 1\) == 0/);
  assert.match(generated.text, /def test_add_handles_empty_input\(\):/);
  assert.match(generated.text, /assert add\(0, 0\) == 0/);
  assert.match(generated.text, /def test_add_does_not_raise\(\):/);
  assert.match(generated.text, /TODO: replace 0 with the value add\(1, 1\) should return/);
});

test('Python sketch marks async tests as needing pytest-asyncio', () => {
  const generated = generateTests(
    { name: 'fetch_user', params: ['user_id'], isAsync: true, isMethod: false },
    'users.py',
    'python',
  );
  assert.match(generated.text, /pytest-asyncio/);
  assert.match(generated.text, /async def test_fetch_user_returns_expected_result/);
  assert.match(generated.text, /assert await fetch_user\(1\) == 0/);
});

test('JS sketch with no parameters still generates three cases', () => {
  const generated = generateTests(
    { name: 'logout', params: [], isAsync: false, isMethod: false },
    'auth.js',
    'javascript',
  );
  assert.match(generated.text, /assert\.equal\(logout\(\), 0\);/);
  assert.match(generated.text, /assert\.doesNotThrow\(\(\) => logout\(\)\);/);
});

test('signature parsing handles decorators, generics, and rejects control flow', () => {
  assert.deepEqual(
    parseFunctionSignature("@app.route('/x')\ndef handler(req):", 'python'),
    { name: 'handler', params: ['req'], isAsync: false, isMethod: false },
  );
  assert.deepEqual(
    parseFunctionSignature('function identity<T>(value: T) {', 'javascript'),
    { name: 'identity', params: ['value'], isAsync: false, isMethod: false },
  );
  assert.equal(parseFunctionSignature('if (ready) {', 'javascript'), undefined);
  assert.equal(parseFunctionSignature('while (running) {', 'javascript'), undefined);
});

test('python sketch for a hyphenated module uses importlib, not a syntax error', () => {
  const generated = generateTests(
    { name: 'add', params: ['a', 'b'], isAsync: false, isMethod: false },
    'my-math.py',
    'python',
  );
  assert.doesNotMatch(generated.text, /from my-math import/);
  assert.match(generated.text, /spec_from_file_location/);
});
