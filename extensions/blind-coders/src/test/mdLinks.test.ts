/**
 * Markdown link checker tests — extraction (inline, reference,
 * autolink, HTML, linked images), code fences and inline code
 * ignored, GitHub slugify (punctuation, unicode, Hindi headings,
 * duplicate suffixes), offline checking (missing files, broken
 * anchors same-file and cross-file, empty links, external links
 * counted unchecked, URL-encoded paths), spoken answers in
 * English and Hindi, and phrase parsing with negations refused
 * and neighbours (list links, list headings, document reading,
 * workspace search, help) not hijacked. Plain node:test; the
 * workspace-fs wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  checkMdLinks,
  classifyTarget,
  decodeLinkPath,
  extractAnchorSlugs,
  extractHeadings,
  extractLinks,
  formatMdLinkReport,
  formatMdLinkStep,
  formatMdLinksNotMarkdown,
  formatMdNoBrokenLinks,
  isMarkdownFileName,
  normalizePosixPath,
  resolveRelativePath,
  slugifyHeading,
} from '../mdLinksPure';
import type { MdTargetLookup } from '../mdLinksPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp, resolveHelpTopic } from '../help';

const DOC = [
  '# My Project!',
  '',
  'See the [guide](docs/guide.md), [site](https://example.com/x)',
  'and ![logo](img/logo.png). Jump to [setup](#my-project).',
  'Broken: [gone](docs/missing.md) and [nowhere](#no-such-heading).',
  'Empty: [todo]() and [later](#).',
  'Ref: [the guide][g], [g], [shortcut], ![badge][b].',
  'Auto: <https://example.org/a> and https://example.net/b, plus',
  '<me@example.com> and [mail](mailto:me@example.com).',
  'HTML: <a href="docs/guide.md#install">install</a>',
  '<img src="img/missing.png" alt="x">',
  'Linked image: [![build](img/badge.svg)](https://ci.example.com)',
  '',
  '[g]: docs/guide.md "Guide"',
  '[shortcut]: docs/other.md',
  '[b]: img/badge.svg',
  '',
  '```md',
  '[fenced](nope.md) and https://fenced.example.com',
  '```',
  'Inline `[coded](nope.md)` is not a link.',
  'Footnote[^1] and plain [brackets] are not links.',
  '',
  '[^1]: the note',
].join('\n');

function lookupFrom(
  files: Record<string, MdTargetLookup>,
): (decodedPath: string) => MdTargetLookup {
  return (decodedPath) => files[decodedPath] ?? { exists: false };
}

test('extraction: inline, reference, autolink, html, linked image', () => {
  const links = extractLinks(DOC);
  const targets = links.map((link) => link.target);
  assert.ok(targets.includes('docs/guide.md'));
  assert.ok(targets.includes('https://example.com/x'));
  assert.ok(targets.includes('img/logo.png'));
  assert.ok(targets.includes('#my-project'));
  assert.ok(targets.includes('docs/missing.md'));
  assert.ok(targets.includes('docs/other.md'), 'shortcut reference');
  assert.ok(targets.includes('img/badge.svg'), 'reference image');
  assert.ok(targets.includes('https://example.org/a'), 'angle autolink');
  assert.ok(
    targets.includes('https://example.net/b'),
    'bare URL, trailing comma dropped',
  );
  assert.ok(targets.includes('mailto:me@example.com'));
  assert.ok(targets.includes('docs/guide.md#install'), 'html anchor');
  assert.ok(targets.includes('img/missing.png'), 'html image');
  assert.ok(targets.includes('https://ci.example.com'), 'linked image outer');
  // Reference definitions, fences, inline code, footnotes and
  // undefined shortcuts are not links.
  assert.ok(!targets.includes('nope.md'));
  assert.ok(!targets.some((target) => target.includes('fenced')));
  const images = links.filter((link) => link.kind === 'image');
  assert.deepEqual(
    images.map((image) => image.target).sort(),
    ['img/badge.svg', 'img/badge.svg', 'img/logo.png', 'img/missing.png'],
  );
  const guide = links.find((link) => link.target === 'docs/guide.md');
  assert.equal(guide?.line, 3);
});

test('extraction: titles, angle destinations, escaped and paren paths', () => {
  const links = extractLinks(
    [
      '[a](docs/a.md "A title")',
      "[b](docs/b.md 'B title')",
      '[c](<docs/my file.md>)',
      '[d](docs/file_(1).md)',
      '[e](docs/spaced\\ name.md)',
      '[f](docs/f.md (paren title))',
    ].join('\n'),
  );
  assert.deepEqual(
    links.map((link) => link.target),
    [
      'docs/a.md',
      'docs/b.md',
      'docs/my file.md',
      'docs/file_(1).md',
      'docs/spaced name.md',
      'docs/f.md',
    ],
  );
});

test('extraction: tilde fences, longer closing fence, unclosed code span', () => {
  const links = extractLinks(
    [
      '~~~',
      '[hidden](a.md)',
      '~~~~',
      '[shown](b.md)',
      'A ` stray backtick and [also shown](c.md).',
      '``code ` [hidden too](d.md)`` then [shown](e.md).',
    ].join('\n'),
  );
  assert.deepEqual(
    links.map((link) => link.target),
    ['b.md', 'c.md', 'e.md'],
  );
});

test('slugify: punctuation, unicode and Hindi headings', () => {
  assert.equal(slugifyHeading('My Project!'), 'my-project');
  assert.equal(slugifyHeading('Setup & Install'), 'setup--install');
  assert.equal(slugifyHeading("What's new in v2.0?"), 'whats-new-in-v20');
  assert.equal(slugifyHeading('snake_case stays'), 'snake_case-stays');
  assert.equal(slugifyHeading('Café Über'), 'café-über');
  assert.equal(slugifyHeading('शुरुआत कैसे करें'), 'शुरुआत-कैसे-करें');
  assert.equal(slugifyHeading('🚀 Launch'), '-launch', 'emoji drops, space still hyphenates, as on GitHub');
});

test('headings: ATX, setext, duplicates get GitHub suffixes', () => {
  const headings = extractHeadings(
    [
      '# Title',
      '## Setup',
      '## Setup',
      '## Setup',
      'Setext Title',
      '============',
      'Sub heading',
      '-----------',
      '```',
      '# Not a heading',
      '```',
      '## With `code` and [a link](x.md) and **bold**',
    ].join('\n'),
  );
  assert.deepEqual(
    headings.map((heading) => heading.slug),
    [
      'title',
      'setup',
      'setup-1',
      'setup-2',
      'setext-title',
      'sub-heading',
      'with-code-and-a-link-and-bold',
    ],
  );
  const slugs = extractAnchorSlugs('# Title\n\n<a id="custom"></a>\n');
  assert.deepEqual(slugs, ['title', 'custom']);
});

test('classify: empty, external, anchor, file, encoded paths', () => {
  assert.deepEqual(classifyTarget(''), { type: 'empty' });
  assert.deepEqual(classifyTarget('#'), { type: 'empty' });
  assert.deepEqual(classifyTarget('https://example.com'), {
    type: 'external',
  });
  assert.deepEqual(classifyTarget('//cdn.example.com/x.js'), {
    type: 'external',
  });
  assert.deepEqual(classifyTarget('mailto:a@b.com'), { type: 'external' });
  assert.deepEqual(classifyTarget('#setup'), {
    type: 'anchor',
    slug: 'setup',
  });
  assert.deepEqual(classifyTarget('docs/my%20file.md#part%20one'), {
    type: 'file',
    path: 'docs/my file.md',
    slug: 'part one',
  });
  assert.deepEqual(classifyTarget('docs/guide.md?plain=1'), {
    type: 'file',
    path: 'docs/guide.md',
    slug: undefined,
  });
  assert.equal(decodeLinkPath('%E0%A4%B9'), 'ह');
  assert.equal(decodeLinkPath('100%'), '100%', 'malformed escape kept raw');
});

test('paths: relative resolution and normalization', () => {
  assert.equal(resolveRelativePath('/ws/docs', '../img/a.png'), '/ws/img/a.png');
  assert.equal(resolveRelativePath('/ws/docs', './b.md'), '/ws/docs/b.md');
  assert.equal(resolveRelativePath('/ws', '/img/a.png'), '/img/a.png');
  assert.equal(normalizePosixPath('a/b/../../c'), 'c');
  assert.equal(normalizePosixPath('../a'), '../a');
});

test('check: broken files, anchors, empty, duplicates, external counted', () => {
  const report = checkMdLinks(
    DOC,
    lookupFrom({
      'docs/guide.md': { exists: true, anchorSlugs: ['install', 'usage'] },
      'docs/other.md': { exists: true },
      'img/logo.png': { exists: true },
      'img/badge.svg': { exists: true },
    }),
  );
  assert.equal(report.externalCount, 6);
  assert.deepEqual(
    report.brokenFiles.map((issue) => issue.detail),
    ['docs/missing.md', 'img/missing.png'],
  );
  assert.deepEqual(
    report.brokenAnchors.map((issue) => issue.detail),
    ['no-such-heading'],
  );
  assert.equal(report.emptyLinks.length, 2);
  assert.equal(report.issues.length, 5);
  assert.deepEqual(
    report.issues.map((issue) => issue.line),
    [...report.issues.map((issue) => issue.line)].sort((a, b) => a - b),
    'issues in document order for next-broken-link',
  );
  const spoken = formatMdLinkReport(report, 'README.md');
  assert.match(spoken, /^README\.md has \d+ links and 4 images\./);
  assert.match(spoken, /6 external links were not checked/);
  assert.match(spoken, /offline and fetches nothing/);
  assert.match(spoken, /2 broken file links: line 5 points to missing docs\/missing\.md/);
  assert.match(spoken, /1 broken heading anchors/);
  assert.match(spoken, /2 empty links/);
  assert.match(spoken, /Say "next broken link"/);
});

test('check: cross-file anchors, unreadable targets, duplicates', () => {
  const doc = [
    '# Setup',
    '## Setup',
    '[ok](other.md#install) [bad](other.md#nope)',
    '[dir](docs#whatever) [gone](gone.md#x)',
    '[dup](#setup-1) [first](#setup)',
  ].join('\n');
  const report = checkMdLinks(
    doc,
    lookupFrom({
      'other.md': { exists: true, anchorSlugs: ['install'] },
      docs: { exists: true },
    }),
  );
  assert.deepEqual(
    report.brokenAnchors.map((issue) => issue.detail),
    ['other.md#nope'],
  );
  assert.equal(report.uncheckedAnchorCount, 1, 'folder anchor unchecked');
  assert.deepEqual(
    report.brokenFiles.map((issue) => issue.detail),
    ['gone.md'],
  );
  assert.deepEqual(report.duplicateAnchors, [
    { slug: 'setup', lines: [1, 2] },
  ]);
  const spoken = formatMdLinkReport(report, 'a.md');
  assert.match(spoken, /1 duplicate heading anchors: #setup on lines 1 and 2/);
  assert.match(spoken, /1 anchors point into files that could not be read/);
});

test('check: unchecked files and the all-good and no-links answers', () => {
  const unchecked = checkMdLinks('[a](x.md) [b](https://e.com)', () => ({}));
  assert.equal(unchecked.uncheckedFileCount, 1);
  assert.equal(unchecked.issues.length, 0);
  assert.match(
    formatMdLinkReport(unchecked, 'a.md'),
    /1 file links could not be checked/,
  );
  const good = checkMdLinks('# T\n[a](#t) [b](https://e.com)', () => ({
    exists: true,
  }));
  assert.match(
    formatMdLinkReport(good, 'a.md'),
    /Everything that can be checked offline is fine\./,
  );
  assert.match(formatMdNoBrokenLinks('a.md'), /^No broken links in a\.md/);
  assert.equal(
    formatMdLinkReport(checkMdLinks('# T\ntext', () => ({})), 'a.md'),
    'a.md has no links or images.',
  );
  assert.match(formatMdLinksNotMarkdown('auth.js'), /not a markdown file/);
  assert.ok(isMarkdownFileName('README.MD'));
  assert.ok(!isMarkdownFileName('auth.js'));
});

test('spoken: caps long lists, hindi answers, next-link step', () => {
  const many = Array.from({ length: 7 }, (_, i) => `[x${i}](gone${i}.md)`).join(
    '\n',
  );
  const report = checkMdLinks(many, () => ({ exists: false }));
  const spoken = formatMdLinkReport(report, 'a.md');
  assert.match(spoken, /7 broken file links/);
  assert.match(spoken, /and 3 more/);
  const hindi = formatMdLinkReport(report, 'a.md', 'hi');
  assert.match(hindi, /7 toote file links/);
  assert.match(hindi, /aur 3 aur/);
  assert.match(hindi, /next broken link/);
  const step = formatMdLinkStep(report.issues[0], 0, 7, true);
  assert.match(step, /^Wrapped to the top of the file\. Broken link 1 of 7, line 1:/);
  const hindiStep = formatMdLinkStep(report.issues[0], 0, 7, false, 'hi');
  assert.match(hindiStep, /^Toota link 1 of 7, line 1:/);
});

test('phrases: check and next, english and hindi', () => {
  for (const phrase of [
    'check links in this file',
    'check for broken links',
    'are there any broken links in this file',
    'how many broken links in this file',
    'which links are broken',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'mdCheckLinks',
      language: 'en',
    });
  }
  for (const phrase of [
    'next broken link',
    'go to the next broken link',
    'jump to next broken link',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'mdNextBrokenLink',
      language: 'en',
    });
  }
  assert.deepEqual(parseVoiceCommand('is file ke links check karo'), {
    type: 'mdCheckLinks',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('koi broken link hai kya'), {
    type: 'mdCheckLinks',
    language: 'hi',
  });
  // "or not?" is a question, not a negation.
  assert.deepEqual(parseVoiceCommand('broken link hai ya nahi'), {
    type: 'mdCheckLinks',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('agla toota link'), {
    type: 'mdNextBrokenLink',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('लिंक्स चेक करो'), {
    type: 'mdCheckLinks',
    language: 'hi',
  });
});

test('phrases: negations refused, neighbours not hijacked', () => {
  assert.equal(parseVoiceCommand('do not check links in this file').type, 'unknown');
  assert.equal(parseVoiceCommand('do not check broken links').type, 'unknown');
  assert.equal(parseVoiceCommand('links mat check karo').type, 'unknown');
  // Page-preview links keep their intent.
  assert.notEqual(parseVoiceCommand('list links').type, 'mdCheckLinks');
  assert.notEqual(parseVoiceCommand('read the links').type, 'mdCheckLinks');
  // Headings and document reading keep theirs.
  assert.notEqual(parseVoiceCommand('list headings').type, 'mdCheckLinks');
  assert.notEqual(
    parseVoiceCommand('how many headings in this file').type,
    'mdCheckLinks',
  );
  assert.notEqual(parseVoiceCommand('read this paragraph').type, 'mdCheckLinks');
  // Workspace search keeps its intent.
  assert.notEqual(
    parseVoiceCommand('search workspace for broken link').type,
    'mdCheckLinks',
  );
  // Help stays help, and teaches the phrases under files.
  assert.deepEqual(parseVoiceCommand('help with links'), {
    type: 'help',
    topic: 'links',
  });
  assert.equal(resolveHelpTopic('links')?.id, 'files');
  assert.equal(resolveHelpTopic('markdown links')?.id, 'files');
  assert.match(formatHelp('links'), /check links in this file/);
  assert.match(formatHelp('links'), /next broken link/);
  assert.ok(formatHelp().length < 500, 'overview stays one utterance');
  assert.ok(formatHelp('files').length < 500, 'files topic stays one utterance');
});

test('readme: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const total = pkg.contributes.commands.length;
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const stated = [
    ...readme.matchAll(/(\d+) commands in total/g),
    ...readme.matchAll(/There are (\d+) commands/g),
  ].map((match) => Number(match[1]));
  assert.ok(stated.length > 10, 'readme states the total in many places');
  for (const value of stated) {
    assert.equal(value, total);
  }
});
