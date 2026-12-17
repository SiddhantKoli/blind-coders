/**
 * Import voice phrases — pure TypeScript, no VS Code dependency.
 * Kept out of parser.ts's parseVoiceCommand body (TS2563 size
 * limit, same reason structuralPhrase.ts exists). The parser
 * calls this beside the structural/blame phrases, before the
 * Hindi tables, "go to symbol" and voice search, so "go to
 * import react" is never a symbol named import react.
 *
 * Exact phrases only. Neighbours keep their intents:
 * "organize imports" / "sort imports" / "remove unused imports"
 * / "clean up imports" / "fix imports" stay the refactor
 * organize-imports action (editingPhrase.ts, and the Hindi
 * tables' "अप्रयुक्त इंपोर्ट हटाओ" / "unused imports hatao"),
 * "list dependencies" / "list packages" stay package voice,
 * "go to definition" stays hover, and "import lodash" /
 * "add import react" (asking to add one) match nothing here.
 * English, Hinglish and Devanagari forms live here; asked in
 * Hindi/Hinglish, the answer is spoken back in Hindi
 * (language: 'hi'). Negations are refused outright — a "do not
 * list imports" must never list anything.
 */

import type { Intent } from './parser';

type ImportIntent = Extract<
  Intent,
  { type: 'listImports' | 'goToImport' | 'checkUnusedImports' }
>;

const LIST_EN = new Set([
  'list imports',
  'list the imports',
  'show imports',
  'show the imports',
  'read imports',
  'read the imports',
  'what does this file import',
  'what imports does this file have',
  'what is imported in this file',
  'imports in this file',
  'imports',
]);

const UNUSED_EN = new Set([
  'any unused imports',
  'are there any unused imports',
  'which imports are unused',
  'unused imports',
  'check for unused imports',
  'check unused imports',
  'find unused imports',
  'list unused imports',
  'show unused imports',
  'do i have unused imports',
  'any imports unused',
]);

const LIST_HI = new Set([
  'imports batao',
  'import batao',
  'imports dikhao',
  'is file ke imports batao',
  'yeh file kya import karti hai',
  'ye file kya import karti hai',
  'is file mein kya import hai',
  'imports ki list',
  'imports ki suchi',
  'इंपोर्ट बताओ',
  'इम्पोर्ट बताओ',
  'इंपोर्ट दिखाओ',
  'इस फाइल के इंपोर्ट बताओ',
  'यह फाइल क्या इंपोर्ट करती है',
  'इंपोर्ट की सूची',
  'इंपोर्ट की लिस्ट',
]);

const UNUSED_HI = new Set([
  'unused imports batao',
  'koi unused import hai',
  'koi unused imports hain',
  'unused import hai kya',
  'kaun se imports unused hain',
  'अप्रयुक्त इंपोर्ट बताओ',
  'कोई अप्रयुक्त इंपोर्ट है',
  'कौन से इंपोर्ट अप्रयुक्त हैं',
  'अनयूज़्ड इंपोर्ट बताओ',
]);

/** Names that are really neighbouring commands, never an import. */
const NOT_AN_IMPORT = new Set([
  'definition',
  'matching bracket',
  'line',
  'function',
  'class',
  'symbol',
  'bookmark',
]);

function goTo(name: string, language: 'en' | 'hi'): ImportIntent | undefined {
  const cleaned = name.trim().replace(/^(?:the|a|an)\s+/, '');
  if (!cleaned || NOT_AN_IMPORT.has(cleaned)) {
    return undefined;
  }
  return { type: 'goToImport', name: cleaned, language };
}

export function parseImportPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // Negations first, in all three spellings: refused as unknown,
  // never read as the command they negate. Only phrases carrying
  // the import keyword are claimed — and the removal spellings
  // ("अप्रयुक्त इंपोर्ट हटाओ", "unused imports hatao", "remove
  // unused imports") carry no negation word, so they still reach
  // the organize-imports action they have always meant.
  if (
    /^(?:do not|don't|dont|never)\b.*\bimports?\b/.test(text) ||
    (/\bmat\b/.test(text) && /\bimports?\b/.test(text)) ||
    /^(?:nahi|nahin)\b.*\bimports?\b/.test(text) ||
    /(?:इंपोर्ट|इम्पोर्ट).*मत/.test(text) ||
    /^मत\b.*(?:इंपोर्ट|इम्पोर्ट)/.test(text)
  ) {
    return { type: 'unknown', raw };
  }

  if (LIST_EN.has(text)) {
    return { type: 'listImports', language: 'en' };
  }
  if (UNUSED_EN.has(text)) {
    return { type: 'checkUnusedImports', language: 'en' };
  }
  if (LIST_HI.has(text)) {
    return { type: 'listImports', language: 'hi' };
  }
  if (UNUSED_HI.has(text)) {
    return { type: 'checkUnusedImports', language: 'hi' };
  }
  // Bare jump: first import, with the count spoken.
  if (text === 'go to imports' || text === 'go to the imports') {
    return { type: 'goToImport', language: 'en' };
  }

  // English jump: "go to import react", "go to the fs import".
  let match = text.match(
    /^(?:go to|jump to|take me to) import (?:of )?(.+)$/,
  );
  if (match) {
    return goTo(match[1], 'en');
  }
  match = text.match(/^(?:go to|jump to|take me to) (?:the )?(.+?) import$/);
  if (match) {
    return goTo(match[1], 'en');
  }
  // Hinglish jump: "react import par jao", "fs ke import par jao".
  match = text.match(/^(.+?) (?:ke )?import (?:par|pe) jao$/);
  if (match) {
    return goTo(match[1], 'hi');
  }
  // Devanagari jump: "react इंपोर्ट पर जाओ".
  match = text.match(/^(.+?) (?:इंपोर्ट|इम्पोर्ट) पर जाओ$/);
  if (match) {
    return goTo(match[1], 'hi');
  }
  return undefined;
}
