/**
 * Maven pom.xml reader voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * gradlePhrase.ts exists). The parser calls this beside the
 * gradle/conan phrases, before the ask-codebase catch-all,
 * the Hindi tables, package phrases and the AI explain
 * phrases.
 *
 * Every phrase names maven or the pom (plus the exact
 * "what plugins does this build use"), so neighbours keep
 * their intents: "explain this gradle build" and "list
 * gradle dependencies" stay the gradle reader, "list
 * dependencies" stays package.json, "explain this file"
 * stays the file summary, "what keys are here" stays the
 * JSON/YAML key reader, and "explain this pom with ai" is
 * left for the AI phrases. Exact phrases only; negations
 * are refused outright. Asked in Hindi or Hinglish, the
 * answer is spoken back in Hindi.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this pom',
  'explain the pom',
  'explain pom',
  'explain this pom xml',
  'explain this pom.xml',
  'explain pom.xml',
  'explain this maven pom',
  'explain the maven pom',
  'explain maven pom',
  'explain this maven',
  'explain maven',
  'describe this pom',
  'describe the pom',
  'describe this maven pom',
  'read this pom',
  'read the pom',
  'what is in this pom',
  'what does this pom do',
  'what is this pom',
]);

const DEPENDENCIES_EN = new Set([
  'list maven dependencies',
  'list the maven dependencies',
  'show maven dependencies',
  'show the maven dependencies',
  'what are the maven dependencies',
  'what maven dependencies are there',
  'maven dependencies',
  'list pom dependencies',
  'list dependencies in this pom',
  'what dependencies does this pom have',
]);

const PLUGINS_EN = new Set([
  'what plugins does this build use',
  'what maven plugins does this build use',
  'what plugins does this maven build use',
  'what plugins does this pom use',
  'list maven plugins',
  'list the maven plugins',
  'show maven plugins',
  'what maven plugins are there',
  'maven plugins',
  'list plugins in this pom',
]);

const EXPLAIN_HI = new Set([
  'pom samjhao',
  'yeh pom samjhao',
  'ye pom samjhao',
  'is pom ko samjhao',
  'pom batao',
  'pom samjha do',
  'maven pom samjhao',
  'maven samjhao',
  'यह pom समझाओ',
  'यह pom.xml समझाओ',
  'pom समझाओ',
  'pom.xml समझाओ',
  'pom बताओ',
  'मावेन समझाओ',
  'यह मावेन समझाओ',
  'मावेन बताओ',
]);

const DEPENDENCIES_HI = new Set([
  'maven dependencies batao',
  'maven ki dependencies batao',
  'pom ki dependencies batao',
  'is pom ki dependencies batao',
  'maven dependencies dikhao',
  'maven की dependencies बताओ',
  'pom की dependencies बताओ',
  'मावेन की dependencies बताओ',
]);

const PLUGINS_HI = new Set([
  'maven plugins batao',
  'maven ke plugins batao',
  'pom ke plugins batao',
  'build ke plugins batao',
  'is build mein kaun se plugins hain',
  'maven plugins बताओ',
  'pom के plugins बताओ',
  'इस build में कौन से plugins हैं',
  'मावेन के plugins बताओ',
]);

/** Maven or the pom is named at all (or the plugins ask). */
const KEYWORD =
  /\bmaven\b|\bpom\b|मावेन|\bwhat plugins does this build use\b|\bis build mein kaun se plugins hain\b|इस build में कौन से plugins हैं/;

export function parseMavenPhrase(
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
      /\b(?:maven|pom|plugins)\b|मावेन/.test(text)) ||
    /\b(?:maven|pom)(?: ko| ki| ke)? (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\b(?:maven )?(?:dependencies|plugins) (?:mat|nahi|nahin) (?:batao|dikhao)\b/.test(
      text,
    ) ||
    ((/maven|\bpom\b|मावेन/.test(text)) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainMavenPom', language: 'en' };
  }
  if (DEPENDENCIES_EN.has(text)) {
    return { type: 'listMavenDependencies', language: 'en' };
  }
  if (PLUGINS_EN.has(text)) {
    return { type: 'listMavenPlugins', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainMavenPom', language: 'hi' };
  }
  if (DEPENDENCIES_HI.has(text)) {
    return { type: 'listMavenDependencies', language: 'hi' };
  }
  if (PLUGINS_HI.has(text)) {
    return { type: 'listMavenPlugins', language: 'hi' };
  }
  return undefined;
}
