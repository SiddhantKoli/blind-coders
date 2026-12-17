/**
 * Unit tests for contextPure.ts — the spoken "where am I" breadcrumb,
 * indent description, character spelling and selection summary.
 * Plain node:test, no VS Code host. Run with: npm run test:unit
 * (after `npm run compile`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  displayPath,
  enclosingSymbols,
  formatSelection,
  formatWhereAmI,
  indentOf,
  spellCharacter,
  spellText,
} from '../contextPure';
import type { BreadcrumbSymbol } from '../contextPure';

function symbol(
  name: string,
  kindLabel: string,
  startLine: number,
  endLine: number,
  children: BreadcrumbSymbol[] = [],
): BreadcrumbSymbol {
  return {
    name,
    kindLabel,
    startLine,
    startCharacter: 0,
    endLine,
    endCharacter: 1,
    children,
  };
}

test('enclosingSymbols returns the class > method > inner function chain', () => {
  const symbols = [
    symbol('AuthService', 'class', 0, 40, [
      symbol('login', 'method', 2, 20, [
        symbol('checkToken', 'function', 5, 9),
        symbol('token', 'variable', 6, 6),
      ]),
      symbol('logout', 'method', 22, 30),
    ]),
    symbol('helper', 'function', 42, 50),
  ];
  assert.deepEqual(
    enclosingSymbols(symbols, 7, 4).map((s) => s.name),
    ['AuthService', 'login', 'checkToken'],
  );
  assert.deepEqual(
    enclosingSymbols(symbols, 25, 4).map((s) => s.name),
    ['AuthService', 'logout'],
  );
  // Between symbols: no breadcrumb, not the nearest one.
  assert.deepEqual(enclosingSymbols(symbols, 41, 0), []);
  // A variable covering the cursor is not a place you are "in".
  assert.deepEqual(
    enclosingSymbols(symbols, 6, 0).map((s) => s.name),
    ['AuthService', 'login', 'checkToken'],
  );
});

test('enclosingSymbols respects character bounds on the edge lines', () => {
  const symbols = [
    {
      name: 'login',
      kindLabel: 'function',
      startLine: 2,
      startCharacter: 9,
      endLine: 2,
      endCharacter: 20,
      children: [],
    },
  ];
  assert.equal(enclosingSymbols(symbols, 2, 8).length, 0);
  assert.equal(enclosingSymbols(symbols, 2, 9).length, 1);
  assert.equal(enclosingSymbols(symbols, 2, 21).length, 0);
});

test('displayPath is workspace-relative inside, bare name outside', () => {
  assert.equal(displayPath('/home/u/proj/src/auth.ts', '/home/u/proj'), 'src/auth.ts');
  assert.equal(displayPath('/home/u/proj/src/auth.ts', '/home/u/proj/'), 'src/auth.ts');
  assert.equal(displayPath('C:\\proj\\src\\auth.ts', 'C:\\proj'), 'src/auth.ts');
  assert.equal(displayPath('/elsewhere/auth.ts', '/home/u/proj'), 'auth.ts');
  assert.equal(displayPath('/home/u/proj/auth.ts'), 'auth.ts');
  assert.equal(displayPath('Untitled-1'), 'Untitled-1');
});

test('indentOf only claims levels it can prove', () => {
  assert.deepEqual(indentOf('const x = 1;', 2), {
    width: 0, tabs: 0, spaces: 0, levels: 0,
  });
  assert.equal(indentOf('    return x;', 4).levels, 1);
  assert.equal(indentOf('        return x;', 4).levels, 2);
  assert.equal(indentOf('\t\treturn x;').levels, 2);
  // 6 spaces at tab size 4 is not a whole number of levels.
  assert.equal(indentOf('      return x;', 4).levels, undefined);
  // Mixed tabs and spaces: counts only, no level claim.
  const mixed = indentOf('\t  return x;', 4);
  assert.equal(mixed.levels, undefined);
  assert.equal(mixed.tabs, 1);
  assert.equal(mixed.spaces, 2);
  // No tab size known: spaces stay unlevelled.
  assert.equal(indentOf('    return x;').levels, undefined);
});

test('formatWhereAmI speaks file, breadcrumb, position, indent, problems', () => {
  const spoken = formatWhereAmI({
    file: 'src/auth.ts',
    line: 12,
    column: 5,
    totalLines: 80,
    breadcrumb: [
      { name: 'AuthService', kindLabel: 'class' },
      { name: 'login', kindLabel: 'method' },
    ],
    indent: indentOf('        return token;', 4),
    errors: 3,
    warnings: 1,
    errorsOnLine: 1,
    warningsOnLine: 0,
  });
  assert.equal(
    spoken,
    'You are in src/auth.ts, in class AuthService, in method login. ' +
      'Line 12 of 80, column 5, indent level 2. ' +
      'This line has 1 error. 3 errors and 1 warning in this file.',
  );
});

test('formatWhereAmI at top level with a clean, dirty file', () => {
  const spoken = formatWhereAmI({
    file: 'index.ts',
    line: 1,
    column: 1,
    totalLines: 2,
    breadcrumb: [],
    indent: indentOf('import x;', 2),
    errors: 0,
    warnings: 0,
    errorsOnLine: 0,
    warningsOnLine: 0,
    dirty: true,
  });
  assert.match(spoken, /index\.ts \(unsaved changes\)/);
  assert.match(spoken, /at the top level/);
  assert.match(spoken, /no indent/);
  assert.match(spoken, /No errors or warnings in this file\./);
});

test('spellCharacter names case, digits and punctuation', () => {
  assert.equal(spellCharacter('A'), 'capital A');
  assert.equal(spellCharacter('a'), 'a');
  assert.equal(spellCharacter('7'), 'digit 7');
  assert.equal(spellCharacter('_'), 'underscore');
  assert.equal(spellCharacter(' '), 'space');
  assert.equal(spellCharacter('.'), 'dot');
  assert.equal(spellCharacter('('), 'open paren');
  // Non-ASCII is spoken as itself, never dropped.
  assert.equal(spellCharacter('क'), 'क');
});

test('spellText spells a camelCase word with the capital announced', () => {
  assert.equal(
    spellText('authToken', 'authToken'),
    'authToken: a, u, t, h, capital T, o, k, e, n — 9 characters.',
  );
  assert.equal(spellText('a_b'), 'a, underscore, b — 3 characters.');
  assert.equal(spellText(''), 'Nothing to spell.');
  // Code points, not UTF-16 units: one emoji is one character.
  assert.match(spellText('x🙂y'), /3 characters\.$/);
});

test('spellText truncates very long text but states the real count', () => {
  const spoken = spellText('a'.repeat(200));
  assert.match(spoken, /and 80 more — 200 characters\.$/);
});

test('formatSelection describes span, size and text', () => {
  assert.equal(
    formatSelection({
      text: 'token',
      startLine: 4,
      endLine: 4,
      selectionCount: 1,
      cursorLine: 4,
    }),
    'Selected 5 characters on line 4: token',
  );
  assert.match(
    formatSelection({
      text: 'a\nb\nc',
      startLine: 4,
      endLine: 6,
      selectionCount: 3,
      cursorLine: 6,
    }),
    /from line 4 to line 6 \(3 lines\).*3 selections in total/s,
  );
});

test('formatSelection with nothing selected names the cursor word', () => {
  assert.equal(
    formatSelection({
      text: '',
      startLine: 4,
      endLine: 4,
      selectionCount: 1,
      wordAtCursor: 'token',
      cursorLine: 4,
    }),
    'Nothing is selected. Cursor is on line 4. The word at the cursor is token.',
  );
  assert.equal(
    formatSelection({
      text: '',
      startLine: 4,
      endLine: 4,
      selectionCount: 1,
      cursorLine: 4,
    }),
    'Nothing is selected. Cursor is on line 4.',
  );
});

test('formatSelection previews long selections instead of dumping them', () => {
  const spoken = formatSelection({
    text: 'x'.repeat(500),
    startLine: 1,
    endLine: 9,
    selectionCount: 1,
    cursorLine: 9,
  });
  assert.match(spoken, /Selected 500 characters/);
  assert.match(spoken, /say read selection to hear it all/);
  assert.ok(spoken.length < 320);
});
