/**
 * Gitignore checker voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason coveragePhrase.ts exists). The
 * parser calls this right after coverage, before the env reader,
 * so "is .env ignored" is an ignore check while "list env files"
 * and "is database_url set" stay with env, and "git status" /
 * "what changed" stay with git.
 *
 * Every phrase carries "ignored", "gitignore", "be committed" or
 * "secret … tracked", so neighbours keep their intents. Negations
 * are refused outright; "ignored hai ya nahi" (or not?) is a
 * question, not a negation, and is answered. Hindi/Hinglish asks
 * are answered in Hindi.
 */

import type { Intent } from './parser';
import { isThisFileTarget, normalizeSpokenTarget } from './gitignorePure';

const KEYWORD =
  /\bignored\b|\bgit ?ignore\b|\bignore patterns?\b|\bbe committed\b|\bget committed\b|\bcommit hoga\b|इग्नोर|गिटइग्नोर|\bsecret(?:s| file| files)? (?:tracked|committed)\b|\btracked secrets?\b/;

const SUMMARY_EN = new Set([
  'what does gitignore cover',
  'what does the gitignore cover',
  'what does our gitignore cover',
  'what does gitignore ignore',
  'what does the gitignore ignore',
  'what files does gitignore ignore',
  'what is in gitignore',
  "what's in gitignore",
  'what is in the gitignore',
  "what's in the gitignore",
  'list ignore patterns',
  'list gitignore patterns',
  'list the ignore patterns',
  'what ignore patterns are there',
  'read gitignore',
  'read the gitignore',
  'show gitignore',
  'show the gitignore',
  'gitignore summary',
  'check gitignore',
  'check the gitignore',
]);

const SUMMARY_HI = new Set([
  'gitignore mein kya hai',
  'gitignore me kya hai',
  'gitignore kya cover karta hai',
  'gitignore kya ignore karta hai',
  'ignore patterns batao',
  'gitignore patterns batao',
  'gitignore padho',
  'gitignore batao',
  'गिटइग्नोर में क्या है',
  'गिटइग्नोर बताओ',
]);

const TRACKED_SECRETS_EN = new Set([
  'is anything secret tracked',
  'is any secret tracked',
  'are any secrets tracked',
  'are secrets tracked',
  'is a secret file tracked',
  'are secret files tracked',
  'any secret files tracked',
  'check tracked secrets',
  'check for tracked secrets',
  'is anything secret committed',
  'are any secrets committed',
  'are secret files committed',
  'are any env files tracked',
  'check if any secrets are tracked',
]);

const TRACKED_SECRETS_HI = new Set([
  'kya koi secret tracked hai',
  'koi secret tracked hai kya',
  'koi secret file tracked hai kya',
  'secrets tracked hain kya',
  'kya secrets tracked hain',
  'kya koi secret commit hua hai',
  'tracked secrets batao',
  'tracked secrets check karo',
  'क्या कोई secret tracked है',
  'कोई secret tracked है क्या',
]);

const CHECK_EN: RegExp[] = [
  /^is (.+?) (?:ignored|gitignored)(?: by git| in gitignore| in the gitignore| in this project)?$/,
  /^check if (.+?) is (?:ignored|gitignored)$/,
  /^tell me if (.+?) is (?:ignored|gitignored)$/,
  /^is (.+?) in (?:the )?gitignore$/,
  /^is (.+?) covered by (?:the )?gitignore$/,
  /^does gitignore cover (.+)$/,
  /^would (.+?) (?:be|get) committed$/,
  /^will (.+?) be committed$/,
  /^can (.+?) be committed$/,
  /^check (.+?) against gitignore$/,
];

const CHECK_HI: RegExp[] = [
  /^kya (.+?) ignored hai(?: ya nahi)?$/,
  /^(.+?) ignored hai kya$/,
  /^kya (.+?) gitignore mein hai$/,
  /^(.+?) gitignore mein hai kya$/,
  /^kya (.+?) commit hoga(?: ya nahi)?$/,
  /^(.+?) commit hoga kya$/,
  /^kya (.+?) commit ho jayega$/,
  /^क्या (.+?) (?:ignored|इग्नोर) है$/,
];

function checkIntent(
  captured: string,
  language: 'en' | 'hi',
  raw: string,
): Intent {
  const name = captured.trim();
  if (isThisFileTarget(name)) {
    return { type: 'gitignoreCheck', language };
  }
  if (name.split(/\s+/).length > 6) {
    return { type: 'unknown', raw };
  }
  const target = normalizeSpokenTarget(name);
  if (!target) {
    return { type: 'unknown', raw };
  }
  return { type: 'gitignoreCheck', target, language };
}

export function parseGitignorePhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all spellings: refused as unknown, never
  // read as the command they negate. "… hai ya nahi" is a question
  // (or not?) and deliberately does not match here.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\b(?:gitignore|ignored|secrets?) (?:mat|nahi|nahin) (?:batao|bolo|padho|check karo)\b/.test(
      text,
    ) ||
    /^(?:mat|nahi|nahin)\b.*\b(?:ignored|gitignore)\b/.test(text) ||
    (/गिटइग्नोर|इग्नोर/.test(text) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (TRACKED_SECRETS_EN.has(text)) {
    return { type: 'gitignoreTrackedSecrets', language: 'en' };
  }
  if (TRACKED_SECRETS_HI.has(text)) {
    return { type: 'gitignoreTrackedSecrets', language: 'hi' };
  }
  if (SUMMARY_EN.has(text)) {
    return { type: 'gitignoreSummary', language: 'en' };
  }
  if (SUMMARY_HI.has(text)) {
    return { type: 'gitignoreSummary', language: 'hi' };
  }
  for (const pattern of CHECK_HI) {
    const match = pattern.exec(text);
    if (match) {
      return checkIntent(match[1], 'hi', raw);
    }
  }
  for (const pattern of CHECK_EN) {
    const match = pattern.exec(text);
    if (match) {
      return checkIntent(match[1], 'en', raw);
    }
  }
  return undefined;
}
