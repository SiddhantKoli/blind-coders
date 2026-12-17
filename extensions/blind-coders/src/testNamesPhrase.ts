/**
 * Test-names outline reader voice phrases — pure TypeScript,
 * no VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * testGapPhrase.ts exists). The parser calls this before the
 * ask-codebase catch-all, so "what tests are in this file"
 * is answered from the open file's test names, never a
 * codebase question.
 *
 * Exact phrases only, in English, Hinglish and Devanagari
 * Hindi; Hindi and Hinglish asks are answered in Hindi
 * (Devanagari). Neighbours keep their intents: every phrase
 * here is about the NAMES in the open file, so "run tests"
 * / "run tests in this file" (test runner), "which tests
 * failed" / "test summary history" (test results), "which
 * files have no tests" (test-gap finder), "what is the test
 * coverage" (coverage reader), "file outline" / "list
 * functions" (symbol navigation) match nothing here.
 * Negations of these phrases are refused outright as
 * unknown, never read as the command they negate — but a
 * negated neighbour ("do not run tests") carries no
 * test-names wording and keeps its own path.
 */

import type { Intent } from './parser';

const OUTLINE_EN = new Set([
  'what tests are in this file',
  'what tests are in the file',
  'which tests are in this file',
  'outline the tests here',
  'outline the tests in this file',
  'test outline',
  'outline of tests in this file',
  'list the tests in this file',
  'list tests in this file',
  'read the test names in this file',
  'what does this file test',
  'what does this test file test',
]);

const COUNT_EN = new Set([
  'how many tests are in this file',
  'how many tests in this file',
  'how many tests does this file have',
  'count the tests in this file',
  'how many test cases are in this file',
]);

const FLAGS_EN = new Set([
  'any skipped or focused tests here',
  'any skipped tests here',
  'any focused tests here',
  'are there skipped tests in this file',
  'are there focused tests in this file',
  'which tests are skipped in this file',
  'which tests are focused in this file',
  'skipped and focused tests in this file',
  'any only tests in this file',
]);

const OUTLINE_HI = new Set([
  'is file mein kaun se tests hain',
  'is file ke tests batao',
  'tests ki outline batao',
  'is file mein kya test hota hai',
  'इस file में कौन से tests हैं',
  'इस file के tests बताओ',
  'tests की outline बताओ',
  'इस file में क्या test होता है',
]);

const COUNT_HI = new Set([
  'is file mein kitne tests hain',
  'is file mein kul kitne tests hain',
  'इस file में कितने tests हैं',
  'इस file में कुल कितने tests हैं',
]);

const FLAGS_HI = new Set([
  'koi skipped ya focused test hai kya',
  'skipped tests batao is file ke',
  'koi only test hai kya is file mein',
  'कोई skipped या focused test है क्या',
  'skipped tests बताओ इस file के',
  'कोई only test है क्या इस file में',
]);

const KEYWORD = /\btests?\b|टेस्ट/;

/** Wording that makes a negated phrase ours to refuse.
 * Without it, "do not run tests" stays the runner's. */
const NAMES_WORDING =
  /tests? (?:are )?in this file|outline the tests|test outline|test names|tests? in this file|skipped or focused|focused tests|skipped tests|only tests|is file mein (?:kaun se|kitne) tests|is file ke tests|tests ki outline|tests mat|skipped ya focused|इस file में (?:कौन से|कितने) tests|tests की outline|tests मत|skipped या focused/;

function matchSet(text: string): Intent | undefined {
  if (OUTLINE_EN.has(text)) {
    return { type: 'testNamesOutline', language: 'en' };
  }
  if (COUNT_EN.has(text)) {
    return { type: 'testNamesCount', language: 'en' };
  }
  if (FLAGS_EN.has(text)) {
    return { type: 'testNamesFlags', language: 'en' };
  }
  if (OUTLINE_HI.has(text)) {
    return { type: 'testNamesOutline', language: 'hi' };
  }
  if (COUNT_HI.has(text)) {
    return { type: 'testNamesCount', language: 'hi' };
  }
  if (FLAGS_HI.has(text)) {
    return { type: 'testNamesFlags', language: 'hi' };
  }
  return undefined;
}

export function parseTestNamesPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all spellings: refused as unknown,
  // never read as the command they negate. Only phrases
  // carrying test-names wording are claimed, so a negated
  // neighbour ("do not run tests", "tests mat chalao")
  // keeps its own path.
  if (
    NAMES_WORDING.test(text) &&
    (/^(?:do not|don't|dont|never)\b/.test(text) ||
      /\bmat\b/.test(text) ||
      /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }
  return matchSet(text);
}
