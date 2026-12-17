/**
 * Ansible playbook reader tests — plays with hosts, become,
 * task/handler counts, roles applied, tags capped, var NAMES
 * only (secret-looking values and vault values never in any
 * output, a whole vault file named encrypted and never read
 * further), tasks in order with short module names, loops,
 * blocks and when conditions, roles from the playbook plus
 * requirements.yml plus local roles/, includes followed one
 * level or named not followed, malformed YAML named
 * unreadable. Plus phrase parsing with negations refused and
 * neighbours (k8s/GitLab phrases, explain this file, what keys
 * are here, list tasks) not hijacked, help lengths, and every
 * stated README command total matching package.json. Plain
 * node:test; editor wiring (discovery walking up, include
 * reading) is covered in simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  ansibleLocalIncludes,
  formatAnsibleExplain,
  formatAnsibleNoFile,
  formatAnsibleRoles,
  formatAnsibleTasks,
  formatAnsibleTooLarge,
  formatAnsibleVault,
  isAnsiblePlaybookName,
  isAnsibleRoleTasksPath,
  isAnsibleVault,
  looksLikeAnsiblePlaybook,
  looksLikeAnsibleTasks,
  parseAnsible,
  parseAnsibleRequirements,
  shortModuleName,
} from '../ansiblePure';
import type { AnsibleContext } from '../ansiblePure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const PLAYBOOK = [
  '- name: Deploy web',
  '  hosts: webservers',
  '  become: true',
  '  become_user: deploy',
  '  vars:',
  '    app_port: 8080',
  '    db_password: plain-secret-value',
  '    api_key: !vault |',
  '      $ANSIBLE_VAULT;1.1;AES256',
  '      616263646566',
  '    token_value:',
  '      __ansible_vault: vault-secret-value',
  '  vars_files:',
  '    - vars/secrets.yml',
  '  roles:',
  '    - common',
  '    - role: geerlingguy.nginx',
  '      tags: [web]',
  '  pre_tasks:',
  '    - name: Check disk',
  '      ansible.builtin.command: df -h',
  '  tasks:',
  '    - name: Copy config',
  '      ansible.builtin.copy:',
  '        src: app.conf',
  '        dest: /etc/app.conf',
  '      notify: Restart app',
  '      tags: [config, deploy]',
  '    - name: Install packages',
  '      ansible.builtin.package:',
  '        name: "{{ item }}"',
  '      loop: [nginx, curl]',
  "      when: ansible_os_family == 'Debian'",
  '    - name: Long condition task',
  '      ansible.builtin.debug:',
  '        msg: hi',
  '      when:',
  "        - ansible_distribution == 'Ubuntu' and ansible_distribution_version is version('22.04', '>=')",
  '        - app_port > 0',
  '    - block:',
  '        - name: Inner task',
  '          ansible.builtin.service:',
  '            name: app',
  '            state: started',
  '      rescue:',
  '        - name: Rescue task',
  '          ansible.builtin.debug:',
  '            msg: oops',
  '      always:',
  '        - name: Always task',
  '          ansible.builtin.debug:',
  '            msg: done',
  '    - name: Extra tasks',
  '      ansible.builtin.include_tasks: tasks/extra.yml',
  '    - name: Templated tasks',
  '      ansible.builtin.import_tasks: "tasks/{{ env_name }}.yml"',
  '    - name: Apply app role',
  '      ansible.builtin.include_role:',
  '        name: appserver',
  '  handlers:',
  '    - name: Restart app',
  '      ansible.builtin.service:',
  '        name: app',
  '        state: restarted',
  '- name: Database tier',
  '  hosts: dbservers',
  '  tasks:',
  '    - name: Ping db',
  '      ansible.builtin.ping:',
  '- import_playbook: other.yml',
].join('\n');

const REQUIREMENTS = [
  'roles:',
  '  - name: geerlingguy.docker',
  '    version: 7.0.0',
  '  - src: https://example.com/role.git?token=req-secret-value',
  '    name: custom.role',
  'collections:',
  '  - name: community.general',
  '  - ansible.posix',
].join('\n');

const SECRETS = [
  'plain-secret-value',
  'vault-secret-value',
  '616263646566',
  'req-secret-value',
];

function assertNoSecrets(spoken: string): void {
  for (const secret of SECRETS) {
    assert.ok(!spoken.includes(secret), `secret leaked: ${secret}`);
  }
}

const CONTEXT: AnsibleContext = {
  requirementsText: REQUIREMENTS,
  requirementsName: 'requirements.yml',
  localRoles: ['common', 'appserver'],
  included: [
    {
      name: 'tasks/extra.yml',
      kind: 'include_tasks',
      text: [
        '- name: Extra one',
        '  ansible.builtin.debug:',
        '    msg: extra',
      ].join('\n'),
    },
    {
      name: 'tasks/template.yml',
      kind: 'import_tasks',
      problem: 'templated',
    },
    {
      name: 'other.yml',
      kind: 'import_playbook',
      text: ['- name: Other', '  hosts: all', '  tasks: []'].join('\n'),
    },
  ],
};

test('detection: playbook, tasks file, names, vault header', () => {
  assert.equal(looksLikeAnsiblePlaybook(PLAYBOOK), true);
  assert.equal(looksLikeAnsibleTasks(PLAYBOOK), false);
  const tasksFile = [
    '- name: One',
    '  ansible.builtin.debug:',
    '    msg: hi',
  ].join('\n');
  assert.equal(looksLikeAnsibleTasks(tasksFile), true);
  assert.equal(looksLikeAnsiblePlaybook(tasksFile), false);
  assert.equal(looksLikeAnsiblePlaybook('key: value'), false);
  assert.equal(isAnsiblePlaybookName('site.yml'), true);
  assert.equal(isAnsiblePlaybookName('main.yaml'), true);
  assert.equal(isAnsiblePlaybookName('other.yml'), false);
  assert.equal(
    isAnsibleRoleTasksPath('/ws/roles/web/tasks/main.yml'),
    true,
  );
  assert.equal(isAnsibleRoleTasksPath('/ws/tasks/main.yml'), false);
  assert.equal(shortModuleName('ansible.builtin.copy'), 'copy');
  assert.equal(shortModuleName('copy'), 'copy');
  assert.equal(
    isAnsibleVault('$ANSIBLE_VAULT;1.1;AES256\n616263'),
    true,
  );
  assert.equal(isAnsibleVault(PLAYBOOK), false);
});

test('explain: plays, hosts, become, counts, roles, tags, var names only', () => {
  const spoken = formatAnsibleExplain(PLAYBOOK, 'en', 'site.yml', CONTEXT);
  assert.match(spoken, /site\.yml is an Ansible playbook with 2 plays/);
  assert.match(
    spoken,
    /Play 1, "Deploy web" runs on hosts webservers; become is on, as user deploy \(sudo\)/,
  );
  assert.match(spoken, /10 tasks and 1 handler/);
  assert.match(spoken, /roles applied: common and geerlingguy\.nginx/);
  assert.match(spoken, /var names: app_port and db_password \(values not read\)/);
  assert.match(spoken, /vault vars: api_key and token_value/);
  assert.match(spoken, /vars_files: vars\/secrets\.yml/);
  assert.match(spoken, /Play 2, "Database tier" runs on hosts dbservers/);
  assert.match(spoken, /Tags: config and deploy/);
  assert.match(spoken, /include_tasks tasks\/extra\.yml read, with 1 task/);
  assert.match(spoken, /named only, not followed \(the path is templated\)/);
  assert.match(spoken, /import_playbook other\.yml read, with 1 play/);
  assert.match(spoken, /roles folder beside it holds 2 local roles: common and appserver/);
  assert.match(spoken, /I did not run Ansible or connect anywhere; this is read-only and offline/);
  assertNoSecrets(spoken);
});

test('explain: tasks file and hindi', () => {
  const tasksFile = [
    '- name: One',
    '  ansible.builtin.copy:',
    '    src: a',
    '    dest: b',
    '- name: Two',
    '  ansible.builtin.debug:',
    '    msg: hi',
  ].join('\n');
  const spoken = formatAnsibleExplain(tasksFile, 'en', 'main.yml');
  assert.match(spoken, /main\.yml is an Ansible tasks file with 2 tasks/);
  assert.match(spoken, /Modules used: copy and debug/);
  const hindi = formatAnsibleExplain(PLAYBOOK, 'hi', 'site.yml', CONTEXT);
  assert.match(hindi, /site\.yml एक Ansible playbook है, जिसमें 2 plays हैं।/);
  assert.match(hindi, /become चालू है, user deploy \(sudo\)/);
  assert.match(hindi, /मैंने Ansible नहीं चलाया और कहीं connect नहीं किया/);
  assertNoSecrets(hindi);
});

test('tasks: order, short modules, loop, block, when, handlers, includes', () => {
  const spoken = formatAnsibleTasks(PLAYBOOK, 'en', 'site.yml', CONTEXT);
  assert.match(spoken, /site\.yml has 12 tasks, in order:/);
  assert.match(spoken, /1\. Check disk \(module command, pre_tasks\)/);
  assert.match(spoken, /2\. Copy config \(module copy\)/);
  assert.match(
    spoken,
    /3\. Install packages \(module package, with a loop, when: ansible_os_family == 'Debian'\)/,
  );
  assert.match(spoken, /2 when conditions \(long, not read verbatim\)/);
  assert.doesNotMatch(spoken, /ansible_distribution_version is version/);
  assert.match(
    spoken,
    /Inner task \(module service, inside a block with rescue and always\)/,
  );
  assert.match(spoken, /Rescue task/);
  assert.match(spoken, /Always task/);
  assert.match(spoken, /Restart app \(module service, a handler\)/);
  assert.match(spoken, /From tasks\/extra\.yml, 1 task: 1\. Extra one \(module debug\)/);
  assert.match(spoken, /read-only and offline/);
  assertNoSecrets(spoken);
  const hindi = formatAnsibleTasks(PLAYBOOK, 'hi', 'site.yml');
  assert.match(hindi, /site\.yml में 12 tasks हैं, क्रम से:/);
  assert.match(hindi, /loop के साथ/);
  assertNoSecrets(hindi);
});

test('tasks: capped with the rest counted', () => {
  const many = Array.from({ length: 15 }, (_, i) =>
    [`- name: Task ${i + 1}`, '  ansible.builtin.debug:', '    msg: x'].join(
      '\n',
    ),
  ).join('\n');
  const spoken = formatAnsibleTasks(many, 'en', 'main.yml');
  assert.match(spoken, /has 15 tasks/);
  assert.match(spoken, /12\. Task 12/);
  assert.doesNotMatch(spoken, /Task 13/);
  assert.match(spoken, /And 3 more tasks/);
});

test('roles: playbook, requirements with source, collections, local', () => {
  const spoken = formatAnsibleRoles(PLAYBOOK, 'en', 'site.yml', CONTEXT);
  assert.match(
    spoken,
    /Roles from site\.yml: common, geerlingguy\.nginx and appserver/,
  );
  assert.match(
    spoken,
    /Roles from requirements\.yml: geerlingguy\.docker and custom\.role/,
  );
  assert.match(
    spoken,
    /Collections from requirements\.yml: community\.general and ansible\.posix/,
  );
  assert.match(spoken, /Local roles folder: common and appserver/);
  assertNoSecrets(spoken);
  const hindi = formatAnsibleRoles(PLAYBOOK, 'hi', 'site.yml', CONTEXT);
  assert.match(hindi, /site\.yml से roles:/);
  assert.match(hindi, /requirements\.yml से collections:/);
  assertNoSecrets(hindi);
  // Bare-list requirements form.
  assert.deepEqual(parseAnsibleRequirements('- role: one\n- two'), {
    roles: ['one', 'two'],
    collections: [],
  });
});

test('vault file: named encrypted, never read further', () => {
  const vault = [
    '$ANSIBLE_VAULT;1.1;AES256',
    '6162636465666768696a6b6c6d6e6f70',
    'vault-body-secret',
  ].join('\n');
  for (const spoken of [
    formatAnsibleExplain(vault, 'en', 'secrets.yml'),
    formatAnsibleTasks(vault, 'en', 'secrets.yml'),
    formatAnsibleRoles(vault, 'hi', 'secrets.yml'),
    formatAnsibleVault('secrets.yml', 'en'),
  ]) {
    assert.match(spoken, /secrets\.yml is Ansible Vault encrypted|vault encrypted|encrypted है/);
    assert.ok(!spoken.includes('vault-body-secret'));
    assert.ok(!spoken.includes('6162636465666768696a6b6c6d6e6f70'));
  }
  assert.deepEqual(parseAnsible(vault), { ok: false, vault: true });
  // Vault requirements named, not read.
  const spoken = formatAnsibleRoles(PLAYBOOK, 'en', 'site.yml', {
    requirementsVault: true,
    requirementsName: 'requirements.yml',
  });
  assert.match(spoken, /requirements\.yml is vault encrypted, not read further/);
});

test('malformed and non-ansible YAML named unreadable; no file; too large', () => {
  const bad = '- name: Broken\n  hosts: [unclosed\n';
  const spoken = formatAnsibleExplain(bad, 'en', 'site.yml');
  assert.match(spoken, /site\.yml is unreadable: malformed YAML/);
  const notAnsible = formatAnsibleExplain('key: value', 'en', 'site.yml');
  assert.match(notAnsible, /unreadable/);
  assert.match(
    formatAnsibleNoFile('app.py', 'en'),
    /No Ansible playbook found: app\.py does not look like a playbook/,
  );
  assert.match(
    formatAnsibleTooLarge('site.yml', 'en'),
    /site\.yml is over one megabyte, so I did not read it/,
  );
  assert.match(formatAnsibleNoFile(undefined, 'hi'), /कोई Ansible playbook नहीं मिला/);
});

test('local includes extracted capped, templated marked', () => {
  const includes = ansibleLocalIncludes(PLAYBOOK);
  assert.deepEqual(includes, [
    { name: 'tasks/extra.yml', kind: 'include_tasks', templated: false },
    { name: 'tasks/template.yml', kind: 'import_tasks', templated: true },
    { name: 'other.yml', kind: 'import_playbook', templated: false },
  ]);
  assert.deepEqual(ansibleLocalIncludes('key: [unclosed'), []);
});

test('phrases: english', () => {
  const cases: [string, object][] = [
    ['explain this playbook', { type: 'explainAnsiblePlaybook', language: 'en' }],
    ['explain this ansible playbook', { type: 'explainAnsiblePlaybook', language: 'en' }],
    ['what does this playbook do', { type: 'explainAnsiblePlaybook', language: 'en' }],
    ['list ansible tasks', { type: 'listAnsibleTasks', language: 'en' }],
    ['what tasks are in this playbook', { type: 'listAnsibleTasks', language: 'en' }],
    ['what roles does this use', { type: 'listAnsibleRoles', language: 'en' }],
    ['what roles does this playbook use', { type: 'listAnsibleRoles', language: 'en' }],
    ['list ansible roles', { type: 'listAnsibleRoles', language: 'en' }],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: hindi and hinglish', () => {
  const cases: [string, object][] = [
    ['playbook samjhao', { type: 'explainAnsiblePlaybook', language: 'hi' }],
    ['यह playbook समझाओ', { type: 'explainAnsiblePlaybook', language: 'hi' }],
    ['ansible tasks batao', { type: 'listAnsibleTasks', language: 'hi' }],
    ['playbook के tasks बताओ', { type: 'listAnsibleTasks', language: 'hi' }],
    ['ansible roles batao', { type: 'listAnsibleRoles', language: 'hi' }],
    ['इस playbook में कौन से roles हैं', { type: 'listAnsibleRoles', language: 'hi' }],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this playbook',
    'never list ansible tasks',
    'do not list ansible roles',
    'playbook mat samjhao',
    'ansible tasks mat batao',
    'playbook मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.equal(parseVoiceCommand('list tasks').type, 'listTasks');
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.deepEqual(parseVoiceCommand('explain this kubernetes manifest'), {
    type: 'k8sExplain',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('explain this gitlab ci'), {
    type: 'explainGitlabCi',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list gitlab jobs'), {
    type: 'listGitlabJobs',
    language: 'en',
  });
  assert.notEqual(
    parseVoiceCommand('explain this playbook with ai').type,
    'explainAnsiblePlaybook',
  );
});

test('help: ansible aliases reach packages, overview and topics under cap', () => {
  assert.match(formatHelp('ansible'), /list dependencies/);
  assert.match(formatHelp('playbook'), /list dependencies/);
  assert.match(formatHelp('roles'), /list dependencies/);
  assert.ok(formatHelp('packages').length < 500, 'packages under 500');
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
  assert.match(readme, /Ansible playbook reader by voice/);
});
