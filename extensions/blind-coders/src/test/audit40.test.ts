/**
 * Audit40 cross-feature integrity — after Loop 39 added
 * hot-files/churn and the test-names outline reader, pin
 * the seams around them (extending audit39's approach for
 * Loops 36-38, not duplicating its feature list):
 *
 * 1. Every exact phrase declared in hotFilesPhrase and
 *    testNamesPhrase still routes to its own feature's
 *    intent (not hijacked by a neighbour, not dead behind
 *    a keyword gate narrower than its own phrase set —
 *    audit40 found "co changing files" / "co-changing
 *    files" dead exactly that way), its negations in
 *    English, Hinglish and Devanagari never route to the
 *    feature, and every intent produced has a dispatch
 *    case in commands.ts.
 * 2. Both pure modules survive empty, NUL-bearing,
 *    secret-shaped, huge, deeply nested and many-entry
 *    inputs without throwing, hanging or echoing a
 *    credential-shaped token into a report or speech.
 * 3. Whole-surface sanity at 561 palette commands: the
 *    intent-repair catalogue, workflow-plan step and
 *    fallback phrases, and every help topic example
 *    still parse to a real intent; help aliases stay
 *    unique and under their spoken caps; palette
 *    registration parity and README totals hold.
 *
 * Plain node:test, no VS Code host.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseVoiceCommand } from '../parser';
import { REPAIR_CATALOGUE } from '../intentRepairPure';
import { WORKFLOWS } from '../workflowPlanPure';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';
import {
  analyseHotFiles,
  formatCoChange,
  formatHotFiles,
  formatHotFolders,
  numstatPath,
} from '../hotFilesPure';
import {
  analyseTestNames,
  formatSkippedFocused,
  formatTestCount,
  formatTestOutline,
  speakableTestFileName,
  speakableTestName,
} from '../testNamesPure';

const SRC = path.join(__dirname, '..', '..', 'src');

/** Phrase module file -> intent types it owns. */
const FEATURES: Record<string, string[]> = {
  hotFilesPhrase: ['hotFiles', 'hotFolders', 'coChangeFiles'],
  testNamesPhrase: [
    'testNamesOutline',
    'testNamesCount',
    'testNamesFlags',
  ],
};

