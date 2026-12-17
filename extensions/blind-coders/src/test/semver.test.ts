/**
 * Semver range reader tests — pure version parsing and precedence
 * (prerelease ordering, build metadata ignored), range expansion
 * (^, ~, comparators, x-ranges, *, ||, hyphen, partials),
 * satisfies checks naming the failing bound, the prerelease
 * gate, spoken explanation / latest-allowed honesty in English
 * and Hindi, line/selection extraction, phrase parsing with
 * negations refused and neighbours (dependencies, outdated,
 * convert) not hijacked, help lengths, and every stated README
 * command total matching package.json. Plain node:test; the
 * editor wiring is covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  compareVersions,
  explainRange,
  findRangeInLine,
  findRangeInSelection,
  formatCheckVersion,
  formatLatestAllowed,
  parseRange,
  parseVersion,
  satisfiesRange,
} from '../semverPure';
import type { SemVersion, SemverRange } from '../semverPure';
import { dictatedRange, dictatedVersion } from '../semverPhrase';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

function version(text: string): SemVersion {
  const parsed = parseVersion(text);
  assert.ok(parsed.ok, `version parses: ${text}`);
  return parsed.version;
}

function range(text: string): SemverRange {
  const parsed = parseRange(text);
  assert.ok(parsed.ok, `range parses: ${text}`);
  return parsed.range;
}

function badRange(text: string): string {
  const parsed = parseRange(text);
  assert.ok(!parsed.ok, `range refused: ${text}`);
  return parsed.error;
}

function allows(rangeText: string, versionText: string): boolean {
  return satisfiesRange(version(versionText), range(rangeText)).satisfies;
}

test('versions: parsing, leading zeros and bad prereleases refused', () => {
  assert.equal(version('v1.2.3').major, 1);
  assert.deepEqual(version('1.2.3-beta.1').prerelease, ['beta', 1]);
  assert.equal(version('1.2.3+build.5').build, 'build.5');
  for (const bad of ['1.2', '01.2.3', '1.2.3-01', '1.2.3-', 'a.b.c', '']) {
    assert.ok(!parseVersion(bad).ok, `refused: ${bad}`);
  }
});

test('precedence: prerelease ordering, build metadata ignored', () => {
  const ordered = [
    '1.0.0-alpha',
    '1.0.0-alpha.1',
    '1.0.0-alpha.beta',
    '1.0.0-beta',
    '1.0.0-beta.2',
    '1.0.0-beta.11',
    '1.0.0-rc.1',
    '1.0.0',
    '1.0.1',
    '1.1.0',
    '2.0.0',
  ];
  for (let i = 0; i + 1 < ordered.length; i++) {
    assert.ok(
      compareVersions(version(ordered[i]), version(ordered[i + 1])) < 0,
      `${ordered[i]} < ${ordered[i + 1]}`,
    );
    assert.ok(
      compareVersions(version(ordered[i + 1]), version(ordered[i])) > 0,
    );
  }
  assert.equal(
    compareVersions(version('1.2.3+build.1'), version('1.2.3+other')),
    0,
  );
  assert.equal(compareVersions(version('1.2.3'), version('1.2.3')), 0);
});

test('caret and tilde ranges, including 0.x rules', () => {
  assert.ok(allows('^1.2.3', '1.2.3'));
  assert.ok(allows('^1.2.3', '1.9.9'));
  assert.ok(!allows('^1.2.3', '2.0.0'));
  assert.ok(!allows('^1.2.3', '1.2.2'));
  assert.ok(allows('^0.2.3', '0.2.9'));
  assert.ok(!allows('^0.2.3', '0.3.0'));
  assert.ok(allows('^0.0.3', '0.0.3'));
  assert.ok(!allows('^0.0.3', '0.0.4'));
  assert.ok(allows('^1.2.x', '1.9.0'));
  assert.ok(!allows('^1.2.x', '1.1.9'));
  assert.ok(allows('^0.x', '0.9.9'));
  assert.ok(!allows('^0.x', '1.0.0'));
  assert.ok(allows('~1.2.3', '1.2.9'));
  assert.ok(!allows('~1.2.3', '1.3.0'));
  assert.ok(allows('~1.2', '1.2.0'));
  assert.ok(!allows('~1.2', '1.3.0'));
  assert.ok(allows('~1', '1.9.0'));
  assert.ok(!allows('~1', '2.0.0'));
  assert.ok(allows('~0.2.3', '0.2.9'));
  assert.ok(!allows('~0.2.3', '0.3.0'));
});

test('comparators, x-ranges, star, exact and partial forms', () => {
  assert.ok(allows('>=1 <2', '1.5.0'));
  assert.ok(!allows('>=1 <2', '2.0.0'));
  assert.ok(!allows('>=1 <2', '0.9.0'));
  assert.ok(allows('>=1.2.3 <2.0.0', '1.2.3'));
  assert.ok(allows('>1.2', '1.3.0'));
  assert.ok(!allows('>1.2', '1.2.9'));
  assert.ok(allows('<=1.2', '1.2.9'));
  assert.ok(!allows('<=1.2', '1.3.0'));
  assert.ok(allows('<1.2', '1.1.9'));
  assert.ok(!allows('<1.2', '1.2.0'));
  assert.ok(allows('1.x', '1.99.0'));
  assert.ok(!allows('1.x', '2.0.0'));
  assert.ok(allows('1.2.*', '1.2.7'));
  assert.ok(!allows('1.2.*', '1.3.0'));
  assert.ok(allows('*', '9.9.9'));
  assert.ok(allows('x', '0.0.1'));
  assert.ok(allows('', '1.0.0'));
  assert.ok(allows('1.2.3', '1.2.3'));
  assert.ok(!allows('1.2.3', '1.2.4'));
  assert.ok(allows('=1.2.3', '1.2.3+build'));
  assert.ok(allows('==1.2.3', '1.2.3'));
  assert.ok(allows('>= 1.2.3', '1.2.3'));
  assert.ok(allows('>=1.2.3, <2', '1.5.0'));
});

test('alternatives and hyphen ranges', () => {
  assert.ok(allows('^1.2.3 || ^2.0.0', '2.5.0'));
  assert.ok(!allows('^1.2.3 || ^2.0.0', '3.0.0'));
  assert.ok(!allows('^1.2.3 || ^2.0.0', '1.0.0'));
  assert.ok(allows('1.2.3 - 2.3.4', '2.3.4'));
  assert.ok(!allows('1.2.3 - 2.3.4', '2.3.5'));
  assert.ok(!allows('1.2.3 - 2.3.4', '1.2.2'));
  assert.ok(allows('1.2 - 2.3', '2.3.9'));
  assert.ok(!allows('1.2 - 2.3', '2.4.0'));
  assert.ok(allows('1.2 - 2', '2.9.9'));
  assert.ok(!allows('1.2 - 2', '3.0.0'));
});

test('prerelease gate: only tuples the range names', () => {
  assert.ok(!allows('^1.2.3', '1.5.0-beta'));
  assert.ok(!allows('*', '1.0.0-alpha'));
  assert.ok(!allows('>=1 <2', '1.5.0-beta'));
  assert.ok(allows('>1.2.3-alpha.3', '1.2.3-alpha.7'));
  assert.ok(allows('>1.2.3-alpha.3', '1.2.3'));
  assert.ok(allows('>1.2.3-alpha.3', '3.4.5'));
  assert.ok(!allows('>1.2.3-alpha.3', '3.4.5-alpha'));
  assert.ok(allows('^1.2.3-beta.2', '1.2.3-beta.4'));
  assert.ok(!allows('^1.2.3-beta.2', '1.5.0-beta'));
  assert.ok(!allows('^1.2.3', '2.0.0-0'));
});

test('invalid ranges and non-range specs refused by name', () => {
  assert.match(badRange('latest'), /not a semantic version range/);
  assert.match(badRange('file:../local'), /not a semantic version range/);
  assert.match(badRange('workspace:*'), /not a semantic version range/);
  assert.match(badRange('https://example.com/pkg.tgz'), /not a semantic/);
  assert.match(badRange('^1.2.3.4'), /not a version or range part/);
  assert.match(badRange('1.x.3'), /after an x/);
  assert.match(badRange('^01.2.3'), /leading zero/);
  assert.match(badRange('^1.2.3 ||'), /empty side/);
  assert.match(badRange('> *'), /can never match/);
  assert.match(badRange('banana'), /not a version or range part/);
});

test('explanation: bounds, examples, prerelease note, Hindi', () => {
  const caret = explainRange(range('^1.2.3'));
  assert.match(caret, /1\.2\.3 or higher, and below 2\.0\.0/);
  assert.match(caret, /2\.0\.0 itself not allowed/);
  assert.match(caret, /For example, 1\.2\.3 and 1\.9\.0 are allowed/);
  assert.match(caret, /Prerelease versions, like betas, are not allowed/);
  assert.match(explainRange(range('~1.2')), /below 1\.3\.0/);
  assert.match(explainRange(range('*')), /any version at all/);
  assert.match(explainRange(range('1.2.3')), /exactly 1\.2\.3/);
  assert.match(
    explainRange(range('1.2.3 - 2.3.4')),
    /up to and including 2\.3\.4/,
  );
  assert.match(explainRange(range('^1.2.3 || ^2.0.0')), /; or 2\.0\.0/);
  const hindi = explainRange(range('^1.2.3'), 'hi');
  assert.match(hindi, /मतलब है/);
  assert.match(hindi, /2\.0\.0 से नीचे/);
  assert.match(hindi, /उदाहरण के लिए 1\.2\.3 और 1\.9\.0/);
});

test('check: yes/no with the failing bound named', () => {
  assert.match(
    formatCheckVersion(version('1.5.0'), range('^1.2.3')),
    /^Yes, version 1\.5\.0 is allowed/,
  );
  assert.match(
    formatCheckVersion(version('2.0.0'), range('^1.2.3')),
    /^No,.*not below 2\.0\.0/,
  );
  assert.match(
    formatCheckVersion(version('1.0.0'), range('^1.2.3')),
    /below the minimum 1\.2\.3/,
  );
  assert.match(
    formatCheckVersion(version('2.3.5'), range('1.2.3 - 2.3.4')),
    /above the maximum 2\.3\.4/,
  );
  assert.match(
    formatCheckVersion(version('1.5.0-beta'), range('^1.2.3')),
    /is a prerelease/,
  );
  assert.match(
    formatCheckVersion(version('1.5.0+ci.7'), range('^1.2.3')),
    /build metadata "\+ci\.7" does not count/,
  );
  assert.match(
    formatCheckVersion(version('2.0.0'), range('^1.2.3'), 'hi'),
    /^नहीं,.*allowed नहीं है/,
  );
  assert.match(
    formatCheckVersion(version('1.5.0'), range('^1.2.3'), 'hi'),
    /^हाँ,/,
  );
});

test('latest allowed: exclusive bound honest, no registry claim', () => {
  const caret = formatLatestAllowed(range('^1.2.3'));
  assert.match(caret, /anything below 2\.0\.0 can qualify/);
  assert.match(caret, /2\.0\.0 itself is not allowed/);
  assert.match(caret, /no single latest version/);
  assert.match(caret, /registry lookup, which I am not doing/);
  assert.match(
    formatLatestAllowed(range('1.2.3 - 2.3.4')),
    /highest allowed version is 2\.3\.4, including 2\.3\.4 itself/,
  );
  assert.match(formatLatestAllowed(range('>=1.2.3')), /no upper bound/);
  assert.match(formatLatestAllowed(range('1.2.3')), /only exactly 1\.2\.3/);
  assert.match(formatLatestAllowed(range('^1.2.3'), 'hi'), /registry/);
});

test('extraction: selection and package.json-style lines', () => {
  assert.equal(findRangeInSelection('^1.2.3'), '^1.2.3');
  assert.equal(findRangeInSelection('">=1 <2",'), '>=1 <2');
  assert.equal(findRangeInSelection('hello world'), undefined);
  const line = '    "react": "^18.2.0",';
  assert.equal(findRangeInLine(line, 6), '^18.2.0'); // cursor on name
  assert.equal(findRangeInLine(line, 16), '^18.2.0'); // cursor on value
  assert.equal(
    findRangeInLine('    "lodash": "latest",', 6),
    'latest',
  );
  assert.equal(findRangeInLine('const total = a + b;', 3), undefined);
  assert.equal(
    findRangeInLine('version = ">=1.2, <2"', 2),
    '>=1.2, <2',
  );
});

test('phrases: explain, check, latest in English and Hindi', () => {
  assert.deepEqual(parseVoiceCommand('explain this version range'), {
    type: 'explainVersionRange',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what is the latest allowed version'), {
    type: 'latestAllowedVersion',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('does version 1.5.0 satisfy this range'),
    { type: 'checkVersionRange', version: '1.5.0', language: 'en' },
  );
  assert.deepEqual(parseVoiceCommand('is 2.0.0 allowed by ^1.2.3'), {
    type: 'checkVersionRange',
    version: '2.0.0',
    range: '^1.2.3',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('explain version range caret 1.2.3'),
    { type: 'explainVersionRange', range: '^1.2.3', language: 'en' },
  );
  assert.deepEqual(parseVoiceCommand('version range samjhao'), {
    type: 'explainVersionRange',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('वर्जन रेंज समझाओ'), {
    type: 'explainVersionRange',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('kya version 1.5.0 is range mein chalega'),
    { type: 'checkVersionRange', version: '1.5.0', language: 'hi' },
  );
  assert.deepEqual(
    parseVoiceCommand('is range mein sabse latest version kya hai'),
    { type: 'latestAllowedVersion', language: 'hi' },
  );
  assert.equal(dictatedVersion('one point five point zero'), '1.5.0');
  assert.equal(dictatedVersion('1.5'), '1.5.0');
  assert.equal(dictatedVersion('1.5.0 beta 1'), '1.5.0-beta.1');
  assert.equal(dictatedVersion('banana'), undefined);
  assert.equal(
    dictatedRange('greater than or equal to 1 less than 2'),
    '>=1 <2',
  );
  assert.equal(dictatedRange('tilde 1.2'), '~1.2');
  assert.equal(dictatedRange('please explain it nicely'), undefined);
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this version range',
    'never explain this version range',
    'version range mat samjhao',
    'वर्जन रेंज मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.equal(parseVoiceCommand('list dependencies').type, 'listDependencies');
  assert.equal(
    parseVoiceCommand('check for outdated packages').type,
    'checkOutdatedPackages',
  );
  assert.notEqual(
    parseVoiceCommand('what is the latest version').type,
    'latestAllowedVersion',
  );
  assert.equal(parseVoiceCommand('convert 255 to hex').type, 'convertValue');
  assert.notEqual(
    parseVoiceCommand('explain this function').type,
    'explainVersionRange',
  );
  assert.notEqual(
    parseVoiceCommand('explain this version range with ai').type,
    'explainVersionRange',
  );
});

test('help: packages topic lists it, overview and topics under cap', () => {
  const topic = formatHelp('packages');
  assert.match(topic, /explain this version range/);
  assert.ok(topic.length < 500, `packages help is ${topic.length} chars`);
  assert.match(formatHelp('semver'), /explain this version range/);
  assert.ok(formatHelp().length < 500, 'overview under 500');
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const count = pkg.contributes.commands.length;
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  // Totals only: subset counts ("10 commands with ...") are not
  // the palette total and must not be pinned to it.
  const stated = [
    ...readme.matchAll(/(\d+) commands in total/g),
    ...readme.matchAll(/There are (\d+) commands/g),
  ].map((match) => Number(match[1]));
  assert.ok(stated.length > 10, 'README states the total repeatedly');
  for (const total of stated) {
    assert.equal(total, count, 'every stated total is the real count');
  }
});
