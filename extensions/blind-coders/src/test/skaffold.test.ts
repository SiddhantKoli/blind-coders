/**
 * Skaffold config reader tests — the focused YAML scanner
 * (skaffold.yaml shapes, several `---` configs in one file,
 * flow values, malformed files named unreadable), build
 * artifacts of every type with a custom build command kept
 * as its first program only, tag policy type only, deploy
 * types (kubectl manifests, kustomize paths, helm releases
 * named), port-forward entries, profiles with activation
 * conditions, secret-looking env values hidden and
 * buildArgs / setValues values dropped by construction
 * (never in the model, never spoken), spoken formats in
 * English and Hindi, and phrase parsing with negations
 * refused and neighbours (Kubernetes manifest, Helm chart,
 * kustomization, explain this file, jsonNav keys) not
 * hijacked. Plain node:test; the folder wiring is covered
 * end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatExplainSkaffold,
  formatNoSkaffold,
  formatSkaffoldArtifacts,
  formatSkaffoldNoWorkspace,
  formatSkaffoldProfiles,
  isSecretSkaffoldEnvName,
  parseSkaffold,
  skaffoldCustomProgram,
} from '../skaffoldPure';
import type { SkaffoldFileData } from '../skaffoldPure';
import { parseVoiceCommand } from '../parser';

const CONFIG = [
  'apiVersion: skaffold/v4beta11',
  'kind: Config',
  'metadata:',
  '  name: leeroy',
  'build:',
  '  artifacts:',
  '    - image: leeroy-web',
  '      context: leeroy-web',
  '      docker:',
  '        dockerfile: Dockerfile.web',
  '        buildArgs:',
  '          TOKEN: build-arg-secret',
  '          VERSION: "1.0"',
  '    - image: leeroy-custom',
  '      context: custom',
  '      custom:',
  '        buildCommand: API_KEY=inline-key-secret ./build.sh --token cmd-secret',
  '  tagPolicy:',
  '    gitCommit: {}',
  'deploy:',
  '  kubectl:',
  '    manifests:',
  '      - k8s/*.yaml',
  '      - k8s/prod.yaml',
  'portForward:',
  '  - resourceType: service',
  '    resourceName: leeroy-app',
  '    namespace: prod',
  '    port: 8080',
  '    localPort: 9000',
  '  - resourceType: deployment',
  '    resourceName: leeroy-web',
  '    port: 80',
  'profiles:',
  '  - name: gcb',
  '    activation:',
  '      - env: CI=true',
  '      - env: DEPLOY_TOKEN=env-secret-value',
  '      - command: dev',
  '      - kubeContext: minikube',
  '  - name: manual-only',
  '---',
  'apiVersion: skaffold/v4beta11',
  'kind: Config',
  'metadata:',
  '  name: second',
  'build:',
  '  artifacts:',
  '    - image: bp-img',
  '      buildpacks:',
  '        builder: gcr.io/buildpacks/builder:v1',
  '    - image: bazel-img',
  '      bazel:',
  '        target: //app:image',
  '    - image: kaniko-img',
  '      context: kaniko-ctx',
  '      kaniko:',
  '        dockerfile: Dockerfile.kaniko',
  '  tagPolicy:',
  '    envTemplate:',
  '      template: "{{.IMAGE_NAME}}-template-secret"',
  'deploy:',
  '  helm:',
  '    releases:',
  '      - name: web',
  '        chartPath: charts/web',
  '        namespace: prod',
  '        setValues:',
  '          password: helm-secret-value',
  '      - name: remote-rel',
  '        remoteChart: https://user:chart-pass@charts.example.com/web',
].join('\n');

const LABEL = 'skaffold.yaml';
const SECRETS =
  /build-arg-secret|inline-key-secret|cmd-secret|env-secret-value|template-secret|helm-secret-value|chart-pass/;

function fileData(
  overrides: Partial<SkaffoldFileData> = {},
): SkaffoldFileData {
  return { configs: parseSkaffold(CONFIG), ...overrides };
}

test('parse: several configs in one file, apiVersion and name', () => {
  const configs = parseSkaffold(CONFIG);
  assert.ok(configs);
  assert.equal(configs.length, 2);
  assert.equal(configs[0].apiVersion, 'skaffold/v4beta11');
  assert.equal(configs[0].kind, 'Config');
  assert.equal(configs[0].name, 'leeroy');
  assert.equal(configs[1].name, 'second');
  // Empty documents are skipped; an empty file is no configs.
  assert.deepEqual(parseSkaffold(''), []);
  assert.deepEqual(parseSkaffold('---\n# just a comment\n---\n'), []);
  assert.equal(parseSkaffold('---\napiVersion: skaffold/v4\n')?.length, 1);
});

test('artifacts: every build type, context, dockerfile, counts only', () => {
  const configs = parseSkaffold(CONFIG);
  assert.ok(configs);
  assert.deepEqual(configs[0].artifacts, [
    {
      image: 'leeroy-web',
      context: 'leeroy-web',
      buildType: 'docker',
      dockerfile: 'Dockerfile.web',
      builder: undefined,
      bazelTarget: undefined,
      customProgram: undefined,
      buildArgCount: 2,
    },
    {
      image: 'leeroy-custom',
      context: 'custom',
      buildType: 'custom',
      dockerfile: undefined,
      builder: undefined,
      bazelTarget: undefined,
      // First program only; the full command is never kept.
      customProgram: './build.sh',
      buildArgCount: 0,
    },
  ]);
  assert.equal(configs[1].artifacts[0].buildType, 'buildpacks');
  assert.equal(
    configs[1].artifacts[0].builder,
    'gcr.io/buildpacks/builder:v1',
  );
  assert.equal(configs[1].artifacts[1].buildType, 'bazel');
  assert.equal(configs[1].artifacts[1].bazelTarget, '//app:image');
  assert.equal(configs[1].artifacts[2].buildType, 'kaniko');
  assert.equal(configs[1].artifacts[2].dockerfile, 'Dockerfile.kaniko');
  assert.doesNotMatch(JSON.stringify(configs), SECRETS);
});

test('custom program: first program only, env assignments dropped', () => {
  assert.equal(skaffoldCustomProgram('./build.sh --fast'), './build.sh');
  assert.equal(
    skaffoldCustomProgram('FOO=bar TOKEN=x make image'),
    'make',
  );
  assert.equal(skaffoldCustomProgram('sh -c "echo secret"'), 'sh');
  assert.equal(skaffoldCustomProgram('FOO=bar'), undefined);
});

test('tag policy, deploy, port-forward, profiles', () => {
  const configs = parseSkaffold(CONFIG);
  assert.ok(configs);
  assert.equal(configs[0].tagPolicy, 'gitCommit');
  // Type only: the template body never enters the model.
  assert.equal(configs[1].tagPolicy, 'envTemplate');
  assert.deepEqual(configs[0].deploy, {
    types: ['kubectl'],
    kubectlManifests: ['k8s/*.yaml', 'k8s/prod.yaml'],
    kustomizePaths: [],
    helmReleases: [],
  });
  assert.equal(configs[1].deploy?.types[0], 'helm');
  assert.deepEqual(configs[1].deploy?.helmReleases, [
    {
      name: 'web',
      chart: 'charts/web',
      namespace: 'prod',
      setValueCount: 1,
    },
    {
      name: 'remote-rel',
      // Remote chart reduced to its host, credentials stripped.
      chart: 'remote chart from charts.example.com',
      namespace: undefined,
      setValueCount: 0,
    },
  ]);
  assert.deepEqual(configs[0].portForward, [
    {
      resourceType: 'service',
      resourceName: 'leeroy-app',
      namespace: 'prod',
      port: '8080',
      localPort: '9000',
      address: undefined,
    },
    {
      resourceType: 'deployment',
      resourceName: 'leeroy-web',
      namespace: undefined,
      port: '80',
      localPort: undefined,
      address: undefined,
    },
  ]);
  assert.deepEqual(configs[0].profiles, [
    {
      name: 'gcb',
      activation: [
        { kind: 'env', name: 'CI', value: 'true', valueHidden: false },
        // Secret-looking env value hidden by construction.
        {
          kind: 'env',
          name: 'DEPLOY_TOKEN',
          value: undefined,
          valueHidden: true,
        },
        { kind: 'command', name: 'dev', valueHidden: false },
        { kind: 'kubeContext', name: 'minikube', valueHidden: false },
      ],
    },
    { name: 'manual-only', activation: [] },
  ]);
  assert.doesNotMatch(JSON.stringify(configs), SECRETS);

  const kustomizeDeploy = parseSkaffold(
    [
      'apiVersion: skaffold/v4beta11',
      'kind: Config',
      'deploy:',
      '  kustomize:',
      '    paths:',
      '      - k8s/base',
      '      - k8s/overlays/prod',
    ].join('\n'),
  );
  assert.deepEqual(kustomizeDeploy?.[0].deploy?.types, ['kustomize']);
  assert.deepEqual(kustomizeDeploy?.[0].deploy?.kustomizePaths, [
    'k8s/base',
    'k8s/overlays/prod',
  ]);

  assert.equal(isSecretSkaffoldEnvName('DEPLOY_TOKEN'), true);
  assert.equal(isSecretSkaffoldEnvName('API_KEY'), true);
  assert.equal(isSecretSkaffoldEnvName('CI'), false);
  assert.equal(isSecretSkaffoldEnvName('AUTHOR'), false);
});

test('explain: full spoken summary, read-only, secrets never spoken', () => {
  const spoken = formatExplainSkaffold(fileData(), LABEL);
  assert.match(spoken, /^skaffold\.yaml holds 2 skaffold configs\./);
  assert.match(
    spoken,
    /Config 1: Skaffold config: apiVersion skaffold\/v4beta11, named leeroy\./,
  );
  assert.match(
    spoken,
    /It builds 2 artifacts: leeroy-web \(docker build; context leeroy-web; dockerfile Dockerfile\.web; 2 build args, values not read\), leeroy-custom \(custom build starting with \.\/build\.sh \(full command not read\); context custom\)\./,
  );
  assert.match(spoken, /Tag policy: gitCommit\./);
  assert.match(spoken, /Deploy type: kubectl\./);
  assert.match(
    spoken,
    /kubectl applies 2 manifests: k8s\/\*\.yaml, k8s\/prod\.yaml\./,
  );
  assert.match(
    spoken,
    /2 port-forward entries: service leeroy-app, namespace prod, port 8080 to local port 9000, deployment leeroy-web, port 80\./,
  );
  assert.match(
    spoken,
    /2 profiles: gcb, when env CI=true, env DEPLOY_TOKEN is set \(value hidden\), the command is dev, kube context minikube, manual-only \(no activation written, chosen manually\)\./,
  );
  assert.match(spoken, /Tag policy: envTemplate\./);
  assert.match(
    spoken,
    /helm installs 2 releases: web \(chart charts\/web; namespace prod; 1 set value, values not read\), remote-rel \(chart remote chart from charts\.example\.com\)\./,
  );
  assert.match(
    spoken,
    /Read-only: skaffold was not run, nothing was built or deployed, and no cluster was contacted\.$/,
  );
  for (const text of [
    spoken,
    formatSkaffoldArtifacts(fileData(), LABEL),
    formatSkaffoldProfiles(fileData(), LABEL),
    formatExplainSkaffold(fileData(), LABEL, 'hi'),
  ]) {
    assert.doesNotMatch(text, SECRETS);
  }
});

test('explain: single, empty and minimal configs, caps', () => {
  const single = formatExplainSkaffold(
    { configs: parseSkaffold('apiVersion: skaffold/v4beta11\nkind: Config\n') },
    LABEL,
  );
  assert.match(single, /^Skaffold config at skaffold\.yaml\./);
  assert.match(single, /no apiVersion or name is written|apiVersion skaffold\/v4beta11/);
  assert.match(single, /It declares no build artifacts\./);
  assert.match(single, /No tag policy is written\./);
  assert.match(single, /It declares no deploy type\./);
  assert.match(single, /No profiles\./);

  const empty = formatExplainSkaffold({ configs: [] }, LABEL);
  assert.match(empty, /skaffold\.yaml is empty/);

  const many = parseSkaffold(
    [
      'build:',
      '  artifacts:',
      ...Array.from(
        { length: 12 },
        (_, i) => `    - image: img-${i}\n      docker: {}`,
      ),
      'profiles:',
      ...Array.from({ length: 14 }, (_, i) => `  - name: prof-${i}`),
    ].join('\n'),
  );
  const capped = formatExplainSkaffold({ configs: many }, LABEL);
  assert.match(capped, /It builds 12 artifacts:/);
  assert.match(capped, /and 4 more/);
  assert.match(capped, /14 profiles:/);
  const artifacts = formatSkaffoldArtifacts({ configs: many }, LABEL);
  assert.match(artifacts, /builds 12 artifacts:/);

  const sevenConfigs = parseSkaffold(
    Array.from({ length: 7 }, (_, i) => `metadata:\n  name: c${i}`).join(
      '\n---\n',
    ),
  );
  const explained = formatExplainSkaffold(
    { configs: sevenConfigs },
    LABEL,
  );
  assert.match(explained, /holds 7 skaffold configs\./);
  assert.match(explained, /And 2 more configs, not read in detail\./);
});

test('artifacts format: list across configs, custom note, none', () => {
  const spoken = formatSkaffoldArtifacts(fileData(), LABEL);
  assert.match(
    spoken,
    /^Skaffold at skaffold\.yaml builds 5 artifacts: leeroy-web \(docker build/,
  );
  assert.match(spoken, /bp-img \(buildpacks build; builder gcr\.io\/buildpacks\/builder:v1\)/);
  assert.match(spoken, /bazel-img \(bazel build; target \/\/app:image\)/);
  assert.match(
    spoken,
    /A custom build command is summarized as its first program only; the full command is never read out\./,
  );

  const none = formatSkaffoldArtifacts(
    { configs: parseSkaffold('kind: Config\n') },
    'skaffold.yml',
  );
  assert.match(
    none,
    /^The skaffold config at skaffold\.yml declares no build artifacts\./,
  );
});

test('profiles format: activation summarized, hidden note, none', () => {
  const spoken = formatSkaffoldProfiles(fileData(), LABEL);
  assert.match(
    spoken,
    /^The skaffold config at skaffold\.yaml has 2 profiles: gcb, when env CI=true/,
  );
  assert.match(
    spoken,
    /Secret-looking env values are hidden; only the variable names are spoken\./,
  );

  const none = formatSkaffoldProfiles(
    { configs: parseSkaffold('kind: Config\n') },
    LABEL,
  );
  assert.match(none, /has no profiles\./);
});

test('malformed named unreadable, too-large refused, wrong kind noted', () => {
  assert.equal(parseSkaffold('build: [unclosed'), undefined);
  assert.equal(parseSkaffold('kind: "unclosed'), undefined);
  assert.equal(parseSkaffold('\tkind: tabbed'), undefined);
  assert.equal(parseSkaffold('- not\n- a\n- map'), undefined);
  // A malformed second document makes the file unreadable.
  assert.equal(
    parseSkaffold('kind: Config\n---\nbuild: [unclosed'),
    undefined,
  );

  const malformed = formatExplainSkaffold(
    { problem: 'malformed' },
    LABEL,
  );
  assert.match(
    malformed,
    /^skaffold\.yaml could not be read — it looks malformed, so I will not guess/,
  );
  assert.match(malformed, /skaffold was not run/);
  assert.match(
    formatSkaffoldArtifacts({ problem: 'malformed' }, LABEL),
    /could not be read — it looks malformed/,
  );
  assert.match(
    formatExplainSkaffold({ problem: 'too-large' }, LABEL),
    /^skaffold\.yaml is over one megabyte, so I refused to read it\./,
  );

  const wrongKind = formatExplainSkaffold(
    { configs: parseSkaffold('kind: Deployment\n') },
    LABEL,
  );
  assert.match(
    wrongKind,
    /Note: the kind is written as Deployment, not Config\./,
  );
});

test('no skaffold file and no workspace formats', () => {
  assert.match(
    formatNoSkaffold('src', 'en'),
    /^No skaffold\.yaml or skaffold\.yml file found beside the open file or in any folder up to the workspace root from src/,
  );
  assert.match(formatNoSkaffold('src', 'hi'), /कोई skaffold\.yaml/);
  assert.match(
    formatSkaffoldNoWorkspace('en'),
    /No workspace or file is open, so I cannot look for a skaffold config\./,
  );
  assert.match(formatSkaffoldNoWorkspace('hi'), /कोई workspace या file खुली नहीं है/);
});

test('hindi formats answer in devanagari', () => {
  const explain = formatExplainSkaffold(fileData(), LABEL, 'hi');
  assert.match(explain, /में 2 skaffold configs हैं।/);
  assert.match(explain, /नाम leeroy/);
  assert.match(explain, /2 artifacts build करता है:/);
  assert.match(explain, /पूरा command नहीं पढ़ा गया/);
  assert.match(explain, /value छिपाई गई है/);
  assert.match(explain, /skaffold नहीं चलाया गया/);
  assert.match(explain, /किसी cluster से संपर्क नहीं किया गया।/);

  const artifacts = formatSkaffoldArtifacts(fileData(), LABEL, 'hi');
  assert.match(artifacts, /5 artifacts build करता है:/);
  assert.match(artifacts, /पूरा command कभी नहीं पढ़ा जाता।/);

  const profiles = formatSkaffoldProfiles(fileData(), LABEL, 'hi');
  assert.match(profiles, /2 profiles हैं:/);
  assert.match(profiles, /Secret जैसी env values छिपाई गई हैं/);
});

test('phrases: english intents', () => {
  assert.deepEqual(parseVoiceCommand('explain this skaffold config'), {
    type: 'skaffoldExplain',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what artifacts does skaffold build'),
    { type: 'skaffoldArtifacts', language: 'en' },
  );
  assert.deepEqual(
    parseVoiceCommand('what profiles does this skaffold config have'),
    { type: 'skaffoldProfiles', language: 'en' },
  );
  assert.deepEqual(parseVoiceCommand('skaffold artifacts'), {
    type: 'skaffoldArtifacts',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list skaffold profiles'), {
    type: 'skaffoldProfiles',
    language: 'en',
  });
});

test('phrases: hindi and hinglish answer in hindi', () => {
  for (const phrase of [
    'skaffold config samjhao',
    'यह skaffold समझाओ',
    'skaffold samjhao',
    'इस skaffold config को समझाओ',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'skaffoldExplain',
      language: 'hi',
    });
  }
  assert.deepEqual(parseVoiceCommand('skaffold artifacts batao'), {
    type: 'skaffoldArtifacts',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('skaffold के artifacts बताओ'),
    { type: 'skaffoldArtifacts', language: 'hi' },
  );
  assert.deepEqual(parseVoiceCommand('skaffold profiles batao'), {
    type: 'skaffoldProfiles',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('इस skaffold config के profiles बताओ'),
    { type: 'skaffoldProfiles', language: 'hi' },
  );
});

test('phrases: negations refused as unknown', () => {
  for (const phrase of [
    'do not explain this skaffold config',
    "don't list skaffold profiles",
    'never explain this skaffold config',
    'skaffold config mat samjhao',
    'skaffold config मत समझाओ',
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
  assert.equal(
    parseVoiceCommand('explain this kustomization').type,
    'kustomizeExplain',
  );
  assert.notEqual(
    parseVoiceCommand('explain this file').type,
    'skaffoldExplain',
  );
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.notEqual(
    parseVoiceCommand('explain this skaffold config with ai').type,
    'skaffoldExplain',
  );
  assert.deepEqual(parseVoiceCommand('help with skaffold'), {
    type: 'help',
    topic: 'skaffold',
  });
  assert.deepEqual(parseVoiceCommand('help with skaffold config'), {
    type: 'help',
    topic: 'skaffold config',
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
  assert.match(flat, /Skaffold config reader by voice/);
});
