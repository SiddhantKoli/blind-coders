/**
 * Dagger module reader tests — dagger.json parsing (name,
 * sdk as object or string, engineVersion, source,
 * dependencies reduced to host/path with credentials
 * stripped, secret-looking values hidden, malformed JSON
 * named unreadable), the static function scan (Python
 * @function defs, TypeScript @func methods, exported Go
 * methods in dagger-importing files; names and file names
 * only, code never evaluated), spoken formats in English
 * and Hindi, and phrase parsing with negations refused and
 * neighbours (dockerfile, explain this file, jsonNav keys,
 * list dependencies) not hijacked. Plain node:test; the
 * folder wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  daggerDependencySource,
  formatDaggerDependencies,
  formatDaggerFunctions,
  formatDaggerNoWorkspace,
  formatExplainDaggerModule,
  formatNoDaggerModule,
  looksSecret,
  parseDaggerModule,
  scanDaggerFunctions,
} from '../daggerPure';
import type { DaggerFileData } from '../daggerPure';
import { parseVoiceCommand } from '../parser';

const MODULE_JSON = JSON.stringify({
  name: 'ci-tools',
  sdk: { source: 'python' },
  engineVersion: 'v0.18.0',
  source: 'src',
  dependencies: [
    {
      name: 'wolfi',
      source: 'github.com/dagger/dagger/modules/wolfi@v0.18.0',
    },
    {
      name: 'private-lib',
      source: 'https://user:dep-pass@git.example.com/org/lib.git?token=abc',
    },
    { name: 'local-lib', source: '../local-lib' },
  ],
  include: ['src/**/*.py'],
  exclude: ['**/secret-notes.txt'],
});

const FUNCTIONS = [
  { name: 'build', file: 'ci_tools/main.py' },
  { name: 'test', file: 'ci_tools/main.py' },
  { name: 'publish', file: 'ci_tools/release.py' },
];

function loaded(): DaggerFileData {
  return { module: parseDaggerModule(MODULE_JSON), functions: FUNCTIONS };
}

test('parse: name, sdk object, engineVersion, source, other keys only', () => {
  const module = parseDaggerModule(MODULE_JSON);
  assert.equal(module?.name, 'ci-tools');
  assert.equal(module?.sdk, 'python');
  assert.equal(module?.engineVersion, 'v0.18.0');
  assert.equal(module?.source, 'src');
  assert.deepEqual(module?.otherKeys, ['include', 'exclude']);
  // Other settings keep key names only, never their values.
  assert.doesNotMatch(JSON.stringify(module), /secret-notes/);
});

test('parse: sdk as a plain string, minimal and unnamed modules', () => {
  const module = parseDaggerModule(
    JSON.stringify({ name: 'go-mod', sdk: 'go' }),
  );
  assert.equal(module?.sdk, 'go');
  assert.deepEqual(module?.dependencies, []);
  const bare = parseDaggerModule('{}');
  assert.equal(bare?.name, undefined);
  assert.equal(bare?.sdk, undefined);
  assert.deepEqual(bare?.otherKeys, []);
});

test('dependencies: host and path only, credentials stripped', () => {
  const module = parseDaggerModule(MODULE_JSON);
  assert.deepEqual(module?.dependencies[0], {
    name: 'wolfi',
    kind: 'remote',
    host: 'github.com',
    remotePath: 'dagger/dagger/modules/wolfi',
  });
  assert.deepEqual(module?.dependencies[1], {
    name: 'private-lib',
    kind: 'remote',
    host: 'git.example.com',
    remotePath: 'org/lib.git',
  });
  assert.deepEqual(module?.dependencies[2], {
    name: 'local-lib',
    kind: 'local',
    path: '../local-lib',
  });
  assert.doesNotMatch(JSON.stringify(module), /dep-pass|token=abc/);
  assert.deepEqual(daggerDependencySource('git@github.com:org/mod.git'), {
    kind: 'remote',
    host: 'github.com',
    remotePath: 'org/mod.git',
  });
  assert.deepEqual(daggerDependencySource('./sibling'), {
    kind: 'local',
    path: './sibling',
  });
});

