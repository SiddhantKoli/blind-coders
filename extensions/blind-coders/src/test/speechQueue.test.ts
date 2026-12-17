/**
 * Speech queue tests — plain node:test, no VS Code host, no TTS.
 * The speaker is a mock whose utterances finish only when the test
 * releases them, so overlap (or its absence) is directly observable:
 * `started` records every utterance the mock began, in order.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { SpeechQueue } from '../speechQueue';
import type { SpeechOutcome } from '../speechQueue';

interface MockSpeaker {
  speak: (text: string, signal: AbortSignal) => Promise<void>;
  started: string[];
  signals: Map<string, AbortSignal>;
  /** Let the named utterance finish speaking. */
  release: (text: string) => void;
  /** Make the named utterance fail. */
  fail: (text: string, err: Error) => void;
}

function mockSpeaker(): MockSpeaker {
  const started: string[] = [];
  const signals = new Map<string, AbortSignal>();
  const waiting = new Map<
    string,
    { resolve: () => void; reject: (err: Error) => void }
  >();
  return {
    started,
    signals,
    speak: (text, signal) => {
      started.push(text);
      signals.set(text, signal);
      return new Promise<void>((resolve, reject) => {
        waiting.set(text, { resolve, reject });
      });
    },
    release: (text) => waiting.get(text)?.resolve(),
    fail: (text, err) => waiting.get(text)?.reject(err),
  };
}

/** Let queued microtasks (queue pump, promise settlement) run. */
const tick = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

test('concurrent utterances never overlap: one at a time, FIFO', async () => {
  const mock = mockSpeaker();
  const queue = new SpeechQueue(mock.speak);
  const outcomes: SpeechOutcome[] = [];
  const all = ['one', 'two', 'three'].map((text) =>
    queue.enqueue(text).then((outcome) => outcomes.push(outcome)),
  );
  await tick();
  assert.deepEqual(mock.started, ['one'], 'only the first starts');
  assert.equal(queue.speaking, true);
  assert.equal(queue.pendingCount, 2);

  mock.release('one');
  await tick();
  assert.deepEqual(mock.started, ['one', 'two']);
  mock.release('two');
  await tick();
  assert.deepEqual(mock.started, ['one', 'two', 'three']);
  mock.release('three');
  await Promise.all(all);
  assert.deepEqual(outcomes, ['spoken', 'spoken', 'spoken']);
  assert.equal(queue.speaking, false);
  assert.equal(queue.pendingCount, 0);
});

test('empty text resolves without reaching the speaker', async () => {
  const mock = mockSpeaker();
  const queue = new SpeechQueue(mock.speak);
  assert.equal(await queue.enqueue('   '), 'spoken');
  assert.deepEqual(mock.started, []);
});

test('stop cancels current + queued, aborts the signal, silences audio', async () => {
  const mock = mockSpeaker();
  let silenced = 0;
  const queue = new SpeechQueue(mock.speak, () => {
    silenced += 1;
  });
  const first = queue.enqueue('long readback');
  const second = queue.enqueue('queued reply');
  await tick();
  assert.deepEqual(mock.started, ['long readback']);

  assert.equal(queue.stop(), 2, 'current + one queued cancelled');
  assert.equal(await first, 'cancelled');
  assert.equal(await second, 'cancelled');
  assert.equal(mock.signals.get('long readback')?.aborted, true);
  assert.equal(silenced, 1, 'already-scheduled audio is recalled once');
  assert.equal(queue.speaking, false);
  assert.equal(queue.pendingCount, 0);

  // The cancelled speaker finishing late must not resurrect anything,
  // and the queue speaks normally afterwards.
  mock.release('long readback');
  const third = queue.enqueue('after stop');
  await tick();
  assert.deepEqual(mock.started, ['long readback', 'after stop']);
  mock.release('after stop');
  assert.equal(await third, 'spoken');
});

test('stop with nothing speaking cancels nothing and stays silent', async () => {
  const mock = mockSpeaker();
  let silenced = 0;
  const queue = new SpeechQueue(mock.speak, () => {
    silenced += 1;
  });
  assert.equal(queue.stop(), 0);
  assert.equal(silenced, 0);
});

