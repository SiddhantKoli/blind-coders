/**
  * Macro unit tests — plain node:test, no VS Code host, no API key, no mic.
  * Run with: npm run test:unit   (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_MACRO_STEPS,
  TeachSession,
  describeMacro,
  findMacro,
  findMacroCollision,
  listAvailableActions,
  matchMacro,
  normalizeActionArgs,
  parseSpokenAction,
  parseSpokenActions,
  validateMacro,
  validateMacroAction,
} from '../macros';
import type { Macro } from '../macros';

const SHIP_IT: Macro = {
  phrase: 'ship it',
  actions: [
    { command: 'blindCoders.gitCommit', args: { message: 'tidy up' } },
    { command: 'blindCoders.gitPush' },
  ],
};

test('validateMacro accepts a good macro and shorthand string args', () => {
  assert.deepEqual(validateMacro(SHIP_IT), { ok: true });
  assert.deepEqual(
    validateMacro({
      phrase: 'ship it',
      actions: [{ command: 'blindCoders.gitCommit', args: 'tidy up' }],
    }),
    { ok: true },
  );
  assert.deepEqual(
    validateMacro({
      phrase: 'open my notes',
      actions: [{ command: 'blindCoders.openFile', args: { name: 'notes.md' } }],
    }),
    { ok: true },
  );
});

test('validateMacro refuses unknown commands, bad args and too many steps', () => {
  assert.equal(
    validateMacro({
      phrase: 'ship it',
      actions: [{ command: 'workbench.action.terminal.sendSequence', args: { text: 'rm -rf /' } }],
    }).ok,
    true,
    'sendSequence is on the allowlist with fixed text',
  );
  const unknown = validateMacro({
    phrase: 'ship it',
    actions: [{ command: 'workbench.action.terminal.kill' }],
  });
  assert.equal(unknown.ok, false);
  assert.match((unknown as { error: string }).error, /not a command a macro can run/);

  const noMessage = validateMacro({
    phrase: 'ship it',
    actions: [{ command: 'blindCoders.gitCommit' }],
  });
  assert.equal(noMessage.ok, false);
  assert.match((noMessage as { error: string }).error, /needs a message/);

  const emptyMessage = validateMacro({
    phrase: 'ship it',
    actions: [{ command: 'blindCoders.gitCommit', args: { message: '  ' } }],
  });
  assert.equal(emptyMessage.ok, false);

  const extraArg = validateMacro({
    phrase: 'ship it',
    actions: [{ command: 'blindCoders.gitPush', args: { force: true } }],
  });
  assert.equal(extraArg.ok, false);
  assert.match((extraArg as { error: string }).error, /takes no arguments/);

  const tooLong = validateMacro({
    phrase: 'ship it',
    actions: Array.from({ length: MAX_MACRO_STEPS + 1 }, () => ({
      command: 'blindCoders.gitPush',
    })),
  });
  assert.equal(tooLong.ok, false);
  assert.match((tooLong as { error: string }).error, /at most 10 steps/);

  const emptyPhrase = validateMacro({
    phrase: '   ',
    actions: [{ command: 'blindCoders.gitPush' }],
  });
  assert.equal(emptyPhrase.ok, false);

  const noSteps = validateMacro({ phrase: 'ship it', actions: [] });
  assert.equal(noSteps.ok, false);
});

test('validateMacroAction rejects non-objects and non-string commands', () => {
  assert.equal(validateMacroAction('push').ok, false);
  assert.equal(validateMacroAction({ command: 42 }).ok, false);
  assert.equal(validateMacroAction(null).ok, false);
});

test('normalizeActionArgs handles shorthand, objects and rejects junk', () => {
  assert.deepEqual(
    normalizeActionArgs('blindCoders.gitCommit', 'fix bug'),
    { message: 'fix bug' },
  );
  assert.deepEqual(normalizeActionArgs('blindCoders.gitPush', undefined), {});
  assert.equal(normalizeActionArgs('blindCoders.gitPush', 'extra'), undefined);
  assert.equal(normalizeActionArgs('nope', undefined), undefined);
  assert.equal(
    normalizeActionArgs('blindCoders.gitCommit', ['x'] as unknown as Record<string, unknown>),
    undefined,
  );
});

test('findMacroCollision refuses phrases that already mean something', () => {
  assert.equal(findMacroCollision('ship it'), undefined);
  assert.equal(findMacroCollision('show my doodles'), undefined);
  // "open my notes" already means openFile — it cannot be taught.
  assert.ok(findMacroCollision('open my notes'));
  const save = findMacroCollision('save');
  assert.ok(save);
  assert.match(save, /already means/);
  assert.ok(findMacroCollision('open file auth'));
  assert.ok(findMacroCollision('run tests'));
  assert.ok(findMacroCollision('teach me a command'));
  assert.ok(findMacroCollision('what are my commands'));
  assert.ok(findMacroCollision(''));
});

test('matchMacro matches normalized phrases only', () => {
  const macros = [SHIP_IT];
  assert.deepEqual(matchMacro('Ship it.', macros), SHIP_IT);
  assert.deepEqual(matchMacro('please ship it', macros), SHIP_IT);
  assert.equal(matchMacro('ship', macros), undefined);
  assert.equal(matchMacro('ship it now', macros), undefined);
  assert.deepEqual(findMacro('SHIP IT', macros), SHIP_IT);
});

test('describeMacro reads a macro back in words', () => {
  assert.equal(
    describeMacro(SHIP_IT),
    'commit with message "tidy up" then push',
  );
  assert.equal(
    describeMacro({
      phrase: 'open my notes',
      actions: [{ command: 'blindCoders.openFile', args: { name: 'notes.md' } }],
    }),
    'open notes.md',
  );
});

test('parseSpokenAction understands steps and asks for missing detail', () => {
  assert.deepEqual(parseSpokenAction('push'), {
    kind: 'action',
    action: { command: 'blindCoders.gitPush' },
  });
  assert.deepEqual(parseSpokenAction('commit with message fix bug'), {
    kind: 'action',
    action: {
      command: 'blindCoders.gitCommit',
      args: { message: 'fix bug' },
    },
  });
  assert.deepEqual(parseSpokenAction('commit fix bug'), {
    kind: 'action',
    action: {
      command: 'blindCoders.gitCommit',
      args: { message: 'fix bug' },
    },
  });
  assert.deepEqual(parseSpokenAction('open file notes.md'), {
    kind: 'action',
    action: {
      command: 'blindCoders.openFile',
      args: { name: 'notes.md' },
    },
  });
  // "open terminal" is a terminal step, not "open file terminal".
  assert.deepEqual(parseSpokenAction('open terminal'), {
    kind: 'action',
    action: { command: 'workbench.action.terminal.toggleTerminal' },
  });
  assert.deepEqual(parseSpokenAction('switch to branch main'), {
    kind: 'action',
    action: {
      command: 'blindCoders.gitCheckout',
      args: { branch: 'main' },
    },
  });
  assert.deepEqual(parseSpokenAction('send npm test to terminal'), {
    kind: 'action',
    action: {
      command: 'workbench.action.terminal.sendSequence',
      args: { text: 'npm test' },
    },
  });
  const commit = parseSpokenAction('commit');
  assert.equal(commit.kind, 'needsArg');
  if (commit.kind === 'needsArg') {
    assert.equal(commit.command, 'blindCoders.gitCommit');
    assert.equal(commit.argKey, 'message');
  }
  assert.deepEqual(parseSpokenAction('do a backflip'), { kind: 'unknown' });
});

test('parseSpokenActions splits on then/and and reports bad steps', () => {
  const parsed = parseSpokenActions('commit with message tidy up then push');
  assert.deepEqual(parsed, {
    actions: [
      { command: 'blindCoders.gitCommit', args: { message: 'tidy up' } },
      { command: 'blindCoders.gitPush' },
    ],
  });
  assert.deepEqual(
    parseSpokenActions('run tests and build'),
    {
      actions: [
        { command: 'blindCoders.runTests' },
        { command: 'blindCoders.build' },
      ],
    },
  );
  const bad = parseSpokenActions('push then do a backflip');
  assert.ok('error' in bad);
  assert.match((bad as { error: string }).error, /do a backflip/);
  const vague = parseSpokenActions('commit then push');
  assert.ok('error' in vague);
  assert.match((vague as { error: string }).error, /needs more detail/);
});

test('listAvailableActions names real steps', () => {
  const list = listAvailableActions();
  assert.match(list, /commit/);
  assert.match(list, /push/);
  assert.match(list, /run tests/);
  assert.match(list, /open file/);
});

function makeTeachHarness() {
  const spoken: string[] = [];
  const saved: Macro[] = [];
  const session = new TeachSession({
    speak: async (text) => {
      spoken.push(text);
    },
    getMacros: () => saved,
    saveMacro: async (macro) => {
      saved.push(macro);
    },
  });
  return { spoken, saved, session };
}

test('TeachSession guides phrase, steps and save, reading it back', async () => {
  const { spoken, saved, session } = makeTeachHarness();
  await session.start();
  assert.equal(session.active, true);
  assert.match(spoken.at(-1)!, /What phrase/);

  await session.handle('ship it');
  assert.match(spoken.at(-1)!, /When you say "ship it"/);

  await session.handle('commit');
  assert.match(spoken.at(-1)!, /What commit message/);
  await session.handle('Tidy up the login flow.');
  assert.match(spoken.at(-1)!, /Added committing Tidy up the login flow/);

  await session.handle('push');
  assert.match(spoken.at(-1)!, /Added pushing/);

  await session.handle('done');
  assert.equal(session.active, false);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].phrase, 'ship it');
  assert.deepEqual(saved[0].actions, [
    { command: 'blindCoders.gitCommit', args: { message: 'Tidy up the login flow' } },
    { command: 'blindCoders.gitPush' },
  ]);
  assert.match(spoken.at(-1)!, /Saved\. When you say "ship it", I will commit with message/);
});

test('TeachSession refuses a colliding phrase and an unknown step', async () => {
  const { spoken, saved, session } = makeTeachHarness();
  await session.start();
  await session.handle('save');
  assert.match(spoken.at(-1)!, /already means/);
  assert.equal(session.active, true);

  await session.handle('ship it');
  await session.handle('do a backflip');
  assert.match(spoken.at(-1)!, /don't know a step/);
  await session.handle('list actions');
  assert.match(spoken.at(-1)!, /I know these steps: commit, push/);

  await session.handle('cancel');
  assert.equal(session.active, false);
  assert.match(spoken.at(-1)!, /Cancelled/);
  assert.equal(saved.length, 0);
});

test('TeachSession refuses a duplicate phrase and an empty done', async () => {
  const { spoken, saved, session } = makeTeachHarness();
  saved.push(SHIP_IT);
  await session.start();
  await session.handle('ship it');
  assert.match(spoken.at(-1)!, /already have a command called/);
  await session.handle('wrap up');
  await session.handle('done');
  assert.match(spoken.at(-1)!, /No steps yet/);
  await session.handle('save');
  await session.handle('done');
  assert.equal(saved.length, 2);
  assert.equal(saved[1].phrase, 'wrap up');
});

test('validateMacro refuses Object.prototype keys as commands', () => {
  for (const command of ['constructor', 'toString', 'hasOwnProperty', '__proto__', 'valueOf']) {
    assert.equal(validateMacroAction({ command }).ok, false, command);
    assert.equal(
      validateMacro({ phrase: 'ship it', actions: [{ command }] }).ok,
      false,
      command,
    );
    assert.equal(normalizeActionArgs(command, undefined), undefined, command);
  }
});

test('validateMacro refuses an over-long phrase', () => {
  assert.equal(
    validateMacro({
      phrase: 'x'.repeat(121),
      actions: [{ command: 'blindCoders.gitPush' }],
    }).ok,
    false,
  );
});

test('TeachSession caps steps before asking for an argument', async () => {
  const spoken: string[] = [];
  const session = new TeachSession({
    speak: async (t) => { spoken.push(t); },
    getMacros: () => [],
    saveMacro: async () => undefined,
  });
  await session.start();
  await session.handle('ship it');
  for (let i = 0; i < MAX_MACRO_STEPS; i++) {
    await session.handle('push');
  }
  await session.handle('commit');
  assert.match(spoken[spoken.length - 1], /already 10 steps/);
  // The pending-argument prompt never opened, so "done" still saves.
  await session.handle('done');
  assert.equal(session.active, false);
});

test('TeachSession rejects an over-long pending argument without losing steps', async () => {
  const spoken: string[] = [];
  let saved: Macro | undefined;
  const session = new TeachSession({
    speak: async (t) => { spoken.push(t); },
    getMacros: () => [],
    saveMacro: async (m) => { saved = m; },
  });
  await session.start();
  await session.handle('ship it');
  await session.handle('commit');
  await session.handle('x'.repeat(501));
  assert.match(spoken[spoken.length - 1], /too long/);
  await session.handle('tidy up');
  await session.handle('done');
  assert.deepEqual(saved?.actions, [
    { command: 'blindCoders.gitCommit', args: { message: 'tidy up' } },
  ]);
});
