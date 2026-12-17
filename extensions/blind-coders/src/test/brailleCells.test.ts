/**
  * Braille cell formatter unit tests — plain node:test, no VS Code host.
  * Run with: npm run test:unit   (after `npm run compile`)
  *
  * The expected cells below are the published tables, not the code
  * under test: Grade 1 UEB (Hello → ⠠⠓⠑⠇⠇⠕, 2024 → ⠼⠃⠚⠃⠙)
  * and the BANA Computer Braille Code table for ASCII.
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cellsToDotBytes,
  cellToDots,
  dotsToCell,
  translateToBraille,
} from '../brailleCells';

test('dotsToCell / cellToDots round-trip on the ISO/TR 11548-1 coding', () => {
  // Dots 1-2-5 are bits 0, 1, 4 = 19 -> U+2813.
  assert.equal(dotsToCell(19), '⠓');
  assert.equal(cellToDots('⠓'), 19);
  assert.equal(dotsToCell(0), '⠀');
  assert.equal(cellToDots('⠀'), 0);
  assert.equal(dotsToCell(0xff), '⣿');
  assert.equal(cellToDots('⣿'), 0xff);
  assert.equal(cellToDots('A'), undefined);
  assert.equal(cellToDots(' '), undefined);
});

test('cellsToDotBytes is one dot byte per cell, skipping newlines', () => {
  assert.deepEqual([...cellsToDotBytes('⠓⠑')], [19, 17]);
  assert.deepEqual([...cellsToDotBytes('⠁\n⠃')], [1, 3]);
  assert.deepEqual([...cellsToDotBytes('')], []);
});

test('grade 1: Hello, all-caps words, and the capital sign rule', () => {
  assert.equal(translateToBraille('Hello', 'grade1').cells, '⠠⠓⠑⠇⠇⠕');
  // A run of capitals takes one double capital sign, not one per letter.
  assert.equal(translateToBraille('NASA', 'grade1').cells, '⠠⠠⠝⠁⠎⠁');
  assert.equal(translateToBraille('Hi', 'grade1').cells, '⠠⠓⠊');
  assert.equal(translateToBraille('aBc', 'grade1').cells, '⠁⠠⠃⠉');
});

test('grade 1: numbers use the number sign and a–j, with grade-1 indicator', () => {
  assert.equal(translateToBraille('2024', 'grade1').cells, '⠼⠃⠚⠃⠙');
  assert.equal(translateToBraille('10', 'grade1').cells, '⠼⠁⠚');
  assert.equal(translateToBraille('0', 'grade1').cells, '⠼⠚');
  // A letter a–j straight after digits would read as more digits.
  assert.equal(translateToBraille('1a', 'grade1').cells, '⠼⠁⠰⠁');
  assert.equal(translateToBraille('Hi 5', 'grade1').cells, '⠠⠓⠊⠀⠼⠑');
  // A letter outside a–j after digits needs no indicator.
  assert.equal(translateToBraille('2x', 'grade1').cells, '⠼⠃⠭');
});

test('grade 1: punctuation and unknown characters', () => {
  assert.equal(translateToBraille('a.b, c!', 'grade1').cells, '⠁⠲⠃⠂⠀⠉⠖');
  assert.equal(translateToBraille('(x)', 'grade1').cells, '⠐⠣⠭⠐⠜');
  // No mapping in grade 1: the full cell marks it unknown, never a guess.
  assert.equal(translateToBraille('a→b', 'grade1').cells, '⠁⣿⠃');
  // A tab is two blank cells, like the plain-text braille copy.
  assert.equal(translateToBraille('a\tb', 'grade1').cells, '⠁⠀⠀⠃');
});

test('grade 1: the cell map routes signs back to the character they mark', () => {
  const t = translateToBraille('Hi 5', 'grade1');
  // ⠠ H ⠊ space ⠼ 5 — the signs map to the character they precede.
  assert.deepEqual(t.map, [0, 0, 1, 2, 3, 3]);
  assert.equal(t.grade, 'grade1');
});

test('computer braille: code reads cell-for-cell, capitals take the shift prefix', () => {
  const t = translateToBraille('function login(user) {', 'computer');
  assert.equal(
    t.cells,
    '⠋⠥⠝⠉⠞⠊⠕⠝⠀⠇⠕⠛⠊⠝⠷⠥⠎⠑⠗⠾⠀⠸⠪',
  );
  assert.equal(translateToBraille('A', 'computer').cells, '⠸⠁');
  assert.equal(translateToBraille('Z', 'computer').cells, '⠸⠵');
  assert.equal(translateToBraille('_', 'computer').cells, '⠸⠸');
  assert.equal(translateToBraille('`', 'computer').cells, '⠸⠈');
  assert.equal(translateToBraille('|', 'computer').cells, '⠸⠳');
  assert.equal(translateToBraille('~', 'computer').cells, '⠸⠘');
  // Digits differ from letters here — that is the point for code.
  assert.equal(translateToBraille('1', 'computer').cells, '⠂');
  assert.equal(translateToBraille('=', 'computer').cells, '⠿');
  assert.equal(translateToBraille('a=b', 'computer').cells, '⠁⠿⠃');
  // Non-ASCII is unknown, not silently dropped.
  assert.equal(translateToBraille('é', 'computer').cells, '⣿');
});

test('computer braille: the cell map covers both cells of a shifted character', () => {
  const t = translateToBraille('A{', 'computer');
  assert.equal(t.cells, '⠸⠁⠸⠪');
  assert.deepEqual(t.map, [0, 0, 1, 1]);
});

test('the two grades disagree where they should', () => {
  // Grade 1 spells the number out with a sign; computer braille is 1:1.
  assert.equal(translateToBraille('5', 'grade1').cells, '⠼⠑');
  assert.equal(translateToBraille('5', 'computer').cells, '⠢');
  assert.equal(translateToBraille('Hello', 'computer').cells, '⠸⠓⠑⠇⠇⠕');
});

test('grade 1: decimal point stays in number mode', () => {
  assert.equal(translateToBraille('3.14', 'grade1').cells, '⠼⠉⠨⠁⠙');
  // A full stop after a number is still the literary full stop.
  assert.equal(translateToBraille('3.', 'grade1').cells, '⠼⠉⠲');
  assert.equal(translateToBraille('a.b', 'grade1').cells, '⠁⠲⠃');
});

test('grade 1: a capital run before a lowercase letter signs each capital', () => {
  // The double sign would capitalise the whole word, d included.
  assert.equal(translateToBraille('ABCd', 'grade1').cells, '⠠⠁⠠⠃⠠⠉⠙');
  assert.equal(translateToBraille('NASA', 'grade1').cells, '⠠⠠⠝⠁⠎⠁');
  assert.equal(translateToBraille('NASA!', 'grade1').cells, '⠠⠠⠝⠁⠎⠁⠖');
});

test('a surrogate pair is one unknown cell routed to its first unit', () => {
  for (const grade of ['grade1', 'computer'] as const) {
    const t = translateToBraille('a😀b', grade);
    assert.equal(t.cells.length, 3, grade);
    assert.equal(t.cells[1], '⣿', grade);
    assert.deepEqual(t.map, [0, 1, 3], grade);
  }
});
