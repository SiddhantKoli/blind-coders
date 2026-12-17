/**
 * GitHub Actions workflow reader tests — parsing (quoted 'on',
 * flow lists, matrix axes/include, reusable-workflow jobs, schedule
 * crons), spoken explain/jobs/triggers in English and Hindi,
 * secrets and env values never spoken (names only, run commands
 * never read), malformed and non-workflow YAML refused, and phrase
 * parsing with negations refused and neighbours (explain this
 * cron, what keys are here, project summary) not hijacked. Plain
 * node:test; the editor wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatWorkflowExplain,
  formatWorkflowJobs,
  formatWorkflowMalformed,
  formatWorkflowNotWorkflow,
  formatWorkflowTriggers,
  isWorkflowFilePath,
  isYamlFileName,
  parseWorkflow,
} from '../actionsPure';
import type { WorkflowInfo } from '../actionsPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp, resolveHelpTopic } from '../help';

const CI = [
  'name: CI',
  "'on':",
  '  push:',
  "    branches: [main, 'release/*']",
  '  pull_request:',
  '    types: [opened, synchronize]',
  '  schedule:',
  "    - cron: '0 9 * * 1-5'",
  '  workflow_dispatch:',
  '    inputs:',
  '      version:',
  '        type: string',
  'permissions:',
  '  contents: read',
  '  issues: write',
  'env:',
  '  NODE_ENV: production-secret-value',
  '  TOKEN: ${{ secrets.MY_TOKEN }}',
  'jobs:',
  '  build:',
  '    name: Build it',
  '    runs-on: ubuntu-latest',
  '    strategy:',
  '      matrix:',
  '        node: [18, 20]',
  '        os: [ubuntu-latest, windows-latest]',
  '    env:',
  '      CI_FLAG: hidden-value',
  '    steps:',
  '      - uses: actions/checkout@v4',
  '      - name: Install',
  '        run: npm ci --token=inline-secret',
  '      - run: echo ${{ secrets.OTHER_SECRET }}',
  '  deploy:',
  '    needs: [build]',
  '    uses: ./.github/workflows/reuse.yml',
  '    secrets: inherit',
  '',
].join('\n');

function infoOf(text: string): WorkflowInfo {
  const parsed = parseWorkflow(text);
  assert.ok(parsed.ok, parsed.ok ? '' : parsed.error);
  return parsed.info;
}

test('parse: quoted on, flow lists, triggers, jobs, matrix, reusable', () => {
  const info = infoOf(CI);
  assert.equal(info.name, 'CI');
  assert.deepEqual(
    info.triggers.map((trigger) => trigger.event),
    ['push', 'pull_request', 'schedule', 'workflow_dispatch'],
  );
  assert.deepEqual(info.triggers[0].branches, ['main', 'release/*']);
  assert.deepEqual(info.triggers[1].types, ['opened', 'synchronize']);
  assert.deepEqual(info.triggers[2].crons, ['0 9 * * 1-5']);
  assert.deepEqual(info.triggers[3].inputs, ['version']);
  assert.equal(info.permissions, 'contents read, issues write');
  assert.equal(info.jobs.length, 2);
  const [build, deploy] = info.jobs;
  assert.equal(build.name, 'Build it');
  assert.deepEqual(build.runsOn, ['ubuntu-latest']);
  assert.equal(build.stepCount, 3);
  assert.deepEqual(build.stepNames, ['uses actions/checkout@v4', 'Install']);
  assert.equal(build.unnamedSteps, 1);
  assert.equal(build.matrix?.combinations, 4);
  assert.deepEqual(
    build.matrix?.axes.map((axis) => axis.name),
    ['node', 'os'],
  );
  assert.deepEqual(deploy.needs, ['build']);
  assert.equal(deploy.uses, './.github/workflows/reuse.yml');
  assert.equal(info.secretsInherit, true);
});

test('parse: scalar and flow on, scalar needs, runs-on list, true key', () => {
  const flow = infoOf(
    [
      'on: [push, pull_request]',
      'jobs:',
      '  a:',
      '    runs-on: [self-hosted, linux]',
      '    needs: build',
      '    steps:',
      '      - run: make',
      '',
    ].join('\n'),
  );
  assert.deepEqual(
    flow.triggers.map((trigger) => trigger.event),
    ['push', 'pull_request'],
  );
  assert.deepEqual(flow.jobs[0].runsOn, ['self-hosted', 'linux']);
  assert.deepEqual(flow.jobs[0].needs, ['build']);

  const scalar = infoOf('on: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n');
  assert.equal(scalar.triggers[0].event, 'push');
  assert.equal(scalar.name, undefined);

  // YAML 1.1 parsers read unquoted on as boolean true; accept it.
  const trueKey = infoOf(
    'true:\n  push:\njobs:\n  a:\n    runs-on: ubuntu-latest\n',
  );
  assert.equal(trueKey.triggers[0].event, 'push');
});

test('parse: matrix include/exclude and include-only matrix', () => {
  const info = infoOf(
    [
      'on: push',
      'jobs:',
      '  a:',
      '    runs-on: ubuntu-latest',
      '    strategy:',
      '      matrix:',
      '        node: [18, 20]',
      '        include:',
      '          - node: 22',
      '            experimental: true',
      '        exclude:',
      '          - node: 18',
      '    steps:',
      '      - run: make',
      '  b:',
      '    runs-on: ubuntu-latest',
      '    strategy:',
      '      matrix:',
      '        include:',
      '          - os: ubuntu-latest',
      '          - os: windows-latest',
      '    steps:',
      '      - run: make',
      '',
    ].join('\n'),
  );
  assert.equal(info.jobs[0].matrix?.combinations, 2);
  assert.equal(info.jobs[0].matrix?.includeCount, 1);
  assert.equal(info.jobs[0].matrix?.excludeCount, 1);
  assert.equal(info.jobs[1].matrix?.axes.length, 0);
  assert.match(
    formatWorkflowExplain(info),
    /matrix defined by 2 include entries/,
  );
});

test('explain: name, triggers with cron, jobs, permissions, names only', () => {
  const spoken = formatWorkflowExplain(infoOf(CI));
  assert.match(spoken, /^Workflow "CI"\./);
  assert.match(spoken, /on push to branches main and release\/\*/);
  assert.match(spoken, /on pull request \(types: opened and synchronize\)/);
  assert.match(spoken, /manually, from workflow dispatch, with inputs version/);
  // Schedule cron explained by cronPure, UTC warning included.
  assert.match(spoken, /Cron "0 9 \* \* 1-5": runs at 9:00 AM/);
  assert.match(spoken, /In GitHub Actions this time is UTC/);
  assert.match(spoken, /It has 2 jobs\./);
  assert.match(
    spoken,
    /Job build \("Build it"\), runs on ubuntu-latest, matrix over node \(18 and 20\), os \(ubuntu-latest and windows-latest\): 4 combinations, 3 steps:/,
  );
  assert.match(spoken, /uses actions\/checkout@v4 and Install, plus 1 unnamed run step/);
  assert.match(
    spoken,
    /Job deploy, calls the reusable workflow \.\/\.github\/workflows\/reuse\.yml, needs build first/,
  );
  assert.match(spoken, /Permissions: contents read, issues write\./);
  assert.match(
    spoken,
    /Environment variables set, names only: NODE_ENV, TOKEN and CI_FLAG\./,
  );
  assert.match(
    spoken,
    /Secrets referenced, names only: MY_TOKEN and OTHER_SECRET, and one job inherits all secrets\./,
  );
  // Values and run commands are never spoken.
  assert.doesNotMatch(spoken, /production-secret-value/);
  assert.doesNotMatch(spoken, /hidden-value/);
  assert.doesNotMatch(spoken, /inline-secret/);
  assert.doesNotMatch(spoken, /npm ci/);
});

