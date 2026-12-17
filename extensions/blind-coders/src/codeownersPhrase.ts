/**
 * CODEOWNERS reader voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason gitignorePhrase.ts exists).
 * The parser calls this beside the gitignore phrases, before the
 * blame phrases, so "who owns this file" is ownership while
 * "who wrote this line" stays blame.
 *
 * Exact phrases only. Every phrase carries "own", "owner",
 * "codeowners" or the Hindi owner words, so neighbours keep
 * their intents: "who wrote this line" (blame), "who owns this
 * repo" (not claimed — CODEOWNERS is per file), "list
 * contributors" (not claimed) and "explain this file" (AI
 * explain) match nothing here. Negations are refused outright
 * as unknown, never read as the command they negate. Hindi and
 * Hinglish asks are answered in Hindi (Devanagari).
 */

import type { Intent } from './parser';

const WHO_EN = new Set([
  'who owns this file',
  'who owns the file',
  'who owns this code',
  'who is the owner of this file',
  'who are the owners of this file',
  'who is the code owner of this file',
  'who are the code owners of this file',
  'owner of this file',
  'owners of this file',
  'this file owner',
  'code owner of this file',
  'code owners of this file',
]);

const LIST_EN = new Set([
  'list code owners',
  'list the code owners',
  'list codeowners',
  'list owners',
  'list the owners',
  'show code owners',
  'who are the code owners',
  'who are the owners',
]);

const EXPLAIN_EN = new Set([
  'explain the codeowners file',
  'explain codeowners',
  'explain the codeowners',
  'explain the code owners file',
  'explain code owners',
  'what is in codeowners',
  "what's in codeowners",
  'what is in the codeowners file',
  'read codeowners',
  'read the codeowners file',
  'codeowners summary',
  'describe the codeowners file',
]);

const WHO_HI = new Set([
  'is file ka owner kaun hai',
  'is file ke owners kaun hain',
  'is file ka malik kaun hai',
  'yeh file kiski hai',
  'ye file kiski hai',
  'is file ka code owner kaun hai',
  'यह file किसकी है',
  'ये file किसकी है',
  'इस file का owner कौन है',
  'इस file के owners कौन हैं',
  'इस फ़ाइल का owner कौन है',
]);

const LIST_HI = new Set([
  'code owners batao',
  'codeowners batao',
  'owners batao',
  'code owners list karo',
  'owners list karo',
  'code owners कौन हैं',
  'code owners बताओ',
  'कोडओनर्स बताओ',
  'owners बताओ',
]);

const EXPLAIN_HI = new Set([
  'codeowners file samjhao',
  'codeowners samjhao',
  'codeowners mein kya hai',
  'codeowners me kya hai',
  'codeowners file mein kya hai',
  'codeowners फ़ाइल समझाओ',
  'codeowners में क्या है',
  'कोडओनर्स समझाओ',
]);

const KEYWORD =
  /\bown(?:s|er|ers|ership)?\b|\bcode ?owners?\b|owner|मालिक|किसकी|कोडओनर्स/;

export function parseCodeownersPhrase(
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
  // read as the command they negate.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\b(?:owner|owners|codeowners|code owners) (?:mat|nahi|nahin) (?:batao|bolo|padho|samjhao)\b/.test(
      text,
    ) ||
    /\bmat (?:batao|bolo)\b.*\bowner/.test(text) ||
    (/owner|कोडओनर्स/.test(text) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }
  if (WHO_EN.has(text)) {
    return { type: 'codeownersWhoOwns', language: 'en' };
  }
  if (LIST_EN.has(text)) {
    return { type: 'codeownersListOwners', language: 'en' };
  }
  if (EXPLAIN_EN.has(text)) {
    return { type: 'codeownersExplain', language: 'en' };
  }
  if (WHO_HI.has(text)) {
    return { type: 'codeownersWhoOwns', language: 'hi' };
  }
  if (LIST_HI.has(text)) {
    return { type: 'codeownersListOwners', language: 'hi' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'codeownersExplain', language: 'hi' };
  }
  return undefined;
}
