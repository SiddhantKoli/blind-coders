/**
 * Packages-by-voice pure helpers + parser phrases.
 * Plain node:test, no VS Code host. Run with: npm run test:unit
 * (after `npm run compile`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInstallCommand,
  detectPackageManager,
  findDeclaredPackage,
  formatDependencies,
  formatOutdated,
  formatScripts,
  isMajorJump,
  isPackageInstallConfirmExpired,
  normalizeSpokenPackageSpec,
  outdatedArgs,
  outdatedCommand,
  parseOutdatedOutput,
  parsePackageJson,
  validateInstallSpec,
  PACKAGE_INSTALL_CONFIRM_TTL_MS,
} from '../packageVoicePure';
import { parseVoiceCommand } from '../parser';
import {
  clearAllPendingConfirms,
  setPendingConfirm,
} from '../pendingConfirm';

const PKG = JSON.stringify({
  name: 'demo',
  dependencies: { react: '^18.2.0', lodash: '^4.17.21' },
  devDependencies: { typescript: '^5.4.0' },
  scripts: { dev: 'vite', test: 'node --test', build: 'tsc -p .' },
});

test('parsePackageJson sorts entries and drops non-string versions', () => {
  const info = parsePackageJson(PKG);
  assert.equal(info?.name, 'demo');
  assert.deepEqual(
    info?.dependencies.map((entry) => entry.name),
    ['lodash', 'react'],
  );
  assert.equal(info?.devDependencies[0].version, '^5.4.0');
  assert.equal(info?.scripts.length, 3);
  const junk = parsePackageJson(
    '{"dependencies":{"a":1,"b":"^1.0.0"},"scripts":"nope"}',
  );
  assert.deepEqual(junk?.dependencies, [{ name: 'b', version: '^1.0.0' }]);
  assert.deepEqual(junk?.scripts, []);
});

test('parsePackageJson refuses invalid JSON and non-objects', () => {
  assert.equal(parsePackageJson('not json'), undefined);
  assert.equal(parsePackageJson('[1,2]'), undefined);
  assert.equal(parsePackageJson('"demo"'), undefined);
  assert.equal(parsePackageJson(''), undefined);
});

test('detectPackageManager: field wins, then lockfile, then npm default', () => {
  const withField = parsePackageJson('{"packageManager":"pnpm@9.1.0"}');
  assert.deepEqual(detectPackageManager(withField, ['package-lock.json']), {
    manager: 'pnpm',
    detected: 'pnpm',
    source: 'packageManager',
  });
  assert.equal(
    detectPackageManager(undefined, ['yarn.lock']).manager,
    'yarn',
  );
  assert.equal(
    detectPackageManager(undefined, ['pnpm-lock.yaml']).manager,
    'pnpm',
  );
  assert.deepEqual(detectPackageManager(undefined, []), {
    manager: 'npm',
    detected: 'npm',
    source: 'default',
  });
  // Unsupported managers are reported, never silently driven as npm.
  const bun = detectPackageManager(undefined, ['bun.lockb']);
  assert.equal(bun.manager, undefined);
  assert.equal(bun.detected, 'bun');
});

test('formatDependencies speaks counts, versions and empty states', () => {
  const info = parsePackageJson(PKG)!;
  const all = formatDependencies(info, 'all');
  assert.match(all, /2 dependencies and 1 dev dependencies in demo/);
  assert.match(all, /lodash \^4\.17\.21/);
  assert.match(all, /Dev dependencies: typescript \^5\.4\.0/);
  assert.match(
    formatDependencies(info, 'devDependencies'),
    /^1 dev dependency in demo: typescript/,
  );
  const empty = parsePackageJson('{"name":"bare"}')!;
  assert.match(formatDependencies(empty, 'all'), /No dependencies declared/);
  assert.match(formatDependencies(empty, 'all'), /install package/);
});

test('formatDependencies caps a long list instead of dumping it', () => {
  const many = Object.fromEntries(
    Array.from({ length: 25 }, (_, i) => [`pkg-${i}`, '^1.0.0']),
  );
  const info = parsePackageJson(JSON.stringify({ dependencies: many }))!;
  const spoken = formatDependencies(info, 'dependencies');
  assert.match(spoken, /^25 dependencies:/);
  assert.match(spoken, /and 15 more/);
  assert.ok(spoken.length < 500, `spoken list is ${spoken.length} chars`);
});

test('formatScripts speaks names with commands, clipped and capped', () => {
  const info = parsePackageJson(PKG)!;
  const spoken = formatScripts(info);
  assert.match(spoken, /^3 scripts in demo:/);
  assert.match(spoken, /dev: vite/);
  assert.match(spoken, /test: node --test/);
  const empty = parsePackageJson('{}')!;
  assert.match(formatScripts(empty), /No scripts declared/);
});

test('findDeclaredPackage finds prod and dev declarations', () => {
  const info = parsePackageJson(PKG)!;
  assert.deepEqual(findDeclaredPackage(info, 'lodash'), {
    kind: 'dependencies',
    version: '^4.17.21',
  });
  assert.deepEqual(findDeclaredPackage(info, 'TypeScript'), {
    kind: 'devDependencies',
    version: '^5.4.0',
  });
  assert.equal(findDeclaredPackage(info, 'vue'), undefined);
});

test('normalizeSpokenPackageSpec turns spoken punctuation into a spec', () => {
  assert.equal(normalizeSpokenPackageSpec('at types slash node'), '@types/node');
  assert.equal(normalizeSpokenPackageSpec('react dash native'), 'react-native');
  assert.equal(normalizeSpokenPackageSpec('socket dot io'), 'socket.io');
  assert.equal(normalizeSpokenPackageSpec('lodash at latest'), 'lodash@latest');
  assert.equal(
    normalizeSpokenPackageSpec('lodash version 4.17.21'),
    'lodash@4.17.21',
  );
  assert.equal(
    normalizeSpokenPackageSpec('@types/node at 20'),
    '@types/node@20',
  );
});

test('validateInstallSpec allows plain, scoped and versioned names', () => {
  assert.deepEqual(validateInstallSpec('lodash'), {
    ok: true,
    name: 'lodash',
    version: undefined,
    spec: 'lodash',
  });
  assert.equal(validateInstallSpec('at types slash node').ok, true);
  assert.equal(validateInstallSpec('@types/node@20.11.0').ok, true);
  assert.equal(validateInstallSpec('react dash native').ok, true);
  assert.equal(validateInstallSpec('lodash at latest').ok, true);
});

test('validateInstallSpec denylist: flags, global, URLs, paths, shell', () => {
  const refused = [
    'lodash --global',
    '--save-dev lodash',
    'lodash -g',
    'lodash globally',
    'install lodash globally',
    'https://example.com/lodash.tgz',
    'git+https://github.com/lodash/lodash.git',
    'github:lodash/lodash',
    'file:../lodash',
    'link:../lodash',
    'workspace:*',
    './local-package',
    '../local-package',
    '/tmp/package',
    'lodash; rm -rf /',
    'lodash && curl example.com',
    'lodash | sh',
    '$(curl example.com)',
    'lodash`whoami`',
    'two packages',
    'react native',
    '',
    '   ',
  ];
  for (const spec of refused) {
    const verdict = validateInstallSpec(spec);
    assert.equal(verdict.ok, false, `"${spec}" must be refused`);
  }
});

test('validateInstallSpec denylist: managers, ranges and junk names', () => {
  for (const spec of ['npm', 'yarn', 'pnpm', 'corepack']) {
    const verdict = validateInstallSpec(spec);
    assert.equal(verdict.ok, false, `"${spec}" is denylisted`);
    if (!verdict.ok) {
      assert.match(verdict.reason, /denylist/);
    }
  }
  assert.equal(validateInstallSpec('lodash@^4.0.0').ok, false);
  assert.equal(validateInstallSpec('lodash@*').ok, false);
  assert.equal(validateInstallSpec('lodash@>=4').ok, false);
  assert.equal(validateInstallSpec('.hidden').ok, false);
  assert.equal(validateInstallSpec('_private').ok, false);
  assert.equal(validateInstallSpec('a'.repeat(215)).ok, false);
});

test('buildInstallCommand is exact per manager and dev flag', () => {
  assert.equal(buildInstallCommand('npm', 'lodash', false), 'npm install lodash');
  assert.equal(
    buildInstallCommand('npm', 'typescript', true),
    'npm install typescript --save-dev',
  );
  assert.equal(buildInstallCommand('yarn', 'react', false), 'yarn add react');
  assert.equal(
    buildInstallCommand('yarn', 'vite', true),
    'yarn add vite --dev',
  );
  assert.equal(buildInstallCommand('pnpm', 'vue', false), 'pnpm add vue');
  assert.equal(buildInstallCommand('pnpm', 'vitest', true), 'pnpm add vitest -D');
});

test('outdated command and args are fixed per manager', () => {
  assert.deepEqual(outdatedArgs('npm'), ['outdated', '--json']);
  assert.deepEqual(outdatedArgs('yarn'), ['outdated', '--json']);
  assert.deepEqual(outdatedArgs('pnpm'), ['outdated', '--format', 'json']);
  assert.equal(outdatedCommand('npm'), 'npm outdated --json');
});

test('parseOutdatedOutput reads npm and pnpm JSON reports', () => {
  const stdout = JSON.stringify({
    react: {
      current: '17.0.2',
      wanted: '17.0.2',
      latest: '18.2.0',
      type: 'dependencies',
    },
    typescript: {
      current: '5.4.0',
      wanted: '5.4.5',
      latest: '5.4.5',
      type: 'devDependencies',
    },
  });
  const entries = parseOutdatedOutput('npm', stdout);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].name, 'react');
  assert.equal(entries[0].latest, '18.2.0');
  assert.equal(entries[1].type, 'devDependencies');
  assert.deepEqual(parseOutdatedOutput('npm', '{}'), []);
  assert.deepEqual(parseOutdatedOutput('pnpm', ''), []);
  // An npm error report is not a phantom outdated package.
  assert.deepEqual(
    parseOutdatedOutput('npm', '{"error":{"code":"ENOTFOUND"}}'),
    [],
  );
  assert.deepEqual(parseOutdatedOutput('npm', 'not json'), []);
});

test('parseOutdatedOutput reads yarn classic table lines', () => {
  const stdout = [
    '{"type":"info","data":"Color legend"}',
    JSON.stringify({
      type: 'table',
      data: {
        head: ['Package', 'Current', 'Wanted', 'Latest', 'Package Type', 'URL'],
        body: [['lodash', '4.17.20', '4.17.21', '4.17.21', 'dependencies', '']],
      },
    }),
  ].join('\n');
  const entries = parseOutdatedOutput('yarn', stdout);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, 'lodash');
  assert.equal(entries[0].current, '4.17.20');
  assert.equal(entries[0].latest, '4.17.21');
});

test('formatOutdated speaks the report, majors and the no-update rule', () => {
  assert.match(formatOutdated([], 'npm'), /up to date/);
  const spoken = formatOutdated(
    [
      { name: 'react', current: '17.0.2', wanted: '17.0.2', latest: '18.2.0' },
      {
        name: 'typescript',
        current: '5.4.0',
        wanted: '5.4.5',
        latest: '5.4.5',
        type: 'devDependencies',
      },
    ],
    'npm',
  );
  assert.match(spoken, /2 packages are outdated/);
  assert.match(spoken, /react 17\.0\.2 to 18\.2\.0, wanted 17\.0\.2/);
  assert.match(spoken, /typescript 5\.4\.0 to 5\.4\.5, dev/);
  assert.match(spoken, /1 is a major version jump/);
  assert.match(spoken, /Nothing was updated/);
  assert.equal(isMajorJump('17.0.2', '18.2.0'), true);
  assert.equal(isMajorJump('5.4.0', '5.4.5'), false);
  assert.equal(isMajorJump(undefined, '1.0.0'), false);
});

test('install proposals expire after the confirm window', () => {
  const at = 1_000_000;
  assert.equal(isPackageInstallConfirmExpired(at, at + 1000), false);
  assert.equal(
    isPackageInstallConfirmExpired(at, at + PACKAGE_INSTALL_CONFIRM_TTL_MS + 1),
    true,
  );
});

test('parser: English list, install and outdated phrases', () => {
  assert.deepEqual(parseVoiceCommand('list dependencies'), {
    type: 'listDependencies',
    kind: 'all',
  });
  assert.deepEqual(parseVoiceCommand('list dev dependencies'), {
    type: 'listDependencies',
    kind: 'devDependencies',
  });
  assert.deepEqual(parseVoiceCommand('list scripts'), {
    type: 'listPackageScripts',
  });
  assert.deepEqual(parseVoiceCommand('install package lodash'), {
    type: 'installPackage',
    name: 'lodash',
    dev: false,
  });
  assert.deepEqual(
    parseVoiceCommand('install lodash as a dev dependency'),
    { type: 'installPackage', name: 'lodash', dev: true },
  );
  assert.deepEqual(parseVoiceCommand('install dev dependency typescript'), {
    type: 'installPackage',
    name: 'typescript',
    dev: true,
  });
  assert.deepEqual(parseVoiceCommand('add package react'), {
    type: 'installPackage',
    name: 'react',
    dev: false,
  });
  assert.deepEqual(parseVoiceCommand('npm install at types slash node'), {
    type: 'installPackage',
    name: 'at types slash node',
    dev: false,
  });
  assert.deepEqual(parseVoiceCommand('check for outdated packages'), {
    type: 'checkOutdatedPackages',
  });
  assert.deepEqual(parseVoiceCommand('confirm install'), {
    type: 'confirmInstallPackage',
  });
  assert.deepEqual(parseVoiceCommand('cancel install'), {
    type: 'cancelInstallPackage',
  });
});

test('parser: package phrases do not hijack dictation or bookmarks', () => {
  assert.equal(
    parseVoiceCommand('type install package lodash').type,
    'dictate',
  );
  assert.equal(parseVoiceCommand('add bookmark').type, 'addBookmark');
  assert.equal(parseVoiceCommand('install package').type, 'unknown');
  // A global install still parses; the denylist refuses it aloud.
  assert.deepEqual(parseVoiceCommand('install lodash globally'), {
    type: 'installPackage',
    name: 'lodash globally',
    dev: false,
  });
});

test('parser: Hindi and Hinglish package phrases', () => {
  assert.deepEqual(parseVoiceCommand('डिपेंडेंसी दिखाओ'), {
    type: 'listDependencies',
    kind: 'all',
  });
  assert.deepEqual(parseVoiceCommand('देव डिपेंडेंसी दिखाओ'), {
    type: 'listDependencies',
    kind: 'devDependencies',
  });
  assert.deepEqual(parseVoiceCommand('स्क्रिप्ट दिखाओ'), {
    type: 'listPackageScripts',
  });
  assert.deepEqual(parseVoiceCommand('पुराने पैकेज चेक करो'), {
    type: 'checkOutdatedPackages',
  });
  assert.deepEqual(parseVoiceCommand('lodash इंस्टॉल करो'), {
    type: 'installPackage',
    name: 'lodash',
    dev: false,
  });
  assert.deepEqual(
    parseVoiceCommand('देव डिपेंडेंसी typescript इंस्टॉल करो'),
    { type: 'installPackage', name: 'typescript', dev: true },
  );
  assert.deepEqual(parseVoiceCommand('dependencies dikhao'), {
    type: 'listDependencies',
    kind: 'all',
  });
  assert.deepEqual(parseVoiceCommand('scripts dikhao'), {
    type: 'listPackageScripts',
  });
  assert.deepEqual(parseVoiceCommand('purane packages check karo'), {
    type: 'checkOutdatedPackages',
  });
  assert.deepEqual(parseVoiceCommand('lodash install karo'), {
    type: 'installPackage',
    name: 'lodash',
    dev: false,
  });
  assert.deepEqual(parseVoiceCommand('dev dependency vite install karo'), {
    type: 'installPackage',
    name: 'vite',
    dev: true,
  });
  // Confirm/cancel words are answers, never package names.
  assert.deepEqual(parseVoiceCommand('हाँ इंस्टॉल करो'), {
    type: 'confirmInstallPackage',
  });
  assert.deepEqual(parseVoiceCommand('install mat karo'), {
    type: 'cancelInstallPackage',
  });
});

test('parser: bare yes/no answers a pending install, Hindi included', () => {
  clearAllPendingConfirms();
  setPendingConfirm('packageInstall');
  try {
    assert.deepEqual(parseVoiceCommand('yes'), {
      type: 'confirmInstallPackage',
    });
    assert.deepEqual(parseVoiceCommand('हाँ'), {
      type: 'confirmInstallPackage',
    });
    assert.deepEqual(parseVoiceCommand('no'), {
      type: 'cancelInstallPackage',
    });
    assert.deepEqual(parseVoiceCommand('नहीं'), {
      type: 'cancelInstallPackage',
    });
  } finally {
    clearAllPendingConfirms();
  }
});
