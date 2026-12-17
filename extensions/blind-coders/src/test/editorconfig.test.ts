/**
 * EditorConfig reader tests — the pure parser, the EditorConfig
 * glob matcher (*, **, ?, {a,b}, {n..m}, [abc], [!abc], anchoring),
 * precedence across a collected chain (nearer file wins, later
 * section wins, unset removes), spoken formats in English and
 * Hindi, and phrase parsing with negations refused and neighbours
 * (format this document, read my settings, explain this file,
 * explain this editorconfig with ai, what is the tab size, what
 * indent does this file use) not hijacked. Plain node:test; the
 * workspace wiring is covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  editorconfigGlobMatches,
  effectiveProperties,
  formatEditorconfigExplain,
  formatEditorconfigIndent,
  formatEditorconfigNoFile,
  formatEditorconfigRules,
  formatEditorconfigTooLarge,
  isEditorconfigName,
  parseEditorconfig,
} from '../editorconfigPure';
import type { EditorconfigSource } from '../editorconfigPure';
import { parseVoiceCommand } from '../parser';

const ROOT = parseEditorconfig(
  [
    '# top-level config',
    'root = true',
    '',
    '[*]',
    'indent_style = space',
    'indent_size = 4',
    'end_of_line = lf',
    'charset = utf-8',
    'trim_trailing_whitespace = true',
    'insert_final_newline = true',
    '',
    '[*.md]',
    'max_line_length = off',
    'trim_trailing_whitespace = false',
    '',
    '[Makefile]',
    'indent_style = tab',
  ].join('\n'),
);

function source(
  label: string,
  relPath: string,
  text: string,
): EditorconfigSource {
  return { label, relPath, info: parseEditorconfig(text) };
}

test('parse: root, sections, properties, comments and blanks', () => {
  assert.equal(ROOT.root, true);
  assert.equal(ROOT.sections.length, 3);
  assert.equal(ROOT.sections[0].glob, '*');
  assert.deepEqual(
    ROOT.sections[0].properties.map((p) => `${p.key}=${p.value}`),
    [
      'indent_style=space',
      'indent_size=4',
      'end_of_line=lf',
      'charset=utf-8',
      'trim_trailing_whitespace=true',
      'insert_final_newline=true',
    ],
  );
  assert.deepEqual(ROOT.malformed, []);
  assert.equal(isEditorconfigName('.editorconfig'), true);
  assert.equal(isEditorconfigName('editorconfig'), false);
});

test('parse: root false, root absent, bad root is malformed not guessed', () => {
  assert.equal(parseEditorconfig('root = false\n').root, false);
  assert.equal(parseEditorconfig('[*]\nindent_size = 2\n').root, undefined);
  const bad = parseEditorconfig('root = yes\n[*]\nindent_size = 2\n');
  assert.equal(bad.root, undefined);
  assert.deepEqual(bad.malformed, [1]);
});

test('parse: colon separator, case-insensitive keys, values as written', () => {
  const info = parseEditorconfig('[*]\nINDENT_SIZE: 2\nCharset = UTF-8-BOM\n');
  assert.deepEqual(
    info.sections[0].properties.map((p) => `${p.key}=${p.value}`),
    ['indent_size=2', 'charset=UTF-8-BOM'],
  );
});

test('parse: malformed lines are named by number, never half-read', () => {
  const info = parseEditorconfig(
    ['root = true', 'this is not a property', '[*]', 'indent_size =', '[unclosed', 'indent_size = 2'].join('\n'),
  );
  assert.deepEqual(info.malformed, [2, 4, 5]);
  const spoken = formatEditorconfigExplain('.editorconfig', info);
  assert.match(spoken, /Warning: 3 lines in \.editorconfig could not be read \(lines 2, 4, 5\)/);
  assert.match(spoken, /Read-only/);
});

test('parse: preamble properties are kept apart from sections', () => {
  const info = parseEditorconfig('root = true\nindent_size = 8\n[*]\nindent_size = 2\n');
  assert.deepEqual(info.preamble.map((p) => p.key), ['indent_size']);
  const spoken = formatEditorconfigExplain('.editorconfig', info);
  assert.match(spoken, /Before the sections it sets indent_size = 8, which applies to no file/);
});

test('glob: * does not cross /, ** does, ? is one character', () => {
  assert.equal(editorconfigGlobMatches('*.js', 'src/app.js'), true);
  assert.equal(editorconfigGlobMatches('src/*.js', 'src/app.js'), true);
  assert.equal(editorconfigGlobMatches('src/*.js', 'src/deep/app.js'), false);
  assert.equal(editorconfigGlobMatches('src/**.js', 'src/deep/app.js'), true);
  assert.equal(editorconfigGlobMatches('src/**/*.js', 'src/app.js'), true);
  assert.equal(editorconfigGlobMatches('src/**/*.js', 'src/deep/app.js'), true);
  assert.equal(editorconfigGlobMatches('file?.txt', 'file1.txt'), true);
  assert.equal(editorconfigGlobMatches('file?.txt', 'file12.txt'), false);
  assert.equal(editorconfigGlobMatches('*', 'a/b/c.txt'), true);
});

