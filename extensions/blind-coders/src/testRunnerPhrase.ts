/**
 * Test-runner voice phrases — pure TypeScript, no VS Code dependency.
 * Kept out of parser.ts's parseVoiceCommand body: that function
 * is at TypeScript's control-flow-analysis size limit (TS2563),
 * and growing it inline cascades implicit-any errors across the
 * extension (the same reason taskPhrase.ts exists). The parser
 * calls this helper at the same point the phrases used to sit
 * inline, so precedence against neighbouring commands is
 * unchanged.
 */

import { isPlaceholderArg } from './parserHelpers';
import { parseTaskPhrase } from './taskPhrase';
import type { Intent } from './parser';

export function parseTestRunnerPhrase(text: string, raw: string): Intent | undefined {
  // --- Test runner: scoped runs, rerun failed, summary history --------
  // "Run tests in this file", "run the test named …", "rerun the
  // failed tests", "test summary history". A known runner's command
  // runs at once; a command whose runner could not be identified is
  // only proposed by the handler and waits for a spoken yes (bare
  // yes/no route through the pending block above).
  if (
    text === 'test summary history' ||
    text === 'test history' ||
    text === 'show test history' ||
    text === 'show the test history' ||
    text === 'previous test results' ||
    text === 'past test results' ||
    text === 'test run history'
  ) {
    return { type: 'testSummaryHistory' };
  }
  if (
    text === 'rerun failed tests' ||
    text === 'rerun the failed tests' ||
    text === 're-run failed tests' ||
    text === 're-run the failed tests' ||
    text === 'run failed tests again' ||
    text === 'run the failed tests again' ||
    text === 'rerun the failures' ||
    text === 'rerun failures'
  ) {
    return { type: 'rerunFailedTests' };
  }
  if (
    text === 'confirm test command' ||
    text === 'confirm the test command'
  ) {
    return { type: 'confirmTestCommand' };
  }
  if (
    text === 'cancel test command' ||
    text === 'cancel the test command'
  ) {
    return { type: 'cancelTestCommand' };
  }
  if (
    text === 'run tests in this file' ||
    text === 'run the tests in this file' ||
    text === 'run tests in the current file' ||
    text === 'run the tests in the current file' ||
    text === 'run tests in current file' ||
    text === 'test this file'
  ) {
    return { type: 'runTestsInFile' };
  }
  // One test by name, optionally in a named file. "Named/called" (or
  // "single/only") is required so "run test auth" is never guessed to
  // be a name when it might be a file.
  const singleTestInFileMatch = text.match(
    /^run\s+(?:only\s+)?(?:the\s+)?(?:single\s+|one\s+)?test\s+(?:named|called)\s+(.+?)\s+in\s+(?:the\s+)?file\s+(.+)$/,
  );
  if (singleTestInFileMatch) {
    const name = singleTestInFileMatch[1]
      .replace(/^[\"']|[\"']$/g, '')
      .trim();
    const file = singleTestInFileMatch[2]
      .replace(/^[\"']|[\"']$/g, '')
      .trim();
    if (name && file && !isPlaceholderArg(name) && !isPlaceholderArg(file)) {
      return { type: 'runSingleTest', name, file };
    }
    return { type: 'unknown', raw };
  }
  const singleTestMatch =
    text.match(
      /^run\s+(?:only\s+)?(?:the\s+)?(?:single\s+|one\s+)?test\s+(?:named|called)\s+(.+)$/,
    ) ||
    text.match(/^run\s+(?:only\s+)?(?:the\s+)?single\s+test\s+(.+)$/);
  if (singleTestMatch) {
    const name = singleTestMatch[1].replace(/^[\"']|[\"']$/g, '').trim();
    if (name && !isPlaceholderArg(name)) {
      return { type: 'runSingleTest', name };
    }
    return { type: 'unknown', raw };
  }
  const testsInFileMatch =
    text.match(/^run\s+(?:the\s+)?tests?\s+in\s+(?:the\s+)?file\s+(.+)$/) ||
    text.match(/^run\s+(?:the\s+)?tests?\s+in\s+(.+)$/);
  if (testsInFileMatch) {
    const file = testsInFileMatch[1].replace(/^[\"']|[\"']$/g, '').trim();
    // "Run tests in the terminal" is the plain run, not a file.
    if (file === 'terminal' || file === 'the terminal') {
      return { type: 'runTests' };
    }
    if (file && !isPlaceholderArg(file)) {
      return { type: 'runTestsInFile', file };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'run tests' ||
    text === 'run the tests' ||
    text === 'run test' ||
    text === 'test'
  ) {
    return { type: 'runTests' };
  }
  const taskIntent = parseTaskPhrase(text, raw);
  if (taskIntent) {
    return taskIntent;
  }
  if (
    text === 'build' ||
    text === 'build project' ||
    text === 'build the project' ||
    text === 'run build' ||
    text === 'run the build'
  ) {
    return { type: 'build' };
  }
  if (text === 'run' || text === 'run this' || text === 'run it' || text === 'run this file') {
    return { type: 'run' };
  }
  return undefined;
}
