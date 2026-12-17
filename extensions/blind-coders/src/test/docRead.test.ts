/**
 * Document reading tests — pure paragraph/sentence segmentation,
 * markdown cleaning, spoken formatting and phrase parsing.
 * Plain node:test; the VS Code wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_DOC_SPOKEN_CHARS,
  capDocSpoken,
  cleanInlineMarkdown,
  formatDocEdge,
  formatDocumentStats,
  formatParagraphRead,
  formatSentenceRead,
  resolveDocIndex,
  resolveDocMode,
  segmentDocument,
  splitSentenceRanges,
} from '../docReadPure';
import { parseVoiceCommand } from '../parser';

const GUIDE = [
  '# Guide',
  '',
  'Dr. Rao paid 3.14 lakh, e.g. in cash. See [the docs](https://example.com/a.b) now!',
  'Wrapped **bold** line continues here.',
  '',
  '- first item. More here.',
  '- [ ] ship it',
  '1. numbered one',
  '',
  '```ts',
  'const x = 1.5; // hi. there',
  '```',
  '',
  '## Next section',
  '',
  'यह पहला वाक्य है। यह दूसरा वाक्य है।',
  '',
  '| Name | Age |',
  '|---|---|',
  '| Asha | 30 |',
].join('\n');

test('segmentDocument: headings, paragraphs, lists, fence, table', () => {
  const seg = segmentDocument(GUIDE, 'markdown');
  assert.deepEqual(
    seg.blocks.map((b) => b.kind),
    [
      'heading',
      'paragraph',
      'listItem',
      'listItem',
      'listItem',
      'codeBlock',
      'heading',
      'paragraph',
      'table',
    ],
  );
  assert.equal(seg.headingCount, 2);
  assert.equal(seg.blocks[0].spoken, 'Guide');
  assert.equal(seg.blocks[0].headingLevel, 1);
  // Wrapped lines are one paragraph; links and emphasis cleaned.
  assert.equal(
    seg.blocks[1].spoken,
    'Dr. Rao paid 3.14 lakh, e.g. in cash. See the docs now! Wrapped bold line continues here.',
  );
  assert.equal(seg.blocks[1].startLine, 2);
  assert.equal(seg.blocks[1].endLine, 3);
  assert.equal(seg.blocks[3].task, 'open');
  assert.equal(seg.blocks[4].listNumber, 1);
  assert.equal(seg.blocks[5].codeLanguage, 'ts');
  assert.deepEqual(seg.blocks[8].tableColumns, ['Name', 'Age']);
  assert.equal(seg.blocks[8].tableRows, 1);
});

test('segmentDocument: sentences respect abbreviations and decimals', () => {
  const seg = segmentDocument(GUIDE, 'markdown');
  assert.deepEqual(
    seg.sentences.map((s) => s.spoken),
    [
      'Guide',
      'Dr. Rao paid 3.14 lakh, e.g. in cash.',
      'See the docs now!',
      'Wrapped bold line continues here.',
      'first item.',
      'More here.',
      'ship it',
      'numbered one',
      '', // the code fence is one announced unit, never dumped
      'Next section',
      'यह पहला वाक्य है।',
      'यह दूसरा वाक्य है।',
      '', // the table likewise
    ],
  );
  // The first sentence of a list item starts after the marker.
  const item = seg.sentences[4];
  assert.equal(GUIDE.slice(item.start, item.end), 'first item.');
});

test('splitSentenceRanges: initials, ellipsis, quotes, versions', () => {
  const split = (text: string): string[] =>
    splitSentenceRanges(text).map((r) => text.slice(r.start, r.end));
  assert.deepEqual(
    split('J. R. R. Tolkien wrote it. Prof. Smith agreed... Then left.'),
    [
      'J. R. R. Tolkien wrote it.',
      'Prof. Smith agreed...',
      'Then left.',
    ],
  );
  assert.deepEqual(split('Wait... then go. Mr. Lee said "Stop." She stopped.'), [
    'Wait... then go.',
    'Mr. Lee said "Stop."',
    'She stopped.',
  ]);
  assert.deepEqual(
    split('Version 1.2.3 shipped. See file.txt now. Was it 2.5 kg? Yes!'),
    ['Version 1.2.3 shipped.', 'See file.txt now.', 'Was it 2.5 kg?', 'Yes!'],
  );
  assert.deepEqual(split('No stop at the end'), ['No stop at the end']);
  assert.deepEqual(split('U.S. Army base. It is big.'), [
    'U.S. Army base.',
    'It is big.',
  ]);
});

test('splitSentenceRanges: Hindi danda ends sentences, space or not', () => {
  const text = 'पहला वाक्य है। दूसरा वाक्य है।तीसरा वाक्य है॥';
  assert.deepEqual(
    splitSentenceRanges(text).map((r) => text.slice(r.start, r.end)),
    ['पहला वाक्य है।', 'दूसरा वाक्य है।', 'तीसरा वाक्य है॥'],
  );
});

test('segmentDocument: CRLF, blank-line paragraphs, setext headings', () => {
  const crlf = segmentDocument(
    '# Title\r\n\r\nFirst para.\r\nStill same.\r\n\r\nSecond para.',
    'markdown',
  );
  assert.deepEqual(
    crlf.blocks.map((b) => [b.kind, b.spoken]),
    [
      ['heading', 'Title'],
      ['paragraph', 'First para. Still same.'],
      ['paragraph', 'Second para.'],
    ],
  );
  const setext = segmentDocument(
    'Big Title\n=========\n\nBody.\n\nSmall\n-----\n\nMore.',
    'markdown',
  );
  assert.deepEqual(
    setext.blocks.map((b) => [b.kind, b.headingLevel ?? 0, b.spoken]),
    [
      ['heading', 1, 'Big Title'],
      ['paragraph', 0, 'Body.'],
      ['heading', 2, 'Small'],
      ['paragraph', 0, 'More.'],
    ],
  );
});

test('segmentDocument: front matter, quote split, rule, references', () => {
  const seg = segmentDocument(
    [
      '---',
      'title: Hi',
      '---',
      '',
      '> Quoted one. Still quoted.',
      '>',
      '> Second quoted.',
      '',
      'Above.',
      '',
      '---',
      '',
      'See [docs][d] and ![logo](x.png).',
      '',
      '[d]: https://example.com',
    ].join('\n'),
    'markdown',
  );
  assert.deepEqual(
    seg.blocks.map((b) => b.kind),
    ['frontmatter', 'quote', 'quote', 'paragraph', 'rule', 'paragraph'],
  );
  assert.equal(seg.blocks[5].spoken, 'See docs and image: logo.');
  assert.match(formatParagraphRead(seg, 0), /Front matter, 3 lines/);
  assert.match(formatParagraphRead(seg, 1), /Quote: Quoted one\./);
  assert.match(formatParagraphRead(seg, 4), /Horizontal rule\./);
});

test('segmentDocument: nested lists and ordered-list interruption rule', () => {
  const nested = segmentDocument(
    '- outer\n  - inner\n  continuation\n- second',
    'markdown',
  );
  assert.deepEqual(
    nested.blocks.map((b) => b.spoken),
    ['outer', 'inner continuation', 'second'],
  );
  // "2024." mid-paragraph is prose, "1." starts a list.
  const prose = segmentDocument(
    'It happened in\n2024. Things changed.\n\nSteps:\n1. first step',
    'markdown',
  );
  assert.deepEqual(
    prose.blocks.map((b) => b.kind),
    ['paragraph', 'paragraph', 'listItem'],
  );
});

test('cleanInlineMarkdown: links, code, images, urls, entities', () => {
  assert.equal(
    cleanInlineMarkdown('Run `npm test` then read [the guide](https://x.dev/g).'),
    'Run npm test then read the guide.',
  );
  assert.equal(
    cleanInlineMarkdown('See https://www.example.com/docs/a.b for more &amp; more.'),
    'See link to example.com for more & more.',
  );
  assert.equal(
    cleanInlineMarkdown('![a **cat**](cat.png) and ~~gone~~ _kept_ snake_case_name'),
    'image: a cat and gone kept snake_case_name',
  );
  assert.equal(cleanInlineMarkdown('a \\*literal\\* star'), 'a *literal* star');
});

test('resolveDocIndex: inside, gap, and both edges', () => {
  const seg = segmentDocument('One.\n\nTwo.\n\nThree.', 'markdown');
  const blocks = seg.blocks;
  const inTwo = blocks[1].start + 1;
  assert.equal(resolveDocIndex(blocks, inTwo, 'current'), 1);
  assert.equal(resolveDocIndex(blocks, inTwo, 'next'), 2);
  assert.equal(resolveDocIndex(blocks, inTwo, 'previous'), 0);
  // Cursor on the blank line before "Two": next/current land on
  // Two (never skip it), previous lands on One.
  const gap = blocks[0].end + 1;
  assert.equal(resolveDocIndex(blocks, gap, 'current'), 1);
  assert.equal(resolveDocIndex(blocks, gap, 'next'), 1);
  assert.equal(resolveDocIndex(blocks, gap, 'previous'), 0);
  // Edges refuse instead of wrapping.
  assert.equal(resolveDocIndex(blocks, blocks[2].start, 'next'), undefined);
  assert.equal(resolveDocIndex(blocks, blocks[0].start, 'previous'), undefined);
  assert.equal(resolveDocIndex(blocks, 0, 'previous'), undefined);
  assert.equal(resolveDocIndex([], 0, 'next'), undefined);
});

test('format: paragraph/sentence/stats in English and Hindi', () => {
  const seg = segmentDocument(GUIDE, 'markdown');
  assert.match(
    formatParagraphRead(seg, 0),
    /^Heading level 1\. Paragraph 1 of 9, line 1: Guide$/,
  );
  assert.match(
    formatParagraphRead(seg, 5),
    /^Paragraph 6 of 9, lines 10 to 12: Code block, ts, 3 lines, not read aloud\.$/,
  );
  assert.match(
    formatParagraphRead(seg, 3),
    /Unchecked item: ship it$/,
  );
  assert.match(
    formatSentenceRead(seg, 1),
    /^Sentence 2 of 13, line 3: Dr\. Rao/,
  );
  assert.match(
    formatDocumentStats(seg),
    /^This document has 9 paragraphs, 2 headings, 13 sentences and about \d+ words\. Say what's in this file to hear the headings\.$/,
  );
  assert.match(formatParagraphRead(seg, 1, 'hi'), /^पैराग्राफ़ 2 \/ 9, लाइन 3 से 4: /);
  assert.match(formatSentenceRead(seg, 10, 'hi'), /^वाक्य 11 \/ 13, लाइन 16: यह पहला/);
  assert.match(formatDocumentStats(seg, 'hi'), /9 पैराग्राफ़, 2 हेडिंग, 13 वाक्य/);
  assert.match(formatDocEdge('paragraph', 'next', 9), /last paragraph, 9 of 9/);
  assert.match(formatDocEdge('sentence', 'previous', 13, 'hi'), /पहला वाक्य/);
});

test('format: long paragraphs are capped with a continuation hint', () => {
  const long = `${'A very long sentence here. '.repeat(120)}The end.`;
  const seg = segmentDocument(long, 'markdown');
  const spoken = formatParagraphRead(seg, 0);
  assert.ok(spoken.length < MAX_DOC_SPOKEN_CHARS + 300);
  assert.match(spoken, /This paragraph is long, \d+ characters\. Say read this sentence, then next sentence/);
  assert.equal(capDocSpoken('short.', 'paragraph', 'en'), 'short.');
  assert.match(capDocSpoken(long, 'paragraph', 'hi'), /यह पैराग्राफ़ लंबा है/);
});

test('code and text modes are honest about what a unit is', () => {
  assert.equal(resolveDocMode('/w/guide.md', 'javascript'), 'markdown');
  assert.equal(resolveDocMode('/w/notes.txt', 'plaintext'), 'text');
  assert.equal(resolveDocMode('/w/auth.js', 'javascript'), 'code');
  assert.equal(resolveDocMode('/w/README', undefined), 'text');
  const code = segmentDocument(
    'function a() {\n  return 1;\n}\n\n// Logs out. Clears session.\nfunction b() {}',
    'code',
  );
  assert.equal(code.blocks.length, 2);
  assert.match(formatParagraphRead(code, 0), /^Block 1 of 2, lines 1 to 3: function a/);
  assert.match(
    formatDocumentStats(code),
    /^This is a code file: 2 blank-line blocks and 3 sentences\./,
  );
  // Plain text: # is not a heading, ** is not emphasis.
  const text = segmentDocument('# not heading\n\nPara **raw** here.', 'text');
  assert.equal(text.headingCount, 0);
  assert.equal(text.blocks[1].spoken, 'Para **raw** here.');
});

test('phrases: English paragraph/sentence/count grid', () => {
  assert.deepEqual(parseVoiceCommand('read this paragraph'), {
    type: 'readParagraph',
    direction: 'current',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('next paragraph'), {
    type: 'readParagraph',
    direction: 'next',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('read the previous sentence'), {
    type: 'readSentence',
    direction: 'previous',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('how many headings in this document'), {
    type: 'documentStats',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('how many paragraphs are there'), {
    type: 'documentStats',
    language: 'en',
  });
});

test('phrases: Hinglish and Devanagari ask in Hindi, answer in Hindi', () => {
  assert.deepEqual(parseVoiceCommand('agla paragraph padho'), {
    type: 'readParagraph',
    direction: 'next',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('pichla sentence padho'), {
    type: 'readSentence',
    direction: 'previous',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('अगला वाक्य पढ़ो'), {
    type: 'readSentence',
    direction: 'next',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('पिछला पैराग्राफ़ पढ़ो।'), {
    type: 'readParagraph',
    direction: 'previous',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('kitne paragraph hain'), {
    type: 'documentStats',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('कितनी हेडिंग हैं'), {
    type: 'documentStats',
    language: 'hi',
  });
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const negated of [
    'do not read the next paragraph',
    "don't read this sentence",
    'never read the previous paragraph',
    'paragraph mat padho',
    'agla sentence mat padho',
    'अगला वाक्य मत पढ़ो',
  ]) {
    assert.equal(
      parseVoiceCommand(negated).type,
      'unknown',
      `"${negated}" must be refused`,
    );
  }
  assert.equal(parseVoiceCommand('read this line').type, 'readLine');
  assert.equal(parseVoiceCommand('read file').type, 'readFile');
  assert.equal(parseVoiceCommand('continue reading').type, 'continueReading');
  assert.equal(parseVoiceCommand('next error').type, 'nextError');
  assert.equal(parseVoiceCommand('next function').type, 'nextFunction');
  assert.equal(parseVoiceCommand('previous function').type, 'prevFunction');
  // The preview page keeps its headings phrase.
  assert.equal(parseVoiceCommand('list headings').type, 'readPageHeadings');
  assert.notEqual(parseVoiceCommand('new paragraph').type, 'readParagraph');
  assert.notEqual(
    parseVoiceCommand('explain this paragraph').type,
    'readParagraph',
  );
});

test('segmentation stays fast on huge whitespace-free and dotted text', () => {
  // Regression: the email-mask regex and the per-dot document slice
  // made segmentation quadratic — 20 KB of one word took >1s and a
  // 500 KB minified/base64 line effectively hung the read command.
  for (const text of [
    'a'.repeat(200_000),
    'a. '.repeat(50_000),
    'word '.repeat(50_000) + '. '.repeat(1000),
    '<'.repeat(50_000),
    ']('.repeat(50_000),
  ]) {
    const started = Date.now();
    const seg = segmentDocument(text, 'text');
    assert.ok(seg.blocks.length >= 1);
    assert.ok(
      Date.now() - started < 5000,
      `segmenting ${text.length} chars stays fast`,
    );
  }
  // Masking still works in ordinary prose.
  const seg = segmentDocument(
    'Mail me at siddhant.koli@example.co.in today. Then we ship it.',
    'text',
  );
  assert.equal(seg.sentences.length, 2);
});
