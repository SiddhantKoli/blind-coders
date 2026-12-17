/**
 * Test-runner-by-voice handlers — run tests in a file, run one test
 * by name, rerun the failed tests, and speak the test summary history.
 *
 * Safety model (command building lives in testRunnerPure.ts):
 * - A plan whose runner was really identified runs at once in the
 *   active terminal, spoken back exactly as it starts.
 * - A plan whose runner is unknown (an opaque `npm test` script, no
 *   pytest configuration, cargo/go that cannot scope to one file) is
 *   only a proposal: the exact command and the reason are read back
 *   and nothing is typed into the terminal until a spoken yes. The
 *   proposal expires, a new proposal replaces the old, and the
 *   command is re-classified by the terminal safety classifier at
 *   confirm time as a second check.
 * - A spoken file name is resolved against the workspace like
 *   "open file" (fuzzy, test files preferred); an ambiguous or
 *   missing name runs nothing and says so — never a guessed file.
 * - History is persisted in workspaceState (last 10 runs). A run we
 *   start is recorded immediately; its summary is harvested from the
 *   captured terminal output the next time the user asks which tests
 *   failed, for the history, or to rerun the failures — the same
 *   output asked about twice is recorded once.
 */

import * as vscode from 'vscode';
import {
  buildTestCommand,
  formatTestHistory,
  isTestCommandConfirmExpired,
  recordTestRun,
  recordTestSummary,
  sanitizeTestHistory,
  TEST_HISTORY_STATE_KEY,
} from './testRunnerPure';
import type {
  TestCommandPlan,
  TestHistoryEntry,
  TestRunScope,
  TestWorkspaceHints,
} from './testRunnerPure';
import { parseTestOutput } from './testResults';
import type { TestFailure, TestRunSummary } from './testResults';
import type { TerminalReaderLike } from './terminal';
import { classifyTerminalCommand } from './terminalVoicePure';
import { clearPendingConfirm, setPendingConfirm } from './pendingConfirm';
import {
  MIN_FILE_MATCH_SCORE,
  rankFileMatches,
  resolveFileMatch,
  resolveRankedFileMatch,
} from './fileExplorer';
import { sessionTracker } from './sessionRecap';

export type SpeakFn = (text: string) => Promise<void>;

/** workspaceState shape (context.workspaceState from extension.ts). */
export interface TestHistoryStore {
  get(key: string): unknown;
  update(key: string, value: unknown): PromiseLike<void>;
}

export interface TestRunnerDeps {
  store?: TestHistoryStore;
  reader?: TerminalReaderLike;
}

interface PendingTestCommand {
  plan: TestCommandPlan;
  proposedAt: number;
}

let pending: PendingTestCommand | undefined;
/** History fallback when no workspaceState store was supplied. */
let memoryHistory: TestHistoryEntry[] = [];

/** Drop any pending proposal (extension deactivation, tests). */
export function clearPendingTestCommand(): void {
  pending = undefined;
  clearPendingConfirm('testCommand');
}

/** Reset pending + in-memory history (tests only). */
export function resetTestRunnerStateForTests(): void {
  clearPendingTestCommand();
  memoryHistory = [];
}

function loadHistory(store?: TestHistoryStore): TestHistoryEntry[] {
  return store
    ? sanitizeTestHistory(store.get(TEST_HISTORY_STATE_KEY))
    : [...memoryHistory];
}

async function saveHistory(
  store: TestHistoryStore | undefined,
  entries: TestHistoryEntry[],
): Promise<void> {
  if (store) {
    await store.update(TEST_HISTORY_STATE_KEY, entries);
  } else {
    memoryHistory = [...entries];
  }
}

/**
 * Parse the captured terminal output and, when it holds a test
 * summary, fold it into history (once — see recordTestSummary).
 * Returns the summary and the up-to-date history.
 */
export async function recordCapturedSummary(
  summary: TestRunSummary,
  deps: TestRunnerDeps,
): Promise<TestHistoryEntry[]> {
  const entries = loadHistory(deps.store);
  if (!summary.detected) {
    return entries;
  }
  const updated = recordTestSummary(entries, summary, Date.now());
  if (JSON.stringify(updated) !== JSON.stringify(entries)) {
    await saveHistory(deps.store, updated);
  }
  return updated;
}

