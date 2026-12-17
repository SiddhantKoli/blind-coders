/**
 * GitLab CI reader tests — stages in order with per-stage job
 * counts (declared and GitLab-default), default image, workflow
 * rules, includes named with local ones read one level and
 * remote/template/project/component ones never fetched,
 * extends resolved in-file with inherited keys marked and
 * unresolved targets said so, hidden template jobs, manual /
 * only / except / rules summaries, script summarized as a
 * command count plus first programs, and secret variable
 * values never in any output. Plus phrase parsing with
 * negations refused and neighbours (explain this workflow,
 * what jobs are in this workflow, what does the build target
 * do, explain this file, what keys are here) not hijacked,
 * help lengths, and every stated README command total matching
 * package.json. Plain node:test; editor wiring (discovery
 * walking up, local include reading) is covered in
 * simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  firstProgram,
  formatGitlabCiExplain,
  formatGitlabCiNoFile,
  formatGitlabCiTooLarge,
  formatGitlabJob,
  formatGitlabJobs,
  gitlabLocalIncludes,
  isGitlabCiName,
  parseGitlabCi,
} from '../gitlabCiPure';
import type { GitlabIncludedDoc } from '../gitlabCiPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const CI = [
  'stages: [build, test, deploy]',
  'image: node:20',
  'workflow:',
  '  name: main pipeline',
  '  rules:',
  "    - if: $CI_PIPELINE_SOURCE == 'merge_request_event'",
  '    - when: always',
  'include:',
  "  - local: 'ci/templates.yml'",
  "  - template: 'Security/SAST.gitlab-ci.yml'",
  "  - remote: 'https://example.com/ci.yml?token=remote-secret-value'",
  '  - project: group/shared',
  '    file: /templates/ci.yml',
  'variables:',
  '  GLOBAL_TOKEN: global-secret-value',
  '  APP_ENV: production',
  '.base:',
  '  image: alpine:3.19',
  '  before_script:',
  '    - apk add curl',
  'build:',
  '  extends: .base',
  '  stage: build',
  '  script:',
  '    - npm ci',
  '    - TOKEN=script-secret-value npm run build -- --flag',
  '    - export API_KEY=export-secret-value',
  '  variables:',
  '    DEPLOY_KEY: job-secret-value',
  '  artifacts:',
  '    paths: [dist/]',
  '    expire_in: 1 week',
  '  cache:',
  '    key: $CI_COMMIT_REF_SLUG',
  '    paths: [node_modules/]',
  '  tags: [docker, linux]',
  'test:',
  '  stage: test',
  '  needs: [build]',
  '  script: npm test',
  '  allow_failure: true',
  '  retry: 2',
  'deploy:',
  '  stage: deploy',
  '  when: manual',
  '  only: [main]',
  '  needs:',
  '    - job: build',
  '      artifacts: true',
  '  script:',
  '    - ./deploy.sh --token deploy-secret-value',
].join('\n');

const INCLUDED: GitlabIncludedDoc[] = [
  {
    name: 'ci/templates.yml',
    text: [
      'lint:',
      '  stage: test',
      '  script: [npm run lint]',
      '.shared:',
      '  tags: [shared-runner]',
    ].join('\n'),
  },
];

const SECRETS = [
  'global-secret-value',
  'job-secret-value',
  'script-secret-value',
  'export-secret-value',
  'deploy-secret-value',
  'remote-secret-value',
];

function assertNoSecrets(spoken: string): void {
  for (const secret of SECRETS) {
    assert.ok(!spoken.includes(secret), `secret leaked: ${secret}`);
  }
}

test('explain: stages, counts, image, workflow, includes, names only', () => {
  const spoken = formatGitlabCiExplain(CI, 'en', '.gitlab-ci.yml', INCLUDED);
  assert.match(spoken, /This is \.gitlab-ci\.yml, a GitLab CI pipeline\./);
  assert.match(
    spoken,
    /3 stages, in order: build \(1 job\), test \(2 jobs\), deploy \(1 job\)/,
  );
  assert.match(spoken, /4 jobs in total and 2 hidden template jobs/);
  assert.match(spoken, /\.base/);
  assert.match(spoken, /default image is node:20/);
  assert.match(spoken, /Workflow rules are present \(2 rules\)/);
  assert.match(spoken, /workflow is named main pipeline/);
  assert.match(spoken, /local include ci\/templates\.yml, read, 1 job from it/);
  assert.match(
    spoken,
    /template include Security\/SAST\.gitlab-ci\.yml, named only, not fetched because this is offline/,
  );
  assert.match(spoken, /remote include https:\/\/example\.com\/ci\.yml, named only/);
  assert.match(spoken, /project include group\/shared \(\/templates\/ci\.yml\)/);
  assert.match(spoken, /Global variables set, names only: GLOBAL_TOKEN and APP_ENV/);
  assert.match(spoken, /I never read variable values/);
  assert.match(spoken, /I did not trigger a pipeline; this is read-only and offline/);
  assertNoSecrets(spoken);
});

test('explain: default stages, no image, no workflow rules', () => {
  const spoken = formatGitlabCiExplain(
    ['build:', '  stage: build', '  script: make', 'check:', '  script: make check'].join('\n'),
  );
  assert.match(
    spoken,
    /No stages are declared, so GitLab's default stages apply: build \(1 job\), test \(1 job\), deploy \(0 jobs\)/,
  );
  assert.match(spoken, /No default image is set/);
  assert.match(spoken, /There are no workflow rules/);
  // No stage key means the test stage, so check counts there.
  const parsed = parseGitlabCi('check:\n  script: make check');
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.deepEqual(parsed.info.stages, ['build', 'test', 'deploy']);
    assert.equal(parsed.info.jobs[0].stage, 'test');
  }
});

test('explain: undeclared stage and non-mapping job are noted', () => {
  const spoken = formatGitlabCiExplain(
    [
      'stages: [build]',
      'build:',
      '  stage: build',
      '  script: make',
      'release:',
      '  stage: publish',
      '  script: make release',
      'broken: just-a-string',
    ].join('\n'),
  );
  assert.match(spoken, /release \(stage publish\) is not in a declared stage/);
  assert.match(spoken, /broken is not a mapping/);
});

test('list: name, stage, manual, only, rules, templates, source', () => {
  const spoken = formatGitlabJobs(CI, 'en', '.gitlab-ci.yml', INCLUDED);
  assert.match(spoken, /This GitLab CI has 4 jobs\./);
  assert.match(spoken, /Job build, stage build\./);
  assert.match(spoken, /Job lint, stage test, from include ci\/templates\.yml\./);
  assert.match(spoken, /Job deploy, stage deploy, when: manual, only on main\./);
  assert.match(
    spoken,
    /Hidden template jobs, which do not run by themselves: \.base and \.shared\./,
  );
  assertNoSecrets(spoken);

  const ruled = formatGitlabJobs(
    [
      'stages: [test]',
      'nightly:',
      '  stage: test',
      '  rules:',
      "    - if: $CI_PIPELINE_SOURCE == 'schedule'",
      '      when: manual',
      '    - changes: [src/**/*]',
      '      when: always',
      '  except: [tags]',
      '  script: make nightly',
    ].join('\n'),
  );
  assert.match(ruled, /Job nightly, stage test/);
  assert.match(ruled, /except tags/);
  assert.match(ruled, /2 rules, 1 with conditions, on file changes, when: manual, always/);
  assert.ok(!ruled.includes('CI_PIPELINE_SOURCE'), 'rule if: never read out');
});

