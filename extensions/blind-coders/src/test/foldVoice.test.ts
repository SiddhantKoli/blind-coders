/**
 * Fold/unfold phrase tests — plain node:test, no VS Code host.
 * Every scope in English, Devanagari Hindi and Hinglish, named
 * functions, negation, and the neighbouring phrases folding must
 * not steal.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVoiceCommand } from '../parser';

test('english fold/unfold by scope', () => {
  assert.deepEqual(parseVoiceCommand('fold this function'), {
    type: 'foldCode', scope: 'function', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('unfold this function'), {
    type: 'unfoldCode', scope: 'function', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('collapse this block'), {
    type: 'foldCode', scope: 'block', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('expand this block'), {
    type: 'unfoldCode', scope: 'block', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('fold all'), {
    type: 'foldCode', scope: 'all', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('unfold everything'), {
    type: 'unfoldCode', scope: 'all', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('fold'), {
    type: 'foldCode', scope: 'here', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('unfold this'), {
    type: 'unfoldCode', scope: 'here', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('toggle fold'), {
    type: 'toggleFold', language: 'en',
  });
});

test('english named function, placeholder names stay at cursor', () => {
  assert.deepEqual(parseVoiceCommand('fold function login'), {
    type: 'foldCode', scope: 'function', name: 'login', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('unfold the fetch user function'), {
    type: 'unfoldCode', scope: 'function', name: 'fetch user', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('fold the function'), {
    type: 'foldCode', scope: 'function', language: 'en',
  });
});

test('english folded list', () => {
  for (const phrase of [
    'what is folded',
    "what's folded",
    'list folded regions',
    'which regions are folded',
    'how many folded regions',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'listFoldedRegions', language: 'en' },
      phrase,
    );
  }
});

test('hindi fold/unfold by scope, answered in hindi', () => {
  assert.deepEqual(parseVoiceCommand('इस फंक्शन को फोल्ड करो'), {
    type: 'foldCode', scope: 'function', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('इस फंक्शन को खोलो'), {
    type: 'unfoldCode', scope: 'function', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('इस ब्लॉक को फोल्ड करो'), {
    type: 'foldCode', scope: 'block', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('सब फोल्ड करो'), {
    type: 'foldCode', scope: 'all', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('सारा कोड खोलो'), {
    type: 'unfoldCode', scope: 'all', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('फोल्ड करो'), {
    type: 'foldCode', scope: 'here', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('क्या फोल्ड है'), {
    type: 'listFoldedRegions', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('login फंक्शन फोल्ड करो'), {
    type: 'foldCode', scope: 'function', name: 'login', language: 'hi',
  });
});

test('hinglish fold/unfold by scope, answered in hindi', () => {
  assert.deepEqual(parseVoiceCommand('is function ko fold karo'), {
    type: 'foldCode', scope: 'function', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('function unfold karo'), {
    type: 'unfoldCode', scope: 'function', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('is block ko fold karo'), {
    type: 'foldCode', scope: 'block', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('sab fold karo'), {
    type: 'foldCode', scope: 'all', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('saara code unfold karo'), {
    type: 'unfoldCode', scope: 'all', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('fold karo'), {
    type: 'foldCode', scope: 'here', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('kya fold hai'), {
    type: 'listFoldedRegions', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('login function fold karo'), {
    type: 'foldCode', scope: 'function', name: 'login', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('toggle fold karo'), {
    type: 'toggleFold', language: 'hi',
  });
});

test('negated fold asks never fold', () => {
  for (const phrase of [
    'do not fold this function',
    "don't unfold all",
    'function mat fold karo',
    'फंक्शन फोल्ड मत करो',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('folding does not steal neighbouring commands', () => {
  assert.equal(parseVoiceCommand('select this function').type, 'selectThisFunction');
  assert.equal(parseVoiceCommand('select this block').type, 'selectThisBlock');
  assert.equal(parseVoiceCommand('list functions').type, 'listFunctions');
  assert.equal(parseVoiceCommand('list folders').type, 'listFolders');
  assert.equal(parseVoiceCommand('फोल्डर दिखाओ').type, 'listFolders');
  assert.equal(parseVoiceCommand('folders dikhao').type, 'listFolders');
  assert.equal(parseVoiceCommand('open file auth').type, 'openFile');
  assert.equal(parseVoiceCommand('dictate fold this').type, 'dictate');
  // A bare noun is not a code scope.
  assert.equal(parseVoiceCommand('fold the laundry').type, 'unknown');
});
