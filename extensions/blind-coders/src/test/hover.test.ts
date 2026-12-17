/**
 * Hover / definition / references tests — pure formatting + phrase
 * parsing, plain node:test. The VS Code wiring is covered end to end
 * in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDefinitionJump,
  formatHover,
  formatPeek,
  formatReferences,
  hoverFailure,
  parseHoverContents,
  sortReferences,
  truncateSpeakable,
} from '../hoverPure';
import { parseHoverPhrase } from '../hoverPhrase';
import { parseVoiceCommand } from '../parser';

test('parseHoverContents splits a fenced TypeScript hover into type and docs', () => {
  const parts = parseHoverContents([
    '```typescript\nfunction login(user: string): string\n```',
    'Logs a user in and returns a token.',
  ]);
  assert.equal(parts.signature, 'function login(user: string): string');
  assert.equal(parts.docs, 'Logs a user in and returns a token.');
});

test('parseHoverContents handles signature and docs in one markdown blob', () => {
  const parts = parseHoverContents([
    '```typescript\nconst count: number\n```\n\n**How many** users are online.',
  ]);
  assert.equal(parts.signature, 'const count: number');
  assert.equal(parts.docs, 'How many users are online.');
});

test('parseHoverContents treats a plain declaration line as the type', () => {
  const parts = parseHoverContents([
    '(function) login(user: string): string Logs a user in.',
  ]);
  assert.equal(parts.signature, '(function) login(user: string): string');
  assert.equal(parts.docs, 'Logs a user in.');
});

test('parseHoverContents keeps docs-only hovers as docs, never invents a type', () => {
  const parts = parseHoverContents(['**Logs** a user in and `returns` a token.']);
  assert.equal(parts.signature, undefined);
  assert.equal(parts.docs, 'Logs a user in and returns a token.');
  assert.deepEqual(parseHoverContents([]), { signature: undefined, docs: undefined });
});

test('formatHover speaks type then docs, in English and Hindi', () => {
  const parts = { signature: 'function login(user: string): string', docs: 'Logs in.' };
  assert.equal(
    formatHover('login', parts),
    'login. Type: function login(user: string): string. Docs: Logs in.',
  );
  assert.match(formatHover('login', parts, 'hi'), /login। Type: function login/);
  assert.match(formatHover('login', parts, 'hi'), /जानकारी: Logs in\./);
  assert.match(formatHover('login', {}), /No hover information for login/);
  assert.match(formatHover('login', {}, 'hi'), /hover जानकारी नहीं है/);
});

test('truncateSpeakable cuts at a word boundary and marks the cut', () => {
  assert.equal(truncateSpeakable('short', 100), 'short');
  const long = truncateSpeakable('word '.repeat(60), 50);
  assert.ok(long.length <= 51);
  assert.ok(long.endsWith('…'));
});

test('formatDefinitionJump names the place and extra definitions', () => {
  assert.equal(
    formatDefinitionJump('login', { file: 'auth.js', line: 1 }, 1),
    'Jumped to the definition of login: auth.js, line 1.',
  );
  assert.match(
    formatDefinitionJump('login', { file: 'auth.js', line: 1 }, 3),
    /3 definitions found; this is the first/,
  );
  assert.match(
    formatDefinitionJump('login', { file: 'auth.js', line: 1 }, 1, 'hi'),
    /definition पर पहुँच गए: auth\.js, line 1/,
  );
});

test('formatPeek reads the definition in place and says the cursor stayed', () => {
  const spoken = formatPeek('login', { file: 'auth.js', line: 1 }, [
    { line: 1, text: 'function login(user) {' },
    { line: 2, text: '  const token = authenticate(user);' },
  ]);
  assert.match(spoken, /Peek at the definition of login, auth\.js line 1/);
  assert.match(spoken, /Line 1: function login\(user\) \{/);
  assert.match(spoken, /still where you were/);
  const hindi = formatPeek('login', { file: 'auth.js', line: 1 }, [
    { line: 1, text: 'function login(user) {' },
  ], 'hi');
  assert.match(hindi, /झलक/);
  assert.match(hindi, /definition par jao/);
});

test('sortReferences dedupes and puts the definition first', () => {
  const sorted = sortReferences([
    { file: 'index.ts', line: 2 },
    { file: 'auth.js', line: 1, isDefinition: true },
    { file: 'index.ts', line: 2 },
    { file: 'app.ts', line: 9 },
  ]);
  assert.deepEqual(
    sorted.map((p) => `${p.file}:${p.line}`),
    ['auth.js:1', 'app.ts:9', 'index.ts:2'],
  );
});

test('formatReferences counts uses apart from the definition, with previews', () => {
  const spoken = formatReferences('login', [
    { file: 'auth.js', line: 1, isDefinition: true },
    { file: 'index.ts', line: 2, preview: 'login("siddhant");' },
    { file: 'index.ts', line: 5, preview: 'login("guest");' },
  ]);
  assert.match(spoken, /login has 2 references in 1 file/);
  assert.match(spoken, /plus its definition in auth\.js, line 1/);
  assert.match(spoken, /index\.ts, line 2: login\("siddhant"\);/);
  const hindi = formatReferences('login', [
    { file: 'index.ts', line: 2 },
  ], 'hi');
  assert.match(hindi, /login के 1 references हैं, 1 file में/);
});

test('formatReferences caps the spoken list and says how many more', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({
    file: 'index.ts',
    line: i + 1,
  }));
  const spoken = formatReferences('login', many);
  assert.match(spoken, /20 references/);
  assert.match(spoken, /And 8 more\./);
});

test('formatReferences with only a definition says so plainly', () => {
  assert.match(
    formatReferences('login', [{ file: 'auth.js', line: 1, isDefinition: true }]),
    /no references — only its definition, auth\.js, line 1/,
  );
  assert.equal(formatReferences('login', []), 'No references found for login.');
});

test('hoverFailure speaks every failure in both languages', () => {
  assert.equal(hoverFailure('noFile'), 'No file is open.');
  assert.match(hoverFailure('noWord', 'hi'), /Cursor किसी नाम पर/);
  assert.match(hoverFailure('noDefinition', 'en', 'login'), /No definition found for login/);
  assert.match(hoverFailure('notFound', 'hi', 'login'), /login नाम का कोई symbol नहीं/);
});

// --- Phrase parsing --------------------------------------------------------

test('hover phrases: read hover / what type is this', () => {
  for (const phrase of [
    'read hover',
    'show hover',
    'hover',
    'what type is this',
    'what is the type of this',
    'read the type',
    'type of this',
    'what is this symbol',
  ]) {
    assert.deepEqual(parseHoverPhrase(phrase), { type: 'readHover' }, phrase);
  }
});

test('definition phrases, with and without a name', () => {
  assert.deepEqual(parseHoverPhrase('go to definition'), { type: 'goToDefinition' });
  assert.deepEqual(parseHoverPhrase('jump to definition'), { type: 'goToDefinition' });
  assert.deepEqual(parseHoverPhrase('go to the definition of login'), {
    type: 'goToDefinition',
    name: 'login',
  });
  assert.deepEqual(parseHoverPhrase('where is login defined'), {
    type: 'goToDefinition',
    name: 'login',
  });
});

test('reference phrases, with and without a name', () => {
  assert.deepEqual(parseHoverPhrase('find references'), { type: 'findReferences' });
  assert.deepEqual(parseHoverPhrase('find all references'), { type: 'findReferences' });
  assert.deepEqual(parseHoverPhrase('show references'), { type: 'findReferences' });
  assert.deepEqual(parseHoverPhrase('find references to login'), {
    type: 'findReferences',
    name: 'login',
  });
  assert.deepEqual(parseHoverPhrase('references to login'), {
    type: 'findReferences',
    name: 'login',
  });
});

test('peek phrases, with and without a name', () => {
  assert.deepEqual(parseHoverPhrase('peek definition'), { type: 'peekDefinition' });
  assert.deepEqual(parseHoverPhrase('peek at the definition'), { type: 'peekDefinition' });
  assert.deepEqual(parseHoverPhrase('peek definition of login'), {
    type: 'peekDefinition',
    name: 'login',
  });
});

test('hinglish phrases ask in Hindi and get Hindi back', () => {
  assert.deepEqual(parseHoverPhrase('hover batao'), {
    type: 'readHover',
    language: 'hi',
  });
  assert.deepEqual(parseHoverPhrase('iska type batao'), {
    type: 'readHover',
    language: 'hi',
  });
  assert.deepEqual(parseHoverPhrase('definition par jao'), {
    type: 'goToDefinition',
    language: 'hi',
  });
  assert.deepEqual(parseHoverPhrase('login ki definition par jao'), {
    type: 'goToDefinition',
    name: 'login',
    language: 'hi',
  });
  assert.deepEqual(parseHoverPhrase('references dikhao'), {
    type: 'findReferences',
    language: 'hi',
  });
  assert.deepEqual(parseHoverPhrase('login ke references dikhao'), {
    type: 'findReferences',
    name: 'login',
    language: 'hi',
  });
  assert.deepEqual(parseHoverPhrase('definition ki jhalak dikhao'), {
    type: 'peekDefinition',
    language: 'hi',
  });
});

test('negated and neighbouring phrases are not hijacked', () => {
  assert.equal(parseHoverPhrase('do not go to definition'), undefined);
  assert.equal(parseHoverPhrase('find login in this file'), undefined);
  assert.equal(parseHoverPhrase('go to function login'), undefined);
  assert.equal(parseHoverPhrase('where is this used'), undefined);
  assert.equal(parseHoverPhrase('what does this function do'), undefined);
});

test('parser routes hover phrases and Devanagari Hindi', () => {
  assert.deepEqual(parseVoiceCommand('what type is this'), { type: 'readHover' });
  assert.deepEqual(parseVoiceCommand('go to definition'), { type: 'goToDefinition' });
  assert.deepEqual(parseVoiceCommand('find references'), { type: 'findReferences' });
  assert.deepEqual(parseVoiceCommand('peek definition'), { type: 'peekDefinition' });
  assert.deepEqual(parseVoiceCommand('होवर बताओ'), {
    type: 'readHover',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('डेफिनिशन पर जाओ'), {
    type: 'goToDefinition',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('रेफरेंस दिखाओ'), {
    type: 'findReferences',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('डेफिनिशन की झलक दिखाओ'), {
    type: 'peekDefinition',
    language: 'hi',
  });
  // Neighbours keep their intents.
  assert.equal(parseVoiceCommand('go to function login').type, 'goToSymbol');
  assert.equal(parseVoiceCommand('where is this used').type, 'findUsages');
  assert.equal(parseVoiceCommand('find login in this file').type, 'findAll');
});
