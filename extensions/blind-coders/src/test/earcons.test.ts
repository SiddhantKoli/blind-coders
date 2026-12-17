/**
  * Earcon unit tests — plain node:test, no VS Code host, no API key, no mic.
  * Run with: npm run test:unit   (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EARCON_PATTERNS,
  EARCON_SAMPLE_RATE,
  earconDurationMs,
  earconPcm,
} from '../earcons';
import type { EarconKind } from '../earcons';

const KINDS: EarconKind[] = [
  'buildPassed',
  'testFailed',
  'errorFound',
  'commandAccepted',
  'listeningStarted',
];

test('every earcon has a pattern and a duration under one second', () => {
  for (const kind of KINDS) {
    assert.ok(EARCON_PATTERNS[kind].length > 0, kind);
    const ms = earconDurationMs(kind);
    assert.ok(ms > 0 && ms < 1000, `${kind} is ${ms} ms`);
  }
});

test('earcon PCM length matches its duration at 48 kHz', () => {
  for (const kind of KINDS) {
    const pcm = earconPcm(kind);
    const expectedSamples = Math.round(
      (earconDurationMs(kind) / 1000) * EARCON_SAMPLE_RATE,
    );
    assert.equal(pcm.length, expectedSamples * 2, kind);
  }
});

test('earcon PCM is audible but bounded, and starts near silence', () => {
  for (const kind of KINDS) {
    const pcm = earconPcm(kind);
    const view = new DataView(pcm.buffer);
    let max = 0;
    for (let i = 0; i < pcm.length / 2; i++) {
      max = Math.max(max, Math.abs(view.getInt16(i * 2, true)));
    }
    // 50% amplitude sine: peak near 16383, never near full scale.
    assert.ok(max > 8000, `${kind} peak ${max} is too quiet`);
    assert.ok(max <= 17000, `${kind} peak ${max} is too loud`);
    // Attack ramp: the very first sample is (near) zero, no click.
    assert.ok(Math.abs(view.getInt16(0, true)) < 100, kind);
  }
});

test('every earcon kind sounds different', () => {
  const pcms = KINDS.map((kind) => Buffer.from(earconPcm(kind)));
  for (let i = 0; i < pcms.length; i++) {
    for (let j = i + 1; j < pcms.length; j++) {
      assert.ok(
        !pcms[i].equals(pcms[j]),
        `${KINDS[i]} and ${KINDS[j]} produce identical PCM`,
      );
    }
  }
  // errorFound's middle note is silence: its middle samples are all zero.
  const errorPcm = earconPcm('errorFound');
  const errorView = new DataView(errorPcm.buffer);
  const gapStart = Math.round(0.09 * EARCON_SAMPLE_RATE);
  let gapSilent = true;
  for (let i = gapStart; i < gapStart + 100; i++) {
    if (errorView.getInt16(i * 2, true) !== 0) {
      gapSilent = false;
    }
  }
  assert.ok(gapSilent, 'errorFound should have a silent gap between beeps');
});

test('earcon synthesis is deterministic', () => {
  assert.ok(
    Buffer.from(earconPcm('buildPassed')).equals(
      Buffer.from(earconPcm('buildPassed')),
    ),
  );
});

test('earconPcm hands out copies so callers cannot corrupt the cache', () => {
  const first = earconPcm('commandAccepted');
  const snapshot = Buffer.from(first);
  first.fill(0);
  assert.deepEqual(Buffer.from(earconPcm('commandAccepted')), snapshot);
});
