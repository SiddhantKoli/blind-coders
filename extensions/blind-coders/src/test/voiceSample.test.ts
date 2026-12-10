/**
  * Voice-sample validation unit tests — plain node:test, no VS Code host.
  * Run with: npm run test:unit   (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateVoiceSample,
  sampleInputFormat,
  buildVoiceCreateOptions,
  MAX_SAMPLE_BYTES,
} from '../voiceSample';

test('validateVoiceSample accepts wav and mp3 of a sensible size', () => {
  assert.equal(validateVoiceSample('my-voice.wav', 500_000), undefined);
  assert.equal(validateVoiceSample('MY-VOICE.MP3', 2_000_000), undefined);
});

test('validateVoiceSample rejects unsupported formats', () => {
  assert.match(validateVoiceSample('voice.ogg', 500_000) ?? '', /\.wav or \.mp3/);
  assert.match(validateVoiceSample('voice.txt', 500_000) ?? '', /\.wav or \.mp3/);
  assert.match(validateVoiceSample('voice', 500_000) ?? '', /\.wav or \.mp3/);
});

test('validateVoiceSample rejects too-short and too-large samples', () => {
  assert.match(validateVoiceSample('voice.wav', 100) ?? '', /too short/);
  assert.match(
    validateVoiceSample('voice.wav', MAX_SAMPLE_BYTES + 1) ?? '',
    /too large/,
  );
});

test('sampleInputFormat infers wav/mp3 and nothing else', () => {
  assert.equal(sampleInputFormat('a.wav'), 'wav');
  assert.equal(sampleInputFormat('a.MP3'), 'mp3');
  assert.equal(sampleInputFormat('a.ogg'), undefined);
});

test('buildVoiceCreateOptions names the voice and drops auto language', () => {
  assert.deepEqual(buildVoiceCreateOptions('/tmp/my-voice.wav', 'hi'), {
    language: 'hi',
    name: 'My voice',
    filename: 'my-voice.wav',
    inputFormat: 'wav',
  });
  assert.deepEqual(buildVoiceCreateOptions('/tmp/my-voice.mp3', 'auto'), {
    language: undefined,
    name: 'My voice',
    filename: 'my-voice.mp3',
    inputFormat: 'mp3',
  });
});
