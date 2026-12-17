/**
  * Debug pure-helper unit tests — plain node:test, no VS Code host.
  * Run with: npm run test:unit   (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fallbackLaunchConfigForFile,
  formatBreakpointList,
  formatDebugValue,
  pickLaunchConfig,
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
