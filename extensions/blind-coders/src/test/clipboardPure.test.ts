/**
 * Clipboard text-shaping tests — plain node:test, no VS Code host.
 * Run with: npm run test:unit   (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLIPBOARD_PREVIEW_CHARS,
  countTextLines,
  describeTextSize,
  formatClipboardReadback,
  formatPasteProposal,
  hasClipboardContent,
  previewClipboardText,
} from '../clipboardPure';

test('line counting ignores one trailing newline', () => {
  assert.equal(countTextLines(''), 0);
  assert.equal(countTextLines('one'), 1);
  assert.equal(countTextLines('one\n'), 1);
  assert.equal(countTextLines('one\ntwo\nthree'), 3);
  assert.equal(countTextLines('one\n\n'), 2);
});

test('size description pluralizes lines and characters', () => {
  assert.equal(describeTextSize('x'), '1 line, 1 character');
  assert.equal(describeTextSize('ab\ncd'), '2 lines, 5 characters');
});

test('preview returns short text whole and caps long text with ellipsis', () => {
  assert.equal(previewClipboardText('  const a = 1;  '), 'const a = 1;');
  const long = Array.from({ length: 40 }, (_, i) => `line ${i} of the clipboard`).join('\n');
  const preview = previewClipboardText(long);
  assert.ok(preview.length <= CLIPBOARD_PREVIEW_CHARS + 2);
  assert.match(preview, /…$/);
  assert.match(preview, /^line 0/);
  assert.ok(!preview.includes('line 39'));
  // One huge token with no break is hard-cut, never spoken whole.
  const token = previewClipboardText('x'.repeat(5000));
  assert.ok(token.length <= CLIPBOARD_PREVIEW_CHARS + 2);
});

test('empty and whitespace-only clipboards have no content', () => {
  assert.equal(hasClipboardContent(''), false);
  assert.equal(hasClipboardContent('  \n\t '), false);
  assert.equal(hasClipboardContent(' x '), true);
});

test('readback: empty teaches, short speaks in full, long previews and counts', () => {
  assert.match(formatClipboardReadback(''), /clipboard is empty/i);
  assert.match(formatClipboardReadback(''), /copy this line/);
  assert.equal(
    formatClipboardReadback('const token = 1;'),
    'Clipboard, 1 line, 16 characters: const token = 1;',
  );
  const long = 'word '.repeat(300);
  const spoken = formatClipboardReadback(long);
  assert.match(spoken, /1 line, 1500 characters/);
  assert.match(spoken, /It starts:/);
  assert.match(spoken, /paste clipboard/);
  assert.ok(spoken.length < 700, `readback stays short (${spoken.length})`);
});

test('paste proposal names size, preview, target and the yes/no choice', () => {
  const insert = formatPasteProposal({
    text: 'const token = 1;\nreturn token;',
    fileLabel: 'auth.js',
    line: 12,
    replacingChars: 0,
  });
  assert.match(insert, /Clipboard has 2 lines, 30 characters/);
  assert.match(insert, /in auth\.js at line 12/);
  assert.match(insert, /Say yes to paste, or no to cancel/);

  const replace = formatPasteProposal({
    text: 'new code',
    fileLabel: 'auth.js',
    line: 3,
    replacingChars: 42,
  });
  assert.match(replace, /replacing the 42 selected characters in auth\.js at line 3/);
});
