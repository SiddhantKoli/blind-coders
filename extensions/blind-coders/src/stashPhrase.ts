/**
 * Git stash voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason blamePhrase.ts exists). The
 * parser calls this early, right after the coverage phrases and
 * well before the generic git phrases, so a stash ask is never a
 * commit message or a branch name.
 *
 * Every phrase must carry "stash"/"stashes"/"स्टैश", so the
 * neighbours keep their intents: "git status", "last commits"
 * and "list branches" never reach here, and "help with stash"
 * is help (handled before this in the parser). Mutation asks
 * (apply/pop/drop/clear/create) are claimed only to be refused
 * aloud — they must never fall through to a command that might
 * act on them. Negations match nothing and are refused as
 * unknown. Hindi/Hinglish asks are answered in Hinglish
 * (language: 'hi').
 */

import { parseNumber } from './parserHelpers';
import type { Intent } from './parser';
import type { StashLanguage, StashMutation } from './stashPure';

const KEYWORD = /\bstash(?:es|ed)?\b|स्टैश/;

const LIST_EN = new Set([
  'list stashes',
  'show stashes',
  'stash list',
  'list stash',
  'show stash',
  'read stashes',
  'read my stashes',
  'list my stashes',
  'show my stashes',
  'my stashes',
  'what is stashed',
  "what's stashed",
  'what stashes do i have',
  'which stashes are there',
  'what stashes are there',
  'git stash list',
]);

const COUNT_EN = new Set([
  'how many stashes',
  'how many stashes do i have',
  'how many stashes are there',
  'stash count',
  'count stashes',
  'count my stashes',
  'number of stashes',
]);

const LIST_HI = new Set([
  'stash batao',
  'stashes batao',
  'stash ki soochi',
  'stash ki list',
  'stash dikhao',
  'stashes dikhao',
  'kya stash hai',
  'mere stash batao',
  'mere stashes batao',
  'kaun kaun se stash hain',
  'स्टैश बताओ',
  'स्टैश की सूची',
  'स्टैश दिखाओ',
  'क्या स्टैश है',
  'मेरे स्टैश बताओ',
]);

const COUNT_HI = new Set([
  'kitne stash hain',
  'kitne stashes hain',
  'stash kitne hain',
  'mere kitne stash hain',
  'कितने स्टैश हैं',
  'स्टैश कितने हैं',
]);

