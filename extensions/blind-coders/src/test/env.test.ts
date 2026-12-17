/**
 * Safe env reader tests — key-name parsing (export prefix, quotes,
 * comments, duplicates, malformed lines, multiline values), every
 * spoken formatter in English and Hindi, phrase parsing, negations
 * and neighbour non-hijack. The HARD RULE is tested directly: fake
 * secret values go in, and no spoken string may contain them (or a
 * malformed line's content, or a value's length). Plain node:test;
 * the editor wiring is covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterEnvFilePaths,
  formatEnvCompare,
  formatEnvFileList,
  formatEnvKeyCheck,
  formatEnvKeyList,
  formatEnvValuesRefused,
  formatNoEnvExample,
  formatNotEnvFile,
  isEnvFileName,
  isExampleEnvFileName,
  parseEnvKeys,
  spokenEnvKeyCandidates,
} from '../envPure';
import { parseVoiceCommand } from '../parser';

const SECRET = 'fake-secret-value-9f8e7d6c';
const OTHER_SECRET = 'hunter2-fake-password';
const ENV_TEXT = [
  '# database settings',
  `DATABASE_URL=postgres://user:${SECRET}@host/db`,
  `API_KEY=${OTHER_SECRET}`,
  'EMPTY_ONE=',
  'QUOTED_EMPTY=""',
  'export EXPORTED=yes-please',
  `DATABASE_URL=postgres://user:${SECRET}@other/db`,
  'SPACED = value with spaces',
  'BARE_KEY',
  'this line is not an assignment',
  `=orphan-${SECRET}`,
  '123BAD=nope',
  '',
].join('\n');

/** Every spoken string the feature can produce from ENV_TEXT. */
function allSpoken(): string[] {
  const example = [
    'DATABASE_URL=',
    'API_KEY=',
    'ONLY_IN_EXAMPLE=',
    'EMPTY_ONE=',
  ].join('\n');
  return [
    formatEnvKeyList(ENV_TEXT, '.env'),
    formatEnvKeyList(ENV_TEXT, '.env', 'hi'),
    formatEnvKeyCheck(ENV_TEXT, '.env', 'database_url'),
    formatEnvKeyCheck(ENV_TEXT, '.env', 'database url', 'hi'),
    formatEnvKeyCheck(ENV_TEXT, '.env', 'empty one'),
    formatEnvKeyCheck(ENV_TEXT, '.env', 'missing key'),
    formatEnvCompare(ENV_TEXT, '.env', example, '.env.example'),
    formatEnvCompare(ENV_TEXT, '.env', example, '.env.example', 'hi'),
    formatEnvFileList(['.env', '.env.example', 'apps/api/.env.local']),
    formatEnvFileList(['.env'], 'hi'),
    formatNotEnvFile('theme.css'),
    formatNoEnvExample('.env'),
    formatEnvValuesRefused(),
    formatEnvValuesRefused('hi'),
  ];
}

test('values never appear in any spoken string', () => {
  for (const spoken of allSpoken()) {
    assert.ok(!spoken.includes(SECRET), spoken);
    assert.ok(!spoken.includes(OTHER_SECRET), spoken);
    assert.ok(!spoken.includes('postgres://'), spoken);
    assert.ok(!spoken.includes('orphan-'), spoken);
    assert.ok(!spoken.includes('not an assignment'), spoken);
    assert.ok(!spoken.includes('yes-please'), spoken);
    assert.ok(!spoken.includes('value with spaces'), spoken);
  }
});

test('parser keeps key, line and emptiness only', () => {
  const { entries, malformedLines } = parseEnvKeys(ENV_TEXT);
  assert.deepEqual(
    entries.map((e) => [e.key, e.line, e.empty]),
    [
      ['DATABASE_URL', 2, false],
      ['API_KEY', 3, false],
      ['EMPTY_ONE', 4, true],
      ['QUOTED_EMPTY', 5, true],
      ['EXPORTED', 6, false],
      ['DATABASE_URL', 7, false],
      ['SPACED', 8, false],
      ['BARE_KEY', 9, true],
    ],
  );
  assert.deepEqual(malformedLines, [10, 11, 12]);
  // No field exists that could carry a value.
  for (const entry of entries) {
    assert.deepEqual(Object.keys(entry).sort(), ['empty', 'key', 'line']);
  }
});

test('empty detection: quotes, comments, hash values', () => {
  const { entries } = parseEnvKeys(
    [
      'A=',
      'B=   ',
      "C=''",
      'D= # just a comment',
      'E=#not-a-comment',
      'F="x"',
      'G=value # trailing comment',
    ].join('\n'),
  );
  assert.deepEqual(
    entries.map((e) => e.empty),
    [true, true, true, true, false, false, false],
  );
});

