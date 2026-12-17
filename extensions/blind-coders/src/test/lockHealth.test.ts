/**
 * Dependency lockfile health reader tests — npm v3/v1,
 * yarn v1 and pnpm fixtures, duplicates, install scripts,
 * host summary with credential stripping, deprecated and
 * integrity signals, malformed/oversize honesty, phrases
 * in English, Hinglish and Devanagari Hindi, negations
 * refused, neighbours (package.json reader, list
 * dependencies, semver, license) not hijacked, and help
 * caps. Plain node:test; the editor wiring is covered end
 * to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_LOCK_BYTES,
  analyseLockfile,
  formatDuplicatePackages,
  formatInstallScripts,
  formatLockFailure,
  formatLockHealth,
  formatNoLockfile,
  isLockfileName,
  resolvedHost,
} from '../lockHealthPure';
import { parseVoiceCommand } from '../parser';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';

const NPM_V3 = JSON.stringify({
  name: 'demo',
  lockfileVersion: 3,
  packages: {
    '': {
      name: 'demo',
      dependencies: { lodash: '^4.0.0', '@scope/tool': '^1.0.0' },
      devDependencies: { typescript: '^5.0.0' },
    },
    'node_modules/lodash': {
      version: '4.17.21',
      resolved: 'https://registry.npmjs.org/lodash/-/lodash-4.17.21.tgz',
      integrity: 'sha512-abc',
    },
    'node_modules/@scope/tool': {
      version: '1.2.0',
      resolved:
        'https://user:s3cr3t-token@npm.example.com/@scope/tool/-/tool-1.2.0.tgz?token=abc',
      hasInstallScript: true,
      deprecated: 'use other instead, see https://example.com/why?key=x',
    },
    'node_modules/typescript': {
      version: '5.4.0',
      resolved: 'https://registry.npmjs.org/typescript/-/typescript-5.4.0.tgz',
      integrity: 'sha512-def',
    },
    'node_modules/@scope/tool/node_modules/lodash': {
      version: '3.10.1',
      resolved: 'https://registry.npmjs.org/lodash/-/lodash-3.10.1.tgz',
    },
    'node_modules/local-thing': { version: 'file:../local-thing', link: true },
  },
});

const NPM_V1 = JSON.stringify({
  name: 'demo',
  lockfileVersion: 1,
  dependencies: {
    a: {
      version: '1.0.0',
      resolved: 'https://registry.yarnpkg.com/a/-/a-1.0.0.tgz',
      integrity: 'sha1-x',
      dependencies: {
        b: { version: '2.0.0', hasInstallScript: true },
      },
    },
    b: { version: '2.1.0', integrity: 'sha1-y' },
  },
});

const YARN_V1 = `# yarn lockfile v1

lodash@^4.0.0, lodash@^4.17.0:
  version "4.17.21"
  resolved "https://registry.yarnpkg.com/lodash/-/lodash-4.17.21.tgz#679591"
  integrity sha512-abc==

"@scope/tool@^1.0.0":
  version "1.2.0"
  resolved "https://registry.npmjs.org/@scope/tool/-/tool-1.2.0.tgz#111"
  integrity sha512-def==

lodash@^3.0.0:
  version "3.10.1"
  resolved "https://registry.yarnpkg.com/lodash/-/lodash-3.10.1.tgz#222"
`;

const PNPM = `lockfileVersion: '6.0'

importers:

  .:
    dependencies:
      lodash:
        specifier: ^4.0.0
        version: 4.17.21
    devDependencies:
      typescript:
        specifier: ^5.0.0
        version: 5.4.0

packages:

  /lodash@4.17.21:
    resolution: {integrity: sha512-abc}
    dev: false

  /@scope/tool@1.2.0:
    resolution: {tarball: https://user:p4ss@npm.example.com/tool.tgz}
    requiresBuild: true
    deprecated: no longer maintained
    dev: false

  /typescript@5.4.0:
    resolution: {integrity: sha512-def}
    dev: true

  /lodash@3.10.1:
    resolution: {integrity: sha512-ghi}
    dev: false
`;

function healthOf(text: string, name: string) {
  const result = analyseLockfile(text, name);
  assert.ok(result.ok, `expected ${name} to parse`);
  return result.health;
}

test('npm v3: totals, direct/transitive, duplicates, scripts', () => {
  const health = healthOf(NPM_V3, 'package-lock.json');
  assert.equal(health.kind, 'npm');
  assert.equal(health.lockfileVersion, 3);
  assert.equal(health.total, 5);
  assert.equal(health.directCount, 3);
  assert.equal(health.transitiveCount, 2);
  assert.deepEqual(health.duplicates, [
    { name: 'lodash', versions: ['3.10.1', '4.17.21'] },
  ]);
  assert.deepEqual(health.installScripts, ['@scope/tool']);
  assert.equal(health.installScriptsKnown, true);
  assert.equal(health.deprecated.length, 1);
  assert.equal(health.deprecated[0].name, '@scope/tool');
  // @scope/tool (no integrity) + nested lodash (none) = 2;
  // the local link entry is not counted against integrity.
  assert.equal(health.integrityMissing, 2);
});

test('npm v3: hosts are host-only, credentials never spoken', () => {
  const health = healthOf(NPM_V3, 'package-lock.json');
  assert.deepEqual(health.hosts, [
    { host: 'registry.npmjs.org', count: 3, registry: true },
    { host: 'npm.example.com', count: 1, registry: false },
  ]);
  const spoken = formatLockHealth(health, 'package-lock.json');
  assert.match(spoken, /5 packages in total/);
  assert.match(spoken, /3 direct and 2 transitive/);
  assert.match(spoken, /npm\.example\.com \(1\)/);
  assert.match(spoken, /not a usual registry host/);
  assert.match(spoken, /no vulnerability database was checked/);
  assert.match(spoken, /not a security audit/);
  assert.doesNotMatch(spoken, /s3cr3t-token/);
  assert.doesNotMatch(spoken, /user:/);
  assert.doesNotMatch(spoken, /token=abc/);
  assert.doesNotMatch(spoken, /https?:\/\//);
  const dupes = formatDuplicatePackages(health, 'package-lock.json');
  assert.match(dupes, /lodash \(3\.10\.1, 4\.17\.21\)/);
  const scripts = formatInstallScripts(health, 'package-lock.json');
  assert.match(scripts, /@scope\/tool/);
  assert.match(scripts, /runs code at install time/);
});

test('npm v1: nested tree, direct is top level', () => {
  const health = healthOf(NPM_V1, 'package-lock.json');
  assert.equal(health.lockfileVersion, 1);
  assert.equal(health.total, 3);
  assert.equal(health.directCount, 2);
  assert.equal(health.transitiveCount, 1);
  assert.deepEqual(health.duplicates, [
    { name: 'b', versions: ['2.0.0', '2.1.0'] },
  ]);
  assert.deepEqual(health.installScripts, ['b']);
});

test('yarn v1: entries, duplicates, honest unknowns', () => {
  const health = healthOf(YARN_V1, 'yarn.lock');
  assert.equal(health.kind, 'yarn');
  assert.equal(health.total, 3);
  assert.equal(health.directCount, undefined);
  assert.equal(health.installScriptsKnown, false);
  assert.deepEqual(health.duplicates, [
    { name: 'lodash', versions: ['3.10.1', '4.17.21'] },
  ]);
  assert.deepEqual(health.hosts, [
    { host: 'registry.yarnpkg.com', count: 2, registry: true },
    { host: 'registry.npmjs.org', count: 1, registry: true },
  ]);
  // Nested lodash 3.10.1 has no integrity line.
  assert.equal(health.integrityMissing, 1);
  const spoken = formatLockHealth(health, 'yarn.lock');
  assert.match(spoken, /does not record direct versus transitive/);
  assert.match(spoken, /does not record install script/);
  assert.match(
    formatInstallScripts(health, 'yarn.lock'),
    /cannot tell from yarn\.lock/,
  );
});

test('pnpm: packages section, importers direct, requiresBuild', () => {
  const health = healthOf(PNPM, 'pnpm-lock.yaml');
  assert.equal(health.kind, 'pnpm');
  assert.equal(health.total, 4);
  assert.equal(health.directCount, 3);
  assert.equal(health.transitiveCount, 1);
  assert.deepEqual(health.duplicates, [
    { name: 'lodash', versions: ['3.10.1', '4.17.21'] },
  ]);
  assert.deepEqual(health.installScripts, ['@scope/tool']);
  assert.equal(health.deprecated[0]?.name, '@scope/tool');
  const spoken = formatLockHealth(health, 'pnpm-lock.yaml');
  assert.match(spoken, /npm\.example\.com/);
  assert.doesNotMatch(spoken, /p4ss/);
  assert.doesNotMatch(spoken, /https?:\/\//);
});

test('resolvedHost strips credentials and rejects non-http', () => {
  assert.equal(
    resolvedHost('https://user:pass@registry.npmjs.org/x.tgz?t=1'),
    'registry.npmjs.org',
  );
  assert.equal(resolvedHost('git+https://github.com/a/b.git'), 'github.com');
  assert.equal(resolvedHost('file:../local'), undefined);
  assert.equal(resolvedHost('not a url'), undefined);
  assert.equal(resolvedHost(undefined), undefined);
});

test('malformed, empty, unknown and oversize are honest', () => {
  assert.deepEqual(analyseLockfile('{nope', 'package-lock.json'), {
    ok: false,
    reason: 'malformed',
  });
  assert.deepEqual(analyseLockfile('  \n', 'yarn.lock'), {
    ok: false,
    reason: 'empty',
  });
  assert.deepEqual(analyseLockfile('{}', 'package-lock.json'), {
    ok: false,
    reason: 'unknown',
  });
  assert.deepEqual(
    analyseLockfile('__metadata:\n  version: 8\n', 'yarn.lock'),
    { ok: false, reason: 'unknown' },
  );
  assert.deepEqual(analyseLockfile('x', 'bun.lockb'), {
    ok: false,
    reason: 'unknown',
  });
  const huge = 'x'.repeat(MAX_LOCK_BYTES + 1);
  assert.deepEqual(analyseLockfile(huge, 'package-lock.json'), {
    ok: false,
    reason: 'oversize',
  });
  assert.match(
    formatLockFailure('oversize', 'package-lock.json'),
    /package-lock\.json is larger than 5 MB/,
  );
  assert.match(formatNoLockfile(), /No lockfile was found/);
  assert.ok(isLockfileName('yarn.lock'));
  assert.ok(!isLockfileName('package.json'));
});

test('hindi answers are Devanagari', () => {
  const health = healthOf(NPM_V3, 'package-lock.json');
  const spoken = formatLockHealth(health, 'package-lock.json', 'hi');
  assert.match(spoken, /कुल 5 packages/);
  assert.match(spoken, /security audit नहीं है/);
  assert.doesNotMatch(spoken, /s3cr3t/);
  assert.match(
    formatDuplicatePackages(health, 'package-lock.json', 'hi'),
    /कई versions पर हैं/,
  );
  assert.match(
    formatInstallScripts(health, 'package-lock.json', 'hi'),
    /install script चलाते हैं/,
  );
  assert.match(formatNoLockfile('hi'), /कोई lockfile नहीं मिली/);
});

test('phrases: english, hinglish, devanagari', () => {
  for (const phrase of [
    'explain this lockfile',
    'lockfile health',
    'dependency health',
    'how healthy are my dependencies',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'lockHealthExplain', phrase);
  }
  for (const phrase of [
    'what duplicate packages are there',
    'list duplicate packages',
    'which packages are duplicated',
  ]) {
    assert.equal(
      parseVoiceCommand(phrase).type,
      'lockHealthDuplicates',
      phrase,
    );
  }
  for (const phrase of [
    'which packages run install scripts',
    'list install scripts',
    'packages with install scripts',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'lockHealthScripts', phrase);
  }
  const hi = parseVoiceCommand('lockfile ki health batao');
  assert.equal(hi.type, 'lockHealthExplain');
  assert.equal(
    hi.type === 'lockHealthExplain' ? hi.language : undefined,
    'hi',
  );
  assert.equal(
    parseVoiceCommand('duplicate packages kaun se hain').type,
    'lockHealthDuplicates',
  );
  assert.equal(
    parseVoiceCommand('कौन से packages install script चलाते हैं').type,
    'lockHealthScripts',
  );
  assert.equal(
    parseVoiceCommand('इस lockfile को समझाओ').type,
    'lockHealthExplain',
  );
});

test('negations are refused, never read as the command', () => {
  for (const phrase of [
    'do not explain this lockfile',
    "don't list duplicate packages",
    'never check dependency health',
    'lockfile mat samjhao',
    'duplicate packages mat batao',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('neighbours are not hijacked', () => {
  assert.equal(parseVoiceCommand('list dependencies').type, 'listDependencies');
  assert.notEqual(
    parseVoiceCommand('explain this package.json').type,
    'lockHealthExplain',
  );
  assert.equal(
    parseVoiceCommand('explain this version range').type,
    'explainVersionRange',
  );
  assert.equal(parseVoiceCommand('explain this license').type, 'licenseSummary');
  assert.notEqual(
    parseVoiceCommand('install package lodash').type,
    'lockHealthScripts',
  );
  assert.notEqual(
    parseVoiceCommand('check for outdated packages').type,
    'lockHealthExplain',
  );
  // Bare install wording is package voice, not ours.
  assert.equal(
    parseVoiceCommand('इंस्टॉल मत करो').type,
    'cancelInstallPackage',
  );
});

test('help: aliases only, no new topic, caps and uniqueness hold', () => {
  assert.ok(formatHelp().length < 500, 'overview stays under 500');
  assert.equal(formatHelp().length, 492);
  for (const topic of HELP_TOPICS) {
    assert.ok(
      formatHelp(topic.id).length < 500,
      `${topic.id} help stays under 500`,
    );
  }
  assert.equal(resolveHelpTopic('lockfile')?.id, 'packages');
  assert.equal(resolveHelpTopic('dependency health')?.id, 'packages');
  assert.equal(resolveHelpTopic('duplicate packages')?.id, 'packages');
  assert.equal(resolveHelpTopic('install scripts')?.id, 'packages');
  const seen = new Map<string, string>();
  for (const topic of HELP_TOPICS) {
    for (const alias of topic.aliases) {
      assert.ok(
        !seen.has(alias),
        `alias "${alias}" in both ${seen.get(alias)} and ${topic.id}`,
      );
      seen.set(alias, topic.id);
    }
  }
});

test('audit39: kitni-healthy phrases are not dead behind the keyword gate', () => {
  assert.equal(
    parseVoiceCommand('dependencies kitni healthy hain').type,
    'lockHealthExplain',
  );
  assert.equal(
    parseVoiceCommand('dependencies कितनी healthy हैं').type,
    'lockHealthExplain',
  );
  assert.notEqual(
    parseVoiceCommand('do not dependencies kitni healthy hain').type,
    'lockHealthExplain',
  );
});

test('audit39: credential-shaped package names and deprecated text are never spoken', () => {
  const token = 'sk-live-ABCDEFGHIJKLMNOP1234567890';
  const analysis = analyseLockfile(
    JSON.stringify({
      name: 'x',
      lockfileVersion: 3,
      packages: {
        '': { name: 'x' },
        [`node_modules/${token}`]: {
          version: '1.0.0',
          hasInstallScript: true,
          deprecated: `use other ${token}`,
          resolved: `https://user:${token}@registry.example.com/a.tgz`,
        },
      },
    }),
    'package-lock.json',
  );
  assert.ok(analysis.ok);
  if (analysis.ok) {
    assert.ok(!JSON.stringify(analysis.health).includes(token));
    assert.ok(
      !formatLockHealth(analysis.health, 'package-lock.json').includes(token),
    );
    assert.ok(
      !formatInstallScripts(analysis.health, 'package-lock.json').includes(
        token,
      ),
    );
  }
});
