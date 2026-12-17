/**
 * Spoken TDD loop — pure TypeScript, no VS Code dependency.
 *
 * The loop is one voice round trip per step, driven across turns by
 * the handler (`tddHandler.ts`): generate → run → read the failure
 * aloud → suggest a fix → apply ONLY after the user says yes twice
 * (propose, then confirm) → re-run. If a fix still fails, the attempt
 * is counted; after {@link MAX_FIX_ATTEMPTS} failed fixes the loop
 * STOPS and says so out loud instead of looping forever.
 *
 * Fix suggestions are deterministic templates over the failure and
 * the raw runner output. The one automatically applicable fix is the
 * generated-sketch case: a test that asserts a TODO placeholder
 * (`assert.equal(add(1, 1), 0)`) while the runner reports what the
 * call actually returned (`Received: 2`) — the fix replaces the
 * placeholder with the received value. Everything else (undefined
 * name, not-a-function, syntax error, …) gets a spoken explanation
 * and no automatic edit, because guessing the edit would be worse
 * than saying so.
 */

import type { TestFailure } from './testResults';

/** Fixes that still fail before the loop stops and says so. */
export const MAX_FIX_ATTEMPTS = 2;

/** One concrete, applicable edit to a test file. */
export interface FixEdit {
  /** File name only, e.g. `math.test.js` (the handler resolves it). */
  fileName: string;
  /** 0-based line of the assertion to change. */
  lineIndex: number;
  /** The exact line as it stands (must still match when applied). */
  oldText: string;
  /** The line with the expected value replaced. */
  newText: string;
}

/** A fix suggestion: spoken text, and an edit when one is safe. */
export interface FixSuggestion {
  /** One spoken sentence describing the fix. */
  summary: string;
  /** Spoken extra detail (why, or what to do by hand instead). */
  detail: string;
  /** True when `edit` is present and safe to apply on confirmation. */
  applicable: boolean;
  /** The concrete edit, when `applicable` is true. */
  edit?: FixEdit;
}

export type TddPhase =
  | 'idle'
  | 'awaitingFirstYes'
  | 'awaitingSecondYes'
  | 'done'
  | 'stopped';

/** The loop's state, held by the handler between voice turns. */
export interface TddSession {
  phase: TddPhase;
  /** The failure the current proposal is about. */
  failure?: TestFailure;
  /** The proposal waiting for confirmation. */
  suggestion?: FixSuggestion;
  /** Fixes applied that still failed (stops at MAX_FIX_ATTEMPTS). */
  fixAttempts: number;
  /** Test file the loop is watching, when one was generated. */
  testFileName?: string;
}

export function createTddSession(): TddSession {
  return { phase: 'idle', fixAttempts: 0 };
}

/**
 * `Expected: …` / `Received: …` lines near a failure's detail block
 * in the raw runner output. The structured summary keeps only the
 * first reason line, so the raw lines are needed to find both.
 */
export function findExpectedReceived(
  outputLines: string[],
  failureName: string,
): { expected?: string; received?: string } | undefined {
  const start = outputLines.findIndex(
    (line) =>
      line.includes(failureName) &&
      /[●✕✗]|^\s*\d+\)|^\s*(FAILED|ERROR)\s/.test(line),
  );
  // No marker line for this failure (a passing test, or an unknown
  // runner shape): do not borrow another failure's values.
  if (start < 0) {
    return undefined;
  }
  const from = start;
  let expected: string | undefined;
  let received: string | undefined;
  for (let i = from; i < Math.min(outputLines.length, from + 15); i++) {
    // A new failure's marker ends this block — never borrow its values.
    if (
      i > from &&
      (/[●✕✗]/.test(outputLines[i]) ||
        /^\s*(FAILED|ERROR)\s/.test(outputLines[i]))
    ) {
      break;
    }
    const line = outputLines[i].trim();
    const expectedMatch = line.match(/^expected:?\s+(.+)$/i);
    if (expectedMatch && expected === undefined) {
      expected = expectedMatch[1].trim();
    }
    const receivedMatch = line.match(/^received:?\s+(.+)$/i);
    if (receivedMatch && received === undefined) {
      received = receivedMatch[1].trim();
    }
    if (expected !== undefined && received !== undefined) {
      break;
    }
  }
  return expected === undefined && received === undefined
    ? undefined
    : { expected, received };
}

interface TestBlock {
  title: string;
  startLine: number;
  endLine: number;
}

