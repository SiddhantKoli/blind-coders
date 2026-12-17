/**
 * Conan + vcpkg reader tests — static parsing of
 * conanfile.txt sections, conanfile.py recipe attributes
 * (never evaluated, methods not read), vcpkg.json
 * dependencies/features/overrides/baseline and
 * vcpkg-configuration.json registry hosts, secret-looking
 * option values hidden, malformed files named unreadable,
 * caps, phrase parsing with negations refused and
 * neighbours (cmake phrases, list dependencies, explain
 * this file) not hijacked, help lengths, and every stated
 * README command total matching package.json. Plain
 * node:test; editor wiring is covered in simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatConanDependencies,
  formatConanExplain,
  formatConanNoFile,
  formatConanTooLarge,
  formatVcpkgExplain,
  isConanFileName,
  isVcpkgFileName,
  parseConanPy,
  parseConanRef,
  parseConanTxt,
  parseVcpkg,
  registryHost,
} from '../conanPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const TXT = [
  '[requires]',
  'fmt/10.2.1',
  'spdlog/1.12.0',
  'boost/[>=1.80 <2.0]',
  '[build_requires]',
  'cmake/3.27.0',
  '[tool_requires]',
  'ninja/1.11.1',
  '[generators]',
  'CMakeDeps',
  'CMakeToolchain',
  '[options]',
  'fmt:shared=True',
  'fmt:api_key=hunter2value',
  '[layout]',
  'cmake_layout',
  '[imports]',
].join('\n');

const PY = [
  'from conan import ConanFile',
  '',
  'class DemoConan(ConanFile):',
  '    name = "demo"',
  '    version = "1.2.3"',
  '    settings = "os", "compiler", "build_type", "arch"',
  '    options = {"shared": [True, False], "fPIC": [True, False],',
  '               "api_token": ["ANY"]}',
  '    default_options = {"shared": False, "fPIC": True,',
  '                       "api_token": "tokvalue123"}',
  '    requires = "fmt/10.2.1", "spdlog/1.12.0"',
  '    tool_requires = "cmake/3.27.0"',
  '    generators = "CMakeDeps"',
  '',
  '    def requirements(self):',
  '        self.requires("hidden/9.9")',
].join('\n');

const VCPKG = JSON.stringify({
  name: 'demo',
  version: '1.0.0',
  'builtin-baseline': 'abc123fullhashvalue',
  'default-features': ['core'],
  dependencies: [
    'fmt',
    { name: 'boost-asio', features: ['ssl'], platform: 'windows' },
    {
      name: 'catch2',
      host: true,
      'default-features': false,
      'version>=': '3.0',
    },
  ],
  overrides: [{ name: 'fmt', version: '10.2.1' }],
  features: { tests: { description: 'tests' } },
});

const CONFIG = JSON.stringify({
  'default-registry': {
    kind: 'git',
    repository: 'https://user:pass@github.com/microsoft/vcpkg?x=1',
  },
  registries: [
    {
      kind: 'git',
      repository: 'https://git.example.com:8443/reg.git',
      packages: ['mylib'],
    },
  ],
});

test('conanfile.txt: sections, versions, options, secret hidden', () => {
  const info = parseConanTxt(TXT);
  assert.equal(info.requires.length, 3);
  assert.equal(info.buildRequires[0]?.name, 'cmake');
  assert.equal(info.toolRequires[0]?.name, 'ninja');
  assert.deepEqual(info.generators, ['CMakeDeps', 'CMakeToolchain']);
  assert.deepEqual(info.otherSections, ['imports']);
  const spoken = formatConanExplain(TXT);
  assert.match(spoken, /did not run conan or vcpkg or download anything/);
  assert.match(spoken, /requires 3 packages: fmt version 10\.2\.1/);
  assert.match(spoken, /boost version range >=1\.80 <2\.0/);
  assert.match(spoken, /build requirements \(1\) are separate: cmake/);
  assert.match(spoken, /tool requirements \(1\) are separate: ninja/);
  assert.match(spoken, /Generators: CMakeDeps, CMakeToolchain/);
  assert.match(spoken, /fmt:shared = True/);
  assert.match(spoken, /fmt:api_key \(value hidden\)/);
  assert.doesNotMatch(spoken, /hunter2value/);
  assert.match(spoken, /Layout: cmake_layout/);
  const deps = formatConanDependencies(TXT);
  assert.match(deps, /Conan dependencies from conanfile\.txt/);
  assert.match(deps, /spdlog version 1\.12\.0/);
});

test('conanfile.py: recipe attributes, methods not read', () => {
  const info = parseConanPy(PY);
  assert.equal(info.packageName, 'demo');
  assert.equal(info.packageVersion, '1.2.3');
  assert.deepEqual(info.settings, ['os', 'compiler', 'build_type', 'arch']);
  assert.equal(info.requires.length, 2);
  const spoken = formatConanExplain(PY, 'en', 'conanfile.py');
  assert.match(spoken, /Conan recipe for package demo, version 1\.2\.3/);
  assert.match(spoken, /Python was not evaluated/);
  assert.match(spoken, /settings axes are: os, compiler, build_type, arch/);
  assert.match(spoken, /shared = False choices True, False/);
  assert.match(spoken, /api_token \(value hidden\)/);
  assert.doesNotMatch(spoken, /tokvalue123/);
  assert.doesNotMatch(spoken, /hidden\/9/);
});

test('vcpkg.json: deps, features, overrides, baseline, registries', () => {
  const info = parseVcpkg(VCPKG);
  assert.equal(info.packageName, 'demo');
  assert.equal(info.baselinePinned, true);
  assert.equal(info.dependencies.length, 3);
  const spoken = formatVcpkgExplain(VCPKG, 'en', 'vcpkg.json', CONFIG);
  assert.match(spoken, /vcpkg manifest for package demo, version 1\.0\.0/);
  assert.match(spoken, /depends on 3 packages: fmt, boost-asio/);
  assert.match(spoken, /with features ssl; on platform windows/);
  assert.match(spoken, /catch2 \(host dependency; default features off/);
  assert.match(spoken, /Default features: core/);
  assert.match(spoken, /Features defined here: tests/);
  assert.match(spoken, /Overrides: fmt pinned to version 10\.2\.1/);
  assert.match(spoken, /builtin-baseline is pinned/);
  assert.doesNotMatch(spoken, /abc123fullhashvalue/);
  assert.match(spoken, /Registries \(host only\): default git registry at host github\.com/);
  assert.match(spoken, /host git\.example\.com, for packages mylib/);
  assert.doesNotMatch(spoken, /user:pass|microsoft\/vcpkg/);
  assert.equal(
    registryHost('https://user:pass@github.com/microsoft/vcpkg'),
    'github.com',
  );
  const configOnly = formatVcpkgExplain(
    CONFIG,
    'en',
    'vcpkg-configuration.json',
  );
  assert.match(configOnly, /registry configuration/);
  assert.match(configOnly, /host github\.com/);
});

test('caps: long requirement lists are counted, not dumped', () => {
  const many = [
    '[requires]',
    ...Array.from({ length: 15 }, (_, i) => `pkg${i}/1.0`),
  ].join('\n');
  const spoken = formatConanDependencies(many);
  assert.match(spoken, /requires 15 packages/);
  assert.match(spoken, /and 3 more/);
  assert.doesNotMatch(spoken, /pkg14/);
});

test('malformed, empty, no-file and too-large are honest', () => {
  assert.match(
    formatVcpkgExplain('{not json', 'en', 'vcpkg.json'),
    /unreadable; the JSON did not parse/,
  );
  assert.match(formatConanExplain('orphan/1.0\n[requires]\nfmt/1.0'), /line 1 did not parse/);
  assert.match(formatConanExplain(''), /file is empty/);
  assert.match(
    formatConanExplain('class X:\n    pass\n', 'en', 'conanfile.py'),
    /No recipe attributes were found/,
  );
  assert.match(formatConanNoFile('main.cpp'), /open file is main\.cpp/);
  assert.match(formatConanNoFile(undefined, 'en', 'vcpkg'), /vcpkg\.json/);
  assert.match(formatConanTooLarge('vcpkg.json'), /over one megabyte/);
  assert.equal(isConanFileName('conanfile.py'), true);
  assert.equal(isConanFileName('main.cpp'), false);
  assert.equal(isVcpkgFileName('vcpkg-configuration.json'), true);
  assert.deepEqual(parseConanRef('fmt/10.2.1@user/channel'), {
    raw: 'fmt/10.2.1@user/channel',
    name: 'fmt',
    version: '10.2.1',
  });
});

test('hindi answers are Devanagari', () => {
  const spoken = formatConanExplain(TXT, 'hi');
  assert.match(spoken, /यह conanfile\.txt है/);
  assert.match(spoken, /मैंने conan या vcpkg नहीं चलाया/);
  assert.match(spoken, /3 packages चाहिए/);
  assert.doesNotMatch(spoken, /hunter2value/);
  assert.match(formatConanDependencies(TXT, 'hi'), /Conan dependencies/);
  const vcpkg = formatVcpkgExplain(VCPKG, 'hi', 'vcpkg.json', CONFIG);
  assert.match(vcpkg, /यह vcpkg\.json है/);
  assert.match(vcpkg, /3 packages पर निर्भर है/);
  assert.match(vcpkg, /builtin-baseline pinned है/);
  assert.doesNotMatch(vcpkg, /abc123fullhashvalue/);
  assert.match(formatConanNoFile('main.cpp', 'hi'), /खुली फाइल main\.cpp है/);
});

test('phrases: english intents', () => {
  assert.deepEqual(parseVoiceCommand('explain this conanfile'), {
    type: 'explainConanfile',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list conan dependencies'), {
    type: 'listConanDependencies',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('explain this vcpkg manifest'), {
    type: 'explainVcpkgManifest',
    language: 'en',
  });
});

test('phrases: hindi and hinglish ask, hindi answers', () => {
  const cases: [string, object][] = [
    ['conanfile samjhao', { type: 'explainConanfile', language: 'hi' }],
    ['यह vcpkg समझाओ', { type: 'explainVcpkgManifest', language: 'hi' }],
    ['conan dependencies batao', { type: 'listConanDependencies', language: 'hi' }],
    ['conan की dependencies बताओ', { type: 'listConanDependencies', language: 'hi' }],
    ['vcpkg manifest samjhao', { type: 'explainVcpkgManifest', language: 'hi' }],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this conanfile',
    'never list conan dependencies',
    'conanfile mat samjhao',
    'conan dependencies mat batao',
    'vcpkg मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.deepEqual(parseVoiceCommand('explain this cmake'), {
    type: 'explainCMake',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what targets does this cmake have'), {
    type: 'listCMakeTargets',
    language: 'en',
  });
  assert.equal(parseVoiceCommand('list dependencies').type, 'listDependencies');
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.notEqual(
    parseVoiceCommand('explain this conanfile with ai').type,
    'explainConanfile',
  );
});

test('help: conan and vcpkg aliases reach packages, caps hold', () => {
  assert.match(formatHelp('conan'), /list dependencies/);
  assert.match(formatHelp('vcpkg'), /list dependencies/);
  assert.ok(formatHelp('packages').length < 500, 'packages under 500');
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
  assert.match(readme, /Conan and vcpkg reader by voice/);
});
