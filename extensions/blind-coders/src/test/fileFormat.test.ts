/**
 * File-format info + safe conversion tests — pure detection and
 * conversion plans, spoken formatting, phrase parsing (English,
 * Hindi, Hinglish), negations and neighbour non-hijack. Plain
 * node:test; the VS Code wiring and confirm flow are covered end to
 * end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeFileFormat,
  applyLineEdits,
  contentLines,
  convertLineEndingsText,
  detectIndentation,
  detectLineEndings,
  detectSpaceWidth,
  formatConversionPreview,
  formatFileInfo,
  formatIndentation,
  formatLineEndings,
  planConversion,
} from '../fileFormatPure';
import { parseVoiceCommand } from '../parser';

const TABS = 'function a() {\n\treturn 1;\n\t\treturn 2;\n}\n';
const SPACES2 = 'function a() {\n  return 1;\n    return 2;\n}\n';
const MIXED = 'a\n\tb\n  c\n \td\n    e\n';

test('indentation detection: tabs, spaces with width, mixed, none', () => {
  assert.deepEqual(detectIndentation(TABS), {
    kind: 'tabs',
    width: undefined,
    tabLines: 2,
    spaceLines: 0,
    mixedLines: 0,
    indentedLines: 2,
  });
  const spaces = detectIndentation(SPACES2);
  assert.equal(spaces.kind, 'spaces');
  assert.equal(spaces.width, 2);
  assert.equal(spaces.spaceLines, 2);
  assert.equal(detectIndentation('a\n    b\n        c\n').width, 4);
  assert.equal(detectIndentation('a\n   b\n      c\n').width, 3);
  const mixed = detectIndentation(MIXED);
  assert.equal(mixed.kind, 'mixed');
  assert.equal(mixed.tabLines, 1);
  assert.equal(mixed.spaceLines, 2);
  assert.equal(mixed.mixedLines, 1);
  assert.equal(mixed.width, 2);
  assert.equal(detectIndentation('a\nb\n').kind, 'none');
  assert.equal(detectIndentation('').kind, 'none');
  // Blank lines with stray spaces are not an indentation signal.
  assert.equal(detectIndentation('a\n   \n\tb\n').kind, 'tabs');
  assert.equal(detectSpaceWidth([]), undefined);
  assert.equal(detectSpaceWidth([4, 8, 12]), 4);
  assert.equal(detectSpaceWidth([2, 4, 6]), 2);
});

test('line ending detection: LF, CRLF, mixed, lone CR, none', () => {
  assert.deepEqual(detectLineEndings('a\nb\n'), {
    kind: 'lf',
    lf: 2,
    crlf: 0,
    cr: 0,
  });
  assert.deepEqual(detectLineEndings('a\r\nb\r\n'), {
    kind: 'crlf',
    lf: 0,
    crlf: 2,
    cr: 0,
  });
  const mixed = detectLineEndings('a\nb\r\nc\r\nd\n');
  assert.equal(mixed.kind, 'mixed');
  assert.equal(mixed.lf, 2);
  assert.equal(mixed.crlf, 2);
  assert.equal(detectLineEndings('a\rb\r').cr, 2);
  assert.equal(detectLineEndings('one line').kind, 'none');
  assert.equal(detectLineEndings('').kind, 'none');
});

test('analyze: lines, final newline, trailing whitespace, empty file', () => {
  const info = analyzeFileFormat('a  \nb\t\nc');
  assert.equal(info.lines, 3);
  assert.equal(info.finalNewline, false);
  assert.equal(info.trailingWhitespaceLines, 2);
  assert.equal(info.empty, false);
  const empty = analyzeFileFormat('');
  assert.equal(empty.lines, 0);
  assert.equal(empty.bytes, 0);
  assert.equal(empty.finalNewline, false);
  assert.equal(empty.empty, true);
  assert.equal(analyzeFileFormat('a\n').lines, 1);
  assert.equal(analyzeFileFormat('a\n').finalNewline, true);
  assert.equal(analyzeFileFormat('héllo\n').bytes, 7);
});

test('convert indentation to spaces: leading only, tab stops, width', () => {
  const plan = planConversion(TABS, 'indentToSpaces', { width: 4 });
  assert.equal(plan.linesChanged, 2);
  assert.equal(plan.width, 4);
  assert.equal(
    applyLineEdits(TABS, plan.edits),
    'function a() {\n    return 1;\n        return 2;\n}\n',
  );
  // Tabs inside the line (a string) are never touched.
  const inner = 'a\n\tconst s = "x\t y";\n';
  const innerPlan = planConversion(inner, 'indentToSpaces', { width: 2 });
  assert.equal(
    applyLineEdits(inner, innerPlan.edits),
    'a\n  const s = "x\t y";\n',
  );
  // Already spaces: nothing to change.
  assert.equal(planConversion(SPACES2, 'indentToSpaces').linesChanged, 0);
  // Mixed prefix expands by tab stops.
  const mixedPlan = planConversion(' \tx\n', 'indentToSpaces', { width: 4 });
  assert.equal(applyLineEdits(' \tx\n', mixedPlan.edits), '    x\n');
});

test('convert indentation to tabs: detected width, remainder kept', () => {
  const plan = planConversion(SPACES2, 'indentToTabs');
  assert.equal(plan.width, 2);
  assert.equal(plan.linesChanged, 2);
  assert.equal(
    applyLineEdits(SPACES2, plan.edits),
    'function a() {\n\treturn 1;\n\t\treturn 2;\n}\n',
  );
  // Alignment remainder under one level stays spaces.
  const aligned = 'a\n      b\n';
  const alignedPlan = planConversion(aligned, 'indentToTabs', { width: 4 });
  assert.equal(applyLineEdits(aligned, alignedPlan.edits), 'a\n\t  b\n');
  assert.equal(planConversion(TABS, 'indentToTabs').linesChanged, 0);
});

test('conversion skips multiline string and YAML block content', () => {
  const template = 'const s = `\n\tinside  \n`;\n\toutside\n';
  const plan = planConversion(template, 'indentToSpaces', { width: 2 });
  assert.equal(plan.linesChanged, 1);
  assert.equal(plan.skippedContentLines, 1);
  assert.equal(
    applyLineEdits(template, plan.edits),
    'const s = `\n\tinside  \n`;\n  outside\n',
  );
  const trim = planConversion(template, 'trimTrailingWhitespace');
  assert.equal(trim.linesChanged, 0);
  assert.equal(trim.skippedContentLines, 1);

  const python = 's = """\n    inside  \n"""\n    outside\n';
  const pyTrim = planConversion(python, 'trimTrailingWhitespace', {
    languageId: 'python',
  });
  assert.equal(pyTrim.skippedContentLines, 1);
  assert.equal(pyTrim.linesChanged, 0);

  const yaml = 'run: |\n  echo hi  \n    indented\nnext: 1\n';
  const yamlTrim = planConversion(yaml, 'trimTrailingWhitespace', {
    languageId: 'yaml',
  });
  assert.equal(yamlTrim.linesChanged, 0);
  assert.equal(yamlTrim.skippedContentLines, 1);
  assert.ok(contentLines(yaml.split('\n'), 'yaml').has(2));
});

test('trim trailing whitespace: counts, markdown hard breaks kept', () => {
  const text = 'a  \nb\t\nc\nd \n';
  const plan = planConversion(text, 'trimTrailingWhitespace');
  assert.equal(plan.linesChanged, 3);
  assert.equal(applyLineEdits(text, plan.edits), 'a\nb\nc\nd\n');
  const md = 'hard break  \nsoft \nplain\n';
  const mdPlan = planConversion(md, 'trimTrailingWhitespace', {
    languageId: 'markdown',
  });
  assert.equal(mdPlan.linesChanged, 1);
  assert.equal(mdPlan.skippedHardBreakLines, 1);
  assert.equal(applyLineEdits(md, mdPlan.edits), 'hard break  \nsoft\nplain\n');
  // Same text outside markdown trims both.
  assert.equal(planConversion(md, 'trimTrailingWhitespace').linesChanged, 2);
});

test('line ending conversion plans count only lines that change', () => {
  const mixed = 'a\nb\r\nc\r\nd';
  assert.equal(planConversion(mixed, 'lineEndingsToLf').linesChanged, 2);
  assert.equal(planConversion(mixed, 'lineEndingsToCrlf').linesChanged, 1);
  assert.equal(planConversion('a\nb\n', 'lineEndingsToLf').linesChanged, 0);
  assert.equal(convertLineEndingsText(mixed, 'lf'), 'a\nb\nc\nd');
  assert.equal(convertLineEndingsText(mixed, 'crlf'), 'a\r\nb\r\nc\r\nd');
  assert.equal(planConversion('', 'lineEndingsToLf').linesChanged, 0);
});

test('spoken answers: indentation, line endings, file info, preview', () => {
  assert.match(
    formatIndentation('auth.js', detectIndentation(TABS)),
    /auth\.js uses tab indentation, 2 lines\./,
  );
  assert.match(
    formatIndentation('auth.js', detectIndentation(SPACES2)),
    /2-space indentation, 2 lines/,
  );
  assert.match(
    formatIndentation('auth.js', detectIndentation(MIXED)),
    /mixed indentation: 1 with tabs, 2 with spaces, 1 with both, space width looks like 2/,
  );
  assert.match(
    formatIndentation('auth.js', detectIndentation('a\n')),
    /no indented lines/,
  );
  assert.match(
    formatLineEndings('auth.js', detectLineEndings('a\nb\r\n')),
    /mixed line endings: 1 LF, 1 CRLF/,
  );
  const info = analyzeFileFormat('a  \nb\n');
  const spoken = formatFileInfo(
    { fileName: 'auth.js', languageId: 'javascript' },
    info,
  );
  assert.match(spoken, /language javascript, 2 lines/);
  assert.match(spoken, /encoding unknown/);
  assert.match(spoken, /final newline yes/);
  assert.match(spoken, /1 line with trailing whitespace/);
  assert.match(
    formatFileInfo(
      { fileName: 'auth.js', languageId: 'javascript', encoding: 'utf8' },
      info,
    ),
    /encoding utf8/,
  );
  assert.match(
    formatFileInfo(
      { fileName: 'empty.js', languageId: 'javascript' },
      analyzeFileFormat(''),
    ),
    /empty\.js is empty/,
  );
  const preview = formatConversionPreview(
    planConversion(TABS, 'indentToSpaces', { width: 4 }),
    'auth.js',
  );
  assert.match(preview, /Preview: convert indentation to spaces, width 4/);
  assert.match(preview, /2 lines would change/);
  assert.match(preview, /Nothing has changed yet\. Say yes to apply, or no to cancel/);
  // Hindi answers when asked in Hindi.
  assert.match(
    formatIndentation('auth.js', detectIndentation(TABS), 'hi'),
    /टैब इंडेंटेशन/,
  );
  assert.match(
    formatFileInfo(
      { fileName: 'auth.js', languageId: 'javascript' },
      info,
      'hi',
    ),
    /एन्कोडिंग पता नहीं/,
  );
  assert.match(
    formatConversionPreview(
      planConversion(TABS, 'indentToSpaces', { width: 4 }),
      'auth.js',
      'hi',
    ),
    /प्रीव्यू:.*हाँ कहें/,
  );
});

test('phrases: english info and conversions parse exactly', () => {
  assert.deepEqual(parseVoiceCommand('what indentation does this file use'), {
    type: 'fileIndentationInfo',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('tabs or spaces'), {
    type: 'fileIndentationInfo',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what line endings'), {
    type: 'fileLineEndingsInfo',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('file info'), {
    type: 'fileInfo',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('convert indentation to spaces'), {
    type: 'convertFileFormat',
    conversion: 'indentToSpaces',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('convert spaces to tabs'), {
    type: 'convertFileFormat',
    conversion: 'indentToTabs',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('convert line endings to lf'), {
    type: 'convertFileFormat',
    conversion: 'lineEndingsToLf',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('convert line endings to windows'), {
    type: 'convertFileFormat',
    conversion: 'lineEndingsToCrlf',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('trim trailing whitespace'), {
    type: 'convertFileFormat',
    conversion: 'trimTrailingWhitespace',
    language: 'en',
  });
  assert.equal(
    parseVoiceCommand('confirm conversion').type,
    'confirmFileFormatConversion',
  );
  assert.equal(
    parseVoiceCommand('cancel conversion').type,
    'cancelFileFormatConversion',
  );
});

test('phrases: hindi and hinglish ask, hindi answers', () => {
  assert.deepEqual(parseVoiceCommand('इंडेंटेशन बताओ'), {
    type: 'fileIndentationInfo',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('indentation batao'), {
    type: 'fileIndentationInfo',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('लाइन एंडिंग बताओ'), {
    type: 'fileLineEndingsInfo',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('file ki jankari batao'), {
    type: 'fileInfo',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('टैब को स्पेस में बदलो'), {
    type: 'convertFileFormat',
    conversion: 'indentToSpaces',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('spaces ko tabs mein badlo'), {
    type: 'convertFileFormat',
    conversion: 'indentToTabs',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('लाइन एंडिंग lf करो'), {
    type: 'convertFileFormat',
    conversion: 'lineEndingsToLf',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('trailing whitespace hatao'), {
    type: 'convertFileFormat',
    conversion: 'trimTrailingWhitespace',
    language: 'hi',
  });
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const negated of [
    'do not convert indentation to spaces',
    "don't trim trailing whitespace",
    'never convert line endings to lf',
    'indentation mat batao',
    'इंडेंटेशन मत बताओ',
    'trailing whitespace mat hatao',
  ]) {
    assert.equal(
      parseVoiceCommand(negated).type,
      'unknown',
      `"${negated}" must be refused`,
    );
  }
  // Existing refactor/settings/tab phrases keep their intents.
  assert.equal(parseVoiceCommand('format document').type, 'formatDocument');
  assert.equal(parseVoiceCommand('format file').type, 'formatDocument');
  assert.equal(parseVoiceCommand('format').type, 'formatDocument');
  assert.equal(parseVoiceCommand('फाइल फॉर्मेट करो').type, 'formatDocument');
  assert.equal(parseVoiceCommand('file format karo').type, 'formatDocument');
  assert.equal(parseVoiceCommand('indent this line').type, 'indentLines');
  assert.equal(parseVoiceCommand('outdent this line').type, 'indentLines');
  assert.equal(parseVoiceCommand('set font size to 18').type, 'setFontSize');
  assert.equal(parseVoiceCommand('increase font size').type, 'fontSizeBigger');
  assert.notEqual(parseVoiceCommand('next tab').type, 'convertFileFormat');
  assert.notEqual(parseVoiceCommand('switch to tab 2').type, 'convertFileFormat');
  assert.notEqual(parseVoiceCommand('close tab').type, 'convertFileFormat');
  assert.notEqual(
    parseVoiceCommand('what does this file do').type,
    'fileInfo',
  );
});
