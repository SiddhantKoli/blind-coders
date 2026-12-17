/**
 * Document reading voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason structuralPhrase.ts exists).
 * The parser calls this beside the structural phrases, before
 * "go to symbol", voice search and the reading phrases, so
 * "next paragraph" is never a search and "read this paragraph"
 * is never read-selection.
 *
 * Exact phrases only. Neighbours keep their intents: "read this
 * line / file / function", "next error / function", "continue
 * reading", "list headings" (the web preview page's headings)
 * and dictation's "new paragraph" match nothing here. English,
 * Hinglish and Devanagari forms live here; asked in
 * Hindi/Hinglish, the answer is spoken back in Hindi
 * (language: 'hi'). Negations are refused outright — a "do not
 * read the next paragraph" must never move the cursor.
 */

import type { Intent } from './parser';
import type { DocDirection } from './docReadPure';

type DocReadIntent = Extract<
  Intent,
  { type: 'readParagraph' | 'readSentence' | 'documentStats' }
>;

function unitIntent(
  unit: 'paragraph' | 'sentence',
  direction: DocDirection,
  language: 'en' | 'hi',
): DocReadIntent {
  return unit === 'paragraph'
    ? { type: 'readParagraph', direction, language }
    : { type: 'readSentence', direction, language };
}

/** English forms, generated from the unit/direction grid. */
function englishPhrases(): Map<string, DocReadIntent> {
  const map = new Map<string, DocReadIntent>();
  for (const unit of ['paragraph', 'sentence'] as const) {
    for (const form of [
      `read this ${unit}`,
      `read the ${unit}`,
      `read ${unit}`,
      `read current ${unit}`,
      `read the current ${unit}`,
      `what is this ${unit}`,
    ]) {
      map.set(form, unitIntent(unit, 'current', 'en'));
    }
    for (const form of [
      `next ${unit}`,
      `read next ${unit}`,
      `read the next ${unit}`,
      `go to next ${unit}`,
      `go to the next ${unit}`,
      `jump to next ${unit}`,
    ]) {
      map.set(form, unitIntent(unit, 'next', 'en'));
    }
    for (const form of [
      `previous ${unit}`,
      `prev ${unit}`,
      `read previous ${unit}`,
      `read the previous ${unit}`,
      `read prev ${unit}`,
      `go to previous ${unit}`,
      `go to the previous ${unit}`,
      `jump to previous ${unit}`,
    ]) {
      map.set(form, unitIntent(unit, 'previous', 'en'));
    }
  }
  for (const form of [
    'how many paragraphs in this document',
    'how many paragraphs are in this document',
    'how many paragraphs in this file',
    'how many paragraphs are there',
    'how many headings in this document',
    'how many headings are in this document',
    'how many headings in this file',
    'how many headings are there',
    'how many sentences in this document',
    'how many sentences are in this document',
    'how many sentences in this file',
    'how many sentences are there',
    'document statistics',
    'document stats',
    'how long is this document',
  ]) {
    map.set(form, { type: 'documentStats', language: 'en' });
  }
  return map;
}

const ENGLISH = englishPhrases();

