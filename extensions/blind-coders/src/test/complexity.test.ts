/**
 * Code complexity reader tests — known-complexity fixtures
 * (branch counting, nesting, Python indentation, ranking,
 * thresholds, empty/no-function files, secret lines
 * contributing nothing), phrases in English, Hinglish and
 * Devanagari Hindi, negations refused, neighbours
 * (explain/describe file, explain function, listening
 * budget, workflow planner) not hijacked, and help caps.
 * Plain node:test; the editor wiring is covered end to
 * end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPLEX_LIST_CAP,
  COMPLEX_THRESHOLD,
  analyseComplexity,
  formatComplexFunctions,
  formatFileComplexity,
  formatMostComplex,
  formatNoFileForComplexity,
  isPythonSource,
  levelForScore,
} from '../complexityPure';
import { parseVoiceCommand } from '../parser';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';

const TS_FIXTURE = `
export function small(a: number) { return a + 1; }
function monster(a: number[], b: number, c: boolean) {
  let total = 0;
  for (const x of a) {
    if (x && b) {
      while (total < 10) {
        total += x > 2 ? 1 : 2;
      }
    } else if (x || c) {
      total++;
    }
  }
  switch (b) { case 1: total++; break; case 2: total += 2; break; default: break; }
  try { risky(); } catch (e) { total = -1; }
  const apiKey = check(a && b || c) ? 1 : 2;
  const s = 'if (x && y) { while (true) {} }';
  // if (z) { for (;;) {} }
  return total;
}
const arrow = (x: number, y: number) => x && y ? x : y;
class Svc {
  async handle(req: unknown, res: unknown) {
    if (req) { return 1; }
    return 0;
  }
}
`;

test('brace fixture: branches, nesting, params, ranking, summary', () => {
  const analysis = analyseComplexity(TS_FIXTURE);
  assert.equal(analysis.functionCount, 4);
  assert.deepEqual(
    analysis.functions.map((fn) => fn.name),
    ['monster', 'arrow', 'handle', 'small'],
  );
  const monster = analysis.worst;
  assert.ok(monster);
  // for, if, &&, while, ternary, else if, ||, case, case,
  // catch = 10 branches. The secret line, the string and
  // the comment contribute nothing.
  assert.equal(monster.branches, 10);
  assert.equal(monster.score, 11);
  assert.equal(monster.level, 'complex');
  assert.equal(monster.maxNesting, 3);
  assert.equal(monster.params, 3);
  assert.equal(monster.line, 3);
  assert.equal(analysis.complexCount, 1);
  assert.equal(analysis.averageScore, 4.3);
  const byName = new Map(analysis.functions.map((fn) => [fn.name, fn]));
  assert.equal(byName.get('small')?.score, 1);
  assert.equal(byName.get('small')?.level, 'simple');
  // Arrow expression body: && and the ternary.
  assert.equal(byName.get('arrow')?.score, 3);
  assert.equal(byName.get('arrow')?.params, 2);
  assert.equal(byName.get('arrow')?.maxNesting, 0);
  // Class method found by shape.
  assert.equal(byName.get('handle')?.score, 2);
  assert.equal(byName.get('handle')?.params, 2);
});

test('nested named function is scored alone, not inside the outer', () => {
  const src = `
function outer(a: boolean) {
  if (a) { return 1; }
  function inner(b: boolean) {
    if (b) { return 1; }
    if (b) { return 2; }
    if (b) { return 3; }
    if (b) { return 4; }
    if (b) { return 5; }
    return 0;
  }
  return inner(a);
}
`;
  const analysis = analyseComplexity(src);
  const byName = new Map(analysis.functions.map((fn) => [fn.name, fn]));
  assert.equal(byName.get('outer')?.score, 2);
  assert.equal(byName.get('inner')?.score, 6);
  assert.equal(analysis.worst?.name, 'inner');
});

test('params: defaults with commas do not inflate the count', () => {
  const analysis = analyseComplexity(
    'function f(a: number, b = g(1, 2), c?: string) { return a; }',
  );
  assert.equal(analysis.worst?.params, 3);
  assert.equal(analysis.worst?.score, 1);
});

test('ranking ties: deeper nesting first, then longer', () => {
  const src = `
function flat(a: boolean, b: boolean) {
  if (a) { return 1; }
  if (b) { return 2; }
  return 0;
}
function deep(a: boolean, b: boolean) {
  if (a) {
    if (b) { return 1; }
  }
  return 0;
}
`;
  const analysis = analyseComplexity(src);
  assert.deepEqual(
    analysis.functions.map((fn) => fn.name),
    ['deep', 'flat'],
  );
});

const PY_FIXTURE = `
def small(a):
    return a + 1

def monster(a, b):
    total = 0
    for x in a:
        if x and b:
            while total < 10:
                total += 1
        elif x or b:
            total += 2
    try:
        risky()
    except ValueError:
        total = -1
    token = check(a and b)
    return total

class Svc:
    async def handle(self, req):
        if req:
            return 1
        return 0

def one_liner(a):
    return 1 if a else 0
`;

test('python fixture: indent bodies, and/or, except, methods', () => {
  const analysis = analyseComplexity(PY_FIXTURE, true);
  assert.equal(analysis.functionCount, 4);
  const monster = analysis.worst;
  assert.ok(monster);
  assert.equal(monster.name, 'monster');
  // for, if, and, while, elif, or, except = 7 branches;
  // the token line contributes nothing.
  assert.equal(monster.branches, 7);
  assert.equal(monster.score, 8);
  assert.equal(monster.level, 'moderate');
  assert.equal(monster.maxNesting, 3);
  assert.equal(monster.params, 2);
  assert.equal(monster.line, 5);
  const byName = new Map(analysis.functions.map((fn) => [fn.name, fn]));
  assert.equal(byName.get('small')?.score, 1);
  assert.equal(byName.get('handle')?.score, 2);
  assert.equal(byName.get('handle')?.maxNesting, 1);
  // Ternary-style `1 if a else 0` counts its if.
  assert.equal(byName.get('one_liner')?.score, 2);
  assert.equal(analysis.complexCount, 0);
});

test('thresholds: stated levels at the boundaries', () => {
  assert.equal(levelForScore(1), 'simple');
  assert.equal(levelForScore(5), 'simple');
  assert.equal(levelForScore(6), 'moderate');
  assert.equal(levelForScore(10), 'moderate');
  assert.equal(levelForScore(11), 'complex');
  assert.equal(levelForScore(20), 'complex');
  assert.equal(levelForScore(21), 'very complex');
  assert.equal(COMPLEX_THRESHOLD, 10);
});

test('empty and no-function files are honest, not invented', () => {
  for (const src of ['', '\n\n', 'const x = 1;\nif (x) { go(); }\n']) {
    const analysis = analyseComplexity(src);
    assert.equal(analysis.functionCount, 0);
    assert.equal(analysis.worst, undefined);
    assert.equal(analysis.averageScore, 0);
    assert.match(
      formatFileComplexity(analysis, 'empty.ts'),
      /no named functions in empty\.ts/,
    );
    assert.match(
      formatMostComplex(analysis, 'empty.ts'),
      /no named functions/,
    );
    assert.match(
      formatComplexFunctions(analysis, 'empty.ts', 'hi'),
      /कोई named function नहीं मिला/,
    );
  }
});

test('secret lines contribute nothing and are never spoken', () => {
  const src = `
function auth(a: boolean, b: boolean) {
  const password = check(a && b) ? 'hunter2-secret-value' : 'x';
  const api_key = a || b ? 1 : 2;
  return a;
}
`;
  const analysis = analyseComplexity(src);
  assert.equal(analysis.worst?.score, 1);
  for (const spoken of [
    formatFileComplexity(analysis, 'auth.ts'),
    formatMostComplex(analysis, 'auth.ts'),
    formatComplexFunctions(analysis, 'auth.ts'),
    formatFileComplexity(analysis, 'auth.ts', 'hi'),
  ]) {
    assert.doesNotMatch(spoken, /hunter2-secret-value/);
    assert.doesNotMatch(spoken, /password|api_key/);
  }
});

test('spoken answers: file, worst, list, none, hindi', () => {
  const analysis = analyseComplexity(TS_FIXTURE);
  const file = formatFileComplexity(analysis, 'svc.ts');
  assert.match(file, /^Complexity of svc\.ts: 4 functions, average score 4\.3\./);
  assert.match(file, /Worst is monster at line 3, score 11 \(complex\): 10 branches, nesting 3 deep, 3 parameters/);
  assert.match(file, /1 function is complex or worse \(score above 10\)/);
  assert.match(file, /heuristic estimate/);
  const worst = formatMostComplex(analysis, 'svc.ts');
  assert.match(worst, /^The most complex function in svc\.ts is monster at line 3, score 11/);
  const list = formatComplexFunctions(analysis, 'svc.ts');
  assert.match(list, /^1 complex function in svc\.ts \(score above 10\), worst first: monster at line 3, score 11 \(complex\)/);
  // Only above-threshold functions are listed.
  assert.doesNotMatch(list, /arrow|handle|small/);
  const hindi = formatFileComplexity(analysis, 'svc.ts', 'hi');
  assert.match(hindi, /svc\.ts की complexity: 4 functions/);
  assert.match(hindi, /सबसे जटिल monster है, line 3 पर, score 11 \(जटिल\)/);
  assert.match(formatMostComplex(analysis, 'svc.ts', 'hi'), /सबसे जटिल function monster है/);
  assert.match(formatComplexFunctions(analysis, 'svc.ts', 'hi'), /1 जटिल functions हैं/);
  assert.match(formatNoFileForComplexity(), /No file is open/);
  assert.match(formatNoFileForComplexity('hi'), /कोई file खुली नहीं है/);
});

test('list: capped with an honest remainder; none says so', () => {
  const many = Array.from({ length: COMPLEX_LIST_CAP + 2 }, (_, i) => {
    const ifs = Array.from(
      { length: 11 },
      (_, j) => `  if (a === ${j}) { return ${j}; }`,
    ).join('\n');
    return `function fn${i}(a: number) {\n${ifs}\n  return 0;\n}`;
  }).join('\n');
  const analysis = analyseComplexity(many);
  assert.equal(analysis.complexCount, COMPLEX_LIST_CAP + 2);
  const list = formatComplexFunctions(analysis, 'many.ts');
  assert.match(list, new RegExp(`^${COMPLEX_LIST_CAP + 2} complex functions`));
  assert.match(list, /; and 2 more\./);
  const calm = analyseComplexity(PY_FIXTURE, true);
  const none = formatComplexFunctions(calm, 'svc.py');
  assert.match(none, /^No function in svc\.py is complex: the highest score is 8 \(monster at line 5\)/);
  assert.match(
    formatComplexFunctions(calm, 'svc.py', 'hi'),
    /कोई function जटिल नहीं है/,
  );
});

test('python detection by language id, then extension', () => {
  assert.equal(isPythonSource('python', 'x.txt'), true);
  assert.equal(isPythonSource('typescript', 'x.py'), false);
  assert.equal(isPythonSource(undefined, 'x.py'), true);
  assert.equal(isPythonSource(undefined, 'x.ts'), false);
});

test('phrases parse: english', () => {
  for (const phrase of [
    'explain complexity of this file',
    'how complex is this file',
    'complexity of this file',
    'file complexity',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'complexityFile', language: 'en' },
      phrase,
    );
  }
  for (const phrase of [
    'what is the most complex function here',
    'most complex function',
    'which function is the most complex',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'complexityWorst', language: 'en' },
      phrase,
    );
  }
  // 'list complicated functions' is in LIST_EN but the keyword
  // gate only matched /complex/, so it was a dead phrase
  // (audit36); pin it and its negation.
  for (const phrase of [
    'list complex functions',
    'which functions are complex',
    'list complicated functions',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'complexityList', language: 'en' },
      phrase,
    );
  }
});

test('phrases parse: hinglish and devanagari answer in hindi', () => {
  assert.deepEqual(parseVoiceCommand('is file ki complexity batao'), {
    type: 'complexityFile',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('file kitni complex hai'), {
    type: 'complexityFile',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('इस file की complexity बताओ'), {
    type: 'complexityFile',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('इस फ़ाइल की जटिलता बताओ'), {
    type: 'complexityFile',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('sabse complex function kaun sa hai'),
    { type: 'complexityWorst', language: 'hi' },
  );
  assert.deepEqual(parseVoiceCommand('सबसे जटिल function बताओ'), {
    type: 'complexityWorst',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('complex functions batao'), {
    type: 'complexityList',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('कौन से functions complex हैं'), {
    type: 'complexityList',
    language: 'hi',
  });
});

test('negations are refused, never read as the command', () => {
  for (const phrase of [
    'do not explain complexity of this file',
    "don't list complex functions",
    'never tell me the most complex function',
    'complexity mat batao',
    'complex functions mat batao',
    'complexity मत बताओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('neighbours are not hijacked', () => {
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.equal(
    parseVoiceCommand('describe this file').type,
    'describeFileStructure',
  );
  assert.equal(
    parseVoiceCommand('explain this function').type,
    'explainFunction',
  );
  assert.equal(
    parseVoiceCommand('summarise this file in 30 seconds').type,
    'listenBudgetSummary',
  );
  assert.equal(
    parseVoiceCommand('how long will this file take to hear').type,
    'listenBudgetTime',
  );
  assert.equal(
    parseVoiceCommand('plan how to fix this error').type,
    'workflowPlan',
  );
  assert.equal(parseVoiceCommand('list workflows').type, 'workflowList');
  // Complexity wording away from an exact phrase is not ours.
  assert.notEqual(
    parseVoiceCommand('explain this complex file').type,
    'complexityFile',
  );
  assert.notEqual(
    parseVoiceCommand('make this function less complex').type,
    'complexityWorst',
  );
});

test('help: aliases only, no new topic, caps and uniqueness hold', () => {
  assert.ok(formatHelp().length < 500, 'overview stays under 500');
  assert.equal(formatHelp().length, 492);
  for (const topic of HELP_TOPICS) {
    assert.ok(
      formatHelp(topic.id).length < 500,
      `${topic.id} help stays under 500`,
    );
  }
  assert.equal(resolveHelpTopic('complexity')?.id, 'reading');
  assert.equal(resolveHelpTopic('complex functions')?.id, 'reading');
  assert.equal(resolveHelpTopic('cyclomatic')?.id, 'reading');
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
