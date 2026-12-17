/**
 * Git stash reader tests — stash list / stat / name-status /
 * numstat parsers on fixtures (including -z forms, renames,
 * binary and secret-looking files), spoken list/count/show in
 * English and Hinglish, caps, honest refusals, read-only
 * argument building, and phrase parsing with negations refused,
 * mutation asks refused aloud, and neighbours (git status,
 * last commits, list branches) not hijacked. Plain node:test;
 * the git wiring is covered end to end in test/simulate-e2e.cjs
 * with a stubbed git CLI.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStashListArgs,
  buildStashShowArgs,
  classifyStashError,
  formatStashEntries,
  formatStashRefusal,
  formatStashShow,
  mergeStashFiles,
  parseStashEntries,
  parseStashNameStatus,
  parseStashNumstat,
  parseStashStat,
  stashFailure,
} from '../stashPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp, resolveHelpTopic } from '../help';

const LIST = [
  'stash@{0}\x1fOn feature/login: wip login fix\x1f5 minutes ago',
  'stash@{1}\x1fWIP on main: abc1234 add login page\x1f2 days ago',
  'stash@{2}\x1fOn main: experiments\x1f3 weeks ago',
  'junk line',
  '',
].join('\n');

test('stash list: index, branch, message and age split out', () => {
  const entries = parseStashEntries(LIST);
  assert.equal(entries.length, 3);
  assert.deepEqual(entries[0], {
    index: 0,
    ref: 'stash@{0}',
    branch: 'feature/login',
    message: 'wip login fix',
    age: '5 minutes ago',
  });
  // A plain stash: WIP subject, branch still recovered.
  assert.equal(entries[1].branch, 'main');
  assert.equal(entries[1].message, 'WIP: add login page');
  assert.equal(entries[2].age, '3 weeks ago');

  const spoken = formatStashEntries(entries);
  assert.match(
    spoken,
    /^3 stashes, newest first\. Stash 0: on branch feature\/login, wip login fix, 5 minutes ago\. Stash 1: on branch main, WIP: add login page, 2 days ago\./,
  );
  assert.match(spoken, /I only read stashes; I will not apply, pop or drop one\.$/);
  assert.match(formatStashEntries(entries, 'en', true), /^There are 3 stashes\./);
  assert.match(formatStashEntries([entries[0]], 'en', true), /^There is 1 stash\./);
  assert.equal(
    formatStashEntries([]),
    'No stashes. Nothing is stashed.',
  );
});

test('stash list: Hindi answers, cap keeps the total honest', () => {
  const entries = parseStashEntries(LIST);
  assert.match(formatStashEntries(entries, 'hi'), /^3 stash hain, sabse naya pehle\./);
  assert.match(formatStashEntries(entries, 'hi', true), /^3 stash hain\./);
  assert.match(formatStashEntries([], 'hi'), /^Koi stash nahi hai\./);

  const many = parseStashEntries(
    Array.from(
      { length: 9 },
      (_, i) => `stash@{${i}}\x1fOn main: work ${i}\x1f${i + 1} days ago`,
    ).join('\n'),
  );
  const spoken = formatStashEntries(many);
  assert.match(spoken, /^9 stashes, newest first\./);
  assert.match(spoken, /Stash 5:/);
  assert.doesNotMatch(spoken, /Stash 6:/);
  assert.match(spoken, /And 3 more\./);
});

test('stash list: a token in the message is never spoken back', () => {
  const entries = parseStashEntries(
    'stash@{0}\x1fOn main: token ghp_1234567890abcdefghij1234 wip\x1f1 hour ago',
  );
  const spoken = formatStashEntries(entries);
  assert.doesNotMatch(spoken, /ghp_/);
  assert.match(spoken, /\[redacted\]/);
});

const NAME_STATUS_Z =
  'M\0src/auth.ts\0A\0.env\0R100\0src/old name.ts\0src/new name.ts\0D\0gone.txt\0';
const NUMSTAT_Z =
  '3\t1\tsrc/auth.ts\0' +
  '2\t0\t.env\0' +
  '1\t1\t\0src/old name.ts\0src/new name.ts\0' +
  '0\t4\tgone.txt\0';
const STAT = [
  ' .env             | 2 ++',
  ' gone.txt         | 4 ----',
  ' src/auth.ts      | 4 +++-',
  ' src/{old name.ts => new name.ts} | 2 +-',
  ' 4 files changed, 6 insertions(+), 6 deletions(-)',
  '',
].join('\n');

test('stash show parsers: -z name-status/numstat and stat summary', () => {
  const nameStatus = parseStashNameStatus(NAME_STATUS_Z);
  assert.deepEqual(
    nameStatus.map((c) => [c.status, c.path]),
    [
      ['M', 'src/auth.ts'],
      ['A', '.env'],
      ['R', 'src/new name.ts'],
      ['D', 'gone.txt'],
    ],
  );
  assert.equal(nameStatus[2].origPath, 'src/old name.ts');

  const numstat = parseStashNumstat(NUMSTAT_Z);
  assert.equal(numstat.length, 4);
  assert.deepEqual(
    numstat.map((r) => [r.path, r.added, r.deleted]),
    [
      ['src/auth.ts', 3, 1],
      ['.env', 2, 0],
      ['src/new name.ts', 1, 1],
      ['gone.txt', 0, 4],
    ],
  );

  const stat = parseStashStat(STAT);
  assert.equal(stat.fileCount, 4);
  assert.equal(stat.insertions, 6);
  assert.equal(stat.deletions, 6);
  assert.ok(stat.files.includes('src/new name.ts'));

  // Non-z forms parse too, including a binary numstat row.
  assert.deepEqual(parseStashNameStatus('M\ta.txt\nA\tb.txt\n'), [
    { status: 'M', path: 'a.txt' },
    { status: 'A', path: 'b.txt' },
  ]);
  const binary = parseStashNumstat('-\t-\tlogo.png\n');
  assert.equal(binary[0].binary, true);
  assert.equal(binary[0].added, undefined);
  const statOnlyInsertions = parseStashStat(
    ' a.txt | 1 +\n 1 file changed, 1 insertion(+)\n',
  );
  assert.equal(statOnlyInsertions.insertions, 1);
  assert.equal(statOnlyInsertions.deletions, 0);
});

test('stash show: files, totals, secret file named but never read', () => {
  const [entry] = parseStashEntries(LIST);
  const files = mergeStashFiles(
    parseStashNameStatus(NAME_STATUS_Z),
    parseStashNumstat(NUMSTAT_Z),
    parseStashStat(STAT),
  );
  assert.equal(files.length, 4);
  assert.equal(files.find((f) => f.path === '.env')?.secret, true);
  assert.equal(files.find((f) => f.path === 'src/auth.ts')?.secret, false);

  const spoken = formatStashShow(entry, files, parseStashStat(STAT));
  assert.match(
    spoken,
    /^Stash 0: on branch feature\/login, wip login fix, 5 minutes ago\. 4 files changed, 6 insertions, 6 deletions\./,
  );
  assert.match(spoken, /Modified src\/auth\.ts, plus 3 minus 1/);
  assert.match(
    spoken,
    /Added \.env, plus 2 minus 0 \(secret-looking file; its contents were not read\)/,
  );
  assert.match(spoken, /Renamed src\/new name\.ts from src\/old name\.ts/);
  assert.match(spoken, /Deleted gone\.txt, plus 0 minus 4/);

  const hindi = formatStashShow(entry, files, parseStashStat(STAT), 'hi');
  assert.match(hindi, /4 files badli, 6 insertions, 6 deletions/);
  assert.match(hindi, /secret-looking file; iska content nahi padha gaya/);

  // Empty stash and the file cap.
  assert.match(
    formatStashShow(entry, [], parseStashStat('')),
    /No file changes show in it\./,
  );
  const manyFiles = mergeStashFiles(
    parseStashNameStatus(
      Array.from({ length: 11 }, (_, i) => `M\tfile${i}.ts`).join('\n'),
    ),
    [],
    parseStashStat(''),
  );
  const capped = formatStashShow(entry, manyFiles, parseStashStat(''));
  assert.match(capped, /11 files changed/);
  assert.match(capped, /And 3 more\./);
  assert.doesNotMatch(capped, /file8\.ts/);
});

test('read-only argument building: only list/show, index validated', () => {
  assert.deepEqual(buildStashListArgs(), [
    'stash',
    'list',
    '--format=%gd%x1f%gs%x1f%ar',
  ]);
  assert.deepEqual(buildStashShowArgs(0, 'name-status'), [
    'stash',
    'show',
    '--include-untracked',
    '--name-status',
    '-z',
    'stash@{0}',
  ]);
  assert.deepEqual(buildStashShowArgs(2, 'stat'), [
    'stash',
    'show',
    '--include-untracked',
    '--stat=200',
    'stash@{2}',
  ]);
  for (const bad of [-1, 1.5, Number.NaN, 10000]) {
    assert.equal(buildStashShowArgs(bad, 'numstat'), undefined);
  }
});

test('failures and mutation refusals are honest and spoken', () => {
  assert.equal(classifyStashError('fatal: not a git repository'), 'notRepo');
  assert.equal(classifyStashError('error: no stash entries found.'), 'noStashes');
  assert.equal(classifyStashError('fatal: something else'), 'failed');
  assert.match(stashFailure('notRepo'), /not a git repository/);
  assert.match(stashFailure('noFolder', 'hi'), /Koi folder khula nahi hai/);
  assert.match(
    stashFailure('noSuchStash', 'en', 5, 3),
    /There is no stash 5; there are 3 stashes, 0 to 2\./,
  );
  assert.match(stashFailure('noSuchStash', 'hi', 5, 0), /Koi stash nahi hai/);
  for (const action of ['apply', 'pop', 'drop', 'clear', 'create'] as const) {
    assert.match(formatStashRefusal(action), /^I only read stashes by voice, so I will not /);
    assert.match(formatStashRefusal(action, 'hi'), /^Main stash sirf padhta hoon/);
  }
  assert.match(formatStashRefusal('pop'), /will not pop a stash/);
  assert.match(formatStashRefusal('create'), /will not create a stash/);
});

test('phrases: list, count and show in English and Hindi', () => {
  assert.deepEqual(parseVoiceCommand('list stashes'), { type: 'gitStashList' });
  assert.deepEqual(parseVoiceCommand('what is stashed'), { type: 'gitStashList' });
  assert.deepEqual(parseVoiceCommand('how many stashes'), {
    type: 'gitStashList',
    countOnly: true,
  });
  assert.deepEqual(parseVoiceCommand('how many stashes do i have'), {
    type: 'gitStashList',
    countOnly: true,
  });
  assert.deepEqual(parseVoiceCommand('what is in stash 0'), {
    type: 'gitStashShow',
    index: 0,
  });
  assert.deepEqual(parseVoiceCommand('show stash 1'), {
    type: 'gitStashShow',
    index: 1,
  });
  assert.deepEqual(parseVoiceCommand('show stash zero'), {
    type: 'gitStashShow',
    index: 0,
  });
  assert.deepEqual(parseVoiceCommand('what files are in stash two'), {
    type: 'gitStashShow',
    index: 2,
  });
  assert.deepEqual(parseVoiceCommand('show the latest stash'), {
    type: 'gitStashShow',
    index: 0,
  });
  assert.deepEqual(parseVoiceCommand('stash batao'), {
    type: 'gitStashList',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('kitne stash hain'), {
    type: 'gitStashList',
    language: 'hi',
    countOnly: true,
  });
  assert.deepEqual(parseVoiceCommand('stash 0 mein kya hai'), {
    type: 'gitStashShow',
    index: 0,
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('stash ek dikhao'), {
    type: 'gitStashShow',
    index: 1,
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('स्टैश बताओ'), {
    type: 'gitStashList',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('कितने स्टैश हैं'), {
    type: 'gitStashList',
    language: 'hi',
    countOnly: true,
  });
  assert.deepEqual(parseVoiceCommand('स्टैश ० में क्या है'), {
    type: 'gitStashShow',
    index: 0,
    language: 'hi',
  });
});

test('phrases: mutation asks are refused, negations match nothing', () => {
  assert.deepEqual(parseVoiceCommand('pop the stash'), {
    type: 'gitStashRefused',
    action: 'pop',
  });
  assert.deepEqual(parseVoiceCommand('apply stash 0'), {
    type: 'gitStashRefused',
    action: 'apply',
  });
  assert.deepEqual(parseVoiceCommand('drop stash 1'), {
    type: 'gitStashRefused',
    action: 'drop',
  });
  assert.deepEqual(parseVoiceCommand('git stash pop'), {
    type: 'gitStashRefused',
    action: 'pop',
  });
  assert.deepEqual(parseVoiceCommand('clear all stashes'), {
    type: 'gitStashRefused',
    action: 'clear',
  });
  assert.deepEqual(parseVoiceCommand('stash my changes'), {
    type: 'gitStashRefused',
    action: 'create',
  });
  assert.deepEqual(parseVoiceCommand('create a stash'), {
    type: 'gitStashRefused',
    action: 'create',
  });
  assert.deepEqual(parseVoiceCommand('stash pop karo'), {
    type: 'gitStashRefused',
    action: 'pop',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('स्टैश हटाओ'), {
    type: 'gitStashRefused',
    action: 'drop',
    language: 'hi',
  });
  for (const negated of [
    'do not list stashes',
    "don't show stash 0",
    'never pop the stash',
    'stash mat batao',
    'स्टैश मत दिखाओ',
  ]) {
    assert.equal(parseVoiceCommand(negated).type, 'unknown', negated);
  }
  assert.equal(parseVoiceCommand('show stash abc').type, 'unknown');
});

test('phrases: neighbours keep their intents, help reaches stash', () => {
  assert.equal(parseVoiceCommand('git status').type, 'gitStatus');
  assert.equal(parseVoiceCommand('what changed').type, 'gitStatus');
  assert.equal(parseVoiceCommand('last commits').type, 'gitLastCommits');
  assert.equal(parseVoiceCommand('list branches').type, 'gitListBranches');
  assert.equal(parseVoiceCommand('who wrote this line').type, 'gitBlame');
  assert.deepEqual(parseVoiceCommand('help with stash'), {
    type: 'help',
    topic: 'stash',
  });
  assert.equal(resolveHelpTopic('stash')?.id, 'git');
  const gitHelp = formatHelp('git');
  assert.match(gitHelp, /how many stashes/);
  assert.match(gitHelp, /what is in stash 0/);
  assert.ok(gitHelp.length < 500, `git help is ${gitHelp.length} chars`);
  assert.ok(formatHelp().length < 500, 'overview stays one utterance');
});
