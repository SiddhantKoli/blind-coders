/**
 * Makefile reader voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason manifestPhrase.ts exists).
 * The parser calls this beside the manifest phrases, before
 * the Hindi tables, task phrases and the AI explain phrases.
 *
 * Every phrase names the makefile or a target, so neighbours
 * keep their intents: "run the build task" and "list tasks"
 * stay the task reader, "explain this file" stays the file
 * summary, "what does this function do" stays the function
 * explainer, and "explain this makefile with ai" is left for
 * the AI phrases. Negations are refused outright. Asked in
 * Hindi or Hinglish, the answer is spoken back in Hindi.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this makefile',
  'explain the makefile',
  'explain makefile',
  'describe this makefile',
  'describe the makefile',
  'read this makefile',
  'read the makefile',
  'what is in this makefile',
  'what does this makefile do',
  'what is this makefile',
]);

const LIST_EN = new Set([
  'what targets does this makefile have',
  'what targets are in this makefile',
  'what are the makefile targets',
  'list makefile targets',
  'list the makefile targets',
  'list targets in this makefile',
  'list the targets in this makefile',
  'show makefile targets',
  'show the makefile targets',
  'makefile targets',
]);

const EXPLAIN_HI = new Set([
  'makefile samjhao',
  'yeh makefile samjhao',
  'ye makefile samjhao',
  'is makefile ko samjhao',
  'makefile batao',
  'makefile samjha do',
  'यह makefile समझाओ',
  'makefile समझाओ',
  'मेकफाइल समझाओ',
  'यह मेकफाइल समझाओ',
  'मेकफाइल बताओ',
]);

const LIST_HI = new Set([
  'makefile ke targets batao',
  'makefile targets batao',
  'is makefile ke targets batao',
  'makefile mein kaun se targets hain',
  'makefile ke target batao',
  'मेकफाइल के टारगेट बताओ',
  'makefile के targets बताओ',
  'इस makefile के targets बताओ',
  'मेकफाइल के targets बताओ',
]);

/** A makefile or a target is named at all. */
const KEYWORD = /\bmakefile\b|\btargets?\b|मेकफाइल|टारगेट/;

/** Target names as spoken: one token, make's usual characters. */
const TARGET_NAME = '([a-z0-9][a-z0-9._%/-]*)';

const TARGET_EN: RegExp[] = [
  new RegExp(`^what does the ${TARGET_NAME} target do$`),
  new RegExp(`^what does target ${TARGET_NAME} do$`),
  new RegExp(`^what does the ${TARGET_NAME} makefile target do$`),
  new RegExp(`^explain the ${TARGET_NAME} target$`),
  new RegExp(`^explain target ${TARGET_NAME}$`),
  new RegExp(`^describe the ${TARGET_NAME} target$`),
];

const TARGET_HI: RegExp[] = [
  new RegExp(`^${TARGET_NAME} target kya karta hai$`),
  new RegExp(`^${TARGET_NAME} target samjhao$`),
  new RegExp(`^target ${TARGET_NAME} kya karta hai$`),
  new RegExp(`^target ${TARGET_NAME} samjhao$`),
  new RegExp(`^${TARGET_NAME} टारगेट क्या करता है$`),
  new RegExp(`^${TARGET_NAME} टारगेट समझाओ$`),
  new RegExp(`^टारगेट ${TARGET_NAME} समझाओ$`),
  new RegExp(`^makefile ka ${TARGET_NAME} target samjhao$`),
  new RegExp(`^makefile ke ${TARGET_NAME} target ko samjhao$`),
];

export function parseMakefilePhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as
  // unknown, never read as the command they negate.
  if (
    /^(?:do not|don't|dont|never|nahi|nahin|mat)\b/.test(text) ||
    /\b(?:makefile|targets?)(?: ke| ka| ko)? (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\b[a-z0-9._%/-]+ target (?:mat|nahi|nahin) (?:samjhao|batao)\b/.test(
      text,
    ) ||
    ((/makefile/.test(text) || /मेकफाइल/.test(text) || /टारगेट/.test(text)) &&
      /मत/.test(text))
  ) {
    // Only refuse when the negation is aimed at this reader;
    // a negated neighbour ("do not run the build task") has no
    // makefile/target keyword pairing above and falls through.
    if (
      /\bmakefile\b|मेकफाइल|टारगेट|\btargets?\b/.test(text) &&
      (/^(?:do not|don't|dont|never)\b.*\b(?:makefile|target)\b/.test(text) ||
        /\b(?:mat|nahi|nahin)\b/.test(text) ||
        /मत/.test(text))
    ) {
      return { type: 'unknown', raw };
    }
    return undefined;
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainMakefile', language: 'en' };
  }
  if (LIST_EN.has(text)) {
    return { type: 'listMakefileTargets', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainMakefile', language: 'hi' };
  }
  if (LIST_HI.has(text)) {
    return { type: 'listMakefileTargets', language: 'hi' };
  }
  for (const pattern of TARGET_EN) {
    const match = pattern.exec(text);
    if (match) {
      return {
        type: 'explainMakefileTarget',
        target: match[1],
        language: 'en',
      };
    }
  }
  for (const pattern of TARGET_HI) {
    const match = pattern.exec(text);
    if (match) {
      return {
        type: 'explainMakefileTarget',
        target: match[1],
        language: 'hi',
      };
    }
  }
  return undefined;
}
