/**
 * Spoken TDD loop — VS Code wiring.
 *
 * One voice loop, driven across turns because a test run is async —
 * the extension starts the run, and the user comes back when it
 * finishes:
 *
 *   "test this function" — generate the test (testgenHandler), run it
 *     (`runTask('test')`, the existing test-run path), and arm the loop.
 *   "run the tests and fix what fails" — same, without generating.
 *   "fix this failure" — read the terminal output through the
 *     existing test-readback path (`parseTestOutput` /
 *     `formatTestSummary`), speak the failure, and suggest a fix.
 *     The deterministic template comes first; when it has no safe
 *     automatic fix and a Muse key is stored, Muse is asked instead
 *     (`requestMuseExplanation` with the failure as the diagnostic).
 *   "yes" twice — first yes agrees the fix sounds right, second yes
 *     applies the edit and re-runs the tests.
 *   "fix this failure" again after the re-run — the verdict: a pass
 *     ends the loop, a failure counts the attempt, and after two
 *     failed fixes the loop stops and says so out loud.
 *
 * Nothing is ever edited before the second yes. The loop state lives
 * in this module between turns, like the pending replace in edit.ts.
 */

import * as vscode from 'vscode';
import type { IntentHooks, SpeakFn } from './commands';
import { runTask } from './commands';
import { generateTestsForFunction } from './testgenHandler';
import { formatTestSummary, parseTestOutput } from './testResults';
import type { TestFailure } from './testResults';
import { MUSE_KEY_NEEDED, requestMuseExplanation } from './museExplain';
import type { FixEdit } from './tddLoop';
import * as tdd from './tddLoop';
import { clearPendingConfirm, setPendingConfirm } from './pendingConfirm';
import type { TerminalReaderLike } from './terminal';
import { MUSE_API_KEY_SECRET } from './understand';

let session = tdd.createTddSession();
/** True after a fix was applied and the tests re-started: the next "fix this failure" is the verdict on that fix. */
let awaitingRerunVerdict = false;

/** Newest test output: unread lines, else everything buffered (as readTestResults does). */
function testOutputLines(reader: TerminalReaderLike): string[] {
  const unread = reader.unreadLines();
  return unread.length > 0 ? unread : reader.getLines();
}

/** Lines of a document, read line by line (the e2e stub's getText needs a selection). */
function documentLines(doc: vscode.TextDocument): string[] {
  const lines: string[] = [];
  for (let i = 0; i < doc.lineCount; i++) {
    lines.push(doc.lineAt(i).text);
  }
  return lines;
}

