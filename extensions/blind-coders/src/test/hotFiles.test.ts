/**
 * Hot-files / churn reader tests — numstat aggregation and
 * ranking with the stated churn formula, binary rows,
 * lockfile/generated separation, secret-path exclusion
 * (never named), folder rollup with distinct commits,
 * co-change pairs with minimum support and huge-commit
 * skipping, renames, caps, empty history, phrases in
 * English, Hinglish and Devanagari Hindi, negations
 * refused, neighbours (git history, diff-risk biggest
 * files, release notes, workspace summary) not hijacked,
 * and help caps. Plain node:test; the editor wiring is
 * covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  CO_CHANGE_MIN_SUPPORT,
  HOT_FILES_CAP,
  analyseHotFiles,
  formatCoChange,
  formatHotFiles,
  formatHotFolders,
  formatNoFolderForHotFiles,
  formatNotGitRepoForHotFiles,
  isGeneratedOrLockfile,
  numstatPath,
} from '../hotFilesPure';
import { parseVoiceCommand } from '../parser';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';

const M = '\x01';
const FIXTURE = [
  `${M}aaa`,
  '10\t2\tsrc/auth.ts',
  '5\t0\tsrc/auth.test.ts',
  '100\t50\tpackage-lock.json',
  '3\t0\t.env',
  `${M}bbb`,
  '4\t4\tsrc/auth.ts',
  '2\t1\tsrc/auth.test.ts',
  '1\t1\tREADME.md',
  `${M}ccc`,
  '1\t1\tsrc/auth.ts',
  '30\t0\tsrc/ui.ts',
  '-\t-\tassets/logo.png',
  `${M}ddd`,
  '2\t2\tsrc/ui.ts',
  '500\t500\tdist/bundle.js',
  `${M}eee`,
  '',
].join('\n');

test('aggregation and ranking: churn is lines plus 20 per commit', () => {
  const report = analyseHotFiles(FIXTURE);
  assert.equal(report.commitsExamined, 5);
  assert.equal(report.filesTouched, 5);
  assert.deepEqual(
    report.hotFiles.map((entry) => entry.path),
    ['src/auth.ts', 'src/ui.ts', 'src/auth.test.ts', 'README.md', 'assets/logo.png'],
  );
  const auth = report.hotFiles[0];
  assert.equal(auth.commits, 3);
  assert.equal(auth.insertions, 15);
  assert.equal(auth.deletions, 7);
  assert.equal(auth.churn, 22 + 20 * 3);
  const spoken = formatHotFiles(report);
  assert.match(spoken, /^Hot files \(5 commits examined; churn is lines changed plus 20 per commit\):/);
  assert.match(spoken, /1\. src\/auth\.ts: 3 commits, \+15 −7 lines, churn 82/);
  assert.match(spoken, /Read-only: I changed nothing\.$/);
});

test('binary rows count as touches with no lines', () => {
  const report = analyseHotFiles(FIXTURE);
  const logo = report.hotFiles.find((entry) => entry.path === 'assets/logo.png');
  assert.equal(logo?.binaryTouches, 1);
  assert.equal(logo?.insertions, 0);
  assert.equal(logo?.churn, 20);
  assert.equal(report.binaryTouches, 1);
  assert.match(formatHotFiles(report), /assets\/logo\.png: 1 commits, \+0 −0 lines, 1 binary touches/);
});

test('lockfiles and generated output are set aside, not ranked', () => {
  const report = analyseHotFiles(FIXTURE);
  assert.equal(report.setAsideCount, 2);
  assert.deepEqual(
    report.setAside.map((entry) => entry.path),
    ['dist/bundle.js', 'package-lock.json'],
  );
  assert.ok(!report.hotFiles.some((entry) => entry.path.includes('lock')));
  assert.ok(!report.hotFolders.some((entry) => entry.folder === 'dist'));
  const spoken = formatHotFiles(report);
  assert.match(spoken, /Generated files and lockfiles were set aside from the ranking \(2\): dist\/bundle\.js, package-lock\.json\./);
  assert.equal(isGeneratedOrLockfile('yarn.lock'), true);
  assert.equal(isGeneratedOrLockfile('src/app.min.js'), true);
  assert.equal(isGeneratedOrLockfile('node_modules/x/index.js'), true);
  assert.equal(isGeneratedOrLockfile('src/auth.ts'), false);
});

test('secret-path files are excluded and never named', () => {
  const report = analyseHotFiles(FIXTURE);
  assert.equal(report.secretTouches, 1);
  for (const spoken of [
    formatHotFiles(report),
    formatHotFolders(report),
    formatCoChange(report),
  ]) {
    assert.doesNotMatch(spoken, /\.env/);
    assert.match(spoken, /1 secret-path file touches were excluded and not named\./);
  }
});

test('folder rollup: immediate parent, distinct commits', () => {
  const report = analyseHotFiles(FIXTURE);
  assert.deepEqual(
    report.hotFolders.map((entry) => entry.folder),
    ['src', '(repo root)', 'assets'],
  );
  const src = report.hotFolders[0];
  assert.equal(src.files, 3);
  // src is touched in 4 distinct commits, not 3+2+2 file-touches.
  assert.equal(src.commits, 4);
  assert.equal(src.insertions, 54);
  assert.equal(src.deletions, 10);
  assert.equal(src.churn, 64 + 20 * 4);
  assert.match(formatHotFolders(report), /^Hottest folders \(5 commits examined;/);
  assert.match(formatHotFolders(report), /1\. src: 3 files, 4 commits/);
});

test('co-change pairs: minimum support, share of less-touched file', () => {
  const report = analyseHotFiles(FIXTURE);
  assert.equal(CO_CHANGE_MIN_SUPPORT, 2);
  assert.deepEqual(report.coChange, [
    { a: 'src/auth.test.ts', b: 'src/auth.ts', together: 2, sharePercent: 100 },
  ]);
  const spoken = formatCoChange(report);
  assert.match(spoken, /^Files that change together \(5 commits examined; at least 2 shared commits;/);
  assert.match(spoken, /src\/auth\.test\.ts and src\/auth\.ts: together in 2 commits \(100% of the less-touched file\)/);
  // Lockfile pairs never appear, even repeated.
  const locky = analyseHotFiles(
    [`${M}a`, '1\t0\tsrc/a.ts', '9\t9\tpackage-lock.json', `${M}b`, '1\t0\tsrc/a.ts', '9\t9\tpackage-lock.json'].join('\n'),
  );
  assert.deepEqual(locky.coChange, []);
  assert.match(formatCoChange(locky), /^No two files changed together in at least 2 commits/);
});

test('huge commits are skipped for pairing and the skip is stated', () => {
  const rows = [`${M}big`];
  for (let i = 0; i < 31; i += 1) {
    rows.push(`1\t0\tsrc/f${i}.ts`);
  }
  rows.push(`${M}small`, '1\t0\tsrc/f0.ts', '1\t0\tsrc/f1.ts');
  const report = analyseHotFiles(rows.join('\n'));
  assert.equal(report.hugeCommitsSkipped, 1);
  assert.deepEqual(report.coChange, []);
  assert.match(formatCoChange(report), /1 very large commits \(over 30 files\) were skipped for pairing\./);
});

test('renames count under the new path, both numstat forms', () => {
  assert.equal(numstatPath('src/old.ts => src/new.ts'), 'src/new.ts');
  assert.equal(numstatPath('src/{old => new}/file.ts'), 'src/new/file.ts');
  assert.equal(numstatPath('src/{ => sub}/file.ts'), 'src/sub/file.ts');
  assert.equal(numstatPath('src/plain.ts'), 'src/plain.ts');
  const report = analyseHotFiles(
    [`${M}a`, '2\t1\tsrc/old.ts => src/new.ts', `${M}b`, '3\t0\tsrc/new.ts'].join('\n'),
  );
  assert.equal(report.filesTouched, 1);
  assert.equal(report.hotFiles[0].path, 'src/new.ts');
  assert.equal(report.hotFiles[0].commits, 2);
});

test('caps: only the top files are spoken, the rest counted', () => {
  const rows = [`${M}a`];
  for (let i = 0; i < HOT_FILES_CAP + 3; i += 1) {
    rows.push(`${100 - i}\t0\tsrc/f${i}.ts`);
  }
  const report = analyseHotFiles(rows.join('\n'));
  assert.equal(report.hotFiles.length, HOT_FILES_CAP);
  assert.equal(report.filesTouched, HOT_FILES_CAP + 3);
  assert.match(
    formatHotFiles(report),
    new RegExp(`${HOT_FILES_CAP + 3} files changed in total; only the top ${HOT_FILES_CAP} are spoken\\.`),
  );
});

test('empty and set-aside-only history are honest', () => {
  const empty = analyseHotFiles('');
  assert.equal(empty.commitsExamined, 0);
  assert.match(formatHotFiles(empty), /^This repository has no commits yet/);
  assert.match(formatHotFolders(empty), /^This repository has no commits yet/);
  assert.match(formatCoChange(empty), /^This repository has no commits yet/);
  const lockOnly = analyseHotFiles([`${M}a`, '10\t10\tpackage-lock.json'].join('\n'));
  assert.match(formatHotFiles(lockOnly), /^No code files changed \(1 commits examined\)\./);
  assert.match(formatHotFiles(lockOnly), /set aside from the ranking \(1\): package-lock\.json/);
  assert.match(formatNoFolderForHotFiles(), /^No folder is open/);
  assert.match(formatNotGitRepoForHotFiles(), /^This folder is not a git repository/);
});

test('truncation supplied by the handler is stated', () => {
  const report = analyseHotFiles(FIXTURE);
  assert.match(
    formatHotFiles(report, { truncated: true, cap: 200 }),
    /the most recent 200 commits; older history was not read/,
  );
});

test('hindi answers are Devanagari', () => {
  const report = analyseHotFiles(FIXTURE);
  assert.match(formatHotFiles(report, {}, 'hi'), /^Hot files \(5 commits देखे गए; churn = बदली lines \+ 20 प्रति commit\)/);
  assert.match(formatHotFiles(report, {}, 'hi'), /यह सिर्फ़ पढ़ा गया है; मैंने कुछ बदला नहीं।$/);
  assert.match(formatHotFolders(report, {}, 'hi'), /^सबसे ज़्यादा बदलने वाले folders/);
  assert.match(formatCoChange(report, {}, 'hi'), /^साथ बदलने वाली files/);
  assert.match(formatCoChange(report, {}, 'hi'), /src\/auth\.test\.ts और src\/auth\.ts: 2 commits साथ/);
  assert.doesNotMatch(formatHotFiles(report, {}, 'hi'), /\.env/);
});

test('phrases: english, hinglish and devanagari', () => {
  for (const phrase of [
    'which files change the most',
    'what files change the most',
    'which files change most often',
    'hot files in this repo',
    'what are the hot files',
    'where is change concentrated',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'hotFiles', language: 'en' }, phrase);
  }
  for (const phrase of [
    'which folders change the most',
    'hot folders in this repo',
    'which directories change the most',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'hotFolders', language: 'en' }, phrase);
  }
  for (const phrase of [
    'what files change together',
    'which files change together',
    'files that change together',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'coChangeFiles', language: 'en' }, phrase);
  }
  assert.deepEqual(parseVoiceCommand('kaun si files sabse zyada badalti hain'), {
    type: 'hotFiles',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('कौन सी files सबसे ज़्यादा बदलती हैं'), {
    type: 'hotFiles',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('kaun se folders sabse zyada badalte hain'), {
    type: 'hotFolders',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('साथ बदलने वाली files बताओ'), {
    type: 'coChangeFiles',
    language: 'hi',
  });
});

test('negations are refused, never read as the command', () => {
  for (const phrase of [
    'do not tell me which files change the most',
    'never show hot files',
    'hot files mat batao',
    'hot files मत बताओ',
    'do not say what files change together',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('neighbours keep their intents', () => {
  // Git history.
  assert.equal(parseVoiceCommand('last commits').type, 'gitLastCommits');
  assert.equal(parseVoiceCommand('commit history').type, 'gitLastCommits');
  assert.equal(parseVoiceCommand('show git log').type, 'unknown');
  assert.equal(parseVoiceCommand('git history').type, 'unknown');
  assert.equal(parseVoiceCommand('what changed').type, 'gitStatus');
  // Diff risk: past tense is the uncommitted diff, not history.
  assert.deepEqual(parseVoiceCommand('which files changed the most'), {
    type: 'diffRiskBiggest',
    language: 'en',
  });
  // Release notes and workspace summary.
  assert.equal(parseVoiceCommand('draft release notes').type, 'releaseNotesDraft');
  assert.equal(
    parseVoiceCommand('what changed since the last release').type,
    'releaseNotesDraft',
  );
  assert.equal(parseVoiceCommand('workspace summary').type, 'workspaceSummary');
  assert.equal(parseVoiceCommand('help with hot files').type, 'help');
});

test('help: aliases only, no new topic, caps and uniqueness hold', () => {
  assert.ok(formatHelp().length < 500, 'overview stays under 500');
  assert.equal(formatHelp().length, 492);
  for (const topic of HELP_TOPICS) {
    assert.ok(
      formatHelp(topic.id).length < 500,
      `${topic.id} help stays under 500`,
    );
  }
  assert.equal(resolveHelpTopic('hot files')?.id, 'git');
  assert.equal(resolveHelpTopic('hot folders')?.id, 'git');
  assert.equal(resolveHelpTopic('file churn')?.id, 'git');
  assert.equal(resolveHelpTopic('files change together')?.id, 'git');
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
  assert.equal(count, 558);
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
  assert.match(readme, /Hot files and change churn by voice/);
});
