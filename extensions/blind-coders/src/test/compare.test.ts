/**
 * Compare-files-by-voice tests — pure line diff, spoken summary and
 * difference steps, open-file name resolution, phrase parsing
 * (English, Hindi, Hinglish), negations and neighbour non-hijack
 * (the git diff-review phrases above all). Plain node:test; the VS
 * Code wiring is covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareLines,
  diffLines,
  formatCompareAmbiguous,
  formatCompareNoMatch,
  formatCompareSummary,
  formatDifferenceStep,
  looksBinary,
  MAX_COMPARE_MIDDLE_LINES,
  resolveOpenFileMatch,
  spokenCompareLine,
  stepDifferenceIndex,
} from '../comparePure';
import { parseVoiceCommand } from '../parser';

const LABELS = { a: 'auth.js', b: 'the clipboard' };

test('identical files, trailing newline and CRLF do not differ', () => {
  const same = diffLines('a\nb\nc\n', 'a\nb\nc');
  assert.equal(same.identical, true);
  assert.equal(same.hunks.length, 0);
  assert.equal(same.differingLines, 0);
  assert.equal(diffLines('a\r\nb\r\n', 'a\nb\n').identical, true);
  assert.equal(diffLines('', '').identical, true);
  assert.deepEqual(compareLines(''), []);
  assert.deepEqual(compareLines('one'), ['one']);
  assert.match(
    formatCompareSummary(same, LABELS),
    /^auth\.js and the clipboard are identical, 3 lines\.$/,
  );
});

test('added, removed and changed blocks become hunks with line numbers', () => {
  const added = diffLines('a\nc\n', 'a\nb\nc\n');
  assert.equal(added.hunks.length, 1);
  assert.deepEqual(added.hunks[0], {
    aStart: 2,
    aLines: [],
    bStart: 2,
    bLines: ['b'],
  });
  assert.equal(added.differingLines, 1);
  assert.equal(added.bOnlyLines, 1);

  const removed = diffLines('a\nb\nc\n', 'a\nc\n');
  assert.deepEqual(removed.hunks[0].aLines, ['b']);
  assert.deepEqual(removed.hunks[0].bLines, []);
  assert.equal(removed.hunks[0].aStart, 2);

  const changed = diffLines('a\nold\nc\n', 'a\nnew\nc\n');
  assert.deepEqual(changed.hunks[0].aLines, ['old']);
  assert.deepEqual(changed.hunks[0].bLines, ['new']);
  // A one-line change is one differing line, not two.
  assert.equal(changed.differingLines, 1);
  assert.equal(changed.aOnlyLines, 1);
  assert.equal(changed.bOnlyLines, 1);

  const twoPlaces = diffLines('a\nx\nc\ny\ne\n', 'a\nX\nc\nY\ne\n');
  assert.equal(twoPlaces.hunks.length, 2);
  assert.equal(twoPlaces.hunks[1].aStart, 4);
  assert.equal(twoPlaces.differingLines, 2);
});

test('moved lines diff as a removal plus an addition, not a rewrite', () => {
  const moved = diffLines('a\nb\nc\nd\n', 'b\nc\nd\na\n');
  assert.equal(moved.identical, false);
  // LCS keeps b, c, d: only "a" leaves the top and lands at the end.
  assert.equal(moved.aOnlyLines, 1);
  assert.equal(moved.bOnlyLines, 1);
  assert.equal(moved.hunks.length, 2);
});

test('empty against non-empty, and additions at the very end', () => {
  const fromEmpty = diffLines('', 'x\ny\n');
  assert.equal(fromEmpty.hunks[0].aStart, 1);
  assert.deepEqual(fromEmpty.hunks[0].bLines, ['x', 'y']);
  const atEnd = diffLines('a\n', 'a\nb\n');
  assert.equal(atEnd.hunks[0].aStart, 2);
  assert.deepEqual(atEnd.hunks[0].bLines, ['b']);
});

test('huge differing middles are capped and announced partial, never hang', () => {
  const big = (tag: string) =>
    Array.from({ length: 6000 }, (_, i) => `${tag} ${i}`).join('\n');
  const result = diffLines(big('a'), big('b'));
  assert.equal(result.partial, true);
  assert.equal(result.identical, false);
  assert.ok(result.aOnlyLines <= MAX_COMPARE_MIDDLE_LINES);
  assert.match(formatCompareSummary(result, LABELS), /partial/);
  // A huge identical file is trimmed, not capped.
  const sameBig = diffLines(big('a'), big('a'));
  assert.equal(sameBig.identical, true);
  assert.equal(sameBig.partial, false);
  // One change deep in a huge file stays exact.
  const lines = Array.from({ length: 6000 }, (_, i) => `line ${i}`);
  const tweaked = [...lines];
  tweaked[5999] = 'changed';
  const deep = diffLines(lines.join('\n'), tweaked.join('\n'));
  assert.equal(deep.partial, false);
  assert.equal(deep.hunks.length, 1);
  assert.equal(deep.hunks[0].aStart, 6000);
});

test('summary caps hunks, reads first differing lines, redacts secrets', () => {
  const a = ['a', 'x1', 'b', 'x2', 'c', 'x3', 'd', 'x4', 'e'].join('\n');
  const b = ['a', 'y1', 'b', 'y2', 'c', 'y3', 'd', 'y4', 'e'].join('\n');
  const summary = formatCompareSummary(diffLines(a, b), LABELS);
  assert.match(summary, /differ in 4 lines, in 4 places/);
  assert.match(summary, /and 1 more place/);
  assert.match(summary, /First difference at line 2: in auth\.js: x1; in the clipboard: y1\./);
  assert.match(summary, /Say next difference/);

  const secret = diffLines(
    'const a = 1;\n',
    'const key = "ghp_1234567890abcdefghij";\n',
  );
  const spoken = formatCompareSummary(secret, LABELS);
  assert.doesNotMatch(spoken, /ghp_/);
  assert.match(spoken, /\[redacted\]/);
  assert.equal(spokenCompareLine('   '), '(blank line)');
  assert.ok(spokenCompareLine('x'.repeat(500)).length <= 121);
});

test('difference steps speak both sides capped, in english and hindi', () => {
  const result = diffLines('a\nold1\nold2\nold3\nold4\nz\n', 'a\nnew1\nz\n');
  const step = formatDifferenceStep(result, 0, LABELS);
  assert.match(step, /^Difference 1 of 1, line 2\./);
  assert.match(step, /In auth\.js: old1; old2; old3; and 1 more line\./);
  assert.match(step, /In the clipboard: new1\./);
  const hindi = formatDifferenceStep(result, 0, LABELS, 'hi');
  assert.match(hindi, /अंतर 1 में से 1, लाइन 2/);
  assert.match(hindi, /auth\.js में: old1/);
  const hindiSummary = formatCompareSummary(result, LABELS, 'hi');
  assert.match(hindiSummary, /लाइनें अलग हैं/);
  assert.match(hindiSummary, /पहला अंतर लाइन 2 पर/);
});

test('stepping from the cursor wraps and says so', () => {
  const { hunks } = diffLines('a\nx\nc\ny\ne\n', 'a\nX\nc\nY\ne\n');
  assert.deepEqual(stepDifferenceIndex(hunks, 1, 'next'), {
    index: 0,
    wrapped: false,
  });
  // Landed on hunk 1 (line 2): next moves past it.
  assert.deepEqual(stepDifferenceIndex(hunks, 2, 'next'), {
    index: 1,
    wrapped: false,
  });
  assert.deepEqual(stepDifferenceIndex(hunks, 4, 'next'), {
    index: 0,
    wrapped: true,
  });
  assert.deepEqual(stepDifferenceIndex(hunks, 5, 'previous'), {
    index: 1,
    wrapped: false,
  });
  // Inside/below hunk 2's start, previous returns to hunk 1 from
  // line 4 exactly, and to hunk 2 itself from line 5.
  assert.deepEqual(stepDifferenceIndex(hunks, 4, 'previous'), {
    index: 0,
    wrapped: false,
  });
  assert.deepEqual(stepDifferenceIndex(hunks, 1, 'previous'), {
    index: 1,
    wrapped: true,
  });
  assert.equal(stepDifferenceIndex([], 1, 'next'), undefined);
});

test('open-file resolution: basename, stem, substring, ambiguous, none', () => {
  const candidates = [
    { label: 'auth.js', pathLabel: 'src/auth.js' },
    { label: 'auth.test.js', pathLabel: 'test/auth.test.js' },
    { label: 'login.ts', pathLabel: 'src/login.ts' },
  ];
  assert.deepEqual(resolveOpenFileMatch('login', candidates), {
    kind: 'one',
    index: 2,
  });
  assert.deepEqual(resolveOpenFileMatch('auth.js', candidates), {
    kind: 'one',
    index: 0,
  });
  assert.deepEqual(resolveOpenFileMatch('auth dot js', candidates), {
    kind: 'one',
    index: 0,
  });
  // "auth" is the exact stem of auth.js, so it wins over the
  // substring match in auth.test.js.
  assert.deepEqual(resolveOpenFileMatch('auth', candidates), {
    kind: 'one',
    index: 0,
  });
  const twins = [
    { label: 'auth.js', pathLabel: 'src/auth.js' },
    { label: 'auth.ts', pathLabel: 'src/auth.ts' },
  ];
  assert.deepEqual(resolveOpenFileMatch('auth', twins), {
    kind: 'ambiguous',
    labels: ['src/auth.js', 'src/auth.ts'],
  });
  assert.deepEqual(resolveOpenFileMatch('missing', candidates), {
    kind: 'none',
  });
  assert.match(
    formatCompareAmbiguous('auth', ['src/auth.js', 'src/auth.ts'], 'en'),
    /src\/auth\.js, src\/auth\.ts/,
  );
  assert.match(
    formatCompareNoMatch('missing', ['auth.js', 'login.ts'], 'en'),
    /No open file matches missing\. Open files: auth\.js, login\.ts\./,
  );
  assert.equal(looksBinary('a\0b'), true);
  assert.equal(looksBinary('plain'), false);
});

test('phrases: clipboard, open file by name, next/previous difference', () => {
  assert.deepEqual(parseVoiceCommand('compare this file with clipboard'), {
    type: 'compareWithClipboard',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('compare with the clipboard'), {
    type: 'compareWithClipboard',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('diff this file with clipboard'), {
    type: 'compareWithClipboard',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('compare with auth'), {
    type: 'compareWithOpenFile',
    name: 'auth',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('diff this file with auth.js'), {
    type: 'compareWithOpenFile',
    name: 'auth.js',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('compare this file with login page'), {
    type: 'compareWithOpenFile',
    name: 'login page',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('next difference'), {
    type: 'stepDifference',
    direction: 'next',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('previous difference'), {
    type: 'stepDifference',
    direction: 'previous',
    language: 'en',
  });
});

test('phrases: hindi and hinglish ask, hindi answer', () => {
  for (const phrase of [
    'clipboard se compare karo',
    'is file ko clipboard se compare karo',
    'क्लिपबोर्ड से तुलना करो',
    'इस फाइल की क्लिपबोर्ड से तुलना करो',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'compareWithClipboard', language: 'hi' },
      phrase,
    );
  }
  assert.deepEqual(parseVoiceCommand('auth se compare karo'), {
    type: 'compareWithOpenFile',
    name: 'auth',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('auth से तुलना करो'), {
    type: 'compareWithOpenFile',
    name: 'auth',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('अगला अंतर'), {
    type: 'stepDifference',
    direction: 'next',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('pichhla farak'), {
    type: 'stepDifference',
    direction: 'previous',
    language: 'hi',
  });
});

test('negations compare nothing and step nowhere', () => {
  for (const phrase of [
    'do not compare this file with clipboard',
    "don't compare with auth",
    'never compare with auth',
    'compare with auth mat karo',
    'clipboard se compare mat karo',
    'auth से तुलना मत करो',
    'do not go to next difference',
    'next difference mat karo',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('git diff-review and clipboard neighbours keep their intents', () => {
  const neighbours: Array<[string, string]> = [
    ['review changes', 'reviewDiff'],
    ['review diff', 'reviewDiff'],
    ['show diff', 'reviewDiff'],
    ['read diff', 'reviewDiff'],
    ['next change', 'nextDiffHunk'],
    ['next hunk', 'nextDiffHunk'],
    ['next diff', 'nextDiffHunk'],
    ['previous change', 'prevDiffHunk'],
    ['previous diff', 'prevDiffHunk'],
    ['approve this change', 'approveDiffHunk'],
    ['undo this change', 'undoDiffHunk'],
    ['diff summary', 'gitDiffSummary'],
    ['what changed', 'gitStatus'],
    ['read clipboard', 'readClipboard'],
    ['paste clipboard', 'pasteClipboard'],
    ['next error', 'nextError'],
    ['open file auth', 'openFile'],
  ];
  for (const [phrase, type] of neighbours) {
    assert.equal(parseVoiceCommand(phrase).type, type, phrase);
  }
  // A git ref is not an open file name.
  assert.notEqual(parseVoiceCommand('compare with git').type, 'compareWithOpenFile');
  assert.notEqual(
    parseVoiceCommand('compare with the previous version').type,
    'compareWithOpenFile',
  );
});
