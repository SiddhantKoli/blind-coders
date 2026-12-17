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

test('a line split across chunks stays one line', () => {
  const buffer = new TerminalOutputBuffer();
  buffer.feed('hel');
  buffer.feed('lo world\nnext');
  buffer.feed(' line\n');
  assert.deepEqual(buffer.getLines(), ['hello world', 'next line']);
});

test('an escape sequence split across chunks never leaks raw bytes', () => {
  const buffer = new TerminalOutputBuffer();
  buffer.feed('\x1b[3');
  buffer.feed('2mgreen\x1b[0m\n');
  assert.deepEqual(buffer.getLines(), ['green']);
  const osc = new TerminalOutputBuffer();
  osc.feed('\x1b]0;my tit');
  osc.feed('le\x07done\n');
  assert.deepEqual(osc.getLines(), ['done']);
});

test('carriage returns read as the final progress state, not every state', () => {
  const buffer = new TerminalOutputBuffer();
  buffer.feed('10%\r20%\r');
  buffer.feed('100% done\n');
  assert.deepEqual(buffer.getLines(), ['100% done']);
  const spinner = new TerminalOutputBuffer();
  spinner.feed('-\b\\\b|\bdone\n');
  assert.deepEqual(spinner.getLines(), ['done']);
});

test('the unterminated last line is readable and re-reads when it grows', () => {
  const buffer = new TerminalOutputBuffer();
  buffer.feed('done\nprompt$ ');
  assert.deepEqual(buffer.getLines(), ['done', 'prompt$']);
  assert.deepEqual(buffer.unreadLines(), ['done', 'prompt$']);
  buffer.markAllRead();
  assert.deepEqual(buffer.unreadLines(), []);
  // The prompt line grows: the whole line is unread again, tail included.
  buffer.feed('ls\n');
  assert.deepEqual(buffer.unreadLines(), ['prompt$ ls']);
});

test('stripAnsi removes DCS strings, private modes and control bytes', () => {
  assert.equal(stripAnsi('\x1b[?25lhide\x1b[?25h'), 'hide');
  assert.equal(stripAnsi('\x1bPz$rg\x1b\\hello'), 'hello');
  assert.equal(stripAnsi('\x1b]8;;http://x\x07link\x1b]8;;\x07'), 'link');
  assert.equal(stripAnsi('a\x07b\x7fc'), 'abc');
  assert.equal(stripAnsi('keep\nnewlines\tand tabs'), 'keep\nnewlines\tand tabs');
});

test('linesSince and markReadUpTo survive the ring cap', () => {
  const buffer = new TerminalOutputBuffer();
  buffer.feed('one\ntwo\n');
  const snapshot = buffer.totalSeen;
  const many = Array.from({ length: 60 }, (_, i) => `line ${i + 1}`).join('\n');
  buffer.feed(`${many}\n`);
  // Old lines were dropped, but "since the snapshot" is still exact:
  // only lines still buffered can be returned, oldest first.
  const since = buffer.linesSince(snapshot);
  assert.equal(since[since.length - 1], 'line 60');
  assert.equal(since.length, TERMINAL_BUFFER_MAX_LINES);
  buffer.markReadUpTo(snapshot);
  assert.equal(buffer.unreadCount, TERMINAL_BUFFER_MAX_LINES);
  buffer.markReadUpTo(buffer.totalSeen);
  assert.equal(buffer.unreadCount, 0);
});

test('chunkTerminalSpeech bounds every spoken chunk', async () => {
  const { chunkTerminalSpeech } = await import('../terminal');
  const lines = Array.from({ length: 20 }, (_, i) => `line ${i + 1} ${'x'.repeat(90)}`);
  const chunks = chunkTerminalSpeech(lines, 300);
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 300, `chunk is ${chunk.length} chars`);
  }
  assert.match(chunks[0], /^Terminal output, 20 lines:/);
  assert.match(chunks[1], /^Continued:/);
  // One enormous line is split, not sent whole.
  const huge = chunkTerminalSpeech(['y'.repeat(1000)], 300);
  assert.ok(huge.every((c) => c.length <= 300));
  assert.deepEqual(chunkTerminalSpeech(['short']), [
    'Terminal output, 1 line:\nshort',
  ]);
});

test('summarize clips an enormous last line instead of speaking it whole', () => {
  const lines = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`);
  lines[11] = 'z'.repeat(5000);
  const summary = summarizeTerminalLines(lines);
  assert.ok(summary.length < 400, `summary is ${summary.length} chars`);
  assert.match(summary, /…/);
});
