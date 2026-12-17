/**
 * dbt project reader tests — project name, profile name (the
 * credentials file named, never read: the handler source is
 * pinned to never open it), model-paths, per-folder
 * materialization defaults, var NAMES only, directory counts,
 * require-dbt-version, models grouped by folder with literal
 * config materialization only (SQL beyond the config segment
 * never spoken, Jinja never evaluated), packages.yml entries
 * with git/tarball hosts only, malformed YAML named
 * unreadable. Plus phrase parsing with negations refused and
 * neighbours (SQL reader, explain this file, what keys are
 * here, list dependencies) not hijacked, help lengths, and
 * every stated README command total matching package.json.
 * Plain node:test; editor wiring (discovery walking up, model
 * scanning, a profiles.yml sitting beside the project with a
 * secret in it) is covered in simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  dbtModelMaterialization,
  dbtUrlHost,
  formatDbtExplain,
  formatDbtModels,
  formatDbtNoFile,
  formatDbtPackages,
  formatDbtTooLarge,
  isDbtProjectName,
  parseDbtPackages,
  parseDbtProject,
} from '../dbtPure';
import type { DbtContext } from '../dbtPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const PROJECT = [
  "name: analytics",
  "version: '1.0.0'",
  'config-version: 2',
  'profile: warehouse',
  'model-paths: [models]',
  "require-dbt-version: ['>=1.7.0', '<2.0.0']",
  'vars:',
  "  start_date: 'var-secret-value'",
  '  region: eu',
  'models:',
  '  analytics:',
  '    staging:',
  '      +materialized: view',
  '    marts:',
  '      +materialized: table',
  '      +schema: "{{ env_var(\'SCHEMA_SECRET\') }}"',
].join('\n');

const PACKAGES = [
  'packages:',
  '  - package: dbt-labs/dbt_utils',
  '    version: 1.1.1',
  '  - package: calogica/dbt_date',
  "    version: ['>=0.9.0', '<1.0.0']",
  "  - git: 'https://git-token-secret@github.com/org/private-repo.git'",
  '    revision: abc123',
  '  - local: ../shared_pkg',
  "  - tarball: 'https://packages.example.com/pkg.tar.gz?sig=tarball-secret'",
].join('\n');

const SECRETS = [
  'var-secret-value',
  'SCHEMA_SECRET',
  'git-token-secret',
  'private-repo',
  'tarball-secret',
  'pkg.tar.gz',
];

function assertNoSecrets(spoken: string): void {
  for (const secret of SECRETS) {
    assert.ok(!spoken.includes(secret), `secret leaked: ${secret}`);
  }
}

const CONTEXT: DbtContext = {
  models: [
    { name: 'stg_orders', folder: 'models/staging', materialized: 'view' },
    { name: 'stg_customers', folder: 'models/staging' },
    { name: 'fct_orders', folder: 'models/marts', materialized: 'table' },
  ],
  modelsTotal: 3,
  counts: [
    { kind: 'seeds', paths: ['seeds'], count: 1 },
    { kind: 'snapshots', paths: ['snapshots'], count: 1 },
    { kind: 'tests', paths: ['tests'], count: 2 },
    { kind: 'analyses', paths: ['analyses'], count: undefined },
  ],
  packagesText: PACKAGES,
  packagesName: 'packages.yml',
};

test('detection and parse: name, profile, paths, defaults, var names', () => {
  assert.equal(isDbtProjectName('dbt_project.yml'), true);
  assert.equal(isDbtProjectName('dbt_project.yaml'), true);
  assert.equal(isDbtProjectName('/ws/analytics/dbt_project.yml'), true);
  assert.equal(isDbtProjectName('profiles.yml'), false);
  const parsed = parseDbtProject(PROJECT);
  assert.ok(parsed.ok);
  assert.equal(parsed.info.name, 'analytics');
  assert.equal(parsed.info.profile, 'warehouse');
  assert.deepEqual(parsed.info.modelPaths, ['models']);
  assert.equal(parsed.info.modelPathsWritten, true);
  assert.deepEqual(parsed.info.varNames, ['start_date', 'region']);
  assert.deepEqual(parsed.info.materializations, [
    { scope: 'analytics/staging', materialized: 'view' },
    { scope: 'analytics/marts', materialized: 'table' },
  ]);
  assert.equal(parsed.info.requireDbtVersion, '>=1.7.0, <2.0.0');
  // Defaults and legacy path keys.
  const minimal = parseDbtProject('name: tiny\nprofile: dev');
  assert.ok(minimal.ok);
  assert.deepEqual(minimal.info.modelPaths, ['models']);
  assert.equal(minimal.info.modelPathsWritten, false);
  assert.deepEqual(minimal.info.seedPaths, ['seeds']);
  assert.deepEqual(minimal.info.analysisPaths, ['analyses']);
  const legacy = parseDbtProject(
    'name: old\nsource-paths: [src_models]\ndata-paths: [data]',
  );
  assert.ok(legacy.ok);
  assert.deepEqual(legacy.info.modelPaths, ['src_models']);
  assert.deepEqual(legacy.info.seedPaths, ['data']);
  // A templated profile collapses; its contents are never read out.
  const templated = parseDbtProject(
    "name: x\nprofile: \"{{ env_var('PROFILE_SECRET') }}\"",
  );
  assert.ok(templated.ok);
  assert.equal(templated.info.profile, 'template');
});

test('explain: project, profile, paths, defaults, vars, counts, version', () => {
  const spoken = formatDbtExplain(PROJECT, 'en', 'dbt_project.yml', CONTEXT);
  assert.match(
    spoken,
    /dbt_project\.yml is a dbt project named analytics, version 1\.0\.0\./,
  );
  assert.match(
    spoken,
    /It uses profile warehouse; that profile's credentials live in profiles\.yml, which I never open or read\./,
  );
  assert.match(spoken, /Model paths: models\./);
  assert.match(
    spoken,
    /Materialization defaults: analytics\/staging is view and analytics\/marts is table\./,
  );
  assert.match(
    spoken,
    /Var names: start_date and region \(values not read\)\./,
  );
  assert.match(spoken, /Models found: 3\./);
  assert.match(
    spoken,
    /Counts by directory: seeds \(seeds\): 1; snapshots \(snapshots\): 1; tests \(tests\): 2; analyses \(analyses\): no directory found\./,
  );
  assert.match(spoken, /It requires dbt version >=1\.7\.0, <2\.0\.0\./);
  assert.match(
    spoken,
    /I did not run dbt or connect to a warehouse; Jinja is never evaluated\. This is read-only and offline\./,
  );
  assertNoSecrets(spoken);
  const hindi = formatDbtExplain(PROJECT, 'hi', 'dbt_project.yml', CONTEXT);
  assert.match(hindi, /dbt_project\.yml एक dbt project है, नाम analytics/);
  assert.match(hindi, /Profile warehouse है; उस profile के credentials profiles\.yml में रहते हैं, जिसे मैं कभी खोलता या पढ़ता नहीं।/);
  assert.match(hindi, /Materialization defaults: analytics\/staging: view और analytics\/marts: table।/);
  assert.match(hindi, /Vars के नाम: start_date और region \(values नहीं पढ़ीं\)।/);
  assert.match(hindi, /मैंने dbt नहीं चलाया और किसी warehouse से connect नहीं किया; Jinja कभी evaluate नहीं होता।/);
  assertNoSecrets(hindi);
});

test('explain: no profile, no defaults, no vars, default model path', () => {
  const spoken = formatDbtExplain(
    'name: tiny',
    'en',
    'dbt_project.yml',
  );
  assert.match(spoken, /No profile is named in it\./);
  assert.match(spoken, /Model paths: models \(the default, not written\)\./);
  assert.match(spoken, /No materialization defaults are set\./);
  assert.match(spoken, /No vars are declared\./);
});

test('models: grouped by folder, literal materialization only', () => {
  const spoken = formatDbtModels(PROJECT, 'en', 'dbt_project.yml', CONTEXT);
  assert.match(
    spoken,
    /3 dbt models, grouped by folder: models\/marts: fct_orders \(table\); models\/staging: stg_customers and stg_orders \(view\)\./,
  );
  assert.match(
    spoken,
    /Materialization is shown only when a literal config sets it; SQL beyond that config is not read\./,
  );
  assert.match(spoken, /read-only and offline/);
  const hindi = formatDbtModels(PROJECT, 'hi', 'dbt_project.yml', CONTEXT);
  assert.match(hindi, /3 dbt models हैं, folder के हिसाब से:/);
  assert.match(hindi, /SQL उस config से आगे नहीं पढ़ा जाता।/);
  const none = formatDbtModels(PROJECT, 'en', 'dbt_project.yml', {
    models: [],
    modelsTotal: 0,
  });
  assert.match(none, /No \.sql models were found under models\./);
});

test('models: capped with the rest counted', () => {
  const many = Array.from({ length: 15 }, (_, i) => ({
    name: `model_${String(i + 1).padStart(2, '0')}`,
    folder: 'models',
  }));
  const spoken = formatDbtModels(PROJECT, 'en', 'dbt_project.yml', {
    models: many,
    modelsTotal: 15,
  });
  assert.match(spoken, /15 dbt models/);
  assert.match(spoken, /model_12/);
  assert.doesNotMatch(spoken, /model_13/);
  assert.match(spoken, /And 3 more models\./);
});

test('config materialization: literal only, SQL beyond never read', () => {
  assert.equal(
    dbtModelMaterialization(
      "{{ config(materialized='incremental', unique_key='id') }}\nselect secret_col from t",
    ),
    'incremental',
  );
  assert.equal(
    dbtModelMaterialization(
      '{{\n  config(\n    materialized = "table",\n    tags=["x"]\n  )\n}}\nselect 1',
    ),
    'table',
  );
  // Templated/computed values are not guessed at.
  assert.equal(
    dbtModelMaterialization(
      "{{ config(materialized=var('mat_secret')) }} select 1",
    ),
    undefined,
  );
  // A materialized= outside the config segment is not read.
  assert.equal(
    dbtModelMaterialization(
      "{{ config(tags=['a']) }} select 'materialized=''table'''",
    ),
    undefined,
  );
  assert.equal(
    dbtModelMaterialization('select * from {{ ref("orders") }}'),
    undefined,
  );
});

test('packages: hub names and versions, git/tarball host only, local', () => {
  const spoken = formatDbtPackages(
    PROJECT,
    'en',
    'dbt_project.yml',
    CONTEXT,
  );
  assert.match(
    spoken,
    /packages\.yml declares 5 dbt packages: dbt-labs\/dbt_utils version 1\.1\.1, calogica\/dbt_date version >=0\.9\.0, <1\.0\.0, git package from github\.com version abc123, local package \.\.\/shared_pkg and tarball package from packages\.example\.com\./,
  );
  assert.match(
    spoken,
    /Git and tarball packages are named by host only, never by full URL\./,
  );
  assert.match(spoken, /read-only and offline/);
  assertNoSecrets(spoken);
  const hindi = formatDbtPackages(PROJECT, 'hi', 'dbt_project.yml', CONTEXT);
  assert.match(hindi, /packages\.yml में 5 dbt packages हैं:/);
  assert.match(hindi, /git package, host github\.com/);
  assertNoSecrets(hindi);
  assert.equal(dbtUrlHost('git@gitlab.com:org/repo.git'), 'gitlab.com');
  assert.equal(
    dbtUrlHost('ssh://git@bitbucket.org/org/repo.git'),
    'bitbucket.org',
  );
  assert.deepEqual(parseDbtPackages('packages: []'), []);
  assert.equal(parseDbtPackages('packages: [unclosed'), undefined);
});

test('packages: missing, empty, malformed and too large named honestly', () => {
  assert.match(
    formatDbtPackages(PROJECT, 'en', 'dbt_project.yml', {
      packagesMissing: true,
    }),
    /No packages\.yml sits beside dbt_project\.yml, so no packages are declared there\./,
  );
  assert.match(
    formatDbtPackages(PROJECT, 'en', 'dbt_project.yml', {
      packagesText: 'packages: []',
    }),
    /packages\.yml declares no packages\./,
  );
  assert.match(
    formatDbtPackages(PROJECT, 'en', 'dbt_project.yml', {
      packagesText: 'packages: [unclosed',
    }),
    /packages\.yml is unreadable: malformed YAML/,
  );
  assert.match(
    formatDbtPackages(PROJECT, 'en', 'dbt_project.yml', {
      packagesTooLarge: true,
      packagesName: 'packages.yml',
    }),
    /packages\.yml is over one megabyte, so I did not read it\./,
  );
});

test('profiles file is never read: handler source pinned', () => {
  const root = path.join(__dirname, '..', '..');
  const handler = fs.readFileSync(
    path.join(root, 'src', 'dbtHandlers.ts'),
    'utf8',
  );
  // No quoted profiles file name is ever constructed as a path,
  // and no filesystem call mentions a profile at all. The file
  // is named in prose only, as the place credentials live.
  assert.doesNotMatch(handler, /['"`]profiles\.ya?ml['"`]/);
  for (const line of handler.split('\n')) {
    if (/readFile|readDirectory|\.stat\(/.test(line)) {
      assert.ok(
        !/profile/i.test(line),
        `filesystem call mentions a profile: ${line}`,
      );
    }
  }
  assert.match(handler, /NEVER opened, statted or/);
});

test('malformed and non-mapping YAML named unreadable; no file; too large', () => {
  const bad = formatDbtExplain(
    'name: [unclosed',
    'en',
    'dbt_project.yml',
  );
  assert.match(bad, /dbt_project\.yml is unreadable: malformed YAML/);
  const notMapping = formatDbtModels(
    '- just\n- a\n- list',
    'en',
    'dbt_project.yml',
  );
  assert.match(notMapping, /unreadable/);
  assert.match(
    formatDbtNoFile('app.py', 'en'),
    /No dbt project found: no dbt_project\.yml beside app\.py or up to the workspace root\./,
  );
  assert.match(
    formatDbtTooLarge('dbt_project.yml', 'en'),
    /dbt_project\.yml is over one megabyte, so I did not read it\./,
  );
  assert.match(formatDbtNoFile(undefined, 'hi'), /कोई dbt project नहीं मिला/);
});

test('phrases: english', () => {
  const cases: [string, object][] = [
    ['explain this dbt project', { type: 'explainDbtProject', language: 'en' }],
    ['what does this dbt project do', { type: 'explainDbtProject', language: 'en' }],
    ['list dbt models', { type: 'listDbtModels', language: 'en' }],
    ['how many dbt models are there', { type: 'listDbtModels', language: 'en' }],
    [
      'what packages does this dbt project use',
      { type: 'listDbtPackages', language: 'en' },
    ],
    ['list dbt packages', { type: 'listDbtPackages', language: 'en' }],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: hindi and hinglish', () => {
  const cases: [string, object][] = [
    ['dbt project samjhao', { type: 'explainDbtProject', language: 'hi' }],
    ['यह dbt समझाओ', { type: 'explainDbtProject', language: 'hi' }],
    ['यह dbt project समझाओ', { type: 'explainDbtProject', language: 'hi' }],
    ['dbt models batao', { type: 'listDbtModels', language: 'hi' }],
    ['इस dbt project में कौन से models हैं', { type: 'listDbtModels', language: 'hi' }],
    ['dbt packages batao', { type: 'listDbtPackages', language: 'hi' }],
    [
      'yeh dbt project kaun se packages use karta hai',
      { type: 'listDbtPackages', language: 'hi' },
    ],
    [
      'यह dbt project कौन से packages use करता है',
      { type: 'listDbtPackages', language: 'hi' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this dbt project',
    'never list dbt models',
    'do not list dbt packages',
    'dbt project mat samjhao',
    'dbt models mat batao',
    'dbt project मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  // SQL reader phrases unchanged.
  assert.deepEqual(parseVoiceCommand('explain this query'), {
    type: 'explainSql',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what tables does this query use'), {
    type: 'sqlTables',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('is this query destructive'), {
    type: 'sqlDestructive',
    language: 'en',
  });
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.equal(parseVoiceCommand('list dependencies').type, 'listDependencies');
  assert.notEqual(
    parseVoiceCommand('explain this dbt project with ai').type,
    'explainDbtProject',
  );
});

test('help: dbt aliases reach packages, overview and topics under cap', () => {
  assert.match(formatHelp('dbt'), /list dependencies/);
  assert.match(formatHelp('data build tool'), /list dependencies/);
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
  assert.match(readme, /dbt project reader by voice/);
});
