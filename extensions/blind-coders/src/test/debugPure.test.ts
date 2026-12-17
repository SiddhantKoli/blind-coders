/**
  * Debug pure-helper unit tests — plain node:test, no VS Code host.
  * Run with: npm run test:unit   (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addWatchExpression,
  fallbackLaunchConfigForFile,
  firstThreadId,
  formatBreakpointList,
  formatCallStack,
  formatDebugValue,
  formatVariables,
  formatWatchList,
  isValidBreakpointLine,
  parseScopes,
  parseStackFrames,
  parseVariables,
  pickLaunchConfig,
  pickVariableScope,
  removeWatchExpression,
  topFrameId,
} from '../debugPure';

test('formatBreakpointList names disabled, conditional and function breakpoints', () => {
  assert.equal(formatBreakpointList([]), 'No breakpoints set.');
  assert.equal(
    formatBreakpointList([], true),
    'No conditional breakpoints set.',
  );
  const spoken = formatBreakpointList([
    { file: 'auth.js', line: 5, enabled: true },
    { file: 'auth.js', line: 9, enabled: false, condition: 'count > 10' },
    { functionName: 'login', enabled: true },
  ]);
  assert.match(spoken, /3 breakpoints/);
  assert.match(spoken, /auth\.js line 5/);
  assert.match(spoken, /when count > 10 \(disabled\)/);
  assert.match(spoken, /function login/);
  const many = formatBreakpointList(
    Array.from({ length: 13 }, (_, i) => ({
      file: 'a.js',
      line: i + 1,
      enabled: true,
    })),
  );
  assert.match(many, /and 3 more/);
});

test('formatDebugValue speaks undefined and empty honestly', () => {
  assert.equal(formatDebugValue('count', { result: '42' }), 'count is 42.');
  assert.equal(formatDebugValue('x', undefined), 'x is undefined.');
  assert.equal(formatDebugValue('x', {}), 'x is undefined.');
  assert.equal(formatDebugValue('x', { result: '' }), 'x is an empty string.');
  assert.equal(formatDebugValue('x', { result: null }), 'x is null.');
  const long = formatDebugValue('x', { result: 'y'.repeat(500) });
  assert.ok(long.length < 230);
  assert.match(long, /…\.$/);
});

test('pickLaunchConfig skips compound and malformed entries', () => {
  const compound = { name: 'Full Stack', configurations: ['a', 'b'] };
  const real = { name: 'Node', type: 'node', request: 'launch' };
  assert.equal(pickLaunchConfig([compound, real]), real);
  assert.equal(pickLaunchConfig([compound]), undefined);
  assert.equal(pickLaunchConfig(undefined), undefined);
  assert.equal(pickLaunchConfig([]), undefined);
});

test('fallbackLaunchConfigForFile covers python and JS/TS variants', () => {
  assert.equal(fallbackLaunchConfigForFile('main.py')?.type, 'debugpy');
  assert.equal(fallbackLaunchConfigForFile('main.pyw')?.type, 'debugpy');
  for (const f of ['a.js', 'a.mjs', 'a.cjs', 'a.jsx', 'a.ts', 'a.tsx', 'a.mts']) {
    assert.equal(fallbackLaunchConfigForFile(f)?.type, 'node', f);
  }
  assert.equal(fallbackLaunchConfigForFile('main.rs'), undefined);
  assert.equal(fallbackLaunchConfigForFile('README.md'), undefined);
});

test('isValidBreakpointLine bounds spoken lines to the document', () => {
  assert.equal(isValidBreakpointLine(1, 10), true);
  assert.equal(isValidBreakpointLine(10, 10), true);
  assert.equal(isValidBreakpointLine(11, 10), false);
  assert.equal(isValidBreakpointLine(0, 10), false);
  assert.equal(isValidBreakpointLine(2.5, 10), false);
  assert.equal(isValidBreakpointLine(1, 0), false);
});

test('formatCallStack numbers frames innermost-first and caps at ten', () => {
  assert.match(formatCallStack([]), /empty/);
  const spoken = formatCallStack([
    { name: 'login', file: 'auth.js', line: 42 },
    { name: 'main', file: 'app.js', line: 7 },
    { name: '' },
  ]);
  assert.match(spoken, /Call stack, 3 frames/);
  assert.match(spoken, /1\. login in auth\.js line 42/);
  assert.match(spoken, /3\. anonymous/);
  const many = formatCallStack(
    Array.from({ length: 13 }, (_, i) => ({ name: `f${i}` })),
  );
  assert.match(many, /and 3 more frames/);
});

test('formatVariables caps, clips and names the scope', () => {
  assert.equal(formatVariables('Locals', []), 'No variables in Locals.');
  const spoken = formatVariables('Locals', [
    { name: 'count', value: '42' },
    { name: 'name', value: '' },
    { name: 'blob', value: 'x'.repeat(200) },
  ]);
  assert.match(spoken, /Locals, 3 variables/);
  assert.match(spoken, /count is 42/);
  assert.match(spoken, /name is an empty string/);
  assert.ok(spoken.length < 220);
  const many = formatVariables(
    'Locals',
    Array.from({ length: 18 }, (_, i) => ({ name: `v${i}`, value: '1' })),
  );
  assert.match(many, /and 3 more/);
});

test('pickVariableScope prefers locals over expensive globals', () => {
  const scopes = [
    { name: 'Global', variablesReference: 2, expensive: true },
    { name: 'Locals', variablesReference: 1, expensive: false },
  ];
  assert.equal(pickVariableScope(scopes)?.name, 'Locals');
  assert.equal(
    pickVariableScope([
      { name: 'Global', variablesReference: 2, expensive: true },
      { name: 'Closure', variablesReference: 3, expensive: false },
    ])?.name,
    'Closure',
  );
  assert.equal(
    pickVariableScope([{ name: 'Locals', variablesReference: 0, expensive: false }]),
    undefined,
  );
  assert.equal(pickVariableScope([]), undefined);
});

test('watch list add/remove is pure, deduped and capped', () => {
  const one = addWatchExpression([], ' count ');
  assert.deepEqual(one, { list: ['count'], added: true });
  assert.equal(addWatchExpression(one.list, 'count').reason, 'duplicate');
  assert.equal(addWatchExpression([], '  ').reason, 'empty');
  const full = Array.from({ length: 20 }, (_, i) => `v${i}`);
  assert.equal(addWatchExpression(full, 'extra').reason, 'full');
  assert.deepEqual(removeWatchExpression(['a', 'b'], '2'), {
    list: ['a'],
    removed: 'b',
  });
  assert.deepEqual(removeWatchExpression(['a', 'b'], 'a'), {
    list: ['b'],
    removed: 'a',
  });
  assert.equal(removeWatchExpression(['a'], '9').removed, undefined);
  assert.equal(removeWatchExpression(['a'], 'zzz').removed, undefined);
});

test('formatWatchList speaks values and failures honestly', () => {
  assert.match(formatWatchList([]), /watch list is empty/);
  const spoken = formatWatchList([
    { expression: 'count', value: '42' },
    { expression: 'user.name', error: true },
  ]);
  assert.match(spoken, /1\. count is 42/);
  assert.match(spoken, /2\. user\.name: could not be read/);
});

test('DAP response parsing tolerates malformed bodies', () => {
  assert.equal(firstThreadId({ threads: [{ id: 3 }] }), 3);
  assert.equal(firstThreadId({}), undefined);
  assert.equal(firstThreadId(undefined), undefined);
  const body = {
    stackFrames: [
      {
        id: 11,
        name: 'login',
        line: 42,
        source: { path: '/home/u/project/auth.js' },
      },
      { id: 12, name: 'main', source: { name: 'app.js' } },
      'junk',
    ],
  };
  assert.equal(topFrameId(body), 11);
  assert.deepEqual(parseStackFrames(body), [
    { name: 'login', file: 'auth.js', line: 42 },
    { name: 'main', file: 'app.js', line: undefined },
  ]);
  assert.deepEqual(parseStackFrames(null), []);
  assert.deepEqual(
    parseScopes({
      scopes: [
        { name: 'Locals', variablesReference: 1 },
        { name: 'Global', variablesReference: 2, expensive: true },
        { name: 'Broken' },
      ],
    }),
    [
      { name: 'Locals', variablesReference: 1, expensive: false },
      { name: 'Global', variablesReference: 2, expensive: true },
    ],
  );
  assert.deepEqual(
    parseVariables({
      variables: [
        { name: 'count', value: '42', type: 'number' },
        { value: 'noname' },
      ],
    }),
    [{ name: 'count', value: '42', type: 'number' }],
  );
});
