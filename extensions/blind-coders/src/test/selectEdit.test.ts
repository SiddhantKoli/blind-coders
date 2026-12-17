/**
 * Selection / line-editing pure helpers + parser phrases.
 * Plain node:test, no VS Code host. Run with: npm run test:unit
 * (after `npm run compile`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deleteConfirmPrompt,
  describeLineRange,
  findBlockRange,
  findBraceBlockRange,
  findFunctionRange,
  findIndentBlockRange,
  functionNameOnLine,
  indentLines,
  isCommentedLine,
  outdentLines,
  planDeleteLines,
  planDuplicateLines,
  planMoveLines,
  previewLine,
  selectionLineRange,
  stripStringsAndComments,
  toggleCommentLines,
} from '../selectEditPure';
import { parseVoiceCommand } from '../parser';
import {
  clearAllPendingConfirms,
  setPendingConfirm,
} from '../pendingConfirm';

const JS = [
  'function login(user) {',
  '  const token = authenticate(user);',
  '  if (!token) {',
  '    throw new Error("no } token");',
  '  }',
  '  return token; // } in a comment',
  '}',
  'function logout() {',
  '  clearSession();',
  '}',
];

const PY = [
  'def login(user):',
  '    token = authenticate(user)',
  '    if not token:',
  '        raise ValueError("no token")',
  '',
  '    return token',
  '',
  'def logout():',
  '    clear_session()',
];

test('selectionLineRange excludes a line the selection only touches at column 0', () => {
  assert.deepEqual(selectionLineRange(2, 2, 5), { start: 2, end: 2 });
  assert.deepEqual(selectionLineRange(2, 5, 0), { start: 2, end: 4 });
  assert.deepEqual(selectionLineRange(2, 5, 3), { start: 2, end: 5 });
  assert.deepEqual(selectionLineRange(2, 2, 0), { start: 2, end: 2 });
});

test('describeLineRange and previewLine speak 1-based, capped, blank-aware', () => {
  assert.equal(describeLineRange({ start: 4, end: 4 }), 'line 5');
  assert.equal(describeLineRange({ start: 4, end: 8 }), 'lines 5 to 9');
  assert.equal(previewLine('  return token;  '), 'return token;');
  assert.equal(previewLine('   '), 'a blank line');
  assert.equal(previewLine('x'.repeat(100)).length, 80);
});

test('deleteConfirmPrompt reads the line back before anything is deleted', () => {
  assert.equal(
    deleteConfirmPrompt(JS, { start: 1, end: 1 }),
    'Delete line 2: const token = authenticate(user);? ' +
      'Say yes to delete it, or no to keep it.',
  );
  assert.match(
    deleteConfirmPrompt(JS, { start: 1, end: 3 }),
    /^Delete lines 2 to 4, 3 lines, starting with: const token/,
  );
  assert.match(
    deleteConfirmPrompt(['', 'x'], { start: 0, end: 0 }),
    /Delete line 1: a blank line\?/,
  );
});

test('stripStringsAndComments blanks braces in strings and comments', () => {
  const stripped = stripStringsAndComments([
    'const a = "}";',
    '// }',
    '/* {',
    'still comment } */',
    "const b = '}';",
    '# } python comment',
    'if (x) {',
  ]);
  assert.ok(!stripped[0].includes('}'));
  assert.ok(!stripped[1].includes('}'));
  assert.ok(!stripped[3].includes('}'));
  assert.ok(!stripped[4].includes('}'));
  assert.ok(!stripped[5].includes('}'));
  assert.ok(stripped[6].includes('{'));
});

