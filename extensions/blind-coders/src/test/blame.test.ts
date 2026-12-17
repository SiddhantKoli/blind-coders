/**
 * Git blame tests — pure porcelain parsing, spoken formatting and
 * phrase parsing, plain node:test with fixtures (no real git). The
 * VS Code wiring is covered end to end in test/simulate-e2e.cjs
 * with a stubbed git CLI.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  blameFailure,
  buildBlameArgs,
  classifyBlameError,
  formatBlameDate,
  formatBlameLine,
  formatBlameRange,
  formatRelativeTime,
  parseBlamePorcelain,
  summarizeBlameRange,
} from '../blamePure';

// 10 December 2026, 10:00 IST (+0530) — the fixture commit time.
const T0 = Math.floor(Date.UTC(2026, 11, 10, 4, 30) / 1000);
const NOW = Date.UTC(2026, 11, 13, 4, 30); // exactly 3 days later

const HASH_A = 'a'.repeat(40);
const HASH_B = 'b'.repeat(40);
const ZERO = '0'.repeat(40);

function block(
  hash: string,
  orig: number,
  final: number,
  author: string,
  time: number,
  summary: string,
  content: string,
  group?: number,
): string {
  return [
    `${hash} ${orig} ${final}${group ? ` ${group}` : ''}`,
    `author ${author}`,
    `author-mail <${author.toLowerCase().replace(/ /g, '.')}@example.com>`,
    `author-time ${time}`,
    'author-tz +0530',
    `committer ${author}`,
    `committer-mail <${author.toLowerCase().replace(/ /g, '.')}@example.com>`,
    `committer-time ${time}`,
    'committer-tz +0530',
    `summary ${summary}`,
    'filename src/auth.js',
    `\t${content}`,
  ].join('\n');
}

const FIXTURE = [
  block(HASH_A, 1, 1, 'Siddhant Koli', T0, 'add login', 'function login(user) {', 2),
  // Same commit again: porcelain repeats only header + content.
  `${HASH_A} 2 2\n\t  return token;`,
  block(HASH_B, 3, 3, 'Ridhima Chavan', T0 + 2 * 86400, 'fix token expiry', '}'),
  block(ZERO, 4, 4, 'Not Committed Yet', T0 + 3 * 86400, 'Version of src/auth.js from standard input', '// wip'),
].join('\n');

test('parseBlamePorcelain reads author, time, summary — never the email', () => {
  const entries = parseBlamePorcelain(FIXTURE);
  assert.equal(entries.length, 4);
  assert.equal(entries[0].author, 'Siddhant Koli');
  assert.equal(entries[0].authorTime, T0);
  assert.equal(entries[0].summary, 'add login');
  assert.equal(entries[0].line, 1);
  assert.equal(entries[0].uncommitted, false);
  // The repeated-commit line inherits the cached commit details.
  assert.equal(entries[1].author, 'Siddhant Koli');
  assert.equal(entries[1].summary, 'add login');
  assert.equal(entries[2].author, 'Ridhima Chavan');
  // No email survives parsing anywhere.
  assert.doesNotMatch(JSON.stringify(entries), /@example\.com/);
  assert.doesNotMatch(JSON.stringify(entries), /author-mail/);
});

test('uncommitted lines: zero hash, Not Committed Yet, --contents stand-in', () => {
  const entries = parseBlamePorcelain(FIXTURE);
  assert.equal(entries[3].uncommitted, true);
  const fromBuffer = parseBlamePorcelain(
    block(ZERO, 1, 1, 'External file (--contents)', T0, 'Version of x from standard input', 'x'),
  );
  assert.equal(fromBuffer[0].uncommitted, true);
  assert.deepEqual(parseBlamePorcelain(''), []);
  assert.deepEqual(parseBlamePorcelain('garbage\nnot porcelain'), []);
});

test('formatBlameLine speaks author, relative + absolute date, hash, summary', () => {
  const [first] = parseBlamePorcelain(FIXTURE);
  assert.equal(
    formatBlameLine(first, NOW),
    'Line 1 was written by Siddhant Koli, 3 days ago, on 10 December 2026. Commit aaaaaaa: add login.',
  );
  assert.equal(
    formatBlameLine(first, NOW, 'en', true),
    'Line 1 was last changed 3 days ago, on 10 December 2026, by Siddhant Koli. Commit aaaaaaa: add login.',
  );
  const hindi = formatBlameLine(first, NOW, 'hi');
  assert.match(hindi, /लाइन 1 Siddhant Koli ने लिखी थी, 3 दिन पहले, 10 दिसंबर 2026 को।/);
  assert.match(hindi, /कमिट aaaaaaa: add login।/);
  assert.doesNotMatch(hindi, /@/);
});

test('formatBlameLine refuses to invent an author for uncommitted lines', () => {
  const entries = parseBlamePorcelain(FIXTURE);
  const spoken = formatBlameLine(entries[3], NOW);
  assert.match(spoken, /^Line 4 is not committed yet/);
  assert.doesNotMatch(spoken, /Not Committed Yet|Commit 0000000/);
  assert.match(formatBlameLine(entries[3], NOW, 'hi'), /लाइन 4 अभी कमिट नहीं हुई है/);
});

test('relative and absolute dates, both languages, author timezone honoured', () => {
  assert.equal(formatRelativeTime(T0, NOW), '3 days ago');
  assert.equal(formatRelativeTime(T0, NOW, 'hi'), '3 दिन पहले');
  assert.equal(formatRelativeTime(T0, T0 * 1000 + 30_000), 'just now');
  assert.equal(formatRelativeTime(T0, (T0 + 3600) * 1000), '1 hour ago');
  assert.equal(formatRelativeTime(T0, (T0 + 86400) * 1000), 'yesterday');
  assert.equal(formatRelativeTime(T0, (T0 + 86400) * 1000, 'hi'), 'कल');
  assert.equal(formatRelativeTime(T0, (T0 + 40 * 86400) * 1000), '1 month ago');
  assert.equal(formatRelativeTime(T0, (T0 + 800 * 86400) * 1000), '2 years ago');
  assert.equal(formatRelativeTime(T0 + 86400, NOW - 4 * 86400_000), 'in the future');
  // 04:30 UTC is 10:00 at +0530 on the 10th; at -0500 it is the 9th.
  assert.equal(formatBlameDate(T0, '+0530'), '10 December 2026');
  assert.equal(formatBlameDate(T0, '-0500'), '9 December 2026');
  assert.equal(formatBlameDate(T0, '+0530', 'hi'), '10 दिसंबर 2026');
});

test('range summary: main authors, most recent change, uncommitted apart', () => {
  const entries = parseBlamePorcelain(FIXTURE);
  const summary = summarizeBlameRange(entries);
  assert.equal(summary.totalLines, 4);
  assert.equal(summary.uncommittedLines, 1);
  assert.deepEqual(summary.authors, [
    { author: 'Siddhant Koli', lines: 2 },
    { author: 'Ridhima Chavan', lines: 1 },
  ]);
  assert.equal(summary.latest?.author, 'Ridhima Chavan');

  const spoken = formatBlameRange(entries, 'function login', 1, 4, NOW);
  assert.match(spoken, /^function login, lines 1 to 4: mostly written by Siddhant Koli \(2 of 4 lines\), Ridhima Chavan \(1 of 4 lines\)\./);
  assert.match(spoken, /Most recent change by Ridhima Chavan, yesterday, on 12 December 2026\. Commit bbbbbbb: fix token expiry\./);
  assert.match(spoken, /1 line is not committed yet\.$/);
  assert.doesNotMatch(spoken, /@/);

  const hindi = formatBlameRange(entries, 'function login', 1, 4, NOW, 'hi');
  assert.match(hindi, /function login, लाइन 1 से 4: ज़्यादातर Siddhant Koli \(2 लाइन\), Ridhima Chavan \(1 लाइन\)।/);
  assert.match(hindi, /सबसे हाल का बदलाव Ridhima Chavan का था, कल, 12 दिसंबर 2026 को।/);
});

test('range summary caps authors and handles all-uncommitted ranges', () => {
  const many = ['A One', 'B Two', 'C Three', 'D Four', 'E Five'].map(
    (author, i) =>
      block(String(i + 1).repeat(40), i + 1, i + 1, author, T0 + i, `c${i}`, 'x'),
  );
  const spoken = formatBlameRange(parseBlamePorcelain(many.join('\n')), 'function f', 1, 5, NOW);
  assert.match(spoken, /and 2 more authors/);

  const uncommittedOnly = parseBlamePorcelain(
    block(ZERO, 1, 1, 'Not Committed Yet', T0, 'wip', 'x'),
  );
  assert.match(
    formatBlameRange(uncommittedOnly, 'function f', 1, 1, NOW),
    /none of it is committed yet/,
  );
  assert.match(formatBlameRange([], 'function f', 1, 1, NOW), /no lines/);
});

test('buildBlameArgs is an argument array; the path can never be an option', () => {
  assert.deepEqual(buildBlameArgs('src/auth.js', 3, 3, false), [
    'blame', '--porcelain', '-L', '3,3', '--', 'src/auth.js',
  ]);
  assert.deepEqual(buildBlameArgs('-rf.js', 1, 9, true), [
    'blame', '--porcelain', '--contents', '-', '-L', '1,9', '--', '-rf.js',
  ]);
});

test('error classification and honest refusals, English and Hindi', () => {
  assert.equal(classifyBlameError("fatal: no such path 'x.js' in HEAD"), 'untracked');
  assert.equal(classifyBlameError('fatal: not a git repository (or any of the parent directories): .git'), 'notRepo');
  assert.equal(classifyBlameError('fatal: no such ref: HEAD'), 'noCommits');
  assert.equal(classifyBlameError('fatal: /x is outside repository at /y'), 'notRepo');
  assert.equal(classifyBlameError('fatal: something else'), 'failed');

  assert.match(blameFailure('noEditor'), /No file is open/);
  assert.match(blameFailure('untracked', 'en', 'notes.js'), /notes\.js is not tracked by git yet/);
  assert.match(blameFailure('notRepo'), /not in a git repository/);
  assert.match(blameFailure('noFunction'), /not inside a function/);
  assert.match(blameFailure('untracked', 'hi', 'notes.js'), /notes\.js अभी गिट में ट्रैक नहीं है/);
  assert.match(blameFailure('noEditor', 'hi'), /कोई फ़ाइल खुली नहीं है/);
});

import { parseBlamePhrase } from '../blamePhrase';
import { parseVoiceCommand } from '../parser';

test('english blame phrases: line, when, function', () => {
  for (const phrase of [
    'who wrote this line',
    'blame this line',
    'who authored this line',
    'who last changed this line',
    'git blame this line',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'gitBlame', scope: 'line' }, phrase);
  }
  assert.deepEqual(parseVoiceCommand('when was this line last changed'), {
    type: 'gitBlame', scope: 'line', when: true,
  });
  assert.deepEqual(parseVoiceCommand('who wrote this function'), {
    type: 'gitBlame', scope: 'function',
  });
  assert.deepEqual(parseVoiceCommand('blame this function'), {
    type: 'gitBlame', scope: 'function',
  });
  assert.deepEqual(parseVoiceCommand('when was this function last changed'), {
    type: 'gitBlame', scope: 'function', when: true,
  });
});

test('hindi and hinglish blame phrases answer in hindi', () => {
  assert.deepEqual(parseVoiceCommand('यह लाइन किसने लिखी'), {
    type: 'gitBlame', scope: 'line', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('यह लाइन कब बदली'), {
    type: 'gitBlame', scope: 'line', when: true, language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('यह फंक्शन किसने लिखा'), {
    type: 'gitBlame', scope: 'function', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('yeh line kisne likhi'), {
    type: 'gitBlame', scope: 'line', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('is function ko kisne likha'), {
    type: 'gitBlame', scope: 'function', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('yeh line kab badli'), {
    type: 'gitBlame', scope: 'line', when: true, language: 'hi',
  });
});

test('negated blame asks are refused, never acted on', () => {
  for (const phrase of [
    'do not blame this line',
    "don't tell me who wrote this line",
    'never blame this function',
    'blame mat batao',
    'yeh line mat batao',
  ]) {
    assert.equal(parseBlamePhrase(phrase), undefined, phrase);
    assert.notEqual(parseVoiceCommand(phrase).type, 'gitBlame', phrase);
  }
});

test('neighbouring git phrases are not hijacked by blame', () => {
  assert.deepEqual(parseVoiceCommand('git status'), { type: 'gitStatus' });
  assert.deepEqual(parseVoiceCommand('what changed'), { type: 'gitStatus' });
  assert.deepEqual(parseVoiceCommand('detailed git status'), { type: 'gitStatusDetailed' });
  assert.deepEqual(parseVoiceCommand('diff summary'), { type: 'gitDiffSummary' });
  assert.deepEqual(parseVoiceCommand('last commits'), { type: 'gitLastCommits' });
  assert.deepEqual(parseVoiceCommand('last 3 commits'), { type: 'gitLastCommits', count: 3 });
  assert.deepEqual(parseVoiceCommand('list branches'), { type: 'gitListBranches' });
  assert.deepEqual(parseVoiceCommand('review changes'), { type: 'reviewDiff' });
  assert.equal(parseVoiceCommand('who uses login').type, 'findUsages');
  assert.equal(parseVoiceCommand('who wrote the login function').type, 'unknown');
});
