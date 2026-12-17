/**
 * Test coverage reader tests — istanbul summary and final, lcov
 * and cobertura parsers on fixtures, malformed reports refused,
 * huge reports capped with totals intact, spoken summary / this
 * file / no-coverage lists in English and Hindi, and phrase
 * parsing with negations refused and neighbours (run tests, test
 * summary history, help) not hijacked. Plain node:test; the
 * workspace wiring is covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findFileCoverage,
  formatCoverageSummary,
  formatFileCoverage,
  formatMalformedCoverageReport,
  formatNoCoverageFiles,
  formatNoCoverageReport,
  MAX_COVERAGE_FILES,
  parseCobertura,
  parseCoverageReport,
  parseIstanbulFinal,
  parseIstanbulSummary,
  parseLcov,
} from '../coveragePure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const m = (total: number, covered: number) => ({
  total,
  covered,
  skipped: 0,
  pct: total === 0 ? 100 : (covered / total) * 100,
});

const SUMMARY = JSON.stringify({
  total: {
    lines: m(200, 165),
    statements: m(220, 176),
    functions: m(40, 34),
    branches: m(60, 39),
  },
  '/workspace/src/auth.js': {
    lines: m(100, 90),
    statements: m(110, 99),
    functions: m(20, 18),
    branches: m(30, 21),
  },
  '/workspace/src/legacy.js': {
    lines: m(50, 0),
    statements: m(55, 0),
    functions: m(10, 0),
    branches: m(10, 0),
  },
  '/workspace/src/util.js': {
    lines: m(50, 50),
    statements: m(55, 55),
    functions: m(10, 10),
    branches: m(20, 18),
  },
});

test('istanbul summary: totals, worst, perfect and zero counts', () => {
  const report = parseIstanbulSummary(SUMMARY);
  assert.ok(report);
  assert.equal(report.format, 'istanbul-summary');
  assert.equal(report.totals.lines.pct, 82.5);
  assert.equal(report.totals.statements?.pct, 80);
  assert.equal(report.totals.functions?.pct, 85);
  assert.equal(report.totals.branches?.pct, 65);
  assert.equal(report.fileCount, 3);
  assert.equal(report.perfectCount, 1);
  assert.equal(report.zeroCount, 1);
  assert.equal(report.files[0].path, '/workspace/src/legacy.js');
  const spoken = formatCoverageSummary(report);
  assert.match(spoken, /^Test coverage: lines 82\.5 percent, statements 80 percent, functions 85 percent, branches 65 percent\./);
  assert.match(spoken, /3 files in the report, 1 at 100 percent/);
  assert.match(spoken, /Worst covered: legacy\.js 0 percent, auth\.js 90 percent/);
  assert.match(spoken, /1 file has no coverage at all/);
});

test('istanbul summary without total aggregates the files', () => {
  const data = JSON.parse(SUMMARY) as Record<string, unknown>;
  delete data.total;
  const report = parseIstanbulSummary(JSON.stringify(data));
  assert.ok(report);
  assert.equal(report.totals.lines.total, 200);
  assert.equal(report.totals.lines.covered, 140);
  assert.equal(report.totals.lines.pct, 70);
});

test('istanbul final: lines derived from statementMap, s/f/b counted', () => {
  const report = parseIstanbulFinal(
    JSON.stringify({
      '/workspace/src/auth.js': {
        path: '/workspace/src/auth.js',
        statementMap: {
          0: { start: { line: 1 }, end: { line: 1 } },
          1: { start: { line: 1 }, end: { line: 1 } },
          2: { start: { line: 2 }, end: { line: 2 } },
          3: { start: { line: 3 }, end: { line: 3 } },
        },
        s: { 0: 2, 1: 0, 2: 1, 3: 0 },
        f: { 0: 1, 1: 0 },
        b: { 0: [1, 0], 1: [3, 2] },
      },
    }),
  );
  assert.ok(report);
  assert.equal(report.format, 'istanbul-final');
  // Lines 1 and 2 ran, line 3 did not: 2 of 3.
  assert.equal(report.files[0].lines.total, 3);
  assert.equal(report.files[0].lines.covered, 2);
  assert.equal(report.files[0].statements?.pct, 50);
  assert.equal(report.files[0].functions?.pct, 50);
  assert.equal(report.files[0].branches?.pct, 75);
});

const LCOV = [
  'TN:',
  'SF:src/auth.js',
  'FN:1,login',
  'FNDA:2,login',
  'FNF:2',
  'FNH:1',
  'DA:1,2',
  'DA:2,0',
  'LF:10',
  'LH:8',
  'BRF:4',
  'BRH:3',
  'end_of_record',
  'SF:src/legacy.js',
  'LF:20',
  'LH:0',
  'FNF:5',
  'FNH:0',
  'end_of_record',
  '',
].join('\n');

test('lcov: SF/LF/LH/FNF/FNH/BRF/BRH parsed, detail lines ignored', () => {
  const report = parseLcov(LCOV);
  assert.ok(report);
  assert.equal(report.format, 'lcov');
  assert.equal(report.totals.lines.total, 30);
  assert.equal(report.totals.lines.covered, 8);
  assert.equal(report.totals.functions?.total, 7);
  assert.equal(report.totals.branches?.pct, 75);
  assert.equal(report.totals.statements, undefined);
  assert.equal(report.zeroCount, 1);
  assert.match(formatNoCoverageFiles(report), /1 file has no coverage: legacy\.js/);
});

const COBERTURA = `<?xml version="1.0" ?>
<coverage line-rate="0.75" branch-rate="0.5" version="7">
 <packages><package name="src"><classes>
  <class name="auth" filename="src/auth.py" line-rate="0.8" branch-rate="0.6">
   <lines>
    <line number="1" hits="3"/><line number="2" hits="1"/>
    <line number="3" hits="0"/><line number="4" hits="2"/>
    <line number="5" hits="0"/>
   </lines>
  </class>
  <class name="legacy" filename="src/legacy.py" line-rate="0" branch-rate="0">
   <lines><line number="1" hits="0"/><line number="2" hits="0"/></lines>
  </class>
 </classes></package></packages>
</coverage>`;

test('cobertura: root rates are totals, class lines counted from hits', () => {
  const report = parseCobertura(COBERTURA);
  assert.ok(report);
  assert.equal(report.format, 'cobertura');
  assert.equal(report.totals.lines.pct, 75);
  assert.equal(report.totals.branches?.pct, 50);
  const auth = findFileCoverage(report, 'src/auth.py');
  assert.equal(auth?.lines.total, 5);
  assert.equal(auth?.lines.covered, 3);
  assert.equal(auth?.branches?.pct, 60);
  assert.equal(report.zeroCount, 1);
});

test('dispatch by file name and by content shape', () => {
  assert.equal(
    parseCoverageReport(SUMMARY, 'coverage-summary.json')?.format,
    'istanbul-summary',
  );
  assert.equal(parseCoverageReport(LCOV, 'lcov.info')?.format, 'lcov');
  assert.equal(parseCoverageReport(COBERTURA, 'coverage.xml')?.format, 'cobertura');
  assert.equal(parseCoverageReport(SUMMARY)?.format, 'istanbul-summary');
  assert.equal(parseCoverageReport(LCOV)?.format, 'lcov');
  assert.equal(parseCoverageReport(COBERTURA)?.format, 'cobertura');
});

test('malformed reports are refused, never guessed', () => {
  assert.equal(parseIstanbulSummary('not json'), undefined);
  assert.equal(parseIstanbulSummary('{}'), undefined);
  assert.equal(
    parseIstanbulSummary(JSON.stringify({ 'a.js': { lines: m(10, 11) } })),
    undefined,
  );
  assert.equal(parseIstanbulSummary(JSON.stringify({ 'a.js': {} })), undefined);
  assert.equal(parseIstanbulFinal('{}'), undefined);
  assert.equal(
    parseIstanbulFinal(JSON.stringify({ 'a.js': { s: { 0: 'x' } } })),
    undefined,
  );
  assert.equal(parseLcov(''), undefined);
  assert.equal(parseLcov('SF:src/a.js\nend_of_record\n'), undefined);
  assert.equal(parseLcov('LF:10\nLH:5\nend_of_record\n'), undefined);
  assert.equal(parseLcov('SF:src/a.js\nLF:many\nend_of_record\n'), undefined);
  assert.equal(parseCobertura('<html></html>'), undefined);
  assert.equal(parseCobertura('<coverage line-rate="0.5"></coverage>'), undefined);
  assert.equal(parseCoverageReport('hello world'), undefined);
  assert.match(
    formatMalformedCoverageReport('coverage-summary.json'),
    /could not read it/,
  );
});

test('huge report is capped, totals and counts still cover every file', () => {
  const data: Record<string, unknown> = {};
  const count = MAX_COVERAGE_FILES + 250;
  for (let i = 0; i < count; i += 1) {
    data[`/workspace/src/file${i}.js`] = {
      lines: m(10, i % 11),
      statements: m(10, i % 11),
      functions: m(2, i % 3 === 0 ? 2 : 1),
      branches: m(4, 2),
    };
  }
  const report = parseIstanbulSummary(JSON.stringify(data));
  assert.ok(report);
  assert.equal(report.fileCount, count);
  assert.equal(report.files.length, MAX_COVERAGE_FILES);
  assert.equal(report.truncated, true);
  assert.equal(report.totals.lines.total, count * 10);
  assert.ok(report.zeroCount > 0);
  // Worst first, so the kept rows are the ones worth speaking.
  assert.equal(report.files[0].lines.pct, 0);
  const spoken = formatCoverageSummary(report);
  assert.match(spoken, new RegExp(`${count} files in the report`));
  // No-coverage names are capped with an honest remainder.
  const zero = formatNoCoverageFiles(report);
  assert.match(zero, /and \d+ more/);
  assert.ok(zero.length < 400);
});

test('this file: suffix match, unique basename, honest miss', () => {
  const report = parseIstanbulSummary(SUMMARY);
  assert.ok(report);
  assert.match(
    formatFileCoverage(report, 'src/auth.js'),
    /^Coverage of auth\.js: lines 90 percent, statements 90 percent, functions 90 percent, branches 70 percent, 90 of 100 lines covered\./,
  );
  assert.equal(findFileCoverage(report, 'auth.js')?.lines.pct, 90);
  assert.match(
    formatFileCoverage(report, 'src/missing.js'),
    /missing\.js is not in the coverage report/,
  );
  // Ambiguous basename matches nothing.
  const twins = parseLcov(
    'SF:a/util.js\nLF:10\nLH:5\nend_of_record\nSF:b/util.js\nLF:10\nLH:9\nend_of_record\n',
  );
  assert.ok(twins);
  assert.equal(findFileCoverage(twins, 'util.js'), undefined);
  assert.equal(findFileCoverage(twins, 'b/util.js')?.lines.pct, 90);
});

test('no report: honest spoken hint, never a run', () => {
  const spoken = formatNoCoverageReport();
  assert.match(spoken, /no coverage report in the workspace/);
  assert.match(spoken, /I never run tests or generate coverage/);
  assert.match(spoken, /--coverage/);
  assert.match(formatNoCoverageReport('hi'), /koi coverage report nahi mili/);
});

test('hindi answers for summary, this file and zero list', () => {
  const report = parseIstanbulSummary(SUMMARY);
  assert.ok(report);
  assert.match(formatCoverageSummary(report, 'hi'), /^Test coverage: lines 82\.5 percent/);
  assert.match(formatCoverageSummary(report, 'hi'), /Kul 3 files, 1 files 100 percent par hain/);
  assert.match(formatCoverageSummary(report, 'hi'), /Sabse kam coverage wali files: legacy\.js/);
  assert.match(
    formatFileCoverage(report, 'src/auth.js', 'hi'),
    /^auth\.js ka coverage: lines 90 percent/,
  );
  assert.match(
    formatNoCoverageFiles(report, 'hi'),
    /1 files ka coverage bilkul nahi hai: legacy\.js/,
  );
});

test('phrases: english and hindi intents', () => {
  assert.deepEqual(parseVoiceCommand('what is the test coverage'), {
    type: 'coverageSummary',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('read coverage'), {
    type: 'coverageSummary',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('coverage of this file'), {
    type: 'coverageThisFile',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('which files have no coverage'), {
    type: 'coverageNoFiles',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('coverage kitna hai'), {
    type: 'coverageSummary',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('is file ka coverage batao'), {
    type: 'coverageThisFile',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('kaunsi files ka coverage nahi hai'), {
    type: 'coverageNoFiles',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('कवरेज बताओ'), {
    type: 'coverageSummary',
    language: 'hi',
  });
});

test('negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not read coverage',
    "don't tell me the coverage",
    'coverage mat batao',
    'कवरेज मत बताओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.equal(parseVoiceCommand('run tests').type, 'runTests');
  assert.equal(
    parseVoiceCommand('test summary history').type,
    'testSummaryHistory',
  );
  assert.notEqual(
    parseVoiceCommand('run tests with coverage').type,
    'coverageSummary',
  );
  assert.notEqual(
    parseVoiceCommand('generate coverage').type,
    'coverageSummary',
  );
  assert.deepEqual(parseVoiceCommand('help with coverage'), {
    type: 'help',
    topic: 'coverage',
  });
  assert.match(formatHelp('coverage'), /what is the test coverage/);
  assert.match(formatHelp('running'), /which files have no coverage/);
  assert.ok(formatHelp('running').length < 500);
});
