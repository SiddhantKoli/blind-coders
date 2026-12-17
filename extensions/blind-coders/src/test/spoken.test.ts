/**
 * Spoken-text splitting tests — plain node:test, no VS Code host.
 * Long readback must reach TTS in short utterances (30 s cap per
 * utterance on both voice paths) without losing or reordering text.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_SPOKEN_CHARS,
  listeningPrompt,
  readChunkFooter,
  resolveVerbosity,
  splitSpokenText,
  unknownCommandMessage,
} from '../spoken';

const squash = (text: string): string => text.replace(/\s+/g, '');

test('short text is one unchanged chunk, empty text is none', () => {
  assert.deepEqual(splitSpokenText('Saved.'), ['Saved.']);
  assert.deepEqual(splitSpokenText(''), []);
  assert.deepEqual(splitSpokenText('  \n '), []);
});

test('a 40-line file chunk splits under the cap with nothing lost', () => {
  const lines = Array.from(
    { length: 40 },
    (_, i) => `const value${i} = computeSomething(argument${i}, otherArgument);`,
  );
  const text = `Reading auth.ts, lines 1 to 40 of 200. ${lines.join('\n')} Line 40 of 200.`;
  const chunks = splitSpokenText(text);
  assert.ok(chunks.length > 1, 'long readback is chunked');
  for (const chunk of chunks) {
    assert.ok(chunk.length <= MAX_SPOKEN_CHARS, `chunk is ${chunk.length} chars`);
  }
  assert.equal(squash(chunks.join('\n')), squash(text), 'order and content preserved');
});

test('one very long line splits at sentences, then words', () => {
  const text = `${'This is a sentence about the code. '.repeat(60)}The end.`;
  const chunks = splitSpokenText(text);
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= MAX_SPOKEN_CHARS);
  }
  assert.equal(squash(chunks.join(' ')), squash(text));
});

test('a single huge token is hard-split rather than dropped', () => {
  const text = 'x'.repeat(1500);
  const chunks = splitSpokenText(text);
  assert.equal(chunks.join(''), text);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= MAX_SPOKEN_CHARS);
  }
});

test('custom cap is honoured', () => {
  const chunks = splitSpokenText('one two three four five six seven', 10);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 10, `chunk "${chunk}"`);
  }
  assert.equal(squash(chunks.join(' ')), squash('one two three four five six seven'));
});


test('verbosity defaults to normal and only brief shortens prompts', () => {
  assert.equal(resolveVerbosity('brief'), 'brief');
  assert.equal(resolveVerbosity('normal'), 'normal');
  assert.equal(resolveVerbosity(undefined), 'normal');
  assert.equal(resolveVerbosity('quiet'), 'normal');
  assert.equal(listeningPrompt('brief', false), 'Listening.');
  assert.match(listeningPrompt('normal', false), /Say help/);
  // Offline always keeps how to stop, even in brief mode.
  assert.match(listeningPrompt('brief', true), /Ctrl Alt Space again to stop/);
  assert.ok(
    unknownCommandMessage('flibberty', 'brief').length <
      unknownCommandMessage('flibberty', 'normal').length,
  );
  assert.match(unknownCommandMessage('flibberty', 'brief'), /Say help/);
  assert.equal(readChunkFooter(40, 200, 'brief'), ' Line 40 of 200.');
  assert.match(readChunkFooter(40, 200, 'normal'), /continue reading/);
  assert.equal(readChunkFooter(200, 200, 'brief'), ' End of file.');
});
