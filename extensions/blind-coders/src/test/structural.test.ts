/**
 * Structural selection / navigation tests — pure pair scanning,
 * expand ladder and spoken formatting, plus phrase parsing.
 * Plain node:test; the VS Code wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExpandCandidates,
  candidateLabel,
  findEnclosingPair,
  findMatchingDelimiter,
  formatMatchingJump,
  formatStructuralSelection,
  lineColumnToOffset,
  nextExpandCandidate,
  offsetToLineColumn,
  pairIncludingRange,
  pairInsideRange,
  prevShrinkCandidate,
  scanPairs,
  structuralFailure,
  wordRangeAt,
} from '../structuralPure';

const CODE = 'function login(user) {\n  return check(user, "ok");\n}';

test('scanPairs matches nested brackets and ignores strings/comments', () => {
  const pairs = scanPairs('a(b[c]{d}) // }\nconst s = "}";');
  assert.deepEqual(
    pairs.map((p) => p.kind),
    ['parentheses', 'squareBrackets', 'braces', 'quotes'],
  );
  // The } in the comment and the } in the string pair with nothing.
  assert.equal(pairs.filter((p) => p.kind === 'braces').length, 1);
});

test('scanPairs: unmatched and mismatched closers never invent a pair', () => {
  assert.deepEqual(scanPairs('a) b] c}'), []);
  const pairs = scanPairs('(a[b)');
  // The ) matches (, discarding the never-closed [.
  assert.deepEqual(
    pairs.map((p) => p.kind),
    ['parentheses'],
  );
});

test('scanPairs: quotes, escapes, triple quotes and apostrophes', () => {
  const text = `const a = "say \\"hi\\""; const b = 'x';`;
  const quotes = scanPairs(text).filter((p) => p.kind === 'quotes');
  assert.equal(quotes.length, 2);
  assert.equal(
    text.slice(quotes[0].open, quotes[0].close + 1),
    '"say \\"hi\\""',
  );
  const python = 's = """line one\nline (two)"""\nt = 1';
  const triple = scanPairs(python);
  assert.equal(triple.length, 1);
  assert.equal(triple[0].kind, 'quotes');
  assert.equal(triple[0].openLength, 3);
  // Prose apostrophes are not string openers.
  assert.deepEqual(scanPairs("don't do it, users' choice"), []);
  // An unterminated quote on a line is not a pair.
  assert.deepEqual(scanPairs('const s = "oops;\nconst t = 1;'), []);
});

test('findEnclosingPair takes the innermost pair, or the kind asked for', () => {
  const cursor = CODE.indexOf('user,');
  const inner = findEnclosingPair(CODE, cursor);
  assert.equal(inner?.kind, 'parentheses');
  assert.equal(
    CODE.slice(pairInsideRange(inner!).start, pairInsideRange(inner!).end),
    'user, "ok"',
  );
  const braces = findEnclosingPair(CODE, cursor, 'braces');
  assert.equal(braces?.kind, 'braces');
  // Inside the string, the quotes are innermost; parentheses still
  // answer when asked for by name.
  const inString = CODE.indexOf('ok') + 1;
  assert.equal(findEnclosingPair(CODE, inString)?.kind, 'quotes');
  assert.equal(
    findEnclosingPair(CODE, inString, 'parentheses')?.kind,
    'parentheses',
  );
  // On a delimiter counts as inside; right after the closer does not.
  const open = CODE.indexOf('(user)');
  assert.equal(findEnclosingPair(CODE, open, 'parentheses')?.open, open);
  assert.equal(
    findEnclosingPair(CODE, open + '(user)'.length, 'parentheses'),
    undefined,
  );
  // No pair around the cursor: honest undefined, per kind too.
  assert.equal(findEnclosingPair('const x = 1;', 6), undefined);
  assert.equal(findEnclosingPair(CODE, cursor, 'squareBrackets'), undefined);
});

test('findMatchingDelimiter jumps both ways from either delimiter', () => {
  const open = CODE.indexOf('(user)');
  const close = open + '(user)'.length - 1;
  const forward = findMatchingDelimiter(CODE, open);
  assert.equal(forward?.to, close);
  assert.equal(forward?.target, 'closing');
  const back = findMatchingDelimiter(CODE, close);
  assert.equal(back?.to, open);
  assert.equal(back?.target, 'opening');
  // Cursor right after the closer still means that closer.
  assert.equal(findMatchingDelimiter(CODE, close + 1)?.to, open);
  // On a word, or on a bracket inside a string: no jump.
  assert.equal(findMatchingDelimiter(CODE, CODE.indexOf('login')), undefined);
  assert.equal(findMatchingDelimiter('s = "(";', 5), undefined);
  // Quotes match too.
  const quote = CODE.indexOf('"ok"');
  assert.equal(findMatchingDelimiter(CODE, quote)?.to, quote + 3);
});

test('wordRangeAt and offset conversions round-trip', () => {
  assert.deepEqual(wordRangeAt(CODE, CODE.indexOf('login') + 2), {
    start: 9,
    end: 14,
  });
  assert.equal(wordRangeAt('a + b', 2), undefined);
  const offset = CODE.indexOf('check');
  const place = offsetToLineColumn(CODE, offset);
  assert.deepEqual(place, { line: 1, column: 9 });
  assert.equal(lineColumnToOffset(CODE, place.line, place.column), offset);
});

test('expand ladder: word, inside, including, line, block, function', () => {
  const text = 'function login(user) {\n  return check(user, token);\n}';
  const cursor = text.indexOf('user, token');
  const block = {
    start: text.indexOf('{') - 'function login(user) '.length,
    end: text.length,
    kind: 'block' as const,
  };
  const fn = { ...block, kind: 'function' as const, name: 'login' };
  const candidates = buildExpandCandidates(
    text,
    { start: cursor, end: cursor },
    [block, fn],
  );
  // Block and function share a range: one candidate, function label.
  assert.deepEqual(
    candidates.map((c) => c.kind),
    ['word', 'inside', 'including', 'line', 'function'],
  );
  assert.equal(
    text.slice(candidates[1].start, candidates[1].end),
    'user, token',
  );
  // Walking up from the cursor visits each rung once, in order.
  let current = { start: cursor, end: cursor };
  const walked: string[] = [];
  for (;;) {
    const next = nextExpandCandidate(candidates, current);
    if (!next) {
      break;
    }
    walked.push(next.kind);
    current = next;
  }
  assert.deepEqual(walked, ['word', 'inside', 'including', 'line', 'function']);
});

test('expand ladder with distinct rungs and shrink back down', () => {
  const text = 'const total = add(first, second);';
  const cursor = text.indexOf('first') + 2;
  const candidates = buildExpandCandidates(text, {
    start: cursor,
    end: cursor,
  });
  assert.deepEqual(
    candidates.map((c) => candidateLabel(c)),
    ['the word', 'inside the parentheses', 'including the parentheses', 'this line'],
  );
  const line = candidates[candidates.length - 1];
  assert.equal(prevShrinkCandidate(candidates, line)?.kind, 'including');
  const word = candidates[0];
  assert.equal(prevShrinkCandidate(candidates, word), undefined);
  assert.equal(nextExpandCandidate(candidates, line), undefined);
});

test('spoken selection names what, where and how big, in both languages', () => {
  const text = 'const total = add(first, second);';
  const pair = findEnclosingPair(text, text.indexOf('first'))!;
  const inside = pairInsideRange(pair);
  assert.equal(
    formatStructuralSelection(text, inside, 'inside the parentheses'),
    'Selected inside the parentheses, line 1, 13 characters: first, second.',
  );
  const hindi = formatStructuralSelection(
    text,
    inside,
    'parentheses के अंदर',
    'expanded',
    'hi',
  );
  assert.match(hindi, /^Selection बढ़ाया: parentheses के अंदर, लाइन 1, 13 characters: first, second।$/);
  // Empty inside and multi-line ranges say so.
  const empty = pairInsideRange(findEnclosingPair('go();', 3)!);
  assert.match(
    formatStructuralSelection('go();', empty, 'inside the parentheses'),
    /0 characters — it is empty\.$/,
  );
  const multi = pairIncludingRange(findEnclosingPair(CODE, CODE.indexOf('check'), 'braces')!);
  assert.match(
    formatStructuralSelection(CODE, multi, 'including the braces'),
    /lines 1 to 3, \d+ characters:/,
  );
});

test('spoken matching jump and honest failures', () => {
  const jump = findMatchingDelimiter(CODE, CODE.indexOf('(user)'))!;
  assert.equal(
    formatMatchingJump(CODE, jump),
    'Matching closing parenthesis, line 1, column 20: function login(user) {',
  );
  assert.match(formatMatchingJump(CODE, jump, 'hi'), /मिलता हुआ बंद parenthesis, लाइन 1/);
  assert.match(structuralFailure('noPair'), /no brackets or quotes around the cursor/);
  assert.match(
    structuralFailure('noPair', 'en', 'braces'),
    /no braces around the cursor/,
  );
  assert.match(structuralFailure('noPair', 'hi', 'quotes'), /quotes नहीं है/);
  assert.match(structuralFailure('notOnBracket'), /not on a bracket/);
  assert.match(structuralFailure('noExpand'), /Nothing larger to expand/);
  assert.match(structuralFailure('noShrink', 'hi'), /सबसे छोटा है/);
});