test('glob: pattern with / is anchored, without / matches basename anywhere', () => {
  assert.equal(editorconfigGlobMatches('*.md', 'docs/guide.md'), true);
  assert.equal(editorconfigGlobMatches('docs/*.md', 'docs/guide.md'), true);
  assert.equal(editorconfigGlobMatches('docs/*.md', 'sub/docs/guide.md'), false);
  assert.equal(editorconfigGlobMatches('/docs/*.md', 'docs/guide.md'), true);
  assert.equal(editorconfigGlobMatches('/docs/*.md', 'sub/docs/guide.md'), false);
  // A file outside the config directory never matches.
  assert.equal(editorconfigGlobMatches('*', '../outside.txt'), false);
});

test('glob: {a,b,c} alternatives, nesting, and literal single braces', () => {
  assert.equal(editorconfigGlobMatches('*.{js,ts}', 'app.ts'), true);
  assert.equal(editorconfigGlobMatches('*.{js,ts}', 'app.py'), false);
  assert.equal(editorconfigGlobMatches('{src,lib}/**/*.js', 'lib/x/y.js'), true);
  assert.equal(editorconfigGlobMatches('*.{spec,test}.{js,ts}', 'a.spec.ts'), true);
  assert.equal(editorconfigGlobMatches('*.{js,{ts,tsx}}', 'app.tsx'), true);
  assert.equal(editorconfigGlobMatches('{only}.txt', '{only}.txt'), true);
  assert.equal(editorconfigGlobMatches('{only}.txt', 'only.txt'), false);
});

test('glob: {n..m} numeric ranges, including negatives and reversed', () => {
  assert.equal(editorconfigGlobMatches('file{1..3}.txt', 'file2.txt'), true);
  assert.equal(editorconfigGlobMatches('file{1..3}.txt', 'file4.txt'), false);
  assert.equal(editorconfigGlobMatches('file{1..3}.txt', 'file10.txt'), false);
  assert.equal(editorconfigGlobMatches('temp{-2..1}.txt', 'temp-1.txt'), true);
  assert.equal(editorconfigGlobMatches('temp{-2..1}.txt', 'temp2.txt'), false);
  assert.equal(editorconfigGlobMatches('file{3..1}.txt', 'file2.txt'), true);
});

