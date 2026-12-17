/**
 * Workspace-search phrase tests — plain node:test, no VS Code host.
 * English, Devanagari Hindi and Hinglish project searches, result
 * navigation by number and by step, negation, and the neighbouring
 * phrases workspace search must not steal (in-file find/replace,
 * symbol jumps, TODO listing, project summary).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVoiceCommand } from '../parser';

test('english workspace search phrases', () => {
  for (const phrase of [
    'search the project for login',
    'search workspace for login',
    'search the workspace for login',
    'search all files for login',
    'find login in all files',
    'find login in every file',
    'search for login in the project',
    'find login across the workspace',
    'search login in all files',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'searchWorkspace', text: 'login', language: 'en' },
      phrase,
    );
  }
  // Multi-word queries survive whole.
  assert.deepEqual(parseVoiceCommand('search the project for session token'), {
    type: 'searchWorkspace', text: 'session token', language: 'en',
  });
});

test('english result navigation', () => {
  assert.deepEqual(parseVoiceCommand('go to search result 3'), {
    type: 'goToSearchResult', number: 3, language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('go to search result three'), {
    type: 'goToSearchResult', number: 3, language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('search result 2'), {
    type: 'goToSearchResult', number: 2, language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('go to the third search result'), {
    type: 'goToSearchResult', number: 3, language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('next search result'), {
    type: 'nextSearchResult', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('previous search result'), {
    type: 'prevSearchResult', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('first search result'), {
    type: 'goToSearchResult', edge: 'first', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('last search result'), {
    type: 'goToSearchResult', edge: 'last', language: 'en',
  });
});

test('hindi and hinglish workspace search', () => {
  for (const phrase of [
    'पूरे प्रोजेक्ट में login ढूंढो',
    'सारी फ़ाइलों में login खोजो',
    'login पूरे प्रोजेक्ट में ढूंढो',
    'pure project mein login dhundho',
    'poore project mein login dhoondho',
    'saari files mein login khojo',
    'login pure project mein dhundho',
    'workspace mein login search karo',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'searchWorkspace', text: 'login', language: 'hi' },
      phrase,
    );
  }
});

test('hindi and hinglish result navigation', () => {
  assert.deepEqual(parseVoiceCommand('अगला search result'), {
    type: 'nextSearchResult', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('पिछला search result'), {
    type: 'prevSearchResult', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('agla search result'), {
    type: 'nextSearchResult', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('search result 3 पर जाओ'), {
    type: 'goToSearchResult', number: 3, language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('तीसरा search result पर जाओ'), {
    type: 'goToSearchResult', number: 3, language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('search result teen par jao'), {
    type: 'goToSearchResult', number: 3, language: 'hi',
  });
});

test('neighbours keep their intents', () => {
  // In-file search/replace is never hijacked into a project search.
  assert.deepEqual(parseVoiceCommand('find login in this file'), {
    type: 'findAll', text: 'login', scope: 'file',
  });
  assert.deepEqual(parseVoiceCommand('find login'), {
    type: 'findAll', text: 'login', scope: 'file',
  });
  assert.deepEqual(parseVoiceCommand('search for login'), {
    type: 'findAll', text: 'login', scope: 'file',
  });
  assert.deepEqual(parseVoiceCommand('इस फ़ाइल में login ढूंढो'), {
    type: 'findAll', text: 'login', scope: 'file',
  });
  assert.deepEqual(parseVoiceCommand('login is file mein dhoondho'), {
    type: 'findAll', text: 'login', scope: 'file',
  });
  assert.deepEqual(parseVoiceCommand('find all login'), {
    type: 'findAll', text: 'login', scope: 'workspace',
  });
  assert.deepEqual(parseVoiceCommand('next match'), { type: 'nextMatch' });
  assert.deepEqual(parseVoiceCommand('replace token with auth token'), {
    type: 'replace', from: 'token', to: 'auth token', scope: 'file',
  });
  assert.equal(parseVoiceCommand('find symbol login').type, 'goToSymbol');
  assert.equal(parseVoiceCommand('find references').type, 'findReferences');
  assert.equal(parseVoiceCommand('list todos in the workspace').type, 'listTodos');
  assert.equal(parseVoiceCommand('project summary').type, 'workspaceSummary');
  assert.equal(parseVoiceCommand('poore project ke todo padho').type, 'listTodos');
});

test('negations and scaffolding never search', () => {
  for (const phrase of [
    'do not search the project for login',
    "don't find login in all files",
    'never search workspace for login',
    'pure project mein login mat dhundho',
    'पूरे प्रोजेक्ट में login मत ढूंढो',
    'search the project for',
    'go to search result banana',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});
