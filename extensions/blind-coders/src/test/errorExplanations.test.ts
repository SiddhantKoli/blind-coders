/**
  * Error-explanation unit tests — plain node:test, no VS Code host.
  * Run with: npm run test:unit   (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  explainErrorMessage,
  formatExplanation,
} from '../errorExplanations';

test('TypeScript cannot-find-name names the missing symbol', () => {
  const found = explainErrorMessage(
    "TS2304: Cannot find name 'userName'.",
  );
  assert.ok(found);
  assert.equal(found.title, 'Cannot find name userName');
  assert.match(found.meaning, /userName/);
  assert.match(found.meaning, /cannot find where it was declared/);
  assert.ok(found.checks.length >= 2);
  assert.match(found.checks[0], /spelling/);
});

test('TypeScript cannot-find-module suggests install or path fix', () => {
  const found = explainErrorMessage(
    "TS2307: Cannot find module './auth'.",
  );
  assert.ok(found);
  assert.match(found.meaning, /\.\/auth/);
  assert.ok(found.checks.some((c) => /npm install/.test(c)));
});

test('TypeScript property-does-not-exist names property and type', () => {
  const found = explainErrorMessage(
    "TS2339: Property 'token' does not exist on type 'User'.",
  );
  assert.ok(found);
  assert.equal(found.title, 'Property token does not exist');
  assert.match(found.meaning, /token/);
  assert.match(found.meaning, /User/);
});

test('TypeScript wrong-type assignment names both types', () => {
  const found = explainErrorMessage(
    "TS2322: Type 'string' is not assignable to type 'number'.",
  );
  assert.ok(found);
  assert.match(found.meaning, /string/);
  assert.match(found.meaning, /number/);
});

test('TypeScript wrong argument type', () => {
  const found = explainErrorMessage(
    "TS2345: Argument of type 'string' is not assignable to parameter of type 'number'.",
  );
  assert.ok(found);
  assert.match(found.meaning, /string/);
  assert.match(found.meaning, /number/);
});

test('missing semicolon and expected-token syntax errors', () => {
  const semi = explainErrorMessage('Missing semicolon');
  assert.ok(semi);
  assert.match(semi.meaning, /semicolon/);
  const expected = explainErrorMessage("TS1005: '}' expected.");
  assert.ok(expected);
  assert.match(expected.meaning, /\}/);
  const token = explainErrorMessage("SyntaxError: Unexpected token '}'");
  assert.ok(token);
  assert.match(token.meaning, /\}/);
  const eof = explainErrorMessage('SyntaxError: Unexpected end of input');
  assert.ok(eof);
  assert.match(eof.meaning, /never closed/);
});

test('reference errors name the undefined symbol', () => {
  const found = explainErrorMessage('ReferenceError: count is not defined');
  assert.ok(found);
  assert.equal(found.title, 'count is not defined');
  assert.match(found.meaning, /count/);
  // The diagnostic spelling ('user' is not defined) matches too.
  const diag = explainErrorMessage("'user' is not defined");
  assert.ok(diag);
  assert.equal(diag.title, 'user is not defined');
});

test('cannot read property of undefined names the property', () => {
  const found = explainErrorMessage(
    "TypeError: Cannot read properties of undefined (reading 'token')",
  );
  assert.ok(found);
  assert.equal(found.title, 'Cannot read token of undefined');
  assert.match(found.meaning, /token/);
  assert.ok(found.checks.some((c) => /return/.test(c)));
  const old = explainErrorMessage(
    "TypeError: Cannot read property 'name' of undefined",
  );
  assert.ok(old);
  assert.equal(old.title, 'Cannot read name of undefined');
  const nul = explainErrorMessage(
    "TypeError: Cannot read properties of null (reading 'id')",
  );
  assert.ok(nul);
  assert.equal(nul.title, 'Cannot read id of null');
});

test('is-not-a-function and stack overflow', () => {
  const found = explainErrorMessage('TypeError: login is not a function');
  assert.ok(found);
  assert.equal(found.title, 'login is not a function');
  const stack = explainErrorMessage(
    'RangeError: Maximum call stack size exceeded',
  );
  assert.ok(stack);
  assert.match(stack.meaning, /calling itself/);
  assert.match(stack.checks[0], /stopping condition/);
});

test('Node and OS errors: module, file, permission, port', () => {
  const mod = explainErrorMessage(
    "Error: Cannot find module 'express'",
  );
  assert.ok(mod);
  assert.match(mod.meaning, /express/);
  const noent = explainErrorMessage(
    "ENOENT: no such file or directory, open '/tmp/missing.txt'",
  );
  assert.ok(noent);
  assert.equal(noent.title, 'No such file or directory');
  const acc = explainErrorMessage(
    "EACCES: permission denied, open '/etc/passwd'",
  );
  assert.ok(acc);
  assert.equal(acc.title, 'Permission denied');
  const port = explainErrorMessage(
    'Error: listen EADDRINUSE: address already in use :::3000',
  );
  assert.ok(port);
  assert.equal(port.title, 'Address already in use');
});

test('unknown messages and empty input return undefined', () => {
  assert.equal(explainErrorMessage('Unused variable'), undefined);
  assert.equal(
    explainErrorMessage('Something completely unfamiliar happened'),
    undefined,
  );
  assert.equal(explainErrorMessage(''), undefined);
  assert.equal(explainErrorMessage('   '), undefined);
});

test('formatExplanation renders raw message, meaning and checks', () => {
  const found = explainErrorMessage('ReferenceError: count is not defined');
  assert.ok(found);
  const spoken = formatExplanation(found, 'ReferenceError: count is not defined');
  assert.match(spoken, /The error says: ReferenceError: count is not defined/);
  assert.match(spoken, /In plain language:/);
  assert.match(spoken, /What to check: 1\./);
  assert.match(spoken, /2\./);
});
