/**
 * CMake reader voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason makefilePhrase.ts exists).
 * The parser calls this beside the makefile phrases, before
 * the ask-codebase catch-all, the Hindi tables, task phrases
 * and the AI explain phrases.
 *
 * Every phrase names cmake / cmakelists, or a target plus
 * linking, so neighbours keep their intents: "what targets
 * does this makefile have" and "what does the build target
 * do" stay the makefile reader, "list tasks" stays the task
 * reader, "explain this file" stays the file summary, and
 * "explain this cmake with ai" is left for the AI phrases.
 * Negations are refused outright. Asked in Hindi or
 * Hinglish, the answer is spoken back in Hindi.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this cmake',
  'explain the cmake',
  'explain cmake',
  'explain this cmakelists',
  'explain the cmakelists',
  'explain cmakelists',
  'explain this cmake file',
  'explain this cmakelists file',
  'explain this cmakelists txt',
  'describe this cmake',
  'describe the cmake',
  'describe this cmakelists',
  'read this cmake',
  'read the cmake',
  'read this cmakelists',
  'what is in this cmake',
  'what is in this cmakelists',
  'what does this cmake do',
  'what is this cmake',
]);

const LIST_EN = new Set([
  'what targets does this cmake have',
  'what targets are in this cmake',
  'what targets does this cmakelists have',
  'what are the cmake targets',
  'list cmake targets',
  'list the cmake targets',
  'list targets in this cmake',
  'list the targets in this cmake',
  'show cmake targets',
  'show the cmake targets',
  'cmake targets',
]);

const EXPLAIN_HI = new Set([
  'cmake samjhao',
  'yeh cmake samjhao',
  'ye cmake samjhao',
  'is cmake ko samjhao',
  'cmakelists samjhao',
  'yeh cmakelists samjhao',
  'cmake batao',
  'cmake samjha do',
  'यह cmake समझाओ',
  'यह cmakelists समझाओ',
  'cmake समझाओ',
  'cmakelists समझाओ',
  'सीमेक समझाओ',
  'यह सीमेक समझाओ',
  'सीमेक बताओ',
]);

const LIST_HI = new Set([
  'cmake ke targets batao',
  'cmake targets batao',
  'is cmake ke targets batao',
  'cmake mein kaun se targets hain',
  'cmake ke target batao',
  'cmake के targets बताओ',
  'इस cmake के targets बताओ',
  'सीमेक के टारगेट बताओ',
  'cmake के टारगेट बताओ',
]);

/** CMake, or a target plus linking, is named at all. */
const KEYWORD =
  /\bcmake\b|\bcmakelists\b|सीमेक|\btargets?\b.*\b(?:link|links|libraries)\b|\blibraries\b.*\btargets?\b/;

/** Target names as spoken: one token, CMake's usual characters. */
const TARGET_NAME = '([a-z0-9][a-z0-9._%/-]*)';

const TARGET_EN: RegExp[] = [
  new RegExp(`^what does the ${TARGET_NAME} target link$`),
  new RegExp(`^what does the ${TARGET_NAME} target link against$`),
  new RegExp(`^what does target ${TARGET_NAME} link$`),
  new RegExp(`^what does the ${TARGET_NAME} cmake target link$`),
  new RegExp(`^what libraries does the ${TARGET_NAME} target use$`),
  new RegExp(`^what libraries does the ${TARGET_NAME} target link$`),
  new RegExp(`^what libraries does target ${TARGET_NAME} use$`),
  new RegExp(`^what does the ${TARGET_NAME} target link to$`),
];

const TARGET_HI: RegExp[] = [
  new RegExp(`^${TARGET_NAME} target kya link karta hai$`),
  new RegExp(`^${TARGET_NAME} target ki libraries batao$`),
  new RegExp(`^${TARGET_NAME} target kaun si libraries use karta hai$`),
  new RegExp(`^cmake ka ${TARGET_NAME} target kya link karta hai$`),
  new RegExp(`^${TARGET_NAME} टारगेट क्या link करता है$`),
  new RegExp(`^${TARGET_NAME} target की libraries बताओ$`),
];

export function parseCMakePhrase(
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
  // unknown, never read as the command they negate. Only
  // refuse when the negation is aimed at this reader; a
  // negated neighbour falls through untouched.
  if (
    (/^(?:do not|don't|dont|never)\b/.test(text) &&
      /\b(?:cmake|cmakelists|target|libraries)\b/.test(text)) ||
    /\b(?:cmake|cmakelists)(?: ke| ka| ko)? (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\b[a-z0-9._%/-]+ target (?:ki libraries )?(?:mat|nahi|nahin) (?:samjhao|batao)\b/.test(
      text,
    ) ||
    ((/cmake|cmakelists|सीमेक/.test(text)) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainCMake', language: 'en' };
  }
  if (LIST_EN.has(text)) {
    return { type: 'listCMakeTargets', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainCMake', language: 'hi' };
  }
  if (LIST_HI.has(text)) {
    return { type: 'listCMakeTargets', language: 'hi' };
  }
  for (const pattern of TARGET_EN) {
    const match = pattern.exec(text);
    if (match) {
      return { type: 'cmakeTargetLinks', target: match[1], language: 'en' };
    }
  }
  for (const pattern of TARGET_HI) {
    const match = pattern.exec(text);
    if (match) {
      return { type: 'cmakeTargetLinks', target: match[1], language: 'hi' };
    }
  }
  return undefined;
}
