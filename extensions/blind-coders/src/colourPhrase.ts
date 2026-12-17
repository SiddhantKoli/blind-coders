/**
 * Colour-reader voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason fileFormatPhrase.ts exists). The
 * parser calls this beside the file-format phrases, before the
 * Hindi tables, "go to symbol" and voice search.
 *
 * Exact phrases plus two anchored captures (contrast against
 * white/black, and contrast between two spoken colours). Both
 * spellings work — colour and color — and neighbours keep their
 * intents: "turn on high contrast" / "high contrast theme" stay
 * the accessibility theme, "dark theme" / "light theme" stay
 * settings, "what is this" and "read this line" are untouched.
 * English, Hinglish and Devanagari forms live here; asked in
 * Hindi/Hinglish, the answer is spoken back in Hindi
 * (language: 'hi'). Negations are refused outright — "do not tell
 * me the colour" must never describe one.
 */

import type { Intent } from './parser';

/** Every template with both spellings: colour and color. */
function bothSpellings(templates: string[]): Set<string> {
  const phrases = new Set<string>();
  for (const template of templates) {
    phrases.add(template);
    phrases.add(template.replace(/colour/g, 'color'));
    phrases.add(template.replace(/colours/g, 'colors'));
  }
  return phrases;
}

const AT_CURSOR_EN = bothSpellings([
  'what colour is this',
  'what colour is this colour',
  'which colour is this',
  'what is this colour',
  'tell me this colour',
  'describe this colour',
  'read this colour',
  'colour at cursor',
  'colour at the cursor',
  'what colour is at the cursor',
  'what colour am i on',
]);

const LIST_EN = bothSpellings([
  'list colours in this file',
  'list colours in the file',
  'list all colours in this file',
  'what colours are in this file',
  'which colours are in this file',
  'show colours in this file',
  'colours in this file',
  'how many colours in this file',
]);

const AT_CURSOR_HI = new Set([
  'yeh kaunsa rang hai',
  'ye kaunsa rang hai',
  'yeh kaun sa rang hai',
  'ye kaun sa rang hai',
  'iska rang batao',
  'is rang ka naam batao',
  'rang batao',
  'cursor par kaunsa rang hai',
  'cursor par kaun sa rang hai',
  'यह कौन सा रंग है',
  'ये कौन सा रंग है',
  'यह कौनसा रंग है',
  'इसका रंग बताओ',
  'इस रंग का नाम बताओ',
  'रंग बताओ',
  'कर्सर पर कौन सा रंग है',
]);

const LIST_HI = new Set([
  'is file ke rang batao',
  'is file mein kaunse rang hain',
  'is file mein kaun se rang hain',
  'file ke saare rang batao',
  'file mein rang batao',
  'इस फाइल के रंग बताओ',
  'इस फाइल में कौन से रंग हैं',
  'फाइल के सारे रंग बताओ',
  'फाइल में रंग बताओ',
]);

/** Contrast of the colour at the cursor against white or black. */
const AGAINST_EN =
  /^(?:what is the |what's the )?(?:contrast of this colou?r (?:with|against|on)|contrast (?:with|against)|is this colou?r readable on|readable on) (white|black)$/;

const AGAINST_HI: Array<{ pattern: RegExp; against: 'white' | 'black' }> = [
  {
    pattern:
      /^(?:is rang ka )?(?:safed|safed rang) ke saath contrast(?: batao)?$/,
    against: 'white',
  },
  {
    pattern: /^(?:is rang ka )?(?:kaale|kala|kaala) ke saath contrast(?: batao)?$/,
    against: 'black',
  },
  {
    pattern: /^(?:इस रंग का )?(?:सफेद|सफ़ेद) के साथ कंट्रास्ट(?: बताओ)?$/,
    against: 'white',
  },
  {
    pattern: /^(?:इस रंग का )?(?:काले|काला) के साथ कंट्रास्ट(?: बताओ)?$/,
    against: 'black',
  },
];

/**
 * Contrast between two spoken colours: "contrast between red and
 * white", "contrast of dark blue with white", "laal aur safed ka
 * contrast". The captures stay raw; colourPure.parseSpokenColour
 * resolves (or refuses) them in the handler, so an unknown colour
 * word gets a spoken refusal naming it, not silence.
 */
const BETWEEN_EN =
  /^(?:what is the |what's the )?contrast (?:between|of) (.+?) (?:and|with) (.+)$/;
const BETWEEN_BARE = /^contrast (.+?) (?:and|with) (.+)$/;
const BETWEEN_HI =
  /^(.+?) (?:aur|और) (.+?) ka contrast(?: batao)?$|^(.+?) (?:और) (.+?) का कंट्रास्ट(?: बताओ)?$/;

const HINDI_COLOUR_WORDS =
  /\b(?:laal|lal|neela|nila|hara|peela|pila|kala|kaala|safed|gulabi|narangi|baingani|bhura|sunahra|aasmani)\b|लाल|नीला|हरा|पीला|काला|सफेद|सफ़ेद|गुलाबी|नारंगी|बैंगनी|भूरा|धूसर|सुनहरा|आसमानी/;

/** Words that mark a phrase as belonging to this feature. */
const KEYWORDS =
  /\b(?:colours?|colors?|rang|contrast)\b|रंग|कंट्रास्ट/;

export function parseColourPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // Negations first, in all three spellings: refused as unknown,
  // never read as the command they negate. Only phrases carrying a
  // colour keyword are claimed, so "do not turn on high contrast"
  // keeps its existing handling.
  if (
    KEYWORDS.test(text) &&
    (/^(?:do not|don't|dont|never)\b/.test(text) ||
      /\bmat\b/.test(text) ||
      /^(?:nahi|nahin)\b/.test(text) ||
      /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (AT_CURSOR_EN.has(text)) {
    return { type: 'colourAtCursor', language: 'en' };
  }
  if (LIST_EN.has(text)) {
    return { type: 'listColoursInFile', language: 'en' };
  }
  if (AT_CURSOR_HI.has(text)) {
    return { type: 'colourAtCursor', language: 'hi' };
  }
  if (LIST_HI.has(text)) {
    return { type: 'listColoursInFile', language: 'hi' };
  }

  const againstEn = AGAINST_EN.exec(text);
  if (againstEn) {
    return {
      type: 'colourContrast',
      against: againstEn[1] as 'white' | 'black',
      language: 'en',
    };
  }
  for (const { pattern, against } of AGAINST_HI) {
    if (pattern.test(text)) {
      return { type: 'colourContrast', against, language: 'hi' };
    }
  }

  const betweenHi = BETWEEN_HI.exec(text);
  if (betweenHi) {
    const first = (betweenHi[1] ?? betweenHi[3]).trim();
    const second = (betweenHi[2] ?? betweenHi[4]).trim();
    if (first && second) {
      return {
        type: 'colourContrastBetween',
        first,
        second,
        language: 'hi',
      };
    }
  }
  const between = BETWEEN_EN.exec(text) ?? BETWEEN_BARE.exec(text);
  if (between) {
    const first = between[1].trim();
    const second = between[2].trim();
    // "contrast of this colour with white" is the cursor form and
    // was claimed above; never capture "this colour" as a colour.
    if (first && second && !/^(?:this|that)\b/.test(first)) {
      return {
        type: 'colourContrastBetween',
        first,
        second,
        language:
          HINDI_COLOUR_WORDS.test(first) || HINDI_COLOUR_WORDS.test(second)
            ? 'hi'
            : 'en',
      };
    }
  }
  return undefined;
}
