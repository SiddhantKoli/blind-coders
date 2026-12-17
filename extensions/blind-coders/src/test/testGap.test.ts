/**
 * Test-gap finder tests — naming conventions per language
 * (TS/JS .test./.spec., Python test_ prefix and _test suffix, Go _test, JVM
 * Test/Tests/Spec suffixes, Ruby _spec, tests/ __tests__/
 * spec/ folders), percent and counts, orphan tests, caps
 * and truncation, excluded folders and secret-looking
 * paths, empty workspaces, spoken honesty (name matching
 * only, coverage not measured), phrases in English,
 * Hinglish and Devanagari Hindi, negations refused,
 * neighbours (coverage reader, run tests, test results,
 * complexity) not hijacked, and help caps. Plain node:test;
 * the editor wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TEST_GAP_FOLDER_CAP,
  TEST_GAP_ORPHAN_CAP,
  TEST_GAP_PATH_CAP,
  TEST_GAP_UNTESTED_CAP,
  analyseTestGaps,
  classifyTestGapPath,
  formatNoWorkspaceForTestGaps,
  formatOrphanTests,
  formatTestGaps,
  formatTestedShare,
} from '../testGapPure';
import { parseVoiceCommand } from '../parser';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';

test('js/ts conventions: .test., .spec., __tests__, cross-extension', () => {
  const report = analyseTestGaps([
    'src/auth.ts',
    'src/auth.test.ts',
    'src/cart.js',
    'src/cart.spec.jsx',
    'src/util/format.ts',
    'src/util/__tests__/format.tsx',
    'src/legacy.ts',
  ]);
  assert.equal(report.sourceCount, 4);
  assert.equal(report.testCount, 3);
  assert.equal(report.testedCount, 3);
  assert.deepEqual(report.untested, ['src/legacy.ts']);
  assert.deepEqual(report.orphans, []);
});

test('python, go, jvm and ruby conventions', () => {
  const report = analyseTestGaps([
    'app/users.py',
    'tests/test_users.py',
    'app/orders.py',
    'app/orders_test.py',
    'pkg/server.go',
    'pkg/server_test.go',
    'src/UserService.java',
    'src/UserServiceTest.java',
    'src/Cart.kt',
    'src/CartTests.kt',
    'lib/invoice.rb',
    'spec/invoice_spec.rb',
    'app/payments.py',
  ]);
  assert.equal(report.sourceCount, 7);
  assert.equal(report.testedCount, 6);
  assert.deepEqual(report.untested, ['app/payments.py']);
  assert.deepEqual(report.orphans, []);
});

test('test folders classify plain names; support files are neither', () => {
  const report = analyseTestGaps([
    'src/auth.ts',
    'tests/auth.ts',
    'tests/helpers.ts',
    'tests/conftest.py',
    'app/__init__.py',
    'app/main.py',
  ]);
  assert.equal(report.sourceCount, 2);
  assert.equal(report.testCount, 1);
  assert.deepEqual(report.untested, ['app/main.py']);
  assert.deepEqual(report.orphans, []);
});

test('similar names are not tests: contest, latest, protest', () => {
  assert.equal(classifyTestGapPath('src/contest.py')?.kind, 'source');
  assert.equal(classifyTestGapPath('src/latest.ts')?.kind, 'source');
  assert.equal(classifyTestGapPath('src/protest.go')?.kind, 'source');
  assert.equal(classifyTestGapPath('src/auth.test.ts')?.stem, 'auth');
  assert.equal(classifyTestGapPath('tests/test_auth.py')?.stem, 'auth');
  assert.equal(classifyTestGapPath('pkg/server_test.go')?.stem, 'server');
});

test('cross-language stems do not match', () => {
  const report = analyseTestGaps(['src/auth.ts', 'tests/test_auth.py']);
  assert.equal(report.testedCount, 0);
  assert.deepEqual(report.untested, ['src/auth.ts']);
  assert.deepEqual(report.orphans, ['tests/test_auth.py']);
});

test('percent, counts and per-folder summary', () => {
  const report = analyseTestGaps([
    'src/a.ts',
    'src/a.test.ts',
    'src/b.ts',
    'lib/c.ts',
    'lib/d.ts',
    'lib/d.test.ts',
  ]);
  assert.equal(report.sourceCount, 4);
  assert.equal(report.testedCount, 2);
  assert.equal(report.testedPercent, 50);
  assert.deepEqual(report.folders, [
    { folder: 'lib', sourceCount: 2, testedCount: 1, untestedCount: 1 },
    { folder: 'src', sourceCount: 2, testedCount: 1, untestedCount: 1 },
  ]);
  const spoken = formatTestedShare(report);
  assert.match(spoken, /^2 of 4 source files/);
  assert.match(spoken, /which is 50 percent/);
  assert.match(spoken, /By folder: lib: 1 of 2 tested; src: 1 of 2 tested/);
  assert.match(spoken, /name matching only/);
  assert.match(spoken, /coverage was not measured/);
  assert.match(spoken, /what is the test coverage/);
});

test('untested ranking: shallower first, then longer names', () => {
  const report = analyseTestGaps([
    'src/deep/nested/leaf.ts',
    'src/short.ts',
    'src/longername.ts',
    'top.ts',
  ]);
  assert.deepEqual(report.untested, [
    'top.ts',
    'src/longername.ts',
    'src/short.ts',
    'src/deep/nested/leaf.ts',
  ]);
  assert.match(formatTestGaps(report), /shallower paths first/);
});

test('orphan tests are named, with the integration caveat', () => {
  const report = analyseTestGaps([
    'src/auth.ts',
    'src/auth.test.ts',
    'src/ghost.test.ts',
    'tests/test_vanished.py',
  ]);
  assert.deepEqual(report.orphans, [
    'src/ghost.test.ts',
    'tests/test_vanished.py',
  ]);
  const spoken = formatOrphanTests(report);
  assert.match(spoken, /^2 of 3 test files are orphans/);
  assert.match(spoken, /integration tests/);
  const none = analyseTestGaps(['src/auth.ts', 'src/auth.test.ts']);
  assert.match(formatOrphanTests(none), /^No orphan tests/);
  const noTests = analyseTestGaps(['src/auth.ts']);
  assert.match(formatOrphanTests(noTests), /no test files/);
});

test('all tested and empty workspaces are answered honestly', () => {
  const all = analyseTestGaps(['src/a.ts', 'src/a.test.ts']);
  assert.match(formatTestGaps(all), /^Good news: all 1 source files/);
  const empty = analyseTestGaps([]);
  assert.equal(empty.sourceCount, 0);
  assert.equal(empty.testedPercent, 0);
  assert.match(formatTestGaps(empty), /no source files/);
  assert.match(formatTestedShare(empty), /no source files/);
  assert.match(formatNoWorkspaceForTestGaps(), /No workspace is open/);
  assert.match(formatNoWorkspaceForTestGaps('hi'), /कोई workspace खुला नहीं है/);
});

test('excluded folders, non-source and secret paths never count', () => {
  const report = analyseTestGaps([
    'node_modules/pkg/index.js',
    '.git/hooks/sample.py',
    'dist/bundle.js',
    'out/main.js',
    'vendor/lib.go',
    'README.md',
    'package.json',
    'src/types.d.ts',
    'src/app.min.js',
    'src/secretKeys.ts',
    'src/credentials.ts',
    '.env',
    'src/real.ts',
  ]);
  assert.equal(report.sourceCount, 1);
  assert.deepEqual(report.untested, ['src/real.ts']);
  const spoken = formatTestGaps(report);
  assert.doesNotMatch(spoken, /secretKeys|credentials|node_modules/);
});

test('caps: untested, orphans, folders and path truncation', () => {
  const many = Array.from(
    { length: TEST_GAP_UNTESTED_CAP + 3 },
    (_, i) => `src/mod${i}.ts`,
  );
  const report = analyseTestGaps(many);
  const spoken = formatTestGaps(report);
  assert.match(spoken, new RegExp(`and 3 more`));

  const orphans = Array.from(
    { length: TEST_GAP_ORPHAN_CAP + 2 },
    (_, i) => `src/ghost${i}.test.ts`,
  );
  assert.match(formatOrphanTests(analyseTestGaps(orphans)), /and 2 more/);

  const folders = Array.from(
    { length: TEST_GAP_FOLDER_CAP + 2 },
    (_, i) => `folder${i}/file.ts`,
  );
  assert.match(formatTestedShare(analyseTestGaps(folders)), /2 more folders/);

  const huge = Array.from(
    { length: TEST_GAP_PATH_CAP + 5 },
    (_, i) => `src/file${i}.ts`,
  );
  const truncated = analyseTestGaps(huge);
  assert.equal(truncated.truncated, true);
  assert.equal(truncated.sourceCount, TEST_GAP_PATH_CAP);
  assert.match(formatTestGaps(truncated), /only the first 5000 paths/);
});

test('duplicates and windows separators are normalised', () => {
  const report = analyseTestGaps([
    'src\\auth.ts',
    'src/auth.ts',
    'src\\auth.test.ts',
  ]);
  assert.equal(report.sourceCount, 1);
  assert.equal(report.testedCount, 1);
});

test('hindi answers are devanagari', () => {
  const report = analyseTestGaps([
    'src/auth.ts',
    'src/cart.ts',
    'src/cart.test.ts',
    'src/ghost.test.ts',
  ]);
  assert.match(formatTestGaps(report, 'hi'), /के नाम से मिलता कोई test file नहीं है/);
  assert.match(formatTestGaps(report, 'hi'), /सिर्फ़ नाम मिलान है/);
  assert.match(formatTestedShare(report, 'hi'), /50 percent/);
  assert.match(formatTestedShare(report, 'hi'), /source files में से 1/);
  assert.match(formatOrphanTests(report, 'hi'), /orphan हैं/);
});

test('phrases parse: english', () => {
  for (const phrase of [
    'which files have no tests',
    'find test gaps',
    'test gaps',
    'which files are untested',
    'list files with no tests',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'testGapList', language: 'en' },
      phrase,
    );
  }
  for (const phrase of [
    'how much of this project has tests',
    'how many files have tests',
    'what percent of files have tests',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'testGapShare', language: 'en' },
      phrase,
    );
  }
  for (const phrase of [
    'are there orphan tests',
    'list orphan tests',
    'which tests have no source file',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'testGapOrphans', language: 'en' },
      phrase,
    );
  }
});

test('phrases parse: hinglish and devanagari answer in hindi', () => {
  assert.deepEqual(parseVoiceCommand('kaunsi files ke tests nahi hain'), {
    type: 'testGapList',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('test gaps batao'), {
    type: 'testGapList',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('कौनसी फ़ाइलों के tests नहीं हैं'), {
    type: 'testGapList',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('test gaps बताओ'), {
    type: 'testGapList',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('kitni files ke tests hain'), {
    type: 'testGapShare',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('project का कितना हिस्सा tested है'), {
    type: 'testGapShare',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('orphan tests hain kya'), {
    type: 'testGapOrphans',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('orphan tests बताओ'), {
    type: 'testGapOrphans',
    language: 'hi',
  });
});

test('negations are refused, never read as the command', () => {
  for (const phrase of [
    'do not find test gaps',
    'do not tell me which files have no tests',
    "don't list orphan tests",
    'never show test gaps',
    'test gaps mat batao',
    'orphan tests mat batao',
    'test gaps मत बताओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('neighbours are not hijacked', () => {
  assert.deepEqual(parseVoiceCommand('what is the test coverage'), {
    type: 'coverageSummary',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('which files have no coverage'), {
    type: 'coverageNoFiles',
    language: 'en',
  });
  assert.equal(parseVoiceCommand('run tests').type, 'runTests');
  assert.equal(parseVoiceCommand('which tests failed').type, 'readTestResults');
  assert.equal(
    parseVoiceCommand('test summary history').type,
    'testSummaryHistory',
  );
  assert.equal(
    parseVoiceCommand('how complex is this file').type,
    'complexityFile',
  );
  // A negated neighbour carries no gap wording and keeps
  // its own path; it is never read as a test-gap command.
  assert.notEqual(parseVoiceCommand('do not run tests').type, 'testGapList');
  assert.notEqual(
    parseVoiceCommand('generate tests for this function').type,
    'testGapList',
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
  assert.equal(resolveHelpTopic('test gaps')?.id, 'running');
  assert.equal(resolveHelpTopic('orphan tests')?.id, 'running');
  assert.equal(resolveHelpTopic('untested files')?.id, 'running');
  assert.equal(resolveHelpTopic('files with no tests')?.id, 'running');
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

test('audit39: credential-shaped paths are never spoken', () => {
  const token = 'sk-live-ABCDEFGHIJKLMNOP1234567890';
  const report = analyseTestGaps([`src/${token}.ts`, 'src/a.ts']);
  assert.ok(!JSON.stringify(report).includes(token));
  assert.ok(!formatTestGaps(report).includes(token));
});
