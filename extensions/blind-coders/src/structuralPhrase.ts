/**
 * Structural selection / navigation voice phrases — pure
 * TypeScript, no VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * hoverPhrase.ts exists). The parser calls this beside the hover
 * phrases, before "go to symbol", voice search and the selection
 * phrases, so "go to matching bracket" is never a symbol named
 * matching bracket and "select inside brackets" is never a search.
 *
 * Exact phrases only. Neighbours keep their intents: "select this
 * function / block / line", "go to line 42", "go to function
 * login" and fold's bare "expand" (unfold) match nothing here.
 * English, Hinglish and Devanagari forms live here; asked in
 * Hindi/Hinglish, the answer is spoken back in Hindi
 * (language: 'hi'). Negations are refused outright — a "do not
 * expand selection" must never expand anything.
 */

import type { Intent } from './parser';
import type { RequestedPair } from './structuralPure';

type StructuralIntent = Extract<
  Intent,
  {
    type:
      | 'goToMatchingBracket'
      | 'selectInsidePair'
      | 'selectIncludingPair'
      | 'expandSelection'
      | 'shrinkSelection';
  }
>;

/** Spoken pair names to the pair they ask for. Bare "brackets"
 * is the innermost pair of any kind; "square brackets" names [].
 */
const PAIR_WORDS: Record<string, RequestedPair> = {
  bracket: 'any',
  brackets: 'any',
  parenthesis: 'parentheses',
  parentheses: 'parentheses',
  'round bracket': 'parentheses',
  'round brackets': 'parentheses',
  'square bracket': 'squareBrackets',
  'square brackets': 'squareBrackets',
  brace: 'braces',
  braces: 'braces',
  'curly bracket': 'braces',
  'curly brackets': 'braces',
  quote: 'quotes',
  quotes: 'quotes',
};

const PAIR_WORD_PATTERN =
  '(square brackets?|round brackets?|curly brackets?|brackets?|parentheses|parenthesis|braces?|quotes?)';

const MATCHING_EN = new Set([
  'go to matching bracket',
  'go to the matching bracket',
  'jump to matching bracket',
  'jump to the matching bracket',
  'matching bracket',
  'go to matching parenthesis',
  'go to matching brace',
  'go to matching quote',
  'go to the other bracket',
  'jump to the other bracket',
]);

const EXPAND_EN = new Set([
  'expand selection',
  'expand the selection',
  'expand this selection',
  'grow selection',
  'grow the selection',
  'select more',
]);

const SHRINK_EN = new Set([
  'shrink selection',
  'shrink the selection',
  'shrink this selection',
  'reduce selection',
  'reduce the selection',
  'select less',
]);

const MATCHING_HI = new Set([
  'matching bracket par jao',
  'matching bracket pe jao',
  'dusre bracket par jao',
  'doosre bracket par jao',
  'bracket ke match par jao',
  'मैचिंग ब्रैकेट पर जाओ',
  'मैचिंग ब्रैकेट पर ले जाओ',
  'दूसरे ब्रैकेट पर जाओ',
]);

const EXPAND_HI = new Set([
  'selection badhao',
  'selection ko badhao',
  'selection expand karo',
  'selection bada karo',
  'सिलेक्शन बढ़ाओ',
  'सिलेक्शन को बढ़ाओ',
  'चयन बढ़ाओ',
]);

const SHRINK_HI = new Set([
  'selection ghatao',
  'selection ko ghatao',
  'selection shrink karo',
  'selection chhota karo',
  'selection chota karo',
  'सिलेक्शन घटाओ',
  'सिलेक्शन को घटाओ',
  'चयन घटाओ',
  'सिलेक्शन छोटा करो',
]);

/** Hinglish / Devanagari pair names, same mapping as PAIR_WORDS. */
const PAIR_WORDS_HI: Record<string, RequestedPair> = {
  bracket: 'any',
  brackets: 'any',
  parentheses: 'parentheses',
  braces: 'braces',
  quotes: 'quotes',
  'square brackets': 'squareBrackets',
  ब्रैकेट: 'any',
  पैरेंथेसिस: 'parentheses',
  कोष्ठक: 'parentheses',
  ब्रेसेस: 'braces',
  कोट्स: 'quotes',
  'स्क्वेयर ब्रैकेट': 'squareBrackets',
};

