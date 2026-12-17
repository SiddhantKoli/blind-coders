/**
  * Cue-wiring unit tests — plain node:test, no VS Code host.
  * Run with: npm run test:unit   (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import { CueTracker, taskEndCue } from '../cues';

test('taskEndCue: build passed chimes, test failed buzzes, nothing else', () => {
  assert.equal(taskEndCue(0, 'build'), 'buildPassed');
  assert.equal(taskEndCue(1, 'test'), 'testFailed');
  assert.equal(taskEndCue(2, 'test'), 'testFailed');
  // A passing test plays no cue: there is no "test passed" tone.
  assert.equal(taskEndCue(0, 'test'), undefined);
  // A failing build plays no cue either — only a passed build chimes.
  assert.equal(taskEndCue(1, 'build'), undefined);
  // Terminated tasks (no exit code) never play a cue.
  assert.equal(taskEndCue(undefined, 'build'), undefined);
  assert.equal(taskEndCue(undefined, 'test'), undefined);
  // Other task groups never play a cue.
  assert.equal(taskEndCue(0, 'other'), undefined);
  assert.equal(taskEndCue(1, 'other'), undefined);
});

test('CueTracker plays errorFound only when the error count rises', () => {
  const tracker = new CueTracker();
  const uri = 'file:///workspace/src/auth.js';
  // First sight with errors: they just appeared, so the cue fires.
  assert.equal(tracker.diagnosticsCue(uri, 2), 'errorFound');
  // Same count again: no new errors, no cue.
  assert.equal(tracker.diagnosticsCue(uri, 2), undefined);
  // Errors fixed: silent.
  assert.equal(tracker.diagnosticsCue(uri, 1), undefined);
  assert.equal(tracker.diagnosticsCue(uri, 0), undefined);
  // One more error appears: cue fires again.
  assert.equal(tracker.diagnosticsCue(uri, 1), 'errorFound');
});

test('CueTracker tracks files independently', () => {
  const tracker = new CueTracker();
  assert.equal(tracker.diagnosticsCue('file:///a.js', 1), 'errorFound');
  assert.equal(tracker.diagnosticsCue('file:///b.js', 3), 'errorFound');
  assert.equal(tracker.diagnosticsCue('file:///a.js', 1), undefined);
  assert.equal(tracker.diagnosticsCue('file:///b.js', 2), undefined);
  tracker.forget('file:///a.js');
  assert.equal(tracker.diagnosticsCue('file:///a.js', 1), 'errorFound');
});

test('CueTracker ignores invalid counts and bounds its memory', () => {
  const tracker = new CueTracker();
  assert.equal(tracker.diagnosticsCue('file:///a.js', Number.NaN), undefined);
  assert.equal(tracker.diagnosticsCue('file:///a.js', -3), undefined);
  assert.equal(tracker.diagnosticsCue('file:///a.js', 1), 'errorFound');
  // Feeding far more files than the cap must not throw or grow forever:
  // the first file is evicted, so its errors read as new again.
  for (let i = 0; i < 600; i++) {
    tracker.diagnosticsCue(`file:///f${i}.js`, 0);
  }
  assert.equal(tracker.diagnosticsCue('file:///a.js', 1), 'errorFound');
});
