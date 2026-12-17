/**
 * Tasks-and-scripts-by-voice pure helpers + parser phrases.
 * Plain node:test, no VS Code host. Run with: npm run test:unit
 * (after `npm run compile`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildScriptCommand,
  formatCandidates,
  formatTaskList,
  isSafeScriptName,
  isTaskConfirmExpired,
  matchTask,
  normalizeSpokenTaskName,
  pickBuildEntry,
  taskNameKey,
  TASK_CONFIRM_TTL_MS,
} from '../taskVoicePure';
import type { TaskEntry } from '../taskVoicePure';

const ENTRIES: TaskEntry[] = [
  { name: 'build', kind: 'task', source: 'npm', group: 'build' },
  { name: 'test', kind: 'task', source: 'npm', group: 'test' },
  { name: 'lint:fix', kind: 'task', source: 'Workspace' },
  { name: 'compile-watch', kind: 'task', source: 'Workspace' },
  { name: 'dev', kind: 'script', command: 'vite' },
  { name: 'preview', kind: 'script', command: 'vite preview' },
];

test('normalizeSpokenTaskName: scaffolding and spoken punctuation', () => {
  assert.equal(normalizeSpokenTaskName('the lint task'), 'lint');
  assert.equal(normalizeSpokenTaskName('dev script'), 'dev');
  assert.equal(normalizeSpokenTaskName('compile dash watch'), 'compile-watch');
  assert.equal(normalizeSpokenTaskName('lint colon fix'), 'lint:fix');
  assert.equal(normalizeSpokenTaskName('  Build  '), 'build');
  assert.equal(normalizeSpokenTaskName('task'), 'task');
});

test('taskNameKey ignores punctuation a transcript cannot carry', () => {
  assert.equal(taskNameKey('build:prod'), 'buildprod');
  assert.equal(taskNameKey('build prod'), 'buildprod');
  assert.equal(taskNameKey('compile-watch'), 'compilewatch');
});

test('matchTask: exact wins, source prefix is optional', () => {
  const entries: TaskEntry[] = [
    { name: 'npm: build', kind: 'task', source: 'npm', group: 'build' },
    ...ENTRIES.slice(1),
  ];
  const byShort = matchTask(entries, 'build');
  assert.equal(byShort.status, 'exact');
  assert.equal(
    byShort.status === 'exact' ? byShort.entry.name : '',
    'npm: build',
  );
  const byFull = matchTask(entries, 'npm build');
  assert.equal(byFull.status, 'exact');
});

test('matchTask: a task beats a same-named script', () => {
  const match = matchTask(
    [...ENTRIES, { name: 'dev', kind: 'task', source: 'npm' }],
    'dev',
  );
  assert.equal(match.status, 'exact');
  assert.equal(match.status === 'exact' ? match.entry.kind : '', 'task');
});

test('matchTask: unique partial matches, several partials do not', () => {
  const unique = matchTask(ENTRIES, 'lint');
  assert.equal(unique.status, 'unique');
  assert.equal(unique.status === 'unique' ? unique.entry.name : '', 'lint:fix');
  const ambiguous = matchTask(
    [
      { name: 'build:prod', kind: 'task' },
      { name: 'build:dev', kind: 'task' },
    ],
    'build',
  );
  assert.equal(ambiguous.status, 'ambiguous');
  assert.equal(
    ambiguous.status === 'ambiguous' ? ambiguous.candidates.length : 0,
    2,
  );
});

test('matchTask: unknown suggests one close name, never a guess', () => {
  const close = matchTask(ENTRIES, 'biuld');
  assert.equal(close.status, 'unknown');
  assert.equal(
    close.status === 'unknown' ? close.suggestion?.name : '',
    'build',
  );
  const far = matchTask(ENTRIES, 'deploy everything now');
  assert.equal(far.status, 'unknown');
  assert.equal(far.status === 'unknown' ? far.suggestion : 'x', undefined);
  assert.deepEqual(matchTask([], 'build'), { status: 'unknown' });
  assert.deepEqual(matchTask(ENTRIES, '   '), { status: 'unknown' });
});

test('matchTask: equally close names suggest nothing', () => {
  const match = matchTask(
    [
      { name: 'lint', kind: 'task' },
      { name: 'line', kind: 'task' },
    ],
    'lin',
  );
  // "lin" is a partial of both, so it is ambiguous before it is
  // ever a suggestion.
  assert.equal(match.status, 'ambiguous');
  const tied = matchTask(
    [
      { name: 'bake', kind: 'task' },
      { name: 'bike', kind: 'task' },
    ],
    'boke',
  );
  assert.equal(tied.status, 'unknown');
  assert.equal(tied.status === 'unknown' ? tied.suggestion : 'x', undefined);
});

test('pickBuildEntry: default, only, named, ambiguous, none', () => {
  const withDefault = pickBuildEntry([
    { name: 'compile', kind: 'task', group: 'build', isDefault: true },
    { name: 'bundle', kind: 'task', group: 'build' },
  ]);
  assert.equal(withDefault.entry?.name, 'compile');
  const only = pickBuildEntry(ENTRIES);
  assert.equal(only.entry?.name, 'build');
  const scriptOnly = pickBuildEntry([
    { name: 'build', kind: 'script', command: 'tsc -p .' },
    { name: 'dev', kind: 'script', command: 'vite' },
  ]);
  assert.equal(scriptOnly.entry?.kind, 'script');
  const ambiguous = pickBuildEntry([
    { name: 'compile', kind: 'task', group: 'build' },
    { name: 'bundle', kind: 'task', group: 'build' },
  ]);
  assert.equal(ambiguous.entry, undefined);
  assert.equal(ambiguous.candidates?.length, 2);
  assert.deepEqual(pickBuildEntry([{ name: 'dev', kind: 'script' }]), {});
  assert.deepEqual(pickBuildEntry([]), {});
});

test('script commands are built only from safe names', () => {
  assert.equal(buildScriptCommand('npm', 'build'), 'npm run build');
  assert.equal(buildScriptCommand('yarn', 'dev'), 'yarn run dev');
  assert.equal(buildScriptCommand('pnpm', 'lint:fix'), 'pnpm run lint:fix');
  for (const bad of [
    'build; rm -rf .',
    'build && evil',
    '$(evil)',
    '-g',
    '../evil',
    'a..b',
    '',
    'has space',
  ]) {
    assert.equal(isSafeScriptName(bad), false, bad);
    assert.equal(buildScriptCommand('npm', bad), undefined, bad);
  }
});

test('formatTaskList: counts, running, groups, caps, empty', () => {
  const spoken = formatTaskList(
    [
      { name: 'build', kind: 'task', group: 'build', running: true },
      { name: 'test', kind: 'task', group: 'test' },
    ],
    [{ name: 'dev', kind: 'script', command: 'vite' }],
  );
  assert.match(spoken, /2 tasks: build \(running now, build group\)/);
  assert.match(spoken, /1 script: dev \(runs vite\)/);
  assert.match(spoken, /Say "run task"/);
  const many = formatTaskList(
    Array.from({ length: 14 }, (_, i) => ({
      name: `task${i}`,
      kind: 'task' as const,
    })),
    [],
  );
  assert.match(many, /14 tasks:/);
  assert.match(many, /and 4 more/);
  assert.match(formatTaskList([], []), /No tasks or scripts are defined/);
  assert.match(
    formatTaskList([], [{ name: 'dev', kind: 'script', command: 'vite' }]),
    /No VS Code tasks are defined\. 1 script:/,
  );
});

test('formatCandidates caps the spoken list', () => {
  assert.equal(
    formatCandidates([
      { name: 'build:prod', kind: 'task' },
      { name: 'build:dev', kind: 'task' },
    ]),
    'build:prod, build:dev',
  );
});

test('task confirm proposals expire', () => {
  assert.equal(isTaskConfirmExpired(1_000, 1_000 + TASK_CONFIRM_TTL_MS), false);
  assert.equal(
    isTaskConfirmExpired(1_000, 1_000 + TASK_CONFIRM_TTL_MS + 1),
    true,
  );
});
