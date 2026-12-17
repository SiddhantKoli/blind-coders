/**
 * Azure Pipelines reader tests — trigger branches/paths and
 * pr trigger summarized (none and shorthand forms too),
 * schedules named by display name and cron, pool/vmImage,
 * stages with job counts or jobs when there are no stages,
 * variable names only with variable groups named, local
 * templates read one level and other-repository templates
 * named only, job steps summarized (task names with versions
 * spoken readably, script/bash/pwsh as a command count plus
 * first program, displayName used, deployment environment
 * named), dependsOn/condition/matrix in the job list, and
 * secret variable values, task inputs and full script lines
 * never in any output. Plus phrase parsing with negations
 * refused and neighbours not hijacked — the bare "explain
 * this pipeline" and "what does the build job do" stay the
 * GitLab CI reader, which owned them first — help lengths,
 * and every stated README command total matching
 * package.json. Plain node:test; editor wiring (discovery
 * walking up, local template reading) is covered in
 * simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  azureLocalTemplates,
  formatAzureExplain,
  formatAzureJob,
  formatAzureJobs,
  formatAzureNoFile,
  formatAzureTooLarge,
  isAzurePipelinesName,
  parseAzurePipeline,
  spokenTaskName,
} from '../azurePure';
import type { AzureTemplateDoc } from '../azurePure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const PIPELINE = [
  'name: Build $(Build.BuildId)',
  'trigger:',
  '  branches:',
  '    include: [main, release/*]',
  '    exclude: [docs/*]',
  '  paths:',
  '    include: [src/*]',
  'pr:',
  '  branches:',
  '    include: [main]',
  'schedules:',
  "- cron: '0 0 * * *'",
  '  displayName: Daily midnight',
  '  branches:',
  '    include: [main]',
  'pool:',
  '  vmImage: ubuntu-latest',
  'variables:',
  '- name: buildConfiguration',
  '  value: Release-secret-value',
  '- group: prod-secrets',
  '- template: templates/vars.yml',
  'stages:',
  '- stage: Build',
  '  displayName: Build stage',
  '  jobs:',
  '  - job: BuildJob',
  '    displayName: Build the app',
  '    strategy:',
  '      matrix:',
  '        linux:',
  '          imageName: ubuntu-latest',
  '        windows:',
  '          imageName: windows-latest',
  '    variables:',
  '      API_TOKEN: job-secret-value',
  '    steps:',
  '    - task: UseDotNet@2',
  '      displayName: Install .NET',
  '      inputs:',
  '        version: 8.x',
  '        password: input-secret-value',
  '    - script: |',
  '        npm ci',
  '        TOKEN=script-secret-value npm test -- --token $(SECRET_TOKEN)',
  '      displayName: Run tests',
  '    - bash: echo $(MY_SECRET) && ./build.sh',
  '    - pwsh: Write-Host hello',
  '    - template: templates/steps.yml',
  '- stage: Deploy',
  '  dependsOn: Build',
  "  condition: and(succeeded(), eq(variables['deploy'], 'yes-secret'))",
  '  jobs:',
  '  - deployment: DeployWeb',
  '    environment: production',
  '    dependsOn: []',
  '    strategy:',
  '      runOnce:',
  '        deploy:',
  '          steps:',
  '          - task: AzureWebApp@1',
  '            inputs:',
  '              appName: myapp',
  '              password: deploy-secret-value',
].join('\n');

const TEMPLATES: AzureTemplateDoc[] = [
  {
    name: 'templates/vars.yml',
    text: 'variables:\n- name: fromTemplate\n  value: template-secret',
  },
  {
    name: 'templates/steps.yml',
    text: 'steps:\n- script: echo hi\n- task: Npm@1',
  },
];

const SECRETS = [
  'Release-secret-value',
  'job-secret-value',
  'input-secret-value',
  'script-secret-value',
  'deploy-secret-value',
  'template-secret',
  'yes-secret',
];

function assertNoSecrets(spoken: string): void {
  for (const secret of SECRETS) {
    assert.ok(!spoken.includes(secret), `secret leaked: ${secret}`);
  }
}

test('explain: trigger, pr, schedule, pool, stages, variables, templates', () => {
  const spoken = formatAzureExplain(
    PIPELINE,
    'en',
    'azure-pipelines.yml',
    TEMPLATES,
  );
  assert.match(spoken, /This is azure-pipelines\.yml, an Azure Pipelines pipeline\./);
  assert.match(spoken, /pipeline is named Build variable Build\.BuildId/);
  assert.match(
    spoken,
    /CI trigger runs on branches main and release\/\*, excluding docs\/\*, for paths src\/\*/,
  );
  assert.match(spoken, /pull request trigger runs on branches main/);
  assert.match(spoken, /Schedules: Daily midnight \(cron 0 0 \* \* \*\), on branches main/);
  assert.match(spoken, /default pool: vmImage ubuntu-latest/);
  assert.match(spoken, /2 stages, in order: Build \(1 job\), Deploy \(1 job\)/);
  assert.match(spoken, /variables set, names only: buildConfiguration/);
  assert.match(spoken, /variable groups: prod-secrets/);
  assert.match(spoken, /I never read variable values/);
  assert.match(spoken, /local template templates\/vars\.yml, read, holding 1 variable or group/);
  assert.match(spoken, /local template templates\/steps\.yml, read, holding 2 steps/);
  assert.match(
    spoken,
    /Variable references are named, not expanded: Build\.BuildId, SECRET_TOKEN, MY_SECRET and deploy/,
  );
  assert.match(spoken, /I did not trigger a pipeline; this is read-only and offline/);
  assertNoSecrets(spoken);
});

