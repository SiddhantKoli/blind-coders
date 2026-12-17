/**
 * Runtime version reader tests — version files spoken as
 * written (lts/*, v20, 20.11.0), .tool-versions comments,
 * multiple versions and duplicates, package.json engines /
 * volta / packageManager, disagreement named never silently
 * picked, aliases not exactly comparable, malformed lines
 * warned, Hindi answers, phrase parsing with negations refused
 * and neighbours (pyproject python version, package version,
 * semver ranges, explain this pyproject, runtime dependencies)
 * not hijacked, help lengths, and every stated README command
 * total matching package.json. Plain node:test; editor wiring
 * is covered in simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  collectRuntime,
  formatNodeVersion,
  formatPinnedPythonVersion,
  formatRuntimeNoSources,
  formatRuntimeTooLarge,
  formatRuntimeVersions,
  isRuntimeFileName,
  nodeDisagreements,
  parsePackageJsonRuntime,
  parseToolVersions,
  parseVersionFile,
} from '../runtimePure';
import type { RuntimeSourceText } from '../runtimePure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

function report(sources: RuntimeSourceText[]) {
  return collectRuntime(sources);
}

test('version files: value as written, comments, malformed, empty', () => {
  assert.deepEqual(parseVersionFile('lts/*\n', 'node', '.nvmrc').pin?.values, [
    'lts/*',
  ]);
  assert.deepEqual(parseVersionFile('v20\n', 'node', '.nvmrc').pin?.values, [
    'v20',
  ]);
  assert.deepEqual(
    parseVersionFile('# pinned for CI\n20.11.0 # comment\n', 'node', '.nvmrc')
      .pin?.values,
    ['20.11.0'],
  );
  // .python-version can list several; all kept, in order.
  assert.deepEqual(
    parseVersionFile('3.11.4\n3.10.12\n', 'python', '.python-version').pin
      ?.values,
    ['3.11.4', '3.10.12'],
  );
  const bad = parseVersionFile('twenty please\n', 'node', '.nvmrc');
  assert.equal(bad.pin, undefined);
  assert.deepEqual(bad.warnings, [
    { source: '.nvmrc', line: 1, kind: 'malformed-line' },
  ]);
  const empty = parseVersionFile('\n# nothing\n', 'node', '.nvmrc');
  assert.equal(empty.pin, undefined);
  assert.equal(empty.warnings[0].kind, 'empty-file');
  assert.ok(isRuntimeFileName('.nvmrc'));
  assert.ok(!isRuntimeFileName('go.mod'));
});

test('.tool-versions: comments, multiple versions, duplicates, malformed', () => {
  const parsed = parseToolVersions(
    [
      '# asdf pins',
      'nodejs 20.11.0 18.19.0 # fallback listed',
      'python 3.11.4',
      'ruby 3.2.2',
      'golang 1.22.0',
      'nodejs 20.11.0',
      'justatool',
      'bad tool! 1.0',
    ].join('\n'),
    '.tool-versions',
  );
  assert.deepEqual(
    parsed.pins.map((pin) => `${pin.tool} ${pin.values.join(' ')}`),
    [
      'node 20.11.0 18.19.0',
      'python 3.11.4',
      'ruby 3.2.2',
      'golang 1.22.0',
      'node 20.11.0',
    ],
  );
  assert.deepEqual(
    parsed.warnings.map((w) => `${w.kind} ${w.line}`),
    ['duplicate-tool 6', 'malformed-line 7', 'malformed-line 8'],
  );
});

test('package.json: engines range, volta pin, packageManager, bad shapes', () => {
  const parsed = parsePackageJsonRuntime(
    JSON.stringify({
      engines: { node: '>=18 <21', npm: '>=9' },
      volta: { node: '20.11.0' },
      packageManager: 'pnpm@9.1.0+sha256.abc123',
    }),
    'package.json',
  );
  assert.deepEqual(
    parsed.pins.map((pin) => `${pin.via} ${pin.tool} ${pin.values[0]}`),
    [
      'engines.node node >=18 <21',
      'engines.npm npm >=9',
      'volta.node node 20.11.0',
      'packageManager (with a hash) pnpm 9.1.0',
    ],
  );
  assert.deepEqual(parsed.warnings, []);

  const bad = parsePackageJsonRuntime(
    JSON.stringify({
      engines: { node: 20 },
      volta: 'nope',
      packageManager: 'pnpm',
    }),
    'package.json',
  );
  assert.deepEqual(bad.pins, []);
  assert.deepEqual(
    bad.warnings.map((w) => w.detail),
    ['engines.node', 'volta', 'packageManager'],
  );
  const invalid = parsePackageJsonRuntime('{ not json', 'package.json');
  assert.deepEqual(invalid.pins, []);
  assert.equal(invalid.warnings[0].kind, 'invalid-json');
});

test('node answer: every source named, read-only stated', () => {
  const spoken = formatNodeVersion(
    report([
      { name: '.nvmrc', label: '.nvmrc', text: '20.11.0\n' },
      {
        name: 'package.json',
        label: 'package.json',
        text: JSON.stringify({
          engines: { node: '>=18 <21' },
          volta: { node: '20.11.0' },
          packageManager: 'pnpm@9.1.0',
        }),
      },
    ]),
  );
  assert.match(spoken, /^This project asks for node, as written:/);
  assert.match(spoken, /node 20\.11\.0 \(in \.nvmrc\)/);
  assert.match(spoken, /node >=18 <21 \(engines\.node in package\.json\)/);
  assert.match(spoken, /node 20\.11\.0 \(volta\.node in package\.json\)/);
  assert.match(spoken, /package manager pnpm 9\.1\.0 \(packageManager in package\.json\)/);
  assert.doesNotMatch(spoken, /disagree/);
  assert.match(spoken, /what is installed on this machine was not checked/);
  assert.match(spoken, /nothing was installed or switched/);
});

test('node disagreement: pins differ, pin outside engines, alias honest', () => {
  const pinsDiffer = formatNodeVersion(
    report([
      { name: '.nvmrc', label: '.nvmrc', text: '18.19.0\n' },
      { name: '.node-version', label: '.node-version', text: 'v20\n' },
    ]),
  );
  assert.match(pinsDiffer, /The sources disagree:/);
  assert.match(pinsDiffer, /node 18\.19\.0 \(in \.nvmrc\)/);
  assert.match(pinsDiffer, /node v20 \(in \.node-version\)/);
  assert.match(pinsDiffer, /neither was silently picked/);

  const outside = formatNodeVersion(
    report([
      { name: '.nvmrc', label: '.nvmrc', text: '22.1.0\n' },
      {
        name: 'package.json',
        label: 'package.json',
        text: JSON.stringify({ engines: { node: '>=18 <21' } }),
      },
    ]),
  );
  assert.match(outside, /falls outside the range/);
  assert.match(outside, />=18 <21/);

  // 20 against 20.11.0 is compatible, not a disagreement.
  const compatible = report([
    { name: '.nvmrc', label: '.nvmrc', text: '20\n' },
    { name: '.node-version', label: '.node-version', text: '20.11.0\n' },
  ]);
  assert.deepEqual(nodeDisagreements(compatible.pins).disagreements, []);

  const alias = formatNodeVersion(
    report([
      { name: '.nvmrc', label: '.nvmrc', text: 'lts/*\n' },
      { name: '.node-version', label: '.node-version', text: '20.11.0\n' },
    ]),
  );
  assert.doesNotMatch(alias, /The sources disagree/);
  assert.match(alias, /node lts\/\* \(in \.nvmrc\) is an alias/);
  assert.match(alias, /cannot be checked exactly/);
});

test('all runtimes: node, python, ruby, tool-versions capped, sources', () => {
  const manyTools = Array.from(
    { length: 15 },
    (_, i) => `tool${i} 1.0.${i}`,
  ).join('\n');
  const spoken = formatRuntimeVersions(
    report([
      { name: '.nvmrc', label: 'src/.nvmrc', text: '20.11.0\n' },
      { name: '.python-version', label: '.python-version', text: '3.11.4\n' },
      { name: '.ruby-version', label: '.ruby-version', text: 'ruby-3.2.2\n' },
      { name: '.tool-versions', label: '.tool-versions', text: manyTools },
    ]),
  );
  assert.match(spoken, /^This project asks for these runtime versions, as written:/);
  assert.match(spoken, /node 20\.11\.0 \(in src\/\.nvmrc\)/);
  assert.match(spoken, /python 3\.11\.4 \(in \.python-version\)/);
  assert.match(spoken, /ruby ruby-3\.2\.2 \(in \.ruby-version\)/);
  assert.match(spoken, /and 6 more/);
  assert.match(spoken, /nothing was installed or switched/);
});

test('pinned python: version files only, pyproject pointed to', () => {
  const spoken = formatPinnedPythonVersion(
    report([
      { name: '.python-version', label: '.python-version', text: '3.11.4\n' },
      {
        name: '.tool-versions',
        label: '.tool-versions',
        text: 'python 3.11.4 3.10.12\n',
      },
    ]),
  );
  assert.match(spoken, /^The pinned Python version, as written:/);
  assert.match(spoken, /python 3\.11\.4 \(in \.python-version\)/);
  assert.match(spoken, /also lists 3\.10\.12/);
  assert.match(spoken, /pyproject\.toml is not read here/);
  assert.match(spoken, /"what python version does this need"/);

  const none = formatPinnedPythonVersion(
    report([{ name: '.nvmrc', label: '.nvmrc', text: '20\n' }]),
  );
  assert.match(none, /^No pinned Python version was found/);
});

test('nothing stated, no sources, too large, warnings spoken', () => {
  const noNode = formatNodeVersion(
    report([
      {
        name: 'package.json',
        label: 'package.json',
        text: '{ "name": "demo" }',
      },
    ]),
  );
  assert.match(noNode, /^No node version is stated for this project/);
  assert.match(noNode, /nothing in package\.json speaks about node/);

  const warned = formatRuntimeVersions(
    report([
      { name: '.tool-versions', label: '.tool-versions', text: 'nodejs\n' },
    ]),
  );
  assert.match(warned, /^No runtime versions are stated/);
  assert.match(warned, /Warning: line 1 in \.tool-versions could not be read/);

  assert.match(
    formatRuntimeNoSources('scratch.js'),
    /^No runtime version files found beside scratch\.js/,
  );
  assert.match(formatRuntimeNoSources(undefined), /\.nvmrc/);
  assert.match(
    formatRuntimeTooLarge('package.json'),
    /over one megabyte, so it was refused rather than half-read/,
  );
});

test('hindi answers in Devanagari', () => {
  const sources: RuntimeSourceText[] = [
    { name: '.nvmrc', label: '.nvmrc', text: '18.19.0\n' },
    { name: '.node-version', label: '.node-version', text: '20.11.0\n' },
    { name: '.python-version', label: '.python-version', text: '3.11.4\n' },
  ];
  const node = formatNodeVersion(report(sources), 'hi');
  assert.match(node, /इस project को node चाहिए/);
  assert.match(node, /sources आपस में सहमत नहीं हैं/);
  assert.match(node, /कोई एक चुपचाप नहीं चुना गया/);
  assert.match(node, /कुछ install या switch नहीं किया गया/);
  assert.match(formatRuntimeVersions(report(sources), 'hi'), /ये runtime versions चाहिए/);
  assert.match(formatPinnedPythonVersion(report(sources), 'hi'), /Python का pin किया version/);
  assert.match(formatRuntimeNoSources('scratch.js', 'hi'), /कोई runtime version file नहीं मिली/);
  assert.match(formatRuntimeTooLarge('.nvmrc', 'hi'), /एक megabyte से बड़ी है/);
});

test('phrases: english runtime commands parse', () => {
  const cases: [string, string][] = [
    ['what node version does this project need', 'nodeVersionNeeded'],
    ['what node version does this need', 'nodeVersionNeeded'],
    ['which version of node does this need', 'nodeVersionNeeded'],
    ['what node version is pinned', 'nodeVersionNeeded'],
    ['what runtime versions does this project need', 'runtimeVersionsNeeded'],
    ['list runtime versions', 'runtimeVersionsNeeded'],
    ['runtime versions', 'runtimeVersionsNeeded'],
    ['what python version is pinned', 'pinnedPythonVersion'],
    ['pinned python version', 'pinnedPythonVersion'],
  ];
  for (const [phrase, type] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), { type, language: 'en' }, phrase);
  }
});

test('phrases: hindi and hinglish ask, hindi answers', () => {
  const cases: [string, string][] = [
    ['node ka kaunsa version chahiye', 'nodeVersionNeeded'],
    ['is project ko node ka kaunsa version chahiye', 'nodeVersionNeeded'],
    ['इस project को node का कौन सा version चाहिए', 'nodeVersionNeeded'],
    ['node का कौनसा version चाहिए', 'nodeVersionNeeded'],
    ['runtime versions batao', 'runtimeVersionsNeeded'],
    ['runtime versions बताओ', 'runtimeVersionsNeeded'],
    ['कौन से runtime versions चाहिए', 'runtimeVersionsNeeded'],
    ['python ka kaunsa version pin hai', 'pinnedPythonVersion'],
    ['python version pin बताओ', 'pinnedPythonVersion'],
  ];
  for (const [phrase, type] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), { type, language: 'hi' }, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not tell me what node version does this project need',
    'never list runtime versions',
    'node version mat batao',
    'runtime versions mat batao',
    'python version pin mat batao',
    'node version मत बताओ',
    'runtime versions मत बताओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  // The pyproject reader keeps its python-version phrases; this
  // reader's Python question is the distinct "pinned" one.
  assert.deepEqual(parseVoiceCommand('what python version does this need'), {
    type: 'pythonVersionNeeded',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what python version does this project need'),
    { type: 'pythonVersionNeeded', language: 'en' },
  );
  assert.deepEqual(parseVoiceCommand('python ka kaunsa version chahiye'), {
    type: 'pythonVersionNeeded',
    language: 'hi',
  });
  assert.equal(parseVoiceCommand('explain this pyproject').type, 'explainPyproject');
  assert.notEqual(
    parseVoiceCommand('explain this pyproject with ai').type,
    'explainPyproject',
  );
  // Package and semver neighbours keep their intents.
  assert.notEqual(parseVoiceCommand('what version is this package').type, 'nodeVersionNeeded');
  assert.notEqual(parseVoiceCommand('what version is this package').type, 'runtimeVersionsNeeded');
  assert.equal(parseVoiceCommand('explain this version range').type, 'explainVersionRange');
  assert.equal(parseVoiceCommand('what is the latest allowed version').type, 'latestAllowedVersion');
  assert.deepEqual(parseVoiceCommand('list runtime dependencies'), {
    type: 'listDependencies',
    kind: 'dependencies',
  });
  assert.equal(parseVoiceCommand('list dependencies').type, 'listDependencies');
  assert.equal(parseVoiceCommand('what go version does this need').type, 'goVersionNeeded');
  assert.equal(parseVoiceCommand('what rust version does this need').type, 'cargoVersionNeeded');
});

test('help: packages aliases resolve, overview and topics under cap', () => {
  assert.ok(formatHelp().length < 500, 'overview under 500');
  assert.ok(formatHelp('packages').length < 500, 'packages under 500');
  for (const alias of ['node version', 'runtime', 'nvmrc', 'tool versions', 'volta', 'engines']) {
    assert.match(formatHelp(alias), /Help with packages and scripts/, alias);
  }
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
  assert.match(readme, /Runtime version reader by voice/);
});
