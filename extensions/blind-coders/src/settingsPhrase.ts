/**
 * Settings voice phrases — pure TypeScript, no VS Code dependency.
 * Kept out of parser.ts's parseVoiceCommand body: that function
 * is at TypeScript's control-flow-analysis size limit (TS2563),
 * and growing it inline cascades implicit-any errors across the
 * extension (the same reason taskPhrase.ts exists). The parser
 * calls this helper at the same point the phrases used to sit
 * inline, so precedence against neighbouring commands is
 * unchanged.
 */

import { parseNumber } from './parserHelpers';
import type { Intent } from './parser';

export function parseSettingsPhrase(text: string, raw: string): Intent | undefined {
  // --- Settings by voice ---------------------------------------------------
  // Verbosity, speech rate, theme, absolute font size, Hindi/English
  // language, and reading the current settings back. Exact phrases and
  // anchored number forms only, so dictation ("type set font size to
  // 18") and code generation never land here. Hindi exact phrases are
  // in the tables above; the parameterized Hindi number forms
  // ("फ़ॉन्ट साइज़ अठारह करो", "font size atharah karo") are here.
  if (
    text === 'read my settings' ||
    text === 'read current settings' ||
    text === 'read the current settings' ||
    text === 'what are my settings' ||
    text === 'what are the current settings' ||
    text === 'current settings' ||
    text === 'my settings' ||
    text === 'settings'
  ) {
    return { type: 'readSettings' };
  }
  if (
    text === 'verbosity brief' ||
    text === 'set verbosity to brief' ||
    text === 'set verbosity brief' ||
    text === 'brief verbosity' ||
    text === 'be brief' ||
    text === 'talk less' ||
    text === 'shorter confirmations' ||
    text === 'short confirmations'
  ) {
    return { type: 'setVerbosity', verbosity: 'brief' };
  }
  if (
    text === 'verbosity normal' ||
    text === 'set verbosity to normal' ||
    text === 'set verbosity normal' ||
    text === 'normal verbosity' ||
    text === 'talk normally' ||
    text === 'normal confirmations'
  ) {
    return { type: 'setVerbosity', verbosity: 'normal' };
  }
  if (
    text === 'speak faster' ||
    text === 'talk faster' ||
    text === 'faster speech' ||
    text === 'increase speech rate' ||
    text === 'speech rate faster'
  ) {
    return { type: 'speechRateFaster' };
  }
  if (
    text === 'speak slower' ||
    text === 'talk slower' ||
    text === 'slower speech' ||
    text === 'decrease speech rate' ||
    text === 'speech rate slower'
  ) {
    return { type: 'speechRateSlower' };
  }
  const speechRateMatch =
    text.match(/^(?:बोलने की गति|आवाज़ की गति|आवाज की गति) (.+?) करो$/) ||
    text.match(/^(?:bolne ki gati|awaaz ki gati|speech rate) (.+?) karo$/) ||
    text.match(
      /^(?:set )?(?:speech|speaking|voice) rate (?:to )?(.+?)(?: words per minute| wpm)?$/,
    );
  if (speechRateMatch) {
    const rate = parseNumber(speechRateMatch[1].trim());
    if (rate !== undefined && rate >= 1) {
      return { type: 'setSpeechRate', rate };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'dark theme' ||
    text === 'switch to dark theme' ||
    text === 'use dark theme' ||
    text === 'use dark mode' ||
    text === 'dark mode'
  ) {
    return { type: 'setTheme', theme: 'dark' };
  }
  if (
    text === 'light theme' ||
    text === 'switch to light theme' ||
    text === 'use light theme' ||
    text === 'use light mode' ||
    text === 'light mode'
  ) {
    return { type: 'setTheme', theme: 'light' };
  }
  if (
    text === 'high contrast theme' ||
    text === 'switch to high contrast theme' ||
    text === 'use high contrast theme'
  ) {
    return { type: 'setTheme', theme: 'highContrast' };
  }
  if (
    text === 'large text on' ||
    text === 'turn on large text' ||
    text === 'use large text' ||
    text === 'big text on' ||
    text === 'बड़ा टेक्स्ट चालू करो' ||
    text === 'bada text chalu karo' ||
    text === 'bada text karo'
  ) {
    return { type: 'setLargeText', on: true };
  }
  if (
    text === 'large text off' ||
    text === 'turn off large text' ||
    text === 'big text off' ||
    text === 'बड़ा टेक्स्ट बंद करो' ||
    text === 'bada text band karo'
  ) {
    return { type: 'setLargeText', on: false };
  }
  const fontSizeMatch =
    text.match(/^(?:फ़ॉन्ट साइज़|फॉन्ट साइज़|फ़ॉन्ट आकार|टेक्स्ट साइज़) (.+?) करो$/) ||
    text.match(/^(?:font size|text size) (.+?) karo$/) ||
    text.match(/^(?:set )?(?:font|text) size (?:to )?(.+)$/);
  if (fontSizeMatch) {
    const size = parseNumber(fontSizeMatch[1].trim());
    if (size !== undefined && size >= 1) {
      return { type: 'setFontSize', size };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'set language to hindi' ||
    text === 'switch language to hindi' ||
    text === 'language hindi' ||
    text === 'speak hindi' ||
    text === 'hindi language'
  ) {
    return { type: 'setLanguage', language: 'hi' };
  }
  if (
    text === 'set language to english' ||
    text === 'switch language to english' ||
    text === 'language english' ||
    text === 'speak english' ||
    text === 'english language'
  ) {
    return { type: 'setLanguage', language: 'en' };
  }
  return undefined;
}
