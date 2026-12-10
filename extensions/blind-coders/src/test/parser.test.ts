/**
 * Parser unit tests — plain node:test, no VS Code host, no API key, no mic.
 * Run with: npm run test:unit   (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNumber, parseVoiceCommand, normalizeTranscript } from '../parser';

test('parseNumber handles digits and number words', () => {
  assert.equal(parseNumber('42'), 42);
  assert.equal(parseNumber('7'), 7);
  assert.equal(parseNumber('forty two'), 42);
  assert.equal(parseNumber('forty-two'), 42);
  assert.equal(parseNumber('one hundred and twenty three'), 123);
  assert.equal(parseNumber('two thousand and five'), 2005);
  assert.equal(parseNumber('seven'), 7);
  assert.equal(parseNumber('zero'), 0);
  assert.equal(parseNumber('ninety nine'), 99);
  assert.equal(parseNumber('auth'), undefined);
  assert.equal(parseNumber(''), undefined);
});

test('normalizeTranscript strips wake words and punctuation', () => {
  assert.equal(normalizeTranscript('  Hey blind coders open file auth. '), 'open file auth');
  assert.equal(normalizeTranscript('Please go to line 42!'), 'go to line 42');
  assert.equal(normalizeTranscript('okay read errors?'), 'read errors');
});

test('open file intents', () => {
  assert.deepEqual(parseVoiceCommand('open file auth.js'), {
    type: 'openFile',
    name: 'auth.js',
  });
  assert.deepEqual(parseVoiceCommand('open auth'), {
    type: 'openFile',
    name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('please open "package.json"'), {
    type: 'openFile',
    name: 'package.json',
  });
  // "open terminal" is a terminal command, not a file.
  assert.deepEqual(parseVoiceCommand('open terminal'), { type: 'showTerminal' });
});

test('go to line intents with digits and number words', () => {
  assert.deepEqual(parseVoiceCommand('go to line 42'), { type: 'goToLine', line: 42 });
  assert.deepEqual(parseVoiceCommand('go to line forty two'), {
    type: 'goToLine',
    line: 42,
  });
  assert.deepEqual(parseVoiceCommand('line one hundred and twenty three'), {
    type: 'goToLine',
    line: 123,
  });
  assert.deepEqual(parseVoiceCommand('goto 7'), { type: 'goToLine', line: 7 });
  assert.deepEqual(parseVoiceCommand('jump to line seven'), {
    type: 'goToLine',
    line: 7,
  });
  // A non-number after "line" is not a line jump.
  assert.equal(parseVoiceCommand('go to line auth').type, 'unknown');
});

test('go to symbol intents', () => {
  assert.deepEqual(parseVoiceCommand('go to function login'), {
    type: 'goToSymbol',
    name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('find symbol parseNumber'), {
    type: 'goToSymbol',
    name: 'parsenumber',
  });
  assert.deepEqual(parseVoiceCommand('go to class user service'), {
    type: 'goToSymbol',
    name: 'user service',
  });
});

test('read intents', () => {
  assert.deepEqual(parseVoiceCommand('read line'), { type: 'readLine' });
  assert.deepEqual(parseVoiceCommand('read this line'), { type: 'readLine' });
  assert.deepEqual(parseVoiceCommand('read selection'), { type: 'readSelection' });
  assert.deepEqual(parseVoiceCommand('read this'), { type: 'readSelection' });
  assert.deepEqual(parseVoiceCommand('read file'), { type: 'readFile' });
  assert.deepEqual(parseVoiceCommand('read whole file'), { type: 'readFile' });
  assert.deepEqual(parseVoiceCommand('read errors'), { type: 'readProblems' });
  assert.deepEqual(parseVoiceCommand("what's wrong"), { type: 'readProblems' });
  assert.deepEqual(parseVoiceCommand('next error'), { type: 'nextError' });
  assert.deepEqual(parseVoiceCommand('previous problem'), { type: 'prevError' });
  assert.deepEqual(parseVoiceCommand('prev error'), { type: 'prevError' });
});

test('run / test / build intents', () => {
  assert.deepEqual(parseVoiceCommand('run tests'), { type: 'runTests' });
  assert.deepEqual(parseVoiceCommand('run the tests'), { type: 'runTests' });
  assert.deepEqual(parseVoiceCommand('build'), { type: 'build' });
  assert.deepEqual(parseVoiceCommand('build project'), { type: 'build' });
  assert.deepEqual(parseVoiceCommand('run'), { type: 'run' });
  assert.deepEqual(parseVoiceCommand('run this file'), { type: 'run' });
});

test('file and panel intents', () => {
  assert.deepEqual(parseVoiceCommand('save'), { type: 'save' });
  assert.deepEqual(parseVoiceCommand('save file'), { type: 'save' });
  assert.deepEqual(parseVoiceCommand('close editor'), { type: 'closeEditor' });
  assert.deepEqual(parseVoiceCommand('show terminal'), { type: 'showTerminal' });
  assert.deepEqual(parseVoiceCommand('toggle sidebar'), { type: 'toggleSidebar' });
  assert.deepEqual(parseVoiceCommand('hide panel'), { type: 'togglePanel' });
});

test('dictate and translation intents', () => {
  assert.deepEqual(parseVoiceCommand('dictate hello world'), {
    type: 'dictate',
    text: 'hello world',
  });
  assert.deepEqual(parseVoiceCommand('type const x equals 5'), {
    type: 'dictate',
    text: 'const x equals 5',
  });
  assert.deepEqual(parseVoiceCommand('translate'), { type: 'startTranslation' });
  assert.deepEqual(parseVoiceCommand('start translating'), {
    type: 'startTranslation',
  });
  assert.deepEqual(parseVoiceCommand('stop translating'), {
    type: 'stopTranslation',
  });
});

test('stop listening', () => {
  assert.deepEqual(parseVoiceCommand('stop listening'), { type: 'stopListening' });
  assert.deepEqual(parseVoiceCommand('stop'), { type: 'stopListening' });
});

test('unknown commands stay unknown', () => {
  const intent = parseVoiceCommand('make me a sandwich');
  assert.equal(intent.type, 'unknown');
  if (intent.type === 'unknown') {
    assert.equal(intent.raw, 'make me a sandwich');
  }
  assert.equal(parseVoiceCommand('').type, 'unknown');
  assert.equal(parseVoiceCommand('   ').type, 'unknown');
});