test('findBraceBlockRange finds the innermost enclosing block', () => {
  assert.deepEqual(findBraceBlockRange(JS, 3), { start: 2, end: 4 });
  assert.deepEqual(findBraceBlockRange(JS, 1), { start: 0, end: 6 });
  assert.deepEqual(findBraceBlockRange(JS, 0), { start: 0, end: 6 });
  assert.deepEqual(findBraceBlockRange(JS, 6), { start: 0, end: 6 });
  assert.deepEqual(findBraceBlockRange(JS, 8), { start: 7, end: 9 });
  assert.equal(findBraceBlockRange(['const x = 1;'], 0), undefined);
  assert.equal(findBraceBlockRange(PY, 1), undefined);
});

test('findIndentBlockRange finds Python blocks, header included', () => {
  assert.deepEqual(findIndentBlockRange(PY, 3), { start: 2, end: 3 });
  assert.deepEqual(findIndentBlockRange(PY, 1), { start: 0, end: 5 });
  assert.deepEqual(findIndentBlockRange(PY, 0), { start: 0, end: 5 });
  assert.deepEqual(findIndentBlockRange(PY, 8), { start: 7, end: 8 });
  assert.equal(findIndentBlockRange(['x = 1', 'y = 2'], 0), undefined);
});

test('findBlockRange prefers braces, falls back to indentation', () => {
  assert.deepEqual(findBlockRange(JS, 3), { start: 2, end: 4 });
  assert.deepEqual(findBlockRange(PY, 3), { start: 2, end: 3 });
  assert.equal(findBlockRange(['const x = 1;'], 0), undefined);
});

test('functionNameOnLine recognises declarations, not control flow', () => {
  assert.equal(functionNameOnLine('function login(user) {'), 'login');
  assert.equal(functionNameOnLine('async function fetchUser() {'), 'fetchUser');
  assert.equal(functionNameOnLine('def login(user):'), 'login');
  assert.equal(functionNameOnLine('const add = (a, b) => {'), 'add');
  assert.equal(functionNameOnLine('  save() {'), 'save');
  assert.equal(functionNameOnLine('  if (!token) {'), undefined);
  assert.equal(functionNameOnLine('  return token;'), undefined);
});

test('findFunctionRange selects the enclosing function only', () => {
  assert.deepEqual(findFunctionRange(JS, 3), {
    name: 'login',
    range: { start: 0, end: 6 },
  });
  assert.deepEqual(findFunctionRange(PY, 3), {
    name: 'login',
    range: { start: 0, end: 5 },
  });
  assert.deepEqual(findFunctionRange(JS, 8), {
    name: 'logout',
    range: { start: 7, end: 9 },
  });
  // Between / outside functions: nothing, never the function above.
  assert.equal(findFunctionRange(['const x = 1;'], 0), undefined);
  assert.equal(
    findFunctionRange([...JS, 'const y = 2;'], 10),
    undefined,
  );
});

test('toggleCommentLines comments, then uncomments, in file syntax', () => {
  const js = toggleCommentLines(['  return token;'], { open: '//', close: '' });
  assert.deepEqual(js.lines, ['  // return token;']);
  assert.equal(js.action, 'commented');
  assert.deepEqual(
    toggleCommentLines(js.lines, { open: '//', close: '' }).lines,
    ['  return token;'],
  );
  const py = toggleCommentLines(['    return token', ''], {
    open: '#',
    close: '',
  });
  assert.deepEqual(py.lines, ['    # return token', '']);
  assert.equal(py.changed, 1);
  const html = toggleCommentLines(['<p>hi</p>'], {
    open: '<!--',
    close: '-->',
  });
  assert.deepEqual(html.lines, ['<!-- <p>hi</p> -->']);
  assert.deepEqual(
    toggleCommentLines(html.lines, { open: '<!--', close: '-->' }).lines,
    ['<p>hi</p>'],
  );
});

