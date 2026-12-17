/**
 * Test-results triage reader tests — JUnit XML and JSON
 * (vitest/jest-style and simple arrays) fixtures with pass /
 * fail / error / skipped / slowest, malformed and unknown-shape
 * files refused honestly, secret redaction, caps, spoken triage
 * in English and Hindi (Devanagari), and phrase parsing with
 * negations refused and neighbours (run tests, coverage, the
 * test runner, the workflow planner, the bare terminal
 * test-results phrases) not hijacked. Plain node:test; the
 * workspace wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  FAILURES_SPOKEN,
  formatFailedTests,
  formatMalformedTestResultsFile,
  formatNoTestResultsFile,
  formatSlowestTests,
  formatTestResultsSummary,
  isTestResultsFileName,
  MAX_FAILURES_KEPT,
  MAX_MESSAGE_CHARS,
  MAX_TEST_RESULTS_BYTES,
  parseTestResultsFile,
  redactFailureText,
  SLOWEST_SPOKEN,
  summarizeFailureMessage,
} from '../testResultsFilePure';
import type { TestResultsReport } from '../testResultsFilePure';
import { parseVoiceCommand } from '../parser';
import { formatHelp, HELP_TOPICS } from '../help';

const JUNIT = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites>
  <testsuite name="auth" tests="4" failures="1" errors="1" skipped="1" time="3.5">
    <testcase classname="auth.test" name="login works" time="0.25"/>
    <testcase classname="auth.test" name="login rejects a bad password" time="2.5">
      <failure message="expected 401 to be 200">AssertionError: expected 401
        at auth.test.js:10 password=hunter2secret</failure>
    </testcase>
    <testcase classname="auth.test" name="token refresh" time="0.5">
      <error message="connect ECONNREFUSED">Error: connect ECONNREFUSED
        at net.js:1</error>
    </testcase>
    <testcase classname="auth.test" name="sso login" time="0">
      <skipped/>
    </testcase>
    <testcase classname="util.test" name="adds numbers" time="1.25"/>
  </testsuite>
</testsuites>`;

function reportOf(text: string, name?: string): TestResultsReport {
  const parsed = parseTestResultsFile(text, name);
  assert.equal(parsed.kind, 'report');
  return (parsed as { kind: 'report'; report: TestResultsReport }).report;
}

test('junit: totals, groups, slowest and first failure', () => {
  const report = reportOf(JUNIT, 'junit.xml');
  assert.equal(report.format, 'junit-xml');
  assert.equal(report.sourceName, 'junit.xml');
  assert.equal(report.total, 5);
  assert.equal(report.passed, 2);
  assert.equal(report.failed, 1);
  assert.equal(report.errors, 1);
  assert.equal(report.skipped, 1);
  assert.deepEqual(report.failureGroups, [{ group: 'auth.test', count: 2 }]);
  assert.equal(report.firstFailure?.name, 'login rejects a bad password');
  assert.equal(report.firstFailure?.message, 'expected 401 to be 200');
  assert.equal(report.slowest[0].name, 'login rejects a bad password');
  assert.equal(report.slowest[0].durationSeconds, 2.5);
  assert.equal(report.slowest[1].name, 'adds numbers');
  const spoken = formatTestResultsSummary(report);
  assert.match(
    spoken,
    /^Test results from junit\.xml\. 5 tests: 2 passed, 1 failed, 1 error, 1 skipped\./,
  );
  assert.match(spoken, /Failures grouped by file or class: auth\.test 2\./);
  assert.match(
    spoken,
    /First failure: login rejects a bad password — expected 401 to be 200\./,
  );
  assert.match(spoken, /Slowest: login rejects a bad password \(2\.5 seconds\)/);
  assert.match(spoken, /I only read the results file; I did not run tests\./);
  const failed = formatFailedTests(report);
  assert.match(failed, /^2 tests failed or errored: login rejects a bad password — expected 401 to be 200; token refresh \(error\) — connect ECONNREFUSED\./);
  const slowest = formatSlowestTests(report);
  assert.match(
    slowest,
    /^Slowest tests: login rejects a bad password \(2\.5 seconds\), adds numbers \(1\.25 seconds\), token refresh \(0\.5 seconds\)/,
  );
});

test('junit: aggregate-only suite totals, entities and CDATA', () => {
  const aggregate = reportOf(
    '<testsuite name="all" tests="10" failures="2" errors="1" skipped="3" time="4"/>',
  );
  assert.equal(aggregate.total, 10);
  assert.equal(aggregate.passed, 4);
  assert.equal(aggregate.failed, 2);
  assert.equal(aggregate.durationSeconds, 4);
  const entities = reportOf(
    '<testsuite><testcase classname="a" name="x &amp; y" time="0.1">' +
      '<failure><![CDATA[expected <div> to exist\nsecond line]]></failure>' +
      '</testcase></testsuite>',
  );
  assert.equal(entities.firstFailure?.name, 'x & y');
  assert.equal(entities.firstFailure?.message, 'expected <div> to exist');
});

test('jest/vitest json: assertionResults, durations in ms, suite error', () => {
  const report = reportOf(
    JSON.stringify({
      numTotalTests: 4,
      numPassedTests: 1,
      numFailedTests: 1,
      testResults: [
        {
          name: '/workspace/src/auth.test.js',
          assertionResults: [
            { ancestorTitles: ['auth'], title: 'login works', status: 'passed', duration: 250 },
            {
              ancestorTitles: ['auth'],
              title: 'login rejects',
              status: 'failed',
              duration: 3000,
              failureMessages: ['expected 401 to be 200\n at auth.test.js:10'],
            },
            { title: 'sso', status: 'pending', duration: 0 },
          ],
        },
        {
          name: '/workspace/src/broken.test.js',
          status: 'failed',
          message: 'Cannot find module ./missing\n at loader.js:1',
          assertionResults: [],
        },
      ],
    }),
    'test-results.json',
  );
  assert.equal(report.format, 'jest-json');
  assert.equal(report.total, 4);
  assert.equal(report.passed, 1);
  assert.equal(report.failed, 1);
  assert.equal(report.errors, 1);
  assert.equal(report.skipped, 1);
  assert.equal(report.firstFailure?.name, 'auth login rejects');
  assert.equal(report.slowest[0].durationSeconds, 3);
  assert.deepEqual(
    report.failureGroups.map((g) => g.group).sort(),
    ['/workspace/src/auth.test.js', '/workspace/src/broken.test.js'],
  );
  assert.match(formatTestResultsSummary(report), /auth\.test\.js 1/);
});

test('simple json arrays and wrapped lists', () => {
  const report = reportOf(
    JSON.stringify([
      { name: 'adds', status: 'passed', time: 0.1, file: 'math.test.js' },
      { name: 'subtracts', status: 'failed', durationMs: 2000, file: 'math.test.js', message: 'expected 1 to be 2' },
      { name: 'divides', result: 'skipped' },
    ]),
  );
  assert.equal(report.format, 'json-array');
  assert.equal(report.total, 3);
  assert.equal(report.slowest[0].name, 'subtracts');
  assert.equal(report.slowest[0].durationSeconds, 2);
  const wrapped = reportOf(
    JSON.stringify({ tests: [{ title: 'only', state: 'error', error: { message: 'boom' } }] }),
  );
  assert.equal(wrapped.errors, 1);
  assert.equal(wrapped.firstFailure?.message, 'boom');
});

test('malformed, unknown shape and too-large are named honestly', () => {
  assert.equal(parseTestResultsFile('<testsuites><testsuite><testcase name="x">').kind, 'malformed');
  assert.equal(parseTestResultsFile('not a results file').kind, 'malformed');
  assert.equal(parseTestResultsFile('{not json').kind, 'malformed');
  assert.equal(parseTestResultsFile('<html><body>hi</body></html>').kind, 'malformed');
  assert.equal(
    parseTestResultsFile(JSON.stringify({ coverage: { lines: 90 } })).kind,
    'unknown-shape',
  );
  assert.equal(
    parseTestResultsFile(JSON.stringify([{ name: 'x' }])).kind,
    'unknown-shape',
  );
  assert.equal(
    parseTestResultsFile('x'.repeat(MAX_TEST_RESULTS_BYTES + 1)).kind,
    'too-large',
  );
  assert.match(
    formatMalformedTestResultsFile('junit.xml', 'malformed'),
    /I found junit\.xml, but I could not read it; it looks malformed/,
  );
  assert.match(
    formatMalformedTestResultsFile('results.json', 'unknown-shape'),
    /do not recognize its JSON shape/,
  );
  assert.match(
    formatMalformedTestResultsFile('big.xml', 'too-large'),
    /larger than 1 MB/,
  );
  assert.match(
    formatNoTestResultsFile(['test-results.xml', 'reports/junit.xml']),
    /I looked in the workspace for: test-results\.xml, reports\/junit\.xml\. I never run tests/,
  );
});

test('redaction: assignments, bearer, credential urls, opaque blobs', () => {
  const cases: Array<[string, RegExp]> = [
    ['login failed password=hunter2secret', /password=\[redacted\]/],
    ['token: abcdef123456 rejected', /token: \[redacted\]/],
    ['"api_key": "sk-live-1234567890"', /api_key": \[redacted\]/],
    ['Authorization: Bearer abcdef123456', /Bearer \[redacted\]/],
    ['GET https://user:s3cretpass@example.com/x failed', /https:\/\/\[redacted\]@example\.com/],
    ['blob a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6 end', /blob \[redacted\] end/],
    ['key=ghp_1234567890abcdefghijklmnopqrstuv', /\[redacted\]/],
  ];
  for (const [input, pattern] of cases) {
    const out = redactFailureText(input);
    assert.match(out, pattern, input);
    assert.doesNotMatch(out, /hunter2|s3cret|abcdef123456|a1b2c3d4/, input);
  }
  // Ordinary failure text survives untouched.
  assert.equal(
    redactFailureText('expected loginForm to be visible in auth.test.js'),
    'expected loginForm to be visible in auth.test.js',
  );
  // First line only, capped.
  const summary = summarizeFailureMessage(`first ${'x'.repeat(300)}\nsecond line`);
  assert.ok(summary);
  assert.ok(summary.length <= MAX_MESSAGE_CHARS);
  assert.doesNotMatch(summary, /second/);
});

test('caps: totals cover all, kept and spoken rows are bounded', () => {
  const items = Array.from({ length: 80 }, (_, i) => ({
    name: `failing test ${i}`,
    status: 'failed',
    file: `file${i % 30}.test.js`,
    durationMs: i * 100,
    message: `reason ${i}`,
  }));
  const report = reportOf(JSON.stringify(items));
  assert.equal(report.total, 80);
  assert.equal(report.failed, 80);
  assert.equal(report.failures.length, MAX_FAILURES_KEPT);
  assert.equal(report.truncated, true);
  const spoken = formatFailedTests(report);
  assert.match(spoken, new RegExp(`and ${80 - FAILURES_SPOKEN} more`));
  assert.doesNotMatch(spoken, /failing test 20/);
  const slowest = formatSlowestTests(report);
  assert.match(slowest, /failing test 79/);
  assert.equal(
    (slowest.match(/failing test \d+/g) ?? []).length,
    SLOWEST_SPOKEN,
  );
});

test('hindi answers are Devanagari', () => {
  const report = reportOf(JUNIT, 'junit.xml');
  const summary = formatTestResultsSummary(report, 'hi');
  assert.match(summary, /टेस्ट रिज़ल्ट/);
  assert.match(summary, /कुल 5 टेस्ट: 2 पास, 1 फेल, 1 एरर, 1 स्किप/);
  assert.match(summary, /मैंने सिर्फ रिज़ल्ट फ़ाइल पढ़ी है, टेस्ट नहीं चलाए/);
  assert.match(formatFailedTests(report, 'hi'), /टेस्ट फेल या एरर हुए/);
  assert.match(formatSlowestTests(report, 'hi'), /सबसे धीमे टेस्ट/);
  assert.match(
    formatNoTestResultsFile(['test-results.xml'], 'hi'),
    /कोई टेस्ट रिज़ल्ट फ़ाइल नहीं मिली/,
  );
});

test('results file names are recognized, others are not', () => {
  for (const name of [
    'test-results.xml',
    'junit.xml',
    'reports/test-results.json',
    'test-results/junit.xml',
    'results.json',
    'vitest-results.json',
  ]) {
    assert.equal(isTestResultsFileName(name), true, name);
  }
  for (const name of ['auth.test.js', 'coverage-summary.json', 'package.json', 'results.md']) {
    assert.equal(isTestResultsFileName(name), false, name);
  }
});

test('phrases: summary, failures and slowest in en, hinglish, devanagari', () => {
  assert.deepEqual(parseVoiceCommand('explain these test results'), {
    type: 'testResultsFileSummary',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('how did the tests do'), {
    type: 'testResultsFileSummary',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what tests failed in the results file'),
    { type: 'testResultsFileFailures', language: 'en' },
  );
  assert.deepEqual(parseVoiceCommand('what were the slowest tests'), {
    type: 'testResultsFileSlowest',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('test results samjhao'), {
    type: 'testResultsFileSummary',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('results file mein kaun se tests fail hue'),
    { type: 'testResultsFileFailures', language: 'hi' },
  );
  assert.deepEqual(parseVoiceCommand('sabse slow tests batao'), {
    type: 'testResultsFileSlowest',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('टेस्ट रिज़ल्ट समझाओ'), {
    type: 'testResultsFileSummary',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('रिज़ल्ट फ़ाइल में कौन से टेस्ट फेल हुए'),
    { type: 'testResultsFileFailures', language: 'hi' },
  );
  assert.deepEqual(parseVoiceCommand('सबसे धीमे टेस्ट बताओ'), {
    type: 'testResultsFileSlowest',
    language: 'hi',
  });
});

test('negations are refused, never read as the command', () => {
  for (const phrase of [
    'do not explain these test results',
    "don't read the test results file",
    'never explain the test results',
    'test results mat samjhao',
    'slowest tests mat batao',
    'टेस्ट रिज़ल्ट मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('neighbours are not hijacked', () => {
  // The bare terminal phrases still read captured output.
  assert.equal(parseVoiceCommand('which tests failed').type, 'readTestResults');
  assert.equal(parseVoiceCommand('what tests failed').type, 'readTestResults');
  assert.equal(parseVoiceCommand('test results').type, 'readTestResults');
  assert.equal(parseVoiceCommand('how did the tests go').type, 'readTestResults');
  assert.equal(parseVoiceCommand('kaun se test fail hue').type, 'readTestResults');
  // Running tests and the test runner keep theirs.
  assert.equal(parseVoiceCommand('run tests').type, 'runTests');
  assert.notEqual(
    parseVoiceCommand('rerun the failed tests').type,
    'testResultsFileFailures',
  );
  assert.notEqual(
    parseVoiceCommand('test summary history').type,
    'testResultsFileSummary',
  );
  assert.notEqual(
    parseVoiceCommand('previous test results').type,
    'testResultsFileSummary',
  );
  // Coverage and the workflow planner keep theirs.
  assert.equal(
    parseVoiceCommand('what is the test coverage').type,
    'coverageSummary',
  );
  assert.equal(
    parseVoiceCommand('plan how to fix this error').type,
    'workflowPlan',
  );
  assert.equal(parseVoiceCommand('help with test results file').type, 'help');
});

test('help: aliases reach running/testing, lengths under cap, aliases unique', () => {
  assert.match(formatHelp('test results file'), /Help with running and testing/);
  assert.match(formatHelp('junit'), /Help with running and testing/);
  assert.match(formatHelp('slowest tests'), /Help with running and testing/);
  assert.equal(formatHelp().length, 492);
  for (const topic of HELP_TOPICS) {
    assert.ok(
      formatHelp(topic.id).length < 500,
      `${topic.id} help stays under 500`,
    );
  }
  const aliases = HELP_TOPICS.flatMap((topic) => topic.aliases);
  assert.equal(new Set(aliases).size, aliases.length, 'aliases unique');
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const count = pkg.contributes.commands.length;
  assert.equal(count, 531);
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
  assert.match(readme, /Test-results triage reader/);
});
