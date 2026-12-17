/**
 * Release-notes drafter tests — git-log parsing (author
 * name only, never email), conventional-commit
 * classification incl. breaking `!`, BREAKING CHANGE
 * footers, git Revert and Merge subjects and
 * non-conventional subjects, grouping with breaking first,
 * merge/duplicate handling, group caps, secret redaction,
 * empty and no-tag states, phrases in English, Hinglish
 * and Devanagari Hindi, negations refused, neighbours
 * (changelog reader, git history, workflow ship-a-release,
 * what changed in the latest version) not hijacked, and
 * help caps. Plain node:test; the git wiring is covered
 * end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  analyseReleaseNotes,
  classifyCommit,
  formatBreakingChangesSinceRelease,
  formatNewFeaturesSinceRelease,
  formatReleaseNotesDraft,
  parseGitLog,
  redactSubject,
} from '../releaseNotesPure';
import type { ReleaseCommit } from '../releaseNotesPure';
import { parseVoiceCommand } from '../parser';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';

let seq = 0;
function commit(
  subject: string,
  extra: Partial<ReleaseCommit> = {},
): ReleaseCommit {
  seq += 1;
  return {
    hash: `hash${seq}`,
    parents: ['parent1'],
    authorName: 'Siddhant Koli',
    date: '2026-12-17',
    subject,
    body: '',
    ...extra,
  };
}

function logText(commits: ReleaseCommit[]): string {
  return commits
    .map((c) =>
      [
        c.hash,
        c.parents.join(' '),
        c.authorName,
        c.date,
        c.subject,
        c.body,
      ].join('\x1f'),
    )
    .join('\x1e');
}

test('parse: fixed format, author name only, malformed skipped', () => {
  const text = logText([
    commit('feat: voice notes', { body: 'Some body.\n\nBREAKING CHANGE: api moved' }),
    commit('fix(parser): crash on empty input'),
  ]);
  const parsed = parseGitLog(text + '\x1e\nbroken-record\x1e');
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].authorName, 'Siddhant Koli');
  assert.match(parsed[0].body, /BREAKING CHANGE/);
  assert.equal(parsed[1].subject, 'fix(parser): crash on empty input');
  assert.deepEqual(parseGitLog(''), []);
});

test('classify: every conventional type, scope, non-conventional', () => {
  const cases: Array<[string, string]> = [
    ['feat: add notes', 'feat'],
    ['fix(ui): button label', 'fix'],
    ['perf: faster startup', 'perf'],
    ['refactor: split parser', 'refactor'],
    ['docs: update readme', 'docs'],
    ['test: add fixtures', 'test'],
    ['chore: bump deps', 'chore'],
    ['build: windows installer', 'build'],
    ['ci: cache node modules', 'ci'],
    ['style: format code', 'style'],
    ['revert: feat: add notes', 'revert'],
    ['Revert "feat: add notes"', 'revert'],
    ['random tidy up', 'other'],
    ['unknown: something', 'other'],
    ['Merge branch feature into main', 'other'],
  ];
  for (const [subject, type] of cases) {
    assert.equal(classifyCommit(commit(subject)).type, type, subject);
  }
  const scoped = classifyCommit(commit('feat(voice): hindi answers'));
  assert.equal(scoped.scope, 'voice');
  assert.equal(scoped.title, 'voice: hindi answers');
});

test('classify: breaking via ! and BREAKING CHANGE footer', () => {
  assert.equal(classifyCommit(commit('feat!: drop old api')).breaking, true);
  assert.equal(
    classifyCommit(commit('feat(api)!: drop old api')).breaking,
    true,
  );
  assert.equal(
    classifyCommit(
      commit('fix: change config format', {
        body: 'BREAKING-CHANGE: config keys renamed',
      }),
    ).breaking,
    true,
  );
  assert.equal(classifyCommit(commit('feat: normal')).breaking, false);
  // A mention mid-sentence in the body is not a footer.
  assert.equal(
    classifyCommit(
      commit('docs: explain', { body: 'This is not a BREAKING CHANGE: note' }),
    ).breaking,
    false,
  );
});

test('classify: merge by parents and by subject', () => {
  assert.equal(
    classifyCommit(commit('feat: x', { parents: ['a', 'b'] })).merge,
    true,
  );
  assert.equal(
    classifyCommit(commit('Merge pull request #9 from x')).merge,
    true,
  );
  assert.equal(classifyCommit(commit('feat: x')).merge, false);
});

test('redact: token shapes, credential URLs, assignments', () => {
  const secret = 'ghp_1234567890abcdefghijklmnopqrstuv';
  assert.doesNotMatch(redactSubject(`feat: add ${secret}`), /ghp_/);
  assert.doesNotMatch(
    redactSubject('fix: clone https://user:hunter2pass@github.com/x/y'),
    /hunter2pass/,
  );
  assert.doesNotMatch(
    redactSubject('chore: set api_key=supersecretvalue123'),
    /supersecretvalue123/,
  );
  assert.doesNotMatch(
    redactSubject('fix: token: abcdefghijklmnop'),
    /abcdefghijklmnop/,
  );
  assert.equal(
    redactSubject('feat: normal subject'),
    'feat: normal subject',
  );
});

test('analyse: grouping, merges and duplicates counted and skipped', () => {
  const report = analyseReleaseNotes([
    commit('feat: voice notes'),
    commit('feat: voice notes'),
    commit('fix: crash'),
    commit('perf: faster'),
    commit('docs: readme'),
    commit('Merge branch x', { parents: ['a', 'b'] }),
    commit('feat!: breaking thing'),
  ]);
  assert.equal(report.total, 7);
  assert.equal(report.mergeCount, 1);
  assert.equal(report.duplicateCount, 1);
  assert.equal(report.features.length, 2);
  assert.equal(report.fixes.length, 1);
  assert.equal(report.performance.length, 1);
  assert.equal(report.other.length, 1);
  assert.equal(report.breaking.length, 1);
  assert.equal(report.typeCounts.feat, 2);
});

test('format: breaking first, groups, counts, dates, draft-only', () => {
  const report = analyseReleaseNotes([
    commit('feat: voice notes', { date: '2026-12-16' }),
    commit('fix: crash on start', { date: '2026-12-17' }),
    commit('feat!: drop old api', { date: '2026-12-17' }),
    commit('Merge branch x', { parents: ['a', 'b'] }),
  ]);
  const spoken = formatReleaseNotesDraft(report, { sinceTag: 'v0.2.0' });
  assert.match(spoken, /^Release notes draft: 4 commits since tag v0\.2\.0/);
  assert.match(spoken, /from 2026-12-16 to 2026-12-17/);
  assert.match(spoken, /1 merge commit counted and skipped/);
  const breakingAt = spoken.indexOf('Breaking changes first, 1: drop old api');
  const featuresAt = spoken.indexOf('New features, 2:');
  const fixesAt = spoken.indexOf('Fixes, 1: crash on start');
  assert.ok(breakingAt > -1 && breakingAt < featuresAt, spoken);
  assert.ok(featuresAt < fixesAt, spoken);
  assert.match(
    spoken,
    /Draft only: I did not write the changelog, create a tag, or push anything\.$/,
  );
});

test('format: group cap with and N more, truncation stated', () => {
  const many = Array.from({ length: 12 }, (_, i) =>
    commit(`feat: feature number ${i + 1}`),
  );
  const report = analyseReleaseNotes(many);
  const spoken = formatReleaseNotesDraft(report, {
    sinceTag: 'v1.0.0',
    truncated: true,
    cap: 200,
  });
  assert.match(spoken, /New features, 12:/);
  assert.match(spoken, /and 4 more/);
  assert.doesNotMatch(spoken, /feature number 12/);
  assert.match(spoken, /only the newest 200 commits were read/);
});

test('format: no commits and no tag are honest', () => {
  const empty = analyseReleaseNotes([]);
  assert.match(
    formatReleaseNotesDraft(empty, { sinceTag: 'v1.0.0' }),
    /^No commits since tag v1\.0\.0, so there is nothing to draft yet\./,
  );
  assert.match(
    formatReleaseNotesDraft(empty, { sinceTag: null }),
    /^This repository has no commits yet/,
  );
  const report = analyseReleaseNotes([commit('fix: crash')]);
  assert.match(
    formatReleaseNotesDraft(report, { sinceTag: null }),
    /no tag found, so all 1 commit in the history/,
  );
  const mergesOnly = analyseReleaseNotes([
    commit('Merge branch x', { parents: ['a', 'b'] }),
  ]);
  assert.match(
    formatReleaseNotesDraft(mergesOnly, { sinceTag: 'v1.0.0' }),
    /Only merge commits/,
  );
});

test('format: features and breaking, honest none', () => {
  const report = analyseReleaseNotes([
    commit('feat: voice notes'),
    commit('fix: crash'),
  ]);
  assert.match(
    formatNewFeaturesSinceRelease(report, { sinceTag: 'v1.0.0' }),
    /^New features, 1 \(2 commits since tag v1\.0\.0.*\): voice notes\./,
  );
  assert.match(
    formatBreakingChangesSinceRelease(report, { sinceTag: 'v1.0.0' }),
    /^No breaking changes \(2 commits since tag v1\.0\.0/,
  );
  const noFeatures = analyseReleaseNotes([commit('fix: crash')]);
  assert.match(
    formatNewFeaturesSinceRelease(noFeatures, { sinceTag: 'v1.0.0' }),
    /^No new features:/,
  );
  const breaking = analyseReleaseNotes([commit('feat!: drop api')]);
  assert.match(
    formatBreakingChangesSinceRelease(breaking, { sinceTag: null }),
    /^Yes, 1 breaking change \(no tag found/,
  );
});

test('format: Hindi answers are Devanagari, draft-only stated', () => {
  const report = analyseReleaseNotes([
    commit('feat: voice notes'),
    commit('feat!: drop old api'),
  ]);
  const spoken = formatReleaseNotesDraft(report, { sinceTag: 'v1.0.0' }, 'hi');
  assert.match(spoken, /Release notes का draft/);
  assert.match(spoken, /सबसे पहले breaking changes, 1: drop old api/);
  assert.match(spoken, /नए features, 2:/);
  assert.match(spoken, /यह सिर्फ़ draft है: मैंने changelog नहीं लिखा/);
  assert.match(
    formatBreakingChangesSinceRelease(
      analyseReleaseNotes([commit('fix: crash')]),
      { sinceTag: 'v1.0.0' },
      'hi',
    ),
    /^कोई breaking change नहीं है/,
  );
  assert.match(
    formatReleaseNotesDraft(analyseReleaseNotes([]), { sinceTag: 'v1.0.0' }, 'hi'),
    /कोई commit नहीं है/,
  );
});

test('phrases: english, hinglish, devanagari', () => {
  const cases: Array<[string, string, string]> = [
    ['draft release notes', 'releaseNotesDraft', 'en'],
    ['draft the release notes', 'releaseNotesDraft', 'en'],
    ['what changed since the last release', 'releaseNotesDraft', 'en'],
    ['what new features since the last release', 'releaseNotesFeatures', 'en'],
    ['any breaking changes since the last release', 'releaseNotesBreaking', 'en'],
    ['release notes ka draft banao', 'releaseNotesDraft', 'hi'],
    ['pichle release ke baad kya badla', 'releaseNotesDraft', 'hi'],
    ['last release ke baad naye features batao', 'releaseNotesFeatures', 'hi'],
    [
      'pichle release ke baad koi breaking changes hain kya',
      'releaseNotesBreaking',
      'hi',
    ],
    ['रिलीज़ नोट्स का draft बनाओ', 'releaseNotesDraft', 'hi'],
    ['पिछली रिलीज़ के बाद क्या बदला', 'releaseNotesDraft', 'hi'],
    [
      'पिछली रिलीज़ के बाद कौन से नए features आए',
      'releaseNotesFeatures',
      'hi',
    ],
    [
      'पिछली रिलीज़ के बाद कोई breaking changes हैं क्या',
      'releaseNotesBreaking',
      'hi',
    ],
  ];
  for (const [phrase, type, language] of cases) {
    const intent = parseVoiceCommand(phrase) as {
      type: string;
      language?: string;
    };
    assert.equal(intent.type, type, phrase);
    assert.equal(intent.language, language, phrase);
  }
});

test('phrases: negations refused', () => {
  for (const phrase of [
    'do not draft release notes',
    "don't draft release notes",
    'never draft release notes',
    'release notes mat banao',
    'रिलीज़ नोट्स का draft मत बनाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('phrases: neighbours keep their intents', () => {
  const neighbours: Array<[string, string]> = [
    ['read the changelog', 'changelogLatest'],
    ['read release notes', 'changelogLatest'],
    ['what changed in the latest version', 'changelogLatest'],
    ['what changed in the latest release', 'changelogLatest'],
    ['last commits', 'gitLastCommits'],
    ['commit history', 'gitLastCommits'],
    ['what changed', 'gitStatus'],
  ];
  for (const [phrase, expected] of neighbours) {
    assert.equal(parseVoiceCommand(phrase).type, expected, phrase);
  }
  // Workflow planner ship-a-release goal, never a draft.
  const plan = parseVoiceCommand('plan a workflow to ship a release');
  assert.equal(plan.type, 'workflowPlan');
  const missing = parseVoiceCommand(
    'what am i missing for shipping a release',
  );
  assert.equal(missing.type, 'workflowCapabilities');
});

test('help: aliases only, caps hold, aliases unique', () => {
  for (const topic of HELP_TOPICS) {
    assert.ok(
      formatHelp(topic.id).length < 500,
      `${topic.id} help stays under 500`,
    );
  }
  assert.equal(resolveHelpTopic('draft release notes')?.id, 'git');
  assert.equal(resolveHelpTopic('release notes draft')?.id, 'git');
  assert.equal(resolveHelpTopic('breaking changes')?.id, 'git');
  assert.equal(resolveHelpTopic('since last release')?.id, 'git');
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
  assert.equal(count, 564);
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
  assert.match(readme, /Release-notes drafter by voice/);
});

test('audit39: draft-notes-for-next-release phrase is not dead behind the keyword gate', () => {
  assert.equal(
    parseVoiceCommand('draft notes for the next release').type,
    'releaseNotesDraft',
  );
  assert.notEqual(
    parseVoiceCommand('do not draft notes for the next release').type,
    'releaseNotesDraft',
  );
});

test('audit39: huge subjects and whitespace bodies cannot hang classification', () => {
  const start = Date.now();
  const huge = classifyCommit({
    hash: 'abc',
    parents: [],
    authorName: 'A',
    date: '2026-01-01',
    subject: `feat: ${'x'.repeat(500000)}`,
    body: '   \n'.repeat(100000),
  });
  assert.ok(Date.now() - start < 3000, 'bounded time');
  assert.ok(huge.title.length <= 140);
  assert.equal(huge.breaking, false);
  const footer = classifyCommit({
    hash: 'def',
    parents: [],
    authorName: 'A',
    date: '2026-01-01',
    subject: 'feat: thing',
    body: 'notes\n  BREAKING CHANGE: api moved',
  });
  assert.equal(footer.breaking, true);
  assert.equal(
    redactSubject('see https://user:hunter2@example.com/x'),
    'see https://[redacted]@example.com/x',
  );
});