test('glob: [abc], [!abc] and ranges; escaped characters are literal', () => {
  assert.equal(editorconfigGlobMatches('[abc].txt', 'b.txt'), true);
  assert.equal(editorconfigGlobMatches('[abc].txt', 'd.txt'), false);
  assert.equal(editorconfigGlobMatches('[!abc].txt', 'd.txt'), true);
  assert.equal(editorconfigGlobMatches('[!abc].txt', 'b.txt'), false);
  assert.equal(editorconfigGlobMatches('[a-z].txt', 'q.txt'), true);
  assert.equal(editorconfigGlobMatches('literal\\*.txt', 'literal*.txt'), true);
  assert.equal(editorconfigGlobMatches('literal\\*.txt', 'literalx.txt'), false);
});

test('effective: later section wins within a file', () => {
  const effective = effectiveProperties([
    { label: '.editorconfig', relPath: 'README.md', info: ROOT },
  ]);
  const trim = effective.find((p) => p.key === 'trim_trailing_whitespace');
  assert.equal(trim?.value, 'false');
  assert.equal(trim?.sectionGlob, '*.md');
  const max = effective.find((p) => p.key === 'max_line_length');
  assert.equal(max?.value, 'off');
});

test('effective: nearer file wins over a farther one', () => {
  const far = source('.editorconfig', 'src/app.js', 'root = false\n[*]\nindent_size = 4\nend_of_line = lf\n');
  const near = source('src/.editorconfig', 'app.js', '[*.js]\nindent_size = 2\n');
  const effective = effectiveProperties([far, near]);
  const size = effective.find((p) => p.key === 'indent_size');
  assert.equal(size?.value, '2');
  assert.equal(size?.sourceLabel, 'src/.editorconfig');
  // A property only the farther file sets still applies.
  assert.equal(effective.find((p) => p.key === 'end_of_line')?.value, 'lf');
});

test('effective: unset removes and is spoken unset with its source', () => {
  const far = source('.editorconfig', 'src/app.js', '[*]\nmax_line_length = 80\n');
  const near = source('src/.editorconfig', 'app.js', '[*]\nmax_line_length = unset\n');
  const spoken = formatEditorconfigRules('src/app.js', [far, near]);
  assert.match(spoken, /max_line_length is unset \(from \[\*\] in src\/\.editorconfig\)/);
  assert.doesNotMatch(spoken, /max_line_length = 80/);
});

test('effective: never-set properties are said unset, never guessed', () => {
  const spoken = formatEditorconfigRules('src/app.js', [
    { label: '.editorconfig', relPath: 'src/app.js', info: ROOT },
  ]);
  assert.match(spoken, /tab_width is unset/);
  assert.match(spoken, /max_line_length is unset/);
  assert.match(spoken, /indent_style = space \(from \[\*\] in \.editorconfig\)/);
});

test('indent_size = tab is spoken as using tab_width', () => {
  const withWidth = formatEditorconfigIndent('app.js', [
    source('.editorconfig', 'app.js', '[*]\nindent_style = tab\nindent_size = tab\ntab_width = 8\n'),
  ]);
  assert.match(withWidth, /indent_size = tab, meaning use tab_width, which is 8/);
  const without = formatEditorconfigIndent('app.js', [
    source('.editorconfig', 'app.js', '[*]\nindent_size = tab\n'),
  ]);
  assert.match(without, /meaning use tab_width, which is unset/);
});

test('unknown properties are named unknown and spoken as written', () => {
  const spoken = formatEditorconfigRules('app.js', [
    source('.editorconfig', 'app.js', '[*]\nindent_size = 2\nij_anything = Whatever\n'),
  ]);
  assert.match(spoken, /Unknown properties: ij_anything \(unknown property\) = Whatever/);
  const explain = formatEditorconfigExplain(
    '.editorconfig',
    parseEditorconfig('[*]\nweird_key = x\n'),
  );
  assert.match(explain, /weird_key = x \(unknown property\)/);
});

