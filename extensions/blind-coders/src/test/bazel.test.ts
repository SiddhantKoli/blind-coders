/**
 * Bazel reader tests — static Starlark scanning (load()
 * statements, rule calls with name = "..." kwargs,
 * string/list/dict literals, comments, select() noted as
 * conditional, glob() noted, malformed input warned by
 * line), the spoken summary (module name/version and
 * bazel_deps capped, workspace name and external repos
 * capped, BUILD targets with rule kind and name capped,
 * package default visibility), sha256 hashes and URL
 * credentials never spoken or kept, secret-looking
 * attribute values hidden, phrase parsing with negations
 * refused and neighbours (makefile/cmake/gradle target
 * phrases, list tasks, explain this file) not hijacked,
 * help lengths, and every stated README command total
 * matching package.json. Plain node:test; editor wiring
 * is covered in simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  bazelFileKind,
  formatBazelExplain,
  formatBazelNoFile,
  formatBazelTargetDeps,
  formatBazelTargets,
  formatBazelTooLarge,
  isBazelFileName,
  parseBazel,
  sanitizeBazelString,
  scanBazel,
} from '../bazelPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const SHA = 'a'.repeat(64);

const BUILD = [
  '# a comment with a "quote and (brackets',
  'load("@rules_cc//cc:defs.bzl", "cc_binary", "cc_library", "cc_test")',
  'package(default_visibility = ["//visibility:public"])',
  'cc_library(',
  '    name = "core",',
  '    srcs = ["core.cpp", "util.cpp"],',
  '    hdrs = ["core.h"],',
  '    visibility = ["//app:__pkg__"],',
  '    tags = ["manual"],',
  ')',
  'cc_binary(',
  '    name = "app",',
  '    srcs = glob(["*.cpp"]),',
  '    deps = [',
  '        ":core",',
  '        "@abseil-cpp//absl/strings",',
  '    ] + select({',
  '        "//conditions:default": [":core"],',
  '    }),',
  '    api_token = "supersecretvalue",',
  ')',
  'cc_test(',
  '    name = "core_test",',
  '    srcs = ["core_test.cpp"],',
  '    deps = [":core"],',
  ')',
  'filegroup(name = "data", srcs = ["data.txt"])',
  'exports_files(["README.md"])',
].join('\n');

const MODULE = [
  'module(name = "demo", version = "1.2.3")',
  'bazel_dep(name = "abseil-cpp", version = "20240116.0")',
  'bazel_dep(name = "googletest", version = "1.14.0", dev_dependency = True)',
  'maven = use_extension("@rules_jvm_external//:extensions.bzl", "maven")',
  'use_repo(maven, "maven")',
].join('\n');

const WORKSPACE = [
  'workspace(name = "demo_ws")',
  'http_archive(',
  '    name = "abseil",',
  `    sha256 = "${SHA}",`,
  '    urls = ["https://user:pass123@github.com/abseil/abseil-cpp/archive/x.zip?token=abc"],',
  ')',
  'git_repository(',
  '    name = "rules_cc",',
  '    remote = "https://github.com/bazelbuild/rules_cc.git",',
  ')',
  'register_toolchains("//toolchains:all")',
].join('\n');

test('scan: comments, strings, escapes, triple quotes', () => {
  const { tokens, malformed } = scanBazel(
    [
      '# comment (unbalanced',
      'x = "a (b) # not comment"',
      "y = 'it\\'s'",
      'z = """triple',
      'line"""',
      'w = r"raw\\n"',
    ].join('\n'),
  );
  assert.deepEqual(malformed, []);
  assert.deepEqual(
    tokens.filter((t) => t.kind === 'string').map((t) => t.value),
    ['a (b) # not comment', "it's", 'triple\nline', 'raw\\n'],
  );
});

test('scan: malformed input warned by line, never half-read silently', () => {
  assert.ok(parseBazel('cc_binary(name = "app", srcs = ["main.cpp"]').malformed.length > 0);
  assert.ok(parseBazel('x = "unterminated').malformed.length > 0);
  assert.ok(parseBazel(')').malformed.length > 0);
  const spoken = formatBazelExplain({
    fileName: 'BUILD',
    text: 'cc_binary(name = "app", srcs = ["main.cpp"]',
  });
  assert.match(spoken, /Warning: part of the file did not parse cleanly/);
});

test('parse: BUILD targets, kinds, loads, package visibility', () => {
  const info = parseBazel(BUILD, 'BUILD.bazel');
  assert.equal(info.kind, 'build');
  assert.deepEqual(info.defaultVisibility, ['//visibility:public']);
  assert.deepEqual(info.loads, [
    {
      label: '@rules_cc//cc:defs.bzl',
      symbols: ['cc_binary', 'cc_library', 'cc_test'],
    },
  ]);
  assert.deepEqual(
    info.targets.map((t) => [t.name, t.rule, t.category]),
    [
      ['core', 'cc_library', 'library'],
      ['app', 'cc_binary', 'binary'],
      ['core_test', 'cc_test', 'test'],
      ['data', 'filegroup', 'other'],
    ],
  );
  assert.equal(info.targets[0].srcsCount, 2);
  assert.deepEqual(info.targets[0].visibility, ['//app:__pkg__']);
  assert.deepEqual(info.targets[0].tags, ['manual']);
  assert.deepEqual(info.exportsFiles, ['README.md']);
  assert.deepEqual(info.malformed, []);
});

test('parse: select() conditional, glob() noted, deps extracted', () => {
  const app = parseBazel(BUILD, 'BUILD.bazel').targets[1];
  assert.deepEqual(app.deps, [':core', '@abseil-cpp//absl/strings', ':core']);
  assert.equal(app.depsConditional, true);
  assert.equal(app.srcsGlobPatterns, 1);
  assert.deepEqual(app.hiddenAttrs, ['api_token']);
});

test('parse: MODULE.bazel module, bazel_deps, extensions', () => {
  const info = parseBazel(MODULE, 'MODULE.bazel');
  assert.equal(info.kind, 'module');
  assert.equal(info.moduleName, 'demo');
  assert.equal(info.moduleVersion, '1.2.3');
  assert.deepEqual(info.bazelDeps, [
    { name: 'abseil-cpp', version: '20240116.0', dev: false },
    { name: 'googletest', version: '1.14.0', dev: true },
  ]);
  assert.deepEqual(info.extensions, [
    { label: '@rules_jvm_external//:extensions.bzl', name: 'maven' },
  ]);
  assert.deepEqual(info.useRepos, ['maven']);
});

test('parse: WORKSPACE external repos, hosts only, sha kept out', () => {
  const info = parseBazel(WORKSPACE, 'WORKSPACE');
  assert.equal(info.kind, 'workspace');
  assert.equal(info.workspaceName, 'demo_ws');
  assert.deepEqual(info.externalRepos, [
    { name: 'abseil', kind: 'http_archive', hosts: ['github.com'], hasSha256: true },
    { name: 'rules_cc', kind: 'git_repository', hosts: ['github.com'], hasSha256: false },
  ]);
  assert.deepEqual(info.toolchains, ['//toolchains:all']);
});

test('sha256, URL credentials and secrets are never kept or spoken', () => {
  assert.equal(sanitizeBazelString(SHA), 'hidden hash');
  assert.equal(
    sanitizeBazelString('https://user:pass123@example.com/x?token=abc'),
    'example.com',
  );
  for (const [text, fileName] of [
    [BUILD, 'BUILD.bazel'],
    [WORKSPACE, 'WORKSPACE'],
  ] as const) {
    const kept = JSON.stringify(parseBazel(text, fileName));
    assert.doesNotMatch(kept, /supersecretvalue/);
    assert.doesNotMatch(kept, /pass123/);
    assert.doesNotMatch(kept, new RegExp(SHA));
    const spoken = formatBazelExplain({ fileName, text });
    assert.doesNotMatch(spoken, /supersecretvalue|pass123|token=abc/);
    assert.doesNotMatch(spoken, new RegExp(SHA));
  }
  const explain = formatBazelExplain({ fileName: 'BUILD.bazel', text: BUILD });
  assert.match(explain, /Secret-looking values are hidden, names only: api_token/);
  const workspace = formatBazelExplain({ fileName: 'WORKSPACE', text: WORKSPACE });
  assert.match(workspace, /abseil \(http_archive, github\.com\)/);
  assert.match(workspace, /sha256 hashes are not read out/);
});

test('explain: BUILD with module companion states read-only', () => {
  const spoken = formatBazelExplain({
    fileName: 'BUILD.bazel',
    text: BUILD,
    module: { fileName: 'MODULE.bazel', text: MODULE },
  });
  assert.match(spoken, /This is BUILD\.bazel\. I did not run bazel; this is read-only, nothing was built or fetched\./);
  assert.match(spoken, /4 targets \(1 binary, 1 library, 1 test, 1 other\): core \(cc_library, library\), app \(cc_binary, binary\)/);
  assert.match(spoken, /package default visibility is: \/\/visibility:public/);
  assert.match(spoken, /module is demo, version 1\.2\.3/);
  assert.match(spoken, /2 bazel dependencies: abseil-cpp \(20240116\.0\), googletest \(1\.14\.0, dev\)/);
  assert.match(spoken, /1 load statement: @rules_cc\/\/cc:defs\.bzl/);
});

test('explain: MODULE and WORKSPACE primaries, BUILD companion', () => {
  const module = formatBazelExplain({
    fileName: 'MODULE.bazel',
    text: MODULE,
    build: { fileName: 'BUILD.bazel', text: BUILD },
  });
  assert.match(module, /module is demo, version 1\.2\.3/);
  assert.match(module, /1 module extension is used: maven/);
  assert.match(module, /Repos brought in by extensions: maven/);
  assert.match(module, /In the neighbouring BUILD\.bazel: 4 targets/);
  const workspace = formatBazelExplain({
    fileName: 'WORKSPACE.bazel',
    text: WORKSPACE,
  });
  assert.match(workspace, /workspace is named demo_ws/);
  assert.match(workspace, /2 external repositories:/);
  assert.match(workspace, /Registered toolchains: \/\/toolchains:all/);
});

test('explain: caps, private default, .bzl defs, empty file', () => {
  const many = Array.from(
    { length: 15 },
    (_, i) => `cc_library(name = "lib${i}", srcs = ["lib${i}.cpp"])`,
  ).join('\n');
  const spoken = formatBazelExplain({ fileName: 'BUILD', text: many });
  assert.match(spoken, /15 targets \(15 libraries\)/);
  assert.match(spoken, /and 7 more/);
  assert.match(spoken, /No package default visibility is set, so targets are private/);
  const bzl = formatBazelExplain({
    fileName: 'defs.bzl',
    text: [
      'load("//tools:helpers.bzl", "helper")',
      'DEFAULT_TAGS = ["manual"]',
      'API_KEY = "supersecretvalue"',
      'def my_macro(name, visibility = None):',
      '    native.cc_library(name = name)',
      'def _impl(ctx):',
      '    pass',
    ].join('\n'),
  });
  assert.match(bzl, /2 macros or functions are defined: my_macro, _impl/);
  assert.match(bzl, /Top-level variables: DEFAULT_TAGS, API_KEY/);
  assert.doesNotMatch(bzl, /supersecretvalue/);
  assert.match(
    formatBazelExplain({ fileName: 'BUILD', text: '' }),
    /No targets are defined in this BUILD file/,
  );
});

test('targets list capped with kinds distinguished', () => {
  const list = formatBazelTargets({ fileName: 'BUILD.bazel', text: BUILD });
  assert.match(
    list,
    /This bazel file has 4 targets \(1 binary, 1 library, 1 test, 1 other\): core \(cc_library, library\), app \(cc_binary, binary\), core_test \(cc_test, test\), data \(filegroup\)\./,
  );
  const many = Array.from(
    { length: 15 },
    (_, i) => `cc_binary(name = "bin${i}", srcs = ["main.cpp"])`,
  ).join('\n');
  assert.match(formatBazelTargets({ fileName: 'BUILD', text: many }), /and 3 more/);
  assert.match(
    formatBazelTargets({ fileName: 'MODULE.bazel', text: MODULE }),
    /found no BUILD file beside MODULE\.bazel/,
  );
  assert.match(
    formatBazelTargets({
      fileName: 'MODULE.bazel',
      text: MODULE,
      build: { fileName: 'BUILD', text: BUILD },
    }),
    /has 4 targets/,
  );
});

test('target deps: deps, srcs, visibility, tags, missing target', () => {
  const app = formatBazelTargetDeps(
    { fileName: 'BUILD.bazel', text: BUILD },
    'app',
  );
  assert.match(app, /app is a cc_binary target \(binary\)/);
  assert.match(app, /It depends on: :core, @abseil-cpp\/\/absl\/strings, :core/);
  assert.match(app, /Some deps come from select\(\), so they are conditional/);
  assert.match(app, /srcs come from glob\(\) \(1 pattern\)/);
  assert.match(app, /package default applies: \/\/visibility:public/);
  assert.match(app, /Secret-looking attribute values are hidden, names only: api_token/);
  assert.match(app, /did not run bazel; this is read-only/);
  const core = formatBazelTargetDeps(
    { fileName: 'BUILD.bazel', text: BUILD },
    'core',
  );
  assert.match(core, /It declares no deps/);
  assert.match(core, /It has 2 srcs/);
  assert.match(core, /Visibility: \/\/app:__pkg__/);
  assert.match(core, /Tags: manual/);
  const missing = formatBazelTargetDeps(
    { fileName: 'BUILD.bazel', text: BUILD },
    'nope',
  );
  assert.match(missing, /no target named nope/);
  assert.match(missing, /core, app, core_test, data/);
  assert.match(
    formatBazelTargetDeps({ fileName: 'BUILD.bazel', text: BUILD }, ''),
    /Which target\?/,
  );
});

test('file names, no-file and too-large are honest', () => {
  assert.equal(bazelFileKind('BUILD'), 'build');
  assert.equal(bazelFileKind('BUILD.bazel'), 'build');
  assert.equal(bazelFileKind('MODULE.bazel'), 'module');
  assert.equal(bazelFileKind('WORKSPACE'), 'workspace');
  assert.equal(bazelFileKind('WORKSPACE.bazel'), 'workspace');
  assert.equal(bazelFileKind('defs.bzl'), 'bzl');
  assert.equal(bazelFileKind('main.cpp'), undefined);
  assert.equal(isBazelFileName('BUILD.bazel'), true);
  assert.match(formatBazelNoFile('main.cpp'), /open file is main\.cpp/);
  assert.match(formatBazelNoFile(undefined), /found no bazel file/);
  assert.match(formatBazelTooLarge('BUILD.bazel'), /over one megabyte/);
});

test('hindi answers are Devanagari', () => {
  const spoken = formatBazelExplain(
    {
      fileName: 'BUILD.bazel',
      text: BUILD,
      module: { fileName: 'MODULE.bazel', text: MODULE },
    },
    'hi',
  );
  assert.match(spoken, /यह BUILD\.bazel है। मैंने bazel नहीं चलाया/);
  assert.match(spoken, /targets हैं/);
  assert.match(spoken, /Module demo है, version 1\.2\.3/);
  assert.doesNotMatch(spoken, /supersecretvalue/);
  assert.match(
    formatBazelTargets({ fileName: 'BUILD.bazel', text: BUILD }, 'hi'),
    /targets हैं/,
  );
  assert.match(
    formatBazelTargetDeps({ fileName: 'BUILD.bazel', text: BUILD }, 'app', 'hi'),
    /निर्भर है/,
  );
  assert.match(formatBazelNoFile('main.cpp', 'hi'), /खुली फाइल main\.cpp है/);
});

test('phrases: english intents', () => {
  assert.deepEqual(parseVoiceCommand('explain this bazel build'), {
    type: 'explainBazel',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('explain this bazel file'), {
    type: 'explainBazel',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what targets does this bazel file have'), {
    type: 'listBazelTargets',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does the app target depend on'), {
    type: 'bazelTargetDeps',
    target: 'app',
    language: 'en',
  });
});

test('phrases: hindi and hinglish ask, hindi answers', () => {
  const cases: [string, object][] = [
    ['bazel build samjhao', { type: 'explainBazel', language: 'hi' }],
    ['यह bazel समझाओ', { type: 'explainBazel', language: 'hi' }],
    ['bazel targets batao', { type: 'listBazelTargets', language: 'hi' }],
    ['bazel के targets बताओ', { type: 'listBazelTargets', language: 'hi' }],
    [
      'app target ki dependencies batao',
      { type: 'bazelTargetDeps', target: 'app', language: 'hi' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this bazel build',
    'never list bazel targets',
    'bazel mat samjhao',
    'bazel मत समझाओ',
    'app target ki dependencies mat batao',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.deepEqual(parseVoiceCommand('what targets does this makefile have'), {
    type: 'listMakefileTargets',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what targets does this cmake have'), {
    type: 'listCMakeTargets',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does the build target do'), {
    type: 'explainMakefileTarget',
    target: 'build',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does the app target link'), {
    type: 'cmakeTargetLinks',
    target: 'app',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('explain this gradle build'), {
    type: 'explainGradle',
    language: 'en',
  });
  assert.equal(parseVoiceCommand('list tasks').type, 'listTasks');
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.notEqual(
    parseVoiceCommand('explain this bazel build with ai').type,
    'explainBazel',
  );
});

test('help: bazel aliases reach running, overview and topics under cap', () => {
  assert.match(formatHelp('bazel'), /explain this makefile/);
  assert.match(formatHelp('starlark'), /explain this makefile/);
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
  assert.match(readme, /Bazel reader by voice/);
});
