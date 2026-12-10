/**
  * Terminal buffer / summarizer unit tests — plain node:test, no VS Code
  * host, no API key, no mic. Run with: npm run test:unit (after compile).
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TERMINAL_BUFFER_MAX_LINES,
  TerminalOutputBuffer,
  formatAllTerminalLines,
  stripAnsi,
  summarizeTerminalLines,
} from '../terminal';

test('stripAnsi removes colour codes and carriage returns', () => {
  assert.equal(stripAnsi('\x1b[32mok\x1b[0m\r\n'), 'ok\n');
  assert.equal(stripAnsi('plain text'), 'plain text');
});

test('buffer feeds lines, drops blanks, tracks unread output', () => {
  const buffer = new TerminalOutputBuffer();
  buffer.feed('first line\n\nsecond line\n');
  assert.equal(buffer.lineCount, 2);
  assert.equal(buffer.unreadCount, 2);
  assert.deepEqual(buffer.unreadLines(), ['first line', 'second line']);
  assert.equal(buffer.lastLine(), 'second line');
  buffer.markAllRead();
  assert.equal(buffer.unreadCount, 0);
  assert.deepEqual(buffer.unreadLines(), []);
  buffer.feed('third line\n');
  assert.deepEqual(buffer.unreadLines(), ['third line']);
});

test('buffer keeps only the last 50 lines', () => {
  const buffer = new TerminalOutputBuffer();
  const many = Array.from(
    { length: TERMINAL_BUFFER_MAX_LINES + 10 },
    (_, i) => `line ${i + 1}`,
  ).join('\n');
  buffer.feed(many);
  assert.equal(buffer.lineCount, TERMINAL_BUFFER_MAX_LINES);
  assert.equal(buffer.getLines()[0], 'line 11');
  assert.equal(buffer.lastLine(), `line ${TERMINAL_BUFFER_MAX_LINES + 10}`);
});

test('summarize reads short output verbatim', () => {
  assert.equal(
    summarizeTerminalLines(['hello', 'world']),
    'Terminal output, 2 lines: hello\nworld',
  );
  assert.equal(
    summarizeTerminalLines(['only one']),
    'Terminal output, 1 line: only one',
  );
});

test('summarize condenses long output to a count and last line', () => {
  const lines = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`);
  const summary = summarizeTerminalLines(lines);
  assert.match(summary, /12 lines/);
  assert.match(summary, /Last line: line 12/);
  assert.match(summary, /read it all/);
  assert.doesNotMatch(summary, /line 5/);
});

test('formatAll reads the whole buffer verbatim', () => {
  assert.equal(
    formatAllTerminalLines(['a', 'b', 'c']),
    'Terminal output, 3 lines: a\nb\nc',
  );
  assert.match(
    formatAllTerminalLines([]),
    /No terminal output captured yet/,
  );
});
