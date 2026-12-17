/**
 * Test-gap finder voice phrases — pure TypeScript, no VS
 * Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason apiSurfacePhrase.ts
 * exists). The parser calls this before the ask-codebase
 * catch-all, so "which files have no tests" is answered
 * from the workspace file names, never a codebase question.
 *
 * Exact phrases only, in English, Hinglish and Devanagari
 * Hindi; Hindi and Hinglish asks are answered in Hindi
 * (Devanagari). Neighbours keep their intents: every phrase
 * here is about matching test files by name, so "what is
 * the test coverage" / "which files have no coverage"
 * (coverage reader), "run tests" (test runner), "which
 * tests failed" / "test summary history" (test results)
 * and "how complex is this file" (complexity) match
 * nothing here. Negations of these phrases are refused
 * outright as unknown, never read as the command they
 * negate — but a negated neighbour ("do not run tests")
 * carries no gap wording and keeps its own path.
 */

import type { Intent } from './parser';

const GAPS_EN = new Set([
  'which files have no tests',
  'which files have no test',
  'which source files have no tests',
  'which files have no test file',
  'which files are missing tests',
  'which files need tests',
  'which files are untested',
  'find test gaps',
  'list test gaps',
  'show test gaps',
  'test gaps',
  'files with no tests',
  'list files with no tests',
  'find files without tests',
  'which files have no matching test',
]);

const SHARE_EN = new Set([
  'how much of this project has tests',
  'how much of the project has tests',
  'how many files have tests',
  'how many source files have tests',
  'what percent of files have tests',
  'what percentage of files have tests',
  'what share of files have tests',
  'test gap summary',
  'how well tested is this project',
]);

const ORPHANS_EN = new Set([
  'are there orphan tests',
  'are there orphan test files',
  'list orphan tests',
  'find orphan tests',
  'orphan tests',
  'which tests have no source file',
  'which test files have no source',
  'tests with no source file',
]);

const GAPS_HI = new Set([
  'kaunsi files ke tests nahi hain',
  'kaun si files ke tests nahi hain',
  'kin files ke test nahi hain',
  'test gaps batao',
  'bina test wali files batao',
  'kaunsi files bina test ke hain',
  'कौनसी फ़ाइलों के tests नहीं हैं',
  'कौन सी फाइलों के tests नहीं हैं',
  'किन files के tests नहीं हैं',
  'test gaps बताओ',
  'बिना test वाली files बताओ',
]);

const SHARE_HI = new Set([
  'kitni files ke tests hain',
  'project ka kitna hissa tested hai',
  'kitne percent files ke tests hain',
  'कितनी files के tests हैं',
  'project का कितना हिस्सा tested है',
  'कितने percent files के tests हैं',
]);

const ORPHANS_HI = new Set([
  'orphan tests hain kya',
  'orphan tests batao',
  'kaun se tests ka source nahi hai',
  'orphan tests हैं क्या',
  'orphan tests बताओ',
  'कौन से tests का source नहीं है',
]);

const KEYWORD = /\btests?\b|\btested\b|\buntested\b|orphan|टेस्ट/;

/** Wording that makes a negated phrase ours to refuse.
 * Without it, "do not run tests" stays the runner's. */
const GAP_WORDING =
  /test gaps?|orphan|no tests?\b|without tests?|missing tests?|untested|bina test|tests? nahi|tests नहीं|बिना test|how much of (?:this|the) project has tests|percent(?:age)? of files have tests/;

function matchSet(text: string): Intent | undefined {
  if (GAPS_EN.has(text)) {
    return { type: 'testGapList', language: 'en' };
  }
  if (SHARE_EN.has(text)) {
    return { type: 'testGapShare', language: 'en' };
  }
  if (ORPHANS_EN.has(text)) {
    return { type: 'testGapOrphans', language: 'en' };
  }
  if (GAPS_HI.has(text)) {
    return { type: 'testGapList', language: 'hi' };
  }
  if (SHARE_HI.has(text)) {
    return { type: 'testGapShare', language: 'hi' };
  }
  if (ORPHANS_HI.has(text)) {
    return { type: 'testGapOrphans', language: 'hi' };
  }
  return undefined;
}

export function parseTestGapPhrase(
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
  // carrying gap wording are claimed, so a negated
  // neighbour ("do not run tests", "coverage mat batao")
  // keeps its own path.
  if (
    GAP_WORDING.test(text) &&
    (/^(?:do not|don't|dont|never)\b/.test(text) ||
      /\bmat\b/.test(text) ||
      /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }
  return matchSet(text);
}