test('explain: root setting, section count and globs, capped', () => {
  const spoken = formatEditorconfigExplain('.editorconfig', ROOT);
  assert.match(spoken, /root = true, so no \.editorconfig above it is read/);
  assert.match(spoken, /It has 3 sections: \[\*\] sets indent_style = space/);
  assert.match(spoken, /\[Makefile\] sets indent_style = tab/);
  const many = parseEditorconfig(
    Array.from({ length: 9 }, (_, i) => `[*.f${i}]\nindent_size = 2`).join('\n'),
  );
  assert.match(
    formatEditorconfigExplain('.editorconfig', many),
    /and 3 more sections/,
  );
  assert.match(
    formatEditorconfigExplain('.editorconfig', parseEditorconfig('')),
    /root is not set.*no sections/,
  );
});

test('hindi: answers are spoken in Devanagari', () => {
  const explain = formatEditorconfigExplain('.editorconfig', ROOT, 'hi');
  assert.match(explain, /root = true है/);
  assert.match(explain, /3 section हैं/);
  assert.match(explain, /यह केवल पढ़ने के लिए है/);
  const rules = formatEditorconfigRules(
    'src/app.js',
    [{ label: '.editorconfig', relPath: 'src/app.js', info: ROOT }],
    'hi',
  );
  assert.match(rules, /src\/app\.js पर लागू formatting नियम/);
  assert.match(rules, /tab_width सेट नहीं है/);
  const indent = formatEditorconfigIndent(
    'src/app.js',
    [{ label: '.editorconfig', relPath: 'src/app.js', info: ROOT }],
    'hi',
  );
  assert.match(indent, /indent_style = space/);
  assert.match(formatEditorconfigNoFile('app.js', 'hi'), /कोई \.editorconfig नहीं मिली/);
  assert.match(formatEditorconfigTooLarge('.editorconfig', 'hi'), /एक megabyte से बड़ी/);
});

test('phrases: english intents', () => {
  assert.equal(parseVoiceCommand('explain this editorconfig').type, 'explainEditorconfig');
  assert.equal(
    parseVoiceCommand('what formatting rules apply to this file').type,
    'editorconfigRulesForFile',
  );
  assert.equal(
    parseVoiceCommand('what indent does this project use').type,
    'editorconfigIndent',
  );
});

test('phrases: hindi and hinglish intents answer in hindi', () => {
  for (const [phrase, type] of [
    ['editorconfig samjhao', 'explainEditorconfig'],
    ['यह editorconfig समझाओ', 'explainEditorconfig'],
    ['is file par kaun se formatting rules lagenge', 'editorconfigRulesForFile'],
    ['इस file पर कौन से formatting rules लगेंगे', 'editorconfigRulesForFile'],
    ['is project mein indent kya hai', 'editorconfigIndent'],
    ['प्रोजेक्ट में इंडेंट क्या है', 'editorconfigIndent'],
  ] as const) {
    const intent = parseVoiceCommand(phrase);
    assert.equal(intent.type, type, phrase);
    assert.equal(
      (intent as { language?: string }).language,
      'hi',
      phrase,
    );
  }
});

test('phrases: negations are refused as unknown', () => {
  for (const phrase of [
    'do not explain this editorconfig',
    'editorconfig mat samjhao',
    'editorconfig मत समझाओ',
    'do not tell me what formatting rules apply to this file',
    'is project mein indent mat batao',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('phrases: neighbours are not hijacked', () => {
  assert.equal(parseVoiceCommand('format this document').type, 'formatDocument');
  assert.equal(parseVoiceCommand('format document').type, 'formatDocument');
  assert.equal(parseVoiceCommand('read my settings').type, 'readSettings');
  assert.notEqual(parseVoiceCommand('explain this file').type, 'explainEditorconfig');
  assert.equal(
    parseVoiceCommand('explain this editorconfig with ai').type,
    'unknown',
  );
  // No existing tab-size phrase, and this reader does not claim it.
  assert.equal(parseVoiceCommand('what is the tab size').type, 'unknown');
  // The file-format reader keeps the file's own indentation.
  assert.equal(
    parseVoiceCommand('what indent does this file use').type,
    'fileIndentationInfo',
  );
});
