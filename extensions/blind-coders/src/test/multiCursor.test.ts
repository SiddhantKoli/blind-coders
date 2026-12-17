/**
 * Multi-cursor voice tests — pure planning (multiCursorPure.ts),
 * phrase parsing in English/Hindi/Hinglish, and the spoken
 * readbacks. Plain node:test, no VS Code host; the editor wiring
 * is covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeCursorLines,
  findExactOccurrences,
  findWholeWordOccurrences,
  formatAddedCursor,
  formatAddCursorRefusal,
  formatCursorCount,
  isIdentifier,
  planAddCursor,
  wordAtColumn,
  type CursorSelection,
} from '../multiCursorPure';

const cursor = (line: number, character: number): CursorSelection => ({
  anchor: { line, character },
  active: { line, character },
});
const span = (
  line: number,
  from: number,
  to: number,
): CursorSelection => ({
  anchor: { line, character: from },
  active: { line, character: to },
});
const LINES = [20, 20, 20, 20, 20];

test('planAddCursor adds below and above the only cursor', () => {
  const below = planAddCursor([cursor(2, 5)], 'below', LINES);
  assert.equal(below.ok, true);
  if (below.ok) {
    assert.deepEqual(below.added, cursor(3, 5));
    assert.equal(below.selections.length, 2);
  }
  const above = planAddCursor([cursor(2, 5)], 'above', LINES);
  assert.equal(above.ok, true);
  if (above.ok) {
    assert.deepEqual(above.added, cursor(1, 5));
    // Document order: the new cursor sorts first.
    assert.deepEqual(above.selections[0], cursor(1, 5));
  }
});

test('planAddCursor extends past the outermost cursor when repeated', () => {
  const two = [cursor(2, 5), cursor(3, 5)];
  const below = planAddCursor(two, 'below', LINES);
  assert.equal(below.ok && below.added.active.line, 4);
  const above = planAddCursor(two, 'above', LINES);
  assert.equal(above.ok && above.added.active.line, 1);
});

test('planAddCursor clamps the column to a shorter target line', () => {
  const plan = planAddCursor([cursor(0, 18)], 'below', [20, 4, 20]);
  assert.equal(plan.ok, true);
  if (plan.ok) {
    assert.deepEqual(plan.added, cursor(1, 4));
  }
});

test('planAddCursor copies a single-line selection span, direction kept', () => {
  const plan = planAddCursor([span(1, 8, 3)], 'below', LINES);
  assert.equal(plan.ok, true);
  if (plan.ok) {
    assert.deepEqual(plan.added, span(2, 8, 3));
  }
  // Span clamped when the line below is short.
  const clamped = planAddCursor([span(0, 2, 9)], 'below', [20, 5]);
  assert.equal(clamped.ok, true);
  if (clamped.ok) {
    assert.deepEqual(clamped.added, span(1, 2, 5));
  }
});

test('planAddCursor collapses a multi-line selection to its active column', () => {
  const multi: CursorSelection = {
    anchor: { line: 0, character: 2 },
    active: { line: 2, character: 7 },
  };
  const plan = planAddCursor([multi], 'below', LINES);
  assert.equal(plan.ok, true);
  if (plan.ok) {
    assert.deepEqual(plan.added, cursor(3, 7));
  }
});

test('planAddCursor refuses at the file edges and on a duplicate', () => {
  assert.deepEqual(planAddCursor([cursor(0, 0)], 'above', LINES), {
    ok: false,
    reason: 'top',
  });
  assert.deepEqual(planAddCursor([cursor(4, 0)], 'below', LINES), {
    ok: false,
    reason: 'bottom',
  });
  assert.deepEqual(planAddCursor([], 'below', LINES), {
    ok: false,
    reason: 'no-cursor',
  });
  // A cursor already on the line below is the outermost one, so
  // the next add stacks past it instead of duplicating it.
  const past = planAddCursor([cursor(2, 5), cursor(3, 5)], 'below', LINES);
  assert.equal(past.ok && past.added.active.line, 4);
});

test('wordAtColumn finds the identifier the cursor touches', () => {
  const line = '  const token = authenticate(user);';
  assert.deepEqual(wordAtColumn(line, 10), { text: 'token', start: 8, end: 13 });
  // Touching either end counts.
  assert.equal(wordAtColumn(line, 8)?.text, 'token');
  assert.equal(wordAtColumn(line, 13)?.text, 'token');
  assert.equal(wordAtColumn(line, 0), undefined);
  assert.equal(wordAtColumn('a = 42;', 5), undefined, 'bare number');
  assert.equal(wordAtColumn('', 0), undefined);
  assert.equal(wordAtColumn('user_name2 = $el;', 3)?.text, 'user_name2');
});

test('findWholeWordOccurrences is whole-word and case-sensitive', () => {
  const lines = [
    'const token = getToken();',
    'return token + userToken + Token;',
    'token token',
  ];
  const matches = findWholeWordOccurrences(lines, 'token');
  assert.deepEqual(
    matches.map((m) => [m.line, m.character]),
    [
      [0, 6],
      [1, 7],
      [2, 0],
      [2, 6],
    ],
  );
  assert.deepEqual(findWholeWordOccurrences(lines, ''), []);
});

test('findExactOccurrences matches arbitrary selected text', () => {
  const matches = findExactOccurrences(['foo(a); foo(b);', 'xfoo('], 'foo(');
  assert.equal(matches.length, 3);
  assert.deepEqual(findExactOccurrences(['aaa'], 'aa'), [
    { line: 0, character: 0, length: 2 },
  ]);
});

test('isIdentifier separates words from arbitrary selections', () => {
  assert.equal(isIdentifier('token'), true);
  assert.equal(isIdentifier('_user2'), true);
  assert.equal(isIdentifier('foo('), false);
  assert.equal(isIdentifier('a b'), false);
  assert.equal(isIdentifier('42'), false);
});

test('formatCursorCount speaks count, lines and selection state', () => {
  assert.equal(formatCursorCount([]), 'No cursor. Open a file first.');
  assert.equal(formatCursorCount([cursor(4, 2)]), 'One cursor, on line 5.');
  assert.equal(
    formatCursorCount([span(4, 2, 7)]),
    'One cursor, with a selection on line 5.',
  );
  assert.equal(
    formatCursorCount([cursor(1, 0), cursor(4, 0), cursor(8, 0)]),
    '3 cursors, on lines 2, 5 and 9. Say collapse cursors to go back to one.',
  );
  assert.match(
    formatCursorCount([span(0, 0, 5), span(2, 0, 5)]),
    /2 cursors, on lines 1 and 3\. Each one has text selected\./,
  );
  assert.match(
    formatCursorCount([span(0, 0, 5), cursor(2, 0)]),
    /1 of them have text selected/,
  );
});

test('describeCursorLines caps a long list', () => {
  const many = Array.from({ length: 11 }, (_, i) => cursor(i, 0));
  assert.equal(
    describeCursorLines(many),
    'lines 1, 2, 3, 4, 5, 6, 7, 8 and 3 more',
  );
});

test('added/refusal readbacks name the line and the total', () => {
  assert.equal(
    formatAddedCursor('below', cursor(3, 5), 2),
    'Added a cursor below, on line 4. 2 cursors now.',
  );
  assert.equal(
    formatAddedCursor('above', span(1, 2, 7), 3),
    'Added a cursor above, on line 2, selecting columns 3 to 7. 3 cursors now.',
  );
  assert.match(formatAddCursorRefusal('above', 'top', 1), /top of the file/);
  assert.match(
    formatAddCursorRefusal('below', 'bottom', 2),
    /bottom of the file.*2 cursors/,
  );
  assert.match(
    formatAddCursorRefusal('below', 'already-there', 2),
    /already there below/,
  );
});

import { parseVoiceCommand } from '../parser';

test('parser: multi-cursor phrases in English', () => {
  assert.deepEqual(parseVoiceCommand('add cursor above'), {
    type: 'addCursor',
    direction: 'above',
  });
  assert.deepEqual(parseVoiceCommand('add a cursor below'), {
    type: 'addCursor',
    direction: 'below',
  });
  assert.deepEqual(parseVoiceCommand('add another cursor below'), {
    type: 'addCursor',
    direction: 'below',
  });
  assert.deepEqual(parseVoiceCommand('insert cursor above'), {
    type: 'addCursor',
    direction: 'above',
  });
  // Bare occurrences = word/selection at cursor (no text)…
  assert.deepEqual(parseVoiceCommand('select all occurrences'), {
    type: 'selectOccurrences',
  });
  assert.deepEqual(parseVoiceCommand('select all occurrences of this word'), {
    type: 'selectOccurrences',
  });
  assert.deepEqual(
    parseVoiceCommand('select all occurrences of the word at the cursor'),
    { type: 'selectOccurrences' },
  );
  // …while the named form keeps its text (voice-search phrase).
  assert.deepEqual(parseVoiceCommand('select all occurrences of login'), {
    type: 'selectOccurrences',
    text: 'login',
  });
  assert.deepEqual(parseVoiceCommand('how many cursors'), {
    type: 'cursorCount',
  });
  assert.deepEqual(parseVoiceCommand('how many cursors do i have'), {
    type: 'cursorCount',
  });
  assert.deepEqual(parseVoiceCommand('cursor count'), { type: 'cursorCount' });
  assert.deepEqual(parseVoiceCommand('collapse cursors'), {
    type: 'collapseCursors',
  });
  assert.deepEqual(parseVoiceCommand('remove extra cursors'), {
    type: 'collapseCursors',
  });
  assert.deepEqual(parseVoiceCommand('back to one cursor'), {
    type: 'collapseCursors',
  });
});

test('parser: multi-cursor phrases in Hindi and Hinglish', () => {
  const cases: [string, string][] = [
    ['ऊपर कर्सर जोड़ो', 'addCursor'],
    ['नीचे कर्सर जोड़ो', 'addCursor'],
    ['सभी ऑकरेंस चुनो', 'selectOccurrences'],
    ['इस शब्द के सभी ऑकरेंस चुनो', 'selectOccurrences'],
    ['कितने कर्सर हैं', 'cursorCount'],
    ['कर्सर गिनो', 'cursorCount'],
    ['कर्सर एक करो', 'collapseCursors'],
    ['बाकी कर्सर हटाओ', 'collapseCursors'],
    ['upar cursor jodo', 'addCursor'],
    ['neeche cursor jodo', 'addCursor'],
    ['saare occurrences chuno', 'selectOccurrences'],
    ['is shabd ke saare occurrences chuno', 'selectOccurrences'],
    ['kitne cursor hain', 'cursorCount'],
    ['cursor gino', 'cursorCount'],
    ['cursor ek karo', 'collapseCursors'],
    ['baaki cursor hatao', 'collapseCursors'],
  ];
  for (const [phrase, type] of cases) {
    assert.equal(parseVoiceCommand(phrase).type, type, phrase);
  }
  assert.deepEqual(parseVoiceCommand('ऊपर कर्सर जोड़ो'), {
    type: 'addCursor',
    direction: 'above',
  });
  assert.deepEqual(parseVoiceCommand('neeche ek aur cursor jodo'), {
    type: 'addCursor',
    direction: 'below',
  });
});

test('parser: multi-cursor phrases do not hijack neighbours', () => {
  // Negations and prose about cursors match nothing here.
  assert.notEqual(parseVoiceCommand("don't add a cursor below").type, 'addCursor');
  assert.notEqual(
    parseVoiceCommand('do not collapse cursors').type,
    'collapseCursors',
  );
  // Neighbouring commands keep their meanings.
  assert.equal(parseVoiceCommand('select this line').type, 'selectThisLine');
  assert.equal(parseVoiceCommand('how many matches').type, 'countMatches');
  assert.equal(parseVoiceCommand('add a comment above this line saying hi').type, 'addCommentAbove');
});
