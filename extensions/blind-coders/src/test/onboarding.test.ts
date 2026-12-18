/**
 * First-run onboarding tests — plain node:test, no VS Code host.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { formatWelcome, shouldSpeakWelcome } from '../onboarding';
import { parseVoiceCommand } from '../parser';
import { MAX_SPOKEN_CHARS, splitSpokenText } from '../spoken';

test('welcome is spoken once, only when never marked seen', () => {
  assert.equal(shouldSpeakWelcome(undefined), true);
  assert.equal(shouldSpeakWelcome(false), true);
  assert.equal(shouldSpeakWelcome(true), false);
});

test('welcome teaches push-to-talk, help, and a first command', () => {
  for (const state of [
    {},
    { hasGradiumKey: true },
    { hasGradiumKey: false, offlineTtsAvailable: true },
    { hasGradiumKey: false, offlineTtsAvailable: false },
  ]) {
    const spoken = formatWelcome(state);
    assert.match(spoken, /hold Space to talk/);
    assert.match(spoken, /Double-tap Space/);
    assert.match(spoken, /Control Alt Space/);
    assert.match(spoken, /light mode/);
    assert.match(spoken, /large text on/);
    assert.match(spoken, /open file/);
    assert.match(spoken, /list errors/);
    assert.match(spoken, /what changed/);
    assert.match(spoken, /stop speaking/);
    assert.match(spoken, /Hindi mein bolo/);
    assert.match(spoken, /start tutorial/);
    assert.match(spoken, /Say help/);
    assert.match(spoken, /read file/);
    assert.match(spoken, /getting started/);
    assert.match(spoken, /Press 1 and 2 together/);
    // Optional keys are named as optional paths, with the exact
    // palette command for the free Gemini key.
    assert.match(spoken, /No setup needed/);
    assert.match(spoken, /optional/);
    for (const chunk of splitSpokenText(spoken)) {
      assert.ok(chunk.length <= MAX_SPOKEN_CHARS);
    }
  }
});

test('welcome states the actual key situation, not a generic one', () => {
  assert.match(formatWelcome({ hasGradiumKey: true }), /listening is ready/);
  assert.match(
    formatWelcome({ hasGradiumKey: false, offlineTtsAvailable: true }),
    /offline voice is bundled/,
  );
  assert.match(
    formatWelcome({ hasGradiumKey: false, offlineTtsAvailable: false }),
    /No setup needed for basic commands/,
  );
});

test('getting started replays the welcome by voice', () => {
  assert.deepEqual(parseVoiceCommand('getting started'), { type: 'welcome' });
  assert.deepEqual(parseVoiceCommand('welcome tour'), { type: 'welcome' });
});
