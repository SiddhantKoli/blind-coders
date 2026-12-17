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

import { parseVoiceCommand } from '../parser';
import {
  clearAllPendingConfirms,
  setPendingConfirm,
} from '../pendingConfirm';

test('parser: list tasks and scripts phrases', () => {
  for (const phrase of [
    'list tasks',
    'show tasks',
    'what tasks do i have',
    'list tasks and scripts',
    'tasks and scripts',
    'what can i run',
    'run task',
    'run a script',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'listTasks' }, phrase);
  }
  // The older scripts-only listing keeps its phrase.
  assert.deepEqual(parseVoiceCommand('list scripts'), {
    type: 'listPackageScripts',
  });
});

test('parser: run a task or script by name', () => {
  assert.deepEqual(parseVoiceCommand('run task lint'), {
    type: 'runNamedTask',
    name: 'lint',
    kind: 'task',
  });
  assert.deepEqual(parseVoiceCommand('run the lint task'), {
    type: 'runNamedTask',
    name: 'lint',
    kind: 'task',
  });
  assert.deepEqual(parseVoiceCommand('run task named compile dash watch'), {
    type: 'runNamedTask',
    name: 'compile dash watch',
    kind: 'task',
  });
  assert.deepEqual(parseVoiceCommand('run script dev'), {
    type: 'runNamedTask',
    name: 'dev',
    kind: 'script',
  });
  assert.deepEqual(parseVoiceCommand('run the dev script'), {
    type: 'runNamedTask',
    name: 'dev',
    kind: 'script',
  });
  assert.deepEqual(parseVoiceCommand('start task bundle'), {
    type: 'runNamedTask',
    name: 'bundle',
    kind: 'task',
  });
  // Neighbours are untouched: plain run/tests/build keep theirs.
  assert.deepEqual(parseVoiceCommand('run'), { type: 'run' });
  assert.deepEqual(parseVoiceCommand('run tests'), { type: 'runTests' });
  assert.deepEqual(parseVoiceCommand('build'), { type: 'build' });
  assert.deepEqual(parseVoiceCommand('run build'), { type: 'build' });
  assert.equal(parseVoiceCommand("don't run task lint").type, 'unknown');
});

test('parser: stop a task, named or the running one', () => {
  assert.deepEqual(parseVoiceCommand('stop task'), { type: 'stopTask' });
  assert.deepEqual(parseVoiceCommand('stop the running task'), {
    type: 'stopTask',
  });
  assert.deepEqual(parseVoiceCommand('stop task build'), {
    type: 'stopTask',
    name: 'build',
  });
  assert.deepEqual(parseVoiceCommand('stop the build task'), {
    type: 'stopTask',
    name: 'build',
  });
  assert.deepEqual(parseVoiceCommand('kill the dev task'), {
    type: 'stopTask',
    name: 'dev',
  });
  // Stop neighbours keep their meanings.
  assert.deepEqual(parseVoiceCommand('stop'), { type: 'stopListening' });
  assert.deepEqual(parseVoiceCommand('stop debugging'), {
    type: 'stopDebugging',
  });
});

test('parser: unknown-task proposal is answered by yes/no', () => {
  clearAllPendingConfirms();
  setPendingConfirm('runTask');
  try {
    assert.deepEqual(parseVoiceCommand('yes'), { type: 'confirmRunTask' });
    assert.deepEqual(parseVoiceCommand('हाँ'), { type: 'confirmRunTask' });
    assert.deepEqual(parseVoiceCommand('run it'), { type: 'confirmRunTask' });
    assert.deepEqual(parseVoiceCommand('no'), { type: 'cancelRunTask' });
    assert.deepEqual(parseVoiceCommand('नहीं'), { type: 'cancelRunTask' });
    assert.deepEqual(parseVoiceCommand('task mat chalao'), {
      type: 'cancelRunTask',
    });
  } finally {
    clearAllPendingConfirms();
  }
  assert.deepEqual(parseVoiceCommand('confirm task'), {
    type: 'confirmRunTask',
  });
  assert.deepEqual(parseVoiceCommand('cancel task run'), {
    type: 'cancelRunTask',
  });
});

test('parser: Hindi and Hinglish task phrases', () => {
  for (const phrase of [
    'टास्क दिखाओ',
    'टास्क की सूची',
    'टास्क और स्क्रिप्ट दिखाओ',
    'task dikhao',
    'tasks dikhao',
    'task aur scripts dikhao',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'listTasks' }, phrase);
  }
  assert.deepEqual(parseVoiceCommand('lint टास्क चलाओ'), {
    type: 'runNamedTask',
    name: 'lint',
    kind: 'task',
  });
  assert.deepEqual(parseVoiceCommand('task chalao lint'), {
    type: 'runNamedTask',
    name: 'lint',
    kind: 'task',
  });
  assert.deepEqual(parseVoiceCommand('dev script chalao'), {
    type: 'runNamedTask',
    name: 'dev',
    kind: 'script',
  });
  assert.deepEqual(parseVoiceCommand('टास्क बंद करो'), { type: 'stopTask' });
  assert.deepEqual(parseVoiceCommand('task band karo'), { type: 'stopTask' });
  assert.deepEqual(parseVoiceCommand('lint task band karo'), {
    type: 'stopTask',
    name: 'lint',
  });
  assert.deepEqual(parseVoiceCommand('बिल्ड बंद करो'), {
    type: 'stopTask',
    name: 'build',
  });
  assert.deepEqual(parseVoiceCommand('build rok do'), {
    type: 'stopTask',
    name: 'build',
  });
  assert.deepEqual(parseVoiceCommand('हाँ टास्क चलाओ'), {
    type: 'confirmRunTask',
  });
  assert.deepEqual(parseVoiceCommand('haan task chalao'), {
    type: 'confirmRunTask',
  });
  // A negation is never a task name.
  assert.equal(parseVoiceCommand('lint task mat chalao').type, 'unknown');
  assert.deepEqual(parseVoiceCommand('task mat chalao'), {
    type: 'cancelRunTask',
  });
});
