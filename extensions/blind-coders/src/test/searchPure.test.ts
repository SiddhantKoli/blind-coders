/**
 * searchPure unit tests — plain node:test, no VS Code host.
 * Run with: npm run test:unit (after `npm run compile`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  edgeMatch,
  formatMatchCount,
  formatMatchStep,
  formatReplacePreview,
  isPreviewExpired,
  matchFingerprint,
  previewLineAfter,
  sameMatches,
  sortMatches,
  spokenLine,
  stepMatch,
  validateReplace,
  REPLACE_PREVIEW_TTL_MS,
  type SearchMatch,
} from '../searchPure';

const MATCHES: SearchMatch[] = [
  { file: 'auth.js', fileKey: '/w/auth.js', line: 0, character: 9, length: 5, lineText: 'function login(user) {' },
  { file: 'auth.js', fileKey: '/w/auth.js', line: 7, character: 0, length: 5, lineText: 'login("sid");' },
  { file: 'index.ts', fileKey: '/w/index.ts', line: 2, character: 4, length: 5, lineText: '  login();' },
];

test('sortMatches walks file then position and does not mutate input', () => {
  const shuffled = [MATCHES[2], MATCHES[1], MATCHES[0]];
  assert.deepEqual(sortMatches(shuffled), MATCHES);
  assert.deepEqual(shuffled, [MATCHES[2], MATCHES[1], MATCHES[0]]);
});

test('stepMatch next is cursor-relative and wraps with the wrap reported', () => {
  // Before everything: first match, no wrap.
  let step = stepMatch(MATCHES, { fileKey: '/w/auth.js', line: 0, character: 0 }, 1);
  assert.equal(step?.index, 0);
  assert.equal(step?.wrapped, false);
  // Sitting on a match (it is selected): next steps past it.
  step = stepMatch(MATCHES, { fileKey: '/w/auth.js', line: 0, character: 9 }, 1);
  assert.equal(step?.index, 1);
  // Between matches in the second file.
  step = stepMatch(MATCHES, { fileKey: '/w/index.ts', line: 0, character: 0 }, 1);
  assert.equal(step?.index, 2);
  // Past the last: wraps to the first and says so.
  step = stepMatch(MATCHES, { fileKey: '/w/index.ts', line: 9, character: 0 }, 1);
  assert.equal(step?.index, 0);
  assert.equal(step?.wrapped, true);
  // Cursor in a file with no matches still steps by file order.
  step = stepMatch(MATCHES, { fileKey: '/w/config.js', line: 0, character: 0 }, 1);
  assert.equal(step?.index, 2);
});

test('stepMatch previous mirrors next, including the wrap', () => {
  let step = stepMatch(MATCHES, { fileKey: '/w/index.ts', line: 2, character: 4 }, -1);
  assert.equal(step?.index, 1);
  assert.equal(step?.wrapped, false);
  step = stepMatch(MATCHES, { fileKey: '/w/auth.js', line: 0, character: 0 }, -1);
  assert.equal(step?.index, 2);
  assert.equal(step?.wrapped, true);
  assert.equal(stepMatch([], { line: 0, character: 0 }, 1), undefined);
});

test('stepMatch single-file search compares position only', () => {
  const fileMatches: SearchMatch[] = [
    { line: 1, character: 8, length: 5 },
    { line: 3, character: 2, length: 5 },
  ];
  assert.equal(stepMatch(fileMatches, { line: 1, character: 8 }, 1)?.index, 1);
  assert.equal(stepMatch(fileMatches, { line: 2, character: 0 }, -1)?.index, 0);
  // One match, cursor on it: next lands back on it without a wrap claim.
  const only = stepMatch([fileMatches[0]], { line: 1, character: 8 }, 1);
  assert.equal(only?.index, 0);
  assert.equal(only?.wrapped, false);
});

test('edgeMatch reaches both ends', () => {
  assert.equal(edgeMatch(MATCHES, 'first')?.index, 0);
  assert.equal(edgeMatch(MATCHES, 'last')?.index, 2);
  assert.equal(edgeMatch([], 'first'), undefined);
});

test('formatMatchStep speaks position, place and the line', () => {
  const step = stepMatch(MATCHES, { fileKey: '/w/auth.js', line: 0, character: 0 }, 1);
  assert.ok(step);
  assert.match(
    formatMatchStep(step, 1, 'login'),
    /^Match 1 of 3 for login, auth\.js, line 1, column 10: function login\(user\) \{/,
  );
  const wrapped = stepMatch(MATCHES, { fileKey: '/w/index.ts', line: 9, character: 0 }, 1);
  assert.ok(wrapped);
  assert.match(formatMatchStep(wrapped, 1, 'login'), /^Wrapped back to the first match\./);
});

test('formatMatchCount is exact, or honestly a floor when truncated', () => {
  assert.equal(
    formatMatchCount({ query: 'login', scope: 'file', count: 1 }),
    '1 match for login in this file. Say next match to jump to one.',
  );
  assert.match(
    formatMatchCount({ query: 'login', scope: 'workspace', count: 5, fileCount: 3 }),
    /^5 matches for login in the workspace in 3 files\./,
  );
  assert.equal(
    formatMatchCount({ query: 'zzz', scope: 'workspace', count: 0 }),
    'No matches for zzz in the workspace.',
  );
  const truncated = formatMatchCount({
    query: 'a', scope: 'workspace', count: 200, fileCount: 40, truncated: true,
  });
  assert.match(truncated, /^at least 200 matches/);
  assert.match(truncated, /there may be more/);
});

test('validateReplace refuses empty and identity, allows case-only and delete', () => {
  assert.equal(validateReplace('', 'x').ok, false);
  assert.equal(validateReplace('  ', 'x').ok, false);
  assert.equal(validateReplace('login', 'login').ok, false);
  assert.equal(validateReplace('login', 'Login').ok, true);
  assert.equal(validateReplace('login', '').ok, true);
});

test('previewLineAfter replaces only the matched occurrence', () => {
  const match: SearchMatch = {
    line: 0, character: 6, length: 5, lineText: 'token token token',
  };
  assert.equal(previewLineAfter(match, 'auth'), 'token auth token');
  // Spoken form collapses the double space the deletion leaves.
  assert.equal(previewLineAfter(match, ''), 'token token');
});

test('formatReplacePreview promises count, samples and the confirm phrase', () => {
  const preview = formatReplacePreview({
    from: 'login', to: 'signin', scope: 'workspace', matches: MATCHES, fileCount: 2,
  });
  assert.match(preview, /Replace preview: 3 matches of login in 2 files in the workspace, to become signin\./);
  assert.match(preview, /auth\.js, line 1: function login\(user\) \{ becomes function signin\(user\) \{/);
  assert.match(preview, /Nothing has changed yet\. Say confirm replace, or yes, to apply it, or cancel replace to stop\./);
  // Deletion is named as deletion, never as replacing with silence.
  const deletion = formatReplacePreview({
    from: 'login', to: '', scope: 'file', matches: [MATCHES[0]],
  });
  assert.match(deletion, /1 match of login in this file, to become nothing, deleting it\./);
  // Samples cap at three; the rest are counted.
  const many = Array.from({ length: 7 }, (_, i) => ({
    line: i, character: 0, length: 5, lineText: `login ${i}`,
  }));
  assert.match(
    formatReplacePreview({ from: 'login', to: 'x', scope: 'file', matches: many }),
    /And 4 more changes\./,
  );
});

test('fingerprints detect a stale preview', () => {
  assert.equal(sameMatches(MATCHES, [...MATCHES].reverse()), true);
  const moved = MATCHES.map((m, i) => (i === 0 ? { ...m, line: 1 } : m));
  assert.equal(sameMatches(MATCHES, moved), false);
  assert.notEqual(matchFingerprint(MATCHES), matchFingerprint(MATCHES.slice(1)));
});

test('preview expiry is a strict TTL', () => {
  assert.equal(isPreviewExpired(1000, 1000 + REPLACE_PREVIEW_TTL_MS), false);
  assert.equal(isPreviewExpired(1000, 1001 + REPLACE_PREVIEW_TTL_MS), true);
});

test('spokenLine trims, flattens and caps', () => {
  assert.equal(spokenLine('   const   x = 1;  '), 'const x = 1;');
  assert.equal(spokenLine(undefined), '');
  const long = spokenLine('x'.repeat(500));
  assert.equal(long.length, 120);
  assert.ok(long.endsWith('...'));
});
