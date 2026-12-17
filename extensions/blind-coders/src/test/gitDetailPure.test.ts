/**
 * Git spoken-detail unit tests — plain node:test, no VS Code host.
 * The integration test builds a real temporary git repo (local `git`
 * only, no network) and feeds its actual porcelain/numstat/log/ref/
 * stash output through the parsers, so format drift fails here.
 * Run with: npm run test:unit (after `npm run compile`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  parsePorcelainV2,
  formatStatusDetail,
  dirtyCount,
  parseNumstat,
  formatDiffSummaryPerFile,
  parseCommitLog,
  clampCommitCount,
  formatLastCommits,
  parseBranchList,
  formatBranchList,
  parseStashList,
  formatStashList,
  speakableGitText,
} from '../gitDetailPure';

const HASH = 'a'.repeat(40);

test('parsePorcelainV2 reads branch, upstream distance and groups', () => {
  const out = [
    '# branch.oid ' + HASH,
    '# branch.head feature-x',
    '# branch.upstream origin/feature-x',
    '# branch.ab +2 -1',
    `1 M. N... 100644 100644 100644 ${HASH} ${HASH} staged.ts`,
    `1 .M N... 100644 100644 100644 ${HASH} ${HASH} src/my file.ts`,
    `1 MM N... 100644 100644 100644 ${HASH} ${HASH} both.ts`,
    `2 R. N... 100644 100644 100644 ${HASH} ${HASH} R100 new name.ts`,
    'old name.ts',
    'u UU N... 100644 100644 100644 100644 ' +
      `${HASH} ${HASH} ${HASH} clash.ts`,
    '? notes.txt',
    '! ignored.log',
    '',
  ].join('\0');
  const detail = parsePorcelainV2(out);
  assert.equal(detail.branch, 'feature-x');
  assert.equal(detail.upstream, 'origin/feature-x');
  assert.equal(detail.ahead, 2);
  assert.equal(detail.behind, 1);
  assert.equal(detail.entries.length, 6); // ignored file excluded
  assert.equal(dirtyCount(detail), 6);
  const renamed = detail.entries.find((e) => e.path === 'new name.ts');
  assert.equal(renamed?.origPath, 'old name.ts');
  const spoken = formatStatusDetail(detail);
  assert.match(spoken, /On branch feature-x/);
  assert.match(spoken, /2 commits ahead of origin\/feature-x/);
  assert.match(spoken, /1 commit behind/);
  assert.match(spoken, /Staged: 3 files/);
  assert.match(spoken, /Unstaged: 2 files/);
  assert.match(spoken, /both\.ts/);
  assert.match(spoken, /old name\.ts to new name\.ts \(renamed\)/);
  assert.match(spoken, /Untracked: 1 file: notes\.txt/);
  assert.match(spoken, /Conflicted: 1 file: clash\.ts/);
});

test('formatStatusDetail speaks clean, detached and capped groups', () => {
  const clean = parsePorcelainV2(
    ['# branch.head main', '# branch.upstream origin/main', '# branch.ab +0 -0', ''].join('\0'),
  );
  assert.match(formatStatusDetail(clean), /up to date with origin\/main/);
  assert.match(formatStatusDetail(clean), /Working tree clean/);
  const detached = parsePorcelainV2('# branch.head (detached from)\0');
  assert.equal(detached.detached, true);
  assert.match(formatStatusDetail(detached), /Detached HEAD/);
  const many = parsePorcelainV2(
    ['# branch.head main', ...Array.from({ length: 8 }, (_, i) => `? f${i}.txt`), ''].join('\0'),
  );
  assert.match(formatStatusDetail(many), /Untracked: 8 files: f0\.txt.*and 3 more/);
  // Malformed lines are skipped, never guessed.
  assert.equal(parsePorcelainV2('garbage\0 1 ZZ x\0').entries.length, 0);
});

test('parseNumstat handles binary, rename and spaces; summary sorts by size', () => {
  const out = [
    '1\t0\tsmall.ts',
    '-\t-\tlogo.png',
    '10\t3\t',
    'old.ts',
    'new.ts',
    '2\t2\tsrc/my file.ts',
    '',
  ].join('\0');
  const files = parseNumstat(out);
  assert.equal(files.length, 4);
  assert.equal(files[1].added, undefined);
  assert.equal(files[2].origPath, 'old.ts');
  assert.equal(files[2].path, 'new.ts');
  const spoken = formatDiffSummaryPerFile(files, 2);
  assert.match(spoken, /Diff against HEAD: 4 files, including 1 binary file/);
  assert.match(spoken, /plus 13 lines, minus 5 lines/);
  assert.ok(spoken.indexOf('old.ts to new.ts') < spoken.indexOf('small.ts'));
  assert.match(spoken, /logo\.png, binary/);
  assert.match(spoken, /2 untracked files are not in this diff/);
  assert.match(formatDiffSummaryPerFile([], 1), /No tracked changes/);
  assert.match(formatDiffSummaryPerFile([]), /No tracked changes against HEAD\.$/);
});

test('commit log parsing redacts secrets and clamps the count', () => {
  const out =
    `abc1234\x1ffix https://user:hunter2@example.com/repo and ghp_${'x'.repeat(24)}\x1fSid\x1f2 hours ago\x1e\n` +
    'def5678\x1fsecond\x1fSid\x1f3 hours ago\x1e\n' +
    'not-a-record\x1e';
  const commits = parseCommitLog(out);
  assert.equal(commits.length, 2);
  assert.doesNotMatch(commits[0].subject, /hunter2|ghp_/);
  assert.match(formatLastCommits(commits), /Last 2 commits: 1\. fix/);
  assert.match(formatLastCommits([]), /No commits yet/);
  assert.equal(clampCommitCount(undefined), 5);
  assert.equal(clampCommitCount(0), 1);
  assert.equal(clampCommitCount(99), 10);
  assert.equal(clampCommitCount(3.9), 3);
  assert.equal(speakableGitText('a'.repeat(200)).length, 120);
});

test('branch list marks current and tracking; stash list is read-only', () => {
  const branches = parseBranchList(
    'main\t*\torigin/main\t[ahead 2, behind 1]\nfeature-x\t\t\t\nold\t\torigin/old\t[gone]\n',
  );
  assert.equal(branches.length, 3);
  assert.equal(branches[0].current, true);
  const spoken = formatBranchList(branches);
  assert.match(spoken, /3 local branches, you are on main/);
  assert.match(spoken, /main, current, tracks origin\/main, ahead 2, behind 1/);
  assert.match(formatBranchList([]), /No local branches/);
  const stashes = parseStashList(
    'stash@{0}\x1fOn main: wip login\x1f5 minutes ago\nstash@{1}\x1fWIP on main: abc1234 fix\x1f2 days ago\njunk line\n',
  );
  assert.equal(stashes.length, 2);
  assert.match(formatStashList(stashes), /2 stashes: 1\. stash@\{0\}, On main: wip login/);
  assert.match(formatStashList(stashes), /will not apply, pop or drop/);
  assert.match(formatStashList([]), /No stashes/);
});

test('integration: real git output parses end to end', () => {
  const dir = mkdtempSync(join(tmpdir(), 'blind-coders-git-detail-'));
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
  try {
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'probe@example.com');
    git('config', 'user.name', 'Probe');
    writeFileSync(join(dir, 'a.txt'), 'one\n');
    writeFileSync(join(dir, 'b file.txt'), 'two\n');
    git('add', '.');
    git('commit', '-qm', 'first commit');
    git('branch', 'feature-x');
    writeFileSync(join(dir, 'a.txt'), 'one\nchanged\n');
    git('mv', 'b file.txt', 'c file.txt');
    writeFileSync(join(dir, 'untracked.txt'), 'new\n');
    writeFileSync(join(dir, 'staged.txt'), 'staged\n');
    git('add', 'staged.txt');

    const detail = parsePorcelainV2(
      git('status', '--porcelain=v2', '--branch', '-z'),
    );
    assert.equal(detail.branch, 'main');
    assert.match(formatStatusDetail(detail), /Staged:/);
    assert.match(formatStatusDetail(detail), /b file\.txt to c file\.txt/);
    assert.match(formatStatusDetail(detail), /Untracked: 1 file: untracked\.txt/);

    const files = parseNumstat(git('diff', 'HEAD', '--numstat', '-z'));
    assert.ok(files.some((f) => f.path === 'c file.txt' && f.origPath === 'b file.txt'));
    assert.match(formatDiffSummaryPerFile(files, 1), /a\.txt, plus 1, minus 0/);

    const commits = parseCommitLog(
      git('log', '-n', '5', '--format=%h%x1f%s%x1f%an%x1f%ar%x1e'),
    );
    assert.equal(commits[0].subject, 'first commit');

    const branches = parseBranchList(
      git(
        'for-each-ref',
        '--format=%(refname:short)%09%(HEAD)%09%(upstream:short)%09%(upstream:track)',
        'refs/heads/',
      ),
    );
    assert.deepEqual(
      branches.map((b) => [b.name, b.current]),
      [
        ['feature-x', false],
        ['main', true],
      ],
    );

    git('stash', 'push', '-qm', 'wip probe', '--include-untracked');
    const stashes = parseStashList(
      git('stash', 'list', '--format=%gd%x1f%gs%x1f%ar'),
    );
    assert.equal(stashes.length, 1);
    assert.match(stashes[0].message, /wip probe/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
