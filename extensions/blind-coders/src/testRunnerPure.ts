/**
 * Test-runner by voice — pure TypeScript, no VS Code dependency.
 *
 * "Run tests in this file", "run the test named login rejects a bad
 * password", "rerun the failed tests" and "test summary history" all
 * need one decision made without touching the disk: which runner does
 * this project use, and what exact command scopes the run to a file,
 * one test name, or the failures from the last run?
 *
 * Safety model:
 * - A runner we can actually identify (a jest/vitest/mocha/node:test
 *   script or dependency, pytest/go/cargo markers, or the file's own
 *   language) is `known`: its filter flags are documented, so the
 *   command runs at once and is spoken back as it starts.
 * - Anything else is `unknown`: an opaque `npm test` script may ignore
 *   or misread a `-- <file>` filter, and a bare `node --test` guess may
 *   not be how this project runs tests at all. Unknown plans are only
 *   proposals — the handler reads the exact command back and waits for
 *   a spoken yes. Nothing is typed into the terminal before that.
 * - Spoken test names and failure names read back from terminal output
 *   are untrusted text. They are only ever placed inside shell quotes
 *   (single quotes, which are literal in both POSIX shells and
 *   PowerShell; double quotes only when the value has an apostrophe
 *   and nothing a double-quoted string would expand). A value that
 *   cannot be quoted safely is refused, never interpolated raw.
 * - Name filters for jest/vitest/mocha/node/go are regular
 *   expressions, so a spoken name is regex-escaped: "login (admin)"
 *   must match that test, not a pattern the user never said.
 */

import type { TestFailure, TestRunSummary } from './testResults';

export type TestRunnerKind =
  | 'jest'
  | 'vitest'
  | 'mocha'
  | 'node'
  | 'pytest'
  | 'go'
  | 'cargo'
  | 'unknown';

/** What the handler could learn about the workspace without guessing. */
export interface TestWorkspaceHints {
  /** Raw package.json text at the workspace root, when present. */
  packageJson?: string;
  /** Raw pyproject.toml text at the workspace root, when present. */
  pyproject?: string;
  /** Marker files present at the root: go.mod, Cargo.toml, pytest.ini… */
  markerFiles?: string[];
}

export type TestRunScope =
  | { kind: 'file'; file: string }
  | { kind: 'single'; name: string; file?: string }
  | { kind: 'failed'; failures: TestFailure[] };

export interface TestCommandPlan {
  ok: true;
  /** The exact command line for the terminal. */
  command: string;
  runner: TestRunnerKind;
  /**
   * True when the runner (and therefore its filter flags) was really
   * identified. False plans must be confirmed by voice before running.
   */
  known: boolean;
  /** Why the plan is unknown, spoken with the confirmation proposal. */
  reason: string;
  /** Short spoken label, e.g. "tests in src/auth.test.js". */
  label: string;
}

export type TestCommandResult =
  | TestCommandPlan
  | { ok: false; error: string };

/** A proposed unknown test command stops being answerable after this. */
export const TEST_COMMAND_CONFIRM_TTL_MS = 120_000;

export function isTestCommandConfirmExpired(
  proposedAt: number,
  now: number,
): boolean {
  return now - proposedAt > TEST_COMMAND_CONFIRM_TTL_MS;
}

/** Most failed tests one "rerun the failed tests" will re-run. */
export const MAX_RERUN_FAILURES = 5;

/**
 * Quote one argument for the terminal, or return undefined when no
 * quoting is safe in both POSIX shells and PowerShell (the Windows
 * default). Single quotes are literal in both; a value containing an
 * apostrophe falls back to double quotes only when it holds nothing
 * a double-quoted string would expand or terminate (`"`, `$`, backtick,
 * backslash). Newlines and control characters are never quotable —
 * a newline in a terminal is a second command.
 */