test('jobs and triggers answers are narrower than explain', () => {
  const info = infoOf(CI);
  const jobs = formatWorkflowJobs(info);
  assert.match(jobs, /^This workflow has 2 jobs\./);
  assert.match(jobs, /Job build \("Build it"\), runs on ubuntu-latest/);
  assert.match(jobs, /3 steps\./);
  assert.doesNotMatch(jobs, /Permissions:/);
  const triggers = formatWorkflowTriggers(info);
  assert.match(triggers, /^This workflow runs on push/);
  assert.match(triggers, /Cron "0 9 \* \* 1-5"/);
  assert.doesNotMatch(triggers, /Job build/);
});

test('caps: many jobs, step names, env and secret names are counted', () => {
  const jobs = Array.from({ length: 13 }, (_, i) =>
    [
      `  job${i}:`,
      '    runs-on: ubuntu-latest',
      '    steps:',
      ...Array.from({ length: 9 }, (_, s) => `      - name: Step ${s}`),
    ].join('\n'),
  ).join('\n');
  const info = infoOf(`on: push\njobs:\n${jobs}\n`);
  const spoken = formatWorkflowExplain(info);
  assert.match(spoken, /It has 13 jobs\./);
  assert.match(spoken, /And 3 more jobs\./);
  assert.match(spoken, /Step 0, Step 1, Step 2, Step 3, Step 4, Step 5, and 3 more/);
  assert.doesNotMatch(spoken, /Job job12/);
});

test('secrets: bracket form and reusable-call keys, names only', () => {
  const info = infoOf(
    [
      'on:',
      '  workflow_call:',
      '    secrets:',
      '      CALLEE_TOKEN:',
      '        required: true',
      'jobs:',
      '  call:',
      '    uses: ./.github/workflows/reuse.yml',
      '    secrets:',
      '      PASSED: ${{ secrets[\'BRACKET_SECRET\'] }}',
      '',
    ].join('\n'),
  );
  assert.ok(info.secretNames.includes('CALLEE_TOKEN'));
  assert.ok(info.secretNames.includes('PASSED'));
  assert.ok(info.secretNames.includes('BRACKET_SECRET'));
  assert.match(
    formatWorkflowTriggers(info),
    /when another workflow calls it \(reusable\)/,
  );
});