test('multiline quoted values are consumed, never parsed as keys', () => {
  const text = [
    `PRIVATE_KEY="-----BEGIN-----`,
    `FAKE_KEY=${SECRET}`,
    '-----END-----"',
    'AFTER=1',
  ].join('\n');
  const { entries, malformedLines } = parseEnvKeys(text);
  assert.deepEqual(
    entries.map((e) => e.key),
    ['PRIVATE_KEY', 'AFTER'],
  );
  assert.deepEqual(malformedLines, []);
  assert.ok(!formatEnvKeyList(text, '.env').includes(SECRET));
});

test('CRLF and BOM files parse the same', () => {
  const { entries } = parseEnvKeys('\uFEFFA=1\r\nB=\r\n');
  assert.deepEqual(
    entries.map((e) => [e.key, e.empty]),
    [
      ['A', false],
      ['B', true],
    ],
  );
});

test('list: grouped duplicates, empty keys, malformed by line only', () => {
  const spoken = formatEnvKeyList(ENV_TEXT, '.env');
  assert.match(spoken, /^\.env has 8 variables, 7 distinct\./);
  assert.match(spoken, /Key names only; values are never read aloud\./);
  assert.match(spoken, /DATABASE_URL \(2 times, lines 2, 7\)/);
  assert.match(spoken, /Empty value: EMPTY_ONE, QUOTED_EMPTY, BARE_KEY\./);
  assert.match(spoken, /3 malformed lines, on lines 10, 11, 12;/);
  const hindi = formatEnvKeyList(ENV_TEXT, '.env', 'hi');
  assert.match(hindi, /8 variables हैं, 7 अलग-अलग/);
  assert.match(hindi, /खाली value वाली keys: EMPTY_ONE/);
});

test('list: capped with the rest counted, empty file said plainly', () => {
  const many = Array.from({ length: 25 }, (_, i) => `KEY_${i}=${SECRET}`).join(
    '\n',
  );
  const spoken = formatEnvKeyList(many, '.env.local');
  assert.match(spoken, /25 variables, 25 distinct/);
  assert.match(spoken, /and 5 more keys/);
  assert.ok(!spoken.includes(SECRET));
  assert.equal(
    formatEnvKeyList('# only a comment\n', '.env'),
    '.env has no variables.',
  );
});

test('check: set, empty, duplicate, missing with a hint, no length', () => {
  assert.equal(
    formatEnvKeyCheck(ENV_TEXT, '.env', 'api_key'),
    'Yes. API_KEY is set in .env, on line 3, and it has a value.',
  );
  assert.equal(
    formatEnvKeyCheck(ENV_TEXT, '.env', 'empty one'),
    'Yes. EMPTY_ONE is set in .env, on line 4, but its value is empty.',
  );
  assert.match(
    formatEnvKeyCheck(ENV_TEXT, '.env', 'database url'),
    /^Yes\. DATABASE_URL is set 2 times in \.env, on lines 2, 7\. The last one, on line 7, has a value\.$/,
  );
  assert.equal(
    formatEnvKeyCheck(ENV_TEXT, '.env', 'database host'),
    'No. DATABASE_HOST is not set in .env. Did you mean DATABASE_URL?',
  );
  assert.equal(
    formatEnvKeyCheck(ENV_TEXT, '.env', 'nope'),
    'No. NOPE is not set in .env.',
  );
  // The value's length is never spoken: a 1-char and a long value
  // produce byte-identical answers apart from the line number.
  const short = formatEnvKeyCheck('K=x', '.env', 'k');
  const long = formatEnvKeyCheck(`K=${SECRET.repeat(10)}`, '.env', 'k');
  assert.equal(short, long);
  const hindi = formatEnvKeyCheck(ENV_TEXT, '.env', 'api_key', 'hi');
  assert.match(hindi, /^हाँ। API_KEY \.env में set है, लाइन 3 पर/);
});

test('spoken key candidates: words, underscore word, joined form', () => {
  assert.deepEqual(spokenEnvKeyCandidates('database url'), [
    'DATABASE_URL',
    'DATABASEURL',
  ]);
  assert.deepEqual(spokenEnvKeyCandidates('database underscore url'), [
    'DATABASE_URL',
    'DATABASEURL',
  ]);
  assert.deepEqual(spokenEnvKeyCandidates('port'), ['PORT']);
  assert.deepEqual(spokenEnvKeyCandidates('  '), []);
});

test('compare: missing on each side, empty in env, same-keys case', () => {
  const example = 'DATABASE_URL=\nAPI_KEY=\nONLY_IN_EXAMPLE=\nEMPTY_ONE=\n';
  const spoken = formatEnvCompare(ENV_TEXT, '.env', example, '.env.example');
  assert.match(spoken, /^Comparing \.env with \.env\.example\./);
  assert.match(spoken, /Missing from \.env: ONLY_IN_EXAMPLE\./);
  assert.match(
    spoken,
    /Missing from \.env\.example: QUOTED_EMPTY, EXPORTED, SPACED, BARE_KEY\./,
  );
  assert.match(spoken, /Present in both but empty in \.env: EMPTY_ONE\./);
  assert.ok(!spoken.includes(SECRET));
  assert.equal(
    formatEnvCompare('A=1\nB=\n', '.env', 'A=\nB=\n', '.env.example'),
    '.env and .env.example have the same 2 keys. Present in both but empty in .env: B.',
  );
  const hindi = formatEnvCompare(ENV_TEXT, '.env', example, '.env.example', 'hi');
  assert.match(hindi, /\.env में missing: ONLY_IN_EXAMPLE/);
});

