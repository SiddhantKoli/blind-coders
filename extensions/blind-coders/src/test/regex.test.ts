/**
 * Regex explainer tests — pure parser and spoken breakdown, cursor
 * finding, safe testing guard, phrase parsing (English, Hindi,
 * Hinglish), negations and neighbour non-hijack. Plain node:test;
 * the VS Code wiring is covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  explainRegex,
  findRegexOnLine,
  parseRegexSource,
  testRegex,
} from '../regexPure';
import type { FoundRegex } from '../regexPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp, resolveHelpTopic } from '../help';

function found(pattern: string, flags = ''): FoundRegex {
  return { pattern, flags, source: 'literal', start: 0, end: 0 };
}

test('anchors, class range and quantifier are spoken in order', () => {
  const spoken = explainRegex(found('^[a-z]+$'));
  assert.match(spoken, /start of the line \(anchor \^\)/);
  assert.match(spoken, /the letter a through the letter z \(character class\), one or more times/);
  assert.match(spoken, /end of the line \(anchor \$\)/);
});

test('escapes, dot, lazy and {n,m} quantifiers', () => {
  const spoken = explainRegex(found('\\d{2,4}?\\.\\w*\\s\\b\\S\\D\\W'));
  assert.match(spoken, /a digit \(0 to 9\), between 2 and 4 times, lazy/);
  assert.match(spoken, /a literal dot \(escaped \\\.\)/);
  assert.match(spoken, /a word character.*zero or more times/);
  assert.match(spoken, /whitespace/);
  assert.match(spoken, /a word boundary/);
  assert.match(spoken, /a non-whitespace character/);
  assert.match(spoken, /a non-digit/);
  assert.match(spoken, /a non-word character/);
  assert.match(explainRegex(found('a{3}')), /exactly 3 times/);
  assert.match(explainRegex(found('a{3,}')), /3 or more times/);
  assert.match(explainRegex(found('colou?r')), /optional \(zero or one time\)/);
  assert.match(explainRegex(found('.')), /any single character \(except a newline\)/);
});

test('groups: capturing, non-capturing, named, nested, alternation', () => {
  const spoken = explainRegex(
    found('^(?<year>\\d{4})-(?:0[1-9]|1[0-2])-((a)(b))$'),
  );
  assert.match(spoken, /named group "year" \(group 1\)/);
  assert.match(spoken, /a non-capturing group: one of:/);
  assert.match(spoken, /capturing group 2: capturing group 3: the letter a, then capturing group 4: the letter b/);
  assert.match(spoken, /4 capturing groups in total/);
  assert.match(
    explainRegex(found('cat|dog')),
    /one of: the text "cat", or the text "dog"/,
  );
  assert.match(
    explainRegex(found('(?P<word>\\w+)')),
    /named group "word" \(group 1\)/,
  );
});

test('lookahead, lookbehind, backreferences and flags', () => {
  assert.match(
    explainRegex(found('(?=.*\\d)[A-Za-z]{8,}')),
    /lookahead: what follows must be/,
  );
  assert.match(
    explainRegex(found('(?!foo)bar')),
    /negative lookahead: what follows must not be/,
  );
  assert.match(
    explainRegex(found('(?<=@)[\\w-]+')),
    /lookbehind: what comes just before must be an at sign/,
  );
  assert.match(
    explainRegex(found('(?<!@)x')),
    /negative lookbehind/,
  );
  assert.match(
    explainRegex(found('(\\w+) \\1')),
    /the same text group 1 matched \(backreference \\1\)/,
  );
  assert.match(
    explainRegex(found('(?<q>["\']).*\\k<q>')),
    /the same text the group "q" matched \(backreference\)/,
  );
  const flags = explainRegex(found('abc', 'gimsuy'));
  assert.match(flags, /g, global/);
  assert.match(flags, /i, case-insensitive/);
  assert.match(flags, /m, multiline/);
  assert.match(flags, /s, dotAll/);
  assert.match(flags, /u, unicode/);
  assert.match(flags, /y, sticky/);
});

test('character classes: negation, literal ] and -, escapes, ranges', () => {
  assert.match(
    explainRegex(found('[^0-9]')),
    /any character except: the letter 0 through the letter 9 \(negated character class\)/,
  );
  // ] first is a literal, \- is a literal hyphen.
  const spoken = explainRegex(found('[]a-z\\-]'));
  assert.match(spoken, /"\]"/);
  assert.match(spoken, /the letter a through the letter z/);
  assert.match(spoken, /literal hyphen \(escaped \\-\)/);
  assert.match(explainRegex(found('[-a]')), /a hyphen/);
  assert.match(explainRegex(found('[a-]')), /a hyphen/);
  assert.match(explainRegex(found('[\\d.]')), /a digit/);
  assert.match(explainRegex(found('[\\]]')), /"\]"/);
});

test('invalid patterns are refused with a reason, never explained', () => {
  for (const [pattern, reason] of [
    ['(a+', /group \( … is never closed/],
    ['a)', /closing parenthesis with no opening/],
    ['[a-z', /character class \[ … is never closed/],
    ['a\\', /lone backslash/],
    ['*abc', /quantifier "\*" at position 1 has nothing before it/],
    ['a**', /two quantifiers in a row/],
    ['a{2,1}', /maximum below its minimum/],
    ['[z-a]', /range z-a .* runs backwards/],
    ['(?zabc)', /not a group kind I recognise/],
    ['', /pattern is empty/],
  ] as const) {
    const spoken = explainRegex(found(pattern));
    assert.match(spoken, /does not look valid/, pattern);
    assert.match(spoken, reason, pattern);
    assert.match(spoken, /did not run anything/, pattern);
  }
  assert.match(explainRegex(found('abc', 'gg')), /flag "g" appears twice/);
  assert.match(explainRegex(found('abc', 'q')), /flag "q" is not a flag/);
  assert.match(explainRegex(found('abc', 'uv')), /u and v cannot be combined/);
});

test('a huge pattern is capped and refused, a long one is cut honestly', () => {
  const huge = explainRegex(found('a'.repeat(501)));
  assert.match(huge, /501 characters, over my 500 limit/);
  assert.match(huge, /will not half-read/);
  const long = explainRegex(found('(?:[a-z]+\\d+\\s?){1}'.repeat(20)));
  assert.match(long, /too long to read in full/);
  assert.ok(long.length < 2200, `spoken breakdown capped (${long.length})`);
});

test('finding the regex at or near the cursor', () => {
  const literal = findRegexOnLine('const re = /^\\d{3}-\\d{4}$/g;', 14);
  assert.equal(literal?.pattern, '^\\d{3}-\\d{4}$');
  assert.equal(literal?.flags, 'g');
  assert.equal(literal?.source, 'literal');
  // Nearest on the line when the cursor is outside it.
  assert.equal(findRegexOnLine('if (/^a+$/.test(s)) {', 0)?.pattern, '^a+$');
  assert.equal(findRegexOnLine('return /x|y/i;', 9)?.flags, 'i');
  // A slash inside a class does not end the literal.
  assert.equal(findRegexOnLine('const re = /[/\\\\]/;', 13)?.pattern, '[/\\\\]');
  // Division and comments are not literals.
  assert.equal(findRegexOnLine('const x = a / b / c;', 12), undefined);
  assert.equal(findRegexOnLine('// see /not-a-regex/', 10), undefined);
  assert.equal(findRegexOnLine('const s = "hello world";', 12), undefined);
});

test('raw strings, RegExp calls and pattern strings', () => {
  const raw = findRegexOnLine('pat = re.compile(r"^\\s*\\w+$", re.I)', 22);
  assert.equal(raw?.pattern, '^\\s*\\w+$');
  assert.equal(raw?.flags, 'i');
  assert.equal(raw?.source, 'rawString');
  const call = findRegexOnLine('const re = new RegExp("^\\\\d+$", "i");', 25);
  assert.equal(call?.pattern, '^\\d+$');
  assert.equal(call?.flags, 'i');
  assert.equal(call?.source, 'regExpCall');
  const str = findRegexOnLine('const p = "^[a-z]+$";', 14);
  assert.equal(str?.pattern, '^[a-z]+$');
  assert.equal(str?.source, 'string');
  // An interpolated template is not a static pattern.
  assert.equal(
    findRegexOnLine('const re = new RegExp(`^${x}$`);', 25),
    undefined,
  );
});

test('selection and dictated sources are unwrapped', () => {
  assert.deepEqual(
    (({ pattern, flags }) => ({ pattern, flags }))(parseRegexSource('/^a+$/i')),
    { pattern: '^a+$', flags: 'i' },
  );
  assert.equal(parseRegexSource('r"^\\d+$"').pattern, '^\\d+$');
  assert.equal(parseRegexSource('"^\\\\d+$"').pattern, '^\\d+$');
  assert.equal(parseRegexSource('^[a-z]+$').pattern, '^[a-z]+$');
});

test('safe testing: match, groups, no match, empty match', () => {
  assert.match(
    testRegex(found('^[a-z]+[0-9]+$'), 'abc123'),
    /Match: "abc123" at position 1/,
  );
  const groups = testRegex(found('(?<y>\\d{4})-(\\d{2})'), 'in 2026-12 ok');
  assert.match(groups, /Match: "2026-12" at position 4/);
  assert.match(groups, /group 1 "2026"/);
  assert.match(groups, /named group "y" "2026"/);
  assert.match(testRegex(found('^\\d+$'), 'abc'), /No match/);
  assert.match(testRegex(found('x*'), 'abc'), /empty match/);
  // Python named groups translate exactly for testing.
  assert.match(
    testRegex(found('(?P<y>\\d{4})'), '2026'),
    /named group "y" "2026"/,
  );
});

test('testing refuses catastrophic shapes and oversized samples', () => {
  for (const pattern of ['(a+)+$', '(.*)*$', '([a-z]+)*$', '(a|aa)+$', '(\\w+\\s?)*$']) {
    const spoken = testRegex(found(pattern), 'aaaaaaaaaaaaaaaaaaaa!');
    assert.match(spoken, /will not test that regex/, pattern);
    assert.match(spoken, /cannot be interrupted/, pattern);
    // Explaining the same pattern still works.
    assert.match(explainRegex(found(pattern)), /It matches:/, pattern);
  }
  assert.match(
    testRegex(found('^a+$'), 'a'.repeat(201)),
    /201 characters, over my 200 limit/,
  );
  assert.match(
    testRegex(found('(?i)^abc$'), 'ABC'),
    /Python-specific syntax/,
  );
  assert.match(testRegex(found('(a+'), 'aaa'), /does not look valid/);
});

test('english phrases: cursor, dictated pattern, test sample', () => {
  assert.deepEqual(parseVoiceCommand('explain this regex'), {
    type: 'explainRegex',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does this regex match'), {
    type: 'explainRegex',
    language: 'en',
  });
  // Dictated pattern keeps its case from the raw transcript.
  assert.deepEqual(parseVoiceCommand('explain regex ^[A-Z]+$'), {
    type: 'explainRegex',
    pattern: '^[A-Z]+$',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('test this regex against AbC123'), {
    type: 'testRegex',
    sample: 'AbC123',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('does this regex match hello'), {
    type: 'testRegex',
    sample: 'hello',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('test regex ^\\d+$ against 42'), {
    type: 'testRegex',
    pattern: '^\\d+$',
    sample: '42',
    language: 'en',
  });
  // A dictated "pattern" with no metacharacter is not swallowed.
  assert.equal(parseVoiceCommand('explain regex please').type, 'explainRegex');
  assert.notEqual(
    (parseVoiceCommand('explain regex please') as { pattern?: string }).pattern,
    'please',
  );
});

test('hindi and hinglish phrases answer in hindi', () => {
  for (const phrase of [
    'regex samjhao',
    'is regex ko samjhao',
    'yeh regex kya karta hai',
    'रेगेक्स समझाओ',
    'इस रेगेक्स को समझाओ',
    'यह रेगेक्स क्या करता है',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'explainRegex', language: 'hi' },
      phrase,
    );
  }
  assert.deepEqual(parseVoiceCommand('is regex ko AbC par test karo'), {
    type: 'testRegex',
    sample: 'AbC',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('इस रेगेक्स को abc123 पर टेस्ट करो'),
    { type: 'testRegex', sample: 'abc123', language: 'hi' },
  );
  const hindi = explainRegex(found('^[a-z]+$'), 'hi');
  assert.match(hindi, /यह match करता है/);
  assert.match(hindi, /line की शुरुआत \(anchor \^\)/);
  assert.match(testRegex(found('^a+$'), 'aaa', 'hi'), /Match हुआ/);
  assert.match(testRegex(found('(a+)+$'), 'aaa!', 'hi'), /test नहीं करूँगा/);
});

test('negations are refused and neighbours keep their intents', () => {
  for (const phrase of [
    'do not explain this regex',
    "don't test this regex against abc",
    'never explain the regex',
    'regex mat samjhao',
    'रेगेक्स मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.equal(parseVoiceCommand('explain this function').type, 'explainFunction');
  assert.equal(parseVoiceCommand('explain this error').type, 'explainError');
  assert.equal(parseVoiceCommand('explain the selection').type, 'explainSelection');
  assert.notEqual(parseVoiceCommand('test this function').type, 'testRegex');
  assert.notEqual(
    parseVoiceCommand('explain this regex with ai').type,
    'explainRegex',
  );
  // "mat" as pattern text is not a negation.
  assert.deepEqual(parseVoiceCommand('explain regex ^mat$'), {
    type: 'explainRegex',
    pattern: '^mat$',
    language: 'en',
  });
});

test('help teaches the regex phrases under the existing search topic', () => {
  assert.equal(resolveHelpTopic('regex')?.id, 'search');
  const spoken = formatHelp('regex');
  assert.match(spoken, /explain this regex/);
  assert.match(spoken, /test this regex against abc123/);
  assert.ok(spoken.length < 500, `regex help is ${spoken.length} chars`);
  assert.ok(formatHelp().length < 500, 'overview stays under the cap');
});
