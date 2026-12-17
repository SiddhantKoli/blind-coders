/**
 * Audit36 cross-feature integrity — after Loops 33-35 added
 * skaffold, tilt, dagger, intent-repair, listen-budget,
 * workflow-plan, complexity, test-results-file and
 * error-memory in quick succession, pin the seams between
 * them:
 *
 * 1. Every exact phrase declared in those nine phrase
 *    modules still routes to its own feature's intent
 *    (not hijacked by a later module, not dead behind a
 *    keyword gate narrower than its own phrase set — the
 *    exact failure audit36 found three times), and its
 *    negations never route to the feature.
 * 2. Intent-repair catalogue phrases and workflow-plan
 *    step/fallback phrases all parse to a real intent.
 * 3. Every intent type the nine modules can produce has a
 *    dispatch case in commands.ts.
 * 4. The newest pure modules survive malformed/huge input
 *    without throwing, hanging, or leaking a secret from
 *    the input into their output.
 *
 * Palette parity (commandRegistration.test.ts), help alias
 * uniqueness + 500-char caps (help.test.ts) and README
 * command totals (listenBudget.test.ts) are already pinned
 * elsewhere and deliberately not duplicated here.
 * Plain node:test, no VS Code host.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseVoiceCommand } from '../parser';
import { REPAIR_CATALOGUE, decideRepair } from '../intentRepairPure';
import { WORKFLOWS, matchWorkflow } from '../workflowPlanPure';
import { analyseComplexity } from '../complexityPure';
import { parseTestResultsFile } from '../testResultsFilePure';
import { fingerprintError } from '../errorMemoryPure';
import {
  buildListenSummary,
  extractListenFacts,
} from '../listenBudgetPure';

const SRC = path.join(__dirname, '..', '..', 'src');

/** Phrase module file -> intent-type prefix it owns. */
const FEATURES: Record<string, string> = {
  skaffoldPhrase: 'skaffold',
  tiltPhrase: 'tilt',
  daggerPhrase: 'dagger',
  intentRepairPhrase: 'intentRepair',
  listenBudgetPhrase: 'listenBudget',
  workflowPlanPhrase: 'workflow',
  complexityPhrase: 'complexity',
  testResultsFilePhrase: 'testResultsFile',
  errorMemoryPhrase: 'errorMemory',
};

/**
 * Exact phrases declared in a phrase module: string literals
 * alone on a line inside a Set/array. A trailing space marks
 * a prefix whose remainder is an argument (intent-repair).
 */
function declaredPhrases(moduleName: string): string[] {
  const source = fs.readFileSync(
    path.join(SRC, `${moduleName}.ts`),
    'utf8',
  );
  const phrases = [...source.matchAll(/^\s*'([^']+)',?\s*$/gm)].map(
    (m) => m[1],
  );
  return [...new Set(phrases)];
}

test('audit36: every exact phrase of the 9 newest features routes to its own intent', () => {
  let checked = 0;
  for (const [moduleName, prefix] of Object.entries(FEATURES)) {
    const phrases = declaredPhrases(moduleName);
    assert.ok(
      phrases.length >= 20,
      `${moduleName} declares phrases (${phrases.length})`,
    );
    for (const phrase of phrases) {
      const spoken = phrase.endsWith(' ')
        ? `${phrase}reed line`
        : phrase;
      const intent = parseVoiceCommand(spoken);
      assert.ok(
        intent.type.startsWith(prefix),
        `"${spoken}" (${moduleName}) -> ${intent.type}, want ${prefix}*`,
      );
      checked++;
    }
  }
  assert.ok(checked >= 400, `checked ${checked} phrases`);
});

test('audit36: negations of the 9 newest features never route to the feature', () => {
  for (const [moduleName, prefix] of Object.entries(FEATURES)) {
    for (const phrase of declaredPhrases(moduleName)) {
      const spoken = phrase.endsWith(' ')
        ? `${phrase}reed line`
        : phrase;
      for (const negated of [`do not ${spoken}`, `never ${spoken}`]) {
        const intent = parseVoiceCommand(negated);
        assert.ok(
          !intent.type.startsWith(prefix),
          `"${negated}" must not route to ${prefix}, got ${intent.type}`,
        );
      }
    }
  }
});

