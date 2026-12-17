/**
  * Braille display transport unit tests — plain node:test, no VS Code host.
  * Run with: npm run test:unit   (after `npm run compile`)
  *
  * These cover the formatter wiring, the pan window, cell routing, the
  * HID report bytes and the transport selection. They do NOT cover a
  * live display — this VM has none, and a passing test here must never
  * be read as "a real display was driven". See docs/PLAN.md.
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BrailleSession,
  BrlApiBrailleDisplay,
  HidBrailleDisplay,
  ScreenReaderBrailleDisplay,
  buildHidBrailleReport,
  clampBrailleWidth,
  selectBrailleTransport,
} from '../brailleDisplay';

test('clampBrailleWidth keeps the setting in range', () => {
  assert.equal(clampBrailleWidth(40), 40);
  assert.equal(clampBrailleWidth(5), 10);
  assert.equal(clampBrailleWidth(200), 80);
  assert.equal(clampBrailleWidth(Number.NaN), 40);
});

test('selectBrailleTransport: Windows/macOS go through the screen reader, Linux through BrlAPI', () => {
  assert.equal(selectBrailleTransport('win32'), 'screen-reader');
  assert.equal(selectBrailleTransport('darwin'), 'screen-reader');
  assert.equal(selectBrailleTransport('linux'), 'brlapi');
});

test('buildHidBrailleReport is one dot byte per cell, padded or truncated', () => {
  // ⠁ is dot 1, ⠃ is dots 1-2 — the HID report carries the dot bytes.
  assert.deepEqual([...buildHidBrailleReport('⠁⠃', 4)], [1, 3, 0, 0]);
  assert.deepEqual([...buildHidBrailleReport('⠁⠃', 1)], [1]);
  assert.deepEqual([...buildHidBrailleReport('', 3)], [0, 0, 0]);
  assert.deepEqual([...buildHidBrailleReport('⠿', 2)], [63, 0]);
});

test('BrailleSession pans one display-width at a time and stops at the ends', () => {
  const session = new BrailleSession(10);
  session.setText(['function login(user) {'], 'computer');
  assert.equal(session.totalCells, 23);
  assert.equal(session.windowCells(), '⠋⠥⠝⠉⠞⠊⠕⠝⠀⠇');
  assert.deepEqual(session.windowRange(), { start: 1, end: 10 });
  assert.equal(session.atStart, true);
  assert.equal(session.atEnd, false);

  assert.equal(session.panForward(), true);
  assert.equal(session.windowCells(), '⠕⠛⠊⠝⠷⠥⠎⠑⠗⠾');
  assert.deepEqual(session.windowRange(), { start: 11, end: 20 });
  assert.equal(session.atEnd, false);

  // The last window is clamped to the tail, not a full width past the end.
  assert.equal(session.panForward(), true);
  assert.equal(session.windowCells(), '⠝⠷⠥⠎⠑⠗⠾⠀⠸⠪');
  assert.deepEqual(session.windowRange(), { start: 14, end: 23 });
  assert.equal(session.atEnd, true);
  assert.equal(session.panForward(), false);

  assert.equal(session.panBack(), true);
  assert.deepEqual(session.windowRange(), { start: 4, end: 13 });
  assert.equal(session.panBack(), true);
  assert.equal(session.atStart, true);
  assert.equal(session.panBack(), false);
});

test('BrailleSession status text names the window and the grade', () => {
  const session = new BrailleSession(10);
  session.setText(['Hi'], 'grade1');
  assert.equal(session.statusText(), 'cells 1–3 of 3 · grade 1 braille');
  session.setText(['Hi'], 'computer');
  assert.equal(session.statusText(), 'cells 1–3 of 3 · computer braille');
});

test('BrailleSession routes a cell back to its source line and column', () => {
  const session = new BrailleSession(40);
  session.setText(['ab', 'cd'], 'computer');
  // Joined source is "ab cd": a=0, b=1, space=2, c=3, d=4.
  assert.deepEqual(session.routeToCell(0), { line: 0, character: 0 });
  assert.deepEqual(session.routeToCell(3), { line: 1, character: 0 });
  assert.deepEqual(session.routeToCell(4), { line: 1, character: 1 });
  assert.equal(session.routeToCell(5), undefined);
  assert.equal(session.routeToCell(-1), undefined);
  // A shift prefix routes to the same character as its base cell.
  session.setText(['A'], 'computer');
  assert.deepEqual(session.routeToCell(0), { line: 0, character: 0 });
  assert.deepEqual(session.routeToCell(1), { line: 0, character: 0 });
});

test('ScreenReaderBrailleDisplay hands cells to its sink once connected', async () => {
  const shown: Array<{ cells: string; cursor: number }> = [];
  const display = new ScreenReaderBrailleDisplay(async (cells, cursorCell) => {
    shown.push({ cells, cursor: cursorCell });
  });
  assert.equal(display.isConnected, false);
  const before = await display.write('⠁⠃', 0);
  assert.equal(before.connected, false);
  assert.equal(shown.length, 0);

  const connected = await display.connect();
  assert.equal(connected.connected, true);
  assert.equal(connected.transport, 'screen-reader');
  assert.equal(display.isConnected, true);
  const written = await display.write('⠁⠃', 1);
  assert.equal(written.connected, true);
  assert.deepEqual(shown, [{ cells: '⠁⠃', cursor: 1 }]);
  await display.disconnect();
  assert.equal(display.isConnected, false);
});

test('BrlApiBrailleDisplay refuses non-Linux and a missing client, and sends dot frames on Linux', async () => {
  const frames: Uint8Array[] = [];
  const windows = new BrlApiBrailleDisplay(
    async (dots) => {
      frames.push(dots);
    },
    40,
    'win32',
  );
  const win = await windows.connect();
  assert.equal(win.connected, false);
  assert.match(win.detail, /Linux-only/);

  const noClient = new BrlApiBrailleDisplay(undefined, 40, 'linux');
  const missing = await noClient.connect();
  assert.equal(missing.connected, false);
  assert.match(missing.detail, /No BrlAPI client/);

  const linux = new BrlApiBrailleDisplay(
    async (dots) => {
      frames.push(dots);
    },
    40,
    'linux',
  );
  const ok = await linux.connect();
  assert.equal(ok.connected, true);
  assert.equal(ok.transport, 'brlapi');
  await linux.write('⠁⠃', 0);
  assert.equal(frames.length, 1);
  assert.deepEqual([...frames[0]], [1, 3]);
});

test('HidBrailleDisplay reports unavailable without a device, and sends a padded report with one', async () => {
  const none = new HidBrailleDisplay(undefined);
  const missing = await none.connect();
  assert.equal(missing.connected, false);
  assert.equal(missing.transport, 'hid');
  assert.match(missing.detail, /No HID braille display found/);
  const unwritten = await none.write('⠁', 0);
  assert.equal(unwritten.connected, false);

  const reports: Uint8Array[] = [];
  const device = {
    cellCount: 4,
    async writeReport(report: Uint8Array) {
      reports.push(report);
    },
  };
  const hid = new HidBrailleDisplay(device);
  const ok = await hid.connect();
  assert.equal(ok.connected, true);
  assert.equal(hid.cellCount, 4);
  await hid.write('⠁⠃', 0);
  assert.equal(reports.length, 1);
  assert.deepEqual([...reports[0]], [1, 3, 0, 0]);
});

test('describeBrailleTransport names the right screen reader per platform', async () => {
  const { describeBrailleTransport } = await import('../brailleDisplay');
  assert.match(describeBrailleTransport('darwin'), /macOS: VoiceOver/);
  assert.match(describeBrailleTransport('win32'), /Windows:/);
  assert.match(describeBrailleTransport('linux'), /Linux:/);
});

test('buildHidBrailleReport clamps a fractional or invalid cell count', () => {
  assert.equal(buildHidBrailleReport('⠁⠃⠉', 2.9).length, 2);
  assert.equal(buildHidBrailleReport('⠁', Number.NaN).length, 0);
  assert.equal(buildHidBrailleReport('⠁', -4).length, 0);
});

test('a failing braille sink is a spoken status, not a thrown error', async () => {
  const display = new ScreenReaderBrailleDisplay(async () => {
    throw new Error('document closed');
  });
  await display.connect();
  const status = await display.write('⠁', 0);
  assert.equal(status.connected, false);
  assert.match(status.detail, /Could not show the braille cells/);

  const hid = new HidBrailleDisplay({
    cellCount: 4,
    async writeReport() {
      throw new Error('unplugged');
    },
  });
  await hid.connect();
  const hidStatus = await hid.write('⠁', 0);
  assert.equal(hidStatus.connected, false);
  assert.equal(hid.isConnected, false);
});

test('BrailleSession routing rejects fractional cell indexes', () => {
  const session = new BrailleSession(40);
  session.setText(['ab'], 'computer');
  assert.equal(session.routeToCell(0.5), undefined);
  assert.equal(session.routeToCell(Number.NaN), undefined);
  assert.deepEqual(session.routeToCell(1), { line: 0, character: 1 });
});