test('list: long job lists are capped with the rest counted', () => {
  const many = ['stages: [test]'];
  for (let i = 1; i <= 15; i += 1) {
    many.push(`job${i}:`, '  stage: test', '  script: make');
  }
  const spoken = formatGitlabJobs(many.join('\n'));
  assert.match(spoken, /has 15 jobs/);
  assert.match(spoken, /Job job12, stage test\./);
  assert.ok(!spoken.includes('Job job13'), 'past the cap is counted, not named');
  assert.match(spoken, /And 3 more jobs\./);
});

test('job: extends, inherited image, script summary, artifacts, cache, tags', () => {
  const spoken = formatGitlabJob(CI, 'build', 'en', '.gitlab-ci.yml', INCLUDED);
  assert.match(spoken, /Job build, stage build\./);
  assert.match(spoken, /It extends \.base; inherited keys: image and before_script\./);
  assert.match(spoken, /Its image is alpine:3\.19, inherited from \.base\./);
  assert.match(spoken, /Before the script has 1 command, starting with: apk\./);
  assert.match(spoken, /The script has 3 commands, starting with: npm, npm and export\./);
  assert.match(spoken, /I never read full script lines aloud/);
  assert.match(
    spoken,
    /Variables set, names only: GLOBAL_TOKEN, APP_ENV and DEPLOY_KEY/,
  );
  assert.match(spoken, /It keeps artifacts: paths: dist\/; expires in 1 week\./);
  assert.match(spoken, /It uses a cache, with a cache key set, paths: node_modules\/\./);
  assert.match(spoken, /Runner tags: docker and linux\./);
  assertNoSecrets(spoken);
});

