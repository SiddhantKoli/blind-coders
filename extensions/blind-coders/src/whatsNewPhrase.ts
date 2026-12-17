/**
 * What's-new discoverability voice phrases — pure
 * TypeScript, no VS Code dependency. Kept out of
 * parser.ts's parseVoiceCommand body (TS2563 size limit,
 * same reason testNamesPhrase.ts exists). The parser calls
 * this before the ask-codebase catch-all.
 *
 * Exact/prefix phrases only, in English, Hinglish and
 * Devanagari Hindi; Hindi and Hinglish asks are answered
 * in Hindi (Devanagari).
 *
 * Neighbours keep their intents, and the exact existing
 * phrases were checked before claiming anything here:
 * - The changelog reader owns "what's new in the latest
 *   version" / "what is new in the latest version" /
 *   "what changed in the latest version" — every phrase
 *   here is the BARE "what's new" with no version, or
 *   names new commands/features, so the changelog phrases
 *   match nothing here.
 * - The release-notes drafter owns "what new features
 *   since the last release" — ours is "what new features
 *   are there" with no release, a different exact phrase.
 * - Help owns "what can you do" (the overview) and
 *   "help with …" topics — ours requires "that is new
 *   for <area>", and "help …" is refused outright below.
 * - The tutorial owns "start tutorial" and friends — no
 *   phrase here mentions the tutorial.
 * Negations of these phrases are refused outright as
 * unknown, never read as the command they negate — but a
 * negated neighbour ("do not read the changelog") carries
 * no what's-new wording and keeps its own path.
 */

import type { Intent } from './parser';

const TOUR_EN = new Set([
  "what's new",
  'whats new',
  'what is new',
  'what new features are there',
  'what new voice commands are there',
  'what new commands are there',
  'show me what\'s new',
  "tell me what's new",
  'tell me what is new',
  'new features',
  'new voice commands',
  'tour the new features',
]);

const TOUR_HI = new Set([
  'kya naya hai',
  'naye features batao',
  'kya naye commands hain',
  'naye commands batao',
  'kya naye features hain',
  'क्या नया है',
  'नए features बताओ',
  'क्या नए commands हैं',
  'नए commands बताओ',
  'क्या नए features हैं',
]);

const SURPRISE_EN = new Set([
  'surprise me with a command',
  'surprise me',
  'give me a surprise command',
  'surprise command',
  'random command',
  'give me a random command',
]);

const SURPRISE_HI = new Set([
  'koi surprise command batao',
  'ek surprise command do',
  'surprise command batao',
  'कोई surprise command बताओ',
  'एक surprise command दो',
  'surprise command बताओ',
]);

/** "what can you do that is new for testing" and kin. The
 * captured area is passed through raw: an unknown area is
 * answered honestly by the pure layer, never guessed. */
const AREA_EN =
  /^(?:what can you do that is new for|what's new for|whats new for|what is new for|what new commands are there for|new commands for) (.+)$/;

/** "testing ke liye kya naya hai" / "testing के लिए क्या नया है". */
const AREA_HI = /^(.+?) (?:ke liye kya naya hai|के लिए क्या नया है)$/;

const KEYWORD = /new|naya|naye|surprise|नया|नए/;

/** Wording that makes a negated phrase ours to refuse.
 * Without it, "do not read the changelog" stays the
 * changelog reader's. */
const WHATS_NEW_WORDING =
  /what'?s new|what is new|new features|new voice commands|new commands|surprise (?:me|command)|kya naya|naye (?:features|commands)|surprise command|क्या नया|नए (?:features|commands)/;

export function parseWhatsNewPhrase(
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
  // carrying what's-new wording are claimed, so a negated
  // neighbour keeps its own path.
  if (
    WHATS_NEW_WORDING.test(text) &&
    (/^(?:do not|don't|dont|never)\b/.test(text) ||
      /\bmat\b/.test(text) ||
      /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }
  if (TOUR_EN.has(text)) {
    return { type: 'whatsNewTour', language: 'en' };
  }
  if (TOUR_HI.has(text)) {
    return { type: 'whatsNewTour', language: 'hi' };
  }
  if (SURPRISE_EN.has(text)) {
    return { type: 'surpriseCommand', language: 'en' };
  }
  if (SURPRISE_HI.has(text)) {
    return { type: 'surpriseCommand', language: 'hi' };
  }
  const areaEn = AREA_EN.exec(text);
  if (areaEn) {
    return {
      type: 'whatsNewArea',
      area: areaEn[1].trim(),
      language: 'en',
    };
  }
  const areaHi = AREA_HI.exec(text);
  if (areaHi) {
    return {
      type: 'whatsNewArea',
      area: areaHi[1].trim(),
      language: 'hi',
    };
  }
  return undefined;
}
