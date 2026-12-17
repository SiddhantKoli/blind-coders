/**
 * Public API surface voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * complexityPhrase.ts exists). The parser calls this
 * before the ask-codebase catch-all, so "what does this
 * module export" is read from the open file, never a
 * codebase question.
 *
 * Exact phrases only, in English, Hinglish and Devanagari
 * Hindi; Hindi and Hinglish asks are answered in Hindi
 * (Devanagari). Neighbours keep their intents: "list
 * imports" / "what does this file import" (imports
 * reader), "explain this file" / "explain this function",
 * "how complex is this file" (complexity), and "list
 * functions" / "file outline" (symbols) contain no export
 * wording and match nothing here. Negations are refused
 * outright as unknown, never read as the command they
 * negate.
 */

import type { Intent } from './parser';

const SURFACE_EN = new Set([
  'what does this module export',
  'what does this file export',
  'explain the public api here',
  'explain the public api of this file',
  'explain the public api of this module',
  'explain public api',
  'what is the public api here',
  'what is the public api of this file',
  'what is the public api of this module',
  'public api of this file',
  'public api of this module',
  'list exports',
  'list the exports',
  'show exports',
  'show the exports',
  'what are the exports here',
  'what are the exports of this file',
  'exports of this file',
  'exports of this module',
  'what does this module export aloud',
]);

const FUNCTIONS_EN = new Set([
  'list exported functions',
  'list the exported functions',
  'show exported functions',
  'what functions does this module export',
  'what functions does this file export',
  'which functions are exported here',
  'which functions does this file export',
  'exported functions',
]);

const DEFAULT_EN = new Set([
  'what is the default export',
  'what is the default export here',
  'what is the default export of this file',
  'what is the default export of this module',
  'does this file have a default export',
  'does this module have a default export',
  'default export',
]);

const SURFACE_HI = new Set([
  'ye module kya export karta hai',
  'yeh module kya export karta hai',
  'is file ke exports batao',
  'is module ke exports batao',
  'public api batao',
  'is module ka public api batao',
  'is file ka public api batao',
  'exports batao',
  'यह module क्या export करता है',
  'इस file के exports बताओ',
  'इस module के exports बताओ',
  'public api बताओ',
  'इस module का public api बताओ',
  'इस file का public api बताओ',
  'exports बताओ',
  'exports की सूची बताओ',
]);

const FUNCTIONS_HI = new Set([
  'exported functions batao',
  'exported functions ki list batao',
  'kaun se functions export hote hain',
  'exported functions बताओ',
  'exported functions की सूची बताओ',
  'कौन से functions export होते हैं',
]);

const DEFAULT_HI = new Set([
  'default export kya hai',
  'is file ka default export batao',
  'is module ka default export batao',
  'default export क्या है',
  'इस file का default export बताओ',
  'इस module का default export बताओ',
]);

const KEYWORD = /export|public api|एक्सपोर्ट/;

function matchSet(text: string): Intent | undefined {
  if (SURFACE_EN.has(text)) {
    return { type: 'apiSurface', language: 'en' };
  }
  if (FUNCTIONS_EN.has(text)) {
    return { type: 'apiExportedFunctions', language: 'en' };
  }
  if (DEFAULT_EN.has(text)) {
    return { type: 'apiDefaultExport', language: 'en' };
  }
  if (SURFACE_HI.has(text)) {
    return { type: 'apiSurface', language: 'hi' };
  }
  if (FUNCTIONS_HI.has(text)) {
    return { type: 'apiExportedFunctions', language: 'hi' };
  }
  if (DEFAULT_HI.has(text)) {
    return { type: 'apiDefaultExport', language: 'hi' };
  }
  return undefined;
}

export function parseApiSurfacePhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all spellings: refused as unknown,
  // never read as the command they negate. Only phrases
  // carrying the export keyword are claimed, so a negated
  // neighbour ("do not list imports") keeps its own path.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\bmat\b/.test(text) ||
    /\bnahi(?:n)?\b.*\bexport/.test(text) ||
    /मत/.test(text)
  ) {
    return { type: 'unknown', raw };
  }
  return matchSet(text);
}