export async function harvestTestSummary(
  deps: TestRunnerDeps,
): Promise<{ summary?: TestRunSummary; entries: TestHistoryEntry[] }> {
  const lines = deps.reader?.getLines() ?? [];
  if (lines.length === 0) {
    return { entries: loadHistory(deps.store) };
  }
  const summary = parseTestOutput(lines);
  if (!summary.detected) {
    return { entries: loadHistory(deps.store) };
  }
  return { summary, entries: await recordCapturedSummary(summary, deps) };
}

/** The workspace folder test commands act on (active file's, else first). */
function workspaceRoot(): vscode.WorkspaceFolder | undefined {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return undefined;
  }
  const active = vscode.window.activeTextEditor?.document.uri;
  if (active && active.scheme === 'file') {
    const containing = folders.find(
      (folder) =>
        active.fsPath === folder.uri.fsPath ||
        active.fsPath.startsWith(`${folder.uri.fsPath}/`) ||
        active.fsPath.startsWith(`${folder.uri.fsPath}\\`),
    );
    if (containing) {
      return containing;
    }
  }
  return folders[0];
}

function relativeLabel(
  uri: vscode.Uri,
  root: vscode.WorkspaceFolder,
): string {
  const fsPath = uri.fsPath.replace(/\\/g, '/');
  const rootPath = root.uri.fsPath.replace(/\\/g, '/').replace(/\/$/, '');
  if (fsPath.startsWith(`${rootPath}/`)) {
    return fsPath.slice(rootPath.length + 1);
  }
  return '';
}

async function readRootText(
  root: vscode.WorkspaceFolder,
  name: string,
): Promise<string | undefined> {
  try {
    const bytes = await vscode.workspace.fs.readFile(
      vscode.Uri.joinPath(root.uri, name),
    );
    return new TextDecoder().decode(bytes).slice(0, 100_000);
  } catch {
    return undefined;
  }
}

/** Runner hints from the workspace root: package.json, markers, pyproject. */
async function loadHints(
  root: vscode.WorkspaceFolder,
): Promise<TestWorkspaceHints> {
  const markerNames = [
    'go.mod',
    'Cargo.toml',
    'pytest.ini',
    'setup.cfg',
    'tox.ini',
  ];
  const [packageJson, pyproject, ...markers] = await Promise.all([
    readRootText(root, 'package.json'),
    readRootText(root, 'pyproject.toml'),
    ...markerNames.map(async (name) => {
      try {
        await vscode.workspace.fs.stat(vscode.Uri.joinPath(root.uri, name));
        return name;
      } catch {
        return undefined;
      }
    }),
  ]);
  return {
    packageJson,
    pyproject,
    markerFiles: markers.filter((name): name is string => Boolean(name)),
  };
}

/** Does this path look like a test file (any supported runner)? */
export function isTestFilePath(relativePath: string): boolean {
  const file = relativePath.replace(/\\/g, '/');
  const base = file.split('/').pop() ?? '';
  return (
    /\.(test|spec)\.[a-z]+$/i.test(base) ||
    /^test_.+\.py$/i.test(base) ||
    /_test\.(py|go)$/i.test(base) ||
    /(^|\/)(tests?|__tests__)\//.test(file)
  );
}

type FileResolution =
  | { kind: 'found'; file: string }
  | { kind: 'ambiguous'; candidates: string[] }
  | { kind: 'missing'; suggestion?: string };

/**
 * Resolve a spoken file name for a test run. An exact workspace path
 * wins as said; otherwise test files are preferred over source files
 * ("run tests in auth" means auth.test.js, not auth.js), and the
 * usual ambiguity rule applies within the preferred set.
 */
async function resolveTestFile(
  query: string,
  root: vscode.WorkspaceFolder,
): Promise<FileResolution> {
  const uris = await vscode.workspace.findFiles(
    '**/*',
    '**/{node_modules,.git}/**',
    2000,
  );
  const paths = [
    ...new Set(
      uris
        .map((uri) => relativeLabel(uri, root))
        .filter((label) => label && !label.startsWith('..')),
    ),
  ].sort();
  const wanted = query.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  const exact = paths.find(
    (path) => path.toLowerCase() === wanted.toLowerCase(),
  );
  if (exact) {
    return { kind: 'found', file: exact };
  }
  const testPaths = paths.filter(isTestFilePath);
  const rankedTests = rankFileMatches(query, testPaths);
  if (rankedTests[0] && rankedTests[0].score >= MIN_FILE_MATCH_SCORE) {
    const resolution = resolveRankedFileMatch(rankedTests);
    if (resolution.kind === 'found') {
      return { kind: 'found', file: resolution.path };
    }
    if (resolution.kind === 'ambiguous') {
      return {
        kind: 'ambiguous',
        candidates: resolution.candidates.map((c) => c.path),
      };
    }
  }
  const resolution = resolveFileMatch(query, paths);
  if (resolution.kind === 'found') {
    return { kind: 'found', file: resolution.path };
  }
  if (resolution.kind === 'ambiguous') {
    return {
      kind: 'ambiguous',
      candidates: resolution.candidates.map((c) => c.path),
    };
  }
  return { kind: 'missing', suggestion: resolution.suggestion };
}

