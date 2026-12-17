/**
 * Release-notes drafter voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * diffRiskPhrase.ts exists). The parser calls this before
 * the ask-codebase catch-all, so "draft release notes" is a
 * draft from git history, never a codebase question.
 *
 * Only exact phrases match. Neighbours keep their intents:
 * the changelog reader ("read the changelog", "read
 * release notes", "what changed in the latest version",
 * "what changed in the latest release"), git history ("last
 * commits", "commit history", "what changed"), and the
 * workflow planner's ship-a-release goal ("plan a workflow
 * to ship a release") match nothing here — drafting from
 * commits since the last tag is the only claim. Negations
 * are refused outright as unknown. Hindi and Hinglish asks
 * are answered in Hindi (Devanagari). Draft only: these
 * intents never write a changelog, tag, or push.
 */

import type { Intent } from './parser';

const DRAFT_EN = new Set([
  'draft release notes',
  'draft the release notes',
  'draft release notes from git history',
  'draft notes for the next release',
  'release notes draft',
  'what changed since the last release',
  'what changed since last release',
  'what has changed since the last release',
  'changes since the last release',
]);

const DRAFT_HI = new Set([
  'release notes ka draft banao',
  'release notes draft karo',
  'pichle release ke baad kya badla',
  'pichli release ke baad kya badla',
  'last release ke baad kya changes hue',
  'रिलीज़ नोट्स का draft बनाओ',
  'पिछली रिलीज़ के बाद क्या बदला',
  'पिछले release के बाद क्या बदला',
]);

const FEATURES_EN = new Set([
  'what new features since the last release',
  'what new features are there since the last release',
  'new features since the last release',
  'which new features since the last release',
  'what features were added since the last release',
]);

const FEATURES_HI = new Set([
  'pichle release ke baad kaun se naye features aaye',
  'last release ke baad naye features batao',
  'pichli release ke baad naye features batao',
  'पिछली रिलीज़ के बाद कौन से नए features आए',
  'पिछली रिलीज़ के बाद नए features बताओ',
]);

const BREAKING_EN = new Set([
  'any breaking changes since the last release',
  'are there any breaking changes since the last release',
  'breaking changes since the last release',
  'any breaking changes in the next release',
]);

const BREAKING_HI = new Set([
  'pichle release ke baad koi breaking changes hain kya',
  'koi breaking change hai kya pichle release ke baad',
  'last release ke baad koi breaking change hai kya',
  'पिछली रिलीज़ के बाद कोई breaking changes हैं क्या',
  'पिछली रिलीज़ के बाद कोई breaking change है क्या',
]);

function isOurPhrase(text: string): boolean {
  return (
    DRAFT_EN.has(text) ||
    DRAFT_HI.has(text) ||
    FEATURES_EN.has(text) ||
    FEATURES_HI.has(text) ||
    BREAKING_EN.has(text) ||
    BREAKING_HI.has(text)
  );
}

const KEYWORD =
  /release notes|notes for the next release|since the last release|since last release|breaking change|last release ke baad|pichl|रिलीज़|पिछल/;

export function parseReleaseNotesPhrase(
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
  // never read as the command they negate. Only refuse when
  // the negation targets a release-notes phrase.
  const negated =
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\bmat\b/.test(text) ||
    /\bnahi\b/.test(text) ||
    /मत|नहीं/.test(text);
  if (negated) {
    const stripped = text
      .replace(/^(?:do not|don't|dont|never)\s+/, '')
      .replace(/\s+mat\b.*$/, '')
      .replace(/\s+मत.*$/, '');
    if (
      isOurPhrase(stripped) ||
      isOurPhrase(text) ||
      /release notes/.test(text) ||
      /since the last release|since last release/.test(text) ||
      /breaking change/.test(text) ||
      /रिलीज़|पिछल/.test(text)
    ) {
      return { type: 'unknown', raw };
    }
    return undefined;
  }
  if (DRAFT_EN.has(text)) {
    return { type: 'releaseNotesDraft', language: 'en' };
  }
  if (DRAFT_HI.has(text)) {
    return { type: 'releaseNotesDraft', language: 'hi' };
  }
  if (FEATURES_EN.has(text)) {
    return { type: 'releaseNotesFeatures', language: 'en' };
  }
  if (FEATURES_HI.has(text)) {
    return { type: 'releaseNotesFeatures', language: 'hi' };
  }
  if (BREAKING_EN.has(text)) {
    return { type: 'releaseNotesBreaking', language: 'en' };
  }
  if (BREAKING_HI.has(text)) {
    return { type: 'releaseNotesBreaking', language: 'hi' };
  }
  return undefined;
}
