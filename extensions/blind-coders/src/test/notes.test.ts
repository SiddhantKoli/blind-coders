/**
 * Voice-notes pure-logic tests — plain node:test, no VS Code host.
 * Run with: npm run test:unit   (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_NOTES,
  appendNote,
  describeNote,
  findNotesByKeyword,
  formatAmbiguousNotes,
  formatNoteFull,
  formatNoteList,
  isUsableNoteText,
  normalizeNoteText,
  notesAtLine,
  notesForFile,
  previewNoteText,
  removeNoteByNumber,
  sanitizeNotes,
} from '../notes';
import type { VoiceNote } from '../notes';

function note(
  text: string,
  extra: Partial<VoiceNote> = {},
): VoiceNote {
  return {
    id: `id-${text}`,
    text,
    createdAt: 1765936800000, // 2025-12-17T02:00:00Z
    uri: 'file:///workspace/src/auth.js',
    pathLabel: 'src/auth.js',
    line: 12,
    ...extra,
  };
}

test('note text normalizes quotes and spacing, scaffolding is unusable', () => {
  assert.equal(normalizeNoteText('  "check   the token" '), 'check the token');
  for (const bad of ['', 'note', 'saying', 'for this line', 'x'.repeat(1001)]) {
    assert.equal(isUsableNoteText(bad), false, JSON.stringify(bad.slice(0, 20)));
  }
  assert.equal(isUsableNoteText('टोकन की expiry देखनी है'), true);
});

test('sanitize drops malformed stored entries and keeps valid ones in order', () => {
  const cleaned = sanitizeNotes([
    note('first'),
    null,
    'nope',
    { id: 'x', text: '', createdAt: 1 },
    { id: 'y', text: 'no date' },
    note('first'), // duplicate id keeps the first
    note('journal only', { uri: undefined, pathLabel: undefined, line: undefined }),
    note('bad line kept, line dropped', { line: 0 }),
  ]);
  assert.deepEqual(
    cleaned.map((n) => n.text),
    ['first', 'journal only', 'bad line kept, line dropped'],
  );
  assert.equal(cleaned[1].uri, undefined);
  assert.equal(cleaned[2].line, undefined);
  assert.deepEqual(sanitizeNotes(undefined), []);
  assert.deepEqual(sanitizeNotes({ text: 'x' }), []);
});

test('append refuses past the cap instead of dropping the oldest', () => {
  const full = Array.from({ length: MAX_NOTES }, (_, i) =>
    note(`n${i}`, { id: `id-${i}` }),
  );
  const refused = appendNote(full, note('one more'));
  assert.equal(refused.added, false);
  assert.equal(refused.notes.length, MAX_NOTES);
  const ok = appendNote([note('a')], note('b'));
  assert.equal(ok.added, true);
  assert.deepEqual(ok.notes.map((n) => n.text), ['a', 'b']);
});

test('notes for a file / line keep their journal numbers', () => {
  const notes = [
    note('auth thought'),
    note('other file', { uri: 'file:///workspace/src/cart.js', pathLabel: 'src/cart.js', line: 3 }),
    note('same line again'),
    note('journal only', { uri: undefined, pathLabel: undefined, line: undefined }),
  ];
  assert.deepEqual(
    notesForFile(notes, 'file:///workspace/src/auth.js').map((e) => e.number),
    [1, 3],
  );
  assert.deepEqual(
    notesAtLine(notes, 'file:///workspace/src/auth.js', 12).map((e) => e.number),
    [1, 3],
  );
  assert.deepEqual(notesAtLine(notes, 'file:///workspace/src/auth.js', 99), []);
});

test('keyword lookup: unique found, several ambiguous, none missing', () => {
  const notes = [note('check token expiry'), note('token refresh is slow'), note('cart total')];
  const unique = findNotesByKeyword(notes, 'CART');
  assert.equal(unique.kind, 'found');
  if (unique.kind === 'found') {
    assert.equal(unique.number, 3);
  }
  const many = findNotesByKeyword(notes, 'token');
  assert.equal(many.kind, 'ambiguous');
  if (many.kind === 'ambiguous') {
    assert.deepEqual(many.candidates.map((c) => c.number), [1, 2]);
    assert.match(formatAmbiguousNotes('token', many.candidates), /matches 2 notes/);
  }
  assert.equal(findNotesByKeyword(notes, 'nope').kind, 'missing');
  assert.equal(findNotesByKeyword(notes, '  ').kind, 'missing');
});

test('remove by number renumbers and refuses out-of-range numbers', () => {
  const notes = [note('a'), note('b'), note('c')];
  const { notes: next, removed } = removeNoteByNumber(notes, 2);
  assert.equal(removed?.text, 'b');
  assert.deepEqual(next.map((n) => n.text), ['a', 'c']);
  assert.equal(removeNoteByNumber(notes, 0).removed, undefined);
  assert.equal(removeNoteByNumber(notes, 4).removed, undefined);
  assert.equal(removeNoteByNumber(notes, 1.5).removed, undefined);
});

test('spoken list names recent notes with numbers and counts older ones', () => {
  assert.match(formatNoteList([]), /No notes yet\. Say, add note/);
  assert.match(
    formatNoteList([], { scope: 'for this file' }),
    /No notes for this file yet/,
  );
  const entries = Array.from({ length: 12 }, (_, i) => ({
    note: note(`thought ${i + 1}`, { id: `id-${i}` }),
    number: i + 1,
  }));
  const spoken = formatNoteList(entries);
  assert.match(spoken, /^12 notes: Note 3, src\/auth\.js line 12: thought 3/);
  assert.match(spoken, /2 older notes are not read out/);
  assert.match(spoken, /Note 12, src\/auth\.js line 12: thought 12/);
});

test('full readback carries number, date, place and untruncated text', () => {
  const long = 'word '.repeat(40).trim();
  const spoken = formatNoteFull(note(long), 3);
  assert.match(spoken, /^Note 3, taken 2025-12-17, src\/auth\.js line 12: /);
  assert.ok(spoken.endsWith(long));
  assert.equal(
    describeNote(note('journal only', { pathLabel: undefined, line: undefined }), 1),
    'Note 1: journal only',
  );
  assert.ok(previewNoteText(long).endsWith('…'));
  assert.ok(previewNoteText(long).length <= 80);
});