test('explain: trigger none, shorthand branches, pr none, named pool', () => {
  const spoken = formatAzureExplain(
    [
      'trigger: none',
      'pr: none',
      'pool: Default',
      'jobs:',
      '- job: Only',
      '  steps:',
      '  - script: make',
    ].join('\n'),
  );
  assert.match(spoken, /CI trigger is off \(none\)/);
  assert.match(spoken, /pull request trigger is off \(none\)/);
  assert.match(spoken, /default pool: pool Default/);
  assert.match(spoken, /There are no stages; it has 1 job: Only/);

  const shorthand = formatAzureExplain(
    'trigger: [main, dev]\njobs:\n- job: A\n  steps: [{script: make}]',
  );
  assert.match(shorthand, /CI trigger runs on branches: main and dev/);
  assert.match(shorthand, /pull request trigger is not written/);
  assert.match(shorthand, /No default pool is written/);
});

test('explain: root steps are one implicit job; mapping variables named', () => {
  const spoken = formatAzureExplain(
    [
      'variables:',
      '  buildConfiguration: Release-secret-value',
      '  isMain: true',
      'steps:',
      '- script: npm ci',
      '- task: Npm@1',
    ].join('\n'),
  );
  assert.match(
    spoken,
    /no stages or jobs; the root steps run as a single implicit job, with 2 steps/,
  );
  assert.match(spoken, /names only: buildConfiguration and isMain/);
  assertNoSecrets(spoken);

  const list = formatAzureJobs('steps:\n- script: npm ci');
  assert.match(list, /declares no jobs; the root steps run as a single implicit job/);
});

test('list: stages, dependsOn, condition presence, matrix, deployment', () => {
  const spoken = formatAzureJobs(
    PIPELINE,
    'en',
    'azure-pipelines.yml',
    TEMPLATES,
  );
  assert.match(spoken, /This Azure pipeline has 2 jobs, in 2 stages\./);
  assert.match(spoken, /Stage Build \(Build stage\), 1 job:/);
  assert.match(
    spoken,
    /Job BuildJob \(Build the app\), stage Build, it has a matrix, configurations: linux and windows\./,
  );
  assert.match(
    spoken,
    /Stage Deploy, depends on Build, a condition is set, which I do not read verbatim, 1 job:/,
  );
  assert.match(
    spoken,
    /Deployment job DeployWeb, stage Deploy, for environment production, dependsOn is empty/,
  );
  assertNoSecrets(spoken);
});

test('list: long job lists are capped with the rest counted', () => {
  const many = ['jobs:'];
  for (let i = 1; i <= 15; i += 1) {
    many.push(`- job: Job${i}`, '  steps: [{script: make}]');
  }
  const spoken = formatAzureJobs(many.join('\n'));
  assert.match(spoken, /has 15 jobs/);
  assert.match(spoken, /Job Job12\./);
  assert.ok(!spoken.includes('Job Job13'), 'past the cap is counted, not named');
  assert.match(spoken, /And 3 more jobs\./);
});