/** Hinglish (Latin) and Devanagari forms; answers come back Hindi. */
const HINDI = new Map<string, DocReadIntent>([
  // Paragraph — current / next / previous.
  ['ye paragraph padho', unitIntent('paragraph', 'current', 'hi')],
  ['yeh paragraph padho', unitIntent('paragraph', 'current', 'hi')],
  ['is paragraph ko padho', unitIntent('paragraph', 'current', 'hi')],
  ['paragraph padho', unitIntent('paragraph', 'current', 'hi')],
  ['agla paragraph padho', unitIntent('paragraph', 'next', 'hi')],
  ['agla paragraph', unitIntent('paragraph', 'next', 'hi')],
  ['next paragraph padho', unitIntent('paragraph', 'next', 'hi')],
  ['pichla paragraph padho', unitIntent('paragraph', 'previous', 'hi')],
  ['pichhla paragraph padho', unitIntent('paragraph', 'previous', 'hi')],
  ['pichla paragraph', unitIntent('paragraph', 'previous', 'hi')],
  ['previous paragraph padho', unitIntent('paragraph', 'previous', 'hi')],
  ['यह पैराग्राफ़ पढ़ो', unitIntent('paragraph', 'current', 'hi')],
  ['यह पैराग्राफ पढ़ो', unitIntent('paragraph', 'current', 'hi')],
  ['ये पैराग्राफ़ पढ़ो', unitIntent('paragraph', 'current', 'hi')],
  ['इस पैराग्राफ़ को पढ़ो', unitIntent('paragraph', 'current', 'hi')],
  ['पैराग्राफ़ पढ़ो', unitIntent('paragraph', 'current', 'hi')],
  ['अगला पैराग्राफ़ पढ़ो', unitIntent('paragraph', 'next', 'hi')],
  ['अगला पैराग्राफ पढ़ो', unitIntent('paragraph', 'next', 'hi')],
  ['अगला पैराग्राफ़', unitIntent('paragraph', 'next', 'hi')],
  ['पिछला पैराग्राफ़ पढ़ो', unitIntent('paragraph', 'previous', 'hi')],
  ['पिछला पैराग्राफ पढ़ो', unitIntent('paragraph', 'previous', 'hi')],
  ['पिछला पैराग्राफ़', unitIntent('paragraph', 'previous', 'hi')],
  // Sentence — current / next / previous.
  ['ye sentence padho', unitIntent('sentence', 'current', 'hi')],
  ['yeh sentence padho', unitIntent('sentence', 'current', 'hi')],
  ['is sentence ko padho', unitIntent('sentence', 'current', 'hi')],
  ['sentence padho', unitIntent('sentence', 'current', 'hi')],
  ['ye vakya padho', unitIntent('sentence', 'current', 'hi')],
  ['agla sentence padho', unitIntent('sentence', 'next', 'hi')],
  ['agla sentence', unitIntent('sentence', 'next', 'hi')],
  ['agla vakya padho', unitIntent('sentence', 'next', 'hi')],
  ['next sentence padho', unitIntent('sentence', 'next', 'hi')],
  ['pichla sentence padho', unitIntent('sentence', 'previous', 'hi')],
  ['pichhla sentence padho', unitIntent('sentence', 'previous', 'hi')],
  ['pichla sentence', unitIntent('sentence', 'previous', 'hi')],
  ['pichla vakya padho', unitIntent('sentence', 'previous', 'hi')],
  ['previous sentence padho', unitIntent('sentence', 'previous', 'hi')],
  ['यह वाक्य पढ़ो', unitIntent('sentence', 'current', 'hi')],
  ['ये वाक्य पढ़ो', unitIntent('sentence', 'current', 'hi')],
  ['इस वाक्य को पढ़ो', unitIntent('sentence', 'current', 'hi')],
  ['वाक्य पढ़ो', unitIntent('sentence', 'current', 'hi')],
  ['अगला वाक्य पढ़ो', unitIntent('sentence', 'next', 'hi')],
  ['अगला वाक्य', unitIntent('sentence', 'next', 'hi')],
  ['पिछला वाक्य पढ़ो', unitIntent('sentence', 'previous', 'hi')],
  ['पिछला वाक्य', unitIntent('sentence', 'previous', 'hi')],
  // Counts.
  ['is document mein kitne paragraph hain', { type: 'documentStats', language: 'hi' }],
  ['kitne paragraph hain', { type: 'documentStats', language: 'hi' }],
  ['kitni headings hain', { type: 'documentStats', language: 'hi' }],
  ['kitne headings hain', { type: 'documentStats', language: 'hi' }],
  ['kitne sentence hain', { type: 'documentStats', language: 'hi' }],
  ['is document mein kitni headings hain', { type: 'documentStats', language: 'hi' }],
  ['इस दस्तावेज़ में कितने पैराग्राफ़ हैं', { type: 'documentStats', language: 'hi' }],
  ['इस दस्तावेज़ में कितने पैराग्राफ हैं', { type: 'documentStats', language: 'hi' }],
  ['कितने पैराग्राफ़ हैं', { type: 'documentStats', language: 'hi' }],
  ['कितनी हेडिंग हैं', { type: 'documentStats', language: 'hi' }],
  ['कितने शीर्षक हैं', { type: 'documentStats', language: 'hi' }],
  ['कितने वाक्य हैं', { type: 'documentStats', language: 'hi' }],
  ['इस दस्तावेज़ में कितनी हेडिंग हैं', { type: 'documentStats', language: 'hi' }],
]);

export function parseDocReadPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // A Hindi transcript may end in a danda, which the generic
  // normalizer does not strip.
  const cleaned = text.replace(/[।॥]+$/, '').trim();
  // Negations first, in all three spellings: refused as unknown,
  // never read as the command they negate. Only phrases carrying
  // a paragraph/sentence keyword are claimed here — "do not read
  // this line" still belongs to the reading phrases.
  if (
    /^(?:do not|don't|dont|never)\b.*\b(?:paragraph|sentence|document stats|document statistics)\b/.test(
      cleaned,
    ) ||
    (/\bmat\s+(?:padho|jao)\b/.test(cleaned) &&
      /\b(?:paragraph|sentence|vakya)\b/.test(cleaned)) ||
    /^(?:nahi|nahin)\b.*\b(?:paragraph|sentence|vakya)\b/.test(cleaned) ||
    /(?:पैराग्राफ़|पैराग्राफ|वाक्य).*मत/.test(cleaned)
  ) {
    return { type: 'unknown', raw };
  }
  return ENGLISH.get(cleaned) ?? HINDI.get(cleaned);
}
