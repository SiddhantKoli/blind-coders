/**
 * sbt reader voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason gradlePhrase.ts exists).
 * The parser calls this beside the gradle phrases, before
 * the ask-codebase catch-all, the Hindi tables, package
 * phrases and the AI explain phrases.
 *
 * Every phrase names sbt (or the scala version), so
 * neighbours keep their intents: "list dependencies" stays
 * the package.json reader, "explain this gradle build" /
 * "list gradle dependencies" stay the gradle reader,
 * "explain this maven build" is not claimed, "explain this
 * file" stays the file summary, and "explain this sbt
 * build with ai" is left for the AI phrases. Exact phrases
 * only; negations are refused outright. Asked in Hindi or
 * Hinglish, the answer is spoken back in Hindi.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this sbt build',
  'explain the sbt build',
  'explain sbt build',
  'explain this sbt',
  'explain the sbt',
  'explain sbt',
  'explain this sbt file',
  'explain build.sbt',
  'explain this scala build',
  'explain the scala build',
  'describe this sbt build',
  'describe the sbt build',
  'describe this sbt',
  'read this sbt build',
  'read the sbt build',
  'what is in this sbt build',
  'what does this sbt build do',
  'what is this sbt build',
]);

const DEPENDENCIES_EN = new Set([
  'list sbt dependencies',
  'list the sbt dependencies',
  'show sbt dependencies',
  'show the sbt dependencies',
  'what sbt dependencies are there',
  'what dependencies does this sbt build have',
  'what dependencies are in this sbt build',
  'sbt dependencies',
  'list scala dependencies',
  'what scala dependencies are there',
]);

const SCALA_VERSION_EN = new Set([
  'what scala version does this use',
  'what scala version does this project use',
  'what scala version does this build use',
  'what scala version is this',
  'what scala version is used',
  'what version of scala does this use',
  'what version of scala is this',
  'which scala version does this use',
  'which scala version is this',
  'scala version',
  'what is the scala version',
]);

const EXPLAIN_HI = new Set([
  'sbt build samjhao',
  'sbt samjhao',
  'yeh sbt samjhao',
  'ye sbt samjhao',
  'is sbt ko samjhao',
  'sbt build batao',
  'sbt batao',
  'sbt samjha do',
  'scala build samjhao',
  'यह sbt समझाओ',
  'यह sbt build समझाओ',
  'sbt समझाओ',
  'sbt build समझाओ',
  'यह scala build समझाओ',
]);

const DEPENDENCIES_HI = new Set([
  'sbt dependencies batao',
  'sbt ki dependencies batao',
  'is sbt ki dependencies batao',
  'sbt mein kaun si dependencies hain',
  'sbt dependencies dikhao',
  'sbt की dependencies बताओ',
  'इस sbt की dependencies बताओ',
]);

const SCALA_VERSION_HI = new Set([
  'scala version batao',
  'scala ka version batao',
  'kaun sa scala version hai',
  'scala version kya hai',
  'is project ka scala version batao',
  'scala version बताओ',
  'scala का version बताओ',
  'कौन सा scala version है',
]);

/** sbt, the scala build, or the scala version is named at all. */
const KEYWORD = /\bsbt\b|\bscala (?:build|version|dependencies)\b|build\.sbt/;

export function parseSbtPhrase(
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
    (/^(?:do not|don't|dont|never)\b/.test(text) && KEYWORD.test(text)) ||
    /\bsbt(?: build)?(?: ki| ke| ko)? (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\bsbt dependencies (?:mat|nahi|nahin) (?:batao|dikhao)\b/.test(text) ||
    /\bscala (?:build|version) (?:mat|nahi|nahin) (?:samjhao|batao)\b/.test(
      text,
    ) ||
    (/\bsbt\b/.test(text) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainSbt', language: 'en' };
  }
  if (DEPENDENCIES_EN.has(text)) {
    return { type: 'listSbtDependencies', language: 'en' };
  }
  if (SCALA_VERSION_EN.has(text)) {
    return { type: 'sbtScalaVersion', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainSbt', language: 'hi' };
  }
  if (DEPENDENCIES_HI.has(text)) {
    return { type: 'listSbtDependencies', language: 'hi' };
  }
  if (SCALA_VERSION_HI.has(text)) {
    return { type: 'sbtScalaVersion', language: 'hi' };
  }
  return undefined;
}
