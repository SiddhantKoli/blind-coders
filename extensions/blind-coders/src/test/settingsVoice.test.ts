/**
 * Settings-by-voice pure helpers + parser phrases.
 * Plain node:test, no VS Code host. Run with: npm run test:unit
 * (after `npm run compile`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampFontSize,
  clampSpeechRate,
  formatCurrentSettings,
  languageLabel,
  nextSpeechRate,
  sapiRate,
  SPEECH_RATE_DEFAULT,
} from '../settingsVoicePure';
import { parseVoiceCommand } from '../parser';

test('clampSpeechRate keeps 80-400 wpm and defaults junk to 150', () => {
  assert.equal(clampSpeechRate(150), 150);
  assert.equal(clampSpeechRate(10), 80);
  assert.equal(clampSpeechRate(9999), 400);
  assert.equal(clampSpeechRate(175.6), 176);
  assert.equal(clampSpeechRate(undefined), SPEECH_RATE_DEFAULT);
  assert.equal(clampSpeechRate('fast'), SPEECH_RATE_DEFAULT);
  assert.equal(clampSpeechRate(Number.NaN), SPEECH_RATE_DEFAULT);
});

test('nextSpeechRate steps by 25 and stops at the limits', () => {
  assert.equal(nextSpeechRate(150, 'faster'), 175);
  assert.equal(nextSpeechRate(150, 'slower'), 125);
  assert.equal(nextSpeechRate(400, 'faster'), 400);
  assert.equal(nextSpeechRate(80, 'slower'), 80);
  assert.equal(nextSpeechRate(undefined, 'faster'), 175);
});

test('sapiRate maps wpm onto SAPI -10..10 with 150 as normal', () => {
  assert.equal(sapiRate(150), 0);
  assert.equal(sapiRate(175), 1);
  assert.equal(sapiRate(125), -1);
  assert.equal(sapiRate(400), 10);
  assert.equal(sapiRate(80), -3);
});

test('clampFontSize keeps 6-72 and defaults junk to 14', () => {
  assert.equal(clampFontSize(18), 18);
  assert.equal(clampFontSize(2), 6);
  assert.equal(clampFontSize(200), 72);
  assert.equal(clampFontSize(undefined), 14);
});

test('languageLabel names Hindi, English, auto and passes others through', () => {
  assert.equal(languageLabel('hi'), 'Hindi');
  assert.equal(languageLabel('hi-IN'), 'Hindi');
  assert.equal(languageLabel('en'), 'English');
  assert.equal(languageLabel('auto'), 'automatic detection');
  assert.equal(languageLabel(''), 'automatic detection');
  assert.equal(languageLabel('ta'), 'ta');
});

test('formatCurrentSettings speaks every voice-changeable setting', () => {
  const text = formatCurrentSettings({
    verbosity: 'brief',
    speechRate: 200,
    language: 'hi',
    theme: 'Default High Contrast',
    fontSize: 18,
    wordWrap: true,
    screenReaderMode: false,
    earconsEnabled: true,
    offlineFallback: false,
  });
  assert.match(text, /Verbosity brief/);
  assert.match(text, /Speech rate 200 words per minute, on-device voice/);
  assert.match(text, /Language Hindi/);
  assert.match(text, /Theme Default High Contrast, high contrast on/);
  assert.match(text, /Text size 18/);
  assert.match(text, /Word wrap on/);
  assert.match(text, /Screen reader mode off/);
  assert.match(text, /Sound cues on/);
  assert.match(text, /Offline fallback off/);
  assert.ok(text.length < 600, 'one TTS utterance');
});

test('parser: verbosity brief and normal', () => {
  for (const phrase of [
    'verbosity brief',
    'set verbosity to brief',
    'be brief',
    'talk less',
    'shorter confirmations',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'setVerbosity',
      verbosity: 'brief',
    }, phrase);
  }
  for (const phrase of [
    'verbosity normal',
    'set verbosity to normal',
    'normal verbosity',
    'talk normally',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'setVerbosity',
      verbosity: 'normal',
    }, phrase);
  }
});

test('parser: speech rate faster, slower and absolute', () => {
  assert.deepEqual(parseVoiceCommand('speak faster'), { type: 'speechRateFaster' });
  assert.deepEqual(parseVoiceCommand('talk faster'), { type: 'speechRateFaster' });
  assert.deepEqual(parseVoiceCommand('speak slower'), { type: 'speechRateSlower' });
  assert.deepEqual(parseVoiceCommand('talk slower'), { type: 'speechRateSlower' });
  assert.deepEqual(parseVoiceCommand('set speech rate to 200'), {
    type: 'setSpeechRate',
    rate: 200,
  });
  assert.deepEqual(parseVoiceCommand('speech rate two hundred'), {
    type: 'setSpeechRate',
    rate: 200,
  });
  assert.deepEqual(parseVoiceCommand('set speaking rate to 180 words per minute'), {
    type: 'setSpeechRate',
    rate: 180,
  });
});

test('parser: theme dark, light and high contrast', () => {
  assert.deepEqual(parseVoiceCommand('dark theme'), { type: 'setTheme', theme: 'dark' });
  assert.deepEqual(parseVoiceCommand('switch to dark theme'), { type: 'setTheme', theme: 'dark' });
  assert.deepEqual(parseVoiceCommand('light theme'), { type: 'setTheme', theme: 'light' });
  assert.deepEqual(parseVoiceCommand('use light mode'), { type: 'setTheme', theme: 'light' });
  assert.deepEqual(parseVoiceCommand('high contrast theme'), {
    type: 'setTheme',
    theme: 'highContrast',
  });
  // The older on/off phrases keep their intents.
  assert.deepEqual(parseVoiceCommand('turn on high contrast'), { type: 'highContrastOn' });
});

test('parser: absolute font size, bigger/smaller unchanged', () => {
  assert.deepEqual(parseVoiceCommand('set font size to 18'), { type: 'setFontSize', size: 18 });
  assert.deepEqual(parseVoiceCommand('font size eighteen'), { type: 'setFontSize', size: 18 });
  assert.deepEqual(parseVoiceCommand('set text size to 20'), { type: 'setFontSize', size: 20 });
  assert.deepEqual(parseVoiceCommand('make the text bigger'), { type: 'fontSizeBigger' });
});

test('parser: language Hindi and English', () => {
  assert.deepEqual(parseVoiceCommand('set language to hindi'), {
    type: 'setLanguage',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('switch language to english'), {
    type: 'setLanguage',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('speak hindi'), { type: 'setLanguage', language: 'hi' });
  assert.deepEqual(parseVoiceCommand('speak english'), { type: 'setLanguage', language: 'en' });
  // Translation keeps its own intent.
  assert.deepEqual(parseVoiceCommand('translate to hindi'), {
    type: 'startTranslation',
    targetLanguage: 'hi',
  });
});

test('parser: read current settings', () => {
  for (const phrase of [
    'read my settings',
    'what are my settings',
    'read current settings',
    'current settings',
    'settings',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'readSettings' }, phrase);
  }
  // Export/import keep theirs.
  assert.deepEqual(parseVoiceCommand('export my settings'), { type: 'exportSettings' });
});

test('parser: Hindi settings phrases (Devanagari)', () => {
  assert.deepEqual(parseVoiceCommand('मेरी सेटिंग्स पढ़ो'), { type: 'readSettings' });
  assert.deepEqual(parseVoiceCommand('सेटिंग्स क्या हैं'), { type: 'readSettings' });
  assert.deepEqual(parseVoiceCommand('कम बोलो'), { type: 'setVerbosity', verbosity: 'brief' });
  assert.deepEqual(parseVoiceCommand('सामान्य बोलो'), { type: 'setVerbosity', verbosity: 'normal' });
  assert.deepEqual(parseVoiceCommand('तेज़ बोलो'), { type: 'speechRateFaster' });
  assert.deepEqual(parseVoiceCommand('धीरे बोलो'), { type: 'speechRateSlower' });
  assert.deepEqual(parseVoiceCommand('डार्क थीम'), { type: 'setTheme', theme: 'dark' });
  assert.deepEqual(parseVoiceCommand('लाइट थीम'), { type: 'setTheme', theme: 'light' });
  assert.deepEqual(parseVoiceCommand('भाषा हिंदी करो'), { type: 'setLanguage', language: 'hi' });
  assert.deepEqual(parseVoiceCommand('भाषा अंग्रेज़ी करो'), { type: 'setLanguage', language: 'en' });
  assert.deepEqual(parseVoiceCommand('फ़ॉन्ट साइज़ अठारह करो'), { type: 'setFontSize', size: 18 });
  assert.deepEqual(parseVoiceCommand('बोलने की गति दो सौ करो'), { type: 'setSpeechRate', rate: 200 });
});

test('parser: Hindi settings phrases (Roman/Hinglish)', () => {
  assert.deepEqual(parseVoiceCommand('meri settings padho'), { type: 'readSettings' });
  assert.deepEqual(parseVoiceCommand('settings kya hain'), { type: 'readSettings' });
  assert.deepEqual(parseVoiceCommand('kam bolo'), { type: 'setVerbosity', verbosity: 'brief' });
  assert.deepEqual(parseVoiceCommand('tez bolo'), { type: 'speechRateFaster' });
  assert.deepEqual(parseVoiceCommand('dheere bolo'), { type: 'speechRateSlower' });
  assert.deepEqual(parseVoiceCommand('dark theme karo'), { type: 'setTheme', theme: 'dark' });
  assert.deepEqual(parseVoiceCommand('bhasha hindi karo'), { type: 'setLanguage', language: 'hi' });
  assert.deepEqual(parseVoiceCommand('bhasha english karo'), { type: 'setLanguage', language: 'en' });
  assert.deepEqual(parseVoiceCommand('font size atharah karo'), { type: 'setFontSize', size: 18 });
});
