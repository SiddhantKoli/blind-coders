/**
 * Markdown link checker voice phrases — pure TypeScript, no VS
 * Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason gitignorePhrase.ts
 * exists). The parser calls this right after gitignore.
 *
 * Every phrase carries "link"/"links" plus a checking or broken
 * word, so neighbours keep their intents: "list links" and
 * "read the links" still mean the rendered page preview,
 * "list headings" still lists headings, "read this paragraph"
 * still reads, and workspace search phrases are untouched.
 * Negations are refused outright; "broken link hai ya nahi"
 * (or not?) is a question, not a negation, and is answered.
 * Hindi/Hinglish asks are answered in Hindi.
 */

import type { Intent } from './parser';

const KEYWORD = /\blinks?\b|लिंक/;

const CHECK_EN = new Set([
  'check links in this file',
  'check the links in this file',
  'check links in the file',
  'check this file for broken links',
  'check for broken links',
  'check for broken links in this file',
  'check broken links',
  'check broken links in this file',
  'check markdown links',
  'check the markdown links',
  'check links',
  'check the links',
  'validate links in this file',
  'validate the links in this file',
  'are there broken links',
  'are there any broken links',
  'are there broken links in this file',
  'are there any broken links in this file',
  'any broken links',
  'any broken links in this file',
  'broken links in this file',
  'how many broken links are there',
  'how many broken links in this file',
  'which links are broken',
  'which links are broken in this file',
]);

const CHECK_HI = new Set([
  'is file ke links check karo',
  'is file ke link check karo',
  'links check karo',
  'link check karo',
  'markdown links check karo',
  'toote hue links batao',
  'toote links batao',
  'broken links batao',
  'koi broken link hai kya',
  'koi toota link hai kya',
  'is file mein broken links hain kya',
  'is file me broken links hain kya',
  'is file mein koi broken link hai kya',
  'kitne broken links hain',
  'kitne toote links hain',
  'broken link hai ya nahi',
  'इस फाइल के लिंक्स चेक करो',
  'लिंक्स चेक करो',
  'टूटे लिंक बताओ',
  'कोई टूटा लिंक है क्या',
]);

const NEXT_EN = new Set([
  'next broken link',
  'go to next broken link',
  'go to the next broken link',
  'jump to next broken link',
  'jump to the next broken link',
  'show next broken link',
  'show me the next broken link',
  'take me to the next broken link',
]);

const NEXT_HI = new Set([
  'agla broken link',
  'agla toota link',
  'next broken link batao',
  'agla broken link batao',
  'agla toota link batao',
  'अगला टूटा लिंक',
  'अगला टूटा लिंक बताओ',
]);

export function parseMdLinksPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all spellings: refused as unknown, never
  // read as the command they negate. "… hai ya nahi" is a
  // question (or not?) and deliberately does not match here.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\blinks? (?:mat|nahi|nahin) (?:check karo|batao|bolo)\b/.test(text) ||
    /^(?:mat|nahi|nahin)\b.*\blinks?\b/.test(text) ||
    (/लिंक/.test(text) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }
  if (NEXT_EN.has(text)) {
    return { type: 'mdNextBrokenLink', language: 'en' };
  }
  if (NEXT_HI.has(text)) {
    return { type: 'mdNextBrokenLink', language: 'hi' };
  }
  if (CHECK_EN.has(text)) {
    return { type: 'mdCheckLinks', language: 'en' };
  }
  if (CHECK_HI.has(text)) {
    return { type: 'mdCheckLinks', language: 'hi' };
  }
  return undefined;
}
