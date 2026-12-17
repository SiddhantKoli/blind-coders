/**
 * pre-commit config reader tests — repo/hook counts, default
 * stages and language versions, the ci section (autofix and
 * skip named), the top-level exclude pattern, hooks listed
 * per repo with the repo spoken as host only (credentials,
 * path and query stripped), rev, stages, args as a count,
 * files/exclude patterns named, a local hook's entry as its
 * first program only, and what runs on commit split into
 * explicit, default_stages, pre-commit-default, manual-only
 * and other-stage hooks. Plus phrase parsing with negations
 * refused and neighbours (what changed, commit phrases,
 * explain this file, what keys are here) not hijacked, help
 * lengths, and every stated README command total matching
 * package.json. Plain node:test; editor wiring (discovery
 * walking up) is covered in simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatPrecommitCommitHooks,
  formatPrecommitExplain,
  formatPrecommitHooks,
  formatPrecommitNoFile,
  formatPrecommitTooLarge,
  isPrecommitName,
  parsePrecommit,
  repoHost,
} from '../precommitPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const CONFIG = [
  'default_stages: [commit, push]',
  'default_language_version:',
  '  python: python3.11',
  '  node: 20.0.0',
  "exclude: '^docs/'",
  'ci:',
  '  autofix_prs: true',
  '  autoupdate_schedule: weekly',
  '  skip: [check-yaml]',
  'repos:',
  '  - repo: https://user:repo-secret-value@github.com/pre-commit/pre-commit-hooks?token=query-secret-value',
  '    rev: v4.5.0',
  '    hooks:',
  '      - id: trailing-whitespace',
  '      - id: check-yaml',
  '        stages: [commit]',
  '        args: [--unsafe, --flag]',
  "        files: '\\.yaml$'",
  "        exclude: '^vendor/'",
  '      - id: manual-thing',
  '        stages: [manual]',
  '  - repo: local',
  '    hooks:',
  '      - id: my-check',
  '        name: My Check',
  '        entry: python scripts/check.py --token entry-secret-value',
  '        language: python',
  '        stages: [push]',
  '      - id: local-default',
  '        entry: ./run.sh --secret entry-secret-value',
  '        language: script',
].join('\n');

const SECRETS = [
  'repo-secret-value',
  'query-secret-value',
  'entry-secret-value',
  'pre-commit/pre-commit-hooks',
];

function assertNoSecrets(spoken: string): void {
  for (const secret of SECRETS) {
    assert.ok(!spoken.includes(secret), `secret leaked: ${secret}`);
  }
}

test('explain: counts, defaults, ci autofix/skip, exclude', () => {
  const spoken = formatPrecommitExplain(CONFIG);
  assert.match(
    spoken,
    /This is \.pre-commit-config\.yaml, a pre-commit config\./,
  );
  assert.match(spoken, /2 repos and 5 hooks in total, 1 of them local/);
  assert.match(spoken, /default stages are set to commit and push/);
  assert.match(
    spoken,
    /Default language versions: python python3\.11 and node 20\.0\.0/,
  );
  assert.match(spoken, /A ci section is present: autofix_prs is on/);
  assert.match(spoken, /hooks skipped in ci: check-yaml/);
  assert.match(spoken, /autoupdate schedule weekly/);
  assert.match(spoken, /top-level exclude pattern is present: \^docs\//);
  assert.match(
    spoken,
    /I did not install or run any hooks; this is read-only and offline/,
  );
  assertNoSecrets(spoken);
});

test('explain: no defaults, no ci, no exclude said plainly', () => {
  const spoken = formatPrecommitExplain(
    [
      'repos:',
      '  - repo: https://github.com/psf/black',
      '    rev: 24.1.0',
      '    hooks:',
      '      - id: black',
    ].join('\n'),
  );
  assert.match(spoken, /1 repo and 1 hook in total/);
  assert.match(
    spoken,
    /No default_stages are set, so hooks with no stages of their own run at pre-commit's default stages/,
  );
  assert.match(spoken, /No default language version is set/);
  assert.match(spoken, /There is no ci section/);
  assert.match(spoken, /no top-level exclude pattern/);
});

test('list: host only, rev, stages, args count, patterns, entry program', () => {
  const spoken = formatPrecommitHooks(CONFIG);
  assert.match(spoken, /has 2 repos and 5 hooks/);
  assert.match(spoken, /Repo 1, a repo from github\.com, rev v4\.5\.0, 3 hooks:/);
  assert.match(spoken, /trailing-whitespace/);
  assert.match(
    spoken,
    /check-yaml \(stages commit; 2 args; files \\\.yaml\$; exclude \^vendor\/\)/,
  );
  assert.match(spoken, /manual-thing \(stages manual\)/);
  assert.match(spoken, /Repo 2, a local repo, 2 hooks:/);
  assert.match(
    spoken,
    /my-check \(stages push; language python; entry starts with python\)/,
  );
  assert.match(spoken, /local-default \(language script; entry starts with run\.sh\)/);
  assertNoSecrets(spoken);
});

test('repo host: credentials, path, query and port stripped', () => {
  assert.equal(
    repoHost('https://user:pass@github.com/org/repo.git?token=x'),
    'github.com',
  );
  assert.equal(repoHost('git@github.com:org/repo.git'), 'github.com');
  assert.equal(repoHost('ssh://git@gitlab.example.com:2222/org/repo'), 'gitlab.example.com');
  assert.equal(repoHost('github.com/org/repo'), 'github.com');
  assert.equal(repoHost('local'), undefined);
  assert.equal(repoHost('meta'), undefined);
  assert.equal(repoHost('../local-hooks'), undefined);
  assert.equal(repoHost('/abs/path/hooks'), undefined);
});

test('list: long hook and repo lists are capped, rest counted', () => {
  const lines = ['repos:'];
  for (let repo = 1; repo <= 12; repo += 1) {
    lines.push(
      `  - repo: https://github.com/org/repo${repo}`,
      '    rev: v1',
      '    hooks:',
    );
    for (let hook = 1; hook <= 15; hook += 1) {
      lines.push(`      - id: hook-${repo}-${hook}`);
    }
  }
  const spoken = formatPrecommitHooks(lines.join('\n'));
  assert.match(spoken, /has 12 repos and 180 hooks/);
  assert.match(spoken, /hook-1-12/);
  assert.ok(!spoken.includes('hook-1-13'), 'past the cap is counted');
  assert.match(spoken, /and 3 more hooks/);
  assert.match(spoken, /And 2 more repos\./);
});

test('commit: explicit, default_stages, manual-only, other stages', () => {
  const spoken = formatPrecommitCommitHooks(CONFIG);
  assert.match(spoken, /^3 hooks run on commit\./);
  assert.match(spoken, /With commit in their stages: check-yaml\./);
  assert.match(
    spoken,
    /no stages of their own, so default_stages \(commit and push\) applies and includes commit: trailing-whitespace and local-default\./,
  );
  assert.match(
    spoken,
    /Manual-only hooks, which do not run on commit by themselves: manual-thing\./,
  );
  assert.match(spoken, /Only on other stages: my-check \(push\)\./);
  assert.match(
    spoken,
    /check-yaml is skipped in ci, but that only stops pre-commit\.ci, not your local commit/,
  );
  assertNoSecrets(spoken);
});

test('commit: no stages and no default_stages means pre-commit default', () => {
  const spoken = formatPrecommitCommitHooks(
    [
      'repos:',
      '  - repo: https://github.com/psf/black',
      '    rev: 24.1.0',
      '    hooks:',
      '      - id: black',
      '      - id: push-only',
      '        stages: [pre-push]',
      '      - id: new-spelling',
      '        stages: [pre-commit]',
    ].join('\n'),
  );
  assert.match(spoken, /^2 hooks run on commit\./);
  assert.match(spoken, /With commit in their stages: new-spelling\./);
  assert.match(
    spoken,
    /no stages of their own and no default_stages set, so pre-commit's default stages apply, which include commit: black\./,
  );
  assert.match(spoken, /Only on other stages: push-only \(pre-push\)\./);
});

test('commit: default_stages without commit keeps unstaged hooks off', () => {
  const spoken = formatPrecommitCommitHooks(
    [
      'default_stages: [push]',
      'repos:',
      '  - repo: local',
      '    hooks:',
      '      - id: unstaged',
      '        entry: ./check.sh',
      '        language: script',
    ].join('\n'),
  );
  assert.match(spoken, /^0 hooks run on commit\./);
  assert.match(
    spoken,
    /default_stages \(push\) does not include commit, so they do not run on commit: unstaged\./,
  );
});

test('malformed YAML and empty file are unreadable, with line', () => {
  const spoken = formatPrecommitExplain('repos:\n\t- bad');
  assert.match(
    spoken,
    /\.pre-commit-config\.yaml is unreadable: the YAML is not valid at line 2/,
  );
  assert.match(spoken, /I did not install or run any hooks/);
  assert.match(formatPrecommitHooks('repos:\n\t- bad'), /is unreadable/);
  assert.match(formatPrecommitCommitHooks('repos:\n\t- bad'), /is unreadable/);
  assert.match(formatPrecommitExplain(''), /is unreadable/);
  assert.equal(parsePrecommit('repos:\n\t- bad').ok, false);
  const parsed = parsePrecommit(CONFIG);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.info.hookCount, 5);
    assert.equal(parsed.info.repos[0].host, 'github.com');
    assert.deepEqual(parsed.info.ciSkip, ['check-yaml']);
  }
});

test('file names and refusal messages', () => {
  assert.equal(isPrecommitName('.pre-commit-config.yaml'), true);
  assert.equal(isPrecommitName('/repo/.pre-commit-config.yml'), true);
  assert.equal(isPrecommitName('C:\\repo\\.pre-commit-config.yaml'), true);
  assert.equal(isPrecommitName('pre-commit-config.yaml'), false);
  assert.equal(isPrecommitName('.pre-commit-config.yaml.bak'), false);
  assert.match(formatPrecommitNoFile('script.py'), /beside script\.py/);
  assert.match(
    formatPrecommitTooLarge('.pre-commit-config.yaml'),
    /over one megabyte/,
  );
});

test('hindi: explain, list and commit answers in Devanagari', () => {
  const explain = formatPrecommitExplain(CONFIG, 'hi');
  assert.match(explain, /यह \.pre-commit-config\.yaml है, एक pre-commit config।/);
  assert.match(explain, /इसमें 2 repos और कुल 5 hooks हैं/);
  assert.match(explain, /ci section मौजूद है: autofix_prs चालू है/);
  assert.match(explain, /मैंने कोई hook install या run नहीं किया/);
  assertNoSecrets(explain);

  const list = formatPrecommitHooks(CONFIG, 'hi');
  assert.match(list, /इस pre-commit config में 2 repos और 5 hooks हैं।/);
  assert.match(list, /github\.com से repo/);
  assertNoSecrets(list);

  const commit = formatPrecommitCommitHooks(CONFIG, 'hi');
  assert.match(commit, /^Commit पर 3 hooks चलते हैं।/);
  assert.match(commit, /Manual-only hooks, जो अपने आप commit पर नहीं चलते: manual-thing।/);
  assertNoSecrets(commit);
});

test('phrases: english explain, list and commit', () => {
  const cases: [string, object][] = [
    [
      'explain this pre-commit config',
      { type: 'explainPrecommitConfig', language: 'en' },
    ],
    [
      'explain precommit config',
      { type: 'explainPrecommitConfig', language: 'en' },
    ],
    ['list pre-commit hooks', { type: 'listPrecommitHooks', language: 'en' }],
    [
      'what hooks are in this pre-commit config',
      { type: 'listPrecommitHooks', language: 'en' },
    ],
    [
      'what hooks run on commit',
      { type: 'precommitHooksOnCommit', language: 'en' },
    ],
    [
      'which pre-commit hooks run on commit',
      { type: 'precommitHooksOnCommit', language: 'en' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: hindi and hinglish', () => {
  const cases: [string, object][] = [
    [
      'pre-commit config samjhao',
      { type: 'explainPrecommitConfig', language: 'hi' },
    ],
    ['यह pre-commit समझाओ', { type: 'explainPrecommitConfig', language: 'hi' }],
    [
      'यह pre-commit config समझाओ',
      { type: 'explainPrecommitConfig', language: 'hi' },
    ],
    ['pre-commit hooks batao', { type: 'listPrecommitHooks', language: 'hi' }],
    [
      'pre-commit के hooks बताओ',
      { type: 'listPrecommitHooks', language: 'hi' },
    ],
    [
      'commit par kaun se hooks chalte hain',
      { type: 'precommitHooksOnCommit', language: 'hi' },
    ],
    [
      'commit पर कौन से hooks चलते हैं',
      { type: 'precommitHooksOnCommit', language: 'hi' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this pre-commit config',
    'never list pre-commit hooks',
    'do not tell me what hooks run on commit',
    'pre-commit config mat samjhao',
    'pre-commit hooks mat batao',
    'commit par hooks mat batao',
    'pre-commit मत समझाओ',
    'pre-commit hooks मत बताओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.deepEqual(parseVoiceCommand('what changed'), { type: 'gitStatus' });
  assert.deepEqual(parseVoiceCommand('commit with message fix hooks'), {
    type: 'gitCommit',
    message: 'fix hooks',
  });
  assert.equal(parseVoiceCommand('commit fix hooks').type, 'gitCommit');
  assert.equal(parseVoiceCommand('last commits').type, 'gitLastCommits');
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.deepEqual(parseVoiceCommand('what keys are here'), {
    type: 'listDataKeys',
    language: 'en',
  });
  assert.notEqual(
    parseVoiceCommand('explain this pre-commit config with ai').type,
    'explainPrecommitConfig',
  );
});

test('help: pre-commit aliases reach git, overview and topics under cap', () => {
  assert.match(formatHelp('pre-commit'), /explain this workflow/);
  assert.match(formatHelp('precommit'), /explain this workflow/);
  assert.match(formatHelp('hooks'), /explain this workflow/);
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
  assert.match(readme, /pre-commit config reader by voice/);
});