test('refusals: not a workflow, malformed YAML with line, bad jobs', () => {
  const compose = parseWorkflow(
    'services:\n  web:\n    image: nginx\n',
  );
  assert.ok(!compose.ok && compose.kind === 'not-workflow');
  const noJobs = parseWorkflow('on: push\nname: Nope\n');
  assert.ok(!noJobs.ok && noJobs.kind === 'not-workflow');
  const malformed = parseWorkflow('on: [push\njobs:\n  a: [1,\n');
  assert.ok(!malformed.ok && malformed.kind === 'malformed');
  assert.equal(malformed.line, 0);
  assert.match(
    formatWorkflowMalformed('ci.yml', malformed),
    /YAML in ci\.yml is not valid at line 1/,
  );
  const tabbed = parseWorkflow('on:\n\tpush:\njobs:\n  a:\n    runs-on: x\n');
  assert.ok(!tabbed.ok && tabbed.kind === 'malformed');
  const badJob = parseWorkflow('on: push\njobs:\n  a: just-a-string\n');
  assert.ok(!badJob.ok && badJob.kind === 'malformed');
  assert.match(
    formatWorkflowNotWorkflow('docker-compose.yml'),
    /docker-compose\.yml does not look like a GitHub Actions workflow/,
  );
  assert.match(
    formatWorkflowNotWorkflow('ci.yml', 'en', true),
    /in the workflows folder/,
  );
});

test('paths: workflow dir detection, either slash style', () => {
  assert.ok(isWorkflowFilePath('/repo/.github/workflows/ci.yml'));
  assert.ok(isWorkflowFilePath('C:\\repo\\.github\\workflows\\ci.yaml'));
  assert.ok(!isWorkflowFilePath('/repo/.github/workflows/nested/ci.yml'));
  assert.ok(!isWorkflowFilePath('/repo/workflows/ci.yml'));
  assert.ok(isYamlFileName('ci.YAML'));
  assert.ok(!isYamlFileName('ci.json'));
});

test('hindi answers: explain, jobs, triggers in Hindi', () => {
  const info = infoOf(CI);
  const explain = formatWorkflowExplain(info, 'hi');
  assert.match(explain, /^Workflow "CI"।/);
  assert.match(explain, /यह workflow चलता है/);
  assert.match(explain, /push पर branches पर main और release\/\*/);
  assert.match(explain, /इसमें 2 jobs हैं।/);
  assert.match(explain, /job build \("Build it"\), ubuntu-latest पर चलता है/);
  assert.match(explain, /Secrets का ज़िक्र है, सिर्फ़ नाम: MY_TOKEN/);
  assert.doesNotMatch(explain, /production-secret-value|inline-secret/);
  assert.match(formatWorkflowJobs(info, 'hi'), /^इस workflow में 2 jobs हैं।/);
  assert.match(
    formatWorkflowTriggers(info, 'hi'),
    /^यह workflow चलता है:.*schedule पर/,
  );
});

test('phrases: english and hindi intents', () => {
  const cases: Array<[string, string, string]> = [
    ['explain this workflow', 'explainWorkflow', 'en'],
    ['what does this workflow do', 'explainWorkflow', 'en'],
    ['explain this github actions workflow', 'explainWorkflow', 'en'],
    ['what jobs are in this workflow', 'workflowJobs', 'en'],
    ['list workflow jobs', 'workflowJobs', 'en'],
    ['when does this workflow run', 'workflowTriggers', 'en'],
    ['what triggers this workflow', 'workflowTriggers', 'en'],
    ['workflow samjhao', 'explainWorkflow', 'hi'],
    ['is workflow mein kaun se jobs hain', 'workflowJobs', 'hi'],
    ['workflow ke jobs batao', 'workflowJobs', 'hi'],
    ['yeh workflow kab chalta hai', 'workflowTriggers', 'hi'],
    ['workflow kab chalega', 'workflowTriggers', 'hi'],
    ['वर्कफ़्लो समझाओ', 'explainWorkflow', 'hi'],
  ];
  for (const [phrase, type, language] of cases) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type, language },
      phrase,
    );
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this workflow',
    "don't explain this workflow",
    'never explain this workflow',
    'workflow mat samjhao',
    'explain this workflow with ai',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.equal(parseVoiceCommand('explain this cron').type, 'explainCron');
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.equal(
    parseVoiceCommand('project summary').type,
    'workspaceSummary',
  );
  assert.deepEqual(parseVoiceCommand('help with workflow'), {
    type: 'help',
    topic: 'workflow',
  });
  assert.equal(resolveHelpTopic('workflow')?.id, 'git');
  assert.equal(resolveHelpTopic('github actions')?.id, 'git');
  const gitHelp = formatHelp('workflow');
  assert.match(gitHelp, /explain this workflow/);
  assert.match(gitHelp, /when does this workflow run/);
  assert.ok(gitHelp.length < 500, `git help is ${gitHelp.length} chars`);
  assert.ok(formatHelp().length < 500, 'overview stays one utterance');
});
