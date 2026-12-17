/**
 * Lazy namespace tests — plain node:test, no VS Code host.
 * Run with: npm run test:unit   (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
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
