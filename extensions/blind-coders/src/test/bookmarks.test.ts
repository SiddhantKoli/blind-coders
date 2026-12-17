/**
 * Voice-bookmark pure-logic tests — plain node:test, no VS Code host.
 * Run with: npm run test:unit   (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_BOOKMARKS,
  bookmarksAt,
  defaultBookmarkName,
  describeBookmark,
  findBookmark,
  formatAmbiguousBookmarks,
  formatBookmarkList,
  isUsableBookmarkName,
  normalizeBookmarkName,
  removeBookmark,
  sanitizeBookmarks,
  upsertBookmark,
} from '../bookmarks';
import type { Bookmark } from '../bookmarks';

function bm(name: string, line = 12, uri = 'file:///workspace/src/auth.js'): Bookmark {
  return { name, uri, pathLabel: 'src/auth.js', line, preview: 'const token = 1;' };
}

test('bookmark names normalize case, quotes, punctuation and spacing', () => {
  assert.equal(normalizeBookmarkName('  "Login   Start". '), 'login start');
  assert.equal(normalizeBookmarkName("it's here"), "it's here");
  assert.equal(normalizeBookmarkName(''), '');
});

test('scaffolding words are not usable bookmark names', () => {
  for (const bad of ['', 'bookmark', 'this line', 'named', 'here', 'x'.repeat(61)]) {
    assert.equal(isUsableBookmarkName(bad), false, JSON.stringify(bad));
  }
  assert.equal(isUsableBookmarkName('login start'), true);
  assert.equal(isUsableBookmarkName('लॉगिन'), true);
});

test('sanitize drops malformed stored entries and keeps valid ones', () => {
  const cleaned = sanitizeBookmarks([
    bm('login'),
    null,
    'nope',
    { name: 'no uri', line: 3 },
    { name: 'bad line', uri: 'file:///x', line: 0 },
    { name: 'float line', uri: 'file:///x', line: 2.5 },
    { name: 'bookmark', uri: 'file:///x', line: 2 },
    { name: 'logout', uri: 'file:///workspace/src/auth.js', line: 30, character: -1, preview: '  out  ' },
  ]);
  assert.deepEqual(cleaned.map((b) => b.name), ['login', 'logout']);
  assert.equal(cleaned[1].pathLabel, 'a file');
  assert.equal(cleaned[1].character, undefined);
  assert.equal(cleaned[1].preview, 'out');
  assert.deepEqual(sanitizeBookmarks(undefined), []);
  assert.deepEqual(sanitizeBookmarks({ name: 'x' }), []);
});

test('sanitize dedupes by normalized name, last entry wins, and caps', () => {
  const cleaned = sanitizeBookmarks([bm('Login', 1), bm('login', 99)]);
  assert.equal(cleaned.length, 1);
  assert.equal(cleaned[0].line, 99);
  const many = Array.from({ length: MAX_BOOKMARKS + 5 }, (_, i) => bm(`mark ${i}`, i + 1));
  assert.equal(sanitizeBookmarks(many).length, MAX_BOOKMARKS);
});

test('upsert adds, replaces same-name in place, and refuses past the cap', () => {
  const first = upsertBookmark([], bm('login', 12));
  assert.deepEqual([first.added, first.replaced], [true, false]);
  const moved = upsertBookmark(first.bookmarks, bm('LOGIN', 40));
  assert.deepEqual([moved.added, moved.replaced], [true, true]);
  assert.equal(moved.bookmarks.length, 1);
  assert.equal(moved.bookmarks[0].line, 40);

  const full = Array.from({ length: MAX_BOOKMARKS }, (_, i) => bm(`mark ${i}`, i + 1));
  const refused = upsertBookmark(full, bm('one more'));
  assert.equal(refused.added, false);
  assert.equal(refused.bookmarks.length, MAX_BOOKMARKS);
  // Replacing an existing name still works when full.
  assert.equal(upsertBookmark(full, bm('mark 3', 500)).added, true);
});

test('findBookmark: exact, unique prefix, unique substring, ambiguous, missing', () => {
  const list = [bm('login start', 12), bm('login end', 30), bm('logout', 44)];
  assert.equal(findBookmark(list, 'LOGOUT').kind, 'found');
  const prefix = findBookmark(list, 'logou');
  assert.equal(prefix.kind, 'found');
  if (prefix.kind === 'found') assert.equal(prefix.bookmark.name, 'logout');
  const substring = findBookmark(list, 'start');
  assert.equal(substring.kind, 'found');
  const ambiguous = findBookmark(list, 'login');
  assert.equal(ambiguous.kind, 'ambiguous');
  if (ambiguous.kind === 'ambiguous') assert.equal(ambiguous.candidates.length, 2);
  assert.equal(findBookmark(list, 'signup').kind, 'missing');
  assert.equal(findBookmark(list, '').kind, 'missing');
  assert.equal(findBookmark([], 'login').kind, 'missing');
});

test('removeBookmark and bookmarksAt', () => {
  const list = [bm('login', 12), bm('logout', 12), bm('other', 9, 'file:///workspace/src/math.js')];
  assert.deepEqual(bookmarksAt(list, 'file:///workspace/src/auth.js', 12).map((b) => b.name), ['login', 'logout']);
  const { bookmarks, removed } = removeBookmark(list, 'LOGIN');
  assert.equal(removed?.name, 'login');
  assert.deepEqual(bookmarks.map((b) => b.name), ['logout', 'other']);
  assert.equal(removeBookmark(list, 'nope').removed, undefined);
});

test('spoken list: empty teaches, long lists cap with a count', () => {
  assert.match(formatBookmarkList([]), /No bookmarks yet/);
  assert.match(formatBookmarkList([]), /bookmark this line named/);
  assert.match(formatBookmarkList([bm('login')]), /^1 bookmark: login, src\/auth\.js line 12\./);
  const many = Array.from({ length: 13 }, (_, i) => bm(`mark ${i}`, i + 1));
  const spoken = formatBookmarkList(many);
  assert.match(spoken, /^13 bookmarks:/);
  assert.match(spoken, /And 3 more/);
  assert.ok(!spoken.includes('mark 12'), 'capped entries are not named');
  assert.equal(describeBookmark(bm('login')), 'login, src/auth.js line 12');
});

test('ambiguous reply names candidates and asks for the full name', () => {
  const spoken = formatAmbiguousBookmarks('login', [bm('login start'), bm('login end')]);
  assert.match(spoken, /matches 2 bookmarks/);
  assert.match(spoken, /"login start", "login end"/);
  assert.match(spoken, /full name/);
});

test('default name comes from the file stem and line', () => {
  assert.equal(defaultBookmarkName('src/auth.js', 12), 'auth line 12');
  assert.equal(defaultBookmarkName('README.md', 1), 'README line 1');
  assert.equal(defaultBookmarkName('src\\win.ts', 3), 'win line 3');
});