export function shellQuote(value: string): string | undefined {
  if (!value || /[\u0000-\u001f\u007f]/.test(value)) {
    return undefined;
  }
  if (!value.includes("'")) {
    return `'${value}'`;
  }
  if (!/["$`\\]/.test(value)) {
    return `"${value}"`;
  }
  return undefined;
}

/** Escape a literal test name for a runner's regex name filter. */
export function escapeTestNamePattern(name: string): string {
  return name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extensionOf(file: string): string {
  const base = file.replace(/\\/g, '/').split('/').pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

/**
 * Validate a workspace-relative test file path. Absolute paths, `..`
 * escapes and protected folders are refused: a spoken name must never
 * point the runner outside the project the user is looking at.
 */
export function validateTestFilePath(
  raw: string,
): { ok: true; file: string } | { ok: false; error: string } {
  const file = raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/+$/, '');
  if (!file || file.length > 300 || /[\u0000-\u001f\u007f]/.test(file)) {
    return { ok: false, error: 'That does not look like a test file path.' };
  }
  if (file.startsWith('/') || /^[a-z]:\//i.test(file)) {
    return {
      ok: false,
      error: 'That is a path outside this project, so I will not run it.',
    };
  }
  const segments = file.split('/');
  if (
    segments.some(
      (segment) =>
        segment === '..' || segment === '.git' || segment === 'node_modules',
    )
  ) {
    return {
      ok: false,
      error: 'That path leaves the project, so I will not run it.',
    };
  }
  return { ok: true, file };
}

interface PackageInfo {
  testScript: string;
  dependencies: Set<string>;
}

function parsePackageJson(text: string | undefined): PackageInfo | undefined {
  if (!text) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(text) as {
      scripts?: Record<string, unknown>;
      dependencies?: Record<string, unknown>;
      devDependencies?: Record<string, unknown>;
    };
    const testScript =
      typeof parsed.scripts?.test === 'string' ? parsed.scripts.test : '';
    const dependencies = new Set([
      ...Object.keys(parsed.dependencies ?? {}),
      ...Object.keys(parsed.devDependencies ?? {}),
    ]);
    return { testScript, dependencies };
  } catch {
    return undefined;
  }
}

export interface DetectedRunner {
  runner: TestRunnerKind;
  known: boolean;
  reason: string;
}

const UNKNOWN_NPM: DetectedRunner = {
  runner: 'unknown',
  known: false,
  reason:
    'I could not tell which test runner this project uses, so I do not ' +
    'know whether it accepts a file or test-name filter',
};

/**
 * Identify the runner from workspace hints and (when there is one) the
 * target file. The file's language wins over the workspace default —
 * a Python test in a jest repo still runs with pytest — while a
 * JavaScript/TypeScript file follows the project's own script and
 * dependencies. An opaque test script (`npm run test:unit && …`) is
 * unknown even when a runner is installed, because appending a filter
 * to `npm test` would not reach that runner.
 */
export function detectTestRunner(
  hints: TestWorkspaceHints,
  file?: string,
): DetectedRunner {
  const markers = new Set(hints.markerFiles ?? []);
  const ext = file ? extensionOf(file) : '';
  if (ext === 'py') {
    const configured =
      markers.has('pytest.ini') ||
      markers.has('setup.cfg') ||
      markers.has('tox.ini') ||
      /\[tool\.pytest/.test(hints.pyproject ?? '');
    return configured
      ? { runner: 'pytest', known: true, reason: '' }
      : {
          runner: 'pytest',
          known: false,
          reason:
            'this project has no pytest configuration I can see, so ' +
            'pytest may not be how its Python tests run',
        };
  }
  if (ext === 'go') {
    return markers.has('go.mod')
      ? { runner: 'go', known: true, reason: '' }
      : {
          runner: 'go',
          known: false,
          reason: 'there is no go.mod here, so go test may not find the package',
        };
  }
  if (ext === 'rs') {
    return markers.has('Cargo.toml')
      ? { runner: 'cargo', known: true, reason: '' }
      : {
          runner: 'cargo',
          known: false,
          reason: 'there is no Cargo.toml here, so cargo test may not work',
        };
  }

  const pkg = parsePackageJson(hints.packageJson);
  if (pkg) {
    const script = pkg.testScript.toLowerCase();
    const scriptRunner: TestRunnerKind | undefined = /\bvitest\b/.test(script)
      ? 'vitest'
      : /\bjest\b/.test(script)
        ? 'jest'
        : /\bmocha\b/.test(script)
          ? 'mocha'
          : /node\s+--test|node:test/.test(script)
            ? 'node'
            : /\bpytest\b/.test(script)
              ? 'pytest'
              : /\bgo\s+test\b/.test(script)
                ? 'go'
                : /\bcargo\s+test\b/.test(script)
                  ? 'cargo'
                  : undefined;
    if (scriptRunner) {
      return { runner: scriptRunner, known: true, reason: '' };
    }
    // No recognisable script: an installed runner is still a real,
    // documented filter interface, but only when there is no test
    // script at all that we would be bypassing.
    if (!pkg.testScript) {
      for (const runner of ['vitest', 'jest', 'mocha'] as const) {
        if (pkg.dependencies.has(runner)) {
          return { runner, known: true, reason: '' };
        }
      }
    }
    return UNKNOWN_NPM;
  }

  if (!file) {
    if (markers.has('Cargo.toml')) {
      return { runner: 'cargo', known: true, reason: '' };
    }
    if (markers.has('go.mod')) {
      return { runner: 'go', known: true, reason: '' };
    }
    if (
      markers.has('pytest.ini') ||
      /\[tool\.pytest/.test(hints.pyproject ?? '')
    ) {
      return { runner: 'pytest', known: true, reason: '' };
    }
  }
  if (ext === 'js' || ext === 'ts' || ext === 'mjs' || ext === 'cjs' ||
      ext === 'jsx' || ext === 'tsx') {
    return {
      runner: 'node',
      known: false,
      reason:
        'this project has no package.json test setup I can see, so ' +
        'the built-in node test runner is only a guess',
    };
  }
  return UNKNOWN_NPM;
}

function plan(
  detected: DetectedRunner,
  command: string,
  label: string,
  unknownReason?: string,
): TestCommandPlan {
  return {
    ok: true,
    command,
    runner: detected.runner,
    known: detected.known && !unknownReason,
    reason: unknownReason ?? detected.reason,
    label,
  };
}

function quoteOrError(
  value: string,
  what: string,
): { quoted: string } | { error: string } {
  const quoted = shellQuote(value);
  return quoted
    ? { quoted }
    : {
        error:
          `I cannot safely put that ${what} into a terminal command, ` +
          'so nothing ran. Try a shorter name without quotes or symbols.',
      };
}

/** Directory part of a relative path ('.' for a root-level file). */
function dirOf(file: string): string {
  const parts = file.split('/');
  return parts.length > 1 ? parts.slice(0, -1).join('/') : '.';
}

/**
 * Build the exact command for a scoped test run, or refuse with a
 * spoken error. The caller runs `known` plans immediately and only
 * proposes `unknown` ones for a spoken yes.
 */
export function buildTestCommand(
  scope: TestRunScope,
  hints: TestWorkspaceHints,
): TestCommandResult {
  // Resolve the target file / names first; every value that reaches
  // the command line is validated and quoted below.
  let file: string | undefined;
  let names: string[] = [];
  if (scope.kind === 'file') {
    const validated = validateTestFilePath(scope.file);
    if (!validated.ok) {
      return validated;
    }
    file = validated.file;
  } else if (scope.kind === 'single') {
    const name = scope.name.trim().replace(/\s+/g, ' ');
    if (!name || name.length > 200) {
      return {
        ok: false,
        error: 'Which test? Say run the test named, then its name.',
      };
    }
    names = [name];
    if (scope.file) {
      const validated = validateTestFilePath(scope.file);
      if (!validated.ok) {
        return validated;
      }
      file = validated.file;
    }
  } else {
    const seen = new Set<string>();
    for (const failure of scope.failures) {
      const name = failure.name.trim().replace(/\s+/g, ' ');
      if (name && name.length <= 200 && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        names.push(name);
      }
      if (names.length >= MAX_RERUN_FAILURES) {
        break;
      }
    }
    if (names.length === 0) {
      return {
        ok: false,
        error:
          'I have no failed test names to rerun. Run the tests first, ' +
          'then say rerun the failed tests.',
      };
    }
    const failureFile = scope.failures.find((f) => f.file)?.file;
    if (failureFile) {
      const validated = validateTestFilePath(failureFile);
      if (validated.ok) {
        file = validated.file;
      }
    }
  }

  const detected = detectTestRunner(hints, file);
  const label =
    scope.kind === 'file'
      ? `tests in ${file}`
      : scope.kind === 'single'
        ? `the test named ${names[0]}`
        : `the ${names.length} failed test${names.length === 1 ? '' : 's'}`;
  const fileArg = file ? quoteOrError(`./${file}`, 'file path') : undefined;
  if (fileArg && 'error' in fileArg) {
    return { ok: false, error: fileArg.error };
  }
  const quotedFile = fileArg?.quoted;
  // Regex name filter shared by jest/vitest/mocha/node (alternation
  // for several failures, each name escaped so it stays literal).
  const namePattern = names.map(escapeTestNamePattern).join('|');
  const patternArg = names.length
    ? quoteOrError(namePattern, 'test name')
    : undefined;
  if (patternArg && 'error' in patternArg) {
    return { ok: false, error: patternArg.error };
  }
  const quotedPattern = patternArg?.quoted;

  switch (detected.runner) {
    case 'jest': {
      const parts = ['npx', '--no-install', 'jest'];
      if (quotedFile && scope.kind !== 'failed') {
        parts.push(quotedFile);
      }
      if (quotedPattern) {
        parts.push('-t', quotedPattern);
      }
      return plan(detected, parts.join(' '), label);
    }
    case 'vitest': {
      const parts = ['npx', '--no-install', 'vitest', 'run'];
      if (quotedFile && scope.kind !== 'failed') {
        parts.push(quotedFile);
      }
      if (quotedPattern) {
        parts.push('-t', quotedPattern);
      }
      return plan(detected, parts.join(' '), label);
    }
    case 'mocha': {
      const parts = ['npx', '--no-install', 'mocha'];
      if (quotedFile && scope.kind !== 'failed') {
        parts.push(quotedFile);
      }
      if (quotedPattern) {
        parts.push('--grep', quotedPattern);
      }
      return plan(detected, parts.join(' '), label);
    }
    case 'node': {
      const parts = ['node', '--test'];
      if (quotedPattern) {
        parts.push('--test-name-pattern', quotedPattern);
      }
      if (quotedFile && scope.kind !== 'failed') {
        parts.push(quotedFile);
      }
      return plan(detected, parts.join(' '), label);
    }
    case 'pytest': {
      if (scope.kind === 'file' && quotedFile) {
        return plan(detected, `python -m pytest ${quotedFile}`, label);
      }
      // A failure with a file and an identifier name reruns by exact
      // node id; anything else goes through -k, where the spoken
      // words become an AND of substrings ("login rejects" matches a
      // test whose name contains both).
      if (scope.kind === 'failed' && file) {
        const nodeIds: string[] = [];
        for (const failure of scope.failures.slice(0, MAX_RERUN_FAILURES)) {
          if (
            failure.file &&
            /^[A-Za-z_][A-Za-z0-9_]*$/.test(failure.name.trim())
          ) {
            const validated = validateTestFilePath(failure.file);
            if (validated.ok) {
              nodeIds.push(`./${validated.file}::${failure.name.trim()}`);
            }
          }
        }
        if (nodeIds.length > 0) {
          const quoted: string[] = [];
          for (const nodeId of nodeIds) {
            const arg = quoteOrError(nodeId, 'test name');
            if ('error' in arg) {
              return { ok: false, error: arg.error };
            }
            quoted.push(arg.quoted);
          }
          return plan(
            detected,
            `python -m pytest ${quoted.join(' ')}`,
            label,
          );
        }
      }
      if (
        scope.kind === 'single' &&
        file &&
        /^[A-Za-z_][A-Za-z0-9_]*$/.test(names[0])
      ) {
        const arg = quoteOrError(`./${file}::${names[0]}`, 'test name');
        if ('error' in arg) {
          return { ok: false, error: arg.error };
        }
        return plan(detected, `python -m pytest ${arg.quoted}`, label);
      }
      const expression = names
        .map((name) =>
          name
            .split(/[^A-Za-z0-9_]+/)
            .filter((token) => token && !/^(and|or|not)$/i.test(token))
            .join(' and '),
        )
        .filter(Boolean)
        .join(' or ');
      if (!expression) {
        return {
          ok: false,
          error: 'That test name has no words pytest can search for.',
        };
      }
      const arg = quoteOrError(expression, 'test name');
      if ('error' in arg) {
        return { ok: false, error: arg.error };
      }
      const parts = ['python', '-m', 'pytest'];
      if (quotedFile && scope.kind === 'single') {
        parts.push(quotedFile);
      }
      parts.push('-k', arg.quoted);
      return plan(detected, parts.join(' '), label);
    }
    case 'go': {
      const pkg = file ? `./${dirOf(file)}` : './...';
      const pkgArg = quoteOrError(pkg === './.' ? '.' : pkg, 'package path');
      if ('error' in pkgArg) {
        return { ok: false, error: pkgArg.error };
      }
      if (scope.kind === 'file') {
        return plan(
          detected,
          `go test ${pkgArg.quoted} -v`,
          label,
          'go test runs a whole package, not one file, so this runs ' +
            'every test in that folder',
        );
      }
      const runPattern = `^(${names.map(escapeTestNamePattern).join('|')})$`;
      const arg = quoteOrError(runPattern, 'test name');
      if ('error' in arg) {
        return { ok: false, error: arg.error };
      }
      return plan(
        detected,
        `go test ${pkgArg.quoted} -run ${arg.quoted} -v`,
        label,
      );
    }
    case 'cargo': {
      if (scope.kind === 'file' && file) {
        // tests/<name>.rs is an integration-test target cargo can
        // scope to; any other file cannot be scoped, so the whole
        // crate is only a proposal.
        const integration = /^tests\/([^/]+)\.rs$/.exec(file);
        if (integration) {
          const arg = quoteOrError(integration[1], 'test target');
          if ('error' in arg) {
            return { ok: false, error: arg.error };
          }
          return plan(detected, `cargo test --test ${arg.quoted}`, label);
        }
        return plan(
          detected,
          'cargo test',
          label,
          'cargo cannot run the tests of one source file, so this ' +
            'runs the whole crate',
        );
      }
      // Cargo takes one substring filter; several failures run one
      // after another, separated so one failure does not stop the rest.
      const commands: string[] = [];
      for (const name of names) {
        const arg = quoteOrError(name, 'test name');
        if ('error' in arg) {
          return { ok: false, error: arg.error };
        }
        commands.push(`cargo test ${arg.quoted}`);
      }
      return plan(detected, commands.join(' ; '), label);
    }
    case 'unknown': {
      const parts = ['npm', 'test', '--'];
      if (scope.kind === 'file' && quotedFile) {
        parts.push(quotedFile);
      } else if (quotedPattern) {
        parts.push('-t', quotedPattern);
      }
      return plan(detected, parts.join(' '), label);
    }
  }
}

// ---------------------------------------------------------------------------
// Test summary history
// ---------------------------------------------------------------------------

/** workspaceState key the handler persists test history under. */
export const TEST_HISTORY_STATE_KEY = 'blindCoders.testHistory';

/** How many past runs are remembered (spoken list caps lower). */
export const MAX_TEST_HISTORY = 10;

/** Most runs one spoken history answer names. */
export const MAX_SPOKEN_HISTORY = 5;

export interface TestHistoryEntry {
  /** When the run started (or its summary was captured), epoch ms. */
  at: number;
  /** Spoken label: "tests in src/auth.test.js", "test run", … */
  label: string;
  /** The command that was run, when we started it. */
  command?: string;
  passed?: number;
  failed?: number;
  skipped?: number;
  total?: number;
  /** Failing test names, capped like the summary parser caps them. */
  failures?: string[];
  /** Summary fingerprint, so re-asking never records the same run twice. */
  fingerprint?: string;
}

function cleanCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : undefined;
}

/** Sanitise persisted history (workspaceState is untrusted JSON). */
export function sanitizeTestHistory(raw: unknown): TestHistoryEntry[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const entries: TestHistoryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const record = item as Record<string, unknown>;
    const at = cleanCount(record.at);
    const label =
      typeof record.label === 'string' ? record.label.trim().slice(0, 200) : '';
    if (at === undefined || !label) {
      continue;
    }
    const entry: TestHistoryEntry = { at, label };
    if (typeof record.command === 'string' && record.command.trim()) {
      entry.command = record.command.trim().slice(0, 500);
    }
    entry.passed = cleanCount(record.passed);
    entry.failed = cleanCount(record.failed);
    entry.skipped = cleanCount(record.skipped);
    entry.total = cleanCount(record.total);
    if (Array.isArray(record.failures)) {
      entry.failures = record.failures
        .filter((name): name is string => typeof name === 'string')
        .map((name) => name.trim().slice(0, 200))
        .filter(Boolean)
        .slice(0, 10);
    }
    if (typeof record.fingerprint === 'string' && record.fingerprint) {
      entry.fingerprint = record.fingerprint.slice(0, 100);
    }
    entries.push(entry);
  }
  return entries.slice(-MAX_TEST_HISTORY);
}

/** Record a run we just started; its summary is filled in when captured. */
export function recordTestRun(
  entries: TestHistoryEntry[],
  label: string,
  command: string,
  at: number,
): TestHistoryEntry[] {
  return [...entries, { at, label, command }].slice(-MAX_TEST_HISTORY);
}

/**
 * Fingerprint a parsed summary by its content (counts, failing names,
 * files and reasons) — not by the whole terminal buffer, which grows
 * with unrelated output and would make the same run look new.
 */
export function fingerprintTestSummary(summary: TestRunSummary): string {
  const material = [
    summary.passed,
    summary.failed,
    summary.skipped,
    summary.total,
    ...summary.failures.map(
      (f) => `${f.name}|${f.file ?? ''}|${f.line ?? ''}|${f.reason ?? ''}`,
    ),
    ...summary.suitesFailed,
  ].join('\n');
  let hash = 5381;
  for (let i = 0; i < material.length; i++) {
    hash = ((hash << 5) + hash + material.charCodeAt(i)) >>> 0;
  }
  return `t${hash.toString(36)}-${material.length}`;
}

/**
 * Attach a captured summary to history. A pending run we started is
 * completed in place (even when its summary matches the run before —
 * it really did run again); with no pending run, a summary identical
 * to the last recorded one is the same output re-asked about and is
 * not recorded twice. Returns the (possibly unchanged) history.
 */
export function recordTestSummary(
  entries: TestHistoryEntry[],
  summary: TestRunSummary,
  at: number,
): TestHistoryEntry[] {
  if (!summary.detected) {
    return entries;
  }
  const fingerprint = fingerprintTestSummary(summary);
  const fill = (entry: TestHistoryEntry): TestHistoryEntry => ({
    ...entry,
    passed: summary.passed,
    failed: summary.failed,
    skipped: summary.skipped,
    total: summary.total,
    failures: summary.failures.map((f) => f.name).slice(0, 10),
    fingerprint,
  });
  const last = entries[entries.length - 1];
  if (last && last.fingerprint === undefined) {
    return [...entries.slice(0, -1), fill(last)];
  }
  if (last && last.fingerprint === fingerprint) {
    return entries;
  }
  return [...entries, fill({ at, label: 'test run' })].slice(
    -MAX_TEST_HISTORY,
  );
}

function relativeTime(at: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - at) / 60_000);
  if (minutes < 1) {
    return 'just now';
  }
  if (minutes < 60) {
    return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  }
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