test('secret-looking values are hidden, never kept', () => {
  assert.equal(looksSecret('token=abc123'), true);
  assert.equal(looksSecret('https://user:pass@example.com/x'), true);
  assert.equal(looksSecret('v0.18.0'), false);
  const module = parseDaggerModule(
    JSON.stringify({
      name: 'password=hunter2',
      sdk: { source: 'python' },
      engineVersion: 'token=abc123',
      source: 'src',
    }),
  );
  assert.equal(module?.name, undefined);
  assert.equal(module?.engineVersion, undefined);
  assert.equal(module?.sdk, 'python');
  const spoken = formatExplainDaggerModule(
    { module, functions: [] },
    'dagger.json',
  );
  assert.doesNotMatch(spoken, /hunter2|abc123/);
  assert.match(spoken, /no name written/);
});

test('malformed JSON is unreadable, not guessed at', () => {
  assert.equal(parseDaggerModule('{not json'), undefined);
  assert.equal(parseDaggerModule(''), undefined);
  assert.equal(parseDaggerModule('[1, 2]'), undefined);
  assert.equal(parseDaggerModule('"just a string"'), undefined);
  const spoken = formatExplainDaggerModule(
    { problem: 'malformed' },
    'ci/dagger.json',
  );
  assert.match(spoken, /ci\/dagger\.json could not be read/);
  assert.match(spoken, /malformed JSON/);
  assert.match(spoken, /will not guess/);
  const tooLarge = formatDaggerFunctions(
    { problem: 'too-large' },
    'ci/dagger.json',
  );
  assert.match(tooLarge, /over one megabyte, so I refused to read it/);
});

test('scan: python @function defs only, names only', () => {
  const names = scanDaggerFunctions(
    'main.py',
    [
      'import dagger',
      'from dagger import dag, function, object_type',
      '',
      '@object_type',
      'class CiTools:',
      '    @function',
      '    async def build(self, source: dagger.Directory) -> str:',
      '        return "built with token=py-secret"',
      '',
      '    @dagger.function',
      '    def test(self) -> str:',
      '        return "ok"',
      '',
      '    def helper(self) -> str:',
      '        return "not a dagger function"',
      '',
      '@function',
      'def top_level() -> str:',
      '    return "ok"',
    ].join('\n'),
  );
  assert.deepEqual(names, ['build', 'test', 'top_level']);
});

test('scan: typescript @func methods only', () => {
  const names = scanDaggerFunctions(
    'index.ts',
    [
      'import { dag, func, object } from "@dagger.io/dagger"',
      '',
      '@object()',
      'export class CiTools {',
      '  @func()',
      '  async build(source: Directory): Promise<string> {',
      '    return "built"',
      '  }',
      '',
      '  @func()',
      '  test(): string {',
      '    return "ok"',
      '  }',
      '',
      '  helper(): string {',
      '    return "not a dagger function"',
      '  }',
      '}',
    ].join('\n'),
  );
  assert.deepEqual(names, ['build', 'test']);
});

test('scan: go exported methods only in dagger-importing files', () => {
  const withDagger = scanDaggerFunctions(
    'main.go',
    [
      'package main',
      '',
      'import (',
      '  "context"',
      '  "dagger/ci-tools/internal/dagger"',
      ')',
      '',
      'type CiTools struct{}',
      '',
      'func (m *CiTools) Build(ctx context.Context) (string, error) {',
      '  return "built", nil',
      '}',
      '',
      'func (m *CiTools) helper() string { return "no" }',
      '',
      'func plain() {}',
    ].join('\n'),
  );
  assert.deepEqual(withDagger, ['Build']);
  const withoutDagger = scanDaggerFunctions(
    'util.go',
    ['package util', '', 'func (u *Util) Build() {}'].join('\n'),
  );
  assert.deepEqual(withoutDagger, []);
  assert.deepEqual(scanDaggerFunctions('notes.txt', '@function\ndef x():'), []);
});

