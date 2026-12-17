/**
 * CODEOWNERS reader tests — the pure parser and GitHub pattern
 * matcher (last match wins, anchoring, `**`, directory patterns,
 * negation honesty, escaped `\#`, GitLab sections, invalid
 * lines), spoken formats in English and Hindi, discovery
 * candidates, and phrase parsing with negations refused and
 * neighbours (blame, repo ownership, contributors, explain this
 * file) not hijacked. Plain node:test; the workspace wiring is
 * covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  codeownersCandidates,
  codeownersRoot,
  distinctOwners,
  formatExplainCodeowners,
  formatListOwners,
  formatWhoOwns,
  isOwnerToken,
  matchCodeowners,
  parseCodeowners,
} from '../codeownersPure';
import { parseVoiceCommand } from '../parser';

const FILE = parseCodeowners(
  [
    '# default owners',
    '* @org/everyone',
    '*.js @org/js-team',
    '/src/ @org/core @alice',
    'docs/*.md @org/docs',
    '**/generated/** @org/bots',
    'file?.txt @bob',
    '!src/secret.js @nobody',
    'orphan-pattern',
    '\\#hash.txt @carol',
    'owner@example.com @dave',
    '*.py owner@example.com',
    '',
  ].join('\n'),
);

test('parse: rules, owners, line numbers; comments and blanks skipped', () => {
  assert.equal(FILE.rules.length, 9);
  assert.equal(FILE.rules[0].pattern, '*');
  assert.deepEqual(FILE.rules[0].owners, ['@org/everyone']);
  assert.equal(FILE.rules[0].line, 2);
  assert.deepEqual(FILE.rules[2].owners, ['@org/core', '@alice']);
});

test('parse: negation is unsupported, invalid lines counted and named', () => {
  assert.deepEqual(FILE.negations, [{ line: 8, pattern: '!src/secret.js' }]);
  assert.equal(FILE.invalid.length, 1);
  assert.equal(FILE.invalid[0].line, 9);
  assert.equal(FILE.invalid[0].reason, 'no-owner');
  // A bad owner token makes the whole line invalid, never guessed.
  const bad = parseCodeowners('src/ not-an-owner\n');
  assert.equal(bad.rules.length, 0);
  assert.equal(bad.invalid[0].reason, 'bad-owner');
});

test('owner tokens: @user, @org/team and email only', () => {
  assert.equal(isOwnerToken('@alice'), true);
  assert.equal(isOwnerToken('@org/team-name'), true);
  assert.equal(isOwnerToken('owner@example.com'), true);
  assert.equal(isOwnerToken('alice'), false);
  assert.equal(isOwnerToken('@'), false);
  assert.equal(isOwnerToken('@@alice'), false);
});

test('match: last matching pattern wins', () => {
  // * and *.js and /src/ all match; /src/ is last.
  assert.deepEqual(matchCodeowners(FILE, 'src/app.js')?.owners, [
    '@org/core',
    '@alice',
  ]);
  assert.deepEqual(matchCodeowners(FILE, 'lib/app.js')?.owners, [
    '@org/js-team',
  ]);
  assert.deepEqual(matchCodeowners(FILE, 'README.md')?.owners, [
    '@org/everyone',
  ]);
});

test('match: negation is never applied', () => {
  // !src/secret.js must not un-own or re-own the file.
  assert.deepEqual(matchCodeowners(FILE, 'src/secret.js')?.owners, [
    '@org/core',
    '@alice',
  ]);
});

test('match: leading / anchors to the root', () => {
  const file = parseCodeowners('/docs/ @root-docs\ndocs/ @any-docs\n');
  assert.deepEqual(matchCodeowners(file, 'docs/a.md')?.owners, ['@any-docs']);
  assert.deepEqual(matchCodeowners(file, 'sub/docs/a.md')?.owners, [
    '@any-docs',
  ]);
  const anchoredOnly = parseCodeowners('/docs/ @root-docs\n');
  assert.equal(matchCodeowners(anchoredOnly, 'docs/a.md')?.owners[0], '@root-docs');
  assert.equal(matchCodeowners(anchoredOnly, 'sub/docs/a.md'), undefined);
});

test('match: no slash matches at any level; * does not cross /', () => {
  assert.deepEqual(matchCodeowners(FILE, 'a/b/c/app.js')?.owners, [
    '@org/js-team',
  ]);
  const file = parseCodeowners('docs/*.md @docs\n');
  assert.equal(matchCodeowners(file, 'docs/a.md')?.owners[0], '@docs');
  // * does not cross into sub/: docs/*.md is direct children only.
  assert.equal(matchCodeowners(file, 'docs/sub/a.md'), undefined);
  // But docs/* matches the sub directory name, owning its contents.
  const dirStar = parseCodeowners('docs/* @docs\n');
  assert.equal(matchCodeowners(dirStar, 'docs/sub/a.md')?.owners[0], '@docs');
  const star = parseCodeowners('*.md @md\n');
  assert.equal(matchCodeowners(star, 'x/y.md')?.owners[0], '@md');
});

test('match: ** crosses directories, ? is one character', () => {
  assert.deepEqual(matchCodeowners(FILE, 'src/generated/out.js')?.owners, [
    '@org/bots',
  ]);
  assert.deepEqual(matchCodeowners(FILE, 'a/b/generated/c/d.js')?.owners, [
    '@org/bots',
  ]);
  assert.deepEqual(matchCodeowners(FILE, 'file1.txt')?.owners, ['@bob']);
  assert.deepEqual(matchCodeowners(FILE, 'deep/file9.txt')?.owners, ['@bob']);
  // file12.txt: ? takes one char only, so the * default wins.
  assert.deepEqual(matchCodeowners(FILE, 'file12.txt')?.owners, [
    '@org/everyone',
  ]);
});

test('match: trailing / is a directory pattern', () => {
  const file = parseCodeowners('build/ @build-team\n');
  assert.equal(matchCodeowners(file, 'build/app.js')?.owners[0], '@build-team');
  assert.equal(
    matchCodeowners(file, 'packages/x/build/app.js')?.owners[0],
    '@build-team',
  );
  assert.equal(matchCodeowners(file, 'build', true)?.owners[0], '@build-team');
  // A file merely named build is not a directory match.
  assert.equal(matchCodeowners(file, 'build', false), undefined);
});

test('match: escaped \\# is a literal hash, brackets are literal', () => {
  assert.deepEqual(matchCodeowners(FILE, '#hash.txt')?.owners, ['@carol']);
  const file = parseCodeowners('[abc].js @literal\n');
  assert.equal(matchCodeowners(file, '[abc].js')?.owners[0], '@literal');
  assert.equal(matchCodeowners(file, 'a.js'), undefined);
});

test('match: no match returns undefined, never a guess', () => {
  const file = parseCodeowners('*.js @js\n');
  assert.equal(matchCodeowners(file, 'main.py'), undefined);
  assert.equal(matchCodeowners(file, ''), undefined);
});

test('sections: GitLab headers, defaults, optional owners', () => {
  const file = parseCodeowners(
    [
      '[Backend] @org/backend',
      'src/api/ @org/api',
      'src/db/',
      '^[Optional]',
      'notes/',
      '[Frontend][2]',
      'web/ @org/web',
    ].join('\n'),
  );
  assert.equal(file.sections.length, 3);
  assert.equal(file.sections[0].name, 'Backend');
  assert.deepEqual(file.sections[0].defaultOwners, ['@org/backend']);
  assert.equal(file.sections[1].optional, true);
  assert.equal(file.invalid.length, 0);
  // Section default owners apply when a rule lists none.
  assert.deepEqual(matchCodeowners(file, 'src/db/schema.sql')?.owners, [
    '@org/backend',
  ]);
  assert.deepEqual(matchCodeowners(file, 'src/api/x.ts')?.owners, ['@org/api']);
  // Optional section rule with no owners is kept, owners empty.
  const notes = matchCodeowners(file, 'notes/todo.md');
  assert.deepEqual(notes?.owners, []);
  assert.equal(notes?.optionalSection, true);
  const spoken = formatExplainCodeowners('CODEOWNERS', file);
  assert.match(spoken, /3 GitLab sections: Backend, Optional \(owners optional\), Frontend/);
});

test('distinct owners counted per rule, sorted, emails kept as written', () => {
  const owners = distinctOwners(FILE);
  const byName = new Map(owners.map((entry) => [entry.owner, entry.rules]));
  assert.equal(byName.get('@org/everyone'), 1);
  assert.equal(byName.get('owner@example.com'), 1);
  assert.equal(byName.get('@dave'), 1);
  assert.equal(owners.length, 10);
});

test('spoken who-owns: owners, pattern, line, read-only, honesty notes', () => {
  const rule = matchCodeowners(FILE, 'src/app.js');
  const spoken = formatWhoOwns('src/app.js', '.github/CODEOWNERS', FILE, rule);
  assert.match(
    spoken,
    /^src\/app\.js is owned by @org\/core and @alice, per pattern "\/src\/" in \.github\/CODEOWNERS line 4\./,
  );
  assert.match(spoken, /does not support negation/);
  assert.match(spoken, /1 invalid line \(line 9\)/);
  assert.match(spoken, /Read-only/);
});

test('spoken who-owns: no match said plainly; Hindi in Devanagari', () => {
  const file = parseCodeowners('*.js @js\n');
  const spoken = formatWhoOwns('main.py', 'CODEOWNERS', file, undefined);
  assert.match(spoken, /^No owner rule matches main\.py in CODEOWNERS/);
  const hindi = formatWhoOwns(
    'src/app.js',
    '.github/CODEOWNERS',
    FILE,
    matchCodeowners(FILE, 'src/app.js'),
    'hi',
  );
  assert.match(hindi, /src\/app\.js के owner हैं @org\/core और @alice/);
  assert.match(hindi, /negation नहीं चलता/);
});

test('spoken list and explain: counts, cap, sections', () => {
  const list = formatListOwners('.github/CODEOWNERS', FILE);
  assert.match(list, /lists 10 distinct owners across 9 rules:/);
  assert.match(list, /@org\/core \(1 rule\)/);
  const explain = formatExplainCodeowners('.github/CODEOWNERS', FILE);
  assert.match(explain, /has 9 owner rules and 10 distinct owners/);
  assert.match(explain, /last matching pattern wins/);
  const many = parseCodeowners(
    Array.from({ length: 20 }, (_, i) => `dir${i}/ @owner${i}`).join('\n'),
  );
  assert.match(formatListOwners('CODEOWNERS', many), /and 8 more/);
  const hindi = formatListOwners('CODEOWNERS', FILE, 'hi');
  assert.match(hindi, /अलग owner हैं/);
});

test('discovery: GitHub priority, walking up from the active file', () => {
  assert.deepEqual(codeownersCandidates(undefined), [
    '.github/CODEOWNERS',
    'CODEOWNERS',
    'docs/CODEOWNERS',
  ]);
  assert.deepEqual(codeownersCandidates('src/app.js'), [
    'src/.github/CODEOWNERS',
    'src/CODEOWNERS',
    'src/docs/CODEOWNERS',
    '.github/CODEOWNERS',
    'CODEOWNERS',
    'docs/CODEOWNERS',
  ]);
  assert.equal(codeownersRoot('.github/CODEOWNERS'), '');
  assert.equal(codeownersRoot('CODEOWNERS'), '');
  assert.equal(codeownersRoot('docs/CODEOWNERS'), '');
  assert.equal(codeownersRoot('sub/.github/CODEOWNERS'), 'sub');
  assert.equal(codeownersRoot('sub/docs/CODEOWNERS'), 'sub');
});

test('phrases: english intents', () => {
  assert.deepEqual(parseVoiceCommand('who owns this file'), {
    type: 'codeownersWhoOwns',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list code owners'), {
    type: 'codeownersListOwners',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('explain the codeowners file'), {
    type: 'codeownersExplain',
    language: 'en',
  });
});

test('phrases: hindi and hinglish intents', () => {
  for (const phrase of [
    'is file ka owner kaun hai',
    'यह file किसकी है',
    'इस file का owner कौन है',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'codeownersWhoOwns', language: 'hi' },
      phrase,
    );
  }
  assert.deepEqual(parseVoiceCommand('code owners batao'), {
    type: 'codeownersListOwners',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('codeowners file samjhao'), {
    type: 'codeownersExplain',
    language: 'hi',
  });
});

test('phrases: negations refused as unknown', () => {
  for (const phrase of [
    'do not tell me who owns this file',
    "don't list code owners",
    'never explain the codeowners file',
    'owner mat batao',
    'code owners mat batao',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('phrases: neighbours are not hijacked', () => {
  assert.equal(parseVoiceCommand('who wrote this line').type, 'gitBlame');
  assert.notEqual(parseVoiceCommand('who owns this repo').type, 'codeownersWhoOwns');
  assert.notEqual(
    parseVoiceCommand('list contributors').type,
    'codeownersListOwners',
  );
  assert.notEqual(parseVoiceCommand('explain this file').type, 'codeownersExplain');
  assert.notEqual(parseVoiceCommand('git status').type, 'codeownersWhoOwns');
});
