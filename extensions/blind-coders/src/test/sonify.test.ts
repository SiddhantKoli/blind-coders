/**
 * Sonified code map unit tests — plain node:test, no VS Code host,
 * no API key, no mic. The mapping is pure and deterministic, so every
 * test below asserts exact values, not vibes.
 * Run with: npm run test:unit   (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SONIFY_BASE_HZ,
  SONIFY_MAX_PITCH_LEVEL,
  SONIFY_SAMPLE_RATE,
  analyzeFile,
  braceDelta,
  detectFunctionBoundary,
  formatStructureSummary,
  indentLevel,
  indentToFreqHz,
  noteDurationMs,
  sonifyDurationMs,
  sonifyFile,
  sonifyLine,
  sonifyPcm,
  SonifySession,
} from '../sonify';

test('indent level maps to pitch: 220 Hz base, one semitone per level', () => {
  assert.equal(indentToFreqHz(0), SONIFY_BASE_HZ);
  assert.equal(indentToFreqHz(0), 220);
  // One semitone up: 220 * 2^(1/12).
  assert.ok(Math.abs(indentToFreqHz(1) - 233.08188075904496) < 1e-9);
  // Four levels up.
  assert.ok(Math.abs(indentToFreqHz(4) - 277.1826309768721) < 1e-9);
  // Twelve levels up is exactly one octave.
  assert.equal(indentToFreqHz(12), 440);
});

test('pitch rises strictly with indent and caps at level 12', () => {
  let prev = indentToFreqHz(0);
  for (let level = 1; level <= SONIFY_MAX_PITCH_LEVEL; level++) {
    const freq = indentToFreqHz(level);
    assert.ok(freq > prev, `level ${level} should be higher than ${level - 1}`);
    prev = freq;
  }
  assert.equal(indentToFreqHz(13), 440);
  assert.equal(indentToFreqHz(99), 440);
  assert.equal(indentToFreqHz(-1), 220);
});

test('indent level counts spaces and tabs against the tab size', () => {
  assert.equal(indentLevel('const x = 1;'), 0);
  assert.equal(indentLevel('  const x = 1;'), 1);
  assert.equal(indentLevel('    const x = 1;'), 2);
  assert.equal(indentLevel('   const x = 1;'), 1, 'odd spaces floor to whole units');
  assert.equal(indentLevel('\tconst x = 1;'), 1, 'one tab is one level');
  assert.equal(indentLevel('\t\tconst x = 1;'), 2);
  assert.equal(indentLevel('        x = 1;', 4), 2, 'tab size 4: eight spaces is two levels');
  assert.equal(indentLevel(''), 0);
  assert.equal(indentLevel('   '), 1, 'whitespace-only line still reports its level');
});

test('function boundaries are detected for declarations, arrows and methods', () => {
  assert.deepEqual(detectFunctionBoundary('function login(user) {'), {
    name: 'login',
    kindLabel: 'function',
  });
  assert.deepEqual(detectFunctionBoundary('export async function fetchAll() {'), {
    name: 'fetchAll',
    kindLabel: 'function',
  });
  assert.deepEqual(detectFunctionBoundary('const handleClick = (e) => {'), {
    name: 'handleClick',
    kindLabel: 'function',
  });
  assert.deepEqual(detectFunctionBoundary('  const save = async () => {'), {
    name: 'save',
    kindLabel: 'function',
  });
  assert.deepEqual(detectFunctionBoundary('  render() {'), {
    name: 'render',
    kindLabel: 'method',
  });
  assert.deepEqual(detectFunctionBoundary('class AuthService {'), {
    name: 'AuthService',
    kindLabel: 'class',
  });
  assert.equal(detectFunctionBoundary('  if (!token) {'), undefined);
  assert.equal(detectFunctionBoundary('  for (let i = 0; i < 3; i++) {'), undefined);
  assert.equal(detectFunctionBoundary('  return token;'), undefined);
  assert.equal(detectFunctionBoundary('  // function notReal() {'), undefined);
});

test('brace delta tells open from close', () => {
  assert.equal(braceDelta('function login(user) {'), 1);
  assert.equal(braceDelta('}'), -1);
  assert.equal(braceDelta('  } else {'), 0);
  assert.equal(braceDelta('const o = { a: 1 };'), 0);
  assert.equal(braceDelta('return token;'), 0);
});

test('sonifyLine assigns distinct kinds, pitches and durations', () => {
  const fn = sonifyLine('function login(user) {', 1);
  assert.equal(fn.kind, 'function');
  assert.equal(fn.freqHz, 220);
  assert.equal(fn.durationMs, 320);
  assert.equal(fn.durationMs, noteDurationMs('function'));

  const open = sonifyLine('  if (!token) {', 3);
  assert.equal(open.kind, 'open');
  assert.equal(open.indentLevel, 1);
  assert.ok(Math.abs(open.freqHz - indentToFreqHz(1)) < 1e-9);
  assert.equal(open.durationMs, 220);

  const close = sonifyLine('  }', 5);
  assert.equal(close.kind, 'close');
  // Closing sounds one octave below its level's pitch.
  assert.ok(Math.abs(close.freqHz - indentToFreqHz(1) / 2) < 1e-9);
  assert.equal(close.durationMs, 220);
  assert.notEqual(open.freqHz, close.freqHz, 'open and close must sound different');

  const code = sonifyLine('    throw new Error("no token");', 4);
  assert.equal(code.kind, 'code');
  assert.equal(code.indentLevel, 2);
  assert.equal(code.durationMs, 160);

  const blank = sonifyLine('', 8);
  assert.equal(blank.kind, 'blank');
  assert.equal(blank.freqHz, 0, 'blank lines are silence');
  assert.equal(blank.durationMs, 60);
});

test('sonifyFile gives one deterministic note per line', () => {
  const lines = [
    'function login(user) {',
    '  const token = authenticate(user);',
    '  if (!token) {',
    '    throw new Error("no token");',
    '  }',
    '  return token;',
    '}',
    '',
    'function logout() {',
    '  clearSession();',
    '}',
  ];
  const notes = sonifyFile(lines);
  assert.equal(notes.length, lines.length);
  assert.deepEqual(
    notes.map((n) => n.line),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  );
  assert.deepEqual(
    notes.map((n) => n.kind),
    ['function', 'code', 'open', 'code', 'close', 'code', 'close', 'blank', 'function', 'code', 'close'],
  );
  // Same input, same notes — the mapping is deterministic.
  assert.deepEqual(sonifyFile(lines), notes);
  // Deeper lines sound higher.
  assert.ok(notes[3].freqHz > notes[1].freqHz);
});

test('analyzeFile counts functions, classes and deepest nesting', () => {
  const lines = [
    'function login(user) {',
    '  const token = authenticate(user);',
    '  if (!token) {',
    '    throw new Error("no token");',
    '  }',
    '  return token;',
    '}',
    '',
    'class AuthService {',
    '  logout() {',
    '    clearSession();',
    '  }',
    '}',
  ];
  const structure = analyzeFile(lines);
  assert.equal(structure.totalLines, 13);
  assert.equal(structure.nonBlankLines, 12);
  assert.equal(structure.functionCount, 2, 'login + logout method');
  assert.equal(structure.classCount, 1);
  assert.equal(structure.deepestNesting, 2);
  assert.deepEqual(
    structure.functions.map((f) => `${f.name}@${f.line}`),
    ['login@1', 'AuthService@9', 'logout@10'],
  );
});

test('analyzeFile on an empty file reports zeros', () => {
  const structure = analyzeFile([]);
  assert.equal(structure.totalLines, 0);
  assert.equal(structure.functionCount, 0);
  assert.equal(structure.deepestNesting, 0);
  assert.deepEqual(structure.functions, []);
});

test('formatStructureSummary matches the spoken example shape', () => {
  const summary = formatStructureSummary(
    'auth.js',
    analyzeFile([
      'function a() {',
      '  if (x) {',
      '    y();',
      '  }',
      '}',
      'function b() {',
      '}',
      'function c() {',
      '}',
    ]),
  );
  assert.equal(summary, 'auth.js has 3 functions, deepest nesting 2 levels, 9 lines.');
  const singular = formatStructureSummary('one.js', analyzeFile(['function a() {', '}']));
  assert.equal(singular, 'one.js has 1 function, deepest nesting 0 levels, 2 lines.');
  const withClass = formatStructureSummary(
    'svc.js',
    analyzeFile(['class Svc {', '  go() {', '  }', '}']),
  );
  assert.match(withClass, /including 1 class\.$/);
});

test('sonify PCM length matches the walkthrough duration at 48 kHz', () => {
  const notes = sonifyFile([
    'function login(user) {',
    '  return token;',
    '}',
    '',
  ]);
  const pcm = sonifyPcm(notes);
  const expectedSamples = Math.round(
    (sonifyDurationMs(notes) / 1000) * SONIFY_SAMPLE_RATE,
  );
  assert.equal(pcm.length, expectedSamples * 2);
  // 320 + 160 + 220 + 60 = 760 ms.
  assert.equal(sonifyDurationMs(notes), 760);
});

test('sonify PCM is audible but bounded, and starts near silence', () => {
  const notes = sonifyFile([
    'function login(user) {',
    '  const token = authenticate(user);',
    '  if (!token) {',
    '    throw new Error("no token");',
    '  }',
    '  return token;',
    '}',
  ]);
  const pcm = sonifyPcm(notes);
  const view = new DataView(pcm.buffer);
  let max = 0;
  for (let i = 0; i < pcm.length / 2; i++) {
    max = Math.max(max, Math.abs(view.getInt16(i * 2, true)));
  }
  assert.ok(max > 8000, `peak ${max} is too quiet`);
  assert.ok(max <= 17000, `peak ${max} is too loud`);
  assert.ok(Math.abs(view.getInt16(0, true)) < 100, 'first sample should be near zero');
});

test('sonify PCM is deterministic and blank notes are silent', () => {
  const notes = sonifyFile(['function a() {', '', '}']);
  assert.ok(Buffer.from(sonifyPcm(notes)).equals(Buffer.from(sonifyPcm(notes))));
  const pcm = sonifyPcm(notes);
  const view = new DataView(pcm.buffer);
  // The blank line is the second note: 320 ms in, 60 ms of silence.
  const blankStart = Math.round(0.32 * SONIFY_SAMPLE_RATE);
  for (let i = blankStart; i < blankStart + 100; i++) {
    assert.equal(view.getInt16(i * 2, true), 0, `sample ${i} should be silent`);
  }
});

test('SonifySession walks functions forward and back without wrapping', () => {
  const structure = analyzeFile([
    'function a() {',
    '}',
    'function b() {',
    '}',
    'function c() {',
    '}',
  ]);
  const session = new SonifySession(sonifyFile(['x']), structure.functions);
  assert.equal(session.functionCount, 3);
  assert.equal(session.current(), undefined);
  assert.equal(session.nextFunction()?.name, 'a');
  assert.equal(session.nextFunction()?.name, 'b');
  assert.equal(session.nextFunction()?.name, 'c');
  assert.equal(session.nextFunction(), undefined, 'past the end: no wrap');
  assert.equal(session.current()?.name, 'c');
  assert.equal(session.prevFunction()?.name, 'b');
  assert.equal(session.prevFunction()?.name, 'a');
  assert.equal(session.prevFunction(), undefined, 'before the start: no wrap');
  assert.equal(session.current()?.name, 'a');
});

test('SonifySession with no functions has nowhere to go', () => {
  const session = new SonifySession([], []);
  assert.equal(session.nextFunction(), undefined);
  assert.equal(session.prevFunction(), undefined);
});

test('function boundaries are detected for Python, Go, Rust and Java', () => {
  assert.deepEqual(detectFunctionBoundary('def login(user):'), {
    name: 'login',
    kindLabel: 'function',
  });
  assert.deepEqual(detectFunctionBoundary('    async def fetch(self):'), {
    name: 'fetch',
    kindLabel: 'function',
  });
  assert.deepEqual(detectFunctionBoundary('func Login(user string) error {'), {
    name: 'Login',
    kindLabel: 'function',
  });
  assert.deepEqual(
    detectFunctionBoundary('func (s *Service) Login(user string) error {'),
    { name: 'Login', kindLabel: 'method' },
  );
  assert.deepEqual(detectFunctionBoundary('pub async fn fetch_all() -> bool {'), {
    name: 'fetch_all',
    kindLabel: 'function',
  });
  assert.deepEqual(
    detectFunctionBoundary('public boolean login(String user) {'),
    { name: 'login', kindLabel: 'method' },
  );
  assert.deepEqual(
    detectFunctionBoundary('  async fetchAll<T>(): Promise<T[]> {'),
    { name: 'fetchAll', kindLabel: 'method' },
  );
  assert.deepEqual(detectFunctionBoundary('  handleClick = (e) => {'), {
    name: 'handleClick',
    kindLabel: 'method',
  });
  // Calls and control flow are still not boundaries.
  assert.equal(detectFunctionBoundary('  login(user);'), undefined);
  assert.equal(detectFunctionBoundary('  if (login(user)) {'), undefined);
});

test('analyzeFile counts Python functions instead of reporting zero', () => {
  const structure = analyzeFile([
    'def login(user):',
    '    return True',
    '',
    'class Auth:',
    '    def logout(self):',
    '        pass',
  ], 4);
  assert.equal(structure.functionCount, 2);
  assert.equal(structure.classCount, 1);
});

test('indent and pitch guards survive a bad tab size or level', () => {
  assert.equal(indentLevel('    x', 0), 2);
  assert.equal(indentLevel('    x', -2), 2);
  assert.equal(indentLevel('    x', Number.NaN), 2);
  assert.equal(indentToFreqHz(Number.NaN), 220);
});

test('sonify PCM chunks concatenate to the whole walkthrough', async () => {
  const { sonifyPcmChunks } = await import('../sonify');
  const notes = sonifyFile(
    Array.from({ length: 100 }, (_, i) => `const x${i} = ${i};`),
  );
  const chunks = [...sonifyPcmChunks(notes, 1000)];
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) {
    // 1000 ms at 48 kHz 16-bit mono, plus at most one note of slack.
    assert.ok(chunk.length <= (1000 + 320) * 96, `${chunk.length} bytes`);
  }
  const joined = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  assert.ok(joined.equals(Buffer.from(sonifyPcm(notes))));
  assert.deepEqual([...sonifyPcmChunks([])], []);
});
