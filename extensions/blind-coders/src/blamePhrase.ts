/**
 * Git blame voice phrases — pure TypeScript, no VS Code dependency.
 * Kept out of parser.ts's parseVoiceCommand body (TS2563 size limit,
 * same reason hoverPhrase.ts exists). The parser calls this beside
 * the hover phrases, well before the generic git phrases, so "who
 * wrote this line" is never a commit message, a branch name or a
 * codebase question — and the neighbouring git asks ("git status",
 * "last commits", "diff summary") keep their own intents because
 * every phrase here is an exact match.
 *
 * English and Hinglish forms live here; exact Devanagari phrases
 * live in parser.ts's Hindi table. Asked in Hindi/Hinglish, the
 * answer is spoken back in Hindi (language: 'hi'). Negations match
 * nothing and fall through to unknown instead of acting anyway.
 */

import type { Intent } from './parser';

const LINE_PHRASES = new Set([
  'who wrote this line',
  'who wrote this',
  'who authored this line',
  'who changed this line',
  'who last changed this line',
  'blame this line',
  'blame this',
  'git blame this line',
  'git blame',
  'blame',
]);

const WHEN_LINE_PHRASES = new Set([
  'when was this line last changed',
  'when was this line changed',
  'when did this line last change',
  'when was this last changed',
  'when was this line written',
]);

const FUNCTION_PHRASES = new Set([
  'who wrote this function',
  'who authored this function',
  'who changed this function',
  'who last changed this function',
  'blame this function',
  'git blame this function',
]);

const WHEN_FUNCTION_PHRASES = new Set([
  'when was this function last changed',
  'when was this function changed',
  'when did this function last change',
]);

const HINDI_LINE_PHRASES = new Set([
  'yeh line kisne likhi',
  'ye line kisne likhi',
  'is line ko kisne likha',
  'line kisne likhi',
  'is line ka blame batao',
  'is line ka blame',
  'blame batao',
]);

const HINDI_WHEN_LINE_PHRASES = new Set([
  'yeh line kab badli',
  'ye line kab badli',
  'is line ko kab badla gaya',
  'yeh line aakhiri baar kab badli',
]);

const HINDI_FUNCTION_PHRASES = new Set([
  'yeh function kisne likha',
  'ye function kisne likha',
  'is function ko kisne likha',
  'function kisne likha',
  'is function ka blame batao',
]);

const HINDI_WHEN_FUNCTION_PHRASES = new Set([
  'yeh function kab badla',
  'is function ko kab badla gaya',
]);

export function parseBlamePhrase(text: string): Intent | undefined {
  // Negations ("do not blame this line", "blame mat batao",
  // "yeh line mat batao kisne likhi") are refused outright, never
  // read as the command they negate.
  if (
    /^(?:do not|dont|don't|never)\b/.test(text) ||
    /\bmat\s+(?:batao|karo|dikhao|sunao)\b/.test(text) ||
    /\bblame\s+mat\b/.test(text)
  ) {
    return undefined;
  }
  if (LINE_PHRASES.has(text)) {
    return { type: 'gitBlame', scope: 'line' };
  }
  if (WHEN_LINE_PHRASES.has(text)) {
    return { type: 'gitBlame', scope: 'line', when: true };
  }
  if (FUNCTION_PHRASES.has(text)) {
    return { type: 'gitBlame', scope: 'function' };
  }
  if (WHEN_FUNCTION_PHRASES.has(text)) {
    return { type: 'gitBlame', scope: 'function', when: true };
  }
  if (HINDI_LINE_PHRASES.has(text)) {
    return { type: 'gitBlame', scope: 'line', language: 'hi' };
  }
  if (HINDI_WHEN_LINE_PHRASES.has(text)) {
    return { type: 'gitBlame', scope: 'line', when: true, language: 'hi' };
  }
  if (HINDI_FUNCTION_PHRASES.has(text)) {
    return { type: 'gitBlame', scope: 'function', language: 'hi' };
  }
  if (HINDI_WHEN_FUNCTION_PHRASES.has(text)) {
    return { type: 'gitBlame', scope: 'function', when: true, language: 'hi' };
  }
  return undefined;
}
