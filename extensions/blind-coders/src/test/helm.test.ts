/**
 * Helm chart reader tests — the focused YAML scanner
 * (Chart.yaml / values.yaml / Chart.lock, flow values, block
 * scalars, malformed files named unreadable), dependency
 * repository credentials stripped to the host, secret-looking
 * values keys hidden by construction, template classification
 * with literal kinds only (Go templates never evaluated),
 * spoken formats in English and Hindi, and phrase parsing
 * with negations refused and neighbours (Kubernetes manifest,
 * explain this file, jsonNav keys) not hijacked. Plain
 * node:test; the folder wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  classifyHelmTemplates,
  formatExplainHelmChart,
  formatHelmNoWorkspace,
  formatHelmTemplates,
  formatHelmValues,
  formatNoHelmChart,
  helmRepositorySource,
  isSecretHelmKey,
  parseHelmChart,
  parseHelmLock,
  parseHelmValues,
} from '../helmPure';
import type { HelmChartData } from '../helmPure';
import { parseVoiceCommand } from '../parser';

const CHART = [
  'apiVersion: v2',
  'name: web',
  'description: A web chart for things',
  'type: application',
  'version: 0.2.0',
  'appVersion: "1.16.0"',
  'kubeVersion: ">=1.19"',
  'maintainers:',
  '  - name: Jane Doe',
  '    email: jane@example.com',
  '  - name: John Roe',
  'dependencies:',
  '  - name: redis',
  '    version: 17.x.x',
  '    repository: https://user:s3cr3t-pass@charts.example.com/bitnami',
  '    condition: redis.enabled',
  '    tags: [db, cache]',
  '  - name: common',
  '    version: 2.0.0',
  '    repository: file://../common',
  '  - name: memcached',
  '    alias: cache2',
  '    version: 3.1.0',
  '    repository: "@stable"',
  '    tags:',
  '      - cache',
].join('\n');

const VALUES = [
  'replicaCount: 3',
  'image:',
  '  repository: nginx',
  '  tag: "1.25"',
  'service:',
  '  type: LoadBalancer',
  '  port: 80',
  'password: hunter2-secret',
  'apiKey: abc123-secret',
  'tlsKey: -----BEGIN',
  'debug: true',
  'ratio: 0.5',
  'hosts: [a.example.com, b.example.com]',
  'nameOverride: ""',
  'author: jane',
  'databaseUrl: postgres://user:db-pass@db.example.com/app',
].join('\n');

function chartData(overrides: Partial<HelmChartData> = {}): HelmChartData {
  return {
    chart: parseHelmChart(CHART),
    values: parseHelmValues(VALUES),
    templates: classifyHelmTemplates([
      {
        name: 'deployment.yaml',
        text: 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\n',
      },
      { name: 'service.yaml', text: 'kind: Service\n' },
      { name: '_helpers.tpl', text: '{{- define "web.name" -}}' },
      { name: 'NOTES.txt', text: 'thanks for installing' },
      { name: 'tests/test-connection.yaml', text: 'kind: Pod\n' },
    ]),
    templatesDir: true,
    templatesOverCap: 0,
    ...overrides,
  };
}

test('chart: name, versions, type, description, maintainers, kubeVersion', () => {
  const chart = parseHelmChart(CHART);
  assert.ok(chart);
  assert.equal(chart.name, 'web');
  assert.equal(chart.version, '0.2.0');
  assert.equal(chart.appVersion, '1.16.0');
  assert.equal(chart.type, 'application');
  assert.equal(chart.description, 'A web chart for things');
  assert.equal(chart.kubeVersion, '>=1.19');
  assert.deepEqual(chart.maintainers, ['Jane Doe', 'John Roe']);
});

test('chart: dependencies with version, host only, condition, tags, alias', () => {
  const chart = parseHelmChart(CHART);
  assert.ok(chart);
  assert.equal(chart.dependencies.length, 3);
  const [redis, common, memcached] = chart.dependencies;
  assert.equal(redis.name, 'redis');
  assert.equal(redis.version, '17.x.x');
  assert.equal(redis.repositoryHost, 'charts.example.com');
  assert.equal(redis.condition, 'redis.enabled');
  assert.deepEqual(redis.tags, ['db', 'cache']);
  assert.equal(common.repositoryLocal, true);
  assert.equal(common.repositoryHost, undefined);
  assert.equal(memcached.alias, 'cache2');
  assert.equal(memcached.repositoryAlias, 'stable');
  assert.deepEqual(memcached.tags, ['cache']);
  // Credentials never reach the model or any spoken format.
  assert.doesNotMatch(JSON.stringify(chart), /s3cr3t-pass/);
  const spoken = formatExplainHelmChart(chartData(), 'charts/web');
  assert.doesNotMatch(spoken, /s3cr3t-pass|user:/);
  assert.match(spoken, /redis version 17\.x\.x from charts\.example\.com \(condition redis\.enabled; tags db, cache\)/);
  assert.match(spoken, /common version 2\.0\.0 from a local path/);
  assert.match(spoken, /memcached as alias cache2 version 3\.1\.0 from repository alias stable \(tags cache\)/);
});

test('repository source: credentials stripped, host only', () => {
  assert.deepEqual(
    helmRepositorySource('https://user:pass@charts.example.com:8443/path'),
    { repositoryHost: 'charts.example.com' },
  );
  assert.deepEqual(
    helmRepositorySource('oci://registry-1.docker.io/bitnamicharts'),
    { repositoryHost: 'registry-1.docker.io' },
  );
  assert.deepEqual(helmRepositorySource('@stable'), {
    repositoryAlias: 'stable',
  });
  assert.deepEqual(helmRepositorySource('file://../common'), {
    repositoryLocal: true,
  });
  assert.deepEqual(helmRepositorySource('../local-chart'), {
    repositoryLocal: true,
  });
});

test('chart: library type, missing type defaults, description capped', () => {
  const library = parseHelmChart(
    ['name: common', 'type: library', 'version: 1.0.0'].join('\n'),
  );
  assert.equal(library?.type, 'library');
  const spoken = formatExplainHelmChart(
    chartData({ chart: library, templates: [], templatesDir: false }),
    'charts/common',
  );
  assert.match(spoken, /type library/);
  assert.match(spoken, /No dependencies are declared\./);

  const untyped = parseHelmChart('name: old\nversion: 0.1.0\n');
  assert.match(
    formatExplainHelmChart(chartData({ chart: untyped }), 'old'),
    /type not given, so application by default/,
  );

  const long = parseHelmChart(
    `name: x\nversion: 1\ndescription: ${'word '.repeat(80)}`,
  );
  assert.ok(long?.description);
  assert.ok(long.description.length <= 200);
  assert.match(long.description, /…$/);
});

test('chart: explain format in english and hindi', () => {
  const spoken = formatExplainHelmChart(chartData(), 'charts/web');
  assert.match(
    spoken,
    /^Helm chart web in charts\/web: version 0\.2\.0, app version 1\.16\.0, type application\./,
  );
  assert.match(spoken, /Description: "A web chart for things"\./);
  assert.match(spoken, /It needs Kubernetes >=1\.19\./);
  assert.match(spoken, /Maintainers: Jane Doe, John Roe\./);
  assert.match(spoken, /It depends on 3 charts:/);
  assert.match(spoken, /It has 5 templates and 12 top-level values keys\./);
  assert.match(
    spoken,
    /helm was not run, templates were not rendered, and no cluster or chart repository was contacted/,
  );

  const hindi = formatExplainHelmChart(chartData(), 'charts/web', 'hi');
  assert.match(hindi, /charts\/web में Helm chart web:/);
  assert.match(hindi, /इसे Kubernetes >=1\.19 चाहिए।/);
  assert.match(hindi, /helm नहीं चलाया गया, templates render नहीं किए गए/);
  assert.doesNotMatch(hindi, /s3cr3t-pass/);
});

test('chart: maintainers capped in speech', () => {
  const chart = parseHelmChart(
    [
      'name: x',
      'version: 1',
      'maintainers:',
      ...Array.from({ length: 7 }, (_, i) => `  - name: Person ${i}`),
    ].join('\n'),
  );
  const spoken = formatExplainHelmChart(chartData({ chart }), 'x');
  assert.match(spoken, /Maintainers: Person 0, Person 1, Person 2, Person 3, Person 4, and 2 more\./);
});

test('lock: pinned dependencies spoken, malformed named', () => {
  const lock = parseHelmLock(
    [
      'dependencies:',
      '- name: redis',
      '  repository: https://charts.example.com',
      '  version: 17.3.7',
      '- name: common',
      '  repository: file://../common',
      '  version: 2.0.0',
      'digest: sha256:abc',
      'generated: "2026-12-17T00:00:00Z"',
    ].join('\n'),
  );
  assert.equal(lock?.length, 2);
  assert.equal(lock?.[0].version, '17.3.7');
  const spoken = formatExplainHelmChart(
    chartData({ lockDependencies: lock }),
    'charts/web',
  );
  assert.match(spoken, /Chart\.lock pins 2 dependencies: redis 17\.3\.7, common 2\.0\.0\./);

  assert.equal(parseHelmLock('dependencies: [unclosed'), undefined);
  assert.match(
    formatExplainHelmChart(chartData({ lockProblem: 'malformed' }), 'w'),
    /Chart\.lock is present but could not be read\./,
  );
  assert.match(
    formatExplainHelmChart(chartData({ lockProblem: 'too-large' }), 'w'),
    /Chart\.lock is over one megabyte/,
  );
});

test('values: top-level keys with types and scalar defaults', () => {
  const values = parseHelmValues(VALUES);
  assert.ok(values);
  const byKey = new Map(values.keys.map((entry) => [entry.key, entry]));
  assert.deepEqual(byKey.get('replicaCount'), {
    key: 'replicaCount',
    type: 'number',
    secret: false,
    defaultValue: '3',
  });
  assert.equal(byKey.get('image')?.type, 'map');
  assert.equal(byKey.get('hosts')?.type, 'list');
  assert.equal(byKey.get('debug')?.type, 'bool');
  assert.equal(byKey.get('debug')?.defaultValue, 'true');
  assert.equal(byKey.get('ratio')?.defaultValue, '0.5');
  assert.equal(byKey.get('nameOverride')?.type, 'string');
  assert.equal(values.imageRepository, 'nginx');
  assert.equal(values.imageTag, '1.25');
  assert.equal(values.replicaCount, '3');
  assert.equal(values.serviceType, 'LoadBalancer');
});

test('values: secret-looking keys hidden by construction', () => {
  const values = parseHelmValues(VALUES);
  assert.ok(values);
  // The secret values never enter the model at all.
  assert.doesNotMatch(
    JSON.stringify(values),
    /hunter2-secret|abc123-secret|BEGIN|db-pass/,
  );
  const byKey = new Map(values.keys.map((entry) => [entry.key, entry]));
  for (const key of ['password', 'apiKey', 'tlsKey']) {
    assert.equal(byKey.get(key)?.secret, true, key);
    assert.equal(byKey.get(key)?.defaultValue, undefined, key);
  }
  assert.equal(byKey.get('author')?.secret, false);
  // URL credentials in a spoken default are stripped.
  assert.equal(
    byKey.get('databaseUrl')?.defaultValue,
    'postgres://db.example.com/app',
  );

  const spoken = formatHelmValues(chartData(), 'charts/web');
  assert.doesNotMatch(spoken, /hunter2-secret|abc123-secret|db-pass/);
  assert.match(spoken, /password \(string, value hidden\)/);
  assert.match(spoken, /apiKey \(string, value hidden\)/);
  assert.match(
    spoken,
    /Values of secret-looking keys are hidden; only their names are spoken\./,
  );
});

test('secret key detection', () => {
  for (const key of [
    'password',
    'dbPassword',
    'apiKey',
    'api_key',
    'tlsKey',
    'authToken',
    'clientSecret',
    'privateKey',
    'credentials',
    'key',
  ]) {
    assert.equal(isSecretHelmKey(key), true, key);
  }
  for (const key of ['author', 'replicaCount', 'image', 'monkey', 'service']) {
    assert.equal(isSecretHelmKey(key), false, key);
  }
});

test('values: format with callouts, caps, and hindi', () => {
  const spoken = formatHelmValues(chartData(), 'charts/web');
  assert.match(spoken, /^Chart web takes 12 top-level values keys: replicaCount \(number, default 3\), image \(map\), service \(map\)/);
  assert.match(
    spoken,
    /Image repository nginx, tag 1\.25; replica count 3; service type LoadBalancer\./,
  );

  const many = parseHelmValues(
    Array.from({ length: 25 }, (_, i) => `key${i}: ${i}`).join('\n'),
  );
  const capped = formatHelmValues(chartData({ values: many }), 'w');
  assert.match(capped, /takes 25 top-level values keys:/);
  assert.match(capped, /and 5 more/);

  const hindi = formatHelmValues(chartData(), 'charts/web', 'hi');
  assert.match(hindi, /Chart web 12 top-level values keys लेता है:/);
  assert.match(hindi, /value छिपी है/);
  assert.doesNotMatch(hindi, /hunter2-secret/);
});

test('values: missing, empty, malformed, too-large named honestly', () => {
  assert.match(
    formatHelmValues(
      chartData({ values: undefined, valuesProblem: 'missing' }),
      'charts/web',
    ),
    /has no values\.yaml beside Chart\.yaml/,
  );
  assert.match(
    formatHelmValues(chartData({ values: parseHelmValues('# none\n') }), 'w'),
    /empty values\.yaml — no top-level values keys/,
  );
  assert.equal(parseHelmValues('key: [unclosed'), undefined);
  assert.equal(parseHelmValues('- just\n- a\n- list'), undefined);
  assert.match(
    formatHelmValues(
      chartData({ values: undefined, valuesProblem: 'malformed' }),
      'charts/web',
    ),
    /values\.yaml in charts\/web could not be read — it looks malformed\./,
  );
  assert.match(
    formatHelmValues(
      chartData({ values: undefined, valuesProblem: 'too-large' }),
      'charts/web',
    ),
    /values\.yaml in charts\/web is over one megabyte, so I refused to read it\./,
  );
});

test('templates: kinds, helpers, notes, tests classified', () => {
  const templates = chartData().templates;
  assert.deepEqual(
    templates.map((t) => t.name),
    [
      'deployment.yaml',
      'service.yaml',
      'tests/test-connection.yaml',
      '_helpers.tpl',
      'NOTES.txt',
    ],
  );
  assert.deepEqual(templates[0].kinds, ['Deployment']);
  assert.equal(templates[2].role, 'test');
  assert.deepEqual(templates[2].kinds, ['Pod']);
  assert.equal(templates[3].role, 'helpers');
  assert.equal(templates[4].role, 'notes');

  const spoken = formatHelmTemplates(chartData(), 'charts/web');
  assert.match(
    spoken,
    /^Chart web has 5 templates: deployment\.yaml \(Deployment\), service\.yaml \(Service\), tests\/test-connection\.yaml \(test template, Pod\), _helpers\.tpl \(helpers\), NOTES\.txt \(notes\)\./,
  );
  assert.match(spoken, /Go template expressions were not evaluated\./);

  const hindi = formatHelmTemplates(chartData(), 'charts/web', 'hi');
  assert.match(hindi, /Chart web में 5 templates हैं:/);
  assert.match(hindi, /मूल्यांकन नहीं किया गया/);
});

test('templates: templated kind not guessed, multi-kind, caps, no folder', () => {
  const [templated] = classifyHelmTemplates([
    {
      name: 'thing.yaml',
      text: 'apiVersion: v1\nkind: {{ .Values.kind }}\n',
    },
  ]);
  assert.deepEqual(templated.kinds, []);

  const [multi] = classifyHelmTemplates([
    { name: 'both.yaml', text: 'kind: Service\n---\nkind: Deployment\n' },
  ]);
  assert.deepEqual(multi.kinds, ['Service', 'Deployment']);

  const many = classifyHelmTemplates(
    Array.from({ length: 25 }, (_, i) => ({ name: `t${i}.yaml` })),
  );
  const capped = formatHelmTemplates(
    chartData({ templates: many, templatesOverCap: 3 }),
    'w',
  );
  assert.match(capped, /has 28 templates:/);
  assert.match(capped, /and 5 more/);
  assert.match(capped, /3 more files not listed/);

  assert.match(
    formatHelmTemplates(
      chartData({ templates: [], templatesDir: false }),
      'charts/web',
    ),
    /has no templates folder in charts\/web\./,
  );
  const library = parseHelmChart('name: common\ntype: library\nversion: 1\n');
  assert.match(
    formatHelmTemplates(
      chartData({ chart: library, templates: [], templatesDir: false }),
      'charts/common',
    ),
    /normal for a library chart/,
  );
  assert.match(
    formatHelmTemplates(chartData({ templates: [] }), 'charts/web'),
    /empty templates folder/,
  );
});

test('malformed Chart.yaml named unreadable, too-large refused', () => {
  assert.equal(parseHelmChart('name: [unclosed'), undefined);
  assert.equal(parseHelmChart('name: "unclosed'), undefined);
  assert.equal(parseHelmChart('\tname: tabbed'), undefined);
  assert.equal(parseHelmChart('- not\n- a\n- map'), undefined);

  const malformed = formatExplainHelmChart(
    chartData({ chart: undefined, chartProblem: 'malformed' }),
    'charts/web',
  );
  assert.match(
    malformed,
    /^Chart\.yaml in charts\/web could not be read — it looks malformed, so I will not guess/,
  );
  assert.match(malformed, /helm was not run/);

  assert.match(
    formatExplainHelmChart(
      chartData({ chart: undefined, chartProblem: 'too-large' }),
      'charts/web',
    ),
    /^Chart\.yaml in charts\/web is over one megabyte, so I refused to read it\./,
  );
  // Values still read when Chart.yaml is malformed, with the
  // problem named first.
  const values = formatHelmValues(
    chartData({ chart: undefined, chartProblem: 'malformed' }),
    'charts/web',
  );
  assert.match(values, /Chart\.yaml in charts\/web could not be read/);
  assert.match(values, /top-level values keys/);
});

test('no chart and no workspace formats', () => {
  assert.match(
    formatNoHelmChart('src', 'en'),
    /^No Chart\.yaml found beside the open file or in any folder up to the workspace root from src/,
  );
  assert.match(formatNoHelmChart('src', 'hi'), /कोई Chart\.yaml नहीं मिली/);
  assert.match(
    formatHelmNoWorkspace('en'),
    /No workspace or file is open, so I cannot look for a Helm chart\./,
  );
  assert.match(formatHelmNoWorkspace('hi'), /कोई workspace या file खुली नहीं है/);
});

test('phrases: english intents', () => {
  assert.deepEqual(parseVoiceCommand('explain this helm chart'), {
    type: 'helmExplain',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what values does this chart take'), {
    type: 'helmValues',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what templates does this chart have'),
    { type: 'helmTemplates', language: 'en' },
  );
  assert.deepEqual(parseVoiceCommand('explain this chart'), {
    type: 'helmExplain',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('chart values'), {
    type: 'helmValues',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list chart templates'), {
    type: 'helmTemplates',
    language: 'en',
  });
});

test('phrases: hindi and hinglish answer in hindi', () => {
  for (const phrase of [
    'helm chart samjhao',
    'यह chart समझाओ',
    'chart samjhao',
    'इस chart को समझाओ',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'helmExplain',
      language: 'hi',
    });
  }
  assert.deepEqual(parseVoiceCommand('chart ki values batao'), {
    type: 'helmValues',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('इस chart की values बताओ'), {
    type: 'helmValues',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('chart ke templates batao'), {
    type: 'helmTemplates',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('chart के templates बताओ'), {
    type: 'helmTemplates',
    language: 'hi',
  });
});

test('phrases: negations refused as unknown', () => {
  for (const phrase of [
    'do not explain this helm chart',
    "don't list chart templates",
    'never explain this chart',
    'chart mat samjhao',
    'chart मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('phrases: neighbours are not hijacked', () => {
  assert.equal(
    parseVoiceCommand('explain this manifest').type,
    'k8sExplain',
  );
  assert.equal(
    parseVoiceCommand('explain this kubernetes manifest').type,
    'k8sExplain',
  );
  assert.notEqual(parseVoiceCommand('explain this file').type, 'helmExplain');
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.notEqual(
    parseVoiceCommand('explain this helm chart with ai').type,
    'helmExplain',
  );
  assert.deepEqual(parseVoiceCommand('help with helm'), {
    type: 'help',
    topic: 'helm',
  });
  assert.deepEqual(parseVoiceCommand('help with chart'), {
    type: 'help',
    topic: 'chart',
  });
  assert.deepEqual(parseVoiceCommand('help with values'), {
    type: 'help',
    topic: 'values',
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
  assert.match(flat, /Helm chart reader by voice/);
});