test('env filenames: detection, filtering, capped listing', () => {
  assert.ok(isEnvFileName('.env'));
  assert.ok(isEnvFileName('/app/.env.local'));
  assert.ok(isEnvFileName('C:\\app\\.env.example'));
  assert.ok(!isEnvFileName('env'));
  assert.ok(!isEnvFileName('environment.ts'));
  assert.ok(!isEnvFileName('.envrc'));
  assert.ok(isExampleEnvFileName('.env.example'));
  assert.ok(isExampleEnvFileName('.env.sample'));
  assert.ok(!isExampleEnvFileName('.env.local'));
  assert.deepEqual(
    filterEnvFilePaths([
      'node_modules/pkg/.env',
      '.env',
      'apps/api/.env.local',
      '.env',
      'src/index.ts',
      '.git/.env',
    ]),
    ['.env', 'apps/api/.env.local'],
  );
  assert.match(
    formatEnvFileList(['.env', '.env.example']),
    /^2 env files in this project: \.env, \.env\.example\./,
  );
  assert.equal(
    formatEnvFileList(['src/index.ts']),
    'No env files found in this project.',
  );
  assert.match(formatEnvFileList(['.env'], 'en', true), /^at least 1 env files/);
});

test('refusals name the file and never offer values', () => {
  assert.match(formatNotEnvFile('theme.css'), /^theme\.css is not an env file/);
  assert.match(formatNoEnvExample('.env'), /no \.env\.example beside it/);
  assert.match(formatEnvValuesRefused(), /never read env values aloud/);
  assert.match(formatEnvValuesRefused('hi'), /कभी बोलकर नहीं सुनाता/);
});

test('phrases: english list, check, compare, files', () => {
  for (const phrase of [
    'what variables are in this env file',
    'list env keys',
    'what keys are in this env file',
    'how many variables are in this env file',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'listEnvKeys',
      language: 'en',
    });
  }
  assert.deepEqual(parseVoiceCommand('is DATABASE_URL set in this env'), {
    type: 'checkEnvKey',
    key: 'database_url',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('is database url set'), {
    type: 'checkEnvKey',
    key: 'database url',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('does this env file have api key'), {
    type: 'checkEnvKey',
    key: 'api key',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('compare env with env example'), {
    type: 'compareEnvExample',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what env files are in this project'),
    { type: 'listEnvFiles', language: 'en' },
  );
});

test('phrases: hindi and hinglish, answered in hindi', () => {
  assert.deepEqual(parseVoiceCommand('env keys batao'), {
    type: 'listEnvKeys',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('is env file mein kaunse variables hain'),
    { type: 'listEnvKeys', language: 'hi' },
  );
  assert.deepEqual(parseVoiceCommand('database_url set hai kya'), {
    type: 'checkEnvKey',
    key: 'database_url',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('env mein api_key hai kya'), {
    type: 'checkEnvKey',
    key: 'api_key',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('env example se compare karo'), {
    type: 'compareEnvExample',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('project mein kaunsi env files hain'), {
    type: 'listEnvFiles',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('env keys बताओ'), {
    type: 'listEnvKeys',
    language: 'hi',
  });
});

test('value asks are claimed only to be refused', () => {
  for (const phrase of [
    'what is the value of database_url',
    'read the env values',
    'show env secrets',
    'what is database_url set to',
    'database_url ki value batao',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'envValuesRefused', phrase);
  }
});

test('negations refused; neighbours keep their intents', () => {
  for (const phrase of [
    'do not list env keys',
    'never compare env with env example',
    'env keys mat batao',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.equal(parseVoiceCommand('list keys').type, 'listDataKeys');
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.equal(
    parseVoiceCommand('what is the value of this key').type,
    'dataKeyValue',
  );
  assert.equal(
    parseVoiceCommand('is key ki value kya hai').type,
    'dataKeyValue',
  );
  assert.equal(parseVoiceCommand('file info').type, 'fileInfo');
  assert.deepEqual(parseVoiceCommand('compare with auth'), {
    type: 'compareWithOpenFile',
    name: 'auth',
    language: 'en',
  });
  assert.equal(parseVoiceCommand('list variables').type, 'debugVariables');
  assert.notEqual(parseVoiceCommand('is dark mode set').type, 'checkEnvKey');
  assert.deepEqual(parseVoiceCommand('help with env'), {
    type: 'help',
    topic: 'env',
  });
});
