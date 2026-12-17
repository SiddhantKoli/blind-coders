/**
 * Session recap / undo history unit tests — plain node:test, no VS Code
 * host. The tracker is pure (callers in commands.ts / extension.ts /
 * git.ts feed it), so every spoken format is pinned here.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SessionTracker,
  commandLabel,
  formatSessionRecap,
  formatUndoHistory,
  sessionTracker,
} from '../sessionRecap';

const T0 = 1_700_000_000_000;

test('empty session recap is short and honest, not a list of zeroes', () => {
  const tracker = new SessionTracker(T0);
  const spoken = formatSessionRecap(tracker.snapshot(), T0 + 5_000);
  assert.match(spoken, /nothing yet this session/);
  assert.doesNotMatch(spoken, /0 commands/);
});

test('recap speaks commands, edited and saved files, tests and commits', () => {
  const tracker = new SessionTracker(T0);
  tracker.recordCommand('open file auth');
  tracker.recordCommand('save');
  tracker.recordCommand('run tests');
  tracker.recordFileEdited('auth.ts', T0 + 1_000);
  tracker.recordFileEdited('index.ts', T0 + 2_000);
  tracker.recordFileSaved('auth.ts');
  tracker.recordTestRun();
  tracker.recordTestRun();
  tracker.recordCommit('fix login');
  const spoken = formatSessionRecap(tracker.snapshot(), T0 + 25 * 60_000);
  assert.match(spoken, /Session recap, 25 minutes in\./);
  assert.match(spoken, /ran 3 commands; the last few were open file auth, save, and run tests/);
  assert.match(spoken, /edited 2 files: auth\.ts, and index\.ts/);
  assert.match(spoken, /Saved auth\.ts\./);
  assert.match(spoken, /started tests 2 times/);
  assert.match(spoken, /made 1 commit: "fix login"/);
});

test('recap caps long lists and counts the rest', () => {
  const tracker = new SessionTracker(T0);
  for (let i = 1; i <= 8; i += 1) {
    tracker.recordFileEdited(`file${i}.ts`, T0 + i * 60_000);
  }
  const spoken = formatSessionRecap(tracker.snapshot(), T0 + 10 * 60_000);
  assert.match(spoken, /edited 8 files: file1\.ts, file2\.ts, file3\.ts, file4\.ts, file5\.ts, and 3 more/);
});

test('typing bursts coalesce: one file, one edit, until a pause', () => {
  const tracker = new SessionTracker(T0);
  tracker.recordFileEdited('auth.ts', T0);
  tracker.recordFileEdited('auth.ts', T0 + 1_000);
  tracker.recordFileEdited('auth.ts', T0 + 5_000);
  assert.equal(tracker.snapshot().editCount, 1);
  assert.deepEqual(tracker.snapshot().editedFiles, ['auth.ts']);
  // After a pause, or in another file, it is a new burst.
  tracker.recordFileEdited('auth.ts', T0 + 60_000);
  tracker.recordFileEdited('index.ts', T0 + 61_000);
  assert.equal(tracker.snapshot().editCount, 3);
});

test('last announcement skips prompts and consecutive duplicates', () => {
  const tracker = new SessionTracker(T0);
  assert.equal(tracker.lastAnnouncement(), undefined);
  tracker.recordAnnouncement('Listening. Say a command.');
  assert.equal(tracker.lastAnnouncement(), undefined);
  tracker.recordAnnouncement('Saved auth.ts.');
  tracker.recordAnnouncement('Saved auth.ts.');
  assert.equal(tracker.lastAnnouncement(), 'Saved auth.ts.');
  tracker.recordAnnouncement('  ');
  assert.equal(tracker.lastAnnouncement(), 'Saved auth.ts.');
  tracker.recordAnnouncement('No problems in this file.');
  assert.equal(tracker.lastAnnouncement(), 'No problems in this file.');
});

test('undo history speaks most recent first, and hints when empty', () => {
  const tracker = new SessionTracker(T0);
  tracker.recordFileEdited('auth.ts', T0);
  assert.match(
    formatUndoHistory(tracker.snapshot()),
    /No undo or redo yet this session.*Recent edits were in auth\.ts/,
  );
  tracker.recordUndoRedo('undo', 'auth.ts', 'line 4: return token;', T0 + 1_000);
  tracker.recordUndoRedo('redo', 'auth.ts', 'line 4: return token;', T0 + 2_000);
  const spoken = formatUndoHistory(tracker.snapshot());
  assert.match(
    spoken,
    /most recent first: redid a change in auth\.ts, line 4: return token;; undid a change in auth\.ts/,
  );
  // The recap counts them too.
  assert.match(
    formatSessionRecap(tracker.snapshot(), T0 + 60_000),
    /You undid 1 change and redid 1 change\. Say undo history/,
  );
});

test('command labels are friendly and carry the useful argument', () => {
  assert.equal(commandLabel({ type: 'openFile', name: 'auth' }), 'open file auth');
  assert.equal(commandLabel({ type: 'goToLine', line: 42 }), 'go to line 42');
  assert.equal(commandLabel({ type: 'readSelection' }), 'read selection');
  assert.equal(commandLabel({ type: 'runTests' }), 'run tests');
  assert.equal(commandLabel({ type: 'undoEdit' }), 'undo');
  assert.equal(
    commandLabel({ type: 'gitCommit', message: 'fix login' }),
    'commit "fix login"',
  );
});

test('reset starts a fresh session; singleton is the shared tracker', () => {
  const tracker = new SessionTracker(T0);
  tracker.recordCommand('save');
  tracker.recordAnnouncement('Saved auth.ts.');
  tracker.reset(T0 + 100_000);
  const snap = tracker.snapshot();
  assert.equal(snap.commandCount, 0);
  assert.equal(snap.lastAnnouncement, undefined);
  assert.equal(snap.startedAt, T0 + 100_000);
  sessionTracker.reset(T0);
  sessionTracker.recordCommand('save');
  assert.equal(sessionTracker.snapshot().commandCount, 1);
  sessionTracker.reset(T0);
});
