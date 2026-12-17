/**
 * Gradle reader voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason cmakePhrase.ts exists).
 * The parser calls this beside the cmake phrases, before the
 * ask-codebase catch-all, the Hindi tables, package/task
 * phrases and the AI explain phrases.
 *
 * Every phrase names gradle (or the android build), so
 * neighbours keep their intents: "list dependencies" stays
 * the package.json reader, "list tasks" stays the task
 * reader, "what targets does this makefile/cmake have" stay
 * those readers, "explain this file" stays the file summary,
 * and "explain this gradle build with ai" is left for the AI
 * phrases. Exact phrases only; negations are refused
 * outright. Asked in Hindi or Hinglish, the answer is
 * spoken back in Hindi.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this gradle build',
  'explain the gradle build',
  'explain gradle build',
  'explain this gradle',
  'explain the gradle',
  'explain gradle',
  'explain this gradle file',
  'explain this build gradle',
  'explain build gradle',
  'explain build.gradle',
  'explain build.gradle.kts',
  'explain this android build',
  'describe this gradle build',
  'describe the gradle build',
  'describe this gradle',
  'read this gradle build',
  'read the gradle build',
  'what is in this gradle build',
  'what does this gradle build do',
  'what is this gradle build',
]);

const DEPENDENCIES_EN = new Set([
  'list gradle dependencies',
  'list the gradle dependencies',
  'show gradle dependencies',
  'show the gradle dependencies',
  'what gradle dependencies are there',
  'what dependencies does this gradle build have',
  'what dependencies are in this gradle build',
  'gradle dependencies',
]);

const TASKS_EN = new Set([
  'what gradle tasks are defined',
  'what tasks does this gradle build define',
  'what tasks are defined in this gradle build',
  'list gradle tasks',
  'list the gradle tasks',
  'show gradle tasks',
  'gradle tasks',
]);

const EXPLAIN_HI = new Set([
  'gradle build samjhao',
  'gradle samjhao',
  'yeh gradle samjhao',
  'ye gradle samjhao',
  'is gradle ko samjhao',
  'gradle build batao',
  'gradle batao',
  'gradle samjha do',
  'android build samjhao',
  'यह gradle समझाओ',
  'यह gradle build समझाओ',
  'gradle समझाओ',
  'gradle build समझाओ',
  'ग्रेडल समझाओ',
  'यह ग्रेडल समझाओ',
  'ग्रेडल बताओ',
]);

const DEPENDENCIES_HI = new Set([
  'gradle dependencies batao',
  'gradle ki dependencies batao',
  'is gradle ki dependencies batao',
  'gradle mein kaun si dependencies hain',
  'gradle dependencies dikhao',
  'gradle की dependencies बताओ',
  'इस gradle की dependencies बताओ',
  'ग्रेडल की dependencies बताओ',
]);

const TASKS_HI = new Set([
  'gradle tasks batao',
  'gradle ke tasks batao',
  'is gradle ke tasks batao',
  'gradle mein kaun se tasks hain',
  'kaun se gradle tasks bane hain',
  'gradle के tasks बताओ',
  'इस gradle के tasks बताओ',
  'ग्रेडल के tasks बताओ',
]);

/** Gradle (or the android build) is named at all. */
const KEYWORD = /\bgradle\b|ग्रेडल|\bandroid build\b/;

export function parseGradlePhrase(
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
      /\bgradle\b|ग्रेडल|\bandroid build\b/.test(text)) ||
    /\bgradle(?: build)?(?: ki| ke| ko)? (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\bgradle (?:dependencies|tasks) (?:mat|nahi|nahin) (?:batao|dikhao)\b/.test(
      text,
    ) ||
    ((/gradle|ग्रेडल/.test(text)) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainGradle', language: 'en' };
  }
  if (DEPENDENCIES_EN.has(text)) {
    return { type: 'listGradleDependencies', language: 'en' };
  }
  if (TASKS_EN.has(text)) {
    return { type: 'listGradleTasks', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainGradle', language: 'hi' };
  }
  if (DEPENDENCIES_HI.has(text)) {
    return { type: 'listGradleDependencies', language: 'hi' };
  }
  if (TASKS_HI.has(text)) {
    return { type: 'listGradleTasks', language: 'hi' };
  }
  return undefined;
}
