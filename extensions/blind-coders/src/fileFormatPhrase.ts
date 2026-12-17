/**
 * File-format voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason importPhrase.ts exists). The
 * parser calls this beside the import phrases, before the Hindi
 * tables, "go to symbol" and voice search.
 *
 * Exact phrases only. Neighbours keep their intents: "format
 * document" / "format file" / "format" stay the refactor
 * formatter, "indent this line" / "outdent this line" stay line
 * editing, "set font size to 18" / "increase font size" stay
 * settings, and tab navigation ("next tab", "switch to tab 2",
 * "close tab") is untouched — no phrase here is a prefix or a
 * substring of those. English, Hinglish and Devanagari forms live
 * here; asked in Hindi/Hinglish, the answer is spoken back in
 * Hindi (language: 'hi'). Conversions only ever preview: the
 * handler registers a pending confirmation and nothing changes
 * until a yes. Negations are refused outright — a "do not convert
 * indentation to spaces" must never convert anything.
 */

import type { FileFormatConversionKind } from './fileFormatPure';
import type { Intent } from './parser';

type InfoIntent = Extract<
  Intent,
  { type: 'fileIndentationInfo' | 'fileLineEndingsInfo' | 'fileInfo' }
>;

const INDENTATION_EN = new Set([
  'what indentation does this file use',
  'what indentation is this file using',
  'what indentation does the file use',
  'what is the indentation in this file',
  'what indentation is used in this file',
  'what indent does this file use',
  'does this file use tabs or spaces',
  'tabs or spaces',
  'check indentation',
  'indentation info',
]);

const LINE_ENDINGS_EN = new Set([
  'what line endings does this file use',
  'what line endings',
  'what are the line endings in this file',
  'what line endings are in this file',
  'line endings',
  'check line endings',
  'does this file use lf or crlf',
  'lf or crlf',
  'line ending info',
]);

const FILE_INFO_EN = new Set([
  'file info',
  'file information',
  'info about this file',
  'information about this file',
  'file format info',
  'what is this file format',
  'tell me about this file format',
]);

const INDENTATION_HI = new Set([
  'indentation batao',
  'is file mein indentation kya hai',
  'is file ka indent batao',
  'tabs hain ya spaces',
  'tab ya space',
  'इंडेंटेशन बताओ',
  'इस फाइल में इंडेंटेशन क्या है',
  'इस फाइल का इंडेंट बताओ',
  'फाइल में टैब हैं या स्पेस',
  'टैब या स्पेस',
]);

const LINE_ENDINGS_HI = new Set([
  'line endings batao',
  'line ending batao',
  'is file ki line endings kya hain',
  'लाइन एंडिंग बताओ',
  'इस फाइल की लाइन एंडिंग क्या है',
  'लाइन एंडिंग क्या है',
]);

const FILE_INFO_HI = new Set([
  'file ki jankari batao',
  'file info batao',
  'is file ki info batao',
  'फाइल की जानकारी',
  'फाइल जानकारी बताओ',
  'इस फाइल की जानकारी बताओ',
  'फाइल इन्फो',
]);