test('explain: full spoken summary, read-only, statically scanned', () => {
  const spoken = formatExplainDaggerModule(loaded(), 'ci/dagger.json');
  assert.match(
    spoken,
    /^Dagger module ci-tools at ci\/dagger\.json: python SDK, engine version v0\.18\.0, source folder src\./,
  );
  assert.match(
    spoken,
    /3 dependencies: wolfi \(remote from github\.com, never fetched\), private-lib \(remote from git\.example\.com, never fetched\), local-lib \(local \.\.\/local-lib\)\./,
  );
  assert.match(
    spoken,
    /3 functions found by scanning the source folder statically — the code was not run: build in ci_tools\/main\.py, test in ci_tools\/main\.py, publish in ci_tools\/release\.py\./,
  );
  assert.match(spoken, /Other settings written: include, exclude/);
  assert.match(
    spoken,
    /Read-only: dagger was not run, no engine was started, and no dependency was fetched\./,
  );
  assert.doesNotMatch(spoken, /dep-pass|token=abc/);
});

test('explain: caps, none found, source not scanned', () => {
  const many: DaggerFileData = {
    module: parseDaggerModule(MODULE_JSON),
    functions: Array.from({ length: 14 }, (_, i) => ({
      name: `fn${i}`,
      file: 'main.py',
    })),
    functionsCapped: true,
  };
  const spoken = formatExplainDaggerModule(many, 'dagger.json');
  assert.match(spoken, /14 functions found/);
  assert.match(spoken, /and 4 more/);
  assert.match(spoken, /scan stopped at its cap/);

  const none = formatExplainDaggerModule(
    { module: parseDaggerModule('{}'), functions: [] },
    'dagger.json',
  );
  assert.match(none, /no name written/);
  assert.match(none, /No dependencies written\./);
  assert.match(none, /found no functions — the code was not run/);

  const unscanned = formatExplainDaggerModule(
    { module: parseDaggerModule(MODULE_JSON), sourceNotScanned: true },
    'dagger.json',
  );
  assert.match(unscanned, /source folder could not be scanned/);
});

test('functions format: grouped by file, capped, none, unscanned', () => {
  const spoken = formatDaggerFunctions(loaded(), 'ci/dagger.json');
  assert.match(
    spoken,
    /^3 dagger functions in ci-tools, grouped by file — found by scanning statically, the code was not run: ci_tools\/main\.py: build, test; ci_tools\/release\.py: publish\./,
  );
  assert.match(spoken, /dagger was not run/);

  const none = formatDaggerFunctions(
    { module: parseDaggerModule(MODULE_JSON), functions: [] },
    'dagger.json',
  );
  assert.match(none, /found no functions/);
  assert.match(none, /may be written another way/);

  const unscanned = formatDaggerFunctions(
    { module: parseDaggerModule(MODULE_JSON), sourceNotScanned: true },
    'dagger.json',
  );
  assert.match(unscanned, /could not be scanned/);
});

test('dependencies format: name, host and path, credentials stripped', () => {
  const spoken = formatDaggerDependencies(loaded(), 'ci/dagger.json');
  assert.match(
    spoken,
    /^ci-tools uses 3 dependencies: wolfi \(remote from github\.com, path dagger\/dagger\/modules\/wolfi, never fetched\)/,
  );
  assert.match(spoken, /private-lib \(remote from git\.example\.com, path org\/lib\.git, never fetched\)/);
  assert.match(spoken, /local-lib \(local \.\.\/local-lib\)/);
  assert.doesNotMatch(spoken, /dep-pass|token=abc|v0\.18\.0/);

  const none = formatDaggerDependencies(
    { module: parseDaggerModule('{"name":"solo"}') },
    'dagger.json',
  );
  assert.match(none, /^solo has no dependencies written\./);
});

test('no module and no workspace formats', () => {
  assert.match(
    formatNoDaggerModule('src'),
    /^No dagger\.json found beside the open file or walking up from src to the workspace root\./,
  );
  assert.match(
    formatDaggerNoWorkspace(),
    /No file or workspace is open/,
  );
});

