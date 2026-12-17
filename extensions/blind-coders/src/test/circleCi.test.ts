/**
 * CircleCI config reader tests — version and setup/dynamic
 * configs, orbs with versions named not fetched, reusable
 * executors, job counts, workflows with job counts, approval
 * steps and schedule triggers named by cron and branch,
 * reusable commands and pipeline parameters named with
 * types, list with docker/machine images, resource class,
 * parallelism, workflow membership and requires, one job
 * with its steps summarized (checkout, run as command count
 * plus first programs and step names, setup_remote_docker,
 * cache keys named not expanded, artifact/test-result
 * paths, persist/attach workspace, orb and reusable-command
 * steps), and secret environment values, parameter
 * defaults, inline command tokens and SSH fingerprints
 * never in any output. Plus phrase parsing with negations
 * refused and neighbours (explain this pipeline, what does
 * the build job do, list gitlab jobs, list azure jobs, list
 * jenkins stages, explain this workflow, explain this file,
 * what keys are here) not hijacked, help lengths, and every
 * stated README command total matching package.json. Plain
 * node:test; editor wiring (discovery walking up to
 * .circleci/config.yml) is covered in simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatCircleCiExplain,
  formatCircleCiJob,
  formatCircleCiJobs,
  formatCircleCiNoFile,
  formatCircleCiTooLarge,
  isCircleCiConfigPath,
  parseCircleCi,
} from '../circleCiPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const CONFIG = [
  'version: 2.1',
  'orbs:',
  '  node: circleci/node@7.1.0',
  '  aws: circleci/aws-cli@4.1.3',
  'parameters:',
  '  run_tests:',
  '    type: boolean',
  '    default: true',
  '  deploy_target:',
  '    type: string',
  '    default: default-secret-value',
  'executors:',
  '  node-exec:',
  '    docker:',
  '      - image: cimg/node:20.11',
  '    resource_class: medium',
  'commands:',
  '  greet:',
  '    parameters:',
  '      to:',
  '        type: string',
  '        default: greet-secret-value',
  '    steps:',
  '      - run: echo hello-secret-value',
  'jobs:',
  '  build:',
  '    docker:',
  '      - image: cimg/node:20.11',
  '        environment:',
  '          NODE_ENV: docker-secret-value',
  '      - image: cimg/postgres:15',
  '    parallelism: 4',
  '    resource_class: large',
  '    working_directory: ~/repo',
  '    environment:',
  '      API_KEY: api-secret-value',
  '    steps:',
  '      - checkout',
  '      - setup_remote_docker:',
  '          version: 20.10.14',
  '          docker_layer_caching: true',
  '      - run: npm ci',
  '      - run:',
  '          name: Run tests',
  '          command: |',
  '            npm test',
  '            TOKEN=token-secret-value npm run cover',
  '      - restore_cache:',
  '          keys:',
  '            - v1-deps-{{ checksum "package-lock.json" }}',
  '            - v1-deps-{{ .Branch }}',
  '      - save_cache:',
  '          key: v1-deps-{{ checksum "package-lock.json" }}',
  '          paths: [node_modules]',
  '      - store_artifacts:',
  '          path: /tmp/artifacts',
  '      - store_test_results:',
  '          path: /tmp/test-results',
  '      - persist_to_workspace:',
  '          root: .',
  '          paths: [dist]',
  '      - greet:',
  '          to: greet-arg-secret-value',
  '      - node/install-packages',
  '  test:',
  '    executor: node-exec',
  '    steps:',
  '      - attach_workspace:',
  '          at: /tmp/workspace',
  '      - run: npm run e2e',
  '  deploy:',
  '    machine:',
  '      image: ubuntu-2204:2024.01.1',
  '    resource_class: large',
  '    steps:',
  '      - add_ssh_keys:',
  '          fingerprints: ["aa:bb:fingerprint-secret-value"]',
  '      - run: ./deploy.sh --token deploy-secret-value',
  'workflows:',
  '  build_and_test:',
  '    jobs:',
  '      - build',
  '      - test:',
  '          requires: [build]',
  '          context: [my-context]',
  '          filters:',
  '            branches:',
  '              only: main',
  '      - hold:',
  '          type: approval',
  '          requires: [test]',
  '      - deploy:',
  '          requires: [hold]',
  '    triggers:',
  '      - schedule:',
  '          cron: "0 0 * * *"',
  '          filters:',
  '            branches:',
  '              only: main',
].join('\n');

const SECRETS = [
  'default-secret-value',
  'greet-secret-value',
  'hello-secret-value',
  'docker-secret-value',
  'api-secret-value',
  'token-secret-value',
  'greet-arg-secret-value',
  'fingerprint-secret-value',
  'deploy-secret-value',
];

function assertNoSecrets(spoken: string): void {
  for (const secret of SECRETS) {
    assert.ok(!spoken.includes(secret), `secret leaked: ${secret}`);
  }
}

test('explain: version, orbs, executors, jobs, workflows, schedule', () => {
  const spoken = formatCircleCiExplain(CONFIG);
  assert.match(spoken, /This is config\.yml, a CircleCI config, version 2\.1\./);
  assert.match(spoken, /node is circleci\/node version 7\.1\.0/);
  assert.match(spoken, /aws is circleci\/aws-cli version 4\.1\.3/);
  assert.match(spoken, /Orbs are named only, not fetched/);
  assert.match(
    spoken,
    /Executors: node-exec \(docker image cimg\/node:20\.11, resource class medium\)/,
  );
  assert.match(spoken, /There are 3 jobs in total: build, test and deploy/);
  assert.match(
    spoken,
    /build_and_test \(4 jobs, approval hold, a schedule trigger, cron 0 0 \* \* \*, only on main\)/,
  );
  assert.match(spoken, /Reusable commands: greet \(parameters: to \(string\)\)/);
  assert.match(
    spoken,
    /Pipeline parameters: run_tests \(boolean\) and deploy_target \(string\)/,
  );
  assert.match(spoken, /I do not read parameter defaults/);
  assert.match(spoken, /I did not trigger a pipeline; this is read-only and offline/);
  assertNoSecrets(spoken);

  const parsed = parseCircleCi(CONFIG);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.info.version, '2.1');
    assert.equal(parsed.info.orbs.length, 2);
    assert.equal(parsed.info.jobs.length, 3);
    assert.equal(parsed.info.workflows[0].triggers[0].cron, '0 0 * * *');
  }
});

test('explain: setup config, no orbs, no workflows, orb job references', () => {
  const spoken = formatCircleCiExplain(
    [
      'version: 2.1',
      'setup: true',
      'jobs:',
      '  setup-job:',
      '    docker: [{image: cimg/base:stable}]',
      '    steps: [checkout]',
      'workflows:',
      '  setup-workflow:',
      '    jobs:',
      '      - setup-job',
      '      - continuation/continue',
    ].join('\n'),
  );
  assert.match(spoken, /setup, or dynamic, config/);
  assert.match(spoken, /There are no orbs/);
  assert.match(spoken, /No reusable executors are defined/);
  assert.match(spoken, /No schedule triggers are written/);
  assert.match(
    spoken,
    /also reference continuation\/continue, which is not a job defined in this file/,
  );

  const bare = formatCircleCiExplain('jobs:\n  build:\n    steps: [checkout]');
  assert.match(bare, /with no version written/);
  assert.match(bare, /No workflows are written/);
  assert.match(bare, /There are no reusable commands/);
  assert.match(bare, /There are no pipeline parameters/);
});

test('list: images, resource class, parallelism, membership, requires', () => {
  const spoken = formatCircleCiJobs(CONFIG);
  assert.match(spoken, /This CircleCI config has 3 jobs\./);
  assert.match(
    spoken,
    /Job build, docker images cimg\/node:20\.11 and cimg\/postgres:15, resource class large, parallelism 4, in workflow build_and_test\./,
  );
  // The named executor's image and resource class are inherited.
  assert.match(
    spoken,
    /Job test, on executor node-exec, docker image cimg\/node:20\.11, resource class medium, in workflow build_and_test, requires build, contexts my-context, only on branch main\./,
  );
  assert.match(
    spoken,
    /Job deploy, machine image ubuntu-2204:2024\.01\.1, resource class large, in workflow build_and_test, requires hold\./,
  );
  assert.match(spoken, /Approval steps.*: hold \(build_and_test\)/);
  assertNoSecrets(spoken);
});

test('list: long job lists are capped with the rest counted', () => {
  const many = ['version: 2.1', 'jobs:'];
  for (let i = 1; i <= 15; i += 1) {
    many.push(`  job${i}:`, '    docker: [{image: cimg/base:stable}]', '    steps: [checkout]');
  }
  const spoken = formatCircleCiJobs(many.join('\n'));
  assert.match(spoken, /has 15 jobs/);
  assert.match(spoken, /Job job12/);
  assert.ok(!spoken.includes('Job job13'), 'past the cap is counted, not named');
  assert.match(spoken, /And 3 more jobs\./);
});

test('job: steps summarized, cache keys named, names only', () => {
  const spoken = formatCircleCiJob(CONFIG, 'build');
  assert.match(
    spoken,
    /Job build, docker images cimg\/node:20\.11 and cimg\/postgres:15, resource class large, parallelism 4, working directory ~\/repo\./,
  );
  assert.match(spoken, /It is in workflow build_and_test\./);
  assert.match(
    spoken,
    /Environment variables set, names only: API_KEY and NODE_ENV/,
  );
  assert.match(spoken, /1\. checkout, fetching the code/);
  assert.match(
    spoken,
    /setup_remote_docker, preparing a remote Docker, version 20\.10\.14, docker layer caching on/,
  );
  assert.match(spoken, /run: 1 command, starting with npm/);
  assert.match(spoken, /run named "Run tests": 2 commands, starting with npm and npm/);
  assert.match(
    spoken,
    /restore_cache, keys: v1-deps-\(checksum of package-lock\.json\) and v1-deps-\(branch name\); keys are named as written, not expanded/,
  );
  assert.match(
    spoken,
    /save_cache, key: v1-deps-\(checksum of package-lock\.json\), paths: node_modules/,
  );
  assert.match(spoken, /store_artifacts, path \/tmp\/artifacts/);
  assert.match(spoken, /store_test_results, path \/tmp\/test-results/);
  assert.match(spoken, /persist_to_workspace, root \., paths: dist/);
  assert.match(spoken, /reusable command greet with parameters to, which has 1 step/);
  assert.match(spoken, /orb step node\/install-packages/);
  assert.match(spoken, /I never read full commands aloud/);
  assertNoSecrets(spoken);
});

test('job: attach workspace, ssh fingerprints counted, not found', () => {
  const testJob = formatCircleCiJob(CONFIG, 'test');
  assert.match(testJob, /attach_workspace at \/tmp\/workspace/);
  assert.match(testJob, /requires build/);
  assertNoSecrets(testJob);

  const deploy = formatCircleCiJob(CONFIG, 'deploy');
  assert.match(deploy, /add_ssh_keys with 1 fingerprint, which I never read aloud/);
  assert.match(deploy, /starting with deploy\.sh/);
  assertNoSecrets(deploy);

  const missing = formatCircleCiJob(CONFIG, 'nope');
  assert.match(missing, /could not find a job called nope/);
  assert.match(missing, /The jobs are: build, test and deploy/);
  assertNoSecrets(missing);
});

test('job: separator-insensitive spoken name finds the job', () => {
  const spoken = formatCircleCiJob(
    'version: 2.1\njobs:\n  build-app:\n    docker: [{image: cimg/base:stable}]\n    steps: [checkout]',
    'build app',
  );
  assert.match(spoken, /Job build-app/);
});

test('malformed file is unreadable, with its line', () => {
  const spoken = formatCircleCiExplain('jobs:\n\t- bad');
  assert.match(spoken, /config\.yml is unreadable: the YAML is not valid at line 2/);
  assert.match(spoken, /I did not trigger a pipeline/);
  assert.match(formatCircleCiJobs('jobs:\n\t- bad'), /is unreadable/);
  assert.match(formatCircleCiJob('jobs:\n\t- bad', 'build'), /is unreadable/);
  assert.equal(parseCircleCi('jobs:\n\t- bad').ok, false);
});

test('config paths and refusal messages', () => {
  assert.equal(isCircleCiConfigPath('/repo/.circleci/config.yml'), true);
  assert.equal(isCircleCiConfigPath('/repo/.circleci/config.yaml'), true);
  assert.equal(isCircleCiConfigPath('C:\\repo\\.circleci\\config.yml'), true);
  assert.equal(isCircleCiConfigPath('.circleci/config.yml'), true);
  assert.equal(isCircleCiConfigPath('/repo/config.yml'), false);
  assert.equal(isCircleCiConfigPath('/repo/.circleci/other.yml'), false);
  assert.equal(isCircleCiConfigPath('/repo/.circleci/config.yml.bak'), false);
  assert.match(formatCircleCiNoFile('script.py'), /beside script\.py/);
  assert.match(formatCircleCiNoFile('script.py'), /\.circleci\/config\.yml/);
  assert.match(formatCircleCiTooLarge('config.yml'), /over one megabyte/);
});

test('hindi: explain, list and job answers in Devanagari', () => {
  const explain = formatCircleCiExplain(CONFIG, 'hi');
  assert.match(explain, /यह config\.yml है, एक CircleCI config, version 2\.1।/);
  assert.match(explain, /कुल 3 jobs हैं/);
  assert.match(explain, /मैंने कोई pipeline नहीं चलाया/);
  assertNoSecrets(explain);

  const list = formatCircleCiJobs(CONFIG, 'hi');
  assert.match(list, /इस CircleCI config में 3 jobs हैं।/);
  assert.match(list, /workflow build_and_test में/);
  assertNoSecrets(list);

  const job = formatCircleCiJob(CONFIG, 'build', 'hi');
  assert.match(job, /job build/);
  assert.match(job, /पूरी commands मैं कभी नहीं पढ़ता।/);
  assertNoSecrets(job);
});

test('phrases: english explain, list and job', () => {
  const cases: [string, object][] = [
    ['explain this circleci config', { type: 'explainCircleCi', language: 'en' }],
    ['explain this circle ci config', { type: 'explainCircleCi', language: 'en' }],
    ['list circleci jobs', { type: 'listCircleCiJobs', language: 'en' }],
    [
      'what jobs are in this circleci config',
      { type: 'listCircleCiJobs', language: 'en' },
    ],
    [
      'what does the build job do in circleci',
      { type: 'explainCircleCiJob', job: 'build', language: 'en' },
    ],
    [
      'what does the deploy production job do in circle ci',
      { type: 'explainCircleCiJob', job: 'deploy production', language: 'en' },
    ],
    [
      'explain the circleci build job',
      { type: 'explainCircleCiJob', job: 'build', language: 'en' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: hindi and hinglish', () => {
  const cases: [string, object][] = [
    ['circleci config samjhao', { type: 'explainCircleCi', language: 'hi' }],
    ['यह circleci समझाओ', { type: 'explainCircleCi', language: 'hi' }],
    ['circleci jobs batao', { type: 'listCircleCiJobs', language: 'hi' }],
    ['circleci के jobs बताओ', { type: 'listCircleCiJobs', language: 'hi' }],
    [
      'circleci ka build job samjhao',
      { type: 'explainCircleCiJob', job: 'build', language: 'hi' },
    ],
    [
      'build job circleci mein kya karta hai',
      { type: 'explainCircleCiJob', job: 'build', language: 'hi' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this circleci config',
    'never list circleci jobs',
    'do not explain the circleci build job',
    'circleci config mat samjhao',
    'circleci jobs mat batao',
    'circleci ka build job mat samjhao',
    'circleci config मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  // The bare pipeline and job forms stay GitLab's.
  assert.deepEqual(parseVoiceCommand('explain this pipeline'), {
    type: 'explainGitlabCi',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does the build job do'), {
    type: 'explainGitlabJob',
    job: 'build',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list gitlab jobs'), {
    type: 'listGitlabJobs',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list azure jobs'), {
    type: 'listAzureJobs',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list jenkins stages'), {
    type: 'listJenkinsStages',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('explain this workflow'), {
    type: 'explainWorkflow',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what jobs are in this workflow'), {
    type: 'workflowJobs',
    language: 'en',
  });
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.notEqual(
    parseVoiceCommand('explain this circleci config with ai').type,
    'explainCircleCi',
  );
});

test('help: circleci aliases reach git, overview and topics under cap', () => {
  assert.match(formatHelp('circleci'), /explain this workflow/);
  assert.match(formatHelp('circle ci'), /explain this workflow/);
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
  assert.match(readme, /CircleCI config reader by voice/);
});