test('job: needs, allow_failure, retry, manual, default image', () => {
  const testJob = formatGitlabJob(CI, 'test', 'en', '.gitlab-ci.yml', INCLUDED);
  assert.match(testJob, /It needs first: build\./);
  assert.match(testJob, /allow_failure is true/);
  assert.match(testJob, /Retry is set to 2\./);
  assert.match(testJob, /default image node:20 applies/);
  assertNoSecrets(testJob);

  const deploy = formatGitlabJob(CI, 'deploy', 'en', '.gitlab-ci.yml', INCLUDED);
  assert.match(deploy, /Run conditions: when: manual; only on main; this is a manual job\./);
  assert.match(deploy, /script has 1 command, starting with: deploy\.sh/);
  assert.match(deploy, /It needs first: build\./);
  assertNoSecrets(deploy);
});

test('job: unresolved extends, trigger, empty needs, not found', () => {
  const spoken = formatGitlabJob(
    [
      'stages: [build]',
      'child:',
      '  stage: build',
      '  extends: .from-a-template',
      '  needs: []',
      '  trigger:',
      '    include: child-pipeline.yml',
    ].join('\n'),
    'child',
  );
  assert.match(
    spoken,
    /extends \.from-a-template, which is not in this file or the local includes I read, so keys inherited from there are unresolved/,
  );
  assert.match(spoken, /triggers a child pipeline/);
  assert.match(spoken, /needs list is empty/);

  const missing = formatGitlabJob(CI, 'nope', 'en', '.gitlab-ci.yml', INCLUDED);
  assert.match(missing, /could not find a job called nope/);
  assert.match(missing, /The jobs are: build, test, deploy, lint, \.base and \.shared/);
  assertNoSecrets(missing);
});

test('job: separator-insensitive spoken name finds the job', () => {
  const spoken = formatGitlabJob(
    'stages: [build]\nbuild-app:\n  stage: build\n  script: make',
    'build app',
  );
  assert.match(spoken, /Job build-app, stage build\./);
});

test('includes: missing and malformed local includes are named honestly', () => {
  const missing = formatGitlabCiExplain(CI, 'en', '.gitlab-ci.yml', [
    { name: 'ci/templates.yml', problem: 'missing' },
  ]);
  assert.match(missing, /local include ci\/templates\.yml was not found, not read/);

  const malformed = formatGitlabCiExplain(CI, 'en', '.gitlab-ci.yml', [
    { name: 'ci/templates.yml', text: 'lint:\n\t- bad' },
  ]);
  assert.match(malformed, /local include ci\/templates\.yml could not be read: malformed YAML at line 2/);

  assert.deepEqual(gitlabLocalIncludes(CI), ['ci/templates.yml']);
  assert.deepEqual(gitlabLocalIncludes('build:\n\t- bad'), []);
});

test('malformed main file is unreadable, with its line', () => {
  const spoken = formatGitlabCiExplain('build:\n\t- bad');
  assert.match(spoken, /\.gitlab-ci\.yml is unreadable: the YAML is not valid at line 2/);
  assert.match(spoken, /I did not trigger a pipeline/);
  assert.match(formatGitlabJobs('build:\n\t- bad'), /is unreadable/);
  assert.match(formatGitlabJob('build:\n\t- bad', 'build'), /is unreadable/);
  const parsed = parseGitlabCi('build:\n\t- bad');
  assert.equal(parsed.ok, false);
});

test('first program: assignments and sudo stripped, variables named', () => {
  assert.equal(firstProgram('npm run build -- --flag'), 'npm');
  assert.equal(firstProgram('TOKEN=secret npm run build'), 'npm');
  assert.equal(firstProgram('export API_KEY=secret'), 'export');
  assert.equal(firstProgram('sudo apt-get update'), 'apt-get');
  assert.equal(firstProgram('./scripts/deploy.sh --token x'), 'deploy.sh');
  assert.equal(firstProgram('$MY_COMMAND --flag'), 'a variable command');
  assert.equal(firstProgram('# a comment'), undefined);
  assert.equal(firstProgram('   '), undefined);
});

