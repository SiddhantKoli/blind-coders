/**
 * Token-identifier voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason colourPhrase.ts exists). The
 * parser calls this after the env, colour and converter phrases,
 * so the neighbours keep their intents: "what is this number",
 * "what is this colour" and "what is this timestamp" stay with
 * the converter/colour readers, and "what is the value of
 * database_url" / "read the env values" stay claimed by the env
 * reader as refusals — this feature never becomes a way to have
 * a secret spoken. Even "read this token" is claimed here, so it
 * identifies the token instead of reading it aloud.
 *
 * English, Hinglish and Devanagari forms live here; asked in
 * Hindi/Hinglish, the answer is spoken back in Hindi
 * (language: 'hi'). Negations are refused outright — "do not
 * identify this token" identifies nothing.
 */

import type { Intent } from './parser';

const IDENTIFY_EN = new Set([
  'what is this token',
  "what's this token",
  'identify this token',
  'what kind of token is this',
  'what type of token is this',
  'what token is this',
  'decode this token',
  'read this token',
  'say this token',
  'token at cursor',
  'token at the cursor',
  'what is the token at the cursor',
  'is this token expired',
  'has this token expired',
  'when does this token expire',
  'when will this token expire',
  'what is this string',
  "what's this string",
  'identify this string',
  'what kind of string is this',
  'string at cursor',
  'string at the cursor',
  'what is this jwt',
  'decode this jwt',
  'identify this jwt',
  'is this jwt expired',
  'when does this jwt expire',
  'what is this hash',
  'identify this hash',
  'what hash is this',
  'what kind of hash is this',
  'is this a hash',
  'what is this uuid',
  'identify this uuid',
  'is this a uuid',
  'what version is this uuid',
  'decode this base64',
  'what is this base64',
  'identify this base64',
  'is this base64',
  'what is this url',
  'identify this url',
  'break down this url',
  'what are the parts of this url',
]);

const IDENTIFY_HI = new Set([
  'yeh token kya hai',
  'ye token kya hai',
  'is token ko pehchano',
  'is token ko identify karo',
  'token batao',
  'is token ko decode karo',
  'kya yeh token expire ho gaya',
  'kya ye token expire ho gaya',
  'yeh token kab expire hoga',
  'yeh string kya hai',
  'ye string kya hai',
  'is string ko pehchano',
  'is string ko identify karo',
  'yeh jwt kya hai',
  'is jwt ko decode karo',
  'kya yeh jwt expire ho gaya',
  'yeh hash kya hai',
  'ye hash kya hai',
  'is hash ko pehchano',
  'yeh uuid kya hai',
  'kya yeh uuid hai',
  'is base64 ko decode karo',
  'yeh base64 kya hai',
  'yeh url kya hai',
  'is url ko pehchano',
  'यह टोकन क्या है',
  'इस टोकन को पहचानो',
  'टोकन बताओ',
  'इस टोकन को डिकोड करो',
  'क्या यह टोकन एक्सपायर हो गया',
  'यह टोकन कब एक्सपायर होगा',
  'यह स्ट्रिंग क्या है',
  'इस स्ट्रिंग को पहचानो',
  'यह जेडब्ल्यूटी क्या है',
  'यह हैश क्या है',
  'यह यूयूआईडी क्या है',
  'क्या यह यूयूआईडी है',
  'इस बेस64 को डिकोड करो',
  'यह यूआरएल क्या है',
]);

/** Words that mark a phrase as belonging to this feature. */
const KEYWORDS =
  /\b(?:token|jwt|hash|uuid|base64|url|string)\b|टोकन|स्ट्रिंग|हैश|यूयूआईडी|बेस64|यूआरएल/;

export function parseTokenPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // Negations first: refused as unknown, never read as the command
  // they negate. Only phrases carrying a token keyword are
  // claimed, so "do not read this line" keeps its own handling.
  // "kya yeh token expire ho gaya" is a question, not a negation,
  // and is not matched here.
  if (
    KEYWORDS.test(text) &&
    (/^(?:do not|don't|dont|never)\b/.test(text) ||
      /\bmat\b/.test(text) ||
      /मत/.test(text) ||
      /\b(?:nahi|nahin) (?:batao|sunao|pehchano)\b/.test(text) ||
      /नहीं (?:बताओ|सुनाओ|पहचानो)/.test(text))
  ) {
    return { type: 'unknown', raw };
  }
  if (IDENTIFY_EN.has(text)) {
    return { type: 'identifyToken', language: 'en' };
  }
  if (IDENTIFY_HI.has(text)) {
    return { type: 'identifyToken', language: 'hi' };
  }
  return undefined;
}
