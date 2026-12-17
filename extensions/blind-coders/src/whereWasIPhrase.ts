/**
 * "Where was I" reorientation voice phrases — pure TypeScript,
 * no VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * diffRiskPhrase.ts exists). The parser calls this before the
 * ask-codebase catch-all, so "where was i" is a briefing, never
 * a codebase question.
 *
 * Only exact phrases match. Neighbours keep their intents:
 * "where am i" (cursor position), "session recap" / "what did
 * i do" (the session tracker), "workspace summary", "git
 * status", and "list tabs" / "what files are open" (the tab
 * list) match nothing here. Negations are refused outright as
 * unknown. Hindi and Hinglish asks are answered in Hindi
 * (Devanagari). Read-only: these intents change nothing.
 */

import type { Intent } from './parser';

const BRIEFING_EN = new Set([
  'where was i',
  'catch me up',
  'what was i doing',
  'where did i leave off',
  'remind me where i was',
  'where was i in my work',
]);

const BRIEFING_HI = new Set([
  'main kahan tha',
  'mai kahan tha',
  'main kya kar raha tha',
  'mai kya kar raha tha',
  'mujhe catch up karo',
  'kahan chhoda tha maine',
  'main kahan ruka tha',
  'मैं कहाँ था',
  'मैं क्या कर रहा था',
  'मुझे catch up करो',
  'मैंने कहाँ छोड़ा था',
]);

const OPEN_EN = new Set([
  'what is open right now',
  'what is open now',
  'what editors are open',
  'which editors are open',
  'what is open in the editor',
]);

const OPEN_HI = new Set([
  'abhi kya khula hai',
  'kya kya khula hai',
  'kaunse editors khule hain',
  'kaun se editors khule hain',
  'अभी क्या खुला है',
  'कौन से editors खुले हैं',
]);

const ATTENTION_EN = new Set([
  'what needs attention',
  'what needs my attention',
  'does anything need attention',
  'anything need attention',
  'what should i look at first',
]);

const ATTENTION_HI = new Set([
  'kis par dhyaan dun',
  'kis par dhyan dun',
  'kya dhyaan dene wala hai',
  'kuch dhyaan dene ko hai kya',
  'किस पर ध्यान दूँ',
  'क्या ध्यान देने वाला है',
]);

function isOurPhrase(text: string): boolean {
  return (
    BRIEFING_EN.has(text) ||
    BRIEFING_HI.has(text) ||
    OPEN_EN.has(text) ||
    OPEN_HI.has(text) ||
    ATTENTION_EN.has(text) ||
    ATTENTION_HI.has(text)
  );
}

const KEYWORD =
  /where was i|catch me up|catch up|what was i doing|leave off|where i was|open right now|open now|editors are open|open in the editor|needs attention|needs my attention|need attention|look at first|kahan tha|kar raha tha|chhoda tha|ruka tha|khula hai|khule hain|dhyaan|dhyan|कहाँ था|कर रहा था|छोड़ा था|खुला है|खुले हैं|ध्यान/;

export function parseWhereWasIPhrase(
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
  // the negation targets one of our phrases, so a negated
  // neighbour ("do not list tabs") keeps its own handling.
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
      /where was i|catch me up|what was i doing|leave off/.test(text) ||
      /open right now|editors are open/.test(text) ||
      /needs attention|need attention|look at first/.test(text) ||
      /kahan tha|kar raha tha|khula hai|dhyaan|dhyan/.test(text) ||
      /कहाँ था|खुला है|ध्यान/.test(text)
    ) {
      return { type: 'unknown', raw };
    }
    return undefined;
  }
  if (BRIEFING_EN.has(text)) {
    return { type: 'whereWasI', language: 'en' };
  }
  if (BRIEFING_HI.has(text)) {
    return { type: 'whereWasI', language: 'hi' };
  }
  if (OPEN_EN.has(text)) {
    return { type: 'openRightNow', language: 'en' };
  }
  if (OPEN_HI.has(text)) {
    return { type: 'openRightNow', language: 'hi' };
  }
  if (ATTENTION_EN.has(text)) {
    return { type: 'needsAttention', language: 'en' };
  }
  if (ATTENTION_HI.has(text)) {
    return { type: 'needsAttention', language: 'hi' };
  }
  return undefined;
}
