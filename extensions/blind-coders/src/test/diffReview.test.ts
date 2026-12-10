/**
  * Diff-review parser unit tests — plain node:test, no VS Code host.
  * The reverse-apply test uses a real temporary git repo (local `git`
  * only, no network) to prove a rebuilt single-hunk patch actually
  * reverts exactly that hunk.
  * Run with: npm run test:unit   (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  parseDiff,
  formatHunk,
  formatDiffSummary,
  buildHunkPatch,
} from '../diffReview';

const SAMPLE_DIFF = [
  'diff --git a/src/auth.ts b/src/auth.ts',
  'index 1111111..2222222 100644',
  '--- a/src/auth.ts',
  '+++ b/src/auth.ts',
  '@@ -10,6 +10,7 @@ function login(user) {',
  '   const token = authenticate(user);',
  '   if (!token) {',
  '-    throw new Error("bad login");',
  '+    log("bad login");',
  '+    return null;',
  '   }',
  '   return token;',
  ' }',
  'diff --git a/src/index.ts b/src/index.ts',
  'index 3333333..4444444 100644',
  '--- a/src/index.ts',
  '+++ b/src/index.ts',
  '@@ -1,2 +1,2 @@',
  ' import { login } from "./auth";',
  '-login("siddhant");',
  '+login("sid");',
  '',
].join('\n');

test('parseDiff splits a two-file diff into hunks with counts', () => {
  const hunks = parseDiff(SAMPLE_DIFF);
  assert.equal(hunks.length, 2);
  assert.equal(hunks[0].file, 'src/auth.ts');
  assert.equal(hunks[0].oldStart, 10);
  assert.equal(hunks[0].oldCount, 6);
  assert.equal(hunks[0].newStart, 10);
  assert.equal(hunks[0].newCount, 7);
  assert.equal(hunks[1].file, 'src/index.ts');
  assert.equal(hunks[1].oldStart, 1);
  assert.equal(hunks[1].oldCount, 2);
  assert.equal(hunks[1].newCount, 2);
});

test('formatHunk speaks file, range, counts and changed lines', () => {
  const hunks = parseDiff(SAMPLE_DIFF);
  const spoken = formatHunk(hunks[0], 0, 2);
  assert.match(spoken, /Change 1 of 2, file auth\.ts/);
  assert.match(spoken, /old lines 10 to 15/);
  assert.match(spoken, /Added 2, removed 1/);
  assert.match(spoken, /Removed: +throw new Error\("bad login"\)/);
  assert.match(spoken, /Added: +log\("bad login"\);; +return null/);
});

test('formatDiffSummary counts hunks and files', () => {
  assert.equal(formatDiffSummary(parseDiff(SAMPLE_DIFF)), '2 changes across 2 files.');
  assert.equal(formatDiffSummary([]), 'No changes.');
});

test('parseDiff ignores the trailing newline after the last hunk', () => {
  const hunks = parseDiff(SAMPLE_DIFF);
  // The second hunk is 1 context + 1 deleted + 1 added line; a swallowed
  // trailing blank line would add a bogus 4th body line and break a
  // reverse apply.
  assert.equal(hunks[1].lines.length, 3);
});

test('a rebuilt single-hunk patch reverts exactly that hunk', () => {
  const dir = mkdtempSync(join(tmpdir(), 'blind-coders-diff-'));
  try {
    const git = (args: string[], input?: string): string =>
      execFileSync('git', args, {
        cwd: dir,
        input,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    git(['init', '-q']);
    git(['config', 'user.email', 'test@example.com']);
    git(['config', 'user.name', 'Test']);
    const original = [
      'import { login } from "./auth";',
      'login("siddhant");',
      '',
    ].join('\n');
    writeFileSync(join(dir, 'index.ts'), original);
    git(['add', '.']);
    git(['commit', '-qm', 'base']);
    writeFileSync(
      join(dir, 'index.ts'),
      original.replace('login("siddhant");', 'login("sid");'),
    );
    const diff = git(['diff', 'HEAD', '--no-color']);
    const hunks = parseDiff(diff);
    assert.equal(hunks.length, 1);
    assert.equal(hunks[0].file, 'index.ts');
    git(['apply', '--reverse', '-'], buildHunkPatch(hunks[0]));
    assert.equal(readFileSync(join(dir, 'index.ts'), 'utf8'), original);
    assert.equal(git(['diff', '--quiet', 'HEAD']), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
