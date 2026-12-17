/**
 * Capability-aware workflow planner tests — goal matching
 * in English, Hinglish and Devanagari Hindi, unknown-goal
 * honesty, capability fallbacks (no git, no tests, no
 * AI), destructive-step flagging, negations refused,
 * neighbours (app builder, pair programmer) not hijacked,
 * help caps, and the critical invariant: every voice
 * phrase named in every plan step, and every fallback
 * phrase, parses through the real parser to a
 * non-unknown intent. Plain node:test; the workspace
 * probe wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORKFLOWS,
  formatCapabilities,
  formatUnknownGoal,
  formatWorkflowList,
  formatWorkflowPlan,
  matchWorkflow,
  resolvePlan,
} from '../workflowPlanPure';
import type { Capabilities } from '../workflowPlanPure';
import { parseVoiceCommand } from '../parser';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';

const ALL_PRESENT: Capabilities = {
  git: 'present',
  tests: 'present',
  ai: 'present',
  terminal: 'present',
  readme: 'present',
  build: 'present',
};

const NOTHING: Capabilities = {
  git: 'missing',
  tests: 'missing',
  ai: 'missing',
  terminal: 'unknown',
  readme: 'missing',
  build: 'missing',
};

test('catalogue: at least six workflows, each with ordered steps', () => {
  assert.ok(WORKFLOWS.length >= 6);
  const ids = WORKFLOWS.map((w) => w.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const workflow of WORKFLOWS) {
    assert.ok(workflow.steps.length >= 4, workflow.id);
    assert.ok(workflow.keywords.length >= 3, workflow.id);
  }
});

test('CRITICAL: every step phrase and fallback phrase parses', () => {
  for (const workflow of WORKFLOWS) {
    for (const step of workflow.steps) {
      for (const phrase of [step.phrase, step.fallbackPhrase]) {
        if (!phrase) {
          continue;
        }
        const intent = parseVoiceCommand(phrase);
        assert.notEqual(
          intent.type,
          'unknown',
          `${workflow.id}: "${phrase}" must parse to a real intent`,
        );
        // A plan step must never itself be a plan request.
        assert.notEqual(intent.type, 'workflowPlan', phrase);
      }
    }
  }
});

test('goal matching: english goals', () => {
  assert.equal(matchWorkflow('fix this error')?.id, 'debug-error');
  assert.equal(
    matchWorkflow('fix a failing test')?.id,
    'fix-failing-test',
  );
  assert.equal(
    matchWorkflow('understand this codebase')?.id,
    'understand-codebase',
  );
  assert.equal(matchWorkflow('add a feature')?.id, 'add-feature');
  assert.equal(
    matchWorkflow('review before committing')?.id,
    'review-before-commit',
  );
  assert.equal(matchWorkflow('ship a release')?.id, 'ship-release');
  assert.equal(matchWorkflow('debug this error')?.id, 'debug-error');
});

test('goal matching: hinglish and devanagari goals', () => {
  assert.equal(matchWorkflow('feature add karne')?.id, 'add-feature');
  assert.equal(matchWorkflow('feature add करने')?.id, 'add-feature');
  assert.equal(matchWorkflow('error theek karna hai')?.id, 'debug-error');
  assert.equal(matchWorkflow('codebase samajhna hai')?.id, 'understand-codebase');
  assert.equal(matchWorkflow('release bhejna hai')?.id, 'ship-release');
  assert.equal(matchWorkflow('commit se pehle review')?.id, 'review-before-commit');
});

test('unknown goal: no match, honest list, no guessing', () => {
  assert.equal(matchWorkflow('cook dinner'), undefined);
  assert.equal(matchWorkflow(''), undefined);
  const spoken = formatUnknownGoal('cook dinner');
  assert.match(spoken, /I do not know how to plan "cook dinner"/);
  assert.match(spoken, /I will not guess/);
  for (const workflow of WORKFLOWS) {
    assert.ok(spoken.includes(workflow.title), workflow.id);
  }
  const hindi = formatUnknownGoal('khana banana', 'hi');
  assert.match(hindi, /अंदाज़ा नहीं लगाऊँगा/);
});

test('plan phrases parse: english, hinglish, devanagari', () => {
  assert.deepEqual(parseVoiceCommand('plan how to fix this error'), {
    type: 'workflowPlan',
    goal: 'fix this error',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('make a plan to add a feature'), {
    type: 'workflowPlan',
    goal: 'add a feature',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('feature add karne ka plan banao'),
    { type: 'workflowPlan', goal: 'feature add karne', language: 'hi' },
  );
  assert.deepEqual(
    parseVoiceCommand('feature add करने का plan बनाओ'),
    { type: 'workflowPlan', goal: 'feature add करने', language: 'hi' },
  );
  assert.deepEqual(parseVoiceCommand('list workflows'), {
    type: 'workflowList',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('workflows batao'), {
    type: 'workflowList',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('what am i missing for this workflow'),
    { type: 'workflowCapabilities', language: 'en' },
  );
  assert.deepEqual(
    parseVoiceCommand('what am i missing for shipping a release'),
    {
      type: 'workflowCapabilities',
      goal: 'shipping a release',
      language: 'en',
    },
  );
  assert.deepEqual(
    parseVoiceCommand('is workspace mein kya missing hai'),
    { type: 'workflowCapabilities', language: 'hi' },
  );
});

test('fallbacks: no tests falls back to build, no AI to deterministic', () => {
  const workflow = matchWorkflow('fix a failing test')!;
  const resolved = resolvePlan(workflow, NOTHING);
  const phrases = resolved.map((s) => s.phrase);
  assert.ok(phrases.includes('run build'), 'no tests -> run build');
  assert.ok(
    phrases.includes('explain this error'),
    'no AI -> deterministic explain',
  );
  assert.ok(!phrases.includes('run tests'));
  assert.ok(!phrases.includes('explain this error with ai'));
  const spoken = formatWorkflowPlan(workflow, NOTHING);
  assert.match(spoken, /adjusted because there is no test script here/);
  assert.match(spoken, /only planning/);
  assert.match(spoken, /nothing was committed, pushed or executed/);
});

test('fallbacks: not a git repo skips commit and push, and says why', () => {
  const workflow = matchWorkflow('ship a release')!;
  const resolved = resolvePlan(workflow, NOTHING);
  const skipped = resolved.filter((s) => s.status === 'skipped');
  assert.ok(skipped.length >= 3, 'git steps skipped');
  for (const item of skipped) {
    assert.equal(item.phrase, undefined);
  }
  const spoken = formatWorkflowPlan(workflow, NOTHING);
  assert.match(spoken, /skipped/);
  assert.match(spoken, /there is no git repository here/);
  assert.doesNotMatch(spoken, /Say: "push"/);
});

test('unknown capability: step kept, uncertainty spoken, never guessed', () => {
  const workflow = matchWorkflow('debug this error')!;
  const caps: Capabilities = { ...ALL_PRESENT, ai: 'unknown' };
  const spoken = formatWorkflowPlan(workflow, caps);
  assert.match(spoken, /could not check from here whether AI key/);
  assert.match(spoken, /Say: "explain this error with ai"/);
});

test('destructive steps are flagged as needing the user command', () => {
  const workflow = matchWorkflow('ship a release')!;
  const resolved = resolvePlan(workflow, ALL_PRESENT);
  const destructive = resolved.filter((s) => s.destructive);
  assert.deepEqual(
    destructive.map((s) => s.phrase),
    ['commit with message your message here', 'push'],
  );
  const spoken = formatWorkflowPlan(workflow, ALL_PRESENT);
  assert.match(spoken, /destructive step/);
  assert.match(spoken, /only on your own explicit command/);
  assert.match(spoken, /I will never run it for you/);
});

test('hindi plan: devanagari purposes, step phrases verbatim', () => {
  const workflow = matchWorkflow('add a feature')!;
  const spoken = formatWorkflowPlan(workflow, ALL_PRESENT, 'hi');
  assert.match(spoken, /का plan/);
  assert.match(spoken, /कहिए: "git status"/);
  assert.match(spoken, /कहिए: "run tests"/);
  assert.match(spoken, /सिर्फ plan बना रहा हूँ/);
});

test('capability check: present, missing with fallbacks, unknown', () => {
  const spoken = formatCapabilities(NOTHING);
  assert.match(spoken, /Missing: git repository/);
  assert.match(spoken, /git steps are skipped/);
  assert.match(spoken, /Missing: test script/);
  assert.match(spoken, /fall back to running the build/);
  assert.match(spoken, /Missing: AI key/);
  assert.match(spoken, /deterministic explain/);
  assert.match(spoken, /Unknown:/);
  assert.match(spoken, /never read or speak any key value/);
  const forWorkflow = formatCapabilities(
    NOTHING,
    'en',
    matchWorkflow('ship a release'),
  );
  assert.match(forWorkflow, /Capability check for ship a release/);
  assert.match(forWorkflow, /adjusted steps? and \d+ skipped steps?/);
});

test('list: names every workflow and the planner-only limit', () => {
  const spoken = formatWorkflowList();
  for (const workflow of WORKFLOWS) {
    assert.ok(spoken.includes(workflow.title), workflow.id);
  }
  assert.match(spoken, /only planning/);
});

test('negations are refused, never read as the command', () => {
  for (const phrase of [
    'do not plan how to fix this error',
    "don't make a plan to add a feature",
    'never list workflows',
    'plan mat banao',
    'feature add ka plan mat banao',
  ]) {
    assert.equal(
      parseVoiceCommand(phrase).type,
      'unknown',
      phrase,
    );
  }
});

test('neighbours are not hijacked: builder, pair programmer, plan inside', () => {
  assert.equal(
    parseVoiceCommand('build me a login page').type,
    'buildApp',
  );
  assert.equal(
    parseVoiceCommand('what did you just build').type,
    'describeLastBuild',
  );
  assert.equal(
    parseVoiceCommand('ask the codebase where is login').type,
    'askCodebase',
  );
  assert.equal(
    parseVoiceCommand('walk me through this repo').type,
    'walkRepo',
  );
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.equal(parseVoiceCommand('run tests').type, 'runTests');
  assert.equal(parseVoiceCommand('push').type, 'gitPush');
  // "plan" away from the start or a plan suffix is not ours.
  assert.notEqual(
    parseVoiceCommand('explain this plan').type,
    'workflowPlan',
  );
  assert.notEqual(
    parseVoiceCommand('what does this workflow do').type,
    'workflowPlan',
  );
});

test('help: aliases only, no new topic, caps and uniqueness hold', () => {
  assert.ok(formatHelp().length < 500, 'overview stays under 500');
  for (const topic of HELP_TOPICS) {
    assert.ok(
      formatHelp(topic.id).length < 500,
      `${topic.id} help stays under 500`,
    );
  }
  assert.equal(resolveHelpTopic('workflow planner')?.id, 'summary');
  assert.equal(resolveHelpTopic('planner')?.id, 'summary');
  const seen = new Map<string, string>();
  for (const topic of HELP_TOPICS) {
    for (const alias of topic.aliases) {
      assert.ok(
        !seen.has(alias),
        `alias "${alias}" in both ${seen.get(alias)} and ${topic.id}`,
      );
      seen.set(alias, topic.id);
    }
  }
});
