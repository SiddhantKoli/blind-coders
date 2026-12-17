/**
 * Safe env-reader voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason colourPhrase.ts exists). The
 * parser calls this before comparePhrase, so "compare env with env
 * example" is the env comparison while "compare with auth" stays a
 * file comparison.
 *
 * Everything here is about key NAMES. An ask for a value ("what is
 * the value of database_url", "read the env values") is claimed as
 * envValuesRefused so the handler can refuse out loud instead of
 * the phrase falling through to some reader that might speak a
 * secret. Neighbours keep their intents: "list keys" / "what keys
 * are here" stay JSON/YAML navigation, "what is the value of this
 * key" stays the JSON value reader, "file info" stays file format,
 * "list variables" stays the debugger. English, Hinglish and
 * Devanagari forms live here; asked in Hindi/Hinglish, the answer
 * is spoken back in Hindi (language: 'hi'). Negations are refused
 * outright — "do not list env keys" lists nothing.
 */

import type { Intent } from './parser';

const LIST_KEYS_EN = new Set([
  'what variables are in this env file',
  'what variables are in the env file',
  'what variables are in this env',
  'which variables are in this env file',
  'what env variables are there',
  'list env keys',
  'list the env keys',
  'list env variables',
  'list env vars',
  'list variables in this env file',
  'list variables in the env file',
  'what keys are in this env file',
  'what keys are in the env file',
  'list keys in this env file',
  'list keys in the env file',
  'show env keys',
  'read env keys',
  'env keys',
  'how many variables are in this env file',
  'how many env variables are there',
  'what is in this env file',
  "what's in this env file",
  'what env vars are set',
  'which env vars are set',
]);

const LIST_KEYS_HI = new Set([
  'env keys batao',
  'env file ke variables batao',
  'is env file mein kaunse variables hain',
  'is env file mein kaun se variables hain',
  'is env mein kaunse variables hain',
  'is env mein kaun se variables hain',
  'env mein kaunse variables hain',
  'is env file mein kya hai',
  'env keys बताओ',
  'इस env फाइल में कौन से variables हैं',
  'env फाइल के variables बताओ',
  'इस env में कौन से variables हैं',
  'एन्व फाइल में कौन से वेरिएबल हैं',
]);

const COMPARE_EN = new Set([
  'compare env with env example',
  'compare this env with env example',
  'compare this env with the env example',
  'compare env and env example',
  'compare with env example',
  'compare this env file with the example',
  'compare env with the example',
  'compare env example with env',
  'what is missing from this env',
  "what's missing from this env",
  'what is missing in this env',
  'which keys are missing from this env',
  'what keys are missing from this env',
]);

const COMPARE_HI = new Set([
  'env ko env example se compare karo',
  'env aur env example compare karo',
  'env example se compare karo',
  'is env mein kya missing hai',
  'env mein kaunsi keys missing hain',
  'env को env example से compare करो',
  'इस env में क्या missing है',
]);

const LIST_FILES_EN = new Set([
  'what env files are in this project',
  'which env files are in this project',
  'list env files',
  'list env files in this project',
  'what env files are there',
  'env files in this project',
  'show env files',
  'how many env files are in this project',
  'what env files does this project have',
]);

const LIST_FILES_HI = new Set([
  'project mein kaunsi env files hain',
  'is project mein kaun si env files hain',
  'is project mein kaunsi env files hain',
  'env files batao',
  'project ki env files batao',
  'इस project में कौन सी env files हैं',
  'env files बताओ',
]);

/** Words that mark a phrase as belonging to this feature. */
const KEYWORDS = /\benv\b|\benvironment file\b|एन्व|ईएनवी/;

/**
 * Asks for a value. Env context or an underscore key name is
 * required, so the JSON neighbour "what is the value of this key"
 * (and its Hindi twin) is never claimed here.
 */