async function speakUnresolvedFile(
  query: string,
  resolution: Exclude<FileResolution, { kind: 'found' }>,
  speak: SpeakFn,
): Promise<void> {
  if (resolution.kind === 'ambiguous') {
    await speak(
      `More than one file matches "${query.trim()}": ` +
        `${resolution.candidates.join(', ')}. ` +
        'Say run tests in, then the fuller name, for example with its folder. ' +
        'Nothing ran.',
    );
    return;
  }
  await speak(
    `I could not find a test file matching "${query.trim()}".` +
      (resolution.suggestion
        ? ` The closest is ${resolution.suggestion}.`
        : '') +
      ' Nothing ran.',
  );
}

async function executePlan(
  plan: TestCommandPlan,
  speak: SpeakFn,
  deps: TestRunnerDeps,
): Promise<void> {
  const terminal =
    vscode.window.activeTerminal ??
    vscode.window.createTerminal('Blind Coders');
  terminal.show();
  terminal.sendText(plan.command);
  sessionTracker.recordTestRun();
  const entries = recordTestRun(
    loadHistory(deps.store),
    plan.label,
    plan.command,
    Date.now(),
  );
  await saveHistory(deps.store, entries);
  await speak(
    `Running ${plan.label}: ${plan.command}. ` +
      'When it finishes, say "which tests failed" for the summary, ' +
      '"rerun the failed tests", or "test summary history".',
  );
}

/**
 * Run a built plan, or propose it when it must be confirmed first:
 * an unknown runner, or a command the terminal classifier calls
 * destructive (a failure name that reads like a shell command is
 * never run on trust). Denylisted commands are refused outright.
 */
async function runOrPropose(
  plan: TestCommandPlan,
  speak: SpeakFn,
  deps: TestRunnerDeps,
): Promise<void> {
  const verdict = classifyTerminalCommand(plan.command);
  if (verdict.level === 'blocked') {
    clearPendingTestCommand();
    await speak(
      `I will not run that by voice: ${verdict.reason}. ` +
        'Nothing was typed into the terminal.',
    );
    return;
  }
  if (!plan.known || verdict.level === 'destructive') {
    pending = { plan, proposedAt: Date.now() };
    setPendingConfirm('testCommand');
    const reason =
      verdict.level === 'destructive'
        ? `that command looks destructive: ${verdict.reason}`
        : plan.reason;
    await speak(
      `Before I run ${plan.label}: ${reason}. ` +
        `The command is: ${plan.command}. ` +
        'Say yes to run it, or no to cancel. Nothing has run yet.',
    );
    return;
  }
  clearPendingTestCommand();
  await executePlan(plan, speak, deps);
}

async function buildAndRun(
  scope: TestRunScope,
  root: vscode.WorkspaceFolder,
  speak: SpeakFn,
  deps: TestRunnerDeps,
): Promise<void> {
  const hints = await loadHints(root);
  const result = buildTestCommand(scope, hints);
  if (!result.ok) {
    await speak(result.error);
    return;
  }
  await runOrPropose(result, speak, deps);
}

const NO_WORKSPACE =
  'No project folder is open. Open a folder first, then ask me to run its tests.';

/** "run tests in this file" / "run tests in auth.test.js". */
export async function runTestsInFile(
  fileQuery: string | undefined,
  speak: SpeakFn,
  deps: TestRunnerDeps = {},
): Promise<void> {
  const root = workspaceRoot();
  if (!root) {
    await speak(NO_WORKSPACE);
    return;
  }
  let file: string;
  if (fileQuery?.trim()) {
    const resolution = await resolveTestFile(fileQuery, root);
    if (resolution.kind !== 'found') {
      await speakUnresolvedFile(fileQuery, resolution, speak);
      return;
    }
    file = resolution.file;
  } else {
    const editor = vscode.window.activeTextEditor;
    file = editor ? relativeLabel(editor.document.uri, root) : '';
    if (!file) {
      await speak(
        'No file from this project is open. Open a test file, or say ' +
          'run tests in, then the file name.',
      );
      return;
    }
  }
  await buildAndRun({ kind: 'file', file }, root, speak, deps);
}

