/**
 * Pulumi project reader tests — the pure focused-YAML scanner
 * (project name/runtime/backend host, declared config with
 * secret defaults hidden, stack config key names only with
 * `secure:` ciphertext scrubbed before parsing), spoken
 * formats in English and Hindi, malformed and too-large
 * honesty, phrase parsing with negations refused and
 * neighbours (terraform, explain this file, JSON keys,
 * with-ai) not hijacked, help lengths, and every stated
 * README command total matching package.json. Plain
 * node:test; the folder wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatExplainPulumiProject,
  formatListPulumiStacks,
  formatNoPulumiProject,
  formatPulumiConfig,
  isPulumiFileName,
  isSecretPulumiKey,
  parsePulumiProject,
  parsePulumiStack,
  pulumiBackendSource,
  pulumiStackNameFromFileName,
  scrubPulumiStackSecrets,
} from '../pulumiPure';
import type { PulumiProjectData } from '../pulumiPure';
import { formatHelp, resolveHelpTopic } from '../help';
import { parseVoiceCommand } from '../parser';

const PROJECT = [
  'name: my-app',
  'runtime:',
  '  name: nodejs',
  '  options:',
  '    packagemanager: pnpm',
  'description: A small web app on AWS.',
  'main: index.ts',
  'backend:',
  '  url: https://user:backend-pass@api.example.com/state?token=x',
  'config:',
  '  aws:region:',
  '    type: string',
  '    default: us-east-1',
  '  instanceCount:',
  '    type: integer',
  '    default: 3',
  '  dbPassword:',
  '    type: string',
  '    secret: true',
  '    default: hunter2',
  '  apiToken: tok-value',
  '  greeting:',
  '    type: string',
  '',
].join('\n');

const DEV_STACK = [
  'encryptionsalt: v1:salt-secret',
  'config:',
  '  aws:region: eu-west-1',
  '  my-app:dbPassword:',
  '    secure: v1:ciphertext-secret',
  '  my-app:apiToken: plain-token-value',
  '',
].join('\n');

const PROD_STACK = [
  'config:',
  '  aws:region: us-west-2',
  '',
].join('\n');

function data(): PulumiProjectData {
  const project = parsePulumiProject(PROJECT);
  assert.ok(project);
  const dev = parsePulumiStack(DEV_STACK, 'Pulumi.dev.yaml');
  const prod = parsePulumiStack(PROD_STACK, 'Pulumi.prod.yaml');
  assert.ok(dev && prod);
  return { project, stacks: [dev, prod], stacksOverCap: 0 };
}

test('file names: project, stacks, others', () => {
  assert.equal(pulumiStackNameFromFileName('Pulumi.dev.yaml'), 'dev');
  assert.equal(pulumiStackNameFromFileName('Pulumi.yaml'), undefined);
  assert.equal(pulumiStackNameFromFileName('pulumi.dev.yaml'), undefined);
  assert.equal(pulumiStackNameFromFileName('Pulumi.dev.yml'), undefined);
  assert.ok(isPulumiFileName('Pulumi.yaml'));
  assert.ok(isPulumiFileName('Pulumi.prod.yaml'));
  assert.ok(!isPulumiFileName('index.ts'));
});

test('project: name, runtime, backend host only, config declared', () => {
  const project = parsePulumiProject(PROJECT);
  assert.ok(project);
  assert.equal(project.name, 'my-app');
  assert.equal(project.runtime, 'nodejs');
  assert.equal(project.packageManager, 'pnpm');
  assert.equal(project.main, 'index.ts');
  assert.equal(project.backendHost, 'api.example.com');
  assert.equal(project.config.length, 5);
  const region = project.config.find((c) => c.key === 'aws:region');
  assert.deepEqual(
    [region?.type, region?.hasDefault, region?.defaultValue],
    ['string', true, 'us-east-1'],
  );
  const greeting = project.config.find((c) => c.key === 'greeting');
  assert.equal(greeting?.hasDefault, false);
});

test('project: secret-marked and secret-looking defaults never enter the model', () => {
  const project = parsePulumiProject(PROJECT);
  assert.ok(project);
  const password = project.config.find((c) => c.key === 'dbPassword');
  assert.equal(password?.secret, true);
  assert.equal(password?.defaultValue, undefined);
  const token = project.config.find((c) => c.key === 'apiToken');
  assert.equal(token?.secretLooking, true);
  assert.equal(token?.defaultValue, undefined);
  const spoken = formatExplainPulumiProject(data(), 'infra');
  assert.doesNotMatch(spoken, /hunter2|tok-value|backend-pass/);
  assert.match(spoken, /dbPassword \(type string, marked secret, default hidden\)/);
  assert.match(spoken, /apiToken \(named like a secret, default hidden\)/);
});

test('secret-looking key detection', () => {
  assert.ok(isSecretPulumiKey('my-app:dbPassword'));
  assert.ok(isSecretPulumiKey('tlsKey'));
  assert.ok(isSecretPulumiKey('aws:secretAccessKey'));
  assert.ok(!isSecretPulumiKey('aws:region'));
  assert.ok(!isSecretPulumiKey('monkey'));
  assert.ok(!isSecretPulumiKey('author'));
});

test('backend: host only, local path unnamed, unreadable honest', () => {
  assert.deepEqual(pulumiBackendSource('s3://my-bucket/state'), {
    backendHost: 'my-bucket',
  });
  assert.deepEqual(pulumiBackendSource('file:///home/me/state'), {
    backendLocal: true,
  });
  assert.deepEqual(pulumiBackendSource('./local-state'), {
    backendLocal: true,
  });
  assert.deepEqual(pulumiBackendSource('not a url'), {
    backendUnreadable: true,
  });
  const local = parsePulumiProject(
    'name: x\nruntime: python\nbackend:\n  url: file:///secret/path\n',
  );
  assert.ok(local);
  const spoken = formatExplainPulumiProject(
    { project: local, stacks: [], stacksOverCap: 0 },
    'app',
  );
  assert.match(spoken, /local file backend is set; its path was not read out/);
  assert.doesNotMatch(spoken, /secret\/path/);
  const none = parsePulumiProject('name: x\nruntime: go\n');
  assert.ok(none);
  assert.match(
    formatExplainPulumiProject(
      { project: none, stacks: [], stacksOverCap: 0 },
      'app',
    ),
    /No backend is declared in Pulumi\.yaml\./,
  );
});

test('stacks: key names only, secure ciphertext scrubbed before parsing', () => {
  const scrubbed = scrubPulumiStackSecrets(DEV_STACK);
  assert.doesNotMatch(scrubbed, /ciphertext-secret|salt-secret/);
  const dev = parsePulumiStack(DEV_STACK, 'Pulumi.dev.yaml');
  assert.ok(dev);
  assert.deepEqual(dev.configKeys, [
    'aws:region',
    'my-app:dbPassword',
    'my-app:apiToken',
  ]);
  assert.deepEqual(dev.secretKeys, ['my-app:dbPassword']);
  const spoken = formatListPulumiStacks(data(), 'infra');
  assert.match(spoken, /^2 Pulumi stacks in infra: dev \(3 config keys, 1 secret\), prod \(1 config key\)\./);
  assert.doesNotMatch(
    spoken,
    /ciphertext-secret|salt-secret|plain-token-value|eu-west-1/,
  );
});

test('explain: facts, stacks, program not evaluated, read-only', () => {
  const spoken = formatExplainPulumiProject(data(), 'infra');
  assert.match(
    spoken,
    /^Pulumi project my-app in infra: runtime nodejs, package manager pnpm, entry point index\.ts\./,
  );
  assert.match(spoken, /Description: "A small web app on AWS\."/);
  assert.match(spoken, /Backend host is api\.example\.com/);
  assert.match(spoken, /declares 5 config keys:/);
  assert.match(spoken, /aws:region \(type string, default us-east-1\)/);
  assert.match(spoken, /2 Pulumi stacks in infra:/);
  assert.match(spoken, /program code .* was not evaluated/);
  assert.match(spoken, /resources it creates are not inventoried/);
  assert.match(spoken, /pulumi was not run and no backend was contacted/);
});

test('config: required first, defaults, secret-marked named', () => {
  const spoken = formatPulumiConfig(data(), 'infra');
  assert.match(spoken, /^This Pulumi project declares 5 config keys\./);
  assert.match(
    spoken,
    /Required, with no default: greeting \(type string, required, no default\)\./,
  );
  assert.match(spoken, /With defaults: aws:region/);
  assert.match(spoken, /instanceCount \(type integer, default 3\)/);
  assert.match(spoken, /dbPassword \(type string, marked secret/);
  assert.doesNotMatch(spoken, /hunter2|tok-value/);
  const empty = parsePulumiProject('name: x\nruntime: yaml\n');
  assert.ok(empty);
  assert.match(
    formatPulumiConfig(
      { project: empty, stacks: [], stacksOverCap: 0 },
      'app',
    ),
    /declares no config keys/,
  );
});

test('malformed YAML is unreadable, never guessed', () => {
  assert.equal(parsePulumiProject('name: [unclosed\n'), undefined);
  assert.equal(parsePulumiProject('- just\n- a\n- list\n'), undefined);
  assert.equal(
    parsePulumiStack('config:\n\taws:region: x\n', 'Pulumi.dev.yaml'),
    undefined,
  );
  const spoken = formatExplainPulumiProject(
    { projectProblem: 'malformed', stacks: [], stacksOverCap: 0 },
    'infra',
  );
  assert.match(spoken, /Pulumi\.yaml in infra could not be read — it looks malformed/);
  const stackSpoken = formatListPulumiStacks(
    {
      project: parsePulumiProject(PROJECT),
      stacks: [
        {
          name: 'dev',
          fileName: 'Pulumi.dev.yaml',
          configKeys: [],
          secretKeys: [],
          problem: 'malformed',
        },
      ],
      stacksOverCap: 0,
    },
    'infra',
  );
  assert.match(stackSpoken, /dev \(Pulumi\.dev\.yaml could not be read/);
});

test('too-large and over-cap are refused honestly, stacks capped', () => {
  const spoken = formatExplainPulumiProject(
    { projectProblem: 'too-large', stacks: [], stacksOverCap: 0 },
    'infra',
  );
  assert.match(spoken, /over one megabyte, so I refused to read it/);
  const many: PulumiProjectData = {
    project: parsePulumiProject(PROJECT),
    stacks: Array.from({ length: 25 }, (_, i) => ({
      name: `s${i}`,
      fileName: `Pulumi.s${i}.yaml`,
      configKeys: [],
      secretKeys: [],
    })),
    stacksOverCap: 3,
  };
  const list = formatListPulumiStacks(many, 'infra');
  assert.match(list, /^28 Pulumi stacks in infra:/);
  assert.match(list, /and 5 more/);
  assert.match(list, /3 more stack files were beyond the read cap/);
  assert.match(
    formatListPulumiStacks(
      { project: parsePulumiProject(PROJECT), stacks: [], stacksOverCap: 0 },
      'infra',
    ),
    /No stack files \(Pulumi\.<stack>\.yaml\) were found/,
  );
});

test('description is capped', () => {
  const project = parsePulumiProject(
    `name: x\nruntime: go\ndescription: ${'word '.repeat(80)}\n`,
  );
  assert.ok(project?.description);
  assert.ok(project.description.length <= 200);
});

test('hindi formats answer in Devanagari', () => {
  const explain = formatExplainPulumiProject(data(), 'infra', 'hi');
  assert.match(explain, /Pulumi project my-app/);
  assert.match(explain, /runtime nodejs/);
  assert.match(explain, /pulumi नहीं चलाया गया/);
  assert.match(explain, /resources यहाँ नहीं गिने गए/);
  assert.doesNotMatch(explain, /hunter2|ciphertext-secret/);
  assert.match(formatListPulumiStacks(data(), 'infra', 'hi'), /Pulumi stacks मिले/);
  assert.match(formatPulumiConfig(data(), 'infra', 'hi'), /config keys घोषित हैं/);
  assert.match(formatNoPulumiProject('src', 'hi'), /कोई Pulumi project नहीं मिला/);
});

test('phrases: english intents', () => {
  assert.deepEqual(parseVoiceCommand('explain this pulumi project'), {
    type: 'pulumiExplain',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does this pulumi project do'), {
    type: 'pulumiExplain',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list pulumi stacks'), {
    type: 'pulumiListStacks',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what config does this pulumi project need'),
    { type: 'pulumiConfig', language: 'en' },
  );
});

test('phrases: hindi and hinglish answer in hindi', () => {
  for (const phrase of [
    'pulumi project samjhao',
    'pulumi samjhao',
    'यह pulumi समझाओ',
    'यह pulumi project समझाओ',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'pulumiExplain',
      language: 'hi',
    });
  }
  assert.deepEqual(parseVoiceCommand('pulumi stacks batao'), {
    type: 'pulumiListStacks',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('pulumi config batao'), {
    type: 'pulumiConfig',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('pulumi को कौन सी config चाहिए'), {
    type: 'pulumiConfig',
    language: 'hi',
  });
});

test('phrases: negations refused as unknown', () => {
  for (const phrase of [
    'do not explain this pulumi project',
    "don't list pulumi stacks",
    'pulumi project mat samjhao',
    'pulumi stacks mat batao',
    'pulumi मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('phrases: neighbours are not hijacked', () => {
  assert.equal(parseVoiceCommand('explain this terraform').type, 'terraformExplain');
  assert.equal(
    parseVoiceCommand('list terraform resources').type,
    'terraformListResources',
  );
  assert.equal(
    parseVoiceCommand('what variables does this terraform need').type,
    'terraformVariables',
  );
  assert.notEqual(parseVoiceCommand('explain this file').type, 'pulumiExplain');
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.notEqual(
    parseVoiceCommand('explain this pulumi project with ai').type,
    'pulumiExplain',
  );
  assert.notEqual(parseVoiceCommand('list stacks').type, 'pulumiListStacks');
  assert.deepEqual(parseVoiceCommand('help with pulumi'), {
    type: 'help',
    topic: 'pulumi',
  });
  assert.deepEqual(parseVoiceCommand('help with stacks'), {
    type: 'help',
    topic: 'stacks',
  });
});

test('help: pulumi and stacks aliases reach packages, lengths hold', () => {
  assert.equal(resolveHelpTopic('pulumi')?.id, 'packages');
  assert.equal(resolveHelpTopic('stacks')?.id, 'packages');
  assert.ok(formatHelp().length < 500, `overview is ${formatHelp().length}`);
  assert.ok(
    formatHelp('packages').length < 500,
    `packages is ${formatHelp('packages').length}`,
  );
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
  assert.match(flat, /Pulumi project reader by voice/);
});
