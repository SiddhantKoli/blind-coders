/**
 * Number/unit converter voice phrases — pure TypeScript, no VS
 * Code dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason colourPhrase.ts exists). The
 * parser calls this after the file-format, compare, regex and
 * colour phrases, before the Hindi tables, "go to symbol" and
 * voice search.
 *
 * Captures are anchored and validated: a "convert … to …" phrase
 * is only claimed when the target is a known base (hex, binary,
 * decimal, octal) or unit (bytes…tebibytes, milliseconds…days)
 * and the amount parses, or the shape is unmistakably this
 * feature's so the handler can refuse it by name. That is what
 * keeps the neighbours safe: "convert indentation to spaces",
 * "convert tabs to spaces", "convert line endings to lf",
 * "convert this file to pdf", "convert to camel case",
 * "confirm conversion" and "convert it" match nothing here and
 * keep their intents (the file-format phrases also run first).
 * English, Hinglish and Devanagari forms live here; asked in
 * Hindi/Hinglish, the answer is spoken back in Hindi
 * (language: 'hi'). Negations are refused outright — "do not
 * convert 255 to hex" must never convert anything.
 */

import {
  parseBaseWord,
  parseSpokenAmount,
  parseUnitWord,
} from './convertPure';
import type { ConvertLanguage, NumberBase } from './convertPure';
import type { Intent } from './parser';

const BASE_WORD =
  '(?:hex|hexadecimal|binary|decimal|octal|हेक्स|हेक्साडेसिमल|बाइनरी|दशमलव|ऑक्टल|अष्टाधारी)';

function baseOf(word: string): NumberBase | undefined {
  return parseBaseWord(word);
}

function languageOf(text: string, fallback: ConvertLanguage): ConvertLanguage {
  return /[ऀ-ॿ]/.test(text) ? 'hi' : fallback;
}

/** "what is this number in hex" and friends, per base. */
const AT_CURSOR_EN = new RegExp(
  `^(?:what is this number in|what's this number in|read this number in|this number in|convert this number to|what is the number at the cursor in|number at cursor in|number at the cursor in) (${BASE_WORD})$`,
);
const AT_CURSOR_ALL_EN = new Set([
  'what is this number',
  'read this number',
  'number at cursor',
  'number at the cursor',
  'what number is this',
]);

const AT_CURSOR_HI = new RegExp(
  `^(?:yeh number|ye number|is number ko|cursor wala number|yeh sankhya|यह संख्या|यह नंबर|इस नंबर को) (${BASE_WORD}) (?:mein kya hai|mein batao|mein|में क्या है|में बताओ|में)$`,
);
const AT_CURSOR_ALL_HI = new Set([
  'yeh number kya hai',
  'ye number kya hai',
  'is number ko batao',
  'यह नंबर क्या है',
  'यह संख्या क्या है',
]);

const TIMESTAMP_EN = new Set([
  'what is this timestamp',
  'read this timestamp',
  'timestamp at cursor',
  'timestamp at the cursor',
  'what date is this timestamp',
  'what is the date of this timestamp',
  'convert this timestamp to a date',
  'convert this timestamp to date',
  'what time is this timestamp',
]);
const TIMESTAMP_HI = new Set([
  'yeh timestamp kya hai',
  'ye timestamp kya hai',
  'is timestamp ki date batao',
  'timestamp batao',
  'is timestamp ko date mein badlo',
  'यह टाइमस्टैम्प क्या है',
  'इस टाइमस्टैम्प की तारीख़ बताओ',
  'इस टाइमस्टैम्प की तारीख बताओ',
  'टाइमस्टैम्प बताओ',
]);

/** "what is timestamp 1700000000" — digits only, sanity-checked later. */
const TIMESTAMP_VALUE =
  /^(?:what is timestamp|timestamp|yeh timestamp|timestamp batao) (-?[\d_]+)$/;

/** "how many bytes is this" / "how many kilobytes is this". */
const HOW_MANY_THIS = /^how many ([a-z]+) is this(?: number)?$/;
const HOW_MANY_THIS_HI =
  /^(?:yeh kitne|ye kitne|kitne) ([a-zऀ-ॿ]+) (?:hai|hain|है|हैं)(?: yeh| ye)?$/;

/**
 * Split "90 minutes" / "ff hex" / "255" into amount + optional
 * source word. The last word is the source only when it names a
 * base or unit and what remains parses as an amount; otherwise
 * the whole text must parse as an amount on its own.
 */
function splitAmountAndSource(
  left: string,
): { value: string; from?: string } | undefined {
  const words = left.trim().split(/\s+/);
  if (words.length >= 2) {
    const last = words[words.length - 1];
    const rest = words.slice(0, -1).join(' ');
    const fromBase = parseBaseWord(last);
    if (
      (fromBase || parseUnitWord(last)) &&
      parseSpokenAmount(rest, fromBase)
    ) {
      return { value: rest, from: last };
    }
  }
  if (parseSpokenAmount(left)) {
    return { value: left.trim() };
  }
  return undefined;
}

function isKnownTarget(word: string): boolean {
  return Boolean(parseBaseWord(word) || parseUnitWord(word));
}

/** Words that mark a phrase as belonging to this feature. */
const KEYWORDS =
  /\b(?:hex|hexadecimal|binary|decimal|octal|timestamp|bytes?|kilobytes?|megabytes?|gigabytes?|terabytes?|kibibytes?|mebibytes?|gibibytes?|tebibytes?|milliseconds?|number)\b|हेक्स|बाइनरी|दशमलव|ऑक्टल|टाइमस्टैम्प|बाइट|किलोबाइट/;