/** "run the test named login rejects a bad password" (optionally in a file). */
export async function runSingleTest(
  name: string,
  fileQuery: string | undefined,
  speak: SpeakFn,
  deps: TestRunnerDeps = {},
): Promise<void> {
  const root = workspaceRoot();
  if (!root) {
    await speak(NO_WORKSPACE);
    return;
  }
  let file: string | undefined;
  if (fileQuery?.trim()) {
    const resolution = await resolveTestFile(fileQuery, root);
    if (resolution.kind !== 'found') {
      await speakUnresolvedFile(fileQuery, resolution, speak);
      return;
    }
    file = resolution.file;
  } else {
    // The open test file scopes the search; an open source file only
    // tells us the language, so it is not passed as a filter.
    const editor = vscode.window.activeTextEditor;
    const active = editor ? relativeLabel(editor.document.uri, root) : '';
    if (active && isTestFilePath(active)) {
      file = active;
    }
  }
  await buildAndRun({ kind: 'single', name, file }, root, speak, deps);
}

/** "rerun the failed tests" — from captured output, else from history. */
export async function rerunFailedTests(
  speak: SpeakFn,
  deps: TestRunnerDeps = {},
): Promise<void> {
  const root = workspaceRoot();
  if (!root) {
    await speak(NO_WORKSPACE);
    return;
  }
  const { summary, entries } = await harvestTestSummary(deps);
  let failures: TestFailure[] = [];
  if (summary && summary.failed > 0) {
    failures = summary.failures;
    if (failures.length === 0) {
      await speak(
        `The last run had ${summary.failed} failed, but I could not ` +
          'capture their names, so I cannot rerun just those. ' +
          'Say run tests to run the whole suite.',
      );
      return;
    }
  } else if (summary && summary.detected && summary.total > 0) {
    await speak(
      'The last test run had no failures, so there is nothing to rerun. ' +
        'Say run tests to run the whole suite.',
    );
    return;
  } else {
    const lastWithFailures = [...entries]
      .reverse()
      .find((entry) => entry.failures && entry.failures.length > 0);
    failures = (lastWithFailures?.failures ?? []).map((name) => ({ name }));
  }
  if (failures.length === 0) {
    await speak(
      'I have no failed tests to rerun yet. Run the tests first, ' +
        'then say rerun the failed tests.',
    );
    return;
  }
  await buildAndRun({ kind: 'failed', failures }, root, speak, deps);
}

/** "test summary history" — harvest first, then speak recent runs. */
export async function testSummaryHistory(
  speak: SpeakFn,
  deps: TestRunnerDeps = {},
): Promise<void> {
  const { entries } = await harvestTestSummary(deps);
  await speak(formatTestHistory(entries));
}

/** "yes" after an unknown-command proposal — re-check, then run. */
export async function confirmTestCommand(
  speak: SpeakFn,
  deps: TestRunnerDeps = {},
): Promise<void> {
  const proposal = pending;
  clearPendingTestCommand();
  if (!proposal) {
    await speak(
      'Nothing is waiting for a yes. Say run tests in this file, or ' +
        'run the test named, then its name.',
    );
    return;
  }
  if (isTestCommandConfirmExpired(proposal.proposedAt, Date.now())) {
    await speak(
      'That proposal has expired, so nothing ran. Ask again and say ' +
        'yes while it is fresh.',
    );
    return;
  }
  // Second check at the moment of execution: a denylisted command
  // must not run even if it somehow reached a proposal.
  if (classifyTerminalCommand(proposal.plan.command).level === 'blocked') {
    await speak('I will not run that by voice. Nothing was typed into the terminal.');
    return;
  }
  await executePlan(proposal.plan, speak, deps);
}

/** "no" after an unknown-command proposal — drop it, run nothing. */
export async function cancelTestCommand(speak: SpeakFn): Promise<void> {
  const proposal = pending;
  clearPendingTestCommand();
  if (!proposal) {
    await speak('Nothing is waiting for a yes or no. Nothing ran.');
    return;
  }
  await speak(
    `Cancelled — ${proposal.plan.label} will not run. ` +
      `The command was: ${proposal.plan.command}.`,
  );
}
