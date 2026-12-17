/**
 * Folding pure-helper tests — plain node:test, no VS Code host.
 * Covers the region scan fallback, tracker pruning, and the spoken
 * list/confirmations in English and Hindi.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FoldTracker,
  describeFoldRegion,
  foldLabelForHeader,
  foldRegionStartingAt,
  formatFoldAllResult,
  formatFoldResult,
  formatFoldedList,
  hiddenLineCount,
  innermostFoldRegion,
  normalizeFoldRegions,
  scanFoldableRegions,
} from '../foldPure';

const JS_LINES = [
  'function login(user) {',
  '  if (!user) {',
  '    return null;',
  '  }',
  '  return user.token;',
  '}',
  '',
  'function logout() {',
  '  clear();',
  '}',
];

test('scan finds brace blocks, outermost per header, labelled', () => {
  const regions = scanFoldableRegions(JS_LINES);
  assert.deepEqual(
    regions.map((r) => [r.start, r.end]),
    [
      [0, 5],
      [1, 3],
      [7, 9],
    ],
  );
  assert.equal(regions[0].label, 'function login');
  assert.equal(regions[1].label, 'if (!user)');
  assert.equal(hiddenLineCount(regions[0]), 5);
});

test('scan ignores braces in strings and comments', () => {
  const regions = scanFoldableRegions([
    'function a() {',
    '  const s = "}"; // }',
    '  return s;',
    '}',
  ]);
  assert.deepEqual(
    regions.map((r) => [r.start, r.end]),
    [[0, 3]],
  );
});

test('scan finds indentation blocks and #region markers', () => {
  const py = scanFoldableRegions([
    'def login(user):',
    '    if not user:',
    '        return None',
    '    return user.token',
    '',
    'def logout():',
    '    clear()',
  ]);
  assert.deepEqual(
    py.map((r) => [r.start, r.end]),
    [
      [0, 3],
      [1, 2],
      [5, 6],
    ],
  );
  assert.equal(py[0].label, 'function login');

  const marked = scanFoldableRegions([
    '// #region helpers',
    'const a = 1;',
    'const b = 2;',
    '// #endregion',
  ]);
  assert.deepEqual(marked, [{ start: 0, end: 3, label: 'region helpers' }]);
});

test('scan never offers a one-line body', () => {
  assert.deepEqual(scanFoldableRegions(['const f = () => { return 1; };']), []);
  assert.deepEqual(scanFoldableRegions(['x = 1']), []);
});

test('normalize drops invalid, dedupes by header keeping outermost', () => {
  const regions = normalizeFoldRegions(
    [
      { start: 2, end: 2 },
      { start: -1, end: 3 },
      { start: 0, end: 4 },
      { start: 0, end: 9 },
      { start: 5, end: 99 },
    ],
    JS_LINES,
  );
  assert.deepEqual(
    regions.map((r) => [r.start, r.end]),
    [[0, 9]],
  );
});

test('innermost and starting-at pick the region fold-here means', () => {
  const regions = scanFoldableRegions(JS_LINES);
  assert.equal(innermostFoldRegion(regions, 2)?.start, 1);
  assert.equal(innermostFoldRegion(regions, 4)?.start, 0);
  assert.equal(innermostFoldRegion(regions, 6), undefined);
  assert.equal(foldRegionStartingAt(regions, 7)?.end, 9);
  assert.equal(foldRegionStartingAt(regions, 8), undefined);
});

test('header labels name functions and cap long lines', () => {
  assert.equal(foldLabelForHeader('  async function fetchUser() {'), 'function fetchUser');
  assert.equal(foldLabelForHeader('class Auth {'), 'class Auth');
  assert.equal(foldLabelForHeader('   '), 'an unnamed region');
  const long = foldLabelForHeader(`if (${'x'.repeat(100)}) {`);
  assert.ok(long.length <= 60 && long.endsWith('…'));
});

test('tracker records, lists in order, removes and clears', () => {
  const tracker = new FoldTracker();
  tracker.record('file:///a.js', scanFoldableRegions(JS_LINES), JS_LINES);
  assert.deepEqual(
    tracker.list('file:///a.js').map((r) => r.start),
    [0, 1, 7],
  );
  assert.ok(tracker.isFolded('file:///a.js', 1));
  assert.equal(tracker.remove('file:///a.js', 1), true);
  assert.equal(tracker.remove('file:///a.js', 1), false);
  assert.deepEqual(tracker.list('file:///other.js'), []);
  tracker.clear('file:///a.js');
  assert.deepEqual(tracker.list('file:///a.js'), []);
});

test('tracker prunes folds whose header moved or vanished', () => {
  const tracker = new FoldTracker();
  tracker.record('file:///a.js', scanFoldableRegions(JS_LINES), JS_LINES);
  const edited = [...JS_LINES];
  edited[0] = 'function signIn(user) {';
  assert.equal(tracker.prune('file:///a.js', edited), 1);
  assert.deepEqual(
    tracker.list('file:///a.js').map((r) => r.start),
    [1, 7],
  );
  assert.equal(tracker.prune('file:///a.js', edited.slice(0, 4)), 1);
});

test('spoken list names regions, caps long lists, guides when empty', () => {
  const regions = scanFoldableRegions(JS_LINES);
  const spoken = formatFoldedList(regions, 'auth.js');
  assert.match(spoken, /^3 regions folded by voice in auth\.js:/);
  assert.match(spoken, /function login, lines 1 to 6, 5 lines hidden/);
  assert.match(formatFoldedList([], 'auth.js'), /Nothing is folded by voice/);
  assert.match(formatFoldedList([], 'auth.js'), /fold this function/);

  const many = Array.from({ length: 11 }, (_, i) => ({
    start: i * 3,
    end: i * 3 + 2,
    label: `block ${i}`,
  }));
  assert.match(formatFoldedList(many, 'big.js'), /and 3 more\.$/);
});

test('spoken list and confirmations work in Hindi', () => {
  const regions = scanFoldableRegions(JS_LINES);
  const spoken = formatFoldedList(regions, 'auth.js', 'hi');
  assert.match(spoken, /auth\.js में आवाज़ से 3 हिस्से फोल्ड हैं/);
  assert.match(spoken, /function login, लाइन 1 से 6, 5 लाइनें छिपी हैं/);
  assert.match(formatFoldedList([], 'auth.js', 'hi'), /कुछ भी फोल्ड नहीं है/);
  assert.match(describeFoldRegion(regions[2], 'hi'), /लाइन 8 से 10/);
});

test('fold and fold-all confirmations, including already-folded', () => {
  const [login] = scanFoldableRegions(JS_LINES);
  assert.match(formatFoldResult('fold', login), /^Folded function login/);
  assert.match(formatFoldResult('unfold', login), /^Unfolded function login/);
  assert.match(formatFoldResult('fold', login, 'en', true), /already folded/);
  assert.match(formatFoldResult('unfold', login, 'en', true), /was not folded/);
  assert.match(formatFoldResult('fold', login, 'hi'), /^फोल्ड किया:/);
  assert.match(formatFoldAllResult('fold', 3, 'auth.js'), /Folded all 3 regions/);
  assert.match(formatFoldAllResult('unfold', 1, 'auth.js'), /1 region opened/);
  assert.match(formatFoldAllResult('fold', 3, 'auth.js', 'hi'), /सब फोल्ड किया: 3 हिस्से/);
});