/** Find a file by base name: the active editor when it matches, else a workspace search. */
async function findTestFile(
  fileName: string,
): Promise<vscode.TextDocument | undefined> {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const wanted = fileName.replace(/\\/g, '/');
  const editor = vscode.window.activeTextEditor;
  // Exact base-name match: `my-math.test.js` must not match a fix
  // meant for `math.test.js`.
  if (
    editor &&
    (editor.document.fileName.split(/[\\/]/).pop() ?? '') === base
  ) {
    return editor.document;
  }
  // Escape glob metacharacters in the file name itself.
  const globBase = base.replace(/([*?{[\\]])/g, '[$1]');
  const found = await vscode.workspace.findFiles(
    `**/${globBase}`,
    '**/node_modules/**',
    5,
  );
  if (found.length === 0) {
    return undefined;
  }
  // Prefer the candidate whose path matches the failure's path; with
  // several same-named files and no path match, editing the first
  // would risk changing the wrong file.
  const exact = found.filter((uri) =>
    uri.fsPath.replace(/\\/g, '/').endsWith(`/${wanted}`),
  );
  const pick = exact.length === 1 ? exact[0] : found.length === 1 ? found[0] : undefined;
  if (!pick) {
    return undefined;
  }
  return vscode.workspace.openTextDocument(pick);
}

/** Ask Muse for a fix suggestion; `undefined` when there is no key or Muse fails (caller falls back). */
async function suggestFixWithMuse(
  failure: TestFailure,
  testFileText: string,
  secrets?: vscode.SecretStorage,
): Promise<string | undefined> {
  let apiKey: string | undefined;
  try {
    apiKey = (await secrets?.get(MUSE_API_KEY_SECRET))?.trim();
  } catch {
    return undefined;
  }
  if (!apiKey) {
    return undefined;
  }
  const config = vscode.workspace.getConfiguration('blindCoders');
  const answer = await requestMuseExplanation(
    {
      apiKey,
      model: config.get<string>('museModel'),
      baseUrl: config.get<string>('museBaseUrl'),
    },
    { code: testFileText, diagnostic: failure.reason ?? failure.name },
  );
  // A Muse error message is not a suggestion — fall back instead.
  if (
    answer === MUSE_KEY_NEEDED ||
    /^(Muse |Could not reach Muse|The Muse base URL)/.test(answer)
  ) {
    return undefined;
  }
  return answer;
}

/** Apply one suggested edit to its test file; false when the file moved or the line no longer matches. */
async function applyFixEdit(edit: FixEdit): Promise<boolean> {
  const doc = await findTestFile(edit.fileName);
  if (!doc || edit.lineIndex >= doc.lineCount) {
    return false;
  }
  if (doc.lineAt(edit.lineIndex).text !== edit.oldText) {
    return false;
  }
  const range = new vscode.Range(
    new vscode.Position(edit.lineIndex, 0),
    new vscode.Position(edit.lineIndex, edit.oldText.length),
  );
  const workspaceEdit = new vscode.WorkspaceEdit();
  workspaceEdit.set(doc.uri, [new vscode.TextEdit(range, edit.newText)]);
  const applied = await vscode.workspace.applyEdit(workspaceEdit);
  if (!applied) {
    return false;
  }
  // The test runner reads the file from disk: an unsaved buffer edit
  // would re-run the old test and condemn a fix that was never tried.
  return doc.save();
}

/** Suggest a fix for the first failure and wait for the two yeses. */
async function proposeFixForFailure(
  failure: TestFailure,
  outputLines: string[],
  speak: SpeakFn,
  hooks: IntentHooks,
): Promise<void> {
  const doc = failure.file ? await findTestFile(failure.file) : undefined;
  const testFileLines = doc ? documentLines(doc) : undefined;
  let suggestion = tdd.suggestFix(failure, outputLines, testFileLines);
  // No safe automatic fix: ask Muse when a key is stored, else the
  // deterministic explanation stands on its own.
  if (!suggestion.applicable && testFileLines) {
    const museText = await suggestFixWithMuse(
      failure,
      testFileLines.join('\n'),
      hooks.museSecrets,
    );
    if (museText) {
      suggestion = { summary: museText, detail: '', applicable: false };
    }
  }
  await speak(
    tdd.proposeFix(session, failure, suggestion, session.testFileName),
  );
  if (session.phase === 'awaitingFirstYes') {
    // A fix is waiting: bare "yes" / "no" now answer this offer.
    setPendingConfirm('tddFix');
  }
}

/**
 * "Test this function": generate the test sketch, run the tests, and
 * arm the loop. The results are read when the user says "fix this
 * failure" — a test run is async, so the loop continues on the next
 * turn.
 */
export async function testThisFunction(speak: SpeakFn): Promise<void> {
  session = tdd.createTddSession();
  clearPendingConfirm('tddFix');
  awaitingRerunVerdict = false;
  const generated = await generateTestsForFunction(speak);
  if (!generated) {
    return;
  }
  session.testFileName = generated.fileName;
  await runTask('test', speak);
  await speak(
    'Tests started. When they finish, say "fix this failure" and I will read the failure and suggest a fix.',
  );
}

/**
 * "Run the tests and fix what fails": run the tests and arm the loop,
 * without generating anything first.
 */
export async function runTestsAndFix(speak: SpeakFn): Promise<void> {
  session = tdd.createTddSession();
  clearPendingConfirm('tddFix');
  awaitingRerunVerdict = false;
  await runTask('test', speak);
  await speak(
    'Tests started. When they finish, say "fix this failure" and I will read the failure and suggest a fix.',
  );
}

/**
 * "Fix this failure": read the latest test output, speak the summary,
 * and propose a fix for the first failure — or, after a fix was
 * applied and the tests re-ran, deliver the verdict on that fix.
 */
export async function fixThisFailure(
  speak: SpeakFn,
  hooks: IntentHooks,
): Promise<void> {
  const reader = hooks.terminalReader;
  if (!reader) {
    await speak(
      'No terminal output captured yet. Run the tests first, then ask again.',
    );
    return;
  }
  if (
    session.phase === 'awaitingFirstYes' ||
    session.phase === 'awaitingSecondYes'
  ) {
    await speak(
      'A fix is already waiting — say yes to confirm it, or no to cancel.',
    );
    return;
  }

  // Verdict on the re-run after an applied fix: only fresh output
  // counts, so a stale buffer cannot condemn the fix.
  if (awaitingRerunVerdict) {
    const fresh = reader.unreadLines();
    if (fresh.length === 0) {
      await speak(
        'No new test output yet — the tests may still be running. Say "fix this failure" again when they finish.',
      );
      return;
    }
    const verdict = parseTestOutput(fresh);
    if (!verdict.detected) {
      await speak(
        'I could not find any test results in the new output. Say "fix this failure" again once the run finishes.',
      );
      return;
    }
    reader.markAllRead();
    awaitingRerunVerdict = false;
    await speak(formatTestSummary(verdict));
    await speak(tdd.recordFixResult(session, verdict.failed > 0));
    if (session.phase === 'stopped' || verdict.failed === 0) {
      return;
    }
    // Still failing and attempts remain: suggest a new fix.
    if (verdict.failures.length > 0) {
      await proposeFixForFailure(verdict.failures[0], fresh, speak, hooks);
    }
    return;
  }

  const lines = testOutputLines(reader);
  if (lines.length === 0) {
    await speak(
      'No terminal output captured yet. Run the tests first, then ask which tests failed.',
    );
    return;
  }
  const summary = parseTestOutput(lines);
  if (!summary.detected) {
    await speak(
      'I could not find any test results in the terminal output. Run the tests first, then ask again.',
    );
    return;
  }
  await speak(formatTestSummary(summary));
  reader.markAllRead();
  if (summary.failed === 0) {
    await speak('All tests pass — nothing to fix.');
    return;
  }
  if (summary.failures.length === 0) {
    await speak('Tests failed, but I could not read which ones. Run them again and ask me to read the results.');
    return;
  }
  await proposeFixForFailure(summary.failures[0], lines, speak, hooks);
}

/**
 * "Yes": first yes agrees the fix sounds right, second yes applies
 * the edit and re-runs the tests. Nothing is edited before the
 * second yes.
 */
export async function confirmTddFix(speak: SpeakFn): Promise<void> {
  if (session.phase === 'awaitingFirstYes') {
    await speak(tdd.firstYes(session));
    return;
  }
  // Any other exit below leaves nothing waiting.
  clearPendingConfirm('tddFix');
  if (session.phase === 'awaitingSecondYes' && tdd.secondYes(session)) {
    const suggestion = session.suggestion;
    if (!suggestion?.edit) {
      await speak('There is no fix waiting for confirmation.');
      return;
    }
    // Consume the confirmation synchronously: a second "yes" racing
    // this one must not apply the same edit again.
    session.phase = 'idle';
    session.suggestion = undefined;
    const applied = await applyFixEdit(suggestion.edit);
    if (!applied) {
      session = tdd.createTddSession();
      await speak(
        'The fix could not be applied — the test file changed since I suggested it. Nothing was changed.',
      );
      return;
    }
    session.failure = undefined;
    session.suggestion = undefined;
    session.phase = 'idle';
    awaitingRerunVerdict = true;
    await runTask('test', speak);
    await speak(
      'Fix applied. Running the tests again. Say "fix this failure" when they finish and I will tell you whether it worked.',
    );
    return;
  }
  await speak('There is no fix waiting for confirmation.');
}

/** "No": drop a pending fix proposal without changing anything. */
export async function cancelTddFix(speak: SpeakFn): Promise<void> {
  clearPendingConfirm('tddFix');
  await speak(tdd.cancelFix(session));
}
