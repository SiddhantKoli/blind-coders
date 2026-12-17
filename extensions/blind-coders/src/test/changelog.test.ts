/**
 * Changelog reader tests — Keep-a-Changelog parsing (Unreleased,
 * dated releases, Added/Changed/Deprecated/Removed/Fixed/
 * Security sections), common heading variants, link text spoken
 * without URLs, caps with remainders counted, honest not-found
 * and no-file refusals, spoken answers in English and Hindi,
 * and phrase parsing with negations refused and neighbours
 * (read this file, git changed/log/commits, AI asks, package
 * version) not hijacked. Plain node:test; the file-discovery
 * wiring is covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  CHANGELOG_ENTRY_MAX_CHARS,
  cleanChangelogEntry,
  findChangelogRelease,
  formatChangelogNotFound,
  formatChangelogTooLarge,
  formatChangelogVersion,
  formatChangelogVersions,
  formatLatestChangelog,
  isChangelogFileName,
  parseChangelog,
} from '../changelogPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp, resolveHelpTopic } from '../help';

const DOC = [
  '# Changelog',
  '',
  'All notable changes to this project are documented here.',
  '',
  '## [Unreleased]',
  '',
  '### Added',
  '- Work in progress thing',
  '',
  '## [1.2.0] - 2026-01-01',
  '',
  '### Added',
  '- [Voice search](https://example.com/search) for files',
  '- Dark mode toggle',
  '',
  '### Fixed',
  '- Crash on save, see https://example.com/issues/1',
  '',
  '## v1.1.0',
  '',
  '- First public release',
  '',
  '## [1.0.0] - 2025-12-01',
  '',
  '### Security',
  '- Patched a token leak',
  '',
  '[1.2.0]: https://example.com/compare/v1.1.0...v1.2.0',
  '[Unreleased]: https://example.com/compare/v1.2.0...HEAD',
].join('\n');

test('parse: unreleased, dated releases, sections, link refs ignored', () => {
  const changelog = parseChangelog(DOC);
  assert.equal(changelog.releases.length, 4);
  assert.equal(changelog.releases[0].unreleased, true);
  assert.equal(changelog.releases[0].version, undefined);
  assert.equal(changelog.releases[1].version, '1.2.0');
  assert.equal(changelog.releases[1].date, '2026-01-01');
  assert.deepEqual(
    changelog.releases[1].sections.map((s) => [s.name, s.entries.length]),
    [
      ['Added', 2],
      ['Fixed', 1],
    ],
  );
  assert.equal(changelog.releases[2].version, '1.1.0');
  assert.equal(changelog.releases[2].date, undefined);
  assert.equal(changelog.releases[2].sections[0].name, '');
  // The intro paragraph and the link-reference definitions at
  // the bottom are never entries.
  const all = changelog.releases.flatMap((r) =>
    r.sections.flatMap((s) => s.entries),
  );
  assert.ok(!all.some((entry) => entry.includes('notable changes')));
  assert.ok(!all.some((entry) => entry.includes('example.com')));
});

test('parse: heading variants — v prefix, paren date, Version, setext', () => {
  const changelog = parseChangelog(
    [
      '# 2.0.0 (2026-02-02)',
      '- Big rewrite',
      '',
      '## Version 1.5.0 - 1 Jan 2026',
      '### Changed',
      '- Renamed the settings page',
      '',
      '1.0.0',
      '=====',
      '- First release',
      '',
      'Added',
      '-----',
      '- A setext section entry',
    ].join('\n'),
  );
  assert.deepEqual(
    changelog.releases.map((r) => [r.version, r.date]),
    [
      ['2.0.0', '2026-02-02'],
      ['1.5.0', '1 Jan 2026'],
      ['1.0.0', undefined],
    ],
  );
  assert.equal(changelog.releases[2].sections[1].name, 'Added');
  assert.equal(
    changelog.releases[2].sections[1].entries[0],
    'A setext section entry',
  );
});

test('parse: same-level known section, unknown subsection, closing heading', () => {
  const changelog = parseChangelog(
    [
      '## 1.2.0',
      '## Added',
      '- Same-level section entry',
      '### Notes',
      '- A note entry',
      '## Contributors',
      '- Not a change',
      '```md',
      '## [9.9.9] - 2099-01-01',
      '- Fenced, not a release',
      '```',
    ].join('\n'),
  );
  assert.equal(changelog.releases.length, 1);
  assert.deepEqual(
    changelog.releases[0].sections.map((s) => s.name),
    ['Added', 'Notes'],
  );
  const all = changelog.releases[0].sections.flatMap((s) => s.entries);
  assert.ok(!all.includes('Not a change'));
  assert.ok(!all.some((entry) => entry.includes('Fenced')));
});

test('parse: continuations, paragraphs, checkboxes, empty release kept', () => {
  const changelog = parseChangelog(
    [
      '## [1.3.0]',
      '- A long entry',
      '  continued here',
      '- [x] Done thing',
      '',
      'A plain paragraph entry',
      'over two lines.',
      '',
      '## [1.2.0]',
      '',
      '## [1.1.0]',
      '- Older entry',
    ].join('\n'),
  );
  assert.deepEqual(changelog.releases[0].sections[0].entries, [
    'A long entry continued here',
    'Done thing',
    'A plain paragraph entry over two lines.',
  ]);
  assert.equal(changelog.releases[1].sections.length, 0);
  assert.match(
    formatChangelogVersion(
      '## [1.2.0]\n',
      'CHANGELOG.md',
      '1.2.0',
    ),
    /No entries are listed under it/,
  );
});

test('clean: links speak as text only, URLs never read aloud', () => {
  assert.equal(
    cleanChangelogEntry(
      'See [the guide](https://example.com/guide) and ![logo](img/logo.png)',
    ),
    'See the guide and logo',
  );
  assert.equal(
    cleanChangelogEntry('Fixed in [PR 12][pr] <https://example.com/pr/12>'),
    'Fixed in PR 12',
  );
  assert.equal(
    cleanChangelogEntry('Details at https://example.com/x and www.example.com/y'),
    'Details at and',
  );
  assert.equal(
    cleanChangelogEntry('**Bold** `code_name` and *emphasis* <b>html</b>'),
    'Bold code_name and emphasis html',
  );
  const long = cleanChangelogEntry('word '.repeat(80).trim());
  assert.ok(long.length <= CHANGELOG_ENTRY_MAX_CHARS + 1);
  assert.ok(long.endsWith('…'));
});

test('latest: release spoken, unreleased named separately, no URL', () => {
  const spoken = formatLatestChangelog(DOC, 'CHANGELOG.md');
  assert.match(
    spoken,
    /^CHANGELOG\.md also has an Unreleased section with 1 entry; that is not a release\./,
  );
  assert.match(
    spoken,
    /The latest release in CHANGELOG\.md is version 1\.2\.0, dated 2026-01-01\./,
  );
  assert.match(spoken, /Added: 2 entries: Voice search for files; Dark mode toggle\./);
  assert.match(spoken, /Fixed: 1 entry: Crash on save, see\./);
  assert.doesNotMatch(spoken, /example\.com|https?:/);
});

test('latest: only unreleased, no versions, and no date invented', () => {
  const only = formatLatestChangelog(
    '## [Unreleased]\n### Added\n- Soon\n',
    'NEWS.md',
  );
  assert.match(only, /^NEWS\.md has no released version yet\./);
  assert.match(only, /Unreleased section, which is not a release/);
  assert.match(only, /Added: 1 entry: Soon\./);

  const none = formatLatestChangelog('# Notes\n- hello\n', 'HISTORY.md');
  assert.match(none, /HISTORY\.md, but it has no version headings/);

  const undated = formatLatestChangelog(
    '## v0.1.0\n- Start\n',
    'CHANGES.md',
  );
  assert.match(undated, /version 0\.1\.0, with no date listed\./);
});

test('version: exact, padded and v-prefixed lookup; honest not-found', () => {
  assert.match(
    formatChangelogVersion(DOC, 'CHANGELOG.md', '1.1'),
    /^Version 1\.1\.0 in CHANGELOG\.md, with no date listed\. Other entries: 1 entry: First public release\./,
  );
  assert.match(
    formatChangelogVersion(DOC, 'CHANGELOG.md', 'v1.0.0'),
    /Security: 1 entry: Patched a token leak\./,
  );
  const missing = formatChangelogVersion(DOC, 'CHANGELOG.md', '9.9.9');
  assert.equal(
    missing,
    'Version 9.9.9 is not in CHANGELOG.md. Versions available: Unreleased, 1.2.0, 1.1.0, 1.0.0.',
  );
  assert.match(
    formatChangelogVersion(DOC, 'CHANGELOG.md', 'unreleased'),
    /Unreleased section of CHANGELOG\.md, which is not a release/,
  );
  assert.match(
    formatChangelogVersion('## 1.0.0\n- x\n', 'CHANGELOG.md', 'unreleased'),
    /has no Unreleased section\. Versions available: 1\.0\.0\./,
  );
  const changelog = parseChangelog(DOC);
  assert.equal(findChangelogRelease(changelog, '1.2.0')?.version, '1.2.0');
  assert.equal(findChangelogRelease(changelog, '3.0.0'), undefined);
});

test('caps: entries per section, version list and available list counted', () => {
  const many = [
    '## [2.0.0]',
    '### Added',
    ...Array.from({ length: 8 }, (_, i) => `- Feature ${i + 1}`),
    ...Array.from(
      { length: 15 },
      (_, i) => `## [1.${14 - i}.0]\n- Old ${i}`,
    ),
  ].join('\n');
  const latest = formatLatestChangelog(many, 'CHANGELOG.md');
  assert.match(latest, /Added: 8 entries: Feature 1; Feature 2; Feature 3; Feature 4; Feature 5; and 3 more\./);
  assert.doesNotMatch(latest, /Feature 6/);

  const versions = formatChangelogVersions(many, 'CHANGELOG.md');
  assert.match(versions, /^CHANGELOG\.md has 16 version headings: 2\.0\.0, 1\.14\.0/);
  assert.match(versions, /, and 4 more\.$/);

  const missing = formatChangelogVersion(many, 'CHANGELOG.md', '9.9.9');
  assert.match(missing, /Versions available: 2\.0\.0/);
  assert.match(missing, /, and 6 more\.$/);
});

test('versions list: dates only when stated, unreleased named', () => {
  assert.equal(
    formatChangelogVersions(DOC, 'CHANGELOG.md'),
    'CHANGELOG.md has 4 version headings: Unreleased (not a release), 1.2.0 (2026-01-01), 1.1.0, 1.0.0 (2025-12-01).',
  );
});

test('hindi: answers in Devanagari, section labels translated', () => {
  const spoken = formatLatestChangelog(DOC, 'CHANGELOG.md', 'hi');
  assert.match(spoken, /जारी नहीं हुआ खंड \(Unreleased\) भी है, जिसमें 1 प्रविष्टि है/);
  assert.match(spoken, /सबसे नया जारी संस्करण 1\.2\.0 है, तारीख़ 2026-01-01।/);
  assert.match(spoken, /जोड़ा गया: 2 प्रविष्टियाँ: Voice search for files; Dark mode toggle।/);
  assert.match(spoken, /ठीक किया गया: 1 प्रविष्टि:/);
  assert.doesNotMatch(spoken, /example\.com/);

  assert.match(
    formatChangelogVersion(DOC, 'CHANGELOG.md', '9.9.9', 'hi'),
    /^संस्करण 9\.9\.9 CHANGELOG\.md में नहीं है। उपलब्ध संस्करण हैं: जारी नहीं हुआ खंड \(Unreleased\), 1\.2\.0/,
  );
  assert.match(
    formatChangelogVersions(DOC, 'CHANGELOG.md', 'hi'),
    /^CHANGELOG\.md में 4 संस्करण शीर्षक हैं: जारी नहीं हुआ खंड \(Unreleased\), 1\.2\.0 \(2026-01-01\)/,
  );
  assert.match(formatChangelogNotFound('hi'), /मुझे कोई changelog नहीं मिली।/);
  assert.match(formatChangelogNotFound('hi'), /CHANGELOG\.md, HISTORY\.md, CHANGES\.md, NEWS\.md/);
  assert.match(
    formatChangelogTooLarge('CHANGELOG.md', 'hi'),
    /एक megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा।/,
  );
});

test('refusals: no file names what was looked for; too large refused', () => {
  assert.equal(
    formatChangelogNotFound(),
    'I could not find a changelog. I looked for CHANGELOG.md, HISTORY.md, CHANGES.md, NEWS.md beside the open file and in the folders up to the workspace root.',
  );
  assert.equal(
    formatChangelogTooLarge('HISTORY.md'),
    'HISTORY.md is larger than 1 megabyte, so I did not read it.',
  );
  for (const name of [
    'CHANGELOG.md',
    'history.md',
    'Changes.MD',
    'NEWS.md',
    'docs/CHANGELOG.markdown',
    'CHANGELOG',
  ]) {
    assert.ok(isChangelogFileName(name), name);
  }
  for (const name of ['README.md', 'changelog.ts', 'my-changelog.md']) {
    assert.ok(!isChangelogFileName(name), name);
  }
});

test('phrases: latest, version and versions in english', () => {
  for (const phrase of [
    'read the changelog',
    'read changelog',
    'what changed in the latest version',
    "what's new in the latest version",
    'read the latest release notes',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'changelogLatest',
      language: 'en',
    });
  }
  assert.deepEqual(parseVoiceCommand('what changed in version 1.2.0'), {
    type: 'changelogVersion',
    version: '1.2.0',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what changed in version one point two point zero'),
    { type: 'changelogVersion', version: '1.2.0', language: 'en' },
  );
  assert.deepEqual(parseVoiceCommand('list versions in the changelog'), {
    type: 'changelogVersions',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what is in the unreleased section'), {
    type: 'changelogVersion',
    version: 'unreleased',
    language: 'en',
  });
});

test('phrases: hindi and hinglish, answered in hindi', () => {
  for (const phrase of [
    'changelog padho',
    'latest version mein kya badla',
    'यह changelog पढ़ो',
    'चेंजलॉग पढ़ो',
    'नवीनतम संस्करण में क्या बदला',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'changelogLatest',
      language: 'hi',
    });
  }
  assert.deepEqual(parseVoiceCommand('version 1.2.0 mein kya badla'), {
    type: 'changelogVersion',
    version: '1.2.0',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('संस्करण १.२.० में क्या बदला'), {
    type: 'changelogVersion',
    version: '1.2.0',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('changelog ke versions batao'), {
    type: 'changelogVersions',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('चेंजलॉग के संस्करण बताओ'), {
    type: 'changelogVersions',
    language: 'hi',
  });
});

test('phrases: negations refused as unknown', () => {
  for (const phrase of [
    'do not read the changelog',
    'never read the changelog',
    'changelog mat padho',
    'changelog मत पढ़ो',
    'do not list versions in the changelog',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('phrases: neighbours are not hijacked', () => {
  // Document reading and git keep their territory.
  assert.equal(parseVoiceCommand('read this file').type, 'readFile');
  assert.equal(parseVoiceCommand('read file').type, 'readFile');
  assert.equal(parseVoiceCommand('what changed in this file').type, 'unknown');
  assert.equal(parseVoiceCommand('what changed').type, 'gitStatus');
  assert.equal(parseVoiceCommand('show git log').type, 'unknown');
  assert.equal(parseVoiceCommand('recent commits').type, 'gitLastCommits');
  assert.equal(parseVoiceCommand('last commits').type, 'gitLastCommits');
  // An explicit AI ask and package-version asks are not claimed.
  assert.equal(parseVoiceCommand('read the changelog with ai').type, 'unknown');
  assert.equal(parseVoiceCommand('what version is this package').type, 'unknown');
  assert.equal(parseVoiceCommand('what is the latest version').type, 'unknown');
  assert.equal(parseVoiceCommand('list versions').type, 'unknown');
  // Help stays help, and teaches the phrases under summary.
  assert.deepEqual(parseVoiceCommand('help with changelog'), {
    type: 'help',
    topic: 'changelog',
  });
  for (const alias of ['changelog', 'changes', 'release notes', 'versions']) {
    assert.equal(resolveHelpTopic(alias)?.id, 'summary', alias);
  }
  assert.equal(resolveHelpTopic('version')?.id, 'packages');
  assert.match(formatHelp('changelog'), /read the changelog/);
  assert.match(formatHelp('changelog'), /list versions in the changelog/);
  assert.ok(formatHelp().length < 500, 'overview stays one utterance');
  assert.ok(formatHelp('summary').length < 490, 'summary stays short');
});

test('palette: three changelog commands are declared', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const ids = pkg.contributes.commands.map(
    (c: { command: string }) => c.command,
  );
  for (const id of [
    'blindCoders.readLatestChangelogAloud',
    'blindCoders.readChangelogVersionAloud',
    'blindCoders.listChangelogVersionsAloud',
  ]) {
    assert.ok(ids.includes(id), id);
  }
});

test('readme: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const total = pkg.contributes.commands.length;
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  // Totals wrap across lines, so collapse whitespace first.
  const flat = readme.replace(/\s+/g, ' ');
  const stated = [
    ...flat.matchAll(/(\d+) commands in total/g),
    ...flat.matchAll(/There are (\d+) commands/g),
  ].map((match) => Number(match[1]));
  assert.ok(stated.length > 10, 'readme states the total in many places');
  for (const value of stated) {
    assert.equal(value, total);
  }
  assert.match(readme, /Changelog reader by voice/);
});
