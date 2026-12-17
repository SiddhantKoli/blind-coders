/**
 * Environment-variable usage voice phrases — pure
 * TypeScript, no VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * apiSurfacePhrase.ts exists). The parser calls this before
 * the ask-codebase catch-all, so "what environment
 * variables does this code use" is scanned from the code,
 * never a codebase question.
 *
 * Exact phrases only, in English, Hinglish and Devanagari
 * Hindi; Hindi and Hinglish asks are answered in Hindi
 * (Devanagari). Neighbours keep their intents: the safe env
 * reader ("list env keys", "compare env with env example",
 * "what variables are in this env file", value asks refused
 * there), "explain this file", and workspace search
 * ("search the project for …") carry no usage wording and
 * match nothing here. Negations are refused outright as
 * unknown, never read as the command they negate — but
 * "not documented" / "not used" inside an exact phrase is
 * the question itself, not a negation.
 */

import type { Intent } from './parser';

const USED_EN = new Set([
  'what environment variables does this code use',
  'which environment variables does this code use',
  'what environment variables does this file use',
  'which environment variables does this file use',
  'what env variables does this code use',
  'which env variables does this code use',
  'what env vars does this code use',
  'which env vars does this code use',
  'what env vars does this file use',
  'what environment variables are used in this code',
  'what environment variables are used in this file',
  'what environment variables are used here',
  'what env vars are used in this code',
  'what env vars are used in this file',
  'which env vars are used here',
  'list env vars used in this code',
  'list the env vars used in this code',
  'list environment variables used in this code',
  'what environment variables does this project use',
  'which env vars does this project use',
]);

const MISSING_EN = new Set([
  'which env vars are missing from the example file',
  'what env vars are missing from the example file',
  'which environment variables are missing from the example file',
  'what environment variables are missing from the example file',
  'which env vars are missing from env example',
  'what env vars are missing from env example',
  'which env vars are not in the example file',
  'which used env vars are not documented',
  'what env variables are used but not documented',
  'which env vars are used but not documented',
  'which environment variables are used but not documented',
  'what is missing from the example file',
]);

const UNUSED_EN = new Set([
  'which documented env vars are unused',
  'what documented env vars are unused',
  'which documented environment variables are unused',
  'what documented env vars are not used',
  'which documented env vars are not used',
  'which env vars in the example file are unused',
  'what env vars in the example file are unused',
  'which example env vars are unused',
  'which documented variables are unused',
]);

const USED_HI = new Set([
  'ye code kaun se environment variables use karta hai',
  'yeh code kaun se environment variables use karta hai',
  'is code mein kaun se env vars use hote hain',
  'is file mein kaun se env vars use hote hain',
  'code mein kaun se environment variables use hote hain',
  'env vars use batao',
  'use hone wale env vars batao',
  'यह code कौन से environment variables use करता है',
  'इस code में कौन से env vars use होते हैं',
  'इस file में कौन से env vars use होते हैं',
  'use होने वाले env vars बताओ',
]);

const MISSING_HI = new Set([
  'kaun se env vars example file mein missing hain',
  'kaun se env vars env example mein nahi hain',
  'example file mein kaun se env vars missing hain',
  'use hone wale kaun se env vars documented nahi hain',
  'कौन से env vars example file में missing हैं',
  'कौन से env vars env example में नहीं हैं',
  'example file में कौन से env vars missing हैं',
]);

const UNUSED_HI = new Set([
  'kaun se documented env vars unused hain',
  'documented env vars mein kaun se unused hain',
  'example file ke kaun se env vars use nahi hote',
  'कौन से documented env vars unused हैं',
  'example file के कौन से env vars use नहीं होते',
]);

/** Usage wording: without it, a phrase is a neighbour's, not ours. */
const KEYWORD =
  /\b(?:use|used|uses|unused|documented|example file|env example)\b|use होते|use करता|missing हैं|unused हैं|नहीं हैं|नहीं होते/;

function matchSet(text: string): Intent | undefined {
  if (USED_EN.has(text)) {
    return { type: 'envUsageUsed', language: 'en' };
  }
  if (MISSING_EN.has(text)) {
    return { type: 'envUsageMissing', language: 'en' };
  }
  if (UNUSED_EN.has(text)) {
    return { type: 'envUsageUnused', language: 'en' };
  }
  if (USED_HI.has(text)) {
    return { type: 'envUsageUsed', language: 'hi' };
  }
  if (MISSING_HI.has(text)) {
    return { type: 'envUsageMissing', language: 'hi' };
  }
  if (UNUSED_HI.has(text)) {
    return { type: 'envUsageUnused', language: 'hi' };
  }
  return undefined;
}

export function parseEnvUsagePhrase(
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
  // carrying usage wording are claimed, so a negated
  // neighbour ("do not list env keys") keeps its own path,
  // and "not documented" / "not used" in an exact phrase
  // below is the question, not a negation.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\bmat\b/.test(text) ||
    /मत/.test(text) ||
    /\b(?:nahi|nahin) (?:batao|sunao)\b/.test(text) ||
    /नहीं (?:बताओ|सुनाओ)/.test(text)
  ) {
    return { type: 'unknown', raw };
  }
  return matchSet(text);
}
