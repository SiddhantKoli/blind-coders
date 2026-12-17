/**
 * Lazy namespace tests — plain node:test, no VS Code host.
 * Run with: npm run test:unit   (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ifLazyLoaded, isLazyLoaded, lazyNamespace } from '../lazyModule';

class Widget {
  constructor(readonly name: string) {}
}

function makeModule() {
  return {
    VALUE: 42,
    Widget,
    greet(name: string): string {
      return `hello ${name}`;
    },
  };
}

test('lazyNamespace does not load until first access, then caches', () => {
  let loads = 0;
  const ns = lazyNamespace(() => {
    loads++;
    return makeModule();
  });
  assert.equal(loads, 0);
  assert.equal(isLazyLoaded(ns), false);
  assert.equal(ns.VALUE, 42);
  assert.equal(loads, 1);
  assert.equal(ns.greet('sam'), 'hello sam');
  assert.equal(loads, 1);
  assert.equal(isLazyLoaded(ns), true);
});

test('lazyNamespace keeps function identity, classes and instanceof', () => {
  const ns = lazyNamespace(makeModule);
  assert.equal(ns.greet, ns.greet);
  const widget = new ns.Widget('w');
  assert.equal(widget.name, 'w');
  assert.ok(widget instanceof ns.Widget);
});

test('ifLazyLoaded never loads a module just to clean it up', () => {
  let loads = 0;
  const ns = lazyNamespace(() => {
    loads++;
    return makeModule();
  });
  let cleaned = false;
  ifLazyLoaded(ns, () => {
    cleaned = true;
  });
  assert.equal(cleaned, false);
  assert.equal(loads, 0);
  void ns.VALUE;
  ifLazyLoaded(ns, () => {
    cleaned = true;
  });
  assert.equal(cleaned, true);
});

test('a throwing loader is retried on next access, not cached', () => {
  let attempts = 0;
  const ns = lazyNamespace(() => {
    attempts++;
    if (attempts === 1) {
      throw new Error('transient');
    }
    return makeModule();
  });
  assert.throws(() => ns.VALUE, /transient/);
  assert.equal(ns.VALUE, 42);
  assert.equal(attempts, 2);
});

test('extension activation stays lazy: only the voice core loads eagerly', () => {
  // Activation must not pay for GitHub/TDD/app-builder/scanner code
  // for commands never spoken, nor for the parser's ~98 phrase
  // modules before the first command is spoken. A new static value
  // import in extension.ts silently
  // grows startup for every user, so the eager set is pinned here;
  // adding to it is a deliberate, reviewed change to this list.
  const source = fs.readFileSync(
    path.join(__dirname, '..', '..', 'src', 'extension.ts'),
    'utf8',
  );
  const eager = new Set<string>();
  for (const match of source.matchAll(
    /^import\s+(?!type\b)[^;]*?from\s+'(\.[^']+)'/gm,
  )) {
    eager.add(match[1]);
  }
  const allowed = new Set([
    './lazyModule',
    './gradium',
    './audio',
    './offlineVoice',
    './offlineMatrix',
    './localModel',
    './sidebar',
    './gradiumKey',
    './sessionRecap',
    './onboarding',
    './spoken',
    './speechQueue',
    './terminalReader',
    './cues',
    './redact',
  ]);
  for (const mod of eager) {
    assert.ok(allowed.has(mod), `${mod} must load lazily, not at activation`);
  }
  // The heavy handler families are lazy namespaces, newest included.
  for (const mod of [
    './parser',
    './commands',
    './github',
    './jsonNavHandlers',
    './docReadHandlers',
    './importVoiceHandlers',
    './structuralHandlers',
    './workspaceSearchHandlers',
    './hoverHandlers',
    './foldHandlers',
    './blameHandlers',
  ]) {
    assert.ok(
      source.includes(`require('${mod}')`),
      `${mod} loads through a lazy require`,
    );
    assert.ok(!eager.has(mod), `${mod} is not eagerly imported`);
  }
});
