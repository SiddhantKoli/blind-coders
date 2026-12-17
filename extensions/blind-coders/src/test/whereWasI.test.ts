/**
 * "Where was I" reorientation tests — briefing builder
 * fixtures (full, empty, partial and unknown snapshots, editor
 * and length caps, dirty/error ranking, secret filenames named
 * generically), git porcelain-v2 parsing, phrases in English,
 * Hinglish and Devanagari Hindi, negations refused, neighbours
 * (where am i, session recap, workspace summary, git status,
 * list tabs) not hijacked, and help caps. Plain node:test; the
 * VS Code wiring is covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  WHERE_WAS_I_EDITOR_CAP,
  WHERE_WAS_I_MAX_CHARS,
  formatNeedsAttention,
  formatOpenRightNow,
  formatWhereWasI,
  parseGitStatusPorcelainV2,
  speakableFileName,
} from '../whereWasIPure';
import type { WhereWasISnapshot } from '../whereWasIPure';
import { parseVoiceCommand } from '../parser';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';

const FULL: WhereWasISnapshot = {
  activeFile: 'src/auth.ts',
  activeLine: 42,
  selectionChars: 18,
  selectionLines: 3,
  openEditors: [
    { name: 'src/auth.ts', dirty: true, active: true },
    { name: 'src/util.ts' },
    { name: 'README.md', dirty: true },
  ],
  unsavedCount: 2,
  diagnostics: {
    errors: 3,
    warnings: 1,
    worstFile: 'src/auth.ts',
    worstErrors: 2,
  },
  git: { branch: 'feature-login', ahead: 2, behind: 1, uncommitted: 4 },
  lastCommand: 'read this line',
  hour: 9,
};

test('briefing: full snapshot, ranked sections, greeting', () => {
  const spoken = formatWhereWasI(FULL);
  assert.match(spoken, /^Good morning\. Here's where you left off\./);
  assert.match(spoken, /You are in src\/auth\.ts, line 42\./);
  assert.match(spoken, /18 characters are selected across 3 lines\./);
  assert.match(
    spoken,
    /Needs attention: 3 errors, worst in src\/auth\.ts with 2; 2 unsaved files; 4 uncommitted changes; 1 warning; the branch is 1 commit behind\./,
  );
  assert.match(spoken, /3 editors open: src\/auth\.ts \(active, unsaved\)/);
  assert.match(spoken, /2 of them are unsaved\./);
  assert.match(
    spoken,
    /Git: on branch feature-login, 2 commits ahead, 1 commit behind, 4 uncommitted changes\./,
  );
  assert.match(spoken, /Your last command was: read this line\./);
  assert.ok(spoken.length <= WHERE_WAS_I_MAX_CHARS);
});

test('briefing: empty snapshot is honest, never all-clear by default', () => {
  const spoken = formatWhereWasI({});
  assert.match(spoken, /Which file is open is not available\./);
  assert.match(spoken, /Nothing needs attention in what could be checked\./);
  assert.match(spoken, /could not be checked, so that part is unknown\./);
  assert.match(spoken, /Which editors are open is not available\./);
  assert.match(spoken, /Git state is not available\./);
  assert.match(spoken, /Your last command is not available\./);
  assert.doesNotMatch(spoken, /working tree is clean/);
});

test('briefing: known-empty snapshot says so plainly', () => {
  const spoken = formatWhereWasI({
    activeFile: null,
    openEditors: [],
    unsavedCount: 0,
    diagnostics: { errors: 0, warnings: 0 },
    git: { branch: 'main', uncommitted: 0 },
    lastCommand: null,
  });
  assert.match(spoken, /No editor is open\./);
  assert.match(
    spoken,
    /Nothing needs attention: no errors, nothing unsaved, and the working tree is clean\./,
  );
  assert.match(spoken, /Git: on branch main, working tree clean\./);
  assert.match(spoken, /No command has run yet this session\./);
});

test('briefing: no folder and not-a-repo are distinct honest answers', () => {
  assert.match(
    formatWhereWasI({ git: null, gitUnavailableReason: 'noFolder' }),
    /No folder is open, so there is no git state\./,
  );
  assert.match(
    formatWhereWasI({ git: null, gitUnavailableReason: 'notRepo' }),
    /This folder is not a git repository\./,
  );
});

test('briefing: secret filenames are named generically, never spoken', () => {
  const spoken = formatWhereWasI({
    activeFile: '.env.local',
    activeLine: 3,
    openEditors: [
      { name: '.env.local', dirty: true, active: true },
      { name: 'config/credentials.json' },
      { name: 'src/auth.ts' },
    ],
    unsavedCount: 1,
    diagnostics: { errors: 1, warnings: 0, worstFile: '.env', worstErrors: 1 },
    git: { branch: 'main', uncommitted: 1 },
    lastCommand: null,
  });
  assert.match(spoken, /You are in a secret file, line 3\./);
  assert.match(spoken, /worst in a secret file with 1/);
  assert.doesNotMatch(spoken, /\.env|credentials/);
  assert.equal(speakableFileName('id_rsa'), 'a secret file');
  assert.equal(speakableFileName('src/auth.ts'), 'src/auth.ts');
});

test('open right now: dirty editors ranked first, list capped', () => {
  const editors = Array.from({ length: 12 }, (_, i) => ({
    name: `src/file${i}.ts`,
    dirty: i === 11,
    active: i === 0,
  }));
  const spoken = formatOpenRightNow({ openEditors: editors, unsavedCount: 1 });
  assert.match(spoken, /^12 editors are open right now: src\/file11\.ts \(unsaved\)/);
  assert.match(spoken, new RegExp(`, and ${12 - WHERE_WAS_I_EDITOR_CAP} more\\.`));
  assert.match(spoken, /1 of them is unsaved\./);
  assert.match(formatOpenRightNow({ openEditors: [] }), /No editors are open\./);
  assert.match(formatOpenRightNow({}), /not available/);
});

test('needs attention: ranking errors, unsaved, uncommitted, warnings', () => {
  const spoken = formatNeedsAttention(FULL);
  const order = ['3 errors', '2 unsaved files', '4 uncommitted', '1 warning']
    .map((part) => spoken.indexOf(part));
  assert.ok(order.every((at) => at >= 0), spoken);
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  // Partial knowledge never claims all clear.
  const partial = formatNeedsAttention({
    diagnostics: { errors: 0, warnings: 0 },
    unsavedCount: 0,
  });
  assert.match(partial, /in what could be checked/);
  assert.match(partial, /git could not be checked/);
});

test('briefing: huge snapshot stays within the spoken cap', () => {
  const spoken = formatWhereWasI({
    activeFile: `src/${'a'.repeat(300)}.ts`,
    activeLine: 1,
    openEditors: Array.from({ length: 50 }, (_, i) => ({
      name: `src/${'b'.repeat(120)}${i}.ts`,
      dirty: true,
    })),
    unsavedCount: 50,
    diagnostics: { errors: 99, warnings: 99, worstFile: 'src/x.ts', worstErrors: 50 },
    git: { branch: 'x'.repeat(200), ahead: 9, behind: 9, uncommitted: 99 },
    lastCommand: 'y'.repeat(400),
    hour: 20,
  });
  assert.ok(
    spoken.length <= WHERE_WAS_I_MAX_CHARS + 60,
    `briefing capped, got ${spoken.length}`,
  );
  assert.match(spoken, /^Good evening\./);
});

test('hindi: Devanagari answers for all three commands', () => {
  const briefing = formatWhereWasI(FULL, 'hi');
  assert.match(briefing, /^सुप्रभात। आप यहाँ थे।/);
  assert.match(briefing, /आप src\/auth\.ts में हैं, line 42 पर।/);
  assert.match(briefing, /ध्यान दें: 3 errors हैं/);
  assert.match(briefing, /Git: branch feature-login है/);
  assert.match(briefing, /आपका आखिरी command था: read this line।/);
  assert.match(formatOpenRightNow(FULL, 'hi'), /अभी 3 editors खुले हैं/);
  assert.match(formatNeedsAttention(FULL, 'hi'), /ध्यान देने वाली बातें, क्रम से:/);
  assert.match(
    formatWhereWasI({ activeFile: '.env' }, 'hi'),
    /आप एक secret file में हैं/,
  );
});

test('git porcelain v2: branch, ahead/behind, uncommitted count', () => {
  const git = parseGitStatusPorcelainV2(
    [
      '# branch.oid abc123',
      '# branch.head feature-login',
      '# branch.upstream origin/feature-login',
      '# branch.ab +2 -1',
      '1 .M N... 100644 100644 100644 abc abc src/auth.ts',
      '2 R. N... 100644 100644 100644 abc abc R100 src/new.ts\tsrc/old.ts',
      'u UU N... 100644 100644 100644 100644 abc abc abc src/conflict.ts',
      '? scratch.txt',
      '! ignored.log',
      '',
    ].join('\n'),
  );
  assert.deepEqual(git, {
    branch: 'feature-login',
    ahead: 2,
    behind: 1,
    uncommitted: 4,
  });
  // No upstream: ahead/behind stay unknown, never invented as zero.
  const noUpstream = parseGitStatusPorcelainV2(
    '# branch.head main\n1 .M N... 100644 100644 100644 a a src/a.ts\n',
  );
  assert.equal(noUpstream.branch, 'main');
  assert.equal(noUpstream.ahead, undefined);
  assert.equal(noUpstream.uncommitted, 1);
  // Detached HEAD and garbage lines never throw.
  const detached = parseGitStatusPorcelainV2(
    '# branch.head (detached from abc)\ngarbage line\n',
  );
  assert.equal(detached.branch, undefined);
  assert.equal(detached.uncommitted, 0);
});

test('phrases: briefing, open, attention in EN, Hinglish, Devanagari', () => {
  for (const phrase of [
    'where was i',
    'catch me up',
    'what was i doing',
    'where did i leave off',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'whereWasI', language: 'en' },
      phrase,
    );
  }
  for (const phrase of [
    'main kahan tha',
    'main kya kar raha tha',
    'mujhe catch up karo',
    'मैं कहाँ था',
    'मैं क्या कर रहा था',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'whereWasI', language: 'hi' },
      phrase,
    );
  }
  assert.deepEqual(parseVoiceCommand('what is open right now'), {
    type: 'openRightNow',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('abhi kya khula hai'), {
    type: 'openRightNow',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('अभी क्या खुला है'), {
    type: 'openRightNow',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('what needs attention'), {
    type: 'needsAttention',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('kis par dhyaan dun'), {
    type: 'needsAttention',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('किस पर ध्यान दूँ'), {
    type: 'needsAttention',
    language: 'hi',
  });
});

test('phrases: negations refused as unknown', () => {
  for (const phrase of [
    'do not catch me up',
    "don't tell me where was i",
    'never tell me what needs attention',
    'catch me up mat karo',
    'main kahan tha mat batao',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('neighbours keep their intents', () => {
  const neighbours: Array<[string, string]> = [
    ['where am i', 'whereAmI'],
    ['session recap', 'sessionRecap'],
    ['what did i do', 'sessionRecap'],
    ['recap', 'sessionRecap'],
    ['workspace summary', 'workspaceSummary'],
    ['project summary', 'workspaceSummary'],
    ['git status', 'gitStatus'],
    ['list tabs', 'listOpenTabs'],
    ['list open tabs', 'listOpenTabs'],
    ['what files are open', 'listOpenTabs'],
    ['what tabs are open', 'listOpenTabs'],
  ];
  for (const [phrase, expected] of neighbours) {
    assert.equal(parseVoiceCommand(phrase).type, expected, phrase);
  }
});

test('help: aliases only, caps hold, aliases unique', () => {
  for (const topic of HELP_TOPICS) {
    assert.ok(
      formatHelp(topic.id).length < 500,
      `${topic.id} help stays under 500`,
    );
  }
  assert.ok(formatHelp().length < 500, 'overview stays under 500');
  assert.equal(resolveHelpTopic('where was i')?.id, 'voice');
  assert.equal(resolveHelpTopic('catch me up')?.id, 'voice');
  assert.equal(resolveHelpTopic('needs attention')?.id, 'voice');
  const seen = new Map<string, string>();
  for (const topic of HELP_TOPICS) {
    for (const alias of topic.aliases) {
      assert.ok(
        !seen.has(alias),
        `alias "${alias}" in both ${seen.get(alias)} and ${topic.id}`,
      );
      seen.set(alias, topic.id);
    }
  }
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const count = pkg.contributes.commands.length;
  assert.equal(count, 561);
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
  assert.match(readme, /Where was I by voice/);
});

test('audit39: needs-my-attention phrase is not dead behind the keyword gate', () => {
  assert.equal(
    parseVoiceCommand('what needs my attention').type,
    'needsAttention',
  );
  assert.notEqual(
    parseVoiceCommand('do not what needs my attention').type,
    'needsAttention',
  );
  assert.notEqual(
    parseVoiceCommand('never what needs my attention').type,
    'needsAttention',
  );
});

test('audit39: credential-shaped branch, file and command are never spoken', () => {
  const token = 'sk-live-ABCDEFGHIJKLMNOP1234567890';
  const spoken = formatWhereWasI({
    activeFile: `src/${token}.ts`,
    activeLine: 1,
    openEditors: [{ name: `src/${token}.ts` }],
    git: { branch: token, uncommitted: 1 },
    lastCommand: `run ${token}`,
    hour: 10,
  });
  assert.ok(!spoken.includes(token), spoken);
});