const VALUE_ASK_EN =
  /^(?:what is|what's|tell me|show me|read|say) (?:the )?value of (.+)$|^(?:read|show|tell me|say|speak) (?:me )?(?:the )?(?:env )?(?:values|secrets)(?: in (?:this|the) env(?: file)?)?$|^what (?:is|are) (?:the )?(?:env )?(?:values|secrets)\b.*$|^what is (.+?) set to(?: in (?:this|the) env(?: file)?)?$|^(?:what|which) secrets are in (?:this|the) env(?: file)?$/;
const VALUE_ASK_HI =
  /^(.+?) ki value (?:batao|sunao|kya hai)$|^env(?: file)? ki values? (?:batao|sunao)$|^(.+?) की value (?:बताओ|सुनाओ|क्या है)$/;

function isValueAsk(text: string): 'en' | 'hi' | undefined {
  const en = VALUE_ASK_EN.exec(text);
  if (en) {
    const named = en[1] ?? en[2] ?? '';
    // "value of this key" is JSON navigation, not an env secret.
    if (/^(?:this|the) key$/.test(named.trim())) {
      return undefined;
    }
    if (
      KEYWORDS.test(text) ||
      named.includes('_') ||
      /\b(?:values|secrets)\b/.test(text)
    ) {
      return 'en';
    }
    return undefined;
  }
  const hi = VALUE_ASK_HI.exec(text);
  if (hi) {
    const named = (hi[1] ?? hi[2] ?? '').trim();
    if (named === 'is key' || named === 'इस key') {
      return undefined;
    }
    if (KEYWORDS.test(text) || named.includes('_')) {
      return 'hi';
    }
  }
  return undefined;
}

/** A spoken key name worth checking: short, not a placeholder. */
function cleanSpokenKey(raw: string | undefined): string | undefined {
  const key = (raw ?? '').replace(/^["']|["']$/g, '').trim();
  if (
    !key ||
    key.split(/\s+/).length > 5 ||
    ['it', 'this', 'that', 'the value', 'value', 'env', 'the env'].includes(
      key,
    )
  ) {
    return undefined;
  }
  return key;
}

/**
 * A bare "is X set" is an env ask only when X looks like an env key:
 * an underscore name, or words ending in a config-ish token ("is
 * database url set", "api key set hai kya"). "Is dark mode set"
 * matches neither and keeps whatever handling it had.
 */
const ENV_KEY_TOKENS =
  /\b(?:url|uri|key|token|secret|password|host|port|database|api|auth|aws|redis|mongo|jwt|smtp)\b/;

function looksLikeEnvKey(key: string): boolean {
  return key.includes('_') || ENV_KEY_TOKENS.test(key);
}

const CHECK_EN: Array<{ pattern: RegExp; needsEnvLikeKey?: boolean }> = [
  { pattern: /^is (.+?) set in (?:this|the) env(?: file)?$/ },
  { pattern: /^is (.+?) set in env$/ },
  { pattern: /^is (.+?) in (?:this|the) env(?: file)?$/ },
  { pattern: /^does (?:this|the) env(?: file)? have (.+)$/ },
  { pattern: /^is there (?:a |an )?(.+?) in (?:this|the) env(?: file)?$/ },
  {
    pattern: /^check if (.+?) is set in (?:this|the) env(?: file)?$/,
  },
  // Bare forms only for underscore names, which are env keys and
  // not settings: "is database_url set" yes, "is dark mode set" no.
  { pattern: /^is (.+?) set$/, needsEnvLikeKey: true },
  { pattern: /^check if (.+?) is set$/, needsEnvLikeKey: true },
];

const CHECK_HI: Array<{ pattern: RegExp; needsEnvLikeKey?: boolean }> = [
  { pattern: /^kya (.+?) set hai is env(?: file)? mein$/ },
  { pattern: /^env(?: file)? mein (.+?) hai kya$/ },
  { pattern: /^is env(?: file)? mein (.+?) hai kya$/ },
  { pattern: /^क्या (.+?) (?:set|सेट) है$/ },
  { pattern: /^env में (.+?) है क्या$/ },
  { pattern: /^kya (.+?) set hai$/, needsEnvLikeKey: true },
  { pattern: /^(.+?) set hai kya$/, needsEnvLikeKey: true },
  { pattern: /^(.+?) set hai ya nahi$/, needsEnvLikeKey: true },
  { pattern: /^(.+?) (?:set|सेट) है क्या$/, needsEnvLikeKey: true },
];

export function parseEnvPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // Negations first: refused as unknown, never read as the command
  // they negate. Only env phrases are claimed, so "do not list
  // variables" keeps its debugger handling. "set hai ya nahi" is a
  // question, not a negation, and is not matched here.
  if (
    KEYWORDS.test(text) &&
    (/^(?:do not|don't|dont|never)\b/.test(text) ||
      /\bmat\b/.test(text) ||
      /मत/.test(text) ||
      /\b(?:nahi|nahin) (?:batao|sunao)\b/.test(text) ||
      /नहीं (?:बताओ|सुनाओ)/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  const valueAsk = isValueAsk(text);
  if (valueAsk) {
    return { type: 'envValuesRefused', language: valueAsk };
  }

  if (LIST_KEYS_EN.has(text)) {
    return { type: 'listEnvKeys', language: 'en' };
  }
  if (LIST_KEYS_HI.has(text)) {
    return { type: 'listEnvKeys', language: 'hi' };
  }
  if (COMPARE_EN.has(text)) {
    return { type: 'compareEnvExample', language: 'en' };
  }
  if (COMPARE_HI.has(text)) {
    return { type: 'compareEnvExample', language: 'hi' };
  }
  if (LIST_FILES_EN.has(text)) {
    return { type: 'listEnvFiles', language: 'en' };
  }
  if (LIST_FILES_HI.has(text)) {
    return { type: 'listEnvFiles', language: 'hi' };
  }

  for (const { pattern, needsEnvLikeKey } of CHECK_EN) {
    const match = pattern.exec(text);
    if (match) {
      const key = cleanSpokenKey(match[1]);
      if (key && (!needsEnvLikeKey || looksLikeEnvKey(key))) {
        return { type: 'checkEnvKey', key, language: 'en' };
      }
      return undefined;
    }
  }
  for (const { pattern, needsEnvLikeKey } of CHECK_HI) {
    const match = pattern.exec(text);
    if (match) {
      const key = cleanSpokenKey(match[1]);
      if (key && (!needsEnvLikeKey || looksLikeEnvKey(key))) {
        return { type: 'checkEnvKey', key, language: 'hi' };
      }
      return undefined;
    }
  }
  return undefined;
}
