/**
 * Tiltfile reader tests — static Starlark scanning
 * (docker_build / custom_build, k8s_yaml, k8s_resource,
 * local_resource, helm, load, extension_repo and
 * allow_k8s_contexts calls with kwargs, string/list/dict
 * literals, comments, def bodies unread, conditional
 * calls read, simple variables resolved, malformed input
 * warned by line), the spoken summaries (images capped
 * with contexts, YAML files and helm charts named, local
 * resources with serve_cmd / cmd as first program only,
 * port forwards, allowed contexts, extensions loaded),
 * secret-looking values hidden and URL credentials never
 * spoken, phrase parsing with negations refused and
 * neighbours (bazel / k8s / helm / kustomize, explain
 * this file) not hijacked, help lengths, and every
 * stated README command total matching package.json.
 * Plain node:test; editor wiring is covered in
 * simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  firstProgram,
  formatTiltExplain,
  formatTiltImages,
  formatTiltLocalResources,
  formatTiltNoFile,
  formatTiltTooLarge,
  isTiltfileName,
  parseTilt,
  sanitizeTiltString,
} from '../tiltPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const TILTFILE = [
  '# a comment with a "quote and (brackets',
  "load('ext://restart_process', 'docker_build_with_restart')",
  "load('./lib/helpers.tilt', 'helper')",
  "extension_repo('myrepo', 'https://user:repo-pass@github.com/org/ext?ref=v1')",
  "allow_k8s_contexts(['kind-kind', 'minikube'])",
  "API_TOKEN = 'tilt-secret-value'",
  "web_ref = 'example/web'",
  'docker_build(',
  '    web_ref,',
  "    './web',",
  "    dockerfile='./web/Dockerfile.dev',",
  "    build_args={'VERSION': '1.2', 'REGISTRY_PASSWORD': 'build-secret'},",
  "    live_update=[sync('./web/src', '/app/src'), run('npm install --token run-secret'), restart_container()],",
  ')',
  "docker_build('example/api', '.', api_key='kwarg-secret')",
  "custom_build('example/gen', 'make gen --secret cmd-secret', ['gen/input.txt'], live_update=[sync('./gen', '/gen')])",
  "k8s_yaml(['k8s/web.yaml', 'k8s/api.yaml'])",
  "k8s_yaml(helm('./charts/worker', name='worker', namespace='dev', set=['password=helm-secret']))",
  "k8s_resource('web', port_forwards=[8080, '9000:9000', port_forward(7000, 70, name='metrics')], resource_deps=['db'])",
  "k8s_resource('api', new_name='api-svc', labels=['backend'])",
  'local_resource(',
  "    'db',",
  "    serve_cmd='DB_PASSWORD=db-secret pg_ctl start -D data',",
  "    deps=['db/schema.sql'],",
  "    env={'SESSION_TOKEN': 'env-secret'},",
  ')',
  "local_resource('lint', cmd=['npm', 'run', 'lint'], resource_deps=['db'])",
  "update_settings(max_parallel_updates=3)",
  'def unused_helper():',
  "    docker_build('example/inside-def', '.')",
  "if config.tilt_subcommand == 'up':",
  "    local_resource('conditional', cmd='echo conditional-secret-arg')",
].join('\n');

const SECRETS =
  /tilt-secret-value|build-secret|kwarg-secret|cmd-secret|helm-secret|db-secret|env-secret|repo-pass|run-secret|conditional-secret-arg/;

test('parse: images, yaml, helm, resources, contexts, extensions', () => {
  const info = parseTilt(TILTFILE);
  assert.equal(info.images.length, 3);
  assert.deepEqual(
    info.images.map((image) => image.ref),
    ['example/web', 'example/api', 'example/gen'],
  );
  assert.equal(info.images[0].context, './web');
  assert.equal(info.images[0].dockerfile, './web/Dockerfile.dev');
  assert.deepEqual(info.images[0].liveUpdateSteps, [
    'sync',
    'run',
    'restart_container',
  ]);
  assert.equal(info.images[2].kind, 'custom_build');
  assert.equal(info.images[2].commandProgram, 'make');
  assert.equal(info.images[2].depsCount, 1);
  assert.deepEqual(info.k8sYaml[0].files, ['k8s/web.yaml', 'k8s/api.yaml']);
  assert.deepEqual(info.k8sYaml[1].helmCharts, ['./charts/worker']);
  assert.equal(info.helm.length, 1);
  assert.equal(info.helm[0].name, 'worker');
  assert.equal(info.helm[0].namespace, 'dev');
  assert.equal(info.k8sResources.length, 2);
  assert.deepEqual(info.k8sResources[0].portForwards, [
    '8080',
    '9000:9000',
    '7000 to 70 (metrics)',
  ]);
  assert.equal(info.k8sResources[1].newName, 'api-svc');
  // def body unread, conditional call read.
  assert.deepEqual(
    info.localResources.map((resource) => resource.name),
    ['db', 'lint', 'conditional'],
  );
  assert.equal(info.localResources[0].serveProgram, 'pg_ctl');
  assert.equal(info.localResources[1].cmdProgram, 'npm');
  assert.deepEqual(info.allowContexts, ['kind-kind', 'minikube']);
  assert.equal(info.loads.length, 2);
  assert.deepEqual(info.extensionRepos, [
    { name: 'myrepo', host: 'github.com' },
  ]);
  assert.ok(info.otherCalls.includes('update_settings'));
  assert.deepEqual(info.malformed, []);
});

test('parse: secret-looking values hidden, names only', () => {
  const info = parseTilt(TILTFILE);
  for (const name of [
    'API_TOKEN',
    'REGISTRY_PASSWORD',
    'api_key',
    'SESSION_TOKEN',
  ]) {
    assert.ok(info.hiddenAttrs.includes(name), name);
  }
  assert.doesNotMatch(JSON.stringify(info), SECRETS);
});

test('explain: shape spoken, read-only stated, secrets unspoken', () => {
  const spoken = formatTiltExplain('Tiltfile', TILTFILE);
  assert.match(spoken, /^This is Tiltfile\. I did not run tilt; this is read-only and offline, and no cluster was contacted\./);
  assert.match(spoken, /3 images are built: example\/web \(context \.\/web, dockerfile \.\/web\/Dockerfile\.dev, 3 live_update steps\), example\/api \(context \.\), example\/gen \(custom_build, command starts with make, 1 live_update step\)\./);
  assert.match(spoken, /Kubernetes YAML comes from: k8s\/web\.yaml, k8s\/api\.yaml\./);
  assert.match(spoken, /1 helm chart \(not rendered here\): \.\/charts\/worker \(name worker, namespace dev\)\./);
  assert.match(spoken, /2 k8s resources: web \(port forwards: 8080, 9000:9000, 7000 to 70 \(metrics\); resource_deps: db\), api-svc \(workload api\)\./);
  assert.match(spoken, /3 local resources: db \(serve_cmd starts with pg_ctl\), lint \(cmd starts with npm\), conditional \(cmd starts with echo\)\./);
  assert.match(spoken, /allow_k8s_contexts allows these contexts: kind-kind, minikube\./);
  assert.match(spoken, /Extensions loaded: ext:\/\/restart_process \(docker_build_with_restart\)\./);
  assert.match(spoken, /Extension repos: myrepo \(github\.com\)\./);
  assert.match(spoken, /Loaded files: \.\/lib\/helpers\.tilt \(helper\)\./);
  assert.match(spoken, /Secret-looking values are hidden, names only:/);
  assert.doesNotMatch(spoken, SECRETS);
  assert.doesNotMatch(spoken, /inside-def/);
});

test('images: refs capped, live_update steps counted', () => {
  const spoken = formatTiltImages('Tiltfile', TILTFILE);
  assert.match(spoken, /^Tilt builds 3 images:/);
  assert.match(spoken, /\[live_update: sync, run, restart_container\]/);
  assert.match(spoken, /I did not run tilt; this is read-only\./);
  assert.doesNotMatch(spoken, SECRETS);

  const many = Array.from(
    { length: 15 },
    (_, i) => `docker_build('example/img-${i}', '.')`,
  ).join('\n');
  const capped = formatTiltImages('Tiltfile', many);
  assert.match(capped, /Tilt builds 15 images:/);
  assert.match(capped, /and 3 more/);
  assert.doesNotMatch(capped, /img-14/);
});

test('local resources: names capped, program and deps spoken', () => {
  const spoken = formatTiltLocalResources('Tiltfile', TILTFILE);
  assert.match(spoken, /^This tiltfile defines 3 local resources:/);
  assert.match(spoken, /db \(serve_cmd starts with pg_ctl; deps: db\/schema\.sql\)/);
  assert.match(spoken, /lint \(cmd starts with npm; resource_deps: db\)/);
  assert.match(spoken, /Commands are read as their first program only\./);
  assert.doesNotMatch(spoken, SECRETS);

  const many = Array.from(
    { length: 15 },
    (_, i) => `local_resource('res-${i}', cmd='echo hi')`,
  ).join('\n');
  const capped = formatTiltLocalResources('Tiltfile', many);
  assert.match(capped, /defines 15 local resources:/);
  assert.match(capped, /and 3 more/);
});

test('empty and malformed tiltfiles are honest', () => {
  const empty = formatTiltExplain('Tiltfile', '# nothing here\n');
  assert.match(empty, /No docker_build or custom_build calls\./);
  assert.match(empty, /No k8s_yaml calls\./);
  assert.match(empty, /No local_resource calls\./);
  assert.match(empty, /No allow_k8s_contexts call, so no context restriction is written here\./);
  assert.match(
    formatTiltImages('Tiltfile', ''),
    /tilt builds no images here/,
  );
  assert.match(
    formatTiltLocalResources('Tiltfile', ''),
    /defines no local resources/,
  );

  const broken = "docker_build('example/web', './web'\n";
  const info = parseTilt(broken);
  assert.ok(info.malformed.length > 0);
  assert.match(
    formatTiltExplain('Tiltfile', broken),
    /Warning: part of the file did not parse cleanly \(line 1\)/,
  );
  const unterminated = "docker_build('example/web, '.')\n";
  assert.match(
    formatTiltImages('Tiltfile', unterminated),
    /Warning: part of the file did not parse cleanly/,
  );
});

test('hindi answers are Devanagari', () => {
  const explain = formatTiltExplain('Tiltfile', TILTFILE, 'hi');
  assert.match(explain, /मैंने tilt नहीं चलाया/);
  assert.match(explain, /3 images बनती हैं:/);
  assert.match(explain, /allow_k8s_contexts इन contexts की अनुमति देता है: kind-kind, minikube।/);
  assert.doesNotMatch(explain, SECRETS);
  assert.match(formatTiltImages('Tiltfile', TILTFILE, 'hi'), /tilt 3 images बनाता है:/);
  assert.match(
    formatTiltLocalResources('Tiltfile', TILTFILE, 'hi'),
    /इस tiltfile में 3 local resources हैं:/,
  );
  assert.match(formatTiltNoFile('main.py', 'hi'), /कोई Tiltfile नहीं मिला/);
  assert.match(formatTiltTooLarge('Tiltfile', 'hi'), /एक megabyte से बड़ी है/);
});

test('helpers: file name, sanitize, first program, no-file', () => {
  assert.ok(isTiltfileName('Tiltfile'));
  assert.ok(!isTiltfileName('Tiltfile.py'));
  assert.equal(
    sanitizeTiltString('https://user:pass@github.com/org/repo?x=1'),
    'github.com',
  );
  assert.equal(sanitizeTiltString('ext://restart_process'), 'ext://restart_process');
  assert.equal(sanitizeTiltString('password=hunter2'), 'hidden value');
  assert.equal(sanitizeTiltString('a'.repeat(64)), 'hidden hash');
  assert.equal(
    firstProgram({ kind: 'string', value: 'PORT=3000 npm run dev' }),
    'npm',
  );
  assert.match(formatTiltNoFile('main.py'), /The open file is main\.py, not a Tiltfile/);
  assert.match(formatTiltTooLarge('Tiltfile'), /over one megabyte/);
});

test('phrases: english intents', () => {
  const cases: [string, object][] = [
    ['explain this tiltfile', { type: 'tiltExplain', language: 'en' }],
    ['what does this tiltfile do', { type: 'tiltExplain', language: 'en' }],
    ['what images does tilt build', { type: 'tiltImages', language: 'en' }],
    [
      'what images does this tiltfile build',
      { type: 'tiltImages', language: 'en' },
    ],
    [
      'what local resources does this tiltfile define',
      { type: 'tiltLocalResources', language: 'en' },
    ],
    ['list tilt local resources', { type: 'tiltLocalResources', language: 'en' }],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: hindi and hinglish ask, hindi answers', () => {
  const cases: [string, object][] = [
    ['tiltfile samjhao', { type: 'tiltExplain', language: 'hi' }],
    ['यह tiltfile समझाओ', { type: 'tiltExplain', language: 'hi' }],
    ['tilt images batao', { type: 'tiltImages', language: 'hi' }],
    ['tiltfile की images बताओ', { type: 'tiltImages', language: 'hi' }],
    [
      'tiltfile ke local resources batao',
      { type: 'tiltLocalResources', language: 'hi' },
    ],
    [
      'tiltfile के local resources बताओ',
      { type: 'tiltLocalResources', language: 'hi' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this tiltfile',
    'never list tilt images',
    'tiltfile mat samjhao',
    'tilt images mat batao',
    'tiltfile मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.deepEqual(parseVoiceCommand('explain this bazel build'), {
    type: 'explainBazel',
    language: 'en',
  });
  assert.equal(parseVoiceCommand('explain this manifest').type, 'k8sExplain');
  assert.equal(
    parseVoiceCommand('explain this helm chart').type,
    'helmExplain',
  );
  assert.equal(
    parseVoiceCommand('what images does this kustomization override').type,
    'kustomizeImages',
  );
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.notEqual(
    parseVoiceCommand('explain this tiltfile with ai').type,
    'tiltExplain',
  );
});

test('help: tilt aliases reach packages, lengths under cap', () => {
  assert.match(formatHelp('tilt'), /Help with packages and scripts/);
  assert.match(formatHelp('tiltfile'), /Help with packages and scripts/);
  assert.equal(formatHelp('packages').length, 479);
  assert.ok(formatHelp().length < 500, 'overview under 500');
  assert.equal(formatHelp().length, 492);
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const count = pkg.contributes.commands.length;
  assert.equal(count, 543);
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
  assert.match(readme, /Tiltfile reader by voice/);
});