export function parseConvertPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // Negations first, in all three spellings: refused as unknown,
  // never read as the command they negate. Only phrases carrying
  // a converter keyword are claimed, so "do not convert
  // indentation to spaces" keeps its file-format handling (which
  // also runs before this) and "do not convert" its own.
  if (
    KEYWORDS.test(text) &&
    (/^(?:do not|don't|dont|never)\b/.test(text) ||
      /\bmat\b/.test(text) ||
      /^(?:nahi|nahin)\b/.test(text) ||
      /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  const atCursor = AT_CURSOR_EN.exec(text);
  if (atCursor) {
    return {
      type: 'numberAtCursor',
      to: baseOf(atCursor[1]),
      language: languageOf(text, 'en'),
    };
  }
  if (AT_CURSOR_ALL_EN.has(text)) {
    return { type: 'numberAtCursor', language: 'en' };
  }
  const atCursorHi = AT_CURSOR_HI.exec(text);
  if (atCursorHi) {
    return {
      type: 'numberAtCursor',
      to: baseOf(atCursorHi[1]),
      language: 'hi',
    };
  }
  if (AT_CURSOR_ALL_HI.has(text)) {
    return { type: 'numberAtCursor', language: 'hi' };
  }

  if (TIMESTAMP_EN.has(text)) {
    return { type: 'timestampAtCursor', language: 'en' };
  }
  if (TIMESTAMP_HI.has(text)) {
    return { type: 'timestampAtCursor', language: 'hi' };
  }
  const timestampValue = TIMESTAMP_VALUE.exec(text);
  if (timestampValue) {
    return {
      type: 'timestampAtCursor',
      value: timestampValue[1],
      language: languageOf(text, 'en'),
    };
  }

  const howManyThis = HOW_MANY_THIS.exec(text);
  if (howManyThis && parseUnitWord(howManyThis[1])?.kind === 'bytes') {
    return { type: 'howManyBytes', to: howManyThis[1], language: 'en' };
  }
  const howManyThisHi = HOW_MANY_THIS_HI.exec(text);
  if (howManyThisHi && parseUnitWord(howManyThisHi[1])?.kind === 'bytes') {
    return { type: 'howManyBytes', to: howManyThisHi[1], language: 'hi' };
  }

  // "convert 255 to hex", "convert ff hex to decimal",
  // "convert 1024 bytes to kilobytes", "convert 90 minutes to
  // hours", "convert 255 from decimal to hex".
  const convertEn = /^convert (.+?) to ([a-z]+)$/.exec(text);
  if (convertEn && isKnownTarget(convertEn[2])) {
    const left = convertEn[1].replace(/^(.+?) from ([a-z]+)$/, '$1 $2');
    const split = splitAmountAndSource(left);
    if (split) {
      return {
        type: 'convertValue',
        value: split.value,
        ...(split.from ? { from: split.from } : {}),
        to: convertEn[2],
        language: 'en',
      };
    }
    // Unmistakably this feature (known target) but the amount
    // does not parse: claim it so the handler refuses by name
    // instead of silence. File-format neighbours never reach
    // here — their targets (spaces, tabs, lf) are not known.
    return {
      type: 'convertValue',
      value: convertEn[1],
      to: convertEn[2],
      language: 'en',
    };
  }

  // "what is 255 in hex", "255 in hex".
  const whatIn =
    /^(?:what is|what's) (.+?) in ([a-z]+)$/.exec(text) ??
    /^([\d][\d_.]*) in ([a-z]+)$/.exec(text);
  if (whatIn && parseBaseWord(whatIn[2])) {
    const split = splitAmountAndSource(whatIn[1]);
    if (split) {
      return {
        type: 'convertValue',
        value: split.value,
        ...(split.from ? { from: split.from } : {}),
        to: whatIn[2],
        language: 'en',
      };
    }
  }

  // "how many kilobytes is 1024 bytes", "how many hours in 90
  // minutes", "how many minutes in an hour".
  const howMany =
    /^how many ([a-z]+) (?:is|in) (.+)$/.exec(text);
  if (howMany && parseUnitWord(howMany[1])) {
    const split = splitAmountAndSource(
      howMany[2].replace(/^(?:a|an) /, '1 '),
    );
    if (split?.from && parseUnitWord(split.from)) {
      return {
        type: 'convertValue',
        value: split.value,
        ...(split.from ? { from: split.from } : {}),
        to: howMany[1],
        language: 'en',
      };
    }
  }

  // Hindi/Hinglish: "255 ko hex mein badlo", "90 minutes ko
  // ghante mein badlo", "255 को हेक्स में बदलो". The target must
  // be a known base or unit, so "tabs ko spaces mein badlo" and
  // "indentation spaces mein badlo" (file format, earlier) and
  // any other "… mein badlo" are never claimed here.
  const convertHi =
    /^(.+?) (?:ko|को) ([a-zऀ-ॿ]+) (?:mein|में) (?:badlo|convert karo|बदलो|कन्वर्ट करो)$/.exec(
      text,
    );
  if (convertHi && isKnownTarget(convertHi[2])) {
    const split = splitAmountAndSource(convertHi[1]);
    if (split) {
      return {
        type: 'convertValue',
        value: split.value,
        ...(split.from ? { from: split.from } : {}),
        to: convertHi[2],
        language: 'hi',
      };
    }
    return {
      type: 'convertValue',
      value: convertHi[1],
      to: convertHi[2],
      language: 'hi',
    };
  }

  return undefined;
}