test('hindi formats answer in devanagari', () => {
  const explain = formatExplainDaggerModule(loaded(), 'ci/dagger.json', 'hi');
  assert.match(explain, /ci\/dagger\.json में dagger module ci-tools/);
  assert.match(explain, /3 dependencies:/);
  assert.match(explain, /statically scan करने पर 3 functions मिले/);
  assert.match(explain, /code चलाया नहीं गया/);
  assert.match(explain, /dagger नहीं चलाया गया, कोई engine शुरू नहीं किया गया/);
  assert.doesNotMatch(explain, /dep-pass/);

  const functions = formatDaggerFunctions(loaded(), 'ci/dagger.json', 'hi');
  assert.match(functions, /ci-tools में 3 dagger functions, file के हिसाब से/);

  const dependencies = formatDaggerDependencies(
    loaded(),
    'ci/dagger.json',
    'hi',
  );
  assert.match(dependencies, /ci-tools 3 dependencies इस्तेमाल करता है:/);
  assert.match(formatNoDaggerModule('src', 'hi'), /कोई dagger\.json नहीं मिली/);
  assert.match(formatDaggerNoWorkspace('hi'), /कोई file या workspace खुला नहीं है/);
});

test('phrases: english intents', () => {
  assert.deepEqual(parseVoiceCommand('explain this dagger module'), {
    type: 'daggerExplain',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list dagger functions'), {
    type: 'daggerFunctions',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what dependencies does this dagger module use'),
    { type: 'daggerDependencies', language: 'en' },
  );
  assert.deepEqual(parseVoiceCommand('explain this dagger.json'), {
    type: 'daggerExplain',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('dagger functions'), {
    type: 'daggerFunctions',
    language: 'en',
  });
});

test('phrases: hindi and hinglish answer in hindi', () => {
  for (const phrase of [
    'dagger module samjhao',
    'यह dagger समझाओ',
    'dagger samjhao',
    'इस dagger module को समझाओ',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'daggerExplain',
      language: 'hi',
    });
  }
  assert.deepEqual(parseVoiceCommand('dagger functions batao'), {
    type: 'daggerFunctions',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('इस dagger module के functions बताओ'),
    { type: 'daggerFunctions', language: 'hi' },
  );
  assert.deepEqual(
    parseVoiceCommand('dagger module ki dependencies batao'),
    { type: 'daggerDependencies', language: 'hi' },
  );
  assert.deepEqual(
    parseVoiceCommand('इस dagger module की dependencies बताओ'),
    { type: 'daggerDependencies', language: 'hi' },
  );
});

test('phrases: negations refused as unknown', () => {
  for (const phrase of [
    'do not explain this dagger module',
    "don't list dagger functions",
    'never explain this dagger module',
    'dagger module mat samjhao',
    'dagger module मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('phrases: neighbours are not hijacked', () => {
  assert.equal(
    parseVoiceCommand('explain this dockerfile').type,
    'explainDockerfile',
  );
  assert.equal(
    parseVoiceCommand('what ports does this expose').type,
    'dockerPorts',
  );
  assert.notEqual(
    parseVoiceCommand('explain this file').type,
    'daggerExplain',
  );
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.notEqual(
    parseVoiceCommand('list dependencies').type,
    'daggerDependencies',
  );
  assert.notEqual(
    parseVoiceCommand('explain this dagger module with ai').type,
    'daggerExplain',
  );
  assert.deepEqual(parseVoiceCommand('help with dagger'), {
    type: 'help',
    topic: 'dagger',
  });
  assert.deepEqual(parseVoiceCommand('help with dagger module'), {
    type: 'help',
    topic: 'dagger module',
  });
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  ) as { contributes: { commands: unknown[] } };
  const count = pkg.contributes.commands.length;
  const flat = fs
    .readFileSync(path.join(root, 'README.md'), 'utf8')
    .replace(/\s+/g, ' ');
  const stated = [...flat.matchAll(/(\d+) commands in total/g)].map((m) =>
    Number(m[1]),
  );
  assert.ok(stated.length > 10, 'README states the total repeatedly');
  for (const total of stated) {
    assert.equal(total, count, 'every stated total is the real count');
  }
  assert.match(flat, /Dagger module reader by voice/);
});
