/**
 * .gitattributes reader tests — parsing (comments, macro
 * definitions, negation refused, malformed lines warned by
 * number), git precedence (deeper file wins, later line wins,
 * .git/info/attributes highest), the binary macro and custom
 * macros, set/unset/value/unspecified kept distinct, directory
 * patterns not applying recursively, LFS patterns, spoken
 * answers in English and Hindi (Devanagari), phrase parsing
 * with negations refused and neighbours (is this file ignored,
 * explain this file, is this file binary) not hijacked, help
 * lengths, and every stated README command total matching
 * package.json. Plain node:test; editor wiring is covered in
 * simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  effectiveAttributes,
  formatExplainGitattributes,
  formatFileAttributes,
  formatLfsPatterns,
  lfsPatterns,
  parseGitattributes,
} from '../gitattributesPure';
import type { GitattributesSource } from '../gitattributesPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

function source(
  text: string,
  label = '.gitattributes',
  base = '',
  topLevel = base === '',
): GitattributesSource {
  return {
    label,
    base,
    topLevel,
    info: parseGitattributes(text, label, base, topLevel),
  };
}

const ROOT = [
  '# line endings and binaries',
  '* text=auto',
  '*.txt text eol=lf',
  '*.png binary',
  '*.psd filter=lfs diff=lfs merge=lfs -text',
  'docs/*.md linguist-language=Markdown export-ignore',
  'build/ text',
  '!keep.txt text',
  'lonely-pattern',
  '*.bin bad!attr',
  '[attr]generated linguist-generated -diff',
  '*.pb.go generated',
].join('\n');

test('parse: rules, macro def, warnings by line', () => {
  const parsed = parseGitattributes(ROOT, '.gitattributes', '', true);
  assert.equal(parsed.macros.length, 1);
  assert.equal(parsed.macros[0].name, 'generated');
  const kinds = parsed.warnings.map((w) => [w.kind, w.line]);
  assert.deepEqual(kinds, [
    ['negation', 8],
    ['noAttributes', 9],
    ['badAttribute', 10],
  ]);
  const psd = parsed.rules.find((rule) => rule.pattern === '*.psd');
  assert.deepEqual(psd?.attrs[0], {
    name: 'filter',
    state: 'value',
    value: 'lfs',
  });
});

test('parse: macro in a subdirectory is warned and ignored', () => {
  const parsed = parseGitattributes(
    '[attr]mine -diff\n*.x mine',
    'sub/.gitattributes',
    'sub',
    false,
  );
  assert.equal(parsed.macros.length, 0);
  assert.equal(parsed.warnings[0].kind, 'macroInSubdir');
  assert.equal(parsed.warnings[0].line, 1);
});

test('effective: deeper file and later line win, info highest', () => {
  const sources = [
    source('*.txt text eol=lf\n*.txt eol=crlf'),
    source('*.txt -text eol=lf', 'sub/.gitattributes', 'sub'),
    source('*.txt eol=crlf', '.git/info/attributes', '', true),
  ];
  const { attrs } = effectiveAttributes(sources, 'sub/notes.txt');
  const byName = new Map(attrs.map((attr) => [attr.name, attr]));
  // Deeper file unset text over the root's set.
  assert.equal(byName.get('text')?.state, 'unset');
  assert.equal(byName.get('text')?.source, 'sub/.gitattributes');
  // info/attributes overrides both in-tree files (git semantics).
  assert.equal(byName.get('eol')?.value, 'crlf');
  assert.equal(byName.get('eol')?.source, '.git/info/attributes');
  // Without info, the later line in the root wins over the first.
  const rootOnly = effectiveAttributes([sources[0]], 'notes.txt');
  assert.equal(
    rootOnly.attrs.find((attr) => attr.name === 'eol')?.value,
    'crlf',
  );
});

test('effective: binary macro expands, explicit attr overrides', () => {
  const sources = [source('*.png binary\n*.jpg binary diff')];
  const png = effectiveAttributes(sources, 'img/logo.png');
  const byName = new Map(png.attrs.map((attr) => [attr.name, attr]));
  assert.equal(byName.get('binary')?.state, 'set');
  for (const name of ['diff', 'merge', 'text']) {
    assert.equal(byName.get(name)?.state, 'unset', name);
    assert.equal(byName.get(name)?.viaMacro, 'binary', name);
  }
  const jpg = effectiveAttributes(sources, 'photo.jpg');
  assert.equal(
    jpg.attrs.find((attr) => attr.name === 'diff')?.state,
    'set',
    'diff after binary on the same line wins',
  );
  const spoken = formatFileAttributes('img/logo.png', sources, 'en');
  assert.match(spoken, /binary is set, which is a macro for -diff -merge -text/);
  assert.match(spoken, /through the binary macro/);
  assert.match(spoken, /pattern "\*\.png" in \.gitattributes line 1/);
  assert.match(spoken, /did not run git; this is read-only/);
});

test('effective: custom macro, unspecified vs unset, custom attr', () => {
  const sources = [
    source(
      '[attr]generated linguist-generated -diff\n*.pb.go generated my-flag=on\n*.txt text\n*.md !text -diff',
    ),
  ];
  const gen = effectiveAttributes(sources, 'api.pb.go');
  assert.equal(
    gen.attrs.find((attr) => attr.name === 'linguist-generated')?.state,
    'set',
  );
  assert.equal(
    gen.attrs.find((attr) => attr.name === 'diff')?.viaMacro,
    'generated',
  );
  const spoken = formatFileAttributes('api.pb.go', sources, 'en');
  assert.match(spoken, /custom attribute my-flag is on/);
  const md = formatFileAttributes('README.md', sources, 'en');
  assert.match(md, /text is unspecified \(reset with !text\)/);
  assert.match(md, /diff is unset/);
});

test('matching: basename any depth, anchored, no directory recursion', () => {
  const sources = [source(ROOT)];
  // *.png matches at any depth.
  assert.ok(
    effectiveAttributes(sources, 'a/b/c.png').attrs.length > 0,
  );
  // docs/*.md is anchored and * does not cross a slash.
  assert.equal(
    effectiveAttributes(sources, 'docs/guide.md').attrs.find(
      (attr) => attr.name === 'linguist-language',
    )?.value,
    'Markdown',
  );
  assert.equal(
    effectiveAttributes(sources, 'docs/deep/guide.md').attrs.find(
      (attr) => attr.name === 'linguist-language',
    ),
    undefined,
  );
  // build/ matches the directory only; files inside get nothing
  // from it, and the answer says so.
  const inside = formatFileAttributes('build/app.js', sources, 'en');
  assert.match(inside, /matches a parent directory/);
  assert.match(inside, /does not apply to the files inside/);
  // The negated line was refused, not applied.
  const keep = effectiveAttributes(sources, 'keep.txt');
  assert.equal(
    keep.attrs.find((attr) => attr.name === 'text')?.pattern,
    '*.txt',
  );
});

test('spoken: LFS, drivers, encoding, export, linguist named', () => {
  const sources = [
    source(
      '*.psd filter=lfs diff=lfs merge=lfs -text\n' +
        '*.sh text eol=lf working-tree-encoding=UTF-16 diff=astextplain merge=union export-subst\n' +
        'vendor/** linguist-vendored',
    ),
  ];
  const psd = formatFileAttributes('art/hero.psd', sources, 'en');
  assert.match(psd, /filter is lfs, so this file goes through Git LFS/);
  assert.match(psd, /diff driver is lfs \(Git LFS\)/);
  const sh = formatFileAttributes('run.sh', sources, 'en');
  assert.match(sh, /eol is lf/);
  assert.match(sh, /working-tree-encoding is UTF-16/);
  assert.match(sh, /diff driver is astextplain/);
  assert.match(sh, /merge driver is union/);
  assert.match(sh, /export-subst is set/);
  const vendored = formatFileAttributes('vendor/lib.js', sources, 'en');
  assert.match(vendored, /linguist-vendored is set/);
  const none = formatFileAttributes('src/main.ts', sources, 'en');
  assert.match(none, /No attributes apply to src\/main\.ts/);
  assert.match(none, /every attribute is unspecified/);
});

test('explain and LFS: counts, kinds, patterns, honest none', () => {
  const sources = [source(ROOT)];
  const explained = formatExplainGitattributes(sources, 'en');
  assert.match(explained, /has 7 rules in total/);
  assert.match(explained, /patterns: \*, \*\.txt, \*\.png, \*\.psd/);
  assert.match(explained, /attributes used: text, eol, binary, filter/);
  assert.match(explained, /Git LFS patterns: \*\.psd/);
  assert.match(explained, /custom macros defined: generated/);
  assert.match(explained, /negation is not allowed/);
  assert.match(explained, /line 8/);
  assert.deepEqual(
    lfsPatterns(sources).map((rule) => rule.pattern),
    ['*.psd'],
  );
  const lfs = formatLfsPatterns(sources, 'en');
  assert.match(lfs, /These patterns use Git LFS/);
  assert.match(lfs, /"\*\.psd" \(\.gitattributes line 5\)/);
  const noLfs = formatLfsPatterns([source('*.txt text')], 'en');
  assert.match(noLfs, /No files use Git LFS/);
  const half = formatLfsPatterns([source('*.bin diff=lfs')], 'en');
  assert.match(half, /half-finished LFS setup/);
});

test('spoken: hindi answers in Devanagari', () => {
  const sources = [source(ROOT)];
  const file = formatFileAttributes('art/hero.psd', sources, 'hi');
  assert.match(file, /Git art\/hero\.psd को ऐसे treat करता है/);
  assert.match(file, /यह file Git LFS में जाएगी/);
  assert.match(file, /मैंने git नहीं चलाया/);
  const explained = formatExplainGitattributes(sources, 'hi');
  assert.match(explained, /कुल 7 rules हैं/);
  const lfs = formatLfsPatterns(sources, 'hi');
  assert.match(lfs, /ये patterns Git LFS इस्तेमाल करते हैं/);
  const none = formatLfsPatterns([source('*.txt text')], 'hi');
  assert.match(none, /कोई भी file Git LFS इस्तेमाल नहीं करती/);
});

test('phrases: english intents', () => {
  const cases: [string, object][] = [
    [
      'what attributes does this file have',
      { type: 'gitattributesFile', language: 'en' },
    ],
    [
      'how does git treat this file',
      { type: 'gitattributesFile', language: 'en' },
    ],
    [
      'explain the gitattributes file',
      { type: 'gitattributesExplain', language: 'en' },
    ],
    [
      'which files use git lfs',
      { type: 'gitattributesLfs', language: 'en' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: hindi and hinglish ask, hindi answers', () => {
  const cases: [string, object][] = [
    [
      'is file ko git kaise treat karta hai',
      { type: 'gitattributesFile', language: 'hi' },
    ],
    [
      'इस file को git कैसे treat करता है',
      { type: 'gitattributesFile', language: 'hi' },
    ],
    ['gitattributes samjhao', { type: 'gitattributesExplain', language: 'hi' }],
    [
      'gitattributes समझाओ',
      { type: 'gitattributesExplain', language: 'hi' },
    ],
    [
      'kaun si files git lfs use karti hain',
      { type: 'gitattributesLfs', language: 'hi' },
    ],
    [
      'कौन सी files git lfs use करती हैं',
      { type: 'gitattributesLfs', language: 'hi' },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain the gitattributes file',
    'never tell me which files use git lfs',
    'gitattributes mat samjhao',
    'lfs mat batao',
    'gitattributes मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.deepEqual(parseVoiceCommand('is this file ignored'), {
    type: 'gitignoreCheck',
    language: 'en',
  });
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  // Nobody owns this yet; it must not become an attributes ask.
  assert.equal(parseVoiceCommand('is this file binary').type, 'unknown');
  assert.notEqual(
    parseVoiceCommand('explain gitattributes with ai').type,
    'gitattributesExplain',
  );
});

test('help: gitattributes aliases reach git, lengths under cap', () => {
  for (const alias of ['gitattributes', 'attributes', 'git lfs', 'lfs']) {
    assert.equal(formatHelp(alias), formatHelp('git'), alias);
  }
  assert.ok(formatHelp('git').length < 500, 'git under 500');
  assert.ok(formatHelp().length < 500, 'overview under 500');
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const count = pkg.contributes.commands.length;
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
  assert.match(readme, /Gitattributes reader by voice/);
});
