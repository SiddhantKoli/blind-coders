/**
  * Voice snippets — insert function/class/if/for/try templates by
  * language, list them aloud, in English, Hindi (Devanagari) and
  * Romanised Hindi. Plain node:test, no VS Code host.
  * Run with: npm run test:unit   (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateSnippet,
  listSnippets,
  spokenSnippetList,
} from '../codegen';
import { parseVoiceCommand } from '../parser';
import { formatHelp, resolveHelpTopic } from '../help';

const JS = 'javascript' as const;
const PY = 'python' as const;
const UNIT2 = '  ';
const UNIT4 = '    ';

test('snippets: bare if leaves the condition empty, cursor inside it', () => {
  const js = generateSnippet('if', undefined, JS, UNIT2);
  assert.equal(js?.text, 'if () {\n  \n}');
  assert.equal(js?.text.slice(0, js.cursorOffset), 'if (');
  assert.match(js?.spoken ?? '', /if statement.*condition/);
  const py = generateSnippet('if', undefined, PY, UNIT4);
  assert.equal(py?.text, 'if :\n    pass');
  assert.equal(py?.text.slice(0, py.cursorOffset), 'if ');
});

test('snippets: if-else in both languages', () => {
  assert.equal(
    generateSnippet('ifElse', undefined, JS, UNIT2)?.text,
    'if () {\n  \n} else {\n  \n}',
  );
  assert.equal(
    generateSnippet('ifElse', undefined, PY, UNIT4)?.text,
    'if :\n    pass\nelse:\n    pass',
  );
});

test('snippets: try is try/catch in JavaScript, try/except in Python', () => {
  const js = generateSnippet('tryCatch', undefined, JS, UNIT2);
  assert.equal(js?.text, 'try {\n  \n} catch (error) {\n  \n}');
  assert.equal(js?.text.slice(0, js.cursorOffset), 'try {\n  ');
  assert.equal(js?.spoken, 'Inserted a try catch');
  const py = generateSnippet('tryCatch', undefined, PY, UNIT4);
  assert.equal(
    py?.text,
    'try:\n    pass\nexcept Exception as error:\n    pass',
  );
  assert.equal(py?.spoken, 'Inserted a try except');
});

test('snippets: function, class and for keep their language shapes', () => {
  assert.equal(
    generateSnippet('function', 'login user', JS, UNIT2)?.text,
    'function loginUser() {\n  \n}',
  );
  assert.equal(
    generateSnippet('function', 'login user', PY, UNIT4)?.text,
    'def login_user():\n    pass',
  );
  assert.equal(
    generateSnippet('class', 'user service', JS, UNIT2)?.text,
    'class UserService {\n  \n}',
  );
  assert.equal(
    generateSnippet('forLoop', undefined, PY, UNIT4)?.text,
    'for i in range(10):\n    pass',
  );
});

test('snippets: catalog is per language, React is JavaScript-only', () => {
  assert.deepEqual(
    listSnippets(JS).map((s) => s.kind),
    ['function', 'class', 'if', 'ifElse', 'forLoop', 'tryCatch', 'reactComponent'],
  );
  assert.deepEqual(
    listSnippets(PY).map((s) => s.kind),
    ['function', 'class', 'if', 'ifElse', 'forLoop', 'tryCatch'],
  );
  assert.equal(
    listSnippets(JS).find((s) => s.kind === 'tryCatch')?.label,
    'try catch',
  );
  assert.equal(
    listSnippets(PY).find((s) => s.kind === 'tryCatch')?.label,
    'try except',
  );
  // Every advertised phrase really parses to that snippet.
  for (const language of [JS, PY]) {
    for (const snippet of listSnippets(language)) {
      assert.deepEqual(parseVoiceCommand(snippet.phrase), {
        type: 'insertSnippet',
        kind: snippet.kind,
      });
    }
  }
});

test('snippets: spoken list names the language and the phrases', () => {
  const js = spokenSnippetList(JS);
  assert.match(js, /^7 snippets for JavaScript:/);
  assert.match(js, /try catch/);
  assert.match(js, /React component/);
  assert.match(js, /insert a class called user service/);
  const py = spokenSnippetList(PY);
  assert.match(py, /^6 snippets for Python:/);
  assert.match(py, /try except/);
  assert.doesNotMatch(py, /React/);
  const both = spokenSnippetList();
  assert.match(both, /In Python, try catch is try except/);
  assert.match(both, /no React component/);
});

test('snippets: English insert and list phrases', () => {
  const cases: Array<[string, unknown]> = [
    ['insert an if statement', { type: 'insertSnippet', kind: 'if' }],
    ['insert if', { type: 'insertSnippet', kind: 'if' }],
    ['add an if statement', { type: 'insertSnippet', kind: 'if' }],
    ['insert an if else statement', { type: 'insertSnippet', kind: 'ifElse' }],
    ['insert if-else', { type: 'insertSnippet', kind: 'ifElse' }],
    ['insert a try catch', { type: 'insertSnippet', kind: 'tryCatch' }],
    ['insert a try except', { type: 'insertSnippet', kind: 'tryCatch' }],
    ['insert a try block', { type: 'insertSnippet', kind: 'tryCatch' }],
    ['insert try', { type: 'insertSnippet', kind: 'tryCatch' }],
    ['insert a function snippet', { type: 'insertSnippet', kind: 'function' }],
    [
      'insert a class called user service',
      { type: 'insertSnippet', kind: 'class', name: 'user service' },
    ],
    ['list snippets', { type: 'listSnippets' }],
    ['show snippets', { type: 'listSnippets' }],
    ['what snippets are available', { type: 'listSnippets' }],
    ['which snippets can i insert', { type: 'listSnippets' }],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('snippets: spoken conditions and collections stay code generation', () => {
  assert.deepEqual(
    parseVoiceCommand('add an if statement checking user is logged in'),
    {
      type: 'generateCode',
      request: 'add an if statement checking user is logged in',
    },
  );
  assert.deepEqual(parseVoiceCommand('add a for loop over users'), {
    type: 'generateCode',
    request: 'add a for loop over users',
  });
  // A name on a snippet that takes none is dictation, not a guess.
  assert.deepEqual(parseVoiceCommand('insert a try catch called login'), {
    type: 'dictate',
    text: 'a try catch called login',
  });
});

test('snippets: Hindi (Devanagari) insert and list phrases', () => {
  const cases: Array<[string, unknown]> = [
    ['फंक्शन डालो', { type: 'insertSnippet', kind: 'function' }],
    ['फ़ंक्शन डालो', { type: 'insertSnippet', kind: 'function' }],
    ['क्लास डालो', { type: 'insertSnippet', kind: 'class' }],
    ['इफ डालो', { type: 'insertSnippet', kind: 'if' }],
    ['शर्त डालो', { type: 'insertSnippet', kind: 'if' }],
    ['इफ एल्स डालो', { type: 'insertSnippet', kind: 'ifElse' }],
    ['फॉर लूप डालो', { type: 'insertSnippet', kind: 'forLoop' }],
    ['ट्राई डालो', { type: 'insertSnippet', kind: 'tryCatch' }],
    ['ट्राई कैच डालो', { type: 'insertSnippet', kind: 'tryCatch' }],
    ['रिएक्ट कंपोनेंट डालो', { type: 'insertSnippet', kind: 'reactComponent' }],
    ['स्निपेट्स की सूची', { type: 'listSnippets' }],
    ['स्निपेट बताओ', { type: 'listSnippets' }],
    [
      'login नाम का फंक्शन डालो',
      { type: 'insertSnippet', kind: 'function', name: 'login' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
  // A Devanagari name cannot become an identifier; refuse, don't guess.
  assert.equal(
    parseVoiceCommand('लॉगिन नाम का फंक्शन डालो').type,
    'unknown',
  );
});

test('snippets: Romanised Hindi insert and list phrases', () => {
  const cases: Array<[string, unknown]> = [
    ['function dalo', { type: 'insertSnippet', kind: 'function' }],
    ['ek function dalo', { type: 'insertSnippet', kind: 'function' }],
    ['class dalo', { type: 'insertSnippet', kind: 'class' }],
    ['if dalo', { type: 'insertSnippet', kind: 'if' }],
    ['shart dalo', { type: 'insertSnippet', kind: 'if' }],
    ['if else dalo', { type: 'insertSnippet', kind: 'ifElse' }],
    ['for loop dalo', { type: 'insertSnippet', kind: 'forLoop' }],
    ['try dalo', { type: 'insertSnippet', kind: 'tryCatch' }],
    ['try catch dalo', { type: 'insertSnippet', kind: 'tryCatch' }],
    ['try except dalo', { type: 'insertSnippet', kind: 'tryCatch' }],
    ['react component dalo', { type: 'insertSnippet', kind: 'reactComponent' }],
    ['snippets ki suchi', { type: 'listSnippets' }],
    ['snippet batao', { type: 'listSnippets' }],
    [
      'login naam ka function dalo',
      { type: 'insertSnippet', kind: 'function', name: 'login' },
    ],
    [
      'user service naam ki class dalo',
      { type: 'insertSnippet', kind: 'class', name: 'user service' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('snippets: help topic resolves and stays speakable', () => {
  assert.equal(resolveHelpTopic('snippets')?.id, 'snippets');
  assert.equal(resolveHelpTopic('templates')?.id, 'snippets');
  const spoken = formatHelp('snippets');
  assert.match(spoken, /list snippets/);
  assert.match(spoken, /insert a try catch/);
  assert.ok(spoken.length < 500, `help is ${spoken.length} chars`);
  assert.ok(formatHelp().length < 500, 'overview stays short');
});
