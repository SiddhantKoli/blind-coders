/**
 * Listening-budget summariser tests — speaking-time
 * estimation at the stated rates, budget fitting in English
 * and Hindi (every chunk within its word budget, framing
 * included), ranked facts dropping lowest-first into
 * continuation chunks that exhaust honestly, secret-looking
 * lines never included, empty and tiny files, phrase
 * parsing in English, Hinglish and Devanagari Hindi with
 * negations refused and neighbours (summarize this file,
 * explain this file, project summary, read file, bare
 * continue) not hijacked, help caps, and every stated
 * README command total matching package.json. Plain
 * node:test; the editor wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  buildListenSummary,
  countWords,
  estimateSeconds,
  extractListenFacts,
  formatDuration,
  formatListeningTime,
  formatNoSummaryInProgress,
  formatSummaryDone,
  isSecretLookingLine,
  maxWordsForBudget,
} from '../listenBudgetPure';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';
import { parseVoiceCommand } from '../parser';

const SAMPLE = [
  '// Handles sign in, sessions and password resets for users.',
  "import { db } from './db';",
  "import { mailer } from './mailer';",
  "import { hash } from './hash';",
  "import { tokens } from './tokens';",
  "import { audit } from './audit';",
  'export class AuthService {}',
  'export function login() {}',
  'export function logout() {}',
  'export function refreshSession() {}',
  'export function resetPassword() {}',
  'export function verifyEmail() {}',
  'export function lockAccount() {}',
  'export function unlockAccount() {}',
  'export function currentUser() {}',
  'export function requireRole() {}',
  'function helperOne() {}',
  'function helperTwo() {}',
  '// TODO add rate limiting',
  '// FIXME session expiry is wrong',
  'function risky() { try { eval(input); } catch { throw new Error(); } }',
  "describe('auth', () => { it('logs in', () => {}); });",
].join('\n');

test('estimator: words to seconds and budget to words at stated rates', () => {
  assert.equal(estimateSeconds(150, 'en'), 60);
  assert.equal(estimateSeconds(75, 'en'), 30);
  assert.equal(estimateSeconds(120, 'hi'), 60);
  assert.equal(estimateSeconds(0, 'en'), 0);
  assert.equal(maxWordsForBudget(30, 'en'), 75);
  assert.equal(maxWordsForBudget(60, 'en'), 150);
  assert.equal(maxWordsForBudget(30, 'hi'), 60);
  assert.equal(maxWordsForBudget(60, 'hi'), 120);
  assert.equal(countWords('  one two  three '), 3);
  assert.equal(countWords(''), 0);
  assert.equal(formatDuration(30, 'en'), 'about 30 seconds');
  assert.equal(formatDuration(60, 'en'), 'about 1 minute');
  assert.equal(formatDuration(125, 'en'), 'about 2 minutes 5 seconds');
  assert.equal(formatDuration(60, 'hi'), 'लगभग 1 मिनट');
});

test('budget: 30-second English answer fits, framing included', () => {
  const plan = buildListenSummary({
    fileName: 'auth.ts',
    languageId: 'typescript',
    text: SAMPLE,
    budgetSeconds: 30,
    language: 'en',
  });
  assert.equal(plan.maxWords, 75);
  assert.ok(plan.chunks.length > 1, 'sample needs a continuation');
  for (const chunk of plan.chunks) {
    assert.ok(
      countWords(chunk) <= plan.maxWords,
      `chunk is ${countWords(chunk)} words: ${chunk}`,
    );
  }
  assert.match(plan.chunks[0], /^30-second summary of auth\.ts, assuming 150 words per minute\./);
  assert.match(plan.chunks[0], /Say continue the summary for more\.$/);
  // A 60-second budget fits strictly more in the first chunk.
  const minute = buildListenSummary({
    fileName: 'auth.ts',
    languageId: 'typescript',
    text: SAMPLE,
    budgetSeconds: 60,
    language: 'en',
  });
  assert.equal(minute.maxWords, 150);
  assert.ok(countWords(minute.chunks[0]) > countWords(plan.chunks[0]));
  for (const chunk of minute.chunks) {
    assert.ok(countWords(chunk) <= 150, chunk);
  }
});

test('budget: Hindi answer is Devanagari and fits the slower rate', () => {
  const plan = buildListenSummary({
    fileName: 'auth.ts',
    languageId: 'typescript',
    text: SAMPLE,
    budgetSeconds: 30,
    language: 'hi',
  });
  assert.equal(plan.maxWords, 60);
  for (const chunk of plan.chunks) {
    assert.ok(countWords(chunk) <= 60, `chunk over budget: ${chunk}`);
    assert.match(chunk, /[\u0900-\u097F]/, 'Devanagari present');
  }
  assert.match(plan.chunks[0], /120 शब्द प्रति मिनट मानकर/);
});

test('generic phrase default is stated in the answer', () => {
  const plan = buildListenSummary({
    fileName: 'auth.ts',
    languageId: 'typescript',
    text: SAMPLE,
    budgetSeconds: 30,
    language: 'en',
    defaulted: true,
  });
  assert.match(plan.chunks[0], /^No budget stated, so a 30-second summary/);
  assert.ok(countWords(plan.chunks[0]) <= 75);
});

test('ranking: lowest-ranked facts drop out of the first chunk first', () => {
  const facts = extractListenFacts('auth.ts', 'typescript', SAMPLE);
  assert.deepEqual(
    facts.map((fact) => fact.rank),
    [...facts.map((fact) => fact.rank)].sort((a, b) => a - b),
  );
  const plan = buildListenSummary({
    fileName: 'auth.ts',
    languageId: 'typescript',
    text: SAMPLE,
    budgetSeconds: 30,
    language: 'en',
  });
  const first = plan.chunks[0];
  assert.match(first, /auth\.ts is a TypeScript file/);
  assert.match(first, /Opening comment:/);
  assert.match(first, /Exports or public symbols:/);
  // Imports, TODOs and error-prone markers rank lower and
  // are dropped from chunk one, not squeezed in ahead of
  // higher-ranked facts.
  assert.doesNotMatch(first, /Open markers:/);
  assert.doesNotMatch(first, /Error-prone markers:/);
  const rest = plan.chunks.slice(1).join(' ');
  assert.match(rest, /Open markers: 1 TODO and 1 FIXME-style marker\./);
  assert.match(rest, /Error-prone markers:/);
  assert.match(plan.chunks.join(' '), /5 imports:/);
});

test('continuation chunks exhaust honestly and stay in budget', () => {
  const plan = buildListenSummary({
    fileName: 'auth.ts',
    languageId: 'typescript',
    text: SAMPLE,
    budgetSeconds: 30,
    language: 'en',
  });
  assert.ok(plan.chunks.length >= 2);
  // Only the non-final chunks offer more; the final chunk
  // makes no such promise, and the done / none messages are
  // explicit rather than silence.
  for (const chunk of plan.chunks.slice(0, -1)) {
    assert.match(chunk, /Say continue the summary for more\.$/);
  }
  assert.doesNotMatch(plan.chunks.at(-1) ?? '', /Say continue/);
  assert.match(formatSummaryDone('en'), /That was everything/);
  assert.match(formatNoSummaryInProgress('en'), /No summary is in progress/);
  assert.match(formatSummaryDone('hi'), /बस इतना ही था/);
  assert.match(formatNoSummaryInProgress('hi'), /कोई सारांश चल नहीं रहा/);
});

test('secret-looking lines are never included', () => {
  const secretFile = [
    '// token=do-not-speak-this-value',
    'export const apiKey = "sk-live-do-not-speak";',
    'const password = "hunter2-do-not-speak";',
    'export function visible() {}',
    'const blob = "abcdefghijklmnopqrstuvwxyz0123456789ABCD";',
  ].join('\n');
  assert.equal(isSecretLookingLine('const password = "x";'), true);
  assert.equal(isSecretLookingLine('token: abc'), true);
  assert.equal(isSecretLookingLine('export function login() {}'), false);
  const plan = buildListenSummary({
    fileName: 'secrets.ts',
    languageId: 'typescript',
    text: secretFile,
    budgetSeconds: 60,
    language: 'en',
  });
  const spoken = plan.chunks.join(' ');
  assert.doesNotMatch(spoken, /do-not-speak|hunter2|apiKey|abcdefghijklmnopqrstuvwxyz/);
  assert.match(spoken, /visible/);
});

test('empty and tiny files are summarised honestly', () => {
  const empty = buildListenSummary({
    fileName: 'empty.ts',
    languageId: 'typescript',
    text: '',
    budgetSeconds: 30,
    language: 'en',
  });
  assert.equal(empty.chunks.length, 1);
  assert.match(empty.chunks[0], /empty\.ts is an empty TypeScript file, 0 lines\./);
  const tiny = buildListenSummary({
    fileName: 'tiny.py',
    languageId: 'python',
    text: '"""Greets the user."""\n\ndef greet():\n    return "hi"\n',
    budgetSeconds: 30,
    language: 'en',
  });
  assert.equal(tiny.chunks.length, 1);
  assert.match(tiny.chunks[0], /Opening comment: Greets the user\./);
  assert.match(tiny.chunks[0], /greet/);
  assert.ok(countWords(tiny.chunks[0]) <= 75);
});

test('listening time: file and selection, rate stated, both languages', () => {
  const text = Array.from({ length: 150 }, () => 'word').join(' ');
  const en = formatListeningTime({
    fileName: 'auth.ts',
    scope: 'file',
    text,
    language: 'en',
  });
  assert.match(en, /Reading auth\.ts aloud would take about 1 minute to hear: 150 words/);
  assert.match(en, /assuming 150 words per minute/);
  assert.match(en, /30-second summary would fit about 75 words/);
  const selection = formatListeningTime({
    fileName: 'auth.ts',
    scope: 'selection',
    text: 'one two three',
    language: 'en',
  });
  assert.match(selection, /^The selection would take about 1 second/);
  const hi = formatListeningTime({
    fileName: 'auth.ts',
    scope: 'file',
    text,
    language: 'hi',
  });
  assert.match(hi, /120 शब्द प्रति मिनट मानकर/);
  assert.match(hi, /[\u0900-\u097F]/);
});

test('phrases: budgets in English, Hinglish and Devanagari', () => {
  assert.deepEqual(parseVoiceCommand('summarise this file in 30 seconds'), {
    type: 'listenBudgetSummary',
    budgetSeconds: 30,
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('give me a one minute summary'), {
    type: 'listenBudgetSummary',
    budgetSeconds: 60,
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('give me a brief summary of this file'), {
    type: 'listenBudgetSummary',
    budgetSeconds: 30,
    defaulted: true,
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('30 second mein summary do'), {
    type: 'listenBudgetSummary',
    budgetSeconds: 30,
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('ek minute ki summary batao'), {
    type: 'listenBudgetSummary',
    budgetSeconds: 60,
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('30 सेकंड में सारांश दो'), {
    type: 'listenBudgetSummary',
    budgetSeconds: 30,
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('एक मिनट का सारांश बताओ'), {
    type: 'listenBudgetSummary',
    budgetSeconds: 60,
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('continue the summary'), {
    type: 'listenBudgetContinue',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('सारांश आगे सुनाओ'), {
    type: 'listenBudgetContinue',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('how long will this take to hear'), {
    type: 'listenBudgetTime',
    scope: 'auto',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('how long will this selection take to hear'),
    { type: 'listenBudgetTime', scope: 'selection', language: 'en' },
  );
  assert.deepEqual(
    parseVoiceCommand('इस फ़ाइल को सुनने में कितना समय लगेगा'),
    { type: 'listenBudgetTime', scope: 'file', language: 'hi' },
  );
  // These two TIME_FILE_EN phrases were dead: the keyword
  // gate matched neither "read aloud" nor "reading"
  // (audit36). Their negations stay refused, and plain
  // "read this file aloud" is not stolen.
  for (const phrase of [
    'how long will this file take to read aloud',
    'how long will reading this file take',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'listenBudgetTime', scope: 'file', language: 'en' },
      phrase,
    );
    assert.equal(
      parseVoiceCommand(`do not ${phrase}`).type,
      'unknown',
      `negated: ${phrase}`,
    );
  }
  assert.notEqual(
    parseVoiceCommand('read this file aloud').type,
    'listenBudgetTime',
  );
});

test('phrases: negations refused as unknown', () => {
  for (const phrase of [
    'do not summarise this file in 30 seconds',
    "don't give me a one minute summary",
    'never continue the summary',
    '30 second mein summary mat do',
    'सारांश आगे मत सुनाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('phrases: neighbours are not hijacked', () => {
  assert.equal(parseVoiceCommand('summarize this file').type, 'describeFile');
  assert.equal(parseVoiceCommand('summarise this file').type, 'describeFile');
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.equal(parseVoiceCommand('project summary').type, 'workspaceSummary');
  assert.equal(
    parseVoiceCommand('summarize this project').type,
    'workspaceSummary',
  );
  assert.notEqual(parseVoiceCommand('read file').type, 'listenBudgetSummary');
  assert.notEqual(parseVoiceCommand('read this file').type, 'listenBudgetSummary');
  assert.equal(parseVoiceCommand('continue').type, 'debugContinue');
  assert.notEqual(
    parseVoiceCommand('summarise this file in 30 seconds with ai').type,
    'listenBudgetSummary',
  );
  assert.deepEqual(parseVoiceCommand('help with listening budget'), {
    type: 'help',
    topic: 'listening budget',
  });
});

test('help: aliases only, unique, every topic under the cap', () => {
  assert.ok(formatHelp().length < 500, `overview is ${formatHelp().length}`);
  for (const topic of HELP_TOPICS) {
    assert.ok(
      formatHelp(topic.id).length < 500,
      `${topic.id} help is ${formatHelp(topic.id).length} chars`,
    );
  }
  assert.equal(resolveHelpTopic('listening budget')?.id, 'summary');
  assert.equal(resolveHelpTopic('timed summary')?.id, 'summary');
  assert.equal(resolveHelpTopic('listening time')?.id, 'summary');
  const owners = new Map<string, string>();
  for (const topic of HELP_TOPICS) {
    for (const alias of [topic.id, ...topic.aliases]) {
      const key = alias.toLowerCase();
      assert.ok(
        !owners.has(key) || owners.get(key) === topic.id,
        `alias "${alias}" claimed twice`,
      );
      owners.set(key, topic.id);
    }
  }
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  ) as { contributes: { commands: unknown[] } };
  const count = pkg.contributes.commands.length;
  const flat = fs
    .readFileSync(path.join(root, 'README.md'), 'utf8')
    .replace(/\s+/g, ' ');
  const stated = [...flat.matchAll(/(\d+) commands in total/g)].map((m) =>
    Number(m[1]),
  );
  assert.ok(stated.length > 10, 'README states the total repeatedly');
  for (const total of stated) {
    assert.equal(total, count, 'every stated total is the real count');
  }
  assert.match(flat, /Listening-budget summariser by voice/);
});