/** "show stash 0" / "what is in stash one" / "stash 0 mein kya hai". */
const SHOW_PATTERNS: { re: RegExp; language: StashLanguage }[] = [
  {
    re: /^(?:what(?:'s| is) in|what files are in|which files are in|files in|show(?: me)?|read|describe|open) (?:the )?stash (?:number )?(.+)$/,
    language: 'en',
  },
  { re: /^stash (?:number )?(.+?) (?:details|contents)$/, language: 'en' },
  {
    re: /^stash (.+?) (?:mein|me) (?:kya hai|kaunsi files hain|kaun si files hain)$/,
    language: 'hi',
  },
  { re: /^stash (.+?) (?:dikhao|batao)$/, language: 'hi' },
  {
    re: /^स्टैश (.+?) में (?:क्या है|कौनसी फ़ाइलें हैं|कौन सी फाइलें हैं)$/,
    language: 'hi',
  },
  { re: /^स्टैश (.+?) (?:दिखाओ|बताओ)$/, language: 'hi' },
];

const LATEST_EN = new Set([
  'show the latest stash',
  'show latest stash',
  'what is in the latest stash',
  "what's in the latest stash",
  'read the latest stash',
  'latest stash',
]);

const LATEST_HI = new Set([
  'sabse naya stash batao',
  'sabse naye stash mein kya hai',
  'सबसे नया स्टैश बताओ',
  'सबसे नए स्टैश में क्या है',
]);

/**
 * Mutation asks, claimed only to refuse them. Anchored and
 * stash-carrying, so "apply this fix", "pop the last change"
 * (diff review) and "create a pull request" are untouched.
 */
const MUTATION_PATTERNS: {
  re: RegExp;
  action: StashMutation;
  language: StashLanguage;
}[] = [
  {
    re: /^(?:git )?stash (apply|pop|drop|clear)(?: stash)?(?: \d+)?$/,
    action: 'apply', // replaced by the captured verb below
    language: 'en',
  },
  {
    re: /^(apply|pop|drop|delete|remove) (?:the |my )?stash(?: \d+)?$/,
    action: 'apply',
    language: 'en',
  },
  { re: /^clear (?:all )?(?:the )?stashes$/, action: 'clear', language: 'en' },
  {
    re: /^(?:create|make|save) (?:a |the )?stash$/,
    action: 'create',
    language: 'en',
  },
  {
    re: /^stash (?:my |the |these |this )?(?:changes|change|work|files)$/,
    action: 'create',
    language: 'en',
  },
  { re: /^git stash(?: push)?(?: .*)?$/, action: 'create', language: 'en' },
  {
    re: /^stash (apply|pop|drop) karo(?: \d+)?$/,
    action: 'apply',
    language: 'hi',
  },
  {
    re: /^stash (?:lagao|hatao|mitao|saaf karo)$/,
    action: 'apply',
    language: 'hi',
  },
  { re: /^(?:changes|change) stash karo$/, action: 'create', language: 'hi' },
  { re: /^stash banao$/, action: 'create', language: 'hi' },
  {
    re: /^स्टैश (?:अप्लाई|पॉप|ड्रॉप) करो(?: \d+)?$/,
    action: 'apply',
    language: 'hi',
  },
  { re: /^स्टैश (?:लगाओ|हटाओ|मिटाओ)$/, action: 'apply', language: 'hi' },
  { re: /^स्टैश बनाओ$/, action: 'create', language: 'hi' },
];

function mutationAction(
  captured: string | undefined,
  fallback: StashMutation,
  text: string,
): StashMutation {
  if (captured === 'apply' || captured === 'pop' || captured === 'drop') {
    return captured;
  }
  if (captured === 'clear' || captured === 'delete' || captured === 'remove') {
    return captured === 'clear' ? 'clear' : 'drop';
  }
  if (/hatao|mitao|हटाओ|मिटाओ/.test(text)) {
    return 'drop';
  }
  if (/saaf karo/.test(text)) {
    return 'clear';
  }
  if (/lagao|लगाओ/.test(text)) {
    return 'apply';
  }
  if (/अप्लाई/.test(text)) {
    return 'apply';
  }
  if (/पॉप/.test(text)) {
    return 'pop';
  }
  if (/ड्रॉप/.test(text)) {
    return 'drop';
  }
  return fallback;
}

export function parseStashPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  // Negations first, in all spellings: refused as unknown, never
  // read as the command they negate ("do not list stashes",
  // "stash mat batao", "स्टैश मत दिखाओ").
  if (
    /^(?:do not|don't|dont|never|nahi|nahin|mat)\b/.test(text) ||
    /\bstash(?:es)? (?:mat|nahi|nahin)\b/.test(text) ||
    (text.includes('स्टैश') && text.includes('मत'))
  ) {
    return { type: 'unknown', raw };
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }

  if (LIST_EN.has(text)) {
    return { type: 'gitStashList' };
  }
  if (COUNT_EN.has(text)) {
    return { type: 'gitStashList', countOnly: true };
  }
  if (LIST_HI.has(text)) {
    return { type: 'gitStashList', language: 'hi' };
  }
  if (COUNT_HI.has(text)) {
    return { type: 'gitStashList', language: 'hi', countOnly: true };
  }
  if (LATEST_EN.has(text)) {
    return { type: 'gitStashShow', index: 0 };
  }
  if (LATEST_HI.has(text)) {
    return { type: 'gitStashShow', index: 0, language: 'hi' };
  }

  for (const { re, language } of SHOW_PATTERNS) {
    const match = re.exec(text);
    if (match) {
      const index = parseNumber(match[1].trim());
      if (index === undefined || index < 0) {
        // "show stash abc": anchored on stash, so refuse it here
        // rather than letting another command guess at it.
        return { type: 'unknown', raw };
      }
      return language === 'hi'
        ? { type: 'gitStashShow', index, language: 'hi' }
        : { type: 'gitStashShow', index };
    }
  }

  for (const { re, action, language } of MUTATION_PATTERNS) {
    const match = re.exec(text);
    if (match) {
      const resolved = mutationAction(match[1], action, text);
      return language === 'hi'
        ? { type: 'gitStashRefused', action: resolved, language: 'hi' }
        : { type: 'gitStashRefused', action: resolved };
    }
  }
  return undefined;
}