test('toggleCommentLines: mixed selection comments all, all-commented uncomments', () => {
  const mixed = toggleCommentLines(['// a', 'b'], { open: '//', close: '' });
  assert.equal(mixed.action, 'commented');
  assert.deepEqual(mixed.lines, ['// // a', '// b']);
  const all = toggleCommentLines(['// a', '  // b', ''], {
    open: '//',
    close: '',
  });
  assert.equal(all.action, 'uncommented');
  assert.deepEqual(all.lines, ['a', '  b', '']);
  assert.equal(
    toggleCommentLines(['', '  '], { open: '//', close: '' }).changed,
    0,
  );
  assert.ok(isCommentedLine('  # note', { open: '#', close: '' }));
  assert.ok(!isCommentedLine('x = 1 # note', { open: '#', close: '' }));
});

test('indentLines and outdentLines move one level and report honestly', () => {
  assert.deepEqual(indentLines(['a', '', '  b'], '  '), {
    lines: ['  a', '', '    b'],
    changed: 2,
  });
  assert.deepEqual(outdentLines(['  a', '    b', 'c', ''], '  ', 2), {
    lines: ['a', '  b', 'c', ''],
    changed: 2,
  });
  assert.deepEqual(outdentLines(['\ta', ' a'], '\t', 4).lines, ['a', 'a']);
  assert.equal(outdentLines(['a'], '  ', 2).changed, 0);
});

test('planMoveLines swaps with the neighbour and stops at the edges', () => {
  const up = planMoveLines(JS, { start: 1, end: 1 }, 'up');
  assert.deepEqual(up?.newRange, { start: 0, end: 0 });
  assert.deepEqual(up?.segmentLines, [JS[1], JS[0]]);
  const down = planMoveLines(JS, { start: 1, end: 2 }, 'down');
  assert.deepEqual(down?.newRange, { start: 2, end: 3 });
  assert.deepEqual(down?.segmentLines, [JS[3], JS[1], JS[2]]);
  assert.equal(planMoveLines(JS, { start: 0, end: 0 }, 'up'), undefined);
  assert.equal(
    planMoveLines(JS, { start: 9, end: 9 }, 'down'),
    undefined,
  );
});

test('planDuplicateLines copies below and names the copy', () => {
  const plan = planDuplicateLines(JS, { start: 1, end: 2 });
  assert.deepEqual(plan.segmentLines, [JS[1], JS[2], JS[1], JS[2]]);
  assert.deepEqual(plan.copyRange, { start: 3, end: 4 });
});

test('planDeleteLines removes whole lines including their newline', () => {
  assert.deepEqual(planDeleteLines(JS, { start: 1, end: 1 }), {
    startLine: 1,
    startCharacter: 0,
    endLine: 2,
    endCharacter: 0,
  });
  assert.deepEqual(planDeleteLines(JS, { start: 9, end: 9 }), {
    startLine: 8,
    startCharacter: JS[8].length,
    endLine: 9,
    endCharacter: JS[9].length,
  });
  assert.deepEqual(planDeleteLines(['only'], { start: 0, end: 0 }), {
    startLine: 0,
    startCharacter: 0,
    endLine: 0,
    endCharacter: 4,
  });
});

test('parser: selection and line-edit phrases in English', () => {
  assert.deepEqual(parseVoiceCommand('select this line'), {
    type: 'selectThisLine',
  });
  assert.deepEqual(parseVoiceCommand('select this function'), {
    type: 'selectThisFunction',
  });
  assert.deepEqual(parseVoiceCommand('select this block'), {
    type: 'selectThisBlock',
  });
  assert.deepEqual(parseVoiceCommand('delete this line'), {
    type: 'deleteLine',
  });
  assert.deepEqual(parseVoiceCommand('delete the selected lines'), {
    type: 'deleteLine',
  });
  assert.deepEqual(parseVoiceCommand('confirm delete line'), {
    type: 'confirmDeleteLine',
  });
  assert.deepEqual(parseVoiceCommand('cancel delete line'), {
    type: 'cancelDeleteLine',
  });
  assert.deepEqual(parseVoiceCommand('duplicate this line'), {
    type: 'duplicateLine',
  });
  assert.deepEqual(parseVoiceCommand('move this line up'), {
    type: 'moveLine',
    direction: 'up',
  });
  assert.deepEqual(parseVoiceCommand('move the selected lines down'), {
    type: 'moveLine',
    direction: 'down',
  });
  assert.deepEqual(parseVoiceCommand('toggle comment'), {
    type: 'toggleComment',
  });
  assert.deepEqual(parseVoiceCommand('comment out this line'), {
    type: 'toggleComment',
  });
  assert.deepEqual(parseVoiceCommand('indent this line'), {
    type: 'indentLines',
    direction: 'indent',
  });
  assert.deepEqual(parseVoiceCommand('outdent this line'), {
    type: 'indentLines',
    direction: 'outdent',
  });
});

