/**
 * Bazel reader voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason cmakePhrase.ts exists).
 * The parser calls this beside the cmake phrases, before
 * the ask-codebase catch-all, the Hindi tables, task phrases
 * and the AI explain phrases.
 *
 * Every phrase names bazel / starlark, or a target plus
 * depending, so neighbours keep their intents: "what
 * targets does this makefile have" and "what does the
 * build target do" stay the makefile reader, "what does
 * the app target link" stays the cmake reader, "explain
 * this gradle build" stays the gradle reader, "list tasks"
 * stays the task reader, "explain this file" stays the
 * file summary, and "explain this bazel build with ai" is
 * left for the AI phrases. Negations are refused outright.
 * Asked in Hindi or Hinglish, the answer is spoken back
 * in Hindi.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this bazel build',
  'explain the bazel build',
  'explain bazel build',
  'explain this bazel',
  'explain the bazel',
  'explain bazel',
  'explain this bazel file',
  'explain this build bazel',
  'explain this module bazel',
  'explain this starlark',
  'explain starlark',
  'describe this bazel build',
  'describe the bazel build',
  'describe this bazel',
  'read this bazel build',
  'read the bazel build',
  'read this bazel',
  'what is in this bazel build',
  'what is in this bazel file',
  'what does this bazel build do',
  'what is this bazel build',
]);

const LIST_EN = new Set([
  'what targets does this bazel file have',
  'what targets does this bazel build have',
  'what targets are in this bazel file',
  'what targets does this bazel have',
  'what are the bazel targets',
  'list bazel targets',
  'list the bazel targets',
  'list targets in this bazel file',
  'list the targets in this bazel file',
  'show bazel targets',
  'show the bazel targets',
  'bazel targets',
]);

const EXPLAIN_HI = new Set([
  'bazel build samjhao',
  'bazel samjhao',
  'yeh bazel samjhao',
  'ye bazel samjhao',
  'is bazel ko samjhao',
  'bazel batao',
  'bazel build batao',
  'bazel samjha do',
  'starlark samjhao',
  'यह bazel समझाओ',
  'यह bazel build समझाओ',
  'bazel समझाओ',
  'bazel build समझाओ',
  'बेज़ल समझाओ',
  'यह बेज़ल समझाओ',
  'बेज़ल बताओ',
]);

const LIST_HI = new Set([
  'bazel targets batao',
  'bazel ke targets batao',
  'is bazel ke targets batao',
  'bazel mein kaun se targets hain',
  'bazel ke target batao',
  'bazel के targets बताओ',
  'इस bazel के targets बताओ',
  'बेज़ल के टारगेट बताओ',
  'bazel के टारगेट बताओ',
]);

/** Bazel/starlark, or a target plus depending, is named at all. */
const KEYWORD =
  /\bbazel\b|\bstarlark\b|बेज़ल|\btargets?\b.*\bdepend|\bdepend.*\btargets?\b/;

/** Target names as spoken: one token, Bazel's usual characters. */
const TARGET_NAME = '([a-z0-9][a-z0-9._%/-]*)';

const TARGET_EN: RegExp[] = [
  new RegExp(`^what does the ${TARGET_NAME} target depend on$`),
  new RegExp(`^what does target ${TARGET_NAME} depend on$`),
  new RegExp(`^what does the ${TARGET_NAME} bazel target depend on$`),
  new RegExp(`^what are the dependencies of the ${TARGET_NAME} target$`),
  new RegExp(`^what are the deps of the ${TARGET_NAME} target$`),
  new RegExp(`^what dependencies does the ${TARGET_NAME} target have$`),
  new RegExp(`^what deps does the ${TARGET_NAME} target have$`),
];

const TARGET_HI: RegExp[] = [
  new RegExp(`^${TARGET_NAME} target ki dependencies batao$`),
  new RegExp(`^${TARGET_NAME} target ke deps batao$`),
  new RegExp(`^${TARGET_NAME} target kis par depend karta hai$`),
  new RegExp(`^bazel ka ${TARGET_NAME} target ki dependencies batao$`),
  new RegExp(`^${TARGET_NAME} टारगेट की dependencies बताओ$`),
  new RegExp(`^${TARGET_NAME} target की dependencies बताओ$`),
];

export function parseBazelPhrase(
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
      /\b(?:bazel|starlark|target|dependencies|deps)\b/.test(text)) ||
    /\b(?:bazel|starlark)(?: build)?(?: ke| ka| ko)? (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\bbazel (?:targets|target) (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\b[a-z0-9._%/-]+ target (?:ki dependencies |ke deps )?(?:mat|nahi|nahin) (?:samjhao|batao)\b/.test(
      text,
    ) ||
    ((/bazel|starlark|बेज़ल/.test(text)) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainBazel', language: 'en' };
  }
  if (LIST_EN.has(text)) {
    return { type: 'listBazelTargets', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainBazel', language: 'hi' };
  }
  if (LIST_HI.has(text)) {
    return { type: 'listBazelTargets', language: 'hi' };
  }
  for (const pattern of TARGET_EN) {
    const match = pattern.exec(text);
    if (match) {
      return { type: 'bazelTargetDeps', target: match[1], language: 'en' };
    }
  }
  for (const pattern of TARGET_HI) {
    const match = pattern.exec(text);
    if (match) {
      return { type: 'bazelTargetDeps', target: match[1], language: 'hi' };
    }
  }
  return undefined;
}