test('file names and refusal messages', () => {
  assert.equal(isGitlabCiName('.gitlab-ci.yml'), true);
  assert.equal(isGitlabCiName('/repo/.gitlab-ci.yaml'), true);
  assert.equal(isGitlabCiName('C:\\repo\\.gitlab-ci.yml'), true);
  assert.equal(isGitlabCiName('gitlab-ci.yml'), false);
  assert.equal(isGitlabCiName('.gitlab-ci.yml.bak'), false);
  assert.match(formatGitlabCiNoFile('script.py'), /beside script\.py/);
  assert.match(formatGitlabCiTooLarge('.gitlab-ci.yml'), /over one megabyte/);
});

test('hindi: explain, list and job answers in Devanagari', () => {
  const explain = formatGitlabCiExplain(CI, 'hi', '.gitlab-ci.yml', INCLUDED);
  assert.match(explain, /यह \.gitlab-ci\.yml है, एक GitLab CI pipeline।/);
  assert.match(explain, /इसमें 3 stages हैं, इस क्रम में/);
  assert.match(explain, /मैंने कोई pipeline नहीं चलाया/);
  assertNoSecrets(explain);

  const list = formatGitlabJobs(CI, 'hi', '.gitlab-ci.yml', INCLUDED);
  assert.match(list, /इस GitLab CI में 4 jobs हैं।/);
  assert.match(list, /Hidden template jobs/);

  const job = formatGitlabJob(CI, 'deploy', 'hi', '.gitlab-ci.yml', INCLUDED);
  assert.match(job, /job deploy, stage deploy।/);
  assert.match(job, /यह manual job है/);
  assert.match(job, /पूरी script lines मैं कभी नहीं पढ़ता।/);
  assertNoSecrets(job);
});

test('phrases: english explain, list and job', () => {
  const cases: [string, object][] = [
    ['explain this gitlab ci', { type: 'explainGitlabCi', language: 'en' }],
    ['explain this gitlab pipeline', { type: 'explainGitlabCi', language: 'en' }],
    ['list gitlab jobs', { type: 'listGitlabJobs', language: 'en' }],
    ['what jobs are in this gitlab ci', { type: 'listGitlabJobs', language: 'en' }],
    [
      'what does the build job do',
      { type: 'explainGitlabJob', job: 'build', language: 'en' },
    ],
    [
      'what does the deploy production job do',
      { type: 'explainGitlabJob', job: 'deploy production', language: 'en' },
    ],
    [
      'explain the gitlab build job',
      { type: 'explainGitlabJob', job: 'build', language: 'en' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: hindi and hinglish', () => {
  const cases: [string, object][] = [
    ['gitlab ci samjhao', { type: 'explainGitlabCi', language: 'hi' }],
    ['यह gitlab pipeline समझाओ', { type: 'explainGitlabCi', language: 'hi' }],
    ['यह गिटलैब पाइपलाइन समझाओ', { type: 'explainGitlabCi', language: 'hi' }],
    ['gitlab jobs batao', { type: 'listGitlabJobs', language: 'hi' }],
    ['gitlab के jobs बताओ', { type: 'listGitlabJobs', language: 'hi' }],
    [
      'build job kya karta hai',
      { type: 'explainGitlabJob', job: 'build', language: 'hi' },
    ],
    [
      'gitlab ka build job samjhao',
      { type: 'explainGitlabJob', job: 'build', language: 'hi' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this gitlab ci',
    'never list gitlab jobs',
    'do not explain the build job',
    'gitlab ci mat samjhao',
    'gitlab jobs mat batao',
    'build job mat samjhao',
    'gitlab ci मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.deepEqual(parseVoiceCommand('explain this workflow'), {
    type: 'explainWorkflow',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what jobs are in this workflow'), {
    type: 'workflowJobs',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does the build target do'), {
    type: 'explainMakefileTarget',
    target: 'build',
    language: 'en',
  });
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.equal(parseVoiceCommand('list tasks').type, 'listTasks');
  assert.notEqual(
    parseVoiceCommand('explain this gitlab ci with ai').type,
    'explainGitlabCi',
  );
});

test('help: gitlab aliases reach git, overview and topics under cap', () => {
  assert.match(formatHelp('gitlab'), /explain this workflow/);
  assert.match(formatHelp('gitlab ci'), /explain this workflow/);
  assert.match(formatHelp('pipeline'), /explain this workflow/);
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
  assert.match(readme, /GitLab CI reader by voice/);
});
