/**
 * Test-names outline reader tests — nested JS suites with
 * skip/only/todo/duplicates, Python classes and pytest
 * marks, Go TestX with t.Run subtests, Rust #[test],
 * empty/no-tests honesty, outline caps with remainder,
 * secret-looking names redacted, phrases in English,
 * Hinglish and Devanagari Hindi, negations refused,
 * neighbours (run tests, test results/gap/coverage,
 * outline/symbols, list functions) not hijacked, and help
 * caps. Plain node:test; the editor wiring is covered end
 * to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  TEST_NAMES_CASE_CAP,
  TEST_NAMES_NAME_CAP,
  analyseTestNames,
  formatNoFileForTestNames,
  formatSkippedFocused,
  formatTestCount,
  formatTestOutline,
  speakableTestName,
} from '../testNamesPure';
import { parseVoiceCommand } from '../parser';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';

const JS_FIXTURE = `
import { describe, it, expect } from 'vitest';
// describe('commented out', () => { it('ghost', () => {}); });
const s = "it('in a string', () => {})";
describe('auth', () => {
  it('logs in with a good password', () => {});
  it.skip('logs in with SSO', () => {});
  describe('login form', () => {
    it('shows an error for a bad password', () => {});
    it.only('focuses the email field', () => {});
    it.todo('remembers the user');
    it('shows an error for a bad password', () => {});
  });
  test('logs out', () => {});
});
xdescribe('legacy auth', () => {
  it('old login works', () => {});
});
describe('empty suite', () => {});
`;

test('JS: nested outline with skip, only, todo and duplicates', () => {
  const report = analyseTestNames(JS_FIXTURE, 'auth.test.ts');
  assert.equal(report.syntax, 'js');
  assert.equal(report.suiteCount, 4);
  assert.equal(report.caseCount, 8);
  // it.skip + the case inside xdescribe (inherited).
  assert.equal(report.skippedCount, 2);
  assert.equal(report.onlyCount, 1);
  assert.equal(report.todoCount, 1);
  assert.deepEqual(report.duplicates, [
    { name: 'shows an error for a bad password', count: 2 },
  ]);
  // Nesting: login form sits inside auth, with its 4 cases.
  const auth = report.roots.find((node) => node.name === 'auth');
  assert.ok(auth);
  const loginForm = auth.children.find(
    (node) => node.name === 'login form',
  );
  assert.ok(loginForm);
  assert.equal(loginForm.children.length, 4);
  // Comment/string ghosts are not tests.
  const outline = formatTestOutline(report, 'auth.test.ts');
  assert.doesNotMatch(outline, /commented out|ghost|in a string/);
  assert.match(
    outline,
    /^auth\.test\.ts has 8 tests in 4 suites \(2 skipped, 1 focused with only, 1 todo\)\. Outline: suite "auth": "logs in with a good password"; "logs in with SSO" \(skipped\); suite "login form":/,
  );
  assert.match(outline, /Duplicate test names: "shows an error for a bad password" \(2 times\)\./);
  assert.match(outline, /Warning: a focused only test is present, so in CI only that test runs/);
});

test('JS: count and flagged answers name the flagged tests', () => {
  const report = analyseTestNames(JS_FIXTURE, 'auth.test.ts');
  assert.match(
    formatTestCount(report, 'auth.test.ts'),
    /^auth\.test\.ts has 8 tests in 4 suites: 2 skipped, 1 focused with only, 1 todo\./,
  );
  const flags = formatSkippedFocused(report, 'auth.test.ts');
  assert.match(flags, /Focused with only: 1: "focuses the email field"\./);
  assert.match(flags, /Skipped: 2: "logs in with SSO", "old login works"\./);
  assert.match(flags, /Todo: 1: "remembers the user"\./);
  assert.match(flags, /Warning: a focused only test/);
});

test('JS: Playwright test.describe and .each tables', () => {
  const report = analyseTestNames(
    [
      "test.describe('checkout', () => {",
      "  test('pays by card', async () => {});",
      '});',
      "it.each([[1, 2]])('adds %i and %i', () => {});",
      "fit('focused case', () => {});",
    ].join('\n'),
    'checkout.spec.ts',
  );
  assert.equal(report.suiteCount, 1);
  assert.equal(report.caseCount, 3);
  assert.equal(report.onlyCount, 1);
});

const PY_FIXTURE = `
import pytest

class TestLogin:
    def test_good_password(self):
        pass

    @pytest.mark.skip(reason="sso not ready")
    def test_sso_login(self):
        pass

    @pytest.mark.xfail
    def test_biometric_login(self):
        pass

def test_top_level():
    pass

class Helper:
    def test_not_collected_by_class_name(self):
        pass
`;

test('Python: Test classes, def test_*, skip and xfail marks', () => {
  const report = analyseTestNames(PY_FIXTURE, 'test_login.py');
  assert.equal(report.syntax, 'python');
  assert.equal(report.suiteCount, 1);
  // 3 in the class + top-level + the Helper method (named
  // test_*, so honestly reported even if pytest would not
  // collect the class).
  assert.equal(report.caseCount, 5);
  assert.equal(report.skippedCount, 1);
  assert.equal(report.xfailCount, 1);
  const outline = formatTestOutline(report, 'test_login.py');
  assert.match(outline, /suite "TestLogin": "test_good_password"; "test_sso_login" \(skipped\); "test_biometric_login" \(expected to fail\)/);
  assert.match(
    formatSkippedFocused(report, 'test_login.py'),
    /Expected to fail: 1: "test_biometric_login"\./,
  );
});

const GO_FIXTURE = `
package auth

import "testing"

func TestLogin(t *testing.T) {
\tt.Run("good password", func(t *testing.T) {})
\tt.Run("bad password", func(t *testing.T) {})
}

func TestSSO(t *testing.T) {
\tt.Skip("not ready")
}

func helper() {}
`;

test('Go: TestX functions, t.Run subtests, t.Skip', () => {
  const report = analyseTestNames(GO_FIXTURE, 'auth_test.go');
  assert.equal(report.syntax, 'go');
  assert.equal(report.caseCount, 4);
  assert.equal(report.skippedCount, 1);
  const outline = formatTestOutline(report, 'auth_test.go');
  assert.match(outline, /"TestLogin"\. "good password"\. "bad password"\. "TestSSO" \(skipped\)/);
});

test('Rust: #[test] functions, #[ignore], test module suite', () => {
  const report = analyseTestNames(
    [
      '#[cfg(test)]',
      'mod tests {',
      '    #[test]',
      '    fn login_works() {}',
      '    #[test]',
      '    #[ignore]',
      '    fn sso_works() {}',
      '    fn helper() {}',
      '}',
    ].join('\n'),
    'auth.rs',
  );
  assert.equal(report.syntax, 'rust');
  assert.equal(report.suiteCount, 1);
  assert.equal(report.caseCount, 2);
  assert.equal(report.skippedCount, 1);
  assert.match(
    formatTestOutline(report, 'auth.rs'),
    /suite "tests": "login_works"; "sso_works" \(skipped\)/,
  );
});

test('empty and no-tests files are honest, never invented', () => {
  for (const [text, name] of [
    ['', 'empty.test.ts'],
    ['export const add = (a: number, b: number) => a + b;', 'math.ts'],
    ['def helper():\n    pass\n', 'util.py'],
  ] as const) {
    const report = analyseTestNames(text, name);
    assert.equal(report.caseCount, 0, name);
    assert.match(
      formatTestOutline(report, name),
      new RegExp(`^No tests found in ${name.replace('.', '\\.')}\\.`),
    );
    assert.match(formatTestCount(report, name), /names generated at runtime are invisible/);
    assert.match(formatSkippedFocused(report, name), /^No tests found/);
  }
  assert.match(formatNoFileForTestNames(), /No file is open/);
  assert.match(formatNoFileForTestNames('hi'), /कोई file खुली नहीं है/);
});

test('caps: outline speaks a bounded number, counts the rest', () => {
  const many = Array.from(
    { length: TEST_NAMES_CASE_CAP + 7 },
    (_, i) => `it('case number ${i}', () => {});`,
  ).join('\n');
  const report = analyseTestNames(many, 'many.test.ts');
  assert.equal(report.caseCount, TEST_NAMES_CASE_CAP + 7);
  const outline = formatTestOutline(report, 'many.test.ts');
  assert.match(outline, /Plus 7 more tests not read out\./);
  assert.doesNotMatch(outline, /case number 36/);
  // Flag lists cap too.
  const skipped = Array.from(
    { length: 20 },
    (_, i) => `it.skip('skipped case ${i}', () => {});`,
  ).join('\n');
  const flags = formatSkippedFocused(
    analyseTestNames(skipped, 's.test.ts'),
    's.test.ts',
  );
  assert.match(flags, /Skipped: 20:/);
  assert.match(flags, /and 5 more\./);
});

test('secret-looking test names are redacted and capped', () => {
  const report = analyseTestNames(
    [
      "it('uses api_key=supersecretvalue123 to log in', () => {});",
      "it('rejects token ghp_1234567890abcdefghijklmnopqrstuv', () => {});",
      `it('${'a very long test name '.repeat(10)}', () => {});`,
    ].join('\n'),
    'secrets.test.ts',
  );
  const outline = formatTestOutline(report, 'secrets.test.ts');
  assert.doesNotMatch(outline, /supersecretvalue123/);
  assert.doesNotMatch(outline, /ghp_/);
  assert.match(outline, /\[redacted\]/);
  for (const node of report.roots) {
    assert.ok(node.name.length <= TEST_NAMES_NAME_CAP, node.name);
  }
  assert.equal(speakableTestName('   '), '(unnamed test)');
});

test('Hindi answers are Devanagari', () => {
  const report = analyseTestNames(JS_FIXTURE, 'auth.test.ts');
  const outline = formatTestOutline(report, 'auth.test.ts', 'hi');
  assert.match(outline, /^auth\.test\.ts में 8 tests हैं, 4 suites में/);
  assert.match(outline, /चेतावनी: focused \(only\) test मौजूद है/);
  assert.match(
    formatTestCount(report, 'auth.test.ts', 'hi'),
    /कुल 8 tests हैं/,
  );
  assert.match(
    formatSkippedFocused(report, 'auth.test.ts', 'hi'),
    /flagged tests हैं/,
  );
});

test('phrases: English, Hinglish and Devanagari', () => {
  for (const phrase of [
    'what tests are in this file',
    'outline the tests here',
    'list the tests in this file',
    'what does this test file test',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'testNamesOutline', language: 'en' },
      phrase,
    );
  }
  assert.deepEqual(parseVoiceCommand('how many tests are in this file'), {
    type: 'testNamesCount',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('any skipped or focused tests here'),
    { type: 'testNamesFlags', language: 'en' },
  );
  for (const phrase of [
    'is file mein kaun se tests hain',
    'tests ki outline batao',
    'इस file में कौन से tests हैं',
    'tests की outline बताओ',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'testNamesOutline', language: 'hi' },
      phrase,
    );
  }
  assert.deepEqual(parseVoiceCommand('is file mein kitne tests hain'), {
    type: 'testNamesCount',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('इस file में कितने tests हैं'), {
    type: 'testNamesCount',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('koi skipped ya focused test hai kya'),
    { type: 'testNamesFlags', language: 'hi' },
  );
  assert.deepEqual(
    parseVoiceCommand('कोई skipped या focused test है क्या'),
    { type: 'testNamesFlags', language: 'hi' },
  );
});

test('negations are refused, never read as the command', () => {
  for (const phrase of [
    'do not outline the tests in this file',
    "don't tell me what tests are in this file",
    'never list the tests in this file',
    'is file ke tests mat batao',
    'tests ki outline mat batao',
    'इस file के tests मत बताओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('neighbours are not hijacked', () => {
  assert.equal(parseVoiceCommand('run tests').type, 'runTests');
  assert.notEqual(
    parseVoiceCommand('run tests in this file').type,
    'testNamesOutline',
  );
  assert.notEqual(
    parseVoiceCommand('which tests failed').type,
    'testNamesFlags',
  );
  assert.notEqual(
    parseVoiceCommand('test summary history').type,
    'testNamesCount',
  );
  assert.equal(
    parseVoiceCommand('which files have no tests').type,
    'testGapList',
  );
  assert.notEqual(
    parseVoiceCommand('what is the test coverage').type,
    'testNamesCount',
  );
  assert.equal(parseVoiceCommand('file outline').type, 'fileOutline');
  assert.equal(parseVoiceCommand('list functions').type, 'listFunctions');
  assert.notEqual(
    parseVoiceCommand('ask the codebase where is login').type,
    'testNamesOutline',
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
  assert.equal(resolveHelpTopic('test names')?.id, 'running');
  assert.equal(resolveHelpTopic('test outline')?.id, 'running');
  assert.equal(resolveHelpTopic('skipped tests')?.id, 'running');
  assert.equal(resolveHelpTopic('focused tests')?.id, 'running');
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

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const count = pkg.contributes.commands.length;
  assert.equal(count, 558);
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const flat = readme.replace(/\s+/g, ' ');
  const stated = [
    ...flat.matchAll(/(\d+) commands in total/g),
    ...flat.matchAll(/There are (\d+) commands/g),
  ].map((match) => Number(match[1]));
  assert.ok(stated.length > 10, 'README states the total repeatedly');
  for (const total of stated) {
    assert.equal(total, count, 'every stated total is the real count');
  }
  assert.match(readme, /Test-names outline by voice/);
});
