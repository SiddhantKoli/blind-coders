/**
 * Makefile reader tests — static parsing (targets, pattern and
 * double-colon rules, .PHONY, prerequisites incl. order-only,
 * target-specific variables, variables, includes named not
 * followed, conditional blocks, line continuations, comments,
 * malformed lines warned by number), recipe summarization that
 * never speaks a full line or a secret-looking value, spoken
 * formats in English and Hindi with caps, phrase parsing with
 * negations refused and neighbours (run the build task, list
 * tasks, explain this file, explain this makefile with ai,
 * what does this function do) not hijacked, help lengths, and
 * every stated README command total matching package.json.
 * Plain node:test; editor wiring is covered in simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatMakefileExplain,
  formatMakefileNoFile,
  formatMakefileTarget,
  formatMakefileTargets,
  formatMakefileTooLarge,
  isMakefileName,
  isSecretVariableName,
  parseMakefile,
  recipeProgram,
} from '../makefilePure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const MAKEFILE = [
  '# A comment',
  'CC = gcc',
  'API_TOKEN = hunter2secretvalue',
  'CFLAGS := -O2 \\',
  '  -Wall # trailing comment',
  'include common.mk',
  '-include local.mk',
  '.PHONY: all clean',
  'all: build test',
  'build: CFLAGS = -O3',
  'build: API_KEY = abc123secretvalue',
  'build: main.o util.o | dist',
  '\t$(CC) -o app main.o util.o',
  '\tAPI_TOKEN=xyzsecret ./deploy.sh --flag',
  '\techo built',
  'test: build',
  '\t./run-tests.sh',
  '%.o: %.c',
  '\t$(CC) -c $< -o $@',
  'clean::',
  '\trm -rf dist',
  'ifeq ($(OS),Windows)',
  'win:',
  '\techo windows',
  'endif',
].join('\n');

test('parse: targets, pattern, double-colon, phony, default', () => {
  const info = parseMakefile(MAKEFILE);
  assert.equal(info.defaultTarget, 'all');
  assert.deepEqual(
    info.targets.map((target) => target.name),
    ['all', 'build', 'test', '%.o', 'clean', 'win'],
  );
  const build = info.targets.find((target) => target.name === 'build');
  assert.deepEqual(build?.prerequisites, ['main.o', 'util.o']);
  assert.deepEqual(build?.orderOnlyPrerequisites, ['dist']);
  assert.equal(build?.recipe.length, 3);
  assert.equal(info.targets.find((t) => t.name === '%.o')?.pattern, true);
  assert.equal(info.targets.find((t) => t.name === 'clean')?.doubleColon, true);
  assert.deepEqual(info.phony, ['all', 'clean']);
  assert.equal(info.targets.find((t) => t.name === 'all')?.phony, true);
  assert.deepEqual(info.malformed, []);
});

test('parse: variables, continuations, comments, includes, conditionals', () => {
  const info = parseMakefile(MAKEFILE);
  assert.deepEqual(
    info.variables.map((variable) => variable.name),
    ['CC', 'API_TOKEN', 'CFLAGS'],
  );
  assert.equal(
    info.variables.find((v) => v.name === 'CFLAGS')?.value,
    '-O2 -Wall',
  );
  assert.equal(info.variables.find((v) => v.name === 'API_TOKEN')?.secret, true);
  assert.deepEqual(
    info.includes.map((include) => [include.files, include.optional]),
    [
      [['common.mk'], false],
      [['local.mk'], true],
    ],
  );
  assert.deepEqual(info.conditionals, ['ifeq']);
});

test('parse: target-specific variables, secret marked', () => {
  const info = parseMakefile(MAKEFILE);
  const build = info.targets.find((target) => target.name === 'build');
  assert.deepEqual(
    build?.targetVariables.map((v) => [v.name, v.secret]),
    [
      ['CFLAGS', false],
      ['API_KEY', true],
    ],
  );
});

test('parse: .DEFAULT_GOAL, static pattern, inline recipe, define', () => {
  const info = parseMakefile(
    [
      '.DEFAULT_GOAL := test',
      'all: build',
      'objects: %.o: %.c',
      '\tgcc -c $<',
      'quick: ; echo quick',
      'define GREETING',
      'hello',
      'endef',
      'test:',
      '\techo test',
    ].join('\n'),
  );
  assert.equal(info.defaultTarget, 'test');
  assert.equal(info.targets.find((t) => t.name === 'objects')?.pattern, true);
  assert.deepEqual(info.targets.find((t) => t.name === 'quick')?.recipe, [
    'echo quick',
  ]);
  assert.ok(info.variables.some((v) => v.name === 'GREETING'));
  assert.deepEqual(info.malformed, []);
});

test('parse: malformed lines warned by number, never half-read silently', () => {
  const info = parseMakefile(
    ['all: build', 'this is not make syntax', '    echo spaces not tab', 'build:', '\techo ok'].join('\n'),
  );
  assert.deepEqual(info.malformed, [2, 3]);
  const spoken = formatMakefileExplain(
    ['all: build', 'nonsense here'].join('\n'),
  );
  assert.match(spoken, /Warning: 1 line did not parse \(line 2\)/);
  assert.match(spoken, /may be incomplete/);
  // Unterminated conditional and orphan recipe also warn.
  assert.ok(parseMakefile('ifeq ($(A),b)\nall:\n\techo x').malformed.length > 0);
  assert.deepEqual(parseMakefile('\techo orphan').malformed, [1]);
  assert.deepEqual(parseMakefile('endif').malformed, [1]);
});

test('secrets: names recognized, values never spoken', () => {
  for (const name of ['API_KEY', 'TOKEN', 'DB_PASSWORD', 'MY_SECRET', 'AUTH_TOKEN']) {
    assert.equal(isSecretVariableName(name), true, name);
  }
  for (const name of ['CC', 'CFLAGS', 'AUTHOR', 'KEYBOARD_LAYOUT']) {
    assert.equal(isSecretVariableName(name), false, name);
  }
  const explain = formatMakefileExplain(MAKEFILE);
  assert.doesNotMatch(explain, /hunter2secretvalue/);
  assert.match(explain, /API_TOKEN \(value hidden\)/);
  const build = formatMakefileTarget(MAKEFILE, 'build');
  assert.doesNotMatch(build, /abc123secretvalue|xyzsecret/);
  assert.match(build, /API_KEY \(value hidden\)/);
  assert.match(build, /CFLAGS = -O3/);
});

test('recipe programs: first program only, assignments skipped', () => {
  assert.equal(recipeProgram('$(CC) -o app main.o'), 'variable CC');
  assert.equal(recipeProgram('@echo hello'), 'echo');
  assert.equal(recipeProgram('-rm -rf dist'), 'rm');
  assert.equal(recipeProgram('API_TOKEN=xyz ./deploy.sh --flag'), 'deploy.sh');
  assert.equal(recipeProgram('export TOKEN=xyz'), 'assignment to TOKEN');
  assert.equal(recipeProgram('cd sub && make all'), 'cd');
  const build = formatMakefileTarget(MAKEFILE, 'build');
  assert.match(build, /recipe has 3 commands, starting with: variable CC, deploy\.sh, echo/);
  assert.doesNotMatch(build, /-o app|--flag/);
});

test('explain: summary states read-only, default, counts, includes, phony', () => {
  const spoken = formatMakefileExplain(MAKEFILE);
  assert.match(spoken, /I did not run make; this is read-only/);
  assert.match(spoken, /default target is all/);
  assert.match(spoken, /6 targets: all \(default, \.PHONY\), build/);
  assert.match(spoken, /%\.o \(pattern rule\)/);
  assert.match(spoken, /clean \(double-colon, \.PHONY\)/);
  assert.match(spoken, /3 variables: CC, API_TOKEN \(value hidden\), CFLAGS/);
  assert.match(spoken, /includes common\.mk, local\.mk \(optional\) — named only, not followed/);
  assert.match(spoken, /\.PHONY targets: all, clean/);
  assert.match(spoken, /1 conditional block \(ifeq\)/);
});

test('targets list and single target, caps and missing target', () => {
  const many = Array.from({ length: 15 }, (_, i) => `t${i}:`).join('\n');
  const list = formatMakefileTargets(many);
  assert.match(list, /has 15 targets: t0 \(default\)/);
  assert.match(list, /and 3 more/);
  const missing = formatMakefileTarget(MAKEFILE, 'nope');
  assert.match(missing, /no target named nope/);
  assert.match(missing, /all, build, test/);
  const pattern = formatMakefileTarget(MAKEFILE, '%.o');
  assert.match(pattern, /%\.o is a pattern rule/);
  assert.match(pattern, /depends on: %\.c/);
  const all = formatMakefileTarget(MAKEFILE, 'all');
  assert.match(all, /default target/);
  assert.match(all, /no recipe commands; it only groups/);
});

test('empty, no-file and too-large are honest', () => {
  assert.match(formatMakefileExplain('# only a comment\n'), /no targets or variables/);
  assert.match(formatMakefileExplain(''), /did not run make/);
  assert.match(formatMakefileTargets('CC = gcc'), /no targets/);
  assert.match(formatMakefileNoFile('main.c'), /open file is main\.c, not a Makefile/);
  assert.match(formatMakefileNoFile(undefined), /found no Makefile/);
  assert.match(formatMakefileTooLarge('Makefile'), /over one megabyte/);
  assert.equal(isMakefileName('Makefile'), true);
  assert.equal(isMakefileName('makefile'), true);
  assert.equal(isMakefileName('GNUmakefile'), true);
  assert.equal(isMakefileName('Makefile.bak'), false);
});

test('hindi answers are Devanagari', () => {
  const spoken = formatMakefileExplain(MAKEFILE, 'hi');
  assert.match(spoken, /यह Makefile है। मैंने make नहीं चलाया/);
  assert.match(spoken, /Default target all है/);
  assert.doesNotMatch(spoken, /hunter2secretvalue/);
  assert.match(formatMakefileTargets(MAKEFILE, 'hi'), /targets हैं/);
  assert.match(formatMakefileTarget(MAKEFILE, 'build', 'hi'), /build एक target है/);
  assert.match(formatMakefileNoFile('main.c', 'hi'), /खुली फाइल main\.c है/);
});

test('phrases: english intents', () => {
  assert.deepEqual(parseVoiceCommand('explain this makefile'), {
    type: 'explainMakefile',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what targets does this makefile have'),
    { type: 'listMakefileTargets', language: 'en' },
  );
  assert.deepEqual(parseVoiceCommand('list makefile targets'), {
    type: 'listMakefileTargets',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does the build target do'), {
    type: 'explainMakefileTarget',
    target: 'build',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('explain the clean target'), {
    type: 'explainMakefileTarget',
    target: 'clean',
    language: 'en',
  });
});

test('phrases: hindi and hinglish ask, hindi answers', () => {
  const cases: [string, object][] = [
    ['makefile samjhao', { type: 'explainMakefile', language: 'hi' }],
    ['यह makefile समझाओ', { type: 'explainMakefile', language: 'hi' }],
    ['मेकफाइल समझाओ', { type: 'explainMakefile', language: 'hi' }],
    ['makefile ke targets batao', { type: 'listMakefileTargets', language: 'hi' }],
    ['मेकफाइल के टारगेट बताओ', { type: 'listMakefileTargets', language: 'hi' }],
    [
      'build target kya karta hai',
      { type: 'explainMakefileTarget', target: 'build', language: 'hi' },
    ],
    [
      'build टारगेट समझाओ',
      { type: 'explainMakefileTarget', target: 'build', language: 'hi' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this makefile',
    'never list makefile targets',
    'makefile mat samjhao',
    'makefile मत समझाओ',
    'build target mat samjhao',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.equal(parseVoiceCommand('run the build task').type, 'runNamedTask');
  assert.equal(parseVoiceCommand('list tasks').type, 'listTasks');
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.notEqual(
    parseVoiceCommand('explain this makefile with ai').type,
    'explainMakefile',
  );
  assert.equal(
    parseVoiceCommand('what does this function do').type,
    'explainFunction',
  );
  assert.equal(
    parseVoiceCommand('what does the auth module do').type,
    'askCodebase',
  );
});

test('help: running topic lists it, overview and topics under cap', () => {
  const topic = formatHelp('running');
  assert.match(topic, /explain this makefile/);
  assert.ok(topic.length < 490, `running help is ${topic.length} chars`);
  assert.match(formatHelp('makefile'), /explain this makefile/);
  assert.match(formatHelp('make'), /explain this makefile/);
  assert.match(formatHelp('targets'), /explain this makefile/);
  assert.ok(formatHelp().length < 500, 'overview under 500');
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const count = pkg.contributes.commands.length;
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const flat = readme.replace(/\s+/g, ' ');
  const stated = [
    ...flat.matchAll(/(\d+) commands in total/g),
    ...flat.matchAll(/There are (\d+) commands/g),
  ].map((match) => Number(match[1]));
  assert.ok(stated.length > 10, 'README states the total repeatedly');
  for (const total of stated) {
    assert.equal(total, count, 'every stated total is the real count');
  }
  assert.match(readme, /Makefile reader by voice/);
});