test('job: steps summarized, task versions readable, displayName used', () => {
  const spoken = formatAzureJob(
    PIPELINE,
    'BuildJob',
    'en',
    'azure-pipelines.yml',
    TEMPLATES,
  );
  assert.match(spoken, /Job BuildJob \(Build the app\), stage Build/);
  assert.match(spoken, /Its pool: vmImage ubuntu-latest/);
  assert.match(
    spoken,
    /Variables set, names only: buildConfiguration and API_TOKEN; variable groups: prod-secrets/,
  );
  assert.match(spoken, /It has 5 steps:/);
  assert.match(spoken, /'Install \.NET' \(task Use Dot Net version 2\)/);
  assert.match(
    spoken,
    /'Run tests' \(a script step with 2 commands, starting with: npm and npm\)/,
  );
  assert.match(spoken, /a bash step with 1 command, starting with: echo/);
  assert.match(spoken, /a pwsh step with 1 command, starting with: Write-Host/);
  assert.match(spoken, /template templates\/steps\.yml/);
  assert.match(spoken, /I never read full script lines or task inputs aloud/);
  assert.match(
    spoken,
    /Variable references in this job are named, not expanded: SECRET_TOKEN and MY_SECRET/,
  );
  assertNoSecrets(spoken);
});

test('job: deployment environment and strategy steps named', () => {
  const spoken = formatAzureJob(PIPELINE, 'DeployWeb');
  assert.match(
    spoken,
    /Deployment job DeployWeb, stage Deploy, for environment production/,
  );
  assert.match(spoken, /runOnce deploy steps \(1\): task Azure Web App version 1/);
  assertNoSecrets(spoken);
});

test('job: separator-insensitive name, not found, simple condition', () => {
  const spoken = formatAzureJob(
    [
      'jobs:',
      '- job: Build_App',
      '  condition: succeeded()',
      '  dependsOn: [Setup]',
      '  steps: [{checkout: self}]',
    ].join('\n'),
    'build app',
  );
  assert.match(spoken, /Job Build_App, depends on Setup, its condition is succeeded\(\)/);
  assert.match(spoken, /checkout self/);

  const missing = formatAzureJob(PIPELINE, 'nope', 'en', 'azure-pipelines.yml', TEMPLATES);
  assert.match(missing, /could not find a job called nope/);
  assert.match(missing, /The jobs are: BuildJob and DeployWeb/);
  assertNoSecrets(missing);
});

test('templates: other-repository named only, missing named honestly', () => {
  const text = [
    'extends:',
    '  template: templates/base.yml@sharedRepo',
    'jobs:',
    '- template: templates/jobs.yml',
  ].join('\n');
  assert.deepEqual(azureLocalTemplates(text), ['templates/jobs.yml']);
  const spoken = formatAzureExplain(text, 'en', 'azure-pipelines.yml', [
    { name: 'templates/jobs.yml', problem: 'missing' },
  ]);
  assert.match(
    spoken,
    /template templates\/base\.yml@sharedRepo, named only, not fetched because this is offline/,
  );
  assert.match(spoken, /local template templates\/jobs\.yml was not found, not read/);
  assert.deepEqual(azureLocalTemplates('jobs:\n\t- bad'), []);
});

test('malformed file is unreadable, with its line', () => {
  const spoken = formatAzureExplain('jobs:\n\t- bad');
  assert.match(spoken, /azure-pipelines\.yml is unreadable: the YAML is not valid at line 2/);
  assert.match(spoken, /I did not trigger a pipeline/);
  assert.match(formatAzureJobs('jobs:\n\t- bad'), /is unreadable/);
  assert.match(formatAzureJob('jobs:\n\t- bad', 'build'), /is unreadable/);
  assert.equal(parseAzurePipeline('jobs:\n\t- bad').ok, false);
});

test('task names spoken readably', () => {
  assert.equal(spokenTaskName('UseDotNet@2'), 'Use Dot Net version 2');
  assert.equal(spokenTaskName('DotNetCoreCLI@2'), 'Dot Net Core CLI version 2');
  assert.equal(spokenTaskName('Npm@1'), 'Npm version 1');
  assert.equal(spokenTaskName('PublishBuildArtifacts@1'), 'Publish Build Artifacts version 1');
  assert.equal(spokenTaskName('Bash'), 'Bash');
});

