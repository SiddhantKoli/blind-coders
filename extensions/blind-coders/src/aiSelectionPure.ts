/**
 * AI selection explain / fix preview — pure TypeScript, no VS Code
 * dependency, no network (see src/test/aiSelection.test.ts).
 * aiSelectionHandlers.ts owns the editor wiring and the AI call; this
 * module owns what a preview must prove before it may be confirmed
 * and how the preview is spoken.
 *
 * The safety rules, shared by simplify, error handling and generated
 * tests:
 *   - A rewrite preview is only kept when the replacement is
 *     non-empty, actually changes the code, and is not wildly larger
 *     than what it replaces (a runaway answer must not be one "yes"
 *     away from replacing a selection with a whole new file).
 *   - The spoken preview names the summary, the line counts before
 *     and after, and the exact confirm / cancel phrases. When the
 *     replacement is short it is read out in full, so confirming is
 *     never based on the summary alone for small changes.
 *   - A generated-tests preview names the function, the test file
 *     that would be written, and how many test cases were counted in
 *     the previewed text. Nothing is written until confirm, and an
 *     existing test file is never overwritten (the handler re-checks
 *     at confirm time, as test generation always has).
 */

/** Which preview a pending offer is. */
export type AiPreviewKind = 'simplify' | 'errorHandling' | 'tests';

/** Spoken name of each preview kind, for preview and confirm text. */
export const AI_PREVIEW_LABELS: Record<AiPreviewKind, string> = {
  simplify: 'simplified code',
  errorHandling: 'error handling',
  tests: 'generated tests',
};

/** Largest selection (characters) sent to the AI for a rewrite. */
export const AI_SELECTION_LIMIT = 4000;

/**
 * A replacement may grow the code (error handling legitimately adds
 * lines), but not without bound: at most three times the original
 * size plus a fixed allowance for a try/catch skeleton around a
 * one-liner. Anything bigger is treated as an unusable answer.
 */
export function rewriteSizeAllowed(oldText: string, newText: string): boolean {
  return newText.length <= oldText.length * 3 + 1000;
}

/** Why a proposed rewrite cannot be previewed, or undefined if it can. */
export function rewriteProblem(
  oldText: string,
  newText: string,
): string | undefined {
  if (!newText.trim()) {
    return 'the replacement was empty';
  }
  if (newText === oldText) {
    return 'the replacement was identical to the original code';
  }
  if (!rewriteSizeAllowed(oldText, newText)) {
    return 'the replacement was far larger than the code it would replace';
  }
  return undefined;
}

/** Line count as spoken: a trailing newline does not add a line. */
export function spokenLineCount(text: string): number {
  if (!text) {
    return 0;
  }
  const lines = text.split('\n');
  return text.endsWith('\n') ? lines.length - 1 : lines.length;
}

function lineNoun(count: number): string {
  return count === 1 ? 'line' : 'lines';
}

/** Replacements at most this long are read out in full in the preview. */
export const PREVIEW_READOUT_LIMIT = 240;

/**
 * The spoken preview for a rewrite (simplify / error handling):
 * summary first, then the size change, then — when short — the exact
 * replacement, and finally the phrases that confirm or cancel.
 * `replaced` says an earlier preview is being dropped for this one,
 * so a bare "yes" can never confirm a preview the user has moved on
 * from without being told.
 */
export function formatRewritePreview(
  kind: 'simplify' | 'errorHandling',
  summary: string,
  oldText: string,
  newText: string,
  replaced: boolean,
): string {
  const before = spokenLineCount(oldText);
  const after = spokenLineCount(newText);
  const readout =
    newText.length <= PREVIEW_READOUT_LIMIT
      ? ` The new code is: ${newText.trim()}`
      : '';
  return (
    `${replaced ? 'This replaces the earlier AI preview. ' : ''}` +
    `Preview, ${AI_PREVIEW_LABELS[kind]}: ${summary} ` +
    `${before} ${lineNoun(before)} become ${after} ${lineNoun(after)}.` +
    `${readout} Nothing is changed yet. ` +
    'Say confirm preview, or yes, to apply it. Say cancel preview, or no, to drop it.'
  );
}

/**
 * Count test cases in generated test text: `test(`, `it(` and Python
 * `def test_` declarations. A count for the spoken preview only —
 * the handler never claims the tests pass, or even parse.
 */
export function countTestCases(testCode: string): number {
  const matches = testCode.match(
    /\b(?:test|it)\s*\(|^\s*(?:async\s+)?def\s+test_\w*\s*\(/gm,
  );
  return matches?.length ?? 0;
}

/**
 * The spoken preview for generated tests: function, destination file,
 * counted cases, and the confirm / cancel phrases. `source` says who
 * wrote them (the AI provider's name, or the deterministic sketch
 * when no AI answered) so a fallback is never passed off as AI work.
 */
export function formatTestsPreview(
  functionName: string,
  fileName: string,
  testCode: string,
  source: string,
  replaced: boolean,
): string {
  const cases = countTestCases(testCode);
  const caseText =
    cases === 0
      ? 'I could not count the test cases in it'
      : `${cases} test ${cases === 1 ? 'case' : 'cases'}`;
  const lines = spokenLineCount(testCode);
  return (
    `${replaced ? 'This replaces the earlier AI preview. ' : ''}` +
    `Preview, generated tests: ${source} wrote tests for ${functionName}, ` +
    `${caseText}, ${lines} ${lineNoun(lines)}, to go in ${fileName}. ` +
    'Nothing is written yet. ' +
    'Say confirm preview, or yes, to write the file. Say cancel preview, or no, to drop it.'
  );
}

/**
 * The spoken lead-in for "explain the selection": which lines were
 * explained, so the answer is never mistaken for the whole function
 * or file. Lines are 1-based, as spoken everywhere else.
 */
export function formatSelectionExplanation(
  startLine: number,
  endLine: number,
  answer: string,
): string {
  const where =
    startLine === endLine
      ? `line ${startLine}`
      : `lines ${startLine} to ${endLine}`;
  return `Selected code, ${where}. ${answer}`;
}
