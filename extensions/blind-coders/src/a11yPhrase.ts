/**
 * Accessibility-audit voice phrases — pure TypeScript, no VS
 * Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason convertPhrase.ts
 * exists). The parser calls this after the converter phrases,
 * before the Hindi tables and voice search.
 *
 * Exact phrases only, which is what keeps the neighbours safe:
 * "list headings" / "read the headings" still mean the rendered
 * page preview (this feature needs "headings and landmarks" or
 * an explicit "in this file"), "next error" / "next problem" /
 * "list errors" / "read problems" still mean diagnostics, and
 * "turn on high contrast" still means the theme. English,
 * Hinglish and Devanagari forms live here; asked in Hindi or
 * Hinglish, the answer is spoken back in Hindi. Negations are
 * refused outright — "do not check accessibility" must never
 * run an audit.
 */

import type { Intent } from './parser';

const AUDIT_EN = new Set([
  'check accessibility of this file',
  'check accessibility',
  'accessibility audit',
  'audit accessibility',
  'audit this file for accessibility',
  'check this file for accessibility',
  'check accessibility of this page',
  'accessibility check',
  'how accessible is this file',
  'how accessible is this page',
  'accessibility issues in this file',
  'check a11y of this file',
  'a11y audit',
  'check a11y',
]);

const AUDIT_HI = new Set([
  'is file ki accessibility check karo',
  'accessibility check karo',
  'accessibility audit karo',
  'is page ki accessibility batao',
  'is file ki accessibility batao',
  'accessibility issues batao',
  'is file mein accessibility issues batao',
  'yeh file kitni accessible hai',
  'is file ki a11y check karo',
  'इस फ़ाइल की एक्सेसिबिलिटी जाँचो',
  'इस फाइल की एक्सेसिबिलिटी जांचो',
  'एक्सेसिबिलिटी ऑडिट करो',
  'एक्सेसिबिलिटी चेक करो',
  'इस पेज की एक्सेसिबिलिटी बताओ',
]);

const NEXT_EN = new Set([
  'next accessibility issue',
  'go to next accessibility issue',
  'next a11y issue',
  'next accessibility problem',
]);

const NEXT_HI = new Set([
  'agla accessibility issue',
  'agle accessibility issue par jao',
  'agla a11y issue',
  'अगला एक्सेसिबिलिटी इशू',
  'अगले एक्सेसिबिलिटी इशू पर जाओ',
]);

const STRUCTURE_EN = new Set([
  'list headings and landmarks in this page',
  'list headings and landmarks',
  'headings and landmarks',
  'headings and landmarks in this page',
  'list landmarks in this page',
  'list landmarks',
  'what landmarks are in this page',
  'page structure',
  'structure of this page',
  'list headings in this file',
  'headings in this file',
]);

const STRUCTURE_HI = new Set([
  'is page ke headings aur landmarks batao',
  'headings aur landmarks batao',
  'is file ke headings aur landmarks batao',
  'landmarks batao',
  'is page ka structure batao',
  'इस पेज के हेडिंग और लैंडमार्क बताओ',
  'हेडिंग और लैंडमार्क बताओ',
  'लैंडमार्क बताओ',
]);

/** Words that mark a phrase as belonging to this feature. */
const KEYWORDS =
  /\b(?:accessibility|a11y|landmarks?)\b|एक्सेसिबिलिटी|लैंडमार्क/;

export function parseA11yPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // Negations first, in all three spellings: refused as unknown,
  // never read as the command they negate. Only phrases carrying
  // an accessibility keyword are claimed, so "do not list
  // headings" and "next problem mat batao" keep their own
  // handling elsewhere.
  if (
    KEYWORDS.test(text) &&
    (/^(?:do not|don't|dont|never)\b/.test(text) ||
      /\bmat\b/.test(text) ||
      /^(?:nahi|nahin)\b/.test(text) ||
      /मत|नहीं/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (AUDIT_EN.has(text)) {
    return { type: 'a11yAudit', language: 'en' };
  }
  if (AUDIT_HI.has(text)) {
    return { type: 'a11yAudit', language: 'hi' };
  }
  if (NEXT_EN.has(text)) {
    return { type: 'a11yNextIssue', language: 'en' };
  }
  if (NEXT_HI.has(text)) {
    return { type: 'a11yNextIssue', language: 'hi' };
  }
  if (STRUCTURE_EN.has(text)) {
    return { type: 'a11yStructure', language: 'en' };
  }
  if (STRUCTURE_HI.has(text)) {
    return { type: 'a11yStructure', language: 'hi' };
  }
  return undefined;
}
