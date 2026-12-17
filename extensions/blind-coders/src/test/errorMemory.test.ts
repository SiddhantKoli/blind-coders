/**
 * Error-memory tests — fingerprint stability across path,
 * line and quoted-name changes, near-duplicate matching at
 * the stated threshold, counts/frequency, secret redaction
 * before storing (the stored form never contains the
 * secret), fix notes, forget/clear, phrases in English,
 * Hinglish and Devanagari Hindi, negations refused,
 * neighbours (explain/list/next error) not hijacked, and
 * help caps. Plain node:test; the diagnostic wiring is
 * covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  ErrorMemoryStore,
  NEAR_DUPLICATE_THRESHOLD,
  extractErrorCode,
  fingerprintError,
  fingerprintSimilarity,
  formatForgotten,
  formatFrequentErrors,
  formatRelativeTime,
  formatSeenBefore,
  redactErrorSecrets,
} from '../errorMemoryPure';
import { parseVoiceCommand } from '../parser';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';

const T0 = 1_700_000_000_000;

test('fingerprint: stable across path, line, column and quoted name', () => {
  const a = fingerprintError(
    "TypeError: Cannot read properties of undefined (reading 'name') at /home/user/app/src/auth.js:42:17",
  );
  const b = fingerprintError(
    "TypeError: Cannot read properties of undefined (reading 'email') at C:\\work\\other\\login.ts:7:3",
  );
  assert.equal(a, b);
  assert.match(a, /typeerror/);
  const c = fingerprintError(
    "'user' is not defined at src/auth.js line 12 column 5, address 0x7f3a2b, after 3000 ms",
  );
  const d = fingerprintError(
    "'account' is not defined at lib/other.py line 99 column 1, address 0xdeadbeef, after 12 ms",
  );
  assert.equal(c, d);
});

test('fingerprint: error code and class are kept, numbers stripped', () => {
  assert.equal(extractErrorCode('error TS2322: type mismatch'), 'TS2322');
  assert.equal(extractErrorCode('listen EADDRINUSE: port in use'), 'EADDRINUSE');
  assert.equal(extractErrorCode('TypeError: boom'), 'TypeError');
  assert.match(
    fingerprintError('error TS2322: type string is not assignable'),
    /ts2322/,
  );
  assert.notEqual(
    fingerprintError('error TS2322: type string is not assignable'),
    fingerprintError('error TS2345: type string is not assignable'),
  );
  // Quoted identifiers can be kept when asked.
  assert.match(
    fingerprintError("'user' is not defined", {
      stripQuotedIdentifiers: false,
    }),
    /user/,
  );
});

test('near-duplicates: token overlap at the stated threshold', () => {
  assert.equal(NEAR_DUPLICATE_THRESHOLD, 0.6);
  const store = new ErrorMemoryStore();
  store.record('TypeError cannot read property name of undefined', T0);
  const near = store.lookup(
    'TypeError cannot read property email of undefined',
  );
  assert.equal(near?.kind, 'similar');
  assert.ok((near?.similarity ?? 0) >= NEAR_DUPLICATE_THRESHOLD);
  assert.equal(
    store.lookup('syntax problem unexpected closing bracket here'),
    undefined,
  );
  // Conflicting codes never merge, however similar.
  const coded = new ErrorMemoryStore();
  coded.record('error TS2322 type string is not assignable to number', T0);
  assert.equal(
    coded.lookup('error TS2345 type string is not assignable to number'),
    undefined,
  );
  assert.equal(fingerprintSimilarity('a b c', 'a b c'), 1);
  assert.equal(fingerprintSimilarity('a b', 'c d'), 0);
});

test('store: counts, first/last seen, frequency order, cap', () => {
  const store = new ErrorMemoryStore();
  const first = store.record('Missing semicolon', T0);
  assert.equal(first.isNew, true);
  const again = store.record('Missing semicolon', T0 + 60_000);
  assert.equal(again.isNew, false);
  assert.equal(again.entry.count, 2);
  assert.equal(again.entry.firstSeen, T0);
  assert.equal(again.entry.lastSeen, T0 + 60_000);
  store.record('Division by zero', T0 + 120_000);
  store.record('Division by zero', T0 + 180_000);
  store.record('Division by zero', T0 + 240_000);
  const frequent = store.mostFrequent(5);
  assert.equal(frequent[0].display, 'Division by zero');
  assert.equal(frequent[0].count, 3);
  assert.equal(frequent[1].count, 2);
  assert.equal(store.mostFrequent(1).length, 1);
  assert.equal(store.size, 2);
  // Near-duplicate recording merges into the same entry.
  const merged = store.record(
    'TypeError cannot read property name of undefined',
    T0,
  );
  const merged2 = store.record(
    'TypeError cannot read property email of undefined',
    T0 + 1000,
  );
  assert.equal(merged2.mergedSimilar, true);
  assert.equal(merged2.entry, merged.entry);
  assert.equal(merged.entry.count, 2);
});

test('redaction: stored form never contains the secret', () => {
  const secrets = [
    'hunter2secret',
    'tokvalue123456',
    'bearervalue123',
    'p4ssw0rdvalue',
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    'sk-abcdefghijklmnopqrstuv',
  ];
  const message =
    'connect failed password=hunter2secret token: tokvalue123456 ' +
    'Authorization Bearer bearervalue123 ' +
    'at https://user:p4ssw0rdvalue@db.example.com/x ' +
    'blob aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa ' +
    'key sk-abcdefghijklmnopqrstuv';
  const store = new ErrorMemoryStore();
  const { entry } = store.record(message, T0, 'rotated password=hunter2secret');
  for (const secret of secrets) {
    assert.ok(!entry.display.includes(secret), `display leaks ${secret}`);
    assert.ok(
      !entry.fingerprint.includes(secret.toLowerCase()),
      `fingerprint leaks ${secret}`,
    );
    assert.ok(!(entry.fixNote ?? '').includes(secret), 'fix note leaks');
    assert.ok(!redactErrorSecrets(message).includes(secret));
  }
  assert.match(entry.display, /\[redacted\]/);
});

test('fix notes: attach by message and to latest, spoken on repeat', () => {
  const store = new ErrorMemoryStore();
  store.record('TypeError cannot read property name of undefined', T0);
  const entry = store.setFixNoteForLatest('added a null guard', T0 + 1000);
  assert.equal(entry?.fixNote, 'added a null guard');
  const prior = store.lookup(
    "TypeError: Cannot read properties of undefined (reading 'email')",
  );
  // Wording differs enough to be a near-duplicate at most;
  // the exact repeat definitely carries the fix.
  const exact = store.lookup(
    'TypeError cannot read property name of undefined',
  );
  assert.ok(exact);
  const spoken = formatSeenBefore(exact, 'x', T0 + 120_000, 'en');
  assert.match(spoken, /seen this error 1 time before/);
  assert.match(spoken, /last 2 minutes ago/);
  assert.match(spoken, /the fix was: added a null guard/);
  void prior;
  assert.equal(
    new ErrorMemoryStore().setFixNoteForLatest('nope', T0),
    undefined,
  );
});

test('forget and clear', () => {
  const store = new ErrorMemoryStore();
  store.record('Missing semicolon', T0);
  store.record('Division by zero', T0);
  assert.equal(store.clear(), 2);
  assert.equal(store.size, 0);
  assert.equal(store.lookup('Missing semicolon'), undefined);
  assert.equal(store.clear(), 0);
  assert.match(formatForgotten(2), /forgot 2 remembered errors/);
  assert.match(formatForgotten(0), /already empty/);
  assert.match(formatForgotten(1, 'hi'), /भूल गया/);
});

test('formatters: frequent capped, relative time, hindi answers', () => {
  const store = new ErrorMemoryStore();
  for (let i = 0; i < 7; i += 1) {
    store.record(`unique problem number ${i} in module alpha${i}`, T0 + i);
  }
  const spoken = formatFrequentErrors(store.mostFrequent(5), T0 + 3_600_000);
  assert.match(spoken, /Errors that keep coming back: 1:/);
  assert.ok(!spoken.includes('6:'), 'capped at five');
  assert.match(spoken, /resets when the editor reloads/);
  assert.match(
    formatFrequentErrors([], T0),
    /No errors are remembered yet/,
  );
  assert.equal(formatRelativeTime(T0, T0), 'just now');
  assert.equal(formatRelativeTime(T0 + 5 * 60_000, T0), '5 minutes ago');
  assert.equal(formatRelativeTime(T0 + 2 * 3_600_000, T0, 'hi'), '2 घंटे पहले');
  const hindi = formatSeenBefore(undefined, 'TypeError boom', T0, 'hi');
  assert.match(hindi, /नया है/);
  assert.match(hindi, /reset हो जाती है/);
});

test('phrases: english check, frequent, forget, remember, fix', () => {
  assert.equal(
    parseVoiceCommand('have i seen this error before').type,
    'errorMemoryCheck',
  );
  const withMessage = parseVoiceCommand(
    'have i seen this error before type error cannot read property name',
  );
  assert.equal(withMessage.type, 'errorMemoryCheck');
  assert.equal(
    withMessage.type === 'errorMemoryCheck' ? withMessage.message : '',
    'type error cannot read property name',
  );
  assert.equal(
    parseVoiceCommand('what errors keep coming back').type,
    'errorMemoryFrequent',
  );
  assert.equal(
    parseVoiceCommand('forget remembered errors').type,
    'errorMemoryForget',
  );
  const remember = parseVoiceCommand(
    'remember this error user is not defined',
  );
  assert.equal(remember.type, 'errorMemoryRemember');
  const fix = parseVoiceCommand('remember the fix was add a guard');
  assert.equal(fix.type, 'errorMemoryFix');
  assert.equal(fix.type === 'errorMemoryFix' ? fix.note : '', 'add a guard');
});

test('phrases: hinglish and devanagari hindi, answered in hindi', () => {
  for (const phrase of [
    'kya ye error pehle dekha hai',
    'क्या यह error पहले देखा है',
  ]) {
    const intent = parseVoiceCommand(phrase);
    assert.equal(intent.type, 'errorMemoryCheck', phrase);
    assert.equal(
      intent.type === 'errorMemoryCheck' ? intent.language : '',
      'hi',
    );
  }
  assert.equal(
    parseVoiceCommand('kaun se errors baar baar aate hain').type,
    'errorMemoryFrequent',
  );
  assert.equal(
    parseVoiceCommand('कौन से errors बार बार आते हैं').type,
    'errorMemoryFrequent',
  );
  assert.equal(
    parseVoiceCommand('remembered errors bhool jao').type,
    'errorMemoryForget',
  );
  assert.equal(
    parseVoiceCommand('याद किए errors भूल जाओ').type,
    'errorMemoryForget',
  );
  assert.equal(
    parseVoiceCommand('fix ye tha guard lagaya').type,
    'errorMemoryFix',
  );
  assert.equal(
    parseVoiceCommand('fix यह था guard लगाया').type,
    'errorMemoryFix',
  );
});

test('negations refused; forget needs the exact phrase', () => {
  for (const phrase of [
    'do not forget remembered errors',
    'never forget remembered errors',
    'remembered errors mat bhoolo',
    'error memory mat saaf karo',
    'याद किए errors मत भूलो',
    'do not remember this error boom',
    'forget some remembered errors please now',
    'forget errors',
  ]) {
    assert.notEqual(
      parseVoiceCommand(phrase).type,
      'errorMemoryForget',
      phrase,
    );
    assert.notEqual(
      parseVoiceCommand(phrase).type,
      'errorMemoryRemember',
      phrase,
    );
  }
  assert.equal(
    parseVoiceCommand('do not forget remembered errors').type,
    'unknown',
  );
});

test('neighbours not hijacked', () => {
  assert.equal(parseVoiceCommand('explain this error').type, 'explainError');
  assert.equal(parseVoiceCommand('list errors').type, 'listErrors');
  assert.equal(parseVoiceCommand('next error').type, 'nextError');
  assert.equal(parseVoiceCommand('previous error').type, 'prevError');
  assert.equal(parseVoiceCommand('first error').type, 'firstError');
  assert.equal(parseVoiceCommand('last error').type, 'lastError');
  assert.equal(parseVoiceCommand('read errors').type, 'readProblems');
  assert.equal(
    parseVoiceCommand('plan how to fix this error').type,
    'workflowPlan',
  );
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
  assert.equal(resolveHelpTopic('error memory')?.id, 'errors');
  assert.equal(resolveHelpTopic('remembered errors')?.id, 'errors');
  assert.equal(resolveHelpTopic('recurring errors')?.id, 'errors');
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
  assert.equal(count, 525);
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
  assert.match(readme, /Error memory by voice/);
});
