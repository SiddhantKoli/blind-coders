/**
 * Test-results triage voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * coveragePhrase.ts exists). The parser calls this before the
 * ask-codebase catch-all, right after the coverage reader.
 *
 * Exact phrases only. The bare terminal phrases keep their
 * intents: "which tests failed", "what tests failed", "test
 * results" and "how did the tests go" still read the captured
 * terminal output, so the failure question here is always
 * file-qualified ("what tests failed in the results file").
 * Neighbours keep theirs too: "run tests" and the test-runner
 * phrases ("rerun the failed tests", "test summary history",
 * "previous test results"), the coverage reader ("what is the
 * test coverage") and the workflow planner ("plan how to fix
 * this error") match nothing here, and anything starting with
 * run / generate is left alone — this reader never runs tests.
 * "help with test results file" is help (handled before this
 * in the parser). Negations are refused outright. Hindi and
 * Hinglish asks are answered in Hindi (Devanagari).
 */

import type { Intent } from './parser';

const KEYWORD =
  /test|slowest|results|टेस्ट|रिज़ल्ट|परिणाम|धीमे|स्लो/;

const SUMMARY_EN = new Set([
  'explain these test results',
  'explain the test results',
  'explain this test results file',
  'explain the test results file',
  'explain the results file',
  'read the test results file',
  'read the results file',
  'how did the tests do',
  'how did tests do',
  'triage these test results',
  'triage the test results',
  'triage the test results file',
  'test results triage',
  'summarize the test results file',
  'summarise the test results file',
]);

const FAILURES_EN = new Set([
  'what tests failed in the results file',
  'which tests failed in the results file',
  'what tests failed in these results',
  'which tests failed in these results',
  'what tests failed in the test results file',
  'which tests failed in the test results file',
  'failed tests in the results file',
  'list failed tests from the results file',
  'what failed in the test results file',
  'what failed in the results file',
]);

const SLOWEST_EN = new Set([
  'what were the slowest tests',
  'what are the slowest tests',
  'which tests were the slowest',
  'which were the slowest tests',
  'slowest tests',
  'slowest tests in the results file',
  'what were the slowest tests in the results file',
  'which tests took the longest',
]);

const SUMMARY_HI = new Set([
  'test results samjhao',
  'test results batao',
  'test result file samjhao',
  'test results file padho',
  'tests kaise gaye',
  'tests ka result batao',
  'टेस्ट रिज़ल्ट समझाओ',
  'ये टेस्ट रिज़ल्ट समझाओ',
  'टेस्ट परिणाम बताओ',
  'टेस्ट कैसे गए',
  'टेस्ट रिज़ल्ट फ़ाइल पढ़ो',
]);

const FAILURES_HI = new Set([
  'results file mein kaun se tests fail hue',
  'kaun se tests fail hue results file mein',
  'results file mein kaunse tests fail hue',
  'रिज़ल्ट फ़ाइल में कौन से टेस्ट फेल हुए',
  'कौन से टेस्ट फेल हुए रिज़ल्ट फ़ाइल में',
]);

const SLOWEST_HI = new Set([
  'sabse slow tests batao',
  'sabse dheere tests kaun se the',
  'slowest tests batao',
  'सबसे धीमे टेस्ट बताओ',
  'सबसे स्लो टेस्ट कौन से थे',
]);

const ALL = new Set([
  ...SUMMARY_EN,
  ...FAILURES_EN,
  ...SLOWEST_EN,
  ...SUMMARY_HI,
  ...FAILURES_HI,
  ...SLOWEST_HI,
]);

export function parseTestResultsFilePhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Running/generating is not ours: we only read a results
  // file that already exists, so "run tests" and friends stay
  // with the test runner.
  if (/^(?:run|generate|create|chalao)\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all spellings: refused as unknown,
  // never read as the command they negate. Only negations of
  // our own phrases are claimed; other negated commands keep
  // their own path.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\bmat\b/.test(text) ||
    /मत/.test(text)
  ) {
    const stripped = text
      .replace(/^(?:do not|don't|dont|never)\s+/, '')
      .replace(/\s+mat\b.*$/, '')
      .replace(/\s+मत.*$/, '');
    if (
      ALL.has(stripped) ||
      /test results|results file|slowest tests|टेस्ट रिज़ल्ट|रिज़ल्ट फ़ाइल|धीमे टेस्ट/.test(
        text,
      )
    ) {
      return { type: 'unknown', raw };
    }
    return undefined;
  }
  if (FAILURES_EN.has(text)) {
    return { type: 'testResultsFileFailures', language: 'en' };
  }
  if (FAILURES_HI.has(text)) {
    return { type: 'testResultsFileFailures', language: 'hi' };
  }
  if (SLOWEST_EN.has(text)) {
    return { type: 'testResultsFileSlowest', language: 'en' };
  }
  if (SLOWEST_HI.has(text)) {
    return { type: 'testResultsFileSlowest', language: 'hi' };
  }
  if (SUMMARY_EN.has(text)) {
    return { type: 'testResultsFileSummary', language: 'en' };
  }
  if (SUMMARY_HI.has(text)) {
    return { type: 'testResultsFileSummary', language: 'hi' };
  }
  return undefined;
}
