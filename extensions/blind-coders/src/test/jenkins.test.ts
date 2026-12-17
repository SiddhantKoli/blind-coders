/**
 * Jenkinsfile reader tests — declarative versus scripted
 * named, agent label/docker/dockerfile/kubernetes/any/none,
 * stages in order with parallel branches, nested stages,
 * matrix axes, when facts and fail fast, environment names
 * only with credential-bound names noted, parameters with
 * type and non-password defaults (a password default never
 * in any output), cron/upstream/githubPush triggers, tools,
 * options, post conditions, shared libraries, and one
 * stage's steps summarized (sh/bat/powershell as a command
 * count plus first programs, echo capped, junit/
 * archiveArtifacts/stash named, withCredentials as a binding
 * with variable names and credential IDs, script blocks
 * counted) with environment values, inline tokens and full
 * scripts never spoken. Malformed files warn by line. Plus
 * phrase parsing with negations refused and neighbours not
 * hijacked — "explain this pipeline" and "what does the
 * build job do" stay the GitLab CI reader, "list azure
 * stages" stays Azure — help lengths, and every stated
 * README command total matching package.json. Plain
 * node:test; editor wiring (discovery walking up) is covered
 * in simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatJenkinsExplain,
  formatJenkinsNoFile,
  formatJenkinsStage,
  formatJenkinsStages,
  formatJenkinsTooLarge,
  isJenkinsfileName,
  parseJenkinsfile,
} from '../jenkinsPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const PIPELINE = [
  "@Library('my-lib@v1.2') _",
  'pipeline {',
  "  agent { docker { image 'node:20-alpine'; args '-v /secret:/secret' } }",
  '  environment {',
  "    APP = 'demo'",
  "    TOKEN = credentials('tok-id')",
  "    SECRET = 'env-secret-value'",
  '  }',
  '  parameters {',
  "    string(name: 'TAG', defaultValue: 'latest')",
  "    choice(name: 'ENV', choices: ['staging', 'prod'])",
  "    booleanParam(name: 'DEPLOY', defaultValue: true)",
  "    password(name: 'PW', defaultValue: 'pw-secret-default')",
  '  }',
  '  triggers {',
  "    cron('H 2 * * *')",
  "    upstream(upstreamProjects: 'lib-a,lib-b')",
  '    githubPush()',
  '  }',
  "  tools { maven 'Maven 3.9'; jdk 'JDK17' }",
  "  options { timeout(time: 1, unit: 'HOURS'); disableConcurrentBuilds() }",
  '  stages {',
  "    stage('Build') {",
  '      steps {',
  '        checkout scm',
  "        sh 'make build'",
  '        sh label: \'Test\', script: """',
  '          npm ci',
  '          TOKEN=inline-secret npm test -- --token hunter2',
  '        """',
  "        echo 'building ${env.BUILD_NUMBER} now'",
  '      }',
  '    }',
  "    stage('Checks') {",
  '      failFast true',
  '      parallel {',
  "        stage('Unit') { steps { sh 'npm run unit' } }",
  "        stage('Lint') { when { branch 'main' } steps { sh 'npm run lint' } }",
  '      }',
  '    }',
  "    stage('Deploy') {",
  "      when { branch 'main'; environment name: 'DEPLOY_OK', value: 'yes' }",
  "      agent { label 'prod' }",
  '      steps {',
  "        withCredentials([string(credentialsId: 'deploy-token', variable: 'DEPLOY_TOKEN')]) {",
  "          sh 'deploy.sh'",
  '        }',
  "        junit 'reports/*.xml'",
  "        archiveArtifacts artifacts: 'dist/**'",
  "        stash name: 'app'",
  '      }',
  "      post { failure { echo 'deploy failed' } }",
  '    }',
  '  }',
  "  post { always { cleanWs() } success { echo 'ok' } }",
  '}',
].join('\n');

function assertNoSecrets(spoken: string): void {
  for (const secret of [
    'env-secret-value',
    'pw-secret-default',
    'inline-secret',
    'hunter2',
    '/secret:/secret',
    'npm test -- --token',
  ]) {
    assert.doesNotMatch(spoken, new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), secret);
  }
}

test('explain: declarative shape, agent, stages, names only, parameters', () => {
  const spoken = formatJenkinsExplain(PIPELINE);
  assert.match(spoken, /^This is Jenkinsfile, a declarative Jenkins pipeline\./);
  assert.match(spoken, /Shared libraries: my-lib version v1\.2\./);
  assert.match(spoken, /The agent is docker image node:20-alpine\./);
  assert.match(
    spoken,
    /It has 3 stages, in order: Build, Checks \(2 parallel branches\) and Deploy\./,
  );
  assert.match(
    spoken,
    /Environment variables, names only: APP, TOKEN and SECRET\. I never read environment values\./,
  );
  assert.match(spoken, /TOKEN is bound from the credential store\./);
  assert.match(spoken, /TAG \(string, default latest\)/);
  assert.match(spoken, /ENV \(choice, default staging, choices: staging and prod\)/);
  assert.match(spoken, /DEPLOY \(boolean, default true\)/);
  assert.match(spoken, /PW \(password, default never read\)/);
  assert.match(
    spoken,
    /Triggers: cron 'H 2 \* \* \*', upstream projects lib-a,lib-b and github push\./,
  );
  assert.match(spoken, /Tools: maven Maven 3\.9 and jdk JDK17\./);
  assert.match(spoken, /Options: timeout 1 hours and disable concurrent builds\./);
  assert.match(spoken, /Post conditions: always and success\./);
  assert.match(spoken, /I did not run Jenkins; this is read-only and offline\.$/);
  assertNoSecrets(spoken);
});

test('explain: agent variants, absent triggers and post said plainly', () => {
  const any = formatJenkinsExplain(
    "pipeline { agent any stages { stage('A') { steps { echo 'x' } } } }",
  );
  assert.match(any, /The agent is any agent\./);
  assert.match(any, /No triggers are written\./);
  assert.match(any, /No post block is written\./);

  const none = formatJenkinsExplain(
    "pipeline { agent none stages { stage('A') { agent { label 'linux' } steps { echo 'x' } } } }",
  );
  assert.match(none, /The agent is no agent \(none\)\./);

  const dockerfile = formatJenkinsExplain(
    "pipeline { agent { dockerfile true } stages { stage('A') { steps { echo 'x' } } } }",
  );
  assert.match(dockerfile, /The agent is a dockerfile agent\./);

  const kubernetes = formatJenkinsExplain(
    "pipeline { agent { kubernetes { yaml 'secret-yaml' } } stages { stage('A') { steps { echo 'x' } } } }",
  );
  assert.match(kubernetes, /The agent is a kubernetes agent\./);
  assert.doesNotMatch(kubernetes, /secret-yaml/);
});

test('explain: scripted node, parallel closure stages, properties noted', () => {
  const scripted = [
    "properties([parameters([string(name: 'TAG')])])",
    "node('linux') {",
    "  stage('Build') { sh 'make'; echo 'done' }",
    "  parallel linux: { stage('Test Linux') { sh 'make test' } },",
    "           windows: { stage('Test Win') { bat 'build.bat' } }",
    '}',
  ].join('\n');
  const spoken = formatJenkinsExplain(scripted);
  assert.match(
    spoken,
    /a scripted Jenkins pipeline \(a node block, not a declarative pipeline\)/,
  );
  assert.match(spoken, /The agent is label linux\./);
  assert.match(spoken, /3 stages, in order: Build, Test Linux and Test Win\./);
  assert.match(spoken, /properties\(\.\.\.\)/);
  assert.doesNotMatch(spoken, /No triggers are written/);

  const markers = [
    'node {',
    "  stage 'Build'",
    "  sh 'make'",
    "  stage 'Test'",
    "  sh 'make test'",
    '}',
  ].join('\n');
  const info = parseJenkinsfile(markers);
  assert.equal(info.kind, 'scripted');
  assert.deepEqual(
    info.stages.map((stage) => stage.name),
    ['Build', 'Test'],
  );
  assert.match(formatJenkinsStage(markers, 'build'), /starting with: make/);
});

test('explain: unknown file and malformed warning by line', () => {
  const unknown = formatJenkinsExplain('def call() { echo "hi" }');
  assert.match(unknown, /does not look like a Jenkins pipeline/);
  assert.match(unknown, /I did not run Jenkins/);

  const malformed = formatJenkinsExplain(
    ["pipeline {", "  agent any", "  stages { stage('A') { steps { sh 'x' } }"].join('\n'),
  );
  assert.match(malformed, /Warning: the braces or strings look unbalanced \(line 1/);
  assert.match(malformed, /may be incomplete/);

  const unterminated = formatJenkinsExplain("pipeline { agent any /* oops");
  assert.match(unterminated, /Warning:/);
});

test('list: order, when facts, parallel branches, fail fast, agent', () => {
  const spoken = formatJenkinsStages(PIPELINE);
  assert.match(spoken, /This Jenkins pipeline has 3 stages, in order\./);
  assert.match(spoken, /Stage 1, Build\./);
  assert.match(
    spoken,
    /Stage 2, Checks; 2 parallel branches: Unit and Lint; fail fast is on\./,
  );
  assert.match(
    spoken,
    /Stage 3, Deploy; runs only when: branch main and environment DEPLOY_OK; agent label prod\./,
  );
  assertNoSecrets(spoken);
});

test('list: long stage lists are capped with the rest counted', () => {
  const stages = Array.from(
    { length: 15 },
    (_, index) => `stage('S${index + 1}') { steps { echo 'x' } }`,
  ).join('\n');
  const spoken = formatJenkinsStages(
    `pipeline { agent any stages { ${stages} } }`,
  );
  assert.match(spoken, /has 15 stages, in order\./);
  assert.match(spoken, /Stage 12, S12\./);
  assert.doesNotMatch(spoken, /Stage 13/);
  assert.match(spoken, /And 3 more stages are not listed\./);
});

test('stage: steps summarized, scripts and secrets never spoken', () => {
  const build = formatJenkinsStage(PIPELINE, 'build');
  assert.match(build, /Stage Build in Jenkinsfile\./);
  assert.match(build, /checks out the pipeline's own source code \(checkout scm\)/);
  assert.match(build, /a shell step with 1 command, starting with: make/);
  assert.match(build, /'Test' \(a shell step with 2 commands, starting with: npm and npm\)/);
  assert.match(build, /echo 'building \(variable\) now'/);
  assert.match(build, /I never read full shell scripts aloud\./);
  assertNoSecrets(build);

  const deploy = formatJenkinsStage(PIPELINE, 'Deploy');
  assert.match(deploy, /It runs only when: branch main and environment DEPLOY_OK\./);
  assert.match(deploy, /Its agent is label prod\./);
  assert.match(
    deploy,
    /a credentials binding \(variables: DEPLOY_TOKEN; credential IDs: deploy-token\): a shell step with 1 command, starting with: deploy\.sh/,
  );
  assert.match(deploy, /publishes JUnit results from 'reports\/\*\.xml'/);
  assert.match(deploy, /archives artifacts 'dist\/\*\*'/);
  assert.match(deploy, /stashes 'app'/);
  assert.match(deploy, /After the stage, post conditions: failure\./);
  assertNoSecrets(deploy);

  const checks = formatJenkinsStage(PIPELINE, 'Checks');
  assert.match(checks, /It runs 2 parallel branches: Unit and Lint, with fail fast on\./);
  const unit = formatJenkinsStage(PIPELINE, 'unit');
  assert.match(unit, /Stage Unit in Jenkinsfile\./);
});

test('stage: script block counted, wrappers named, bat and powershell', () => {
  const source = [
    'pipeline { agent any stages {',
    "  stage('Mixed') { steps {",
    '    script { def x = 1; sh \'make\'; echo "hi ${x}" }',
    "    dir('sub') { sh 'ls' }",
    "    bat 'build.bat'",
    "    powershell 'Write-Host hi'",
    "    git branch: 'main', url: 'https://user:hunter2@example.com/repo.git?token=abc'",
    '  } }',
    '} }',
  ].join('\n');
  const spoken = formatJenkinsStage(source, 'mixed');
  assert.match(spoken, /a script block holding 1 shell steps and 1 echo/);
  assert.match(spoken, /in directory 'sub': a shell step/);
  assert.match(spoken, /a Windows batch step with 1 command, starting with: build\.bat/);
  assert.match(spoken, /a PowerShell step with 1 command, starting with: Write-Host/);
  assert.match(spoken, /clones a git repository \(branch main, https:\/\/example\.com\/repo\.git\)/);
  assert.doesNotMatch(spoken, /hunter2|token=abc|def x/);
});

test('stage: not found lists the stages; nested and matrix noted', () => {
  const missing = formatJenkinsStage(PIPELINE, 'package');
  assert.match(missing, /I could not find a stage called package in Jenkinsfile\./);
  assert.match(missing, /The stages are: Build, Checks, Unit, Lint and Deploy\./);

  const matrix = [
    'pipeline { agent any stages {',
    "  stage('Matrix') { matrix { axes { axis { name 'OS'; values 'linux', 'windows' } }",
    "    stages { stage('Inner') { steps { echo 'x' } } } } }",
    '} }',
  ].join('\n');
  const spoken = formatJenkinsStage(matrix, 'matrix');
  assert.match(spoken, /nested stages: Inner, matrix axes: OS/);
});

test('file names and refusal messages', () => {
  assert.equal(isJenkinsfileName('Jenkinsfile'), true);
  assert.equal(isJenkinsfileName('Jenkinsfile.prod'), true);
  assert.equal(isJenkinsfileName('/repo/Jenkinsfile.ci'), true);
  assert.equal(isJenkinsfileName('jenkinsfile'), true);
  assert.equal(isJenkinsfileName('pipeline.groovy'), false);
  assert.equal(isJenkinsfileName('myJenkinsfile'), false);
  assert.match(formatJenkinsNoFile('script.py'), /could not find a Jenkinsfile beside script\.py/);
  assert.match(formatJenkinsNoFile(undefined), /Open a workspace first/);
  assert.match(formatJenkinsTooLarge('Jenkinsfile'), /over one megabyte/);
});

test('hindi: explain, list and stage answers in Devanagari', () => {
  const explain = formatJenkinsExplain(PIPELINE, 'hi');
  assert.match(explain, /यह Jenkinsfile है, एक declarative Jenkins pipeline।/);
  assert.match(explain, /इसमें 3 stages हैं, इस क्रम में/);
  assert.match(explain, /मैं environment values कभी नहीं पढ़ता/);
  assert.match(explain, /PW \(password, default कभी नहीं पढ़ा जाता\)/);
  assert.match(explain, /मैंने Jenkins नहीं चलाया/);
  assertNoSecrets(explain);

  const list = formatJenkinsStages(PIPELINE, 'hi');
  assert.match(list, /इस Jenkins pipeline में 3 stages हैं, इस क्रम में।/);
  assertNoSecrets(list);

  const stage = formatJenkinsStage(PIPELINE, 'Deploy', 'hi');
  assert.match(stage, /credentials binding/);
  assert.match(stage, /पूरी shell scripts मैं कभी नहीं पढ़ता।/);
  assertNoSecrets(stage);
});

test('phrases: english explain, list and stage', () => {
  const cases: [string, object][] = [
    ['explain this jenkinsfile', { type: 'explainJenkinsfile', language: 'en' }],
    ['explain this jenkins pipeline', { type: 'explainJenkinsfile', language: 'en' }],
    ['list jenkins stages', { type: 'listJenkinsStages', language: 'en' }],
    ['what stages are in this jenkinsfile', { type: 'listJenkinsStages', language: 'en' }],
    [
      'what does the build stage do',
      { type: 'explainJenkinsStage', stage: 'build', language: 'en' },
    ],
    [
      'what does the deploy production stage do',
      { type: 'explainJenkinsStage', stage: 'deploy production', language: 'en' },
    ],
    [
      'explain the jenkins build stage',
      { type: 'explainJenkinsStage', stage: 'build', language: 'en' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: hindi and hinglish', () => {
  const cases: [string, object][] = [
    ['jenkinsfile samjhao', { type: 'explainJenkinsfile', language: 'hi' }],
    ['यह jenkins pipeline समझाओ', { type: 'explainJenkinsfile', language: 'hi' }],
    ['यह जेनकिंस पाइपलाइन समझाओ', { type: 'explainJenkinsfile', language: 'hi' }],
    ['jenkins stages batao', { type: 'listJenkinsStages', language: 'hi' }],
    ['jenkins के stages बताओ', { type: 'listJenkinsStages', language: 'hi' }],
    [
      'jenkins ka build stage samjhao',
      { type: 'explainJenkinsStage', stage: 'build', language: 'hi' },
    ],
    [
      'build stage kya karta hai',
      { type: 'explainJenkinsStage', stage: 'build', language: 'hi' },
    ],
    [
      'jenkins build stage क्या करता है',
      { type: 'explainJenkinsStage', stage: 'build', language: 'hi' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this jenkinsfile',
    'never list jenkins stages',
    'do not explain the build stage',
    'jenkinsfile mat samjhao',
    'jenkins stages mat batao',
    'build stage mat samjhao',
    'jenkinsfile मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  // The bare pipeline and job forms belong to GitLab, which
  // owned them first; azure stages stay Azure's.
  assert.deepEqual(parseVoiceCommand('explain this pipeline'), {
    type: 'explainGitlabCi',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does the build job do'), {
    type: 'explainGitlabJob',
    job: 'build',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('explain this azure pipeline'), {
    type: 'explainAzurePipeline',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list azure stages'), {
    type: 'explainAzurePipeline',
    language: 'en',
  });
  assert.notEqual(
    parseVoiceCommand('what does the azure build stage do').type,
    'explainJenkinsStage',
  );
  assert.deepEqual(parseVoiceCommand('explain this workflow'), {
    type: 'explainWorkflow',
    language: 'en',
  });
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.notEqual(
    parseVoiceCommand('explain this jenkinsfile with ai').type,
    'explainJenkinsfile',
  );
});

test('help: jenkins aliases reach git, overview and topics under cap', () => {
  assert.match(formatHelp('jenkins'), /explain this workflow/);
  assert.match(formatHelp('jenkinsfile'), /explain this workflow/);
  assert.ok(formatHelp('git').length < 500, 'git under 500');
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
  assert.match(readme, /Jenkinsfile reader by voice/);
});
