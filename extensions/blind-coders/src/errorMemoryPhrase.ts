/**
 * Error-memory voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason workflowPlanPhrase.ts
 * exists). The parser calls this before the ask-codebase
 * catch-all, so "have I seen this error before" is error
 * memory, never a codebase question.
 *
 * Only exact/prefix phrases match: the seen-before
 * questions, the recurring-errors questions, the exact
 * forget phrases (destructive-ish, so exact phrase only),
 * "remember this error …" and "remember the fix was …".
 * Neighbours keep their intents: "explain this error",
 * "list errors", "next error" and the other error
 * navigation phrases match nothing here. Negations are
 * refused outright as unknown, never read as the command
 * they negate — above all, a negated forget forgets
 * nothing. Hindi and Hinglish asks are answered in Hindi
 * (Devanagari).
 */

import type { Intent } from './parser';

const CHECK_EN = new Set([
  'have i seen this error before',
  'have i seen this error',
  'have we seen this error before',
  'seen this error before',
  'do i know this error',
  'is this error familiar',
  'check if i have seen this error',
  'have i seen the current error before',
]);

const CHECK_HI = new Set([
  'kya ye error pehle dekha hai',
  'kya maine ye error pehle dekha hai',
  'ye error pehle aaya tha kya',
  'ye error pehle bhi aaya tha',
  'क्या यह error पहले देखा है',
  'क्या मैंने यह error पहले देखा है',
  'यह error पहले आया था क्या',
  'यह error पहले भी आया था',
]);

const FREQUENT_EN = new Set([
  'what errors keep coming back',
  'which errors keep coming back',
  'what errors keep repeating',
  'which errors keep repeating',
  'what errors do i keep getting',
  'most frequent errors',
  'recurring errors',
  'what are my recurring errors',
]);

const FREQUENT_HI = new Set([
  'kaun se errors baar baar aate hain',
  'kaunsi errors baar baar aati hain',
  'kaun se errors repeat hote hain',
  'कौन से errors बार बार आते हैं',
  'कौन सी errors बार बार आती हैं',
  'कौन से errors repeat होते हैं',
]);

// Forget is destructive-ish: exact phrases only, nothing
// looser, so it can never fire by accident.
const FORGET_EN = new Set([
  'forget remembered errors',
  'forget all remembered errors',
  'clear remembered errors',
  'forget error memory',
  'clear error memory',
]);

const FORGET_HI = new Set([
  'remembered errors bhool jao',
  'yaad kiye errors bhool jao',
  'error memory saaf karo',
  'remembered errors भूल जाओ',
  'याद किए errors भूल जाओ',
  'error memory साफ़ करो',
]);

const CHECK_PREFIX_EN =
  /^(?:have i seen this error before|have i seen an error like|have i seen the error|seen this error before)\s+(.+)$/;
const REMEMBER_EN = /^remember (?:this )?error\s+(.+)$/;
const REMEMBER_HI = /^(?:is error ko|ye error|error) yaad rakho\s+(.+)$/;
const REMEMBER_DEV = /^(?:यह error|इस error को|error) याद रखो\s+(.+)$/;
const FIX_EN =
  /^(?:remember the fix was|remember fix was|note the fix was|the fix was)\s+(.+)$/;
const FIX_HI = /^(?:fix ye tha|iska fix tha|fix yaad rakho)\s+(.+)$/;
const FIX_DEV = /^(?:fix यह था|इसका fix था|fix याद रखो)\s+(.+)$/;

// Neighbours that must keep their own intents.
const NEIGHBOUR =
  /^(?:explain|list|read|next|previous|prev|first|last|go to|show)\b.*\berrors?\b|^(?:next|previous|prev|first|last) error$/;

const KEYWORD = /error|fix|yaad|bhool|याद|भूल/;

function isOurPhrase(text: string): boolean {
  return (
    CHECK_EN.has(text) ||
    CHECK_HI.has(text) ||
    FREQUENT_EN.has(text) ||
    FREQUENT_HI.has(text) ||
    FORGET_EN.has(text) ||
    FORGET_HI.has(text) ||
    CHECK_PREFIX_EN.test(text) ||
    REMEMBER_EN.test(text) ||
    REMEMBER_HI.test(text) ||
    REMEMBER_DEV.test(text) ||
    FIX_EN.test(text) ||
    FIX_HI.test(text) ||
    FIX_DEV.test(text)
  );
}

export function parseErrorMemoryPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }
  if (NEIGHBOUR.test(text) && !isOurPhrase(text)) {
    return undefined;
  }
  // Negations first, in all spellings: refused as unknown,
  // never read as the command they negate. Only refuse when
  // the negation targets an error-memory phrase; other
  // negated commands keep their own path.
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
      /\b(?:remember|forget)\b.*\berrors?\b/.test(text) ||
      /\berrors?\b.*\b(?:bhool|भूल)\b/.test(text) ||
      // A negated fix note, but never the quick-fix
      // neighbour "fix mat lagao" (cancel quick fix).
      /(?:remember|note).*\bfix\b/.test(text) ||
      /\bfix (?:ye tha|yaad rakho|यह था|याद रखो)\b/.test(text)
    ) {
      return { type: 'unknown', raw };
    }
    return undefined;
  }
  if (CHECK_EN.has(text)) {
    return { type: 'errorMemoryCheck', language: 'en' };
  }
  if (CHECK_HI.has(text)) {
    return { type: 'errorMemoryCheck', language: 'hi' };
  }
  if (FREQUENT_EN.has(text)) {
    return { type: 'errorMemoryFrequent', language: 'en' };
  }
  if (FREQUENT_HI.has(text)) {
    return { type: 'errorMemoryFrequent', language: 'hi' };
  }
  if (FORGET_EN.has(text)) {
    return { type: 'errorMemoryForget', language: 'en' };
  }
  if (FORGET_HI.has(text)) {
    return { type: 'errorMemoryForget', language: 'hi' };
  }
  const fixEn = FIX_EN.exec(text);
  if (fixEn) {
    return { type: 'errorMemoryFix', note: fixEn[1].trim(), language: 'en' };
  }
  const fixHi = FIX_HI.exec(text);
  if (fixHi) {
    return { type: 'errorMemoryFix', note: fixHi[1].trim(), language: 'hi' };
  }
  const fixDev = FIX_DEV.exec(text);
  if (fixDev) {
    return { type: 'errorMemoryFix', note: fixDev[1].trim(), language: 'hi' };
  }
  const rememberEn = REMEMBER_EN.exec(text);
  if (rememberEn) {
    return {
      type: 'errorMemoryRemember',
      message: rememberEn[1].trim(),
      language: 'en',
    };
  }
  const rememberHi = REMEMBER_HI.exec(text);
  if (rememberHi) {
    return {
      type: 'errorMemoryRemember',
      message: rememberHi[1].trim(),
      language: 'hi',
    };
  }
  const rememberDev = REMEMBER_DEV.exec(text);
  if (rememberDev) {
    return {
      type: 'errorMemoryRemember',
      message: rememberDev[1].trim(),
      language: 'hi',
    };
  }
  const checkPrefix = CHECK_PREFIX_EN.exec(text);
  if (checkPrefix) {
    return {
      type: 'errorMemoryCheck',
      message: checkPrefix[1].trim(),
      language: 'en',
    };
  }
  return undefined;
}