test('a hung speaker cannot mute the queue after stop', async () => {
  const mock = mockSpeaker();
  const queue = new SpeechQueue(mock.speak);
  const hung = queue.enqueue('hung utterance'); // never released
  await tick();
  assert.equal(queue.stop(), 1);
  assert.equal(await hung, 'cancelled');
  const next = queue.enqueue('next command reply');
  await tick();
  assert.deepEqual(mock.started, ['hung utterance', 'next command reply']);
  mock.release('next command reply');
  assert.equal(await next, 'spoken');
});

test('error jumps ahead of queued normal utterances', async () => {
  const mock = mockSpeaker();
  const queue = new SpeechQueue(mock.speak);
  const current = queue.enqueue('current error', 'error');
  const normalA = queue.enqueue('normal a');
  const normalB = queue.enqueue('normal b');
  const error = queue.enqueue('build failed', 'error');
  await tick();
  assert.deepEqual(mock.started, ['current error']);

  mock.release('current error');
  await tick();
  assert.deepEqual(
    mock.started,
    ['current error', 'build failed'],
    'error speaks before the normals queued ahead of it',
  );
  mock.release('build failed');
  await tick();
  mock.release('normal a');
  await tick();
  mock.release('normal b');
  assert.deepEqual(await Promise.all([current, normalA, normalB, error]), [
    'spoken',
    'spoken',
    'spoken',
    'spoken',
  ]);
});

test('error preempts a speaking normal utterance', async () => {
  const mock = mockSpeaker();
  let silenced = 0;
  const queue = new SpeechQueue(mock.speak, () => {
    silenced += 1;
  });
  const readback = queue.enqueue('two minute readback');
  const queued = queue.enqueue('queued normal');
  await tick();
  assert.deepEqual(mock.started, ['two minute readback']);

  const error = queue.enqueue('tests failed', 'error');
  await tick();
  assert.equal(await readback, 'cancelled', 'readback is cut off');
  assert.equal(mock.signals.get('two minute readback')?.aborted, true);
  assert.equal(silenced, 1);
  assert.deepEqual(
    mock.started,
    ['two minute readback', 'tests failed'],
    'error starts immediately, ahead of the queued normal',
  );

  mock.release('tests failed');
  await tick();
  assert.deepEqual(mock.started, [
    'two minute readback',
    'tests failed',
    'queued normal',
  ]);
  mock.release('queued normal');
  assert.equal(await error, 'spoken');
  assert.equal(await queued, 'spoken');
});

test('errors never preempt errors, and keep FIFO among themselves', async () => {
  const mock = mockSpeaker();
  const queue = new SpeechQueue(mock.speak);
  const first = queue.enqueue('first error', 'error');
  const second = queue.enqueue('second error', 'error');
  await tick();
  assert.deepEqual(mock.started, ['first error']);
  assert.equal(mock.signals.get('first error')?.aborted, false);
  mock.release('first error');
  await tick();
  assert.deepEqual(mock.started, ['first error', 'second error']);
  mock.release('second error');
  assert.deepEqual(await Promise.all([first, second]), ['spoken', 'spoken']);
});

test('speaker failure rejects that caller only; queue keeps speaking', async () => {
  const mock = mockSpeaker();
  const queue = new SpeechQueue(mock.speak);
  const bad = queue.enqueue('will fail');
  const good = queue.enqueue('still spoken');
  await tick();
  mock.fail('will fail', new Error('tts down'));
  await assert.rejects(bad, /tts down/);
  await tick();
  assert.deepEqual(mock.started, ['will fail', 'still spoken']);
  mock.release('still spoken');
  assert.equal(await good, 'spoken');
});

test('late failure of a cancelled speaker is swallowed', async () => {
  const mock = mockSpeaker();
  const queue = new SpeechQueue(mock.speak);
  const cancelled = queue.enqueue('cancel me');
  await tick();
  queue.stop();
  assert.equal(await cancelled, 'cancelled');
  mock.fail('cancel me', new Error('stream closed'));
  await tick(); // an unhandled rejection here would fail the run
  const next = queue.enqueue('next');
  await tick();
  mock.release('next');
  assert.equal(await next, 'spoken');
});