test('file names and refusal messages', () => {
  assert.equal(isAzurePipelinesName('azure-pipelines.yml'), true);
  assert.equal(isAzurePipelinesName('/repo/azure-pipelines.yaml'), true);
  assert.equal(isAzurePipelinesName('C:\\repo\\azure-pipelines.yml'), true);
  assert.equal(isAzurePipelinesName('azure-pipeline.yml'), false);
  assert.equal(isAzurePipelinesName('azure-pipelines.yml.bak'), false);
  assert.match(formatAzureNoFile('script.py'), /beside script\.py/);
  assert.match(formatAzureTooLarge('azure-pipelines.yml'), /over one megabyte/);
});

test('hindi: explain, list and job answers in Devanagari', () => {
  const explain = formatAzureExplain(
    PIPELINE,
    'hi',
    'azure-pipelines.yml',
    TEMPLATES,
  );
  assert.match(explain, /यह azure-pipelines\.yml है, एक Azure Pipelines pipeline।/);
  assert.match(explain, /इसमें 2 stages हैं, इस क्रम में/);
  assert.match(explain, /मैं variable values कभी नहीं पढ़ता/);
  assert.match(explain, /मैंने कोई pipeline नहीं चलाया/);
  assertNoSecrets(explain);

  const list = formatAzureJobs(PIPELINE, 'hi', 'azure-pipelines.yml', TEMPLATES);
  assert.match(list, /इस Azure pipeline में 2 jobs हैं, 2 stages में।/);
  assertNoSecrets(list);

  const job = formatAzureJob(PIPELINE, 'DeployWeb', 'hi');
  assert.match(job, /environment production के लिए/);
  assert.match(job, /पूरी script lines और task inputs मैं कभी नहीं पढ़ता।/);
  assertNoSecrets(job);
});

test('phrases: english explain, list and job', () => {
  const cases: [string, object][] = [
    ['explain this azure pipeline', { type: 'explainAzurePipeline', language: 'en' }],
    ['explain the azure pipeline', { type: 'explainAzurePipeline', language: 'en' }],
    ['list azure jobs', { type: 'listAzureJobs', language: 'en' }],
    ['what jobs are in this azure pipeline', { type: 'listAzureJobs', language: 'en' }],
    [
      'what does the azure build job do',
      { type: 'explainAzureJob', job: 'build', language: 'en' },
    ],
    [
      'explain the azure deploy production job',
      { type: 'explainAzureJob', job: 'deploy production', language: 'en' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: hindi and hinglish', () => {
  const cases: [string, object][] = [
    ['azure pipeline samjhao', { type: 'explainAzurePipeline', language: 'hi' }],
    ['यह azure pipeline समझाओ', { type: 'explainAzurePipeline', language: 'hi' }],
    ['यह एज़्योर पाइपलाइन समझाओ', { type: 'explainAzurePipeline', language: 'hi' }],
    ['azure jobs batao', { type: 'listAzureJobs', language: 'hi' }],
    ['azure के jobs बताओ', { type: 'listAzureJobs', language: 'hi' }],
    [
      'azure ka build job samjhao',
      { type: 'explainAzureJob', job: 'build', language: 'hi' },
    ],
    [
      'azure build job क्या करता है',
      { type: 'explainAzureJob', job: 'build', language: 'hi' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this azure pipeline',
    'never list azure jobs',
    'do not explain the azure build job',
    'azure pipeline mat samjhao',
    'azure jobs mat batao',
    'azure pipeline मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  // The bare forms belong to GitLab, which owned them first.
  assert.deepEqual(parseVoiceCommand('explain this pipeline'), {
    type: 'explainGitlabCi',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does the build job do'), {
    type: 'explainGitlabJob',
    job: 'build',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('explain this workflow'), {
    type: 'explainWorkflow',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list gitlab jobs'), {
    type: 'listGitlabJobs',
    language: 'en',
  });
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.notEqual(
    parseVoiceCommand('explain this azure pipeline with ai').type,
    'explainAzurePipeline',
  );
});

test('help: azure aliases reach git, overview and topics under cap', () => {
  assert.match(formatHelp('azure'), /explain this workflow/);
  assert.match(formatHelp('azure pipelines'), /explain this workflow/);
  assert.match(formatHelp('azure devops'), /explain this workflow/);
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
  assert.match(readme, /Azure Pipelines reader by voice/);
});