/**
 * Exact phrases declared in a phrase module: string literals
 * alone on a line inside a Set (house style).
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

test('audit40: every exact hot-files/test-names phrase routes to its own intent', () => {
  let checked = 0;
  for (const [moduleName, allowed] of Object.entries(FEATURES)) {
    const phrases = declaredPhrases(moduleName);
    assert.ok(
      phrases.length >= 40,
      `${moduleName} declares phrases (${phrases.length})`,
    );
    for (const phrase of phrases) {
      const intent = parseVoiceCommand(phrase);
      assert.ok(
        allowed.includes(intent.type),
        `"${phrase}" (${moduleName}) -> ${intent.type}, want one of ${allowed.join('/')}`,
      );
      checked++;
    }
  }
  assert.ok(checked >= 100, `checked ${checked} phrases`);
});

test('audit40: negations of hot-files/test-names phrases never route to the feature', () => {
  for (const [moduleName, allowed] of Object.entries(FEATURES)) {
    for (const phrase of declaredPhrases(moduleName)) {
      for (const negated of [
        `do not ${phrase}`,
        `never ${phrase}`,
        `don't ${phrase}`,
        `please do not ${phrase}`,
        `${phrase} mat batao`,
        `${phrase} मत बताओ`,
      ]) {
        const intent = parseVoiceCommand(negated);
        assert.ok(
          !allowed.includes(intent.type),
          `"${negated}" must not route to ${moduleName}, got ${intent.type}`,
        );
      }
    }
  }
  // The co-changing spellings are claimed by the keyword
  // gate, so their negations are refused, not merely
  // unmatched (regression: both phrases were dead).
  for (const phrase of ['co changing files', 'co-changing files']) {
    assert.equal(parseVoiceCommand(phrase).type, 'coChangeFiles', phrase);
    assert.equal(
      parseVoiceCommand(`do not ${phrase}`).type,
      'unknown',
      phrase,
    );
    assert.equal(
      parseVoiceCommand(`never ${phrase}`).type,
      'unknown',
      phrase,
    );
  }
});

test('audit40: every intent hot-files/test-names produce has a dispatch case', () => {
  const commands = fs.readFileSync(
    path.join(SRC, 'commands.ts'),
    'utf8',
  );
  for (const [moduleName, allowed] of Object.entries(FEATURES)) {
    const source = fs.readFileSync(
      path.join(SRC, `${moduleName}.ts`),
      'utf8',
    );
    const types = new Set(
      [...source.matchAll(/type: '([a-zA-Z]+)'/g)].map((m) => m[1]),
    );
    types.delete('unknown');
    assert.deepEqual(
      [...types].sort(),
      [...allowed].sort(),
      `${moduleName} intent set`,
    );
    for (const type of types) {
      assert.ok(
        commands.includes(`case '${type}':`),
        `commands.ts dispatches '${type}' from ${moduleName}`,
      );
    }
  }
});

const TOKEN = 'sk-live-ABCDEFGHIJKLMNOP1234567890';
const MARKER = '\x01';

test('audit40: credential-shaped hot-file paths never reach report or speech', () => {
  const log = [
    `${MARKER}a`,
    `10\t2\tsrc/${TOKEN}.ts`,
    `10\t2\t${TOKEN}/inner.ts`,
    `10\t2\tdist/${TOKEN}.js`,
    `10\t2\tsrc/authentication-service-v2.ts`,
    `${MARKER}b`,
    `10\t2\tsrc/${TOKEN}.ts`,
    `10\t2\t${TOKEN}/inner.ts`,
  ].join('\n');
  const report = analyseHotFiles(log);
  const spoken = [
    JSON.stringify(report),
    formatHotFiles(report),
    formatHotFolders(report),
    formatCoChange(report),
    formatHotFiles(report, {}, 'hi'),
  ];
  for (const text of spoken) {
    assert.ok(!text.includes(TOKEN), text.slice(0, 200));
  }
  // An ordinary long file name is not a token and survives.
  assert.match(formatHotFiles(report), /authentication-service-v2/);
});

test('audit40: NUL/control paths and huge paths stay bounded in speech', () => {
  const report = analyseHotFiles(
    `${MARKER}a\n1\t1\tsrc/a\0b\x07c.ts\n1\t1\t${'a/'.repeat(50_000)}x.ts\n`,
  );
  const spoken = formatHotFiles(report);
  assert.ok(!/[\0-\x1f\x7f]/.test(spoken), 'no control chars spoken');
  assert.ok(
    !/[\0-\x1f\x7f]/.test(JSON.stringify(report)),
    'no control chars in report',
  );
  assert.ok(spoken.length < 2_000, `spoken is ${spoken.length} chars`);
  assert.ok(
    formatHotFolders(report).length < 2_000,
    'folder speech bounded',
  );
});

test('audit40: absurd numstat counts clamp instead of speaking Infinity', () => {
  const huge = '9'.repeat(400);
  const report = analyseHotFiles(
    `${MARKER}a\n${huge}\t${huge}\tsrc/a.ts\n`,
  );
  assert.ok(Number.isFinite(report.hotFiles[0].churn));
  assert.ok(Number.isFinite(report.hotFiles[0].insertions));
  for (const spoken of [
    formatHotFiles(report),
    formatHotFolders(report),
    formatHotFiles(report, { truncated: true, cap: Number.POSITIVE_INFINITY }),
  ]) {
    assert.ok(!spoken.includes('Infinity'), spoken.slice(0, 200));
    assert.ok(!spoken.includes('NaN'), spoken.slice(0, 200));
  }
});

test('audit40: brace renames parse in linear time, forms preserved', () => {
  assert.equal(numstatPath('src/{old => new}/file.ts'), 'src/new/file.ts');
  assert.equal(numstatPath('src/{ => sub}/file.ts'), 'src/sub/file.ts');
  assert.equal(numstatPath('src/{old => }/file.ts'), 'src/file.ts');
  assert.equal(
    numstatPath('src/{old => new}/file{ts'),
    'src/new/file{ts',
  );
  assert.equal(numstatPath('old.ts => new.ts'), 'new.ts');
  assert.equal(numstatPath('src/plain.ts'), 'src/plain.ts');
  for (const hostile of [
    '{'.repeat(200_000),
    `${'{'.repeat(100_000)} => `,
    `${'a{'.repeat(50_000)} => ${'b'.repeat(50_000)}`,
  ]) {
    const start = Date.now();
    numstatPath(hostile);
    assert.ok(
      Date.now() - start < 1_000,
      `numstatPath bounded on ${hostile.length} chars`,
    );
  }
});

test('audit40: CRLF git log output is read, not silently empty', () => {
  const report = analyseHotFiles(
    `${MARKER}abc\r\n3\t1\tsrc/a.ts\r\n-\t-\tassets/logo.png\r\n`,
  );
  assert.equal(report.commitsExamined, 1);
  assert.equal(report.filesTouched, 2);
  assert.match(formatHotFiles(report), /src\/a\.ts/);
});

test('audit40: many-entry logs pair in bounded time, pairs unchanged', () => {
  // 2,000 commits of 30 distinct files each (~1.1MB): no
  // pair can reach minimum support, and none is computed.
  let distinct = '';
  for (let c = 0; c < 2_000; c += 1) {
    distinct += `${MARKER}h\n`;
    for (let i = 0; i < 30; i += 1) {
      distinct += `1\t1\tsrc/c${c}f${i}.ts\n`;
    }
  }
  let start = Date.now();
  const wide = analyseHotFiles(distinct);
  assert.ok(Date.now() - start < 3_000, 'distinct-file log bounded');
  assert.equal(wide.filesTouched, 60_000);
  assert.deepEqual(wide.coChange, []);

  // One commit touching 100k distinct files: huge, skipped
  // for pairing, still ranked and counted.
  let hugeCommit = `${MARKER}h\n`;
  for (let i = 0; i < 100_000; i += 1) {
    hugeCommit += `1\t1\tsrc/f${i}.ts\n`;
  }
  start = Date.now();
  const huge = analyseHotFiles(hugeCommit);
  assert.ok(Date.now() - start < 3_000, 'huge commit bounded');
  assert.equal(huge.filesTouched, 100_000);
  assert.equal(huge.hugeCommitsSkipped, 1);
  assert.equal(huge.hotFiles.length, 10);

  // Real pairs still pair, with the same share arithmetic.
  const paired = analyseHotFiles(
    [
      `${MARKER}a`, '1\t0\tsrc/x.ts', '1\t0\tsrc/y.ts',
      `${MARKER}b`, '1\t0\tsrc/x.ts', '1\t0\tsrc/y.ts',
      `${MARKER}c`, '1\t0\tsrc/x.ts',
      `${MARKER}d`, '1\t0\tsrc/y.ts',
    ].join('\n'),
  );
  assert.deepEqual(paired.coChange, [
    { a: 'src/x.ts', b: 'src/y.ts', together: 2, sharePercent: 67 },
  ]);
});

test('audit40: deeply nested suites do not overflow the stack', () => {
  const depth = 8_000;
  const text =
    "describe('a',()=>{".repeat(depth) +
    "it.only('x',()=>{});" +
    '});'.repeat(depth);
  assert.ok(text.length < 200_000, 'inside the scan cap');
  const report = analyseTestNames(text, 'deep.test.ts');
  assert.equal(report.suiteCount, depth);
  assert.equal(report.caseCount, 1);
  assert.equal(report.onlyCount, 1);
  const outline = formatTestOutline(report, 'deep.test.ts');
  assert.match(outline, /8000 suites/);
  assert.ok(outline.length < 2_000, `outline is ${outline.length} chars`);
  assert.match(formatTestCount(report, 'deep.test.ts'), /8000 suites/);
  assert.match(formatSkippedFocused(report, 'deep.test.ts'), /Focused/);
});

test('audit40: many small tests scan in bounded time with true lines', () => {
  const js = "it('a',()=>{});\n".repeat(5_000);
  let start = Date.now();
  const jsReport = analyseTestNames(js, 'many.test.ts');
  assert.ok(Date.now() - start < 3_000, 'js scan bounded');
  assert.equal(jsReport.caseCount, 5_000);
  assert.equal(jsReport.roots[4_999].line, 5_000);

  let go = '';
  for (let i = 0; i < 5_000; i += 1) {
    go += `func TestA${i}(t *testing.T) {}\n`;
  }
  start = Date.now();
  const goReport = analyseTestNames(go, 'many_test.go');
  assert.ok(Date.now() - start < 3_000, 'go scan bounded');
  assert.equal(goReport.caseCount, 5_000);
  assert.equal(goReport.roots[4_999].line, 5_000);
});

test('audit40: credential-shaped test file names and names never reach speech', () => {
  const report = analyseTestNames(
    `it('uses ${TOKEN} and AKIAIOSFODNN7EXAMPLE here',()=>{});` +
      "it.skip('old',()=>{});",
    `${TOKEN}.test.ts`,
  );
  const spoken = [
    JSON.stringify(report),
    formatTestOutline(report, `${TOKEN}.test.ts`),
    formatTestCount(report, `${TOKEN}.test.ts`),
    formatSkippedFocused(report, `${TOKEN}.test.ts`),
    formatTestOutline(analyseTestNames('', 'x.ts'), `${TOKEN}.test.ts`),
    speakableTestFileName(`${TOKEN}.test.ts`),
  ];
  for (const text of spoken) {
    assert.ok(!text.includes(TOKEN), text.slice(0, 200));
    assert.ok(!text.includes('AKIAIOSFODNN7EXAMPLE'), text.slice(0, 200));
  }
  // Control characters and huge names stay out of speech.
  assert.ok(!/[\0-\x1f\x7f]/.test(speakableTestName('a\0b\x07c')));
  assert.ok(
    !/[\0-\x1f\x7f]/.test(speakableTestFileName('a\0b.test.ts')),
  );
  assert.ok(speakableTestFileName(`${'a'.repeat(10_000)}.test.ts`).length <= 80);
  assert.equal(speakableTestFileName('auth.test.ts'), 'auth.test.ts');
});

test('audit40: both pure modules survive malformed and huge input in bounded time', () => {
  const inputs = [
    '',
    ' ',
    '\0\0\0',
    TOKEN,
    `api_key=${TOKEN}`,
    'x'.repeat(2_000_000),
    '// comment\n'.repeat(150_000),
    '{'.repeat(500_000),
    'describe('.repeat(50_000),
    "it('".repeat(50_000),
    'class TestX:\n'.repeat(30_000),
    '#[test]\nfn a() {}\n'.repeat(30_000),
    'func TestA(t *testing.T) { t.Run("x", func(t *testing.T) {}) }\n'.repeat(
      20_000,
    ),
    `${MARKER}h\n1\t1\tsrc/${TOKEN}.ts\n`,
  ];
  const runs: Array<[string, (s: string) => unknown]> = [
    ['analyseHotFiles', (s) => analyseHotFiles(s)],
    ['formatHotFiles', (s) => formatHotFiles(analyseHotFiles(s))],
    ['formatHotFolders.hi', (s) => formatHotFolders(analyseHotFiles(s), {}, 'hi')],
    ['formatCoChange', (s) => formatCoChange(analyseHotFiles(s))],
    ['numstatPath', (s) => numstatPath(s)],
    ['speakableTestName', (s) => speakableTestName(s)],
    ['speakableTestFileName', (s) => speakableTestFileName(s)],
  ];
  for (const fileName of ['a.test.ts', 'test_a.py', 'a_test.go', 'a.rs']) {
    runs.push([
      `testNames.${fileName}`,
      (s) => {
        const report = analyseTestNames(s, fileName);
        return (
          formatTestOutline(report, fileName) +
          formatTestCount(report, fileName) +
          formatSkippedFocused(report, fileName)
        );
      },
    ]);
  }
  for (const [name, run] of runs) {
    for (const input of inputs) {
      const start = Date.now();
      const out = run(input);
      assert.ok(
        Date.now() - start < 3_000,
        `${name} bounded on ${input.length}-char input`,
      );
      // numstatPath is a raw path helper; analyseHotFiles
      // sanitises its result before anything is spoken.
      if (name === 'numstatPath') {
        continue;
      }
      const rendered =
        typeof out === 'string' ? out : (JSON.stringify(out) ?? '');
      assert.ok(
        !rendered.includes(TOKEN),
        `${name} never echoes the token (input ${input.length} chars)`,
      );
    }
  }
});

test('audit40: intent-repair catalogue phrases still parse', () => {
  // Templates are completed with an argument by the user;
  // pin a real completion for each instead of the bare form.
  const completions: Record<string, string> = {
    'open file': 'open file auth',
    'replace in file': 'replace token with auth token',
    'commit with message': 'commit with message fix login',
    'run command': 'run command npm test',
  };
  let checked = 0;
  for (const entry of REPAIR_CATALOGUE) {
    const phrase = entry.template
      ? completions[entry.phrase]
      : entry.phrase;
    assert.ok(phrase, `template "${entry.phrase}" has a pinned completion`);
    assert.notEqual(
      parseVoiceCommand(phrase).type,
      'unknown',
      `repair catalogue "${phrase}" must parse`,
    );
    checked++;
  }
  assert.ok(checked >= 54, `checked ${checked} catalogue phrases`);
});

test('audit40: workflow-plan step and fallback phrases still parse', () => {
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
          `workflow ${workflow.id} step "${phrase}" must parse`,
        );
        checked++;
      }
    }
  }
  assert.equal(WORKFLOWS.length, 6);
  assert.ok(checked >= 50, `checked ${checked} workflow phrases`);
});

test('audit40: every help example parses, aliases unique, caps hold', () => {
  let examples = 0;
  for (const topic of HELP_TOPICS) {
    for (const example of topic.examples) {
      assert.notEqual(
        parseVoiceCommand(example).type,
        'unknown',
        `help example "${example}" (${topic.id}) must not be unknown`,
      );
      examples++;
    }
    assert.ok(
      formatHelp(topic.id).length < 500,
      `${topic.id} help stays under the spoken cap`,
    );
  }
  assert.ok(examples >= 280, `checked ${examples} help examples`);
  assert.ok(formatHelp().length < 500, 'overview under the spoken cap');
  assert.ok(
    formatHelp('x'.repeat(500)).length < 500,
    'unknown-topic help under the spoken cap',
  );
  const owner = new Map<string, string>();
  for (const topic of HELP_TOPICS) {
    for (const alias of [topic.id, ...topic.aliases]) {
      const key = alias.toLowerCase();
      assert.ok(
        !owner.has(key) || owner.get(key) === topic.id,
        `alias "${alias}" claimed by ${owner.get(key)} and ${topic.id}`,
      );
      owner.set(key, topic.id);
      assert.equal(
        resolveHelpTopic(alias)?.id,
        topic.id,
        `"help with ${alias}" reaches ${topic.id}`,
      );
    }
  }
});

test('audit40: palette stays 561 with registration parity and true README totals', () => {
  const extRoot = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(extRoot, 'package.json'), 'utf8'),
  );
  const declared: string[] = pkg.contributes.commands.map(
    (c: { command: string }) => c.command,
  );
  assert.equal(declared.length, 561, 'no new palette commands in audit40');
  assert.equal(new Set(declared).size, declared.length, 'no duplicates');
  const extensionSource = fs.readFileSync(
    path.join(SRC, 'extension.ts'),
    'utf8',
  );
  const registered = [...extensionSource.matchAll(/register\('([^']+)'/g)].map(
    (m) => `blindCoders.${m[1]}`,
  );
  assert.deepEqual(
    [...registered].sort(),
    [...declared].sort(),
    'declared and registered commands match 1:1',
  );
  const readme = fs.readFileSync(path.join(extRoot, 'README.md'), 'utf8');
  const flat = readme.replace(/\s+/g, ' ');
  const stated = [
    ...flat.matchAll(/(\d+) commands in total/g),
    ...flat.matchAll(/There are (\d+) commands/g),
  ].map((m) => Number(m[1]));
  assert.ok(stated.length >= 90, `README states ${stated.length} totals`);
  for (const total of stated) {
    assert.equal(total, 561, `stale README command total ${total}`);
  }
  const helpSource = fs.readFileSync(path.join(SRC, 'help.ts'), 'utf8');
  assert.match(helpSource, /There are 561 palette commands/);
  assert.doesNotMatch(helpSource, /There are (?:397|398|399) palette/);
});
