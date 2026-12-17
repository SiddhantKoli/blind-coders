/**
 * Refactor-by-voice pure helpers: edit summaries, rename/quick-fix
 * previews, quick-fix filtering and choice resolution, expiry.
 *
 * Plain node:test, no VS Code host. Run with: npm run test:unit
 * (after `npm run compile`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanActionTitle,
  filterQuickFixes,
  findOrganizeImportsAction,
  formatEditSummary,
  formatFormatOutcome,
  formatQuickFixList,
  formatQuickFixPreview,
  formatRenamePreview,
  isOrganizeImportsAction,
  isQuickFixKind,
  isRefactorPreviewExpired,
  resolveQuickFixChoice,
  summarizeEditSites,
  REFACTOR_PREVIEW_TTL_MS,
} from '../refactorPure';

test('summarizeEditSites groups by file, sorts and dedupes lines', () => {
  const summary = summarizeEditSites([
    { file: 'auth.js', line: 3 },
    { file: 'index.ts', line: 2 },
    { file: 'auth.js', line: 1 },
    { file: 'auth.js', line: 3 },
  ]);
  assert.equal(summary.total, 4);
  assert.equal(summary.fileCount, 2);
  assert.deepEqual(summary.files, [
    { file: 'auth.js', count: 3, lines: [1, 3] },
    { file: 'index.ts', count: 1, lines: [2] },
  ]);
  assert.deepEqual(summarizeEditSites([]), {
    total: 0,
    fileCount: 0,
    files: [],
  });
});

test('formatEditSummary speaks places, files and lines, capped', () => {
  assert.equal(formatEditSummary(summarizeEditSites([])), 'no places');
  assert.equal(
    formatEditSummary(summarizeEditSites([{ file: 'a.js', line: 1 }])),
    '1 place in 1 file: a.js line 1',
  );
  const many = summarizeEditSites(
    Array.from({ length: 8 }, (_, i) => ({ file: `f${i}.js`, line: i + 1 })),
  );
  const spoken = formatEditSummary(many);
  assert.match(spoken, /^8 places in 8 files: f0\.js line 1/);
  assert.match(spoken, /and 3 more files$/);
  const longFile = summarizeEditSites(
    Array.from({ length: 9 }, (_, i) => ({ file: 'a.js', line: i + 1 })),
  );
  assert.match(formatEditSummary(longFile), /lines 1, 2, 3, 4, 5, 6, and 3 more lines/);
});

test('formatRenamePreview names old, new, places and how to answer', () => {
  const spoken = formatRenamePreview(
    'login',
    'signIn',
    summarizeEditSites([
      { file: 'auth.js', line: 1 },
      { file: 'auth.js', line: 3 },
    ]),
  );
  assert.match(spoken, /Rename login to signIn: 2 places in 1 file/);
  assert.match(spoken, /Nothing is renamed yet/);
  assert.match(spoken, /confirm rename, or yes/);
  assert.match(spoken, /cancel rename/);
});

test('preview expiry is a strict two-minute window', () => {
  assert.equal(isRefactorPreviewExpired(1000, 1000 + REFACTOR_PREVIEW_TTL_MS), false);
  assert.equal(isRefactorPreviewExpired(1000, 1001 + REFACTOR_PREVIEW_TTL_MS), true);
});

test('quick-fix kinds: only quickfix, never refactor or source', () => {
  assert.equal(isQuickFixKind('quickfix'), true);
  assert.equal(isQuickFixKind('quickfix.addImport'), true);
  assert.equal(isQuickFixKind('refactor.extract.function'), false);
  assert.equal(isQuickFixKind('source.organizeImports'), false);
  assert.equal(isQuickFixKind(undefined), false);
  assert.equal(isQuickFixKind(''), false);
});

test('filterQuickFixes drops disabled, dupes and non-fixes; preferred first', () => {
  const actions = [
    { title: 'Extract to function', kind: 'refactor.extract.function' },
    { title: 'Add missing import', kind: 'quickfix' },
    { title: 'add missing import', kind: 'quickfix' },
    { title: 'Remove unused variable', kind: 'quickfix', disabled: true },
    { title: '$(sparkle) Fix spelling', kind: 'quickfix', isPreferred: true },
    { title: 'Organize imports', kind: 'source.organizeImports' },
    { title: 'Kindless fix' },
  ];
  assert.deepEqual(
    filterQuickFixes(actions).map((a) => a.title),
    ['$(sparkle) Fix spelling', 'Add missing import'],
  );
  // Asked-for-quick-fixes providers may omit the kind on real fixes.
  assert.deepEqual(
    filterQuickFixes(actions, true).map((a) => a.title),
    ['$(sparkle) Fix spelling', 'Add missing import', 'Kindless fix'],
  );
});

test('organize imports is found by kind or by title', () => {
  assert.equal(
    isOrganizeImportsAction({ title: 'x', kind: 'source.organizeImports' }),
    true,
  );
  assert.equal(isOrganizeImportsAction({ title: 'Organize Imports' }), true);
  assert.equal(isOrganizeImportsAction({ title: 'Add import', kind: 'quickfix' }), false);
  const found = findOrganizeImportsAction([
    { title: 'Organize imports', kind: 'source.organizeImports', disabled: true },
    { title: 'Organize imports', kind: 'source.organizeImports' },
  ]);
  assert.equal(found?.disabled, undefined);
  assert.equal(findOrganizeImportsAction([]), undefined);
});

test('cleanActionTitle strips codicons and extra space', () => {
  assert.equal(cleanActionTitle('$(sparkle)  Fix   it '), 'Fix it');
  assert.equal(cleanActionTitle('Plain'), 'Plain');
});

test('formatQuickFixList numbers fixes and caps the spoken list', () => {
  assert.equal(formatQuickFixList([]), 'No quick fixes here.');
  const spoken = formatQuickFixList(['Add import', 'Remove unused']);
  assert.match(spoken, /2 quick fixes here\. 1: Add import\. 2: Remove unused\./);
  assert.match(spoken, /apply quick fix, then the number/);
  const many = formatQuickFixList(
    Array.from({ length: 13 }, (_, i) => `Fix ${i + 1}`),
  );
  assert.match(many, /13 quick fixes/);
  assert.match(many, /10: Fix 10/);
  assert.doesNotMatch(many, /11: Fix 11/);
  assert.match(many, /And 3 more, not read out/);
});

const TITLES = ['Add missing import', 'Remove unused variable', 'Add missing semicolon'];

test('resolveQuickFixChoice: number, ordinal, Hindi ordinal, last', () => {
  assert.deepEqual(resolveQuickFixChoice(2, TITLES), { status: 'ok', index: 1 });
  assert.deepEqual(resolveQuickFixChoice(4, TITLES), { status: 'none' });
  assert.deepEqual(resolveQuickFixChoice(0, TITLES), { status: 'none' });
  assert.deepEqual(resolveQuickFixChoice('second', TITLES), { status: 'ok', index: 1 });
  assert.deepEqual(resolveQuickFixChoice('pehla', TITLES), { status: 'ok', index: 0 });
  assert.deepEqual(resolveQuickFixChoice('पहला', TITLES), { status: 'ok', index: 0 });
  assert.deepEqual(resolveQuickFixChoice('last', TITLES), { status: 'ok', index: 2 });
  assert.deepEqual(resolveQuickFixChoice('aakhiri', TITLES), { status: 'ok', index: 2 });
  assert.deepEqual(resolveQuickFixChoice(undefined, TITLES), { status: 'none' });
  assert.deepEqual(resolveQuickFixChoice(1, []), { status: 'none' });
});

test('resolveQuickFixChoice: title words, ambiguity refused', () => {
  assert.deepEqual(resolveQuickFixChoice('remove unused variable', TITLES), {
    status: 'ok',
    index: 1,
  });
  assert.deepEqual(resolveQuickFixChoice('unused', TITLES), { status: 'ok', index: 1 });
  // "add missing" matches two fixes — never guessed.
  assert.deepEqual(resolveQuickFixChoice('add missing', TITLES), {
    status: 'ambiguous',
    indices: [0, 2],
  });
  assert.deepEqual(resolveQuickFixChoice('frobnicate', TITLES), { status: 'none' });
});

test('formatQuickFixPreview: edit summary, or honest command wording', () => {
  const withEdit = formatQuickFixPreview(
    'Add missing import',
    summarizeEditSites([{ file: 'auth.js', line: 1 }]),
  );
  assert.match(withEdit, /Quick fix: Add missing import\. It changes 1 place/);
  assert.match(withEdit, /Nothing is applied yet/);
  assert.match(withEdit, /confirm quick fix, or yes/);
  const commandOnly = formatQuickFixPreview('Run fix command', undefined);
  assert.match(commandOnly, /runs a command/);
  assert.match(commandOnly, /cannot list the places/);
});

test('formatFormatOutcome names scope, file and change count', () => {
  assert.match(formatFormatOutcome('document', 3, 'auth.js'), /Formatted auth\.js: 3 changes/);
  assert.match(formatFormatOutcome('selection', 1, 'auth.js'), /Formatted the selection: 1 change\./);
});