function formatHistoryEntry(entry: TestHistoryEntry, now: number): string {
  const when = relativeTime(entry.at, now);
  if (entry.fingerprint === undefined) {
    return `${entry.label}, ${when}, started, no summary captured yet`;
  }
  const parts = [
    `${entry.failed ?? 0} failed`,
    `${entry.passed ?? 0} passed`,
  ];
  if ((entry.skipped ?? 0) > 0) {
    parts.push(`${entry.skipped} skipped`);
  }
  let text = `${entry.label}, ${when}: ${parts.join(', ')}`;
  if ((entry.total ?? 0) > 0) {
    text += `, ${entry.total} total`;
  }
  if (entry.failures && entry.failures.length > 0) {
    const named = entry.failures.slice(0, 3).join(', ');
    const extra = entry.failures.length - Math.min(3, entry.failures.length);
    text += `. Failed: ${named}${extra > 0 ? `, and ${extra} more` : ''}`;
  }
  return text;
}

/** Spoken test summary history, most recent first. */
export function formatTestHistory(
  entries: TestHistoryEntry[],
  now: number = Date.now(),
): string {
  if (entries.length === 0) {
    return (
      'No test history yet. Say run tests, or run tests in this file, ' +
      'then ask for the test summary history.'
    );
  }
  const shown = [...entries].reverse().slice(0, MAX_SPOKEN_HISTORY);
  const lines = shown.map(
    (entry, index) =>
      `${index === 0 ? 'Most recent' : `Before that`}: ` +
      `${formatHistoryEntry(entry, now)}.`,
  );
  const extra = entries.length - shown.length;
  return (
    `Test summary history, ${entries.length} ` +
    `run${entries.length === 1 ? '' : 's'} remembered. ${lines.join(' ')}` +
    (extra > 0 ? ` And ${extra} older.` : '')
  );
}
