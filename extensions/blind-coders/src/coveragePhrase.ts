/**
 * Test-coverage voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason keysPhrase.ts exists).
 *
 * Every phrase must carry "coverage" (or कवरेज), so neighbours keep
 * their intents: "run tests", "test summary history" and "which
 * tests failed" never reach here, and anything starting with run /
 * generate is left alone — this reader never runs tests. "help with
 * coverage" is help (handled before this in the parser). Negations
 * are refused outright. Hindi/Hinglish asks ("coverage kitna hai",
 * "is file ka coverage batao") are answered in Hindi.
 */

import type { Intent } from './parser';

const KEYWORD = /\bcoverage\b|कवरेज/;

const SUMMARY_EN = new Set([
  'what is the test coverage',
  "what's the test coverage",
  'what is our test coverage',
  'what is the coverage',
  "what's the coverage",
  'what is our coverage',
  'read coverage',
  'read the coverage',
  'read test coverage',
  'read the test coverage',
  'coverage summary',
  'test coverage summary',
  'read the coverage summary',
  'tell me the coverage',
  'tell me the test coverage',
  'show coverage',
  'show the coverage',
  'how much coverage do we have',
  'how much test coverage do we have',
  'coverage report',
  'read the coverage report',
]);

const THIS_FILE_EN = new Set([
  'coverage of this file',
  'coverage for this file',
  'what is the coverage of this file',
  "what's the coverage of this file",
  'what is the coverage for this file',
  'read coverage of this file',
  'read the coverage of this file',
  'how covered is this file',
  'is this file covered',
  'coverage of the current file',
  'what is the coverage of the current file',
]);

const NO_FILES_EN = new Set([
  'which files have no coverage',
  'which files have zero coverage',
  'which files are not covered',
  'files with no coverage',
  'list files with no coverage',
  'list uncovered files',
  'uncovered files',
  'which files have no test coverage',
]);

const SUMMARY_HI = new Set([
  'coverage batao',
  'test coverage batao',
  'coverage kitna hai',
  'test coverage kitna hai',
  'coverage kitni hai',
  'hamara coverage kitna hai',
  'coverage padho',
  'coverage summary batao',
  'कवरेज बताओ',
  'टेस्ट कवरेज बताओ',
  'कवरेज कितना है',
]);

const THIS_FILE_HI = new Set([
  'is file ka coverage batao',
  'is file ka coverage kitna hai',
  'is file ki coverage batao',
  'current file ka coverage batao',
  'yeh file kitni covered hai',
  'is file mein coverage kitna hai',
  'इस फ़ाइल का कवरेज बताओ',
  'इस फाइल का कवरेज बताओ',
  'इस फ़ाइल का कवरेज कितना है',
]);

const NO_FILES_HI = new Set([
  'kaunsi files ka coverage nahi hai',
  'kaun si files ka coverage nahi hai',
  'kin files ka coverage nahi hai',
  'zero coverage wali files batao',
  'bina coverage wali files batao',
  'kaunsi files covered nahi hain',
  'कौनसी फ़ाइलों का कवरेज नहीं है',
  'कौन सी फाइलों का कवरेज नहीं है',
]);

export function parseCoveragePhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  // Negations first, in all spellings: refused as unknown, never
  // read as the command they negate.
  if (
    /^(?:do not|don't|dont|never|nahi|nahin|mat)\b/.test(text) ||
    /\bcoverage (?:mat|nahi|nahin) (?:batao|bolo|padho)\b/.test(text) ||
    (/कवरेज/.test(text) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }
  // Running/generating coverage is not ours: we only read an
  // existing report, so "run tests with coverage" stays with the
  // test runner and "generate coverage" is not hijacked either.
  if (/^(?:run|generate|create|chalao)\b/.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }

  if (THIS_FILE_EN.has(text)) {
    return { type: 'coverageThisFile', language: 'en' };
  }
  if (THIS_FILE_HI.has(text)) {
    return { type: 'coverageThisFile', language: 'hi' };
  }
  if (NO_FILES_EN.has(text)) {
    return { type: 'coverageNoFiles', language: 'en' };
  }
  if (NO_FILES_HI.has(text)) {
    return { type: 'coverageNoFiles', language: 'hi' };
  }
  if (SUMMARY_EN.has(text)) {
    return { type: 'coverageSummary', language: 'en' };
  }
  if (SUMMARY_HI.has(text)) {
    return { type: 'coverageSummary', language: 'hi' };
  }
  return undefined;
}
