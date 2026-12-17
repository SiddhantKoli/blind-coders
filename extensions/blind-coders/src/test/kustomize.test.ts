/**
 * Kustomize reader tests — the focused YAML scanner
 * (kustomization.yaml shapes, flow values, block scalars
 * including block-scalar list items, malformed files named
 * unreadable), remote resources/bases/components reduced to
 * the host with credentials stripped, generator literal
 * values and inline patch content dropped by construction
 * (never in the model, never spoken), image digests kept as
 * presence only, spoken formats in English and Hindi, and
 * phrase parsing with negations refused and neighbours
 * (Kubernetes manifest, Helm chart, explain this file,
 * jsonNav keys) not hijacked. Plain node:test; the folder
 * wiring is covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatExplainKustomization,
  formatKustomizeImages,
  formatKustomizeNoWorkspace,
  formatKustomizePatches,
  formatNoKustomization,
  kustomizeRef,
  parseKustomization,
} from '../kustomizePure';
import type { KustomizeFileData } from '../kustomizePure';
import { parseVoiceCommand } from '../parser';

const OVERLAY = [
  'apiVersion: kustomize.config.k8s.io/v1beta1',
  'kind: Kustomization',
  'namespace: prod',
  'namePrefix: prod-',
  'nameSuffix: -v2',
  'commonLabels:',
  '  app: label-value-x',
  '  team: platform',
  'commonAnnotations:',
  '  owner: annotation-value-x',
  'labels:',
  '  - pairs:',
  '      env: prod',
  '    includeSelectors: true',
  'resources:',
  '  - ../../base',
  '  - deployment.yaml',
  '  - https://user:remote-pass@github.com/org/base?ref=v1.0.0',
  'bases:',
  '  - ../legacy-base',
  'components:',
  '  - ../../components/monitoring',
  '  - github.com/org/comp?ref=main',
  'images:',
  '  - name: nginx',
  '    newName: registry.example.com/nginx',
  '    newTag: "1.25"',
  '  - name: redis',
  '    newTag: "7"',
  '  - name: busybox',
  '    digest: sha256:deadbeefdigest',
  'replicas:',
  '  - name: web',
  '    count: 3',
  'patches:',
  '  - patch: |-',
  '      apiVersion: apps/v1',
  '      kind: Deployment',
  '      metadata:',
  '        name: web',
  '      spec:',
  '        template:',
  '          spec:',
  '            containers:',
  '              - name: web',
  '                env:',
  '                  - name: TOKEN',
  '                    value: PATCH-CONTENT-SECRET',
  '    target:',
  '      kind: Deployment',
  '      name: web',
  '  - path: patch-svc.yaml',
  '    target:',
  '      kind: Service',
  '      name: api',
  '      namespace: prod',
  'patchesStrategicMerge:',
  '  - merge.yaml',
  '  - |-',
  '    apiVersion: v1',
  '    kind: ConfigMap',
  '    metadata:',
  '      name: settings',
  '    data:',
  '      key: MERGE-CONTENT-SECRET',
  'patchesJson6902:',
  '  - path: json-patch.yaml',
  '    target:',
  '      group: apps',
  '      version: v1',
  '      kind: StatefulSet',
  '      name: db',
  'configMapGenerator:',
  '  - name: app-config',
  '    literals:',
  '      - LOG_LEVEL=debug',
  '      - FEATURE=on',
  '    envs:',
  '      - app.env',
  '    files:',
  '      - app.properties',
  'secretGenerator:',
  '  - name: app-secret',
  '    literals:',
  '      - password=super-secret-value',
  '      - token=abc-secret-token',
  '    envs:',
  '      - secret.env',
  'replacements:',
  '  - source:',
  '      kind: Service',
  '      name: api',
].join('\n');

const LABEL = 'overlays/prod/kustomization.yaml';

function fileData(
  overrides: Partial<KustomizeFileData> = {},
): KustomizeFileData {
  return { kustomization: parseKustomization(OVERLAY), ...overrides };
}

test('parse: namespace, prefix, suffix, label/annotation keys only', () => {
  const k = parseKustomization(OVERLAY);
  assert.ok(k);
  assert.equal(k.apiVersion, 'kustomize.config.k8s.io/v1beta1');
  assert.equal(k.kind, 'Kustomization');
  assert.equal(k.namespace, 'prod');
  assert.equal(k.namePrefix, 'prod-');
  assert.equal(k.nameSuffix, '-v2');
  assert.deepEqual(k.commonLabelKeys, ['app', 'team']);
  assert.deepEqual(k.commonAnnotationKeys, ['owner']);
  assert.deepEqual(k.labelPairKeys, ['env']);
  // Values never enter the model.
  assert.doesNotMatch(
    JSON.stringify(k),
    /label-value-x|annotation-value-x/,
  );
});

test('refs: local named, remote host only, credentials stripped', () => {
  const k = parseKustomization(OVERLAY);
  assert.ok(k);
  assert.deepEqual(k.resources, [
    { kind: 'local', path: '../../base' },
    { kind: 'local', path: 'deployment.yaml' },
    { kind: 'remote', host: 'github.com' },
  ]);
  assert.deepEqual(k.bases, [{ kind: 'local', path: '../legacy-base' }]);
  assert.deepEqual(k.components, [
    { kind: 'local', path: '../../components/monitoring' },
    { kind: 'remote', host: 'github.com' },
  ]);
  assert.doesNotMatch(JSON.stringify(k), /remote-pass|user:/);

  assert.deepEqual(
    kustomizeRef('git::https://git.example.com/org/base.git?ref=v2'),
    { kind: 'remote', host: 'git.example.com' },
  );
  assert.deepEqual(kustomizeRef('git@gitlab.com:org/base.git'), {
    kind: 'remote',
    host: 'gitlab.com',
  });
  assert.deepEqual(
    kustomizeRef('ssh://git@bitbucket.org/org/base.git'),
    { kind: 'remote', host: 'bitbucket.org' },
  );
  assert.deepEqual(kustomizeRef('../base'), {
    kind: 'local',
    path: '../base',
  });
  // A dotted local folder is still local, not a host.
  assert.deepEqual(kustomizeRef('my.dir/base'), {
    kind: 'local',
    path: 'my.dir/base',
  });
  assert.equal(kustomizeRef('example.com/org/base?ref=v1').kind, 'remote');
});

test('images and replicas: overrides, digest presence only', () => {
  const k = parseKustomization(OVERLAY);
  assert.ok(k);
  assert.deepEqual(k.images, [
    {
      name: 'nginx',
      newName: 'registry.example.com/nginx',
      newTag: '1.25',
      hasDigest: false,
    },
    { name: 'redis', newName: undefined, newTag: '7', hasDigest: false },
    {
      name: 'busybox',
      newName: undefined,
      newTag: undefined,
      hasDigest: true,
    },
  ]);
  assert.deepEqual(k.replicas, [{ name: 'web', count: '3' }]);
  assert.doesNotMatch(JSON.stringify(k), /deadbeefdigest/);
});

test('patches: styles, inline vs file, targets, content dropped', () => {
  const k = parseKustomization(OVERLAY);
  assert.ok(k);
  assert.equal(k.patches.length, 5);
  assert.deepEqual(k.patches[0], {
    style: 'patch',
    source: 'inline',
    path: undefined,
    targetKind: 'Deployment',
    targetName: 'web',
    targetNamespace: undefined,
  });
  assert.deepEqual(k.patches[1], {
    style: 'patch',
    source: 'file',
    path: 'patch-svc.yaml',
    targetKind: 'Service',
    targetName: 'api',
    targetNamespace: 'prod',
  });
  assert.equal(k.patches[2].style, 'strategic-merge');
  assert.equal(k.patches[2].source, 'file');
  assert.equal(k.patches[2].path, 'merge.yaml');
  // Block-scalar list item: inline, content never kept.
  assert.equal(k.patches[3].style, 'strategic-merge');
  assert.equal(k.patches[3].source, 'inline');
  assert.equal(k.patches[3].path, undefined);
  assert.equal(k.patches[4].style, 'json6902');
  assert.equal(k.patches[4].targetKind, 'StatefulSet');
  assert.equal(k.patches[4].targetName, 'db');
  assert.doesNotMatch(
    JSON.stringify(k),
    /PATCH-CONTENT-SECRET|MERGE-CONTENT-SECRET/,
  );
});

test('generators: names, env files, counts; literal values never read', () => {
  const k = parseKustomization(OVERLAY);
  assert.ok(k);
  assert.deepEqual(k.configMapGenerators, [
    {
      name: 'app-config',
      envFiles: ['app.env'],
      literalCount: 2,
      fileCount: 1,
      behavior: undefined,
    },
  ]);
  assert.deepEqual(k.secretGenerators, [
    {
      name: 'app-secret',
      envFiles: ['secret.env'],
      literalCount: 2,
      fileCount: 0,
      behavior: undefined,
    },
  ]);
  // secretGenerator (and configMapGenerator) literal values
  // are absent from the model and from every spoken format.
  const model = JSON.stringify(k);
  assert.doesNotMatch(
    model,
    /super-secret-value|abc-secret-token|LOG_LEVEL|FEATURE/,
  );
  for (const spoken of [
    formatExplainKustomization(fileData(), LABEL),
    formatKustomizeImages(fileData(), LABEL),
    formatKustomizePatches(fileData(), LABEL),
    formatExplainKustomization(fileData(), LABEL, 'hi'),
  ]) {
    assert.doesNotMatch(
      spoken,
      /super-secret-value|abc-secret-token|PATCH-CONTENT-SECRET|MERGE-CONTENT-SECRET|deadbeefdigest|remote-pass/,
    );
  }
  assert.deepEqual(k.otherSections, [
    { name: 'replacements', count: 1 },
  ]);
});

test('explain: full spoken summary, read-only, rendered output not produced', () => {
  const spoken = formatExplainKustomization(fileData(), LABEL);
  assert.match(
    spoken,
    /^Kustomization at overlays\/prod\/kustomization\.yaml: namespace prod, name prefix prod-, name suffix -v2\./,
  );
  assert.match(spoken, /Common label keys \(values not read\): app, team, env\./);
  assert.match(spoken, /Common annotation keys \(values not read\): owner\./);
  assert.match(
    spoken,
    /3 resources \(2 local, 1 remote\): \.\.\/\.\.\/base \(local\), deployment\.yaml \(local\), remote from github\.com \(never fetched\)\./,
  );
  assert.match(spoken, /Legacy 1 base: \.\.\/legacy-base \(local\)\./);
  assert.match(spoken, /2 components \(1 local, 1 remote\):/);
  assert.match(
    spoken,
    /3 image overrides: nginx becomes registry\.example\.com\/nginx, tag 1\.25, redis, tag 7, busybox, with a digest set \(not read out\)\./,
  );
  assert.match(spoken, /Replica overrides: web to 3 replicas\./);
  assert.match(spoken, /5 patches: inline patch targeting Deployment web/);
  assert.match(spoken, /Patch content is never read out\./);
  assert.match(
    spoken,
    /It generates 1 ConfigMap: app-config \(env file app\.env; 2 literals, values not read; 1 file, not opened\)\./,
  );
  assert.match(
    spoken,
    /It generates 1 Secret: app-secret \(env file secret\.env; 2 literals, values not read\)\./,
  );
  assert.match(
    spoken,
    /Generator literal values were not read; only names, env files and counts are spoken\./,
  );
  assert.match(spoken, /It also declares replacements \(1\), not read in detail\./);
  assert.match(
    spoken,
    /Read-only: kustomize and kubectl were not run, nothing was rendered — the rendered output is not produced here — no remote base was fetched, and no cluster was contacted\.$/,
  );
});

test('explain: empty and minimal kustomizations, caps', () => {
  const empty = parseKustomization('');
  assert.ok(empty);
  const spoken = formatExplainKustomization(
    { kustomization: empty },
    'kustomization.yaml',
  );
  assert.match(spoken, /no namespace, name prefix or name suffix is set\./);
  assert.match(spoken, /It declares no resources, bases or components\./);
  assert.match(spoken, /No image overrides\./);
  assert.match(spoken, /No patches\./);

  const many = parseKustomization(
    [
      'resources:',
      ...Array.from({ length: 14 }, (_, i) => `  - res-${i}.yaml`),
      'images:',
      ...Array.from(
        { length: 12 },
        (_, i) => `  - name: img-${i}\n    newTag: "1"`,
      ),
    ].join('\n'),
  );
  assert.ok(many);
  const capped = formatExplainKustomization(
    { kustomization: many },
    'kustomization.yaml',
  );
  assert.match(capped, /14 resources:/);
  assert.match(capped, /and 4 more/);
  assert.match(capped, /12 image overrides:/);
  const images = formatKustomizeImages(
    { kustomization: many },
    'kustomization.yaml',
  );
  assert.match(images, /overrides 12 images:/);
});

test('images format: list, digest note, none', () => {
  const spoken = formatKustomizeImages(fileData(), LABEL);
  assert.match(
    spoken,
    /^The kustomization at overlays\/prod\/kustomization\.yaml overrides 3 images: nginx becomes registry\.example\.com\/nginx, tag 1\.25/,
  );
  assert.match(
    spoken,
    /Digests are noted as set only; digest values are not read out\./,
  );
  assert.match(spoken, /rendered output is not produced here/);

  const none = formatKustomizeImages(
    { kustomization: parseKustomization('namespace: dev\n') },
    'kustomization.yml',
  );
  assert.match(
    none,
    /^The kustomization at kustomization\.yml declares no image overrides\./,
  );
});

test('patches format: targets, inline vs file, none', () => {
  const spoken = formatKustomizePatches(fileData(), LABEL);
  assert.match(spoken, /applies 5 patches:/);
  assert.match(spoken, /inline patch targeting Deployment web/);
  assert.match(
    spoken,
    /patch file patch-svc\.yaml targeting Service api in namespace prod/,
  );
  assert.match(spoken, /strategic-merge patch file merge\.yaml/);
  assert.match(
    spoken,
    /inline strategic-merge patch with no target written beside it \(the target is inside the patch, which is not read\)/,
  );
  assert.match(
    spoken,
    /JSON 6902 patch file json-patch\.yaml targeting StatefulSet db/,
  );
  assert.match(
    spoken,
    /Patch content is never read out; only whether a patch is inline or a file, and its written target, are spoken\./,
  );

  const none = formatKustomizePatches(
    { kustomization: parseKustomization('namespace: dev\n') },
    'Kustomization',
  );
  assert.match(
    none,
    /^The kustomization at Kustomization declares no patches\./,
  );
});

test('malformed named unreadable, too-large refused, wrong kind noted', () => {
  assert.equal(parseKustomization('namespace: [unclosed'), undefined);
  assert.equal(parseKustomization('namespace: "unclosed'), undefined);
  assert.equal(parseKustomization('\tnamespace: tabbed'), undefined);
  assert.equal(parseKustomization('- not\n- a\n- map'), undefined);

  const malformed = formatExplainKustomization(
    { problem: 'malformed' },
    LABEL,
  );
  assert.match(
    malformed,
    /^overlays\/prod\/kustomization\.yaml could not be read — it looks malformed, so I will not guess/,
  );
  assert.match(malformed, /kustomize and kubectl were not run/);
  assert.match(
    formatKustomizeImages({ problem: 'malformed' }, LABEL),
    /could not be read — it looks malformed/,
  );
  assert.match(
    formatExplainKustomization({ problem: 'too-large' }, LABEL),
    /^overlays\/prod\/kustomization\.yaml is over one megabyte, so I refused to read it\./,
  );

  const wrongKind = formatExplainKustomization(
    {
      kustomization: parseKustomization(
        'kind: Deployment\nnamespace: prod\n',
      ),
    },
    LABEL,
  );
  assert.match(
    wrongKind,
    /Note: the kind is written as Deployment, not Kustomization\./,
  );
});

test('no kustomization and no workspace formats', () => {
  assert.match(
    formatNoKustomization('src', 'en'),
    /^No kustomization\.yaml, kustomization\.yml or Kustomization file found beside the open file or in any folder up to the workspace root from src/,
  );
  assert.match(formatNoKustomization('src', 'hi'), /कोई kustomization\.yaml/);
  assert.match(
    formatKustomizeNoWorkspace('en'),
    /No workspace or file is open, so I cannot look for a kustomization\./,
  );
  assert.match(formatKustomizeNoWorkspace('hi'), /कोई workspace या file खुली नहीं है/);
});

test('hindi formats answer in devanagari', () => {
  const explain = formatExplainKustomization(fileData(), LABEL, 'hi');
  assert.match(explain, /में kustomization: namespace prod/);
  assert.match(explain, /3 resources \(2 local, 1 remote\):/);
  assert.match(explain, /fetch नहीं किया गया/);
  assert.match(explain, /Patch content कभी नहीं पढ़ा जाता।/);
  assert.match(explain, /Generator literal values नहीं पढ़ी गईं/);
  assert.match(explain, /kustomize या kubectl नहीं चलाया गया/);
  assert.match(explain, /rendered output यहाँ नहीं बनाया जाता/);

  const images = formatKustomizeImages(fileData(), LABEL, 'hi');
  assert.match(images, /3 images override करती है:/);
  assert.match(images, /digest set है \(पढ़ा नहीं गया\)/);

  const patches = formatKustomizePatches(fileData(), LABEL, 'hi');
  assert.match(patches, /5 patches लगाती है:/);
  assert.match(patches, /Patch content कभी नहीं पढ़ा जाता/);
});

test('phrases: english intents', () => {
  assert.deepEqual(parseVoiceCommand('explain this kustomization'), {
    type: 'kustomizeExplain',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what images does this kustomization override'),
    { type: 'kustomizeImages', language: 'en' },
  );
  assert.deepEqual(
    parseVoiceCommand('what patches does this kustomization apply'),
    { type: 'kustomizePatches', language: 'en' },
  );
  assert.deepEqual(parseVoiceCommand('explain this overlay'), {
    type: 'kustomizeExplain',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('kustomize patches'), {
    type: 'kustomizePatches',
    language: 'en',
  });
});

test('phrases: hindi and hinglish answer in hindi', () => {
  for (const phrase of [
    'kustomization samjhao',
    'यह kustomize समझाओ',
    'kustomize samjhao',
    'इस kustomization को समझाओ',
    'overlay samjhao',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'kustomizeExplain',
      language: 'hi',
    });
  }
  assert.deepEqual(parseVoiceCommand('kustomization ki images batao'), {
    type: 'kustomizeImages',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('इस kustomization की images बताओ'),
    { type: 'kustomizeImages', language: 'hi' },
  );
  assert.deepEqual(parseVoiceCommand('kustomize ke patches batao'), {
    type: 'kustomizePatches',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('kustomization के patches बताओ'),
    { type: 'kustomizePatches', language: 'hi' },
  );
});

test('phrases: negations refused as unknown', () => {
  for (const phrase of [
    'do not explain this kustomization',
    "don't list kustomize patches",
    'never explain this overlay',
    'kustomization mat samjhao',
    'kustomization मत समझाओ',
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
  assert.equal(
    parseVoiceCommand('explain this helm chart').type,
    'helmExplain',
  );
  assert.notEqual(
    parseVoiceCommand('explain this file').type,
    'kustomizeExplain',
  );
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.notEqual(
    parseVoiceCommand('explain this kustomization with ai').type,
    'kustomizeExplain',
  );
  assert.deepEqual(parseVoiceCommand('help with kustomize'), {
    type: 'help',
    topic: 'kustomize',
  });
  assert.deepEqual(parseVoiceCommand('help with kustomization'), {
    type: 'help',
    topic: 'kustomization',
  });
  assert.deepEqual(parseVoiceCommand('help with overlay'), {
    type: 'help',
    topic: 'overlay',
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
  assert.match(flat, /Kustomize reader by voice/);
});