test('parser: selection and line-edit phrases in Hindi and Hinglish', () => {
  const cases: [string, string][] = [
    ['यह लाइन चुनो', 'selectThisLine'],
    ['यह फ़ंक्शन चुनो', 'selectThisFunction'],
    ['यह ब्लॉक चुनो', 'selectThisBlock'],
    ['यह लाइन हटाओ', 'deleteLine'],
    ['हाँ लाइन हटाओ', 'confirmDeleteLine'],
    ['लाइन मत हटाओ', 'cancelDeleteLine'],
    ['यह लाइन दोहराओ', 'duplicateLine'],
    ['कमेंट टॉगल करो', 'toggleComment'],
    ['yeh line chuno', 'selectThisLine'],
    ['yeh function chuno', 'selectThisFunction'],
    ['yeh block chuno', 'selectThisBlock'],
    ['line hatao', 'deleteLine'],
    ['haan line hatao', 'confirmDeleteLine'],
    ['line mat hatao', 'cancelDeleteLine'],
    ['line dohrao', 'duplicateLine'],
    ['comment toggle karo', 'toggleComment'],
  ];
  for (const [phrase, type] of cases) {
    assert.equal(parseVoiceCommand(phrase).type, type, phrase);
  }
  assert.deepEqual(parseVoiceCommand('लाइन ऊपर ले जाओ'), {
    type: 'moveLine',
    direction: 'up',
  });
  assert.deepEqual(parseVoiceCommand('line neeche le jao'), {
    type: 'moveLine',
    direction: 'down',
  });
  assert.deepEqual(parseVoiceCommand('इंडेंट करो'), {
    type: 'indentLines',
    direction: 'indent',
  });
  assert.deepEqual(parseVoiceCommand('indent ghatao'), {
    type: 'indentLines',
    direction: 'outdent',
  });
});

test('parser: a pending line delete claims bare yes/no, in Hindi too', () => {
  clearAllPendingConfirms();
  try {
    setPendingConfirm('deleteLine');
    for (const phrase of ['yes', 'हाँ', 'haan', 'yes delete it', 'हाँ हटाओ']) {
      assert.equal(
        parseVoiceCommand(phrase).type,
        'confirmDeleteLine',
        phrase,
      );
    }
    for (const phrase of ['no', 'नहीं', 'nahi', 'keep it', 'लाइन मत हटाओ']) {
      assert.equal(
        parseVoiceCommand(phrase).type,
        'cancelDeleteLine',
        phrase,
      );
    }
  } finally {
    clearAllPendingConfirms();
  }
  // With nothing pending, yes keeps its long-standing meaning.
  assert.notEqual(parseVoiceCommand('yes').type, 'confirmDeleteLine');
});

test('parser: neighbouring commands are not hijacked', () => {
  assert.equal(parseVoiceCommand('delete this file').type, 'deleteFile');
  assert.equal(parseVoiceCommand('copy this line').type, 'copyLine');
  assert.deepEqual(parseVoiceCommand('select the next 3 lines'), {
    type: 'selectLines',
    direction: 'next',
    count: 3,
  });
  assert.equal(
    parseVoiceCommand("don't delete this line").type,
    'unknown',
  );
  assert.equal(
    parseVoiceCommand('add a comment above this line saying hi').type,
    'addCommentAbove',
  );
});