const CONVERSIONS: Array<{
  kind: FileFormatConversionKind;
  en: string[];
  hi: string[];
}> = [
  {
    kind: 'indentToSpaces',
    en: [
      'convert indentation to spaces',
      'convert tabs to spaces',
      'change indentation to spaces',
      'convert indent to spaces',
      'replace tabs with spaces',
    ],
    hi: [
      'indentation spaces mein badlo',
      'tabs ko spaces mein badlo',
      'indent spaces karo',
      'इंडेंटेशन स्पेस में बदलो',
      'टैब को स्पेस में बदलो',
      'इंडेंट स्पेस करो',
    ],
  },
  {
    kind: 'indentToTabs',
    en: [
      'convert indentation to tabs',
      'convert spaces to tabs',
      'change indentation to tabs',
      'convert indent to tabs',
      'replace spaces with tabs',
    ],
    hi: [
      'indentation tabs mein badlo',
      'spaces ko tabs mein badlo',
      'indent tabs karo',
      'इंडेंटेशन टैब में बदलो',
      'स्पेस को टैब में बदलो',
      'इंडेंट टैब करो',
    ],
  },
  {
    kind: 'lineEndingsToLf',
    en: [
      'convert line endings to lf',
      'convert line endings to unix',
      'change line endings to lf',
      'convert to lf line endings',
      'make line endings lf',
    ],
    hi: [
      'line endings lf karo',
      'line endings unix karo',
      'लाइन एंडिंग lf करो',
      'लाइन एंडिंग यूनिक्स करो',
    ],
  },
  {
    kind: 'lineEndingsToCrlf',
    en: [
      'convert line endings to crlf',
      'convert line endings to windows',
      'change line endings to crlf',
      'convert to crlf line endings',
      'make line endings crlf',
    ],
    hi: [
      'line endings crlf karo',
      'line endings windows karo',
      'लाइन एंडिंग crlf करो',
      'लाइन एंडिंग विंडोज़ करो',
      'लाइन एंडिंग विंडोज करो',
    ],
  },
  {
    kind: 'trimTrailingWhitespace',
    en: [
      'trim trailing whitespace',
      'remove trailing whitespace',
      'trim trailing spaces',
      'remove trailing spaces',
      'clean trailing whitespace',
    ],
    hi: [
      'trailing whitespace hatao',
      'trailing spaces hatao',
      'peeche ke spaces hatao',
      'ट्रेलिंग व्हाइटस्पेस हटाओ',
      'पीछे के स्पेस हटाओ',
      'अंत के स्पेस हटाओ',
    ],
  },
];

/** Words that mark a phrase as belonging to this feature. */
const KEYWORDS =
  /\b(?:indentation|indent|line endings?|trailing whitespace|trailing spaces|file info|file format)\b|इंडेंट|लाइन एंडिंग|ट्रेलिंग|फाइल की जानकारी|फाइल इन्फो/;

export function parseFileFormatPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // Negations first, in all three spellings: refused as unknown,
  // never read as the command they negate. Only phrases carrying a
  // file-format keyword are claimed, so "do not format document"
  // keeps its existing handling; "don't indent this line" is
  // refused as unknown here, never read as an indent/conversion.
  if (
    KEYWORDS.test(text) &&
    (/^(?:do not|don't|dont|never)\b/.test(text) ||
      /\bmat\b/.test(text) ||
      /^(?:nahi|nahin)\b/.test(text) ||
      /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  const info = (
    type: InfoIntent['type'],
    language: 'en' | 'hi',
  ): Intent => ({ type, language }) as Intent;
  if (INDENTATION_EN.has(text)) {
    return info('fileIndentationInfo', 'en');
  }
  if (LINE_ENDINGS_EN.has(text)) {
    return info('fileLineEndingsInfo', 'en');
  }
  if (FILE_INFO_EN.has(text)) {
    return info('fileInfo', 'en');
  }
  if (INDENTATION_HI.has(text)) {
    return info('fileIndentationInfo', 'hi');
  }
  if (LINE_ENDINGS_HI.has(text)) {
    return info('fileLineEndingsInfo', 'hi');
  }
  if (FILE_INFO_HI.has(text)) {
    return info('fileInfo', 'hi');
  }

  for (const conversion of CONVERSIONS) {
    if (conversion.en.includes(text)) {
      return {
        type: 'convertFileFormat',
        conversion: conversion.kind,
        language: 'en',
      };
    }
    if (conversion.hi.includes(text)) {
      return {
        type: 'convertFileFormat',
        conversion: conversion.kind,
        language: 'hi',
      };
    }
  }

  // Named confirm/cancel for a previewed conversion. Bare yes/no
  // answers it through the pending-confirm registry; these forms
  // also work when nothing is pending (the handler says so).
  if (
    text === 'confirm conversion' ||
    text === 'confirm the conversion' ||
    text === 'apply the conversion'
  ) {
    return { type: 'confirmFileFormatConversion', language: 'en' };
  }
  if (text === 'रूपांतरण पक्का करो' || text === 'conversion pakka karo') {
    return { type: 'confirmFileFormatConversion', language: 'hi' };
  }
  if (
    text === 'cancel conversion' ||
    text === 'cancel the conversion' ||
    text === 'discard the conversion'
  ) {
    return { type: 'cancelFileFormatConversion', language: 'en' };
  }
  if (text === 'रूपांतरण रद्द करो' || text === 'conversion radd karo') {
    return { type: 'cancelFileFormatConversion', language: 'hi' };
  }
  return undefined;
}
