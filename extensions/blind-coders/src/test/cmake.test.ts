/**
 * CMake reader tests — static scanning (quoted strings,
 * bracket arguments and bracket comments, nested
 * parentheses, case-insensitive command names, generator
 * expressions spoken as words, malformed input warned by
 * line), the spoken summary (minimum version, project,
 * targets with source counts, find_package, options, C++
 * standard, subdirectories read one level deep, install
 * rules, testing, variables with secret-looking values
 * hidden, unknown commands counted by name), phrase parsing
 * with negations refused and neighbours (what targets does
 * this makefile have, what does the build target do, list
 * tasks, explain this file, explain this cmake with ai) not
 * hijacked, help lengths, and every stated README command
 * total matching package.json. Plain node:test; editor
 * wiring is covered in simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  cmakeSubdirectories,
  formatCMakeExplain,
  formatCMakeNoFile,
  formatCMakeTargetLinks,
  formatCMakeTargets,
  formatCMakeTooLarge,
  isCMakeListsName,
  parseCMake,
  scanCMake,
  speakableArg,
} from '../cmakePure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const CMAKE = [
  'cmake_minimum_required(VERSION 3.20)',
  'project(demo VERSION 1.2.3 LANGUAGES CXX C)',
  'set(CMAKE_CXX_STANDARD 17)',
  'set(APP_NAME "Demo App")',
  'set(API_TOKEN hunter2secretvalue)',
  'option(BUILD_TESTS "Build tests" ON)',
  'option(SIGNING_KEY "signing" OFF)',
  'find_package(Boost 1.80 REQUIRED COMPONENTS system filesystem)',
  'find_package(Threads)',
  'add_library(core STATIC src/core.cpp src/util.cpp)',
  'add_executable(app src/main.cpp)',
  'target_link_libraries(app PRIVATE core Boost::system $<CONFIG:Debug>)',
  'target_include_directories(app PUBLIC include ${CMAKE_CURRENT_SOURCE_DIR}/gen)',
  'add_subdirectory(src)',
  'install(TARGETS app core)',
  'install(FILES README.md DESTINATION share)',
  'enable_testing()',
  'add_test(NAME smoke COMMAND app --smoke)',
  'my_custom_helper(foo bar)',
  'my_custom_helper(baz)',
].join('\n');

const SUB = [
  'add_library(widget SHARED widget.cpp)',
  'target_link_libraries(widget PUBLIC core)',
].join('\n');

test('scan: quotes, bracket args/comments, nesting, case-insensitive', () => {
  const { commands, malformed } = scanCMake(
    [
      '# a line comment',
      '#[[ a bracket comment',
      'still comment ]]',
      'PROJECT(Demo VERSION 2.0)',
      'set(GREETING "hello (world) # not comment")',
      'set(LONG [[bracket (text) here]])',
      'set(NESTED a (b c) d)',
      'set(ESCAPED "say \\"hi\\"")',
      'add_executable(app',
      '  main.cpp # trailing comment',
      '  other.cpp)',
    ].join('\n'),
  );
  assert.deepEqual(malformed, []);
  assert.deepEqual(
    commands.map((c) => c.name),
    ['project', 'set', 'set', 'set', 'set', 'add_executable'],
  );
  assert.equal(commands[1].args[1], 'hello (world) # not comment');
  assert.equal(commands[2].args[1], 'bracket (text) here');
  assert.deepEqual(commands[3].args, ['NESTED', 'a', '(', 'b', 'c', ')', 'd']);
  assert.equal(commands[4].args[1], 'say "hi"');
  assert.deepEqual(commands[5].args, ['app', 'main.cpp', 'other.cpp']);
  const info = parseCMake('PROJECT(Demo VERSION 2.0)');
  assert.equal(info.projectName, 'Demo');
  assert.equal(info.projectVersion, '2.0');
});

test('scan: malformed input warned by line, never half-read silently', () => {
  assert.ok(parseCMake('add_executable(app main.cpp').malformed.length > 0);
  assert.ok(parseCMake('set(X "unterminated)').malformed.length > 0);
  assert.ok(parseCMake('set(X [[unterminated)').malformed.length > 0);
  assert.ok(parseCMake('#[[ unterminated comment').malformed.length > 0);
  assert.ok(parseCMake(')').malformed.length > 0);
  const spoken = formatCMakeExplain('add_executable(app main.cpp');
  assert.match(spoken, /Warning: part of the file did not parse cleanly/);
});

test('parse: project, targets, packages, options, standard, testing', () => {
  const info = parseCMake(CMAKE);
  assert.equal(info.minimumVersion, '3.20');
  assert.equal(info.projectName, 'demo');
  assert.equal(info.projectVersion, '1.2.3');
  assert.deepEqual(info.languages, ['CXX', 'C']);
  assert.equal(info.cxxStandard, '17');
  assert.deepEqual(
    info.targets.map((t) => [t.name, t.kind, t.libraryType, t.sourceCount]),
    [
      ['core', 'library', 'static', 2],
      ['app', 'executable', undefined, 1],
    ],
  );
  assert.deepEqual(info.packages[0], {
    name: 'Boost',
    version: '1.80',
    required: true,
    components: ['system', 'filesystem'],
  });
  assert.equal(info.packages[1].required, false);
  assert.deepEqual(
    info.options.map((o) => [o.name, o.defaultValue, o.secret]),
    [
      ['BUILD_TESTS', 'ON', false],
      ['SIGNING_KEY', 'OFF', true],
    ],
  );
  assert.deepEqual(info.subdirectories, ['src']);
  assert.equal(info.installCount, 2);
  assert.equal(info.testingEnabled, true);
  assert.equal(info.testCount, 1);
  assert.equal(info.unknown.get('my_custom_helper'), 2);
  assert.deepEqual(cmakeSubdirectories(CMAKE), ['src']);
  assert.deepEqual(
    cmakeSubdirectories('add_subdirectory(${CMAKE_BINARY_DIR}/x)'),
    [],
  );
});

test('parse: function bodies not interpreted, cxx_std feature read', () => {
  const info = parseCMake(
    [
      'function(make_thing name)',
      '  add_executable(${name} main.cpp)',
      'endfunction()',
      'add_executable(real main.cpp)',
      'target_compile_features(real PUBLIC cxx_std_20)',
      'include(CTest)',
    ].join('\n'),
  );
  assert.deepEqual(
    info.targets.map((t) => t.name),
    ['real'],
  );
  assert.equal(info.cxxStandard, '20');
  assert.equal(info.testingEnabled, true);
});

test('secrets and generator expressions are never spoken raw', () => {
  assert.equal(speakableArg('$<CONFIG:Debug>'), 'generator expression');
  assert.equal(speakableArg('${LIBS}'), 'variable LIBS');
  const explain = formatCMakeExplain(CMAKE);
  assert.doesNotMatch(explain, /hunter2secretvalue/);
  assert.match(explain, /API_TOKEN \(value hidden\)/);
  assert.match(explain, /SIGNING_KEY \(value hidden\)/);
  const links = formatCMakeTargetLinks(CMAKE, 'app');
  assert.match(links, /generator expression/);
  assert.doesNotMatch(links, /\$</);
  assert.doesNotMatch(links, /\$\{/);
});

test('explain: summary states read-only and every section', () => {
  const spoken = formatCMakeExplain(CMAKE, 'en', 'CMakeLists.txt', [
    { dir: 'src', text: SUB },
  ]);
  assert.match(spoken, /I did not run cmake; this is read-only/);
  assert.match(spoken, /needs CMake 3\.20 or newer/);
  assert.match(spoken, /project is demo, version 1\.2\.3, languages: CXX, C/);
  assert.match(spoken, /2 targets \(1 executable, 1 library\)/);
  assert.match(spoken, /core \(static library, 2 source files\)/);
  assert.match(spoken, /app \(executable, 1 source file\)/);
  assert.match(spoken, /Boost \(1\.80; required; components: system, filesystem\)/);
  assert.match(spoken, /BUILD_TESTS \(default ON\)/);
  assert.match(spoken, /language standard is set to C\+\+17/);
  assert.match(spoken, /APP_NAME = Demo App/);
  assert.match(spoken, /Subdirectories: src/);
  assert.match(spoken, /Subdirectory src defines 1 target: widget \(shared library, 1 source file\)/);
  assert.match(spoken, /2 install rules \(targets, files\)/);
  assert.match(spoken, /Testing is enabled, with 1 test registered/);
  assert.match(spoken, /my_custom_helper \(2 times\)/);
});

test('explain: missing and oversized subdirectories named honestly', () => {
  const spoken = formatCMakeExplain(CMAKE, 'en', 'CMakeLists.txt', [
    { dir: 'src', problem: 'missing' },
  ]);
  assert.match(spoken, /No CMakeLists\.txt was found in subdirectory src/);
  const large = formatCMakeExplain(CMAKE, 'en', 'CMakeLists.txt', [
    { dir: 'src', problem: 'tooLarge' },
  ]);
  assert.match(large, /subdirectory src is over one megabyte/);
  assert.match(
    formatCMakeExplain('project(x)'),
    /Testing does not appear to be enabled/,
  );
});

test('targets list capped with types, subdirectory targets named', () => {
  const many = Array.from(
    { length: 15 },
    (_, i) => `add_executable(t${i} main.cpp)`,
  ).join('\n');
  const list = formatCMakeTargets(many);
  assert.match(list, /has 15 targets: t0 \(executable, 1 source file\)/);
  assert.match(list, /and 3 more/);
  const withSub = formatCMakeTargets(CMAKE, 'en', 'CMakeLists.txt', [
    { dir: 'src', text: SUB },
  ]);
  assert.match(withSub, /has 3 targets:/);
  assert.match(withSub, /widget \(shared library, 1 source file\) in subdirectory src/);
  assert.match(formatCMakeTargets('project(x)'), /defines no targets/);
});

test('target links: libraries and includes, missing target, sub target', () => {
  const links = formatCMakeTargetLinks(CMAKE, 'app');
  assert.match(links, /app is executable, 1 source file/);
  assert.match(links, /It links: private: core, Boost::system, generator expression/);
  assert.match(
    links,
    /Include directories: public: include, variable CMAKE_CURRENT_SOURCE_DIR\/gen/,
  );
  assert.match(links, /did not run cmake/);
  const missing = formatCMakeTargetLinks(CMAKE, 'nope');
  assert.match(missing, /no target named nope/);
  assert.match(missing, /core, app/);
  const sub = formatCMakeTargetLinks(CMAKE, 'widget', 'en', 'CMakeLists.txt', [
    { dir: 'src', text: SUB },
  ]);
  assert.match(sub, /in subdirectory src/);
  assert.match(sub, /It links: public: core/);
  const noLinks = formatCMakeTargetLinks(CMAKE, 'core');
  assert.match(noLinks, /No target_link_libraries were found/);
});

test('empty, no-file and too-large are honest', () => {
  assert.match(formatCMakeExplain(''), /did not run cmake/);
  assert.match(formatCMakeExplain(''), /No targets are defined/);
  assert.match(formatCMakeNoFile('main.cpp'), /open file is main\.cpp/);
  assert.match(formatCMakeNoFile(undefined), /found no CMakeLists\.txt/);
  assert.match(formatCMakeTooLarge('CMakeLists.txt'), /over one megabyte/);
  assert.equal(isCMakeListsName('CMakeLists.txt'), true);
  assert.equal(isCMakeListsName('main.cpp'), false);
});

test('hindi answers are Devanagari', () => {
  const spoken = formatCMakeExplain(CMAKE, 'hi', 'CMakeLists.txt', [
    { dir: 'src', text: SUB },
  ]);
  assert.match(spoken, /यह CMakeLists\.txt है। मैंने cmake नहीं चलाया/);
  assert.match(spoken, /Project demo है/);
  assert.match(spoken, /targets हैं/);
  assert.doesNotMatch(spoken, /hunter2secretvalue/);
  assert.match(formatCMakeTargets(CMAKE, 'hi'), /targets हैं/);
  assert.match(formatCMakeTargetLinks(CMAKE, 'app', 'hi'), /link करता है/);
  assert.match(formatCMakeNoFile('main.cpp', 'hi'), /खुली फाइल main\.cpp है/);
});

test('phrases: english intents', () => {
  assert.deepEqual(parseVoiceCommand('explain this cmake'), {
    type: 'explainCMake',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('explain this cmakelists'), {
    type: 'explainCMake',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what targets does this cmake have'), {
    type: 'listCMakeTargets',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does the app target link'), {
    type: 'cmakeTargetLinks',
    target: 'app',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what libraries does the app target use'),
    { type: 'cmakeTargetLinks', target: 'app', language: 'en' },
  );
});

test('phrases: hindi and hinglish ask, hindi answers', () => {
  const cases: [string, object][] = [
    ['cmake samjhao', { type: 'explainCMake', language: 'hi' }],
    ['यह cmakelists समझाओ', { type: 'explainCMake', language: 'hi' }],
    ['cmake ke targets batao', { type: 'listCMakeTargets', language: 'hi' }],
    ['cmake के targets बताओ', { type: 'listCMakeTargets', language: 'hi' }],
    [
      'app target ki libraries batao',
      { type: 'cmakeTargetLinks', target: 'app', language: 'hi' },
    ],
    [
      'app target kya link karta hai',
      { type: 'cmakeTargetLinks', target: 'app', language: 'hi' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this cmake',
    'never list cmake targets',
    'cmake mat samjhao',
    'cmake मत समझाओ',
    'app target ki libraries mat batao',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.deepEqual(parseVoiceCommand('what targets does this makefile have'), {
    type: 'listMakefileTargets',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does the build target do'), {
    type: 'explainMakefileTarget',
    target: 'build',
    language: 'en',
  });
  assert.equal(parseVoiceCommand('list tasks').type, 'listTasks');
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.notEqual(
    parseVoiceCommand('explain this cmake with ai').type,
    'explainCMake',
  );
});

test('help: cmake aliases reach running, overview and topics under cap', () => {
  assert.match(formatHelp('cmake'), /explain this makefile/);
  assert.match(formatHelp('cmakelists'), /explain this makefile/);
  assert.ok(formatHelp('running').length < 500, 'running under 500');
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
  assert.match(readme, /CMake reader by voice/);
});
