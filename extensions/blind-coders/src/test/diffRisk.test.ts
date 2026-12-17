/**
 * Diff risk review tests — unified-diff parsing, every
 * risk flag (secret-looking additions with the value never
 * in any output, debug leftovers, TODO/FIXME, large
 * deletions, binary, lockfile/generated, whitespace-only,
 * source/test heuristic, untracked), ranking, clean and
 * empty diffs, phrases in English, Hinglish and Devanagari
 * Hindi, negations refused, neighbours (git status, diff
 * summary, review my changes, compare file, workflow plan,
 * commit phrases) not hijacked, and help caps. Plain
 * node:test; the git wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  analyseDiffRisk,
  biggestChangedFiles,
  formatBiggestChangedFiles,
  formatCleanTree,
  formatDiffRiskFlags,
  formatDiffRiskReview,
  formatNotGitRepo,
  isSourcePath,
  isTestPath,
  parseUnifiedDiff,
  riskiestFiles,
} from '../diffRiskPure';
import { parseVoiceCommand } from '../parser';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';

function fileDiff(
  filePath: string,
  added: string[],
  removed: string[] = [],
): string {
  const lines = [
    `diff --git a/${filePath} b/${filePath}`,
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    `@@ -1,${removed.length} +1,${added.length} @@`,
    ...removed.map((l) => `-${l}`),
    ...added.map((l) => `+${l}`),
  ];
  return lines.join('\n');
}

const SECRET_VALUE = 'hunter2secretvalue';

test('parse: files, insertions, deletions, new and deleted', () => {
  const diff = [
    fileDiff('src/a.ts', ['const x = 1;', 'const y = 2;'], ['const x = 0;']),
    'diff --git a/src/new.ts b/src/new.ts',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/src/new.ts',
    '@@ -0,0 +1,1 @@',
    '+export const n = 1;',
    'diff --git a/src/old.ts b/src/old.ts',
    'deleted file mode 100644',
    '--- a/src/old.ts',
    '+++ /dev/null',
    '@@ -1,1 +0,0 @@',
    '-export const o = 1;',
  ].join('\n');
  const raw = parseUnifiedDiff(diff);
  assert.equal(raw.length, 3);
  const report = analyseDiffRisk(diff);
  assert.equal(report.files.length, 3);
  assert.equal(report.insertions, 3);
  assert.equal(report.deletions, 2);
  assert.equal(report.files[1].isNew, true);
  assert.equal(report.files[2].isDeleted, true);
  assert.match(formatDiffRiskReview(report), /3 files changed, 3 insertions, 2 deletions/);
});

test('secret: flagged by kind and file, value never spoken', () => {
  const diff = [
    fileDiff('src/config.ts', [
      `const password = "${SECRET_VALUE}";`,
      'const api_key = "abcd1234efgh5678";',
      'const header = "Bearer abcdefghijklmnopqrstuvwxyz0123456789";',
      'const url = "postgres://user:s3cr3tp4ss@db.example.com/app";',
      '-----BEGIN PRIVATE KEY-----',
    ]),
    fileDiff('src/safe.ts', [
      'const password = process.env.DB_PASSWORD;',
      'const token = process.env.TOKEN;',
      'const apiKey = "<your-api-key>";',
    ]),
  ].join('\n');
  const report = analyseDiffRisk(diff);
  const secrets = report.flags.filter((f) => f.kind === 'secret');
  assert.ok(secrets.length >= 4, `secret flags: ${secrets.length}`);
  assert.ok(secrets.every((f) => f.severity === 'high'));
  assert.ok(secrets.every((f) => f.path === 'src/config.ts'));
  const spoken = [
    formatDiffRiskReview(report),
    formatDiffRiskFlags(report),
    formatDiffRiskReview(report, 'hi'),
    formatBiggestChangedFiles(report),
    JSON.stringify(report),
  ].join('\n');
  assert.doesNotMatch(spoken, new RegExp(SECRET_VALUE));
  assert.doesNotMatch(spoken, /abcd1234efgh5678/);
  assert.doesNotMatch(spoken, /s3cr3tp4ss/);
  assert.doesNotMatch(spoken, /abcdefghijklmnopqrstuvwxyz0123456789/);
  assert.match(formatDiffRiskReview(report), /^Not safe to commit yet/);
  assert.match(formatDiffRiskReview(report), /I will not speak the value/);
  assert.match(
    formatDiffRiskReview(report),
    /Review only: I did not commit, stage, or change anything\./,
  );
});

test('debug leftovers and TODO/FIXME additions are flagged', () => {
  const diff = fileDiff('src/app.ts', [
    'console.log("here");',
    'debugger;',
    'print("x")',
    '// TODO: remove this',
    '// FIXME later',
    'const ok = 1;',
  ]);
  const report = analyseDiffRisk(diff);
  const debug = report.flags.find((f) => f.kind === 'debug');
  assert.ok(debug);
  assert.match(debug.detail, /3 debug leftovers/);
  const todo = report.flags.find((f) => f.kind === 'todo');
  assert.ok(todo);
  assert.match(todo.detail, /2 new TODO or FIXME markers/);
  assert.match(formatDiffRiskReview(report), /^Be careful before committing/);
});

test('large deletion, binary, lockfile, whitespace-only flags', () => {
  const many = Array.from({ length: 120 }, (_, i) => `line ${i}`);
  const diff = [
    fileDiff('src/big.ts', ['const kept = 1;'], many),
    'diff --git a/assets/logo.png b/assets/logo.png',
    'Binary files a/assets/logo.png and b/assets/logo.png differ',
    fileDiff('package-lock.json', ['"version": "1.0.1"'], ['"version": "1.0.0"']),
    fileDiff('src/spaced.ts', ['    const x = 1;'], ['  const x = 1;']),
    fileDiff('dist/bundle.min.js', ['var a=1;']),
  ].join('\n');
  const report = analyseDiffRisk(diff);
  const kinds = new Set(report.flags.map((f) => f.kind));
  assert.ok(kinds.has('largeDeletion'));
  assert.ok(kinds.has('binary'));
  assert.ok(kinds.has('generated'));
  assert.ok(kinds.has('whitespaceOnly'));
  const binary = report.files.find((f) => f.path === 'assets/logo.png');
  assert.equal(binary?.binary, true);
  assert.match(formatBiggestChangedFiles(report), /1: src\/big\.ts, 1 added, 120 removed/);
});

test('source/test heuristic is stated both ways', () => {
  const sourceOnly = analyseDiffRisk(fileDiff('src/a.ts', ['const x = 1;']));
  const flag = sourceOnly.flags.find((f) => f.kind === 'sourceWithoutTests');
  assert.ok(flag);
  assert.match(flag.detail, /^heuristic:/);
  const testsOnly = analyseDiffRisk(
    fileDiff('src/a.test.ts', ['test("x", () => {});']),
  );
  assert.ok(testsOnly.flags.some((f) => f.kind === 'testsWithoutSource'));
  const both = analyseDiffRisk(
    [
      fileDiff('src/a.ts', ['const x = 1;']),
      fileDiff('src/a.test.ts', ['test("x", () => {});']),
    ].join('\n'),
  );
  assert.equal(
    both.flags.some(
      (f) => f.kind === 'sourceWithoutTests' || f.kind === 'testsWithoutSource',
    ),
    false,
  );
  assert.equal(isTestPath('tests/test_app.py'), true);
  assert.equal(isSourcePath('src/app.py'), true);
  assert.equal(isSourcePath('README.md'), false);
});

test('untracked files are flagged as unscanned', () => {
  const report = analyseDiffRisk('', ['notes.txt', 'scratch.js']);
  assert.equal(report.files.length, 0);
  const flag = report.flags.find((f) => f.kind === 'untracked');
  assert.ok(flag);
  assert.match(flag.detail, /2 untracked files not in the diff, so not scanned/);
  assert.match(formatDiffRiskFlags(report), /notes\.txt/);
});

test('clean and empty diffs get the honest clean answer', () => {
  const report = analyseDiffRisk('');
  assert.equal(report.files.length, 0);
  assert.equal(report.flags.length, 0);
  assert.match(formatDiffRiskReview(report), /clean: there is no diff/);
  assert.match(formatDiffRiskFlags(report), /clean/);
  assert.match(formatBiggestChangedFiles(report), /clean/);
  assert.match(formatCleanTree('hi'), /साफ़/);
  assert.match(formatNotGitRepo(), /not a git repository/);
  assert.match(formatNotGitRepo('hi'), /git repository नहीं/);
});

test('ranking: riskiest first, biggest by churn, flags capped', () => {
  const parts = [
    fileDiff('src/small.ts', ['const a = 1;']),
    fileDiff('src/risky.ts', [`const secret = "${SECRET_VALUE}";`]),
    fileDiff(
      'src/churn.ts',
      Array.from({ length: 30 }, (_, i) => `const v${i} = ${i};`),
      Array.from({ length: 10 }, (_, i) => `const o${i} = ${i};`),
    ),
  ];
  for (let i = 0; i < 10; i += 1) {
    parts.push(fileDiff(`src/todo${i}.ts`, [`// TODO item ${i}`]));
  }
  const report = analyseDiffRisk(parts.join('\n'));
  assert.equal(riskiestFiles(report)[0].path, 'src/risky.ts');
  assert.equal(biggestChangedFiles(report)[0].path, 'src/churn.ts');
  const spoken = formatDiffRiskFlags(report);
  assert.match(spoken, /And \d+ more flags\./);
  assert.doesNotMatch(spoken, new RegExp(SECRET_VALUE));
  assert.match(formatDiffRiskReview(report), /Riskiest files: src\/risky\.ts/);
});

test('hindi answers are Devanagari', () => {
  const report = analyseDiffRisk(
    fileDiff('src/a.ts', ['console.log(1);', `const password = "${SECRET_VALUE}";`]),
  );
  const review = formatDiffRiskReview(report, 'hi');
  assert.match(review, /अभी commit करना safe नहीं है/);
  assert.match(review, /सिर्फ़ review है/);
  assert.doesNotMatch(review, new RegExp(SECRET_VALUE));
  assert.match(formatDiffRiskFlags(report, 'hi'), /risky बातें मिलीं/);
  assert.match(formatBiggestChangedFiles(report, 'hi'), /सबसे ज़्यादा बदली files/);
});

test('phrases: english, hinglish, devanagari route to intents', () => {
  assert.equal(
    parseVoiceCommand('review my changes for risks').type,
    'diffRiskReview',
  );
  assert.equal(parseVoiceCommand('is it safe to commit').type, 'diffRiskReview');
  assert.equal(
    parseVoiceCommand('what risky things are in my changes').type,
    'diffRiskFlags',
  );
  assert.equal(
    parseVoiceCommand('which files changed the most').type,
    'diffRiskBiggest',
  );
  const hi = parseVoiceCommand('kya commit karna safe hai');
  assert.equal(hi.type, 'diffRiskReview');
  assert.equal(hi.type === 'diffRiskReview' && hi.language, 'hi');
  assert.equal(
    parseVoiceCommand('mere changes mein kya risky hai').type,
    'diffRiskFlags',
  );
  assert.equal(
    parseVoiceCommand('kaunsi files sabse zyada badli hain').type,
    'diffRiskBiggest',
  );
  assert.equal(
    parseVoiceCommand('क्या commit करना safe है').type,
    'diffRiskReview',
  );
  assert.equal(
    parseVoiceCommand('मेरे changes में क्या risky है').type,
    'diffRiskFlags',
  );
  assert.equal(
    parseVoiceCommand('कौन सी files सबसे ज़्यादा बदली हैं').type,
    'diffRiskBiggest',
  );
});

test('negations are refused, never read as the command', () => {
  for (const phrase of [
    'do not review my changes for risks',
    'never check my changes for risks',
    'review my changes for risks mat karo',
    'मेरे changes की risk review मत करो',
    'do not tell me what risky things are in my changes',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('neighbours keep their intents', () => {
  const neighbours: Array<[string, string]> = [
    ['git status', 'gitStatus'],
    ['what changed', 'gitStatus'],
    ['diff summary', 'gitDiffSummary'],
    ['review my changes', 'reviewDiff'],
    ['review the diff', 'reviewDiff'],
    ['compare this file with clipboard', 'compareWithClipboard'],
    ['commit this with message fix bug', 'gitCommit'],
  ];
  for (const [phrase, expected] of neighbours) {
    assert.equal(parseVoiceCommand(phrase).type, expected, phrase);
  }
  // Workflow planner goal, never a diff risk review.
  const plan = parseVoiceCommand('plan a workflow to review before committing');
  assert.notEqual(plan.type, 'diffRiskReview');
  assert.notEqual(plan.type, 'diffRiskFlags');
});

test('help: aliases only, caps hold, aliases unique', () => {
  for (const topic of HELP_TOPICS) {
    assert.ok(
      formatHelp(topic.id).length < 500,
      `${topic.id} help stays under 500`,
    );
  }
  assert.equal(resolveHelpTopic('diff risk')?.id, 'git');
  assert.equal(resolveHelpTopic('safe to commit')?.id, 'git');
  assert.equal(resolveHelpTopic('risky changes')?.id, 'git');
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
  assert.match(readme, /Diff risk review by voice/);
});

test('audit39: biggest-changes phrase is not dead behind the keyword gate', () => {
  assert.equal(
    parseVoiceCommand('which files have the biggest changes').type,
    'diffRiskBiggest',
  );
  assert.notEqual(
    parseVoiceCommand('do not which files have the biggest changes').type,
    'diffRiskBiggest',
  );
});

test('audit39: credential-shaped file names are never spoken', () => {
  const token = 'sk-live-ABCDEFGHIJKLMNOP1234567890';
  const report = analyseDiffRisk(
    `diff --git a/src/${token}.ts b/src/${token}.ts\n--- a/src/${token}.ts\n+++ b/src/${token}.ts\n@@ -1 +1 @@\n+console.log(1);\n`,
    [`src/${token}.ts`],
  );
  assert.ok(!JSON.stringify(report).includes(token));
  assert.ok(!formatDiffRiskReview(report).includes(token));
  assert.ok(!formatDiffRiskFlags(report).includes(token));
});
