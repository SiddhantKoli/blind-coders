/**
 * Dictation code-speak tests — plain node:test, no VS Code host.
 * Run with: npm run test:unit   (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { expandDictation } from '../dictatePure';

test('plain dictation passes through unchanged', () => {
  assert.equal(expandDictation('hello world'), 'hello world');
  assert.equal(expandDictation('  please  '), 'please');
  assert.equal(expandDictation(''), '');
});

test('spoken punctuation becomes punctuation with prose spacing', () => {
  assert.equal(
    expandDictation('hello comma world period'),
    'hello, world.',
  );
  assert.equal(
    expandDictation('wait semicolon really question mark yes exclamation mark'),
    'wait; really? yes!',
  );
  assert.equal(expandDictation('note colon check this'), 'note: check this');
});

test('code speak writes a call with brackets, quotes and semicolon', () => {
  assert.equal(
    expandDictation(
      'console dot log open paren double quote hi double quote close paren semicolon',
    ),
    'console.log("hi");',
  );
  assert.equal(
    expandDictation('items open bracket 0 close bracket'),
    'items[0]',
  );
  assert.equal(
    expandDictation('open brace name colon double quote x double quote close brace'),
    '{name: "x"}',
  );
});

test('operators are spaced, longest name wins', () => {
  assert.equal(expandDictation('count equals count plus 1'), 'count = count + 1');
  assert.equal(expandDictation('a double equals b'), 'a == b');
  assert.equal(expandDictation('a triple equals b'), 'a === b');
  assert.equal(expandDictation('a not equal to b'), 'a != b');
  assert.equal(
    expandDictation('x greater than or equal to 5'),
    'x >= 5',
  );
  assert.equal(expandDictation('x less than 5'), 'x < 5');
  assert.equal(expandDictation('fn arrow x'), 'fn => x');
  assert.equal(expandDictation('i plus plus'), 'i++');
  assert.equal(expandDictation('total plus equals price'), 'total += price');
});

test('unary minus hugs its operand after an operator', () => {
  assert.equal(expandDictation('x equals minus 5'), 'x = -5');
  assert.equal(expandDictation('a minus b'), 'a - b');
});

test('identifier and path joiners hug both sides', () => {
  assert.equal(expandDictation('user underscore name'), 'user_name');
  assert.equal(expandDictation('my hyphen file'), 'my-file');
  assert.equal(expandDictation('src slash auth dot ts'), 'src/auth.ts');
  assert.equal(expandDictation('a backslash b'), 'a\\b');
});

test('quotes toggle open and close', () => {
  assert.equal(
    expandDictation('say double quote hello world double quote now'),
    'say "hello world" now',
  );
  assert.equal(
    expandDictation('single quote x single quote'),
    "'x'",
  );
  assert.equal(expandDictation('backtick name backtick'), '`name`');
});

test('layout names insert breaks', () => {
  assert.equal(expandDictation('one new line two'), 'one\ntwo');
  assert.equal(expandDictation('one new paragraph two'), 'one\n\ntwo');
  assert.equal(expandDictation('a tab b'), 'a\tb');
});

test('literal keeps the symbol name as words', () => {
  assert.equal(
    expandDictation('the literal comma is a punctuation mark'),
    'the comma is a punctuation mark',
  );
  assert.equal(
    expandDictation('write literal double quote here'),
    'write double quote here',
  );
});

test('Hindi punctuation and operator names expand', () => {
  assert.equal(
    expandDictation('नमस्ते अल्पविराम दुनिया पूर्ण विराम'),
    'नमस्ते, दुनिया.',
  );
  assert.equal(expandDictation('x बराबर 5 जोड़ 3'), 'x = 5 + 3');
  assert.equal(
    expandDictation('log खुला ब्रैकेट x बंद ब्रैकेट'),
    'log(x)',
  );
  assert.equal(expandDictation('एक नई लाइन दो'), 'एक\nदो');
});

test('Roman Hindi punctuation and operator names expand', () => {
  assert.equal(
    expandDictation('hello alpviram world poorn viram'),
    'hello, world.',
  );
  assert.equal(expandDictation('x barabar 5 jod 3'), 'x = 5 + 3');
  assert.equal(
    expandDictation('log khula bracket x band bracket'),
    'log(x)',
  );
  assert.equal(expandDictation('ek nayi line do'), 'ek\ndo');
});

test('camel case and snake case convert the dictated name', () => {
  assert.equal(expandDictation('camel case user name'), 'userName');
  assert.equal(expandDictation('snake case user name'), 'user_name');
  assert.equal(expandDictation('pascal case user service'), 'UserService');
  assert.equal(expandDictation('kebab case my file name'), 'my-file-name');
  assert.equal(expandDictation('constant case max retry count'), 'MAX_RETRY_COUNT');
  assert.equal(expandDictation('screaming snake case api key'), 'API_KEY');
  assert.equal(expandDictation('camelcase auth token'), 'authToken');
});

test('case segment stops at a symbol or an end marker', () => {
  assert.equal(
    expandDictation('camel case user name equals double quote x double quote'),
    'userName = "x"',
  );
  assert.equal(
    expandDictation('const camel case user name end case equals camel case get user end case open paren close paren'),
    'const userName = getUser()',
  );
  assert.equal(
    expandDictation('snake case user name end snake equals none'),
    'user_name = none',
  );
});

test('case conversion in Hindi and Roman Hindi forms', () => {
  assert.equal(expandDictation('camel case mein user name'), 'userName');
  assert.equal(expandDictation('user name camel case mein'), 'userName');
  assert.equal(expandDictation('user name snake case mein'), 'user_name');
  assert.equal(expandDictation('कैमल केस user name'), 'userName');
  assert.equal(expandDictation('user name कैमल केस में'), 'userName');
  assert.equal(
    expandDictation('camel case user name case khatam barabar x'),
    'userName = x',
  );
});

test('a case opener with no name stays prose', () => {
  assert.equal(expandDictation('camel case'), 'camel case');
});

test('spell mode joins letters with no spaces', () => {
  assert.equal(
    expandDictation('a u t h capital t o k e n', { spellMode: true }),
    'authToken',
  );
  assert.equal(expandDictation('x y z', { spellMode: true }), 'xyz');
  // A token STT grouped together is kept as-is.
  assert.equal(expandDictation('auth token', { spellMode: true }), 'authtoken');
});

test('spell mode digits, symbols and explicit space', () => {
  assert.equal(
    expandDictation('v two dot zero', { spellMode: true }),
    'v2.0',
  );
  assert.equal(
    expandDictation('user underscore name space equals space x', {
      spellMode: true,
    }),
    'user_name = x',
  );
  assert.equal(
    expandDictation('a open paren b close paren', { spellMode: true }),
    'a(b)',
  );
});

test('spell mode NATO phonetic and all caps', () => {
  assert.equal(
    expandDictation('alpha bravo charlie', { spellMode: true }),
    'abc',
  );
  assert.equal(
    expandDictation('all caps a p i', { spellMode: true }),
    'Api',
  );
  assert.equal(
    expandDictation('capital alpha', { spellMode: true }),
    'A',
  );
});

test('spell mode Hindi digit and capital names', () => {
  assert.equal(
    expandDictation('a बड़ा b एक दो', { spellMode: true }),
    'aB12',
  );
  assert.equal(
    expandDictation('x bada y ek do', { spellMode: true }),
    'xY12',
  );
});

import { parseVoiceCommand } from '../parser';

test('parser: plain dictation unchanged, code speak rides along', () => {
  assert.deepEqual(parseVoiceCommand('dictate hello world'), {
    type: 'dictate',
    text: 'hello world',
  });
  assert.deepEqual(
    parseVoiceCommand('dictate console dot log open paren x close paren'),
    {
      type: 'dictate',
      text: 'console dot log open paren x close paren',
    },
  );
  assert.deepEqual(parseVoiceCommand('type karo hello'), {
    type: 'dictate',
    text: 'hello',
  });
});

test('parser: one-shot spelled dictation in English and Hindi', () => {
  assert.deepEqual(parseVoiceCommand('dictate spell a u t h'), {
    type: 'dictate',
    text: 'a u t h',
    spell: true,
  });
  assert.deepEqual(parseVoiceCommand('type spelling x y z'), {
    type: 'dictate',
    text: 'x y z',
    spell: true,
  });
  assert.deepEqual(parseVoiceCommand('अक्षर अक्षर लिखो a u t h'), {
    type: 'dictate',
    text: 'a u t h',
    spell: true,
  });
  assert.deepEqual(parseVoiceCommand('akshar akshar likho a u t h'), {
    type: 'dictate',
    text: 'a u t h',
    spell: true,
  });
  // The read-back spelling command is not swallowed.
  assert.deepEqual(parseVoiceCommand('spell this word'), {
    type: 'spellWord',
  });
});

test('parser: spell mode toggle in English and Hindi', () => {
  assert.deepEqual(parseVoiceCommand('spell mode on'), {
    type: 'setDictationSpellMode',
    enabled: true,
  });
  assert.deepEqual(parseVoiceCommand('turn off spell mode'), {
    type: 'setDictationSpellMode',
    enabled: false,
  });
  assert.deepEqual(parseVoiceCommand('वर्तनी मोड चालू करो'), {
    type: 'setDictationSpellMode',
    enabled: true,
  });
  assert.deepEqual(parseVoiceCommand('vartani mode band karo'), {
    type: 'setDictationSpellMode',
    enabled: false,
  });
});

test('parser: bare case phrases dictate the identifier', () => {
  assert.deepEqual(parseVoiceCommand('camel case user name'), {
    type: 'dictate',
    text: 'camel case user name',
  });
  assert.deepEqual(parseVoiceCommand('snake case user name'), {
    type: 'dictate',
    text: 'snake case user name',
  });
  assert.deepEqual(parseVoiceCommand('user name camel case mein'), {
    type: 'dictate',
    text: 'user name camel case mein',
  });
  assert.deepEqual(parseVoiceCommand('कैमल केस user name'), {
    type: 'dictate',
    text: 'कैमल केस user name',
  });
});