/** `test('title', …) {` … `});` blocks (JS) / `def test_title…` (Python). */
function findTestBlocks(lines: string[], language: 'javascript' | 'python'): TestBlock[] {
  const blocks: TestBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    const jsMatch = language === 'javascript'
      ? lines[i].match(/^\s*test\(\s*['"](.+?)['"]/)
      : undefined;
    const pyMatch = language === 'python'
      ? lines[i].match(/^\s*(?:async\s+)?def\s+(test_\w+)\s*\(/)
      : undefined;
    const title = jsMatch?.[1] ?? pyMatch?.[1];
    if (title === undefined) {
      continue;
    }
    // Block ends at the next test title, or the end of the file.
    let endLine = lines.length - 1;
    for (let j = i + 1; j < lines.length; j++) {
      if (
        (language === 'javascript' && /^\s*test\(\s*['"]/.test(lines[j])) ||
        (language === 'python' && /^\s*(?:async\s+)?def\s+test_\w+\s*\(/.test(lines[j]))
      ) {
        endLine = j - 1;
        break;
      }
    }
    blocks.push({ title, startLine: i, endLine });
  }
  return blocks;
}

function languageForFile(fileName: string): 'javascript' | 'python' {
  return /\.py$/i.test(fileName) ? 'python' : 'javascript';
}

/**
 * The applicable sketch fix: inside the failing test's block, replace
 * the expected value in the assertion with the value the runner
 * received. Returns `undefined` when the block, the assertion, or a
 * matching expected value cannot be found.
 */
/**
 * The received value is pasted into test code that then runs, so it
 * must be a plain literal — a number, a quoted string, or a
 * boolean/null word. Anything else (objects, expressions, crafted
 * runner output) is refused rather than executed.
 */
function isSafeLiteral(value: string): boolean {
  return (
    /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(value) ||
    /^"[^"\\\n]*"$/.test(value) ||
    /^'[^'\\\n]*'$/.test(value) ||
    /^(true|false|null|undefined|True|False|None)$/.test(value)
  );
}

function sketchExpectedValueFix(
  failure: TestFailure,
  testFileLines: string[],
  expected?: string,
  received?: string,
): FixEdit | undefined {
  if (received === undefined || !failure.file || !isSafeLiteral(received)) {
    return undefined;
  }
  const language = languageForFile(failure.file);
  const blocks = findTestBlocks(testFileLines, language);
  const block = blocks.find(
    (b) =>
      b.title.length > 0 &&
      (failure.name.includes(b.title) ||
      b.title.includes(failure.name) ||
      // Python titles are `test_add_returns…`; the runner prints the
      // same name, while JS prints the quoted title.
      failure.name.replace(/^test_/, '').replace(/_/g, ' ') ===
        b.title.replace(/^test_/, '').replace(/_/g, ' ')),
  );
  if (!block) {
    return undefined;
  }
  for (let i = block.startLine; i <= block.endLine; i++) {
    const line = testFileLines[i];
    if (language === 'javascript') {
      const match = line.match(/^(.*assert\.equal\(.*,\s*)([^,()]+?)(\s*\)\s*;?\s*)$/);
      if (!match) {
        continue;
      }
      const current = match[2].trim();
      // Only the generated sketch's placeholder may be replaced (its
      // exact TODO wording is the marker, and it survives the first
      // fill-in, so a second round can still adjust): a real
      // assertion that disagrees with the code is evidence of a bug,
      // and rewriting it to match would hide that bug.
      if (!hasSketchTodoAbove(testFileLines, block.startLine, i)) {
        continue;
      }
      if (expected !== undefined && current !== expected) {
        continue;
      }
      if (expected === undefined && current !== '0') {
        continue;
      }
      return {
        fileName: failure.file.split(/[\\/]/).pop() ?? failure.file,
        lineIndex: i,
        oldText: line,
        newText: `${match[1]}${received}${match[3]}`,
      };
    }
    const match = line.match(/^(.*assert\s+.+?\s*==\s*)(.+?)(\s*)$/);
    if (!match) {
      continue;
    }
    const current = match[2].trim();
    if (!hasSketchTodoAbove(testFileLines, block.startLine, i)) {
      continue;
    }
    if (expected !== undefined && current !== expected) {
      continue;
    }
    if (expected === undefined && current !== '0') {
      continue;
    }
    return {
      fileName: failure.file.split(/[\\/]/).pop() ?? failure.file,
      lineIndex: i,
      oldText: line,
      newText: `${match[1]}${received}${match[3]}`,
    };
  }
  return undefined;
}

/** True when the generated sketch's TODO sits above the assertion. */
function hasSketchTodoAbove(
  lines: string[],
  blockStart: number,
  lineIndex: number,
): boolean {
  for (let i = blockStart; i < lineIndex; i++) {
    if (/TODO:\s*replace 0 with/i.test(lines[i])) {
      return true;
    }
  }
  return false;
}

function undefinedName(reason: string): string | undefined {
  const match =
    reason.match(/ReferenceError:\s*([A-Za-z_$][\w$]*)\s+is not defined/i) ??
    reason.match(/Cannot find name\s+'([^']+)'/i) ??
    reason.match(/NameError:\s*name\s+'([^']+)'\s+is not defined/i);
  return match?.[1];
}

/**
 * Suggest a fix for one failure. Deterministic templates only — no
 * network, no key. `outputLines` is the raw runner output (for the
 * Expected/Received pair); `testFileLines` is the failing test file,
 * when the handler could read it.
 */
export function suggestFix(
  failure: TestFailure,
  outputLines: string[] = [],
  testFileLines?: string[],
): FixSuggestion {
  const reason = failure.reason ?? '';
  const name = failure.name;

  const values = findExpectedReceived(outputLines, name);
  if (values?.received !== undefined && testFileLines) {
    const edit = sketchExpectedValueFix(
      failure,
      testFileLines,
      values.expected,
      values.received,
    );
    if (edit) {
      return {
        summary:
          `The test expects ${values.expected ?? 'a placeholder value'} but the function returned ${values.received}. ` +
          `Update the expected value in ${edit.fileName} to ${values.received}.`,
        detail:
          'The generated test sketch marks its expected values TODO — this fills in the real one.',
        applicable: true,
        edit,
      };
    }
  }

  const missing = undefinedName(reason);
  if (missing) {
    return {
      summary: `${missing} is not defined.`,
      detail:
        `Import or define ${missing} before using it — I cannot tell where it should come from, so there is no safe automatic fix.`,
      applicable: false,
    };
  }
  if (/is not a function/i.test(reason)) {
    return {
      summary: 'Something is called as a function that is not one.',
      detail:
        'Check the name being called — it may be a value, not a function, or imported under the wrong name. There is no safe automatic fix.',
      applicable: false,
    };
  }
  if (/SyntaxError|Unexpected token|invalid syntax/i.test(reason)) {
    return {
      summary: 'The file has a syntax error.',
      detail:
        'Fix the syntax at the reported line first — tests cannot run until the file parses. There is no safe automatic fix.',
      applicable: false,
    };
  }
  if (/Cannot find module|ModuleNotFoundError/i.test(reason)) {
    return {
      summary: 'A module the code imports cannot be found.',
      detail:
        'Check the import path, or install the missing package. There is no safe automatic fix.',
      applicable: false,
    };
  }
  return {
    summary: `I do not have a safe automatic fix for ${name}.`,
    detail:
      'Say what the fix should be, or fix it by hand and run the tests again.',
    applicable: false,
  };
}

/**
 * Offer a suggestion for a failure and wait for the first yes.
 * Returns the spoken proposal.
 */
export function proposeFix(
  session: TddSession,
  failure: TestFailure,
  suggestion: FixSuggestion,
  testFileName?: string,
): string {
  if (session.phase === 'stopped') {
    return (
      `Stopped: I already tried ${session.fixAttempts} fixes and the tests still fail. ` +
      'I will not keep guessing — look at the failure and say what the fix should be, or start the loop again.'
    );
  }
  session.failure = failure;
  session.suggestion = suggestion;
  session.testFileName = testFileName;
  session.phase = 'awaitingFirstYes';
  const where = failure.file
    ? ` in ${failure.file.split(/[\\/]/).pop()}${failure.line ? ` line ${failure.line}` : ''}`
    : '';
  const why = failure.reason ? ` ${failure.reason}` : '';
  const base = `${failure.name} failed${where}.${why} ${suggestion.summary}`;
  if (!suggestion.applicable) {
    session.phase = 'idle';
    session.failure = undefined;
    session.suggestion = undefined;
    return `${base} ${suggestion.detail}`;
  }
  return `${base} Say yes if that sounds right — I will ask once more before changing anything.`;
}

/**
 * First yes: the user agrees the fix sounds right. Returns the spoken
 * prompt for the second, applying yes.
 */
export function firstYes(session: TddSession): string {
  if (session.phase !== 'awaitingFirstYes' || !session.suggestion?.applicable) {
    return 'There is no fix waiting for confirmation.';
  }
  session.phase = 'awaitingSecondYes';
  return 'You confirmed the fix. Say yes again and I will apply it, or no to stop.';
}

/** Second yes: true when the fix may now be applied. */
export function secondYes(session: TddSession): boolean {
  if (session.phase !== 'awaitingSecondYes' || !session.suggestion?.applicable) {
    return false;
  }
  return true;
}

/** Drop a pending proposal without changing anything. */
export function cancelFix(session: TddSession): string {
  if (
    session.phase !== 'awaitingFirstYes' &&
    session.phase !== 'awaitingSecondYes'
  ) {
    return 'Nothing to cancel — no fix is waiting.';
  }
  session.phase = 'idle';
  session.failure = undefined;
  session.suggestion = undefined;
  return 'Cancelled. Nothing was changed.';
}

/**
 * Record the outcome of a re-run after a fix was applied. Returns the
 * spoken result — including the stop message, with the failure count,
 * after {@link MAX_FIX_ATTEMPTS} failed fixes.
 */
export function recordFixResult(
  session: TddSession,
  stillFailing: boolean,
): string {
  if (!stillFailing) {
    session.phase = 'done';
    session.failure = undefined;
    session.suggestion = undefined;
    return 'All tests pass now. The fix worked.';
  }
  session.fixAttempts += 1;
  session.failure = undefined;
  session.suggestion = undefined;
  if (session.fixAttempts >= MAX_FIX_ATTEMPTS) {
    session.phase = 'stopped';
    return (
      `Stopped: I tried ${session.fixAttempts} fixes and the tests still fail. ` +
      'I will not keep guessing — look at the failure and say what the fix should be.'
    );
  }
  session.phase = 'idle';
  return (
    `That fix did not work — ${session.fixAttempts} of ${MAX_FIX_ATTEMPTS} failed fixes. ` +
    `Say "fix this failure" and I will suggest another fix.`
  );
}