test('audit36: intent-repair catalogue phrases parse', () => {
  assert.ok(REPAIR_CATALOGUE.length >= 50);
  for (const entry of REPAIR_CATALOGUE) {
    if (entry.template) {
      // Template phrases need their argument spoken after
      // them; with one, they must parse.
      const samples: Record<string, string> = {
        'open file': 'open file main.ts',
        'replace in file': 'replace in file foo with bar',
        'commit with message': 'commit with message fix bug',
        'run command': 'run command npm test',
      };
      const sample = samples[entry.phrase];
      assert.ok(sample, `template "${entry.phrase}" has a sample`);
      assert.notEqual(
        parseVoiceCommand(sample).type,
        'unknown',
        sample,
      );
    } else {
      assert.notEqual(
        parseVoiceCommand(entry.phrase).type,
        'unknown',
        `catalogue phrase "${entry.phrase}" must parse`,
      );
    }
  }
});

test('audit36: workflow-plan step and fallback phrases parse', () => {
  let checked = 0;
  for (const workflow of WORKFLOWS) {
    for (const step of workflow.steps) {
      for (const phrase of [step.phrase, step.fallbackPhrase]) {
        if (!phrase) {
          continue;
        }
        assert.notEqual(
          parseVoiceCommand(phrase).type,
          'unknown',
          `workflow ${workflow.id} phrase "${phrase}" must parse`,
        );
        checked++;
      }
    }
  }
  assert.ok(checked >= 40, `checked ${checked} workflow phrases`);
});

test('audit36: every intent the 9 newest features produce has a dispatch case', () => {
  const commands = fs.readFileSync(
    path.join(SRC, 'commands.ts'),
    'utf8',
  );
  for (const moduleName of Object.keys(FEATURES)) {
    const source = fs.readFileSync(
      path.join(SRC, `${moduleName}.ts`),
      'utf8',
    );
    const types = new Set(
      [...source.matchAll(/type: '([a-zA-Z]+)'/g)].map((m) => m[1]),
    );
    types.delete('unknown');
    assert.ok(types.size >= 3, `${moduleName} produces intents`);
    for (const type of types) {
      assert.ok(
        commands.includes(`case '${type}':`),
        `commands.ts dispatches '${type}' from ${moduleName}`,
      );
    }
  }
});

test('audit36: newest pure modules survive malformed and huge input without leaking secrets', () => {
  const secret = 'sk-live-SECRETTOKEN1234567890abcdef';
  const inputs = [
    '',
    ' ',
    '\0\0\0',
    secret,
    `api_key=${secret}`,
    'x'.repeat(500000),
    'if('.repeat(50000),
    '{'.repeat(100000),
    '<testsuite>'.repeat(20000) + '</testsuite>'.repeat(20000),
    'word '.repeat(100000),
    `Error: ${secret} at /home/user/a/b/c.ts:1:1`,
  ];
  const runs: Array<[string, (s: string) => unknown]> = [
    ['analyseComplexity', (s) => analyseComplexity(s)],
    ['analyseComplexity.py', (s) => analyseComplexity(s, true)],
    ['parseTestResultsFile.xml', (s) => parseTestResultsFile(s, 'r.xml')],
    ['parseTestResultsFile.json', (s) => parseTestResultsFile(s, 'r.json')],
    ['fingerprintError', (s) => fingerprintError(s)],
    ['decideRepair', (s) => decideRepair(s)],
    ['matchWorkflow', (s) => matchWorkflow(s)],
    [
      'extractListenFacts',
      (s) => extractListenFacts('f.ts', 'typescript', s),
    ],
    [
      'buildListenSummary',
      (s) =>
        buildListenSummary({
          fileName: 'f.ts',
          languageId: 'typescript',
          text: s,
          budgetSeconds: 30,
          language: 'en',
        }),
    ],
  ];
  for (const [name, run] of runs) {
    for (const input of inputs) {
      const start = Date.now();
      const out = run(input);
      assert.ok(
        Date.now() - start < 3000,
        `${name} bounded on ${input.length}-char input`,
      );
      const rendered =
        typeof out === 'string' ? out : (JSON.stringify(out) ?? '');
      assert.ok(
        !rendered.includes(secret),
        `${name} never echoes the secret (input ${input.length} chars)`,
      );
    }
  }
});
