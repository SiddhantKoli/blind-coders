/**
 * Index cache / concurrency tests — plain node:test, mocked loads.
 * No VS Code host, no real filesystem: the loader is a counter.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncCache, mapWithConcurrency } from '../indexCache';

test('mapWithConcurrency caps in-flight work and keeps order', async () => {
  let inFlight = 0;
  let peak = 0;
  const items = Array.from({ length: 50 }, (_, i) => i);
  const results = await mapWithConcurrency(items, 8, async (item) => {
    inFlight++;
    peak = Math.max(peak, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 1));
    inFlight--;
    return item * 2;
  });
  assert.deepEqual(results, items.map((i) => i * 2));
  assert.ok(peak <= 8, `peak in-flight was ${peak}`);
  assert.ok(peak > 1, 'work actually overlaps');
});

test('mapWithConcurrency handles empty and single-item lists', async () => {
  assert.deepEqual(await mapWithConcurrency([], 16, async (x) => x), []);
  assert.deepEqual(await mapWithConcurrency([7], 16, async (x) => x + 1), [8]);
});

test('cache serves repeat questions without rebuilding', async () => {
  const cache = new AsyncCache<string>();
  let loads = 0;
  const load = async (): Promise<string> => `index-${++loads}`;
  assert.equal(await cache.get('/repo', load), 'index-1');
  assert.equal(await cache.get('/repo', load), 'index-1');
  assert.equal(loads, 1, 'second question reuses the built index');
  // A different workspace root rebuilds.
  assert.equal(await cache.get('/other', load), 'index-2');
});

test('overlapping questions share one in-flight build', async () => {
  const cache = new AsyncCache<string>();
  let loads = 0;
  const load = async (): Promise<string> => {
    loads++;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return 'index';
  };
  const [a, b] = await Promise.all([
    cache.get('/repo', load),
    cache.get('/repo', load),
  ]);
  assert.equal(a, 'index');
  assert.equal(b, 'index');
  assert.equal(loads, 1);
});

test('invalidation forces a rebuild (edited files are never stale)', async () => {
  const cache = new AsyncCache<string>();
  let loads = 0;
  const load = async (): Promise<string> => `index-${++loads}`;
  assert.equal(await cache.get('/repo', load), 'index-1');
  cache.invalidate();
  assert.equal(await cache.get('/repo', load), 'index-2');
});

test('invalidating during a load does not cache the stale result', async () => {
  const cache = new AsyncCache<string>();
  let loads = 0;
  let release: (() => void) | undefined;
  const slowLoad = (): Promise<string> =>
    new Promise((resolve) => {
      loads++;
      release = () => resolve(`index-${loads}`);
    });
  const pending = cache.get('/repo', slowLoad);
  cache.invalidate(); // a file changed mid-build
  release?.();
  assert.equal(await pending, 'index-1', 'the asker still gets an answer');
  // But the next question rebuilds instead of serving stale text.
  assert.equal(
    await cache.get('/repo', async () => `index-${++loads}`),
    'index-2',
  );
});