const PAIR_WORD_PATTERN_HI =
  '(square brackets|brackets?|parentheses|braces|quotes|स्क्वेयर ब्रैकेट|ब्रैकेट|पैरेंथेसिस|कोष्ठक|ब्रेसेस|कोट्स)';

function pairIntent(
  action: 'inside' | 'including',
  pairWord: string,
  language: 'en' | 'hi',
): StructuralIntent {
  const pair =
    (language === 'hi' ? PAIR_WORDS_HI[pairWord] : PAIR_WORDS[pairWord]) ??
    'any';
  return action === 'inside'
    ? { type: 'selectInsidePair', pair, language }
    : { type: 'selectIncludingPair', pair, language };
}

export function parseStructuralPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // Negations first, in all three spellings: refused as unknown,
  // never read as the command they negate. Only phrases carrying
  // a structural keyword are claimed here — "do not delete this
  // line" still belongs to the selection phrases.
  if (
    /^(?:do not|don't|dont|never)\b.*\b(?:matching bracket|inside|including|expand|shrink|selection)\b/.test(
      text,
    ) ||
    (/\bmat\s+(?:jao|chuno|badhao|ghatao)\b/.test(text) &&
      /\b(?:bracket|selection)\b/.test(text)) ||
    /^(?:nahi|nahin)\b.*\b(?:bracket|selection)\b/.test(text) ||
    /(?:ब्रैकेट|सिलेक्शन|चयन).*मत/.test(text)
  ) {
    return { type: 'unknown', raw };
  }

  if (MATCHING_EN.has(text)) {
    return { type: 'goToMatchingBracket', language: 'en' };
  }
  if (EXPAND_EN.has(text)) {
    return { type: 'expandSelection', language: 'en' };
  }
  if (SHRINK_EN.has(text)) {
    return { type: 'shrinkSelection', language: 'en' };
  }
  if (MATCHING_HI.has(text)) {
    return { type: 'goToMatchingBracket', language: 'hi' };
  }
  if (EXPAND_HI.has(text)) {
    return { type: 'expandSelection', language: 'hi' };
  }
  if (SHRINK_HI.has(text)) {
    return { type: 'shrinkSelection', language: 'hi' };
  }

  // English inside / including: "select inside the parentheses",
  // "select the inside of the braces", "select including quotes",
  // "select with brackets", "select the whole parentheses".
  let match = text.match(
    new RegExp(
      `^select (?:the )?inside (?:of )?(?:the )?${PAIR_WORD_PATTERN}$`,
    ),
  );
  if (match) {
    return pairIntent('inside', match[1], 'en');
  }
  match = text.match(
    new RegExp(
      `^select (?:including|with) (?:the )?${PAIR_WORD_PATTERN}$`,
    ),
  );
  if (match) {
    return pairIntent('including', match[1], 'en');
  }
  match = text.match(
    new RegExp(`^select (?:the )?whole ${PAIR_WORD_PATTERN}$`),
  );
  if (match) {
    return pairIntent('including', match[1], 'en');
  }

  // Hinglish / Devanagari inside: "brackets ke andar select karo",
  // "ब्रैकेट के अंदर चुनो", and the verb-first spelling.
  match = text.match(
    new RegExp(
      `^${PAIR_WORD_PATTERN_HI} (?:ke andar|के अंदर) (?:select karo|select kar do|chuno|सेलेक्ट करो|चुनो)$`,
    ),
  );
  if (match) {
    return pairIntent('inside', match[1], 'hi');
  }
  match = text.match(
    new RegExp(
      `^(?:select karo|chuno) ${PAIR_WORD_PATTERN_HI} ke andar$`,
    ),
  );
  if (match) {
    return pairIntent('inside', match[1], 'hi');
  }
  // Including: "brackets ke saath select karo", "ब्रैकेट समेत चुनो".
  match = text.match(
    new RegExp(
      `^${PAIR_WORD_PATTERN_HI} (?:ke saath|ke sath|के साथ|समेत|samet) (?:select karo|select kar do|chuno|सेलेक्ट करो|चुनो)$`,
    ),
  );
  if (match) {
    return pairIntent('including', match[1], 'hi');
  }
  return undefined;
}
