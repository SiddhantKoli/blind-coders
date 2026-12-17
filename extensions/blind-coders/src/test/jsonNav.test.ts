/**
 * JSON/YAML key-navigation tests — pure scanner, formatting and
 * phrase parsing, plain node:test. The VS Code wiring is covered
 * end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  contextObjectAt,
  detectDataKind,
  entryAtCursor,
  findDataKey,
  formatDataJump,
  formatDataKeys,
  formatDataValue,
  formatDataWhereAmI,
  isSecretKey,
  keysContextAt,
  jsonNavFailure,
  parseDataDocument,
  stepDataKey,
} from '../jsonNavPure';
import type { DataNode } from '../jsonNavPure';
import { parseVoiceCommand } from '../parser';

const PACKAGE_JSON = [
  '{',
  '  "name": "demo",',
  '  "version": "1.0.0",',
  '  "private": true,',
  '  "scripts": {',
  '    "build": "tsc -p ./",',
  '    "test": "node --test"',
  '  },',
  '  "keywords": ["voice", "a11y"],',
  '  "devDependencies": { "typescript": "^5.0.0" },',
  '  "apiKey": "sk-secretvalue123456"',
  '}',
].join('\n');

function parsed(text: string, kind: 'json' | 'jsonc' | 'yaml'): DataNode {
  const result = parseDataDocument(text, kind);
  assert.ok(result.ok, result.ok ? '' : result.error);
  return result.root;
}

test('detectDataKind: extensions and language ids, code files refused', () => {
  assert.equal(detectDataKind('/w/package.json'), 'json');
  assert.equal(detectDataKind('/w/tsconfig.jsonc'), 'jsonc');
  assert.equal(detectDataKind('/w/ci.yaml'), 'yaml');
  assert.equal(detectDataKind('/w/ci.yml'), 'yaml');
  assert.equal(detectDataKind('/w/untitled', 'yaml'), 'yaml');
  assert.equal(detectDataKind('/w/auth.js', 'javascript'), undefined);
  assert.equal(detectDataKind('/w/auth.ts', 'typescript'), undefined);
});

test('JSON: nested objects, arrays, paths and lines', () => {
  const root = parsed(PACKAGE_JSON, 'json');
  assert.equal(root.valueKind, 'object');
  assert.deepEqual(
    root.children.map((c) => c.key),
    ['name', 'version', 'private', 'scripts', 'keywords', 'devDependencies', 'apiKey'],
  );
  const build = findDataKey(root, 'build', 0, 0)!;
  assert.deepEqual(build.path, ['scripts', 'build']);
  assert.equal(build.line, 5);
  assert.equal(build.scalar, 'tsc -p ./');
  const keywords = findDataKey(root, 'keywords', 0, 0)!;
  assert.equal(keywords.valueKind, 'array');
  assert.equal(keywords.children.length, 2);
  assert.deepEqual(keywords.children[1].path, ['keywords', '[1]']);
});

test('JSON: braces and colons inside strings never confuse the scanner', () => {
  const root = parsed(
    '{"a": "} : { \\"b\\": 1}", "b": {"c": "x:y}z"}, "d": 2}',
    'json',
  );
  assert.deepEqual(root.children.map((c) => c.key), ['a', 'b', 'd']);
  assert.equal(findDataKey(root, 'c', 0, 0)!.scalar, 'x:y}z');
  assert.equal(findDataKey(root, 'd', 0, 0)!.scalar, '2');
});

test('JSON: array of objects, cursor context inside an item', () => {
  const text = [
    '{',
    '  "items": [',
    '    { "name": "one", "size": 1 },',
    '    { "name": "two", "size": 2 }',
    '  ]',
    '}',
  ].join('\n');
  const root = parsed(text, 'json');
  // Cursor on "two" (line 4): the item object is the context.
  const context = contextObjectAt(root, 3, 15)!;
  assert.deepEqual(context.path, ['items', '[1]']);
  assert.match(formatDataKeys(context), /items > \[1\] has 2 keys: name \(string\), size \(number\)/);
  assert.match(
    formatDataWhereAmI(root, 3, 15),
    /You are at items > \[1\] > name, line 4/,
  );
  // Same key name twice: the one in the cursor's object wins.
  assert.equal(findDataKey(root, 'name', 3, 15)!.scalar, 'two');
  assert.equal(findDataKey(root, 'name', 2, 15)!.scalar, 'one');
});

test('JSONC: comments and trailing commas; plain JSON refuses them', () => {
  const text = '{\n  // a comment with } brace\n  "a": 1,\n}';
  assert.equal(parsed(text, 'jsonc').children[0].scalar, '1');
  const strict = parseDataDocument(text, 'json');
  assert.equal(strict.ok, false);
});

test('JSON: malformed input is refused with a line, never navigated', () => {
  for (const bad of [
    '{"a": }',
    '{"a": 1',
    '{"a" 1}',
    '{a: 1}',
    '{"a": "unterminated}',
    '{"a": 1} extra',
    '',
    '[1,]',
  ]) {
    const result = parseDataDocument(bad, 'json');
    assert.equal(result.ok, false, bad);
    if (!result.ok) {
      assert.ok(result.error.length > 0);
      assert.ok(result.line >= 0);
    }
  }
});

test('list keys: top level, nested object, on a key token, Hindi', () => {
  const root = parsed(PACKAGE_JSON, 'json');
  // Cursor on "name" line: the top-level object's keys.
  const top = contextObjectAt(root, 1, 4)!;
  assert.deepEqual(top.path, []);
  assert.match(formatDataKeys(top), /^Here there are 7 keys: name \(string\), version \(string\), private \(boolean\), scripts \(object with 2 keys\)/);
  // Cursor inside scripts' value (on build): scripts' keys.
  const scripts = contextObjectAt(root, 5, 6)!;
  assert.deepEqual(scripts.path, ['scripts']);
  assert.equal(
    formatDataKeys(scripts),
    'scripts has 2 keys: build (string), test (string).',
  );
  assert.match(formatDataKeys(scripts, 'hi'), /^scripts में 2 keys हैं: build/);
  // Cursor exactly on the scripts key token: stepping context is
  // the parent, but listing keys means scripts' own keys.
  assert.deepEqual(contextObjectAt(root, 4, 4)!.path, []);
  assert.deepEqual(keysContextAt(root, 4, 4)!.path, ['scripts']);
  // Empty object says so.
  const empty = parsed('{"a": {}}', 'json');
  assert.match(formatDataKeys(contextObjectAt(empty, 0, 7)!), /empty/);
});

test('go to key: spoken forms, path forms, not found', () => {
  const root = parsed(PACKAGE_JSON, 'json');
  assert.equal(findDataKey(root, 'scripts', 0, 0)!.line, 4);
  assert.equal(findDataKey(root, 'dev dependencies', 0, 0)!.key, 'devDependencies');
  assert.equal(findDataKey(root, 'scripts.build', 0, 0)!.scalar, 'tsc -p ./');
  assert.equal(findDataKey(root, 'scripts > test', 0, 0)!.line, 6);
  assert.equal(findDataKey(root, 'missing', 0, 0), undefined);
  assert.equal(findDataKey(root, 'api key', 0, 0)!.key, 'apiKey');
  assert.equal(findDataKey(root, 'version key', 0, 0)!.key, 'version');
  assert.match(
    formatDataJump(findDataKey(root, 'scripts', 0, 0)!),
    /^Key scripts, line 5\. It is an object with 2 keys\. Path: scripts\.$/,
  );
});

test('value of a key: scalar, object/array size, huge string, secrets', () => {
  const root = parsed(PACKAGE_JSON, 'json');
  assert.equal(
    formatDataValue(findDataKey(root, 'version', 0, 0)!),
    'The value of version is "1.0.0".',
  );
  assert.equal(
    formatDataValue(findDataKey(root, 'private', 0, 0)!),
    'The value of private is true.',
  );
  assert.equal(
    formatDataValue(findDataKey(root, 'scripts', 0, 0)!),
    'scripts is an object with 2 keys: build, test.',
  );
  assert.equal(
    formatDataValue(findDataKey(root, 'keywords', 0, 0)!),
    'keywords is an array with 2 items.',
  );
  // Secret-looking keys: the value is hidden, never spoken.
  const secret = formatDataValue(findDataKey(root, 'apiKey', 0, 0)!);
  assert.match(secret, /value of apiKey is hidden/);
  assert.doesNotMatch(secret, /sk-secret/);
  assert.match(
    formatDataValue(findDataKey(root, 'apiKey', 0, 0)!, 'hi'),
    /छिपी हुई है/,
  );
  // Huge strings are summarised, not dumped.
  const big = parsed(JSON.stringify({ blob: 'x'.repeat(500) }), 'json');
  const spoken = formatDataValue(findDataKey(big, 'blob', 0, 0)!);
  assert.match(spoken, /string of 500 characters/);
  assert.ok(spoken.length < 200);
  // Credential shapes in ordinary keys are redacted too.
  const leaked = parsed('{"note": "key is sk-abcdefghijklmnopqrstuv"}', 'json');
  assert.doesNotMatch(
    formatDataValue(findDataKey(leaked, 'note', 0, 0)!),
    /sk-abcdefghij/,
  );
});

test('isSecretKey: segments only, monkey and keyboard are safe', () => {
  for (const key of ['token', 'accessToken', 'db_password', 'apiKey', 'api_key', 'secret', 'privateKey', 'credentials']) {
    assert.equal(isSecretKey(key), true, key);
  }
  for (const key of ['monkey', 'keyboard', 'name', 'version', 'author']) {
    assert.equal(isSecretKey(key), false, key);
  }
});

test('where am I: breadcrumb, top level, Hindi', () => {
  const root = parsed(PACKAGE_JSON, 'json');
  assert.equal(
    formatDataWhereAmI(root, 5, 6),
    'You are at scripts > build, line 6. It is a string.',
  );
  assert.match(formatDataWhereAmI(root, 0, 0), /top level of the file, line 1/);
  assert.match(formatDataWhereAmI(root, 5, 6, 'hi'), /आप scripts > build पर हैं, लाइन 6/);
});

test('next/previous key: same level, edges, blank line starts at an edge', () => {
  const root = parsed(PACKAGE_JSON, 'json');
  // On name (line 2): next is version, previous is the edge.
  const next = stepDataKey(root, 1, 4, 'next');
  assert.ok(next.ok && next.entry.key === 'version');
  const prev = stepDataKey(root, 1, 4, 'previous');
  assert.ok(!prev.ok && prev.reason === 'edge' && prev.entry?.key === 'name');
  // Inside scripts on build: next stays inside scripts.
  const inner = stepDataKey(root, 5, 6, 'next');
  assert.ok(inner.ok && inner.entry.key === 'test');
  const innerEdge = stepDataKey(root, 6, 6, 'next');
  assert.ok(!innerEdge.ok && innerEdge.reason === 'edge');
  // On the scripts key token: stepping is at the top level.
  const outer = stepDataKey(root, 4, 4, 'next');
  assert.ok(outer.ok && outer.entry.key === 'keywords');
  // Entry at cursor for "value of this key".
  assert.equal(entryAtCursor(root, 2, 4)!.key, 'version');
});

const CI_YAML = [
  'name: CI',
  'on:',
  '  push:',
  '    branches: [main, dev]',
  'jobs:',
  '  build:',
  '    runs-on: ubuntu-latest',
  '    steps:',
  '      - name: Checkout',
  '        uses: actions/checkout@v4',
  '      - name: Test',
  '        run: npm test # the } brace and: colon in a comment',
  'env:',
  '  NODE_ENV: production',
  '  greeting: "hello: {world}"',
].join('\n');

test('YAML: nested maps, lists of maps, flow values, quoted colons', () => {
  const root = parsed(CI_YAML, 'yaml');
  assert.deepEqual(root.children.map((c) => c.key), ['name', 'on', 'jobs', 'env']);
  assert.deepEqual(findDataKey(root, 'branches', 0, 0)!.path, ['on', 'push', 'branches']);
  assert.equal(findDataKey(root, 'branches', 0, 0)!.children.length, 2);
  const steps = findDataKey(root, 'steps', 0, 0)!;
  assert.equal(steps.valueKind, 'array');
  assert.equal(steps.children.length, 2);
  assert.deepEqual(steps.children[0].children.map((c) => c.key), ['name', 'uses']);
  assert.equal(findDataKey(root, 'greeting', 0, 0)!.scalar, 'hello: {world}');
  assert.equal(findDataKey(root, 'run', 0, 0)!.scalar, 'npm test');
  // Cursor on the second step's name: that step's keys.
  const context = contextObjectAt(root, 10, 10)!;
  assert.deepEqual(context.path, ['jobs', 'build', 'steps', '[1]']);
  assert.match(
    formatDataWhereAmI(root, 10, 10),
    /jobs > build > steps > \[1\] > name, line 11/,
  );
});

test('YAML: indentless sequences, block scalars, flow maps, scalars', () => {
  const root = parsed(
    [
      'items:',
      '- one',
      '- two',
      'script: |',
      '  echo hello',
      '  echo world',
      'config: {debug: true, retries: 3}',
      'count: 42',
      'ratio: 1.5',
      'nothing: null',
      'quoted: \'it\'\'s fine: yes\'',
    ].join('\n'),
    'yaml',
  );
  assert.equal(findDataKey(root, 'items', 0, 0)!.children.length, 2);
  assert.equal(findDataKey(root, 'script', 0, 0)!.scalar, 'echo hello\necho world');
  assert.equal(findDataKey(root, 'debug', 0, 0)!.scalar, 'true');
  assert.equal(findDataKey(root, 'count', 0, 0)!.valueKind, 'number');
  assert.equal(findDataKey(root, 'nothing', 0, 0)!.valueKind, 'null');
  assert.equal(findDataKey(root, 'quoted', 0, 0)!.scalar, "it's fine: yes");
  assert.equal(
    formatDataValue(findDataKey(root, 'config', 0, 0)!),
    'config is an object with 2 keys: debug, retries.',
  );
});

test('YAML: malformed input is refused', () => {
  for (const bad of [
    'a:\n\tb: 1',
    'a: [1, 2',
    'a: "unterminated',
    'a: 1\n  b: 2\nc: 3',
    '---\na: 1\n---\nb: 2',
    '',
  ]) {
    const result = parseDataDocument(bad, 'yaml');
    assert.equal(result.ok, false, JSON.stringify(bad));
  }
});

test('failures speak plainly in English and Hindi', () => {
  assert.match(jsonNavFailure('notData', 'en', 'auth.js'), /auth\.js is not JSON or YAML/);
  assert.match(jsonNavFailure('notData', 'hi', 'auth.js'), /JSON या YAML नहीं है/);
  assert.match(jsonNavFailure('keyNotFound', 'en', 'nope'), /no key named nope/);
  assert.match(jsonNavFailure('edgeNext', 'en', 'version'), /last key at this level/);
});

test('phrases: English forms parse to key-navigation intents', () => {
  assert.deepEqual(parseVoiceCommand('what keys are here'), {
    type: 'listDataKeys',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list keys in this object'), {
    type: 'listDataKeys',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('go to key scripts'), {
    type: 'goToDataKey',
    name: 'scripts',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('go to the name key'), {
    type: 'goToDataKey',
    name: 'name',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what is the value of version'), {
    type: 'dataKeyValue',
    name: 'version',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what is the value of this key'), {
    type: 'dataKeyValue',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('where am i in this json'), {
    type: 'dataWhereAmI',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('where am i in this yaml'), {
    type: 'dataWhereAmI',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('next key'), {
    type: 'nextDataKey',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('previous key'), {
    type: 'prevDataKey',
    language: 'en',
  });
});

test('phrases: Hindi and Hinglish asks carry language hi', () => {
  assert.deepEqual(parseVoiceCommand('यहाँ कौन सी keys हैं'), {
    type: 'listDataKeys',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('is object ki keys batao'), {
    type: 'listDataKeys',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('scripts key par jao'), {
    type: 'goToDataKey',
    name: 'scripts',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('scripts key पर जाओ'), {
    type: 'goToDataKey',
    name: 'scripts',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('version ki value kya hai'), {
    type: 'dataKeyValue',
    name: 'version',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('version की value क्या है'), {
    type: 'dataKeyValue',
    name: 'version',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('मैं इस json में कहाँ हूँ'), {
    type: 'dataWhereAmI',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('main is yaml mein kahan hoon'), {
    type: 'dataWhereAmI',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('अगली key'), {
    type: 'nextDataKey',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('pichli key'), {
    type: 'prevDataKey',
    language: 'hi',
  });
});

test('phrases: negations are refused, neighbours are not hijacked', () => {
  for (const negated of [
    'do not go to key scripts',
    "don't list keys",
    'never go to the name key',
    'scripts key par mat jao',
    'scripts key पर मत जाओ',
    'keys mat batao',
  ]) {
    assert.equal(parseVoiceCommand(negated).type, 'unknown', negated);
  }
  // Neighbours keep their own intents.
  assert.equal(parseVoiceCommand('go to function login').type, 'goToSymbol');
  assert.equal(parseVoiceCommand('go to symbol login').type, 'goToSymbol');
  assert.deepEqual(parseVoiceCommand('go to line 42'), {
    type: 'goToLine',
    line: 42,
  });
  assert.equal(parseVoiceCommand("what's in this file").type, 'fileOutline');
  assert.equal(parseVoiceCommand('where am i').type, 'whereAmI');
  assert.equal(parseVoiceCommand('next function').type, 'nextFunction');
  assert.equal(parseVoiceCommand('next error').type, 'nextError');
  assert.equal(parseVoiceCommand('go to definition').type, 'goToDefinition');
});

test('deeply nested documents are refused, never a stack-overflow crash', () => {
  // Regression: 5000-deep nesting threw an uncaught RangeError out
  // of parseDataDocument (whose contract is ok:false on malformed
  // input), crashing the handler instead of refusing honestly.
  const cases: [string, 'json' | 'yaml'][] = [
    ['{"a":'.repeat(5000) + '1' + '}'.repeat(5000), 'json'],
    ['['.repeat(5000) + '1' + ']'.repeat(5000), 'json'],
    ['a: ' + '['.repeat(5000) + '1' + ']'.repeat(5000), 'yaml'],
    [
      Array.from({ length: 2000 }, (_, i) => `${' '.repeat(i * 2)}k${i}:`).join(
        '\n',
      ) +
        '\n' +
        ' '.repeat(4000) +
        'v: 1',
      'yaml',
    ],
  ];
  for (const [text, kind] of cases) {
    const parsed = parseDataDocument(text, kind);
    assert.equal(parsed.ok, false, `${kind} deep nesting refused`);
    if (!parsed.ok) {
      assert.match(parsed.error, /nested more than/);
    }
  }
  // Ordinary nesting still parses.
  const shallow = parseDataDocument('{"a":{"b":{"c":[1,{"d":2}]}}}', 'json');
  assert.equal(shallow.ok, true);
});

test('large flat JSON with many numbers parses fast and correctly', () => {
  // Regression guard for the per-number file slice: 20000 keys with
  // numbers used to copy the remaining file for every number token.
  const obj: Record<string, { a: number }> = {};
  for (let i = 0; i < 20000; i++) {
    obj[`key${i}`] = { a: i };
  }
  const started = Date.now();
  const parsed = parseDataDocument(JSON.stringify(obj), 'json');
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.root.children.length, 20000);
  }
  assert.ok(Date.now() - started < 5000, 'large JSON parse stays fast');
});
