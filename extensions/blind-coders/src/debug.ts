/**
  * Voice debugging — handlers for the debug intents (debug.ts).
  *
  * Uses the REAL VS Code debug API (vscode.debug): breakpoints, launch
  * configs, stepping and evaluate. Every handler ends with a spoken
  * confirmation (or a clear spoken reason why it could not run), and none
  * of them ever throws out to the caller — a missing session, a missing
  * launch config or a failed evaluate is reported aloud, not crashed on.
  *
  * No Gradium key is involved here: debugging works with no key at all.
  */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  addWatchExpression,
  fallbackLaunchConfigForFile,
  firstThreadId,
  formatBreakpointList,
  formatCallStack,
  formatDebugValue,
  formatVariables,
  formatWatchList,
  isValidBreakpointLine,
  parseScopes,
  parseStackFrames,
  parseVariables,
  pickLaunchConfig,
  pickVariableScope,
  removeWatchExpression,
  topFrameId,
  type BreakpointInfo,
  type StackFrameInfo,
  type WatchResult,
} from './debugPure';

/** The debug-step kinds the parser can produce. */
export type DebugStep = 'over' | 'into' | 'out';

const STEP_COMMANDS: Record<DebugStep, string> = {
  over: 'workbench.action.debug.stepOver',
  into: 'workbench.action.debug.stepInto',
  out: 'workbench.action.debug.stepOut',
};

const STEP_LABELS: Record<DebugStep, string> = {
  over: 'Stepped over.',
  into: 'Stepped into.',
  out: 'Stepped out.',
};

/** The active editor's cursor line (1-based) and document, or undefined. */
function cursorLocation():
  | { uri: vscode.Uri; line: number; fileName: string }
  | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return undefined;
  }
  return {
    uri: editor.document.uri,
    line: editor.selection.active.line + 1,
    fileName: editor.document.fileName.split(/[\\/]/).pop() ?? 'file',
  };
}

/** Find the breakpoint (if any) on a given file + 1-based line. */
function breakpointOnLine(
  uri: vscode.Uri,
  line: number,
): vscode.SourceBreakpoint | undefined {
  return vscode.debug.breakpoints.find(
    (bp): bp is vscode.SourceBreakpoint =>
      bp instanceof vscode.SourceBreakpoint &&
      bp.location.uri.fsPath === uri.fsPath &&
      bp.location.range.start.line === line - 1,
  );
}

/** "set a breakpoint on this line" — add one at the cursor line. */
export async function setBreakpointAtCursor(speak: SpeakFn): Promise<void> {
  const loc = cursorLocation();
  if (!loc) {
    await speak('No file is open.');
    return;
  }
  const existing = breakpointOnLine(loc.uri, loc.line);
  if (existing) {
    await speak(
      existing.enabled
        ? `There is already a breakpoint on line ${loc.line}.`
        : `There is already a breakpoint on line ${loc.line}, but it is disabled.`,
    );
    return;
  }
  const position = new vscode.Position(loc.line - 1, 0);
  vscode.debug.addBreakpoints([
    new vscode.SourceBreakpoint(new vscode.Location(loc.uri, position)),
  ]);
  await speak(`Breakpoint set on line ${loc.line} of ${loc.fileName}.`);
}

/** "remove breakpoint" — remove the breakpoint on the cursor line. */
export async function removeBreakpointAtCursor(
  speak: SpeakFn,
): Promise<void> {
  const loc = cursorLocation();
  if (!loc) {
    await speak('No file is open.');
    return;
  }
  const existing = breakpointOnLine(loc.uri, loc.line);
  if (!existing) {
    await speak(`No breakpoint on line ${loc.line}.`);
    return;
  }
  vscode.debug.removeBreakpoints([existing]);
  await speak(`Breakpoint on line ${loc.line} removed.`);
}

/** "list breakpoints" — speak the count and where they are. */
export async function listBreakpoints(speak: SpeakFn): Promise<void> {
  await speak(formatBreakpointList(vscode.debug.breakpoints.map(toInfo)));
}

function toInfo(bp: vscode.Breakpoint): BreakpointInfo {
  if (bp instanceof vscode.SourceBreakpoint) {
    return {
      file: bp.location.uri.fsPath.split(/[\/]/).pop(),
      line: bp.location.range.start.line + 1,
      enabled: bp.enabled,
      condition: bp.condition,
    };
  }
  if (bp instanceof vscode.FunctionBreakpoint) {
    return { functionName: bp.functionName, enabled: bp.enabled };
  }
  return { enabled: bp.enabled };
}

/**
  * "break when count is over 10" / "stop here only when x equals y" —
  * set a breakpoint on the cursor line that only breaks when the
  * condition holds. The condition is the spoken expression parsed by
  * parser.parseCondition (e.g. "count > 10"); VS Code passes it to the
  * debug adapter as a DebugProtocol conditional breakpoint, so the
  * adapter — not this extension — evaluates it. Replacing an existing
  * plain breakpoint on the same line keeps one breakpoint per line.
  */
export async function setConditionalBreakpointAtCursor(
  condition: string,
  speak: SpeakFn,
): Promise<void> {
  const trimmed = condition.trim();
  if (!trimmed) {
    await speak(
      'What condition? Say break when, followed by the condition.',
    );
    return;
  }
  const loc = cursorLocation();
  if (!loc) {
    await speak('No file is open.');
    return;
  }
  const existing = breakpointOnLine(loc.uri, loc.line);
  if (existing?.condition === trimmed) {
    await speak(`Line ${loc.line} already breaks only when ${trimmed}.`);
    return;
  }
  if (existing) {
    vscode.debug.removeBreakpoints([existing]);
  }
  const position = new vscode.Position(loc.line - 1, 0);
  vscode.debug.addBreakpoints([
    new vscode.SourceBreakpoint(
      new vscode.Location(loc.uri, position),
      true,
      trimmed,
    ),
  ]);
  await speak(
    `Breakpoint on line ${loc.line} of ${loc.fileName} now breaks only when ${trimmed}.`,
  );
}

/** "list conditional breakpoints" — only the ones with a condition. */
export async function listConditionalBreakpoints(
  speak: SpeakFn,
): Promise<void> {
  const conditional = vscode.debug.breakpoints
    .filter(
      (bp): bp is vscode.SourceBreakpoint =>
        bp instanceof vscode.SourceBreakpoint && !!bp.condition,
    )
    .map(toInfo);
  await speak(formatBreakpointList(conditional, true));
}

/**
  * "remove the condition" — keep the breakpoint on the cursor line, but
  * drop its condition so it breaks every time. Says so when there is no
  * breakpoint, or the breakpoint has no condition to remove.
  */
export async function removeBreakpointConditionAtCursor(
  speak: SpeakFn,
): Promise<void> {
  const loc = cursorLocation();
  if (!loc) {
    await speak('No file is open.');
    return;
  }
  const existing = breakpointOnLine(loc.uri, loc.line);
  if (!existing) {
    await speak(`No breakpoint on line ${loc.line}.`);
    return;
  }
  if (!existing.condition) {
    await speak(`The breakpoint on line ${loc.line} has no condition.`);
    return;
  }
  vscode.debug.removeBreakpoints([existing]);
  const position = new vscode.Position(loc.line - 1, 0);
  vscode.debug.addBreakpoints([
    new vscode.SourceBreakpoint(
      new vscode.Location(loc.uri, position),
      existing.enabled,
    ),
  ]);
  await speak(
    `Condition removed from the breakpoint on line ${loc.line}. It now breaks every time.`,
  );
}

/**
  * Build a fallback launch configuration from the active file when the
  * workspace has no launch.json. Returns undefined when no config can be
  * built (no active file, or an unsupported language) — the caller speaks
  * that case instead of starting something wrong.
  */
export function buildFallbackLaunchConfig():
  | vscode.DebugConfiguration
  | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return undefined;
  }
  return fallbackLaunchConfigForFile(editor.document.fileName) as
    | vscode.DebugConfiguration
    | undefined;
}

/**
  * "start debugging" — use the workspace launch config if one exists,
  * otherwise generate one from the active file (Node / Python). Speaks
  * clearly when no config can be built.
  */
export async function startDebugging(speak: SpeakFn): Promise<void> {
  const activeUri = vscode.window.activeTextEditor?.document.uri;
  const folder =
    (activeUri &&
      typeof vscode.workspace.getWorkspaceFolder === 'function' &&
      vscode.workspace.getWorkspaceFolder(activeUri)) ||
    vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    await speak('No folder is open, so there is nothing to debug.');
    return;
  }
  if (vscode.debug.activeDebugSession) {
    await speak('Debugging is already running.');
    return;
  }
  const launch = vscode.workspace.getConfiguration('launch', folder.uri);
  const configs = launch.get<vscode.DebugConfiguration[]>('configurations');
  let config: vscode.DebugConfiguration | undefined;
  let configSource: 'launch' | 'generated' | undefined;
  const picked = pickLaunchConfig(configs);
  if (picked) {
    config = picked;
    configSource = 'launch';
  } else {
    config = buildFallbackLaunchConfig();
    configSource = config ? 'generated' : undefined;
    if (!config) {
      await speak(
        'No launch configuration found, and I cannot build one for this file. Add a launch.json or open a JavaScript, TypeScript or Python file.',
      );
      return;
    }
  }
  let started = false;
  try {
    started = await vscode.debug.startDebugging(folder, config);
  } catch {
    started = false;
  }
  if (started) {
    await speak(
      configSource === 'generated'
        ? `Debugging started with a generated ${config.type} configuration.`
        : `Debugging started with launch configuration ${config.name}.`,
    );
  } else {
    await speak(
      'Debugging did not start. Check the launch configuration and try again.',
    );
  }
}

/** Guard shared by step / continue / evaluate: is a session running? */
function activeSession(): vscode.DebugSession | undefined {
  return vscode.debug.activeDebugSession;
}

/** "step over" / "step into" / "step out". */
export async function debugStep(step: DebugStep, speak: SpeakFn): Promise<void> {
  if (!activeSession()) {
    await speak('Not debugging. Say start debugging first.');
    return;
  }
  try {
    await vscode.commands.executeCommand(STEP_COMMANDS[step]);
  } catch {
    await speak('That step did not run. The debug session may have ended.');
    return;
  }
  await speak(STEP_LABELS[step]);
}

/** "continue" — resume the paused debug session. */
export async function debugContinue(speak: SpeakFn): Promise<void> {
  if (!activeSession()) {
    await speak('Not debugging. Say start debugging first.');
    return;
  }
  try {
    await vscode.commands.executeCommand('workbench.action.debug.continue');
  } catch {
    await speak('Continue did not run. The debug session may have ended.');
    return;
  }
  await speak('Continuing.');
}

/**
  * "what is the value of <variable>" — evaluate in the active session and
  * speak the result. Without a session, says so instead of guessing.
  */
export async function debugValue(name: string, speak: SpeakFn): Promise<void> {
  const variable = name.trim();
  if (!variable) {
    await speak('Which variable? Say what is the value of, followed by the variable name.');
    return;
  }
  const session = activeSession();
  if (!session) {
    await speak('Not debugging, so there is no value to read. Say start debugging first.');
    return;
  }
  try {
    const result = await session.customRequest('evaluate', {
      expression: variable,
      context: 'watch',
    });
    await speak(formatDebugValue(variable, result));
  } catch (err) {
    await speak(
      `I could not read ${variable}. It may not be in scope right now.`,
    );
  }
}

/** "stop debugging" — stop the active session. */
export async function stopDebugging(speak: SpeakFn): Promise<void> {
  const session = activeSession();
  if (!session) {
    await speak('Not debugging.');
    return;
  }
  try {
    await vscode.debug.stopDebugging(session);
  } catch {
    await speak('Debugging could not be stopped cleanly.');
    return;
  }
  await speak('Debugging stopped.');
}

/** Active editor document facts needed for line-targeted breakpoints. */
function activeDocument():
  | { uri: vscode.Uri; fileName: string; lineCount: number }
  | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return undefined;
  }
  return {
    uri: editor.document.uri,
    fileName: editor.document.fileName.split(/[\\/]/).pop() ?? 'file',
    lineCount: editor.document.lineCount,
  };
}

/** "set breakpoint on line 12" — in the active file, without moving. */
export async function setBreakpointAtLine(
  line: number,
  speak: SpeakFn,
): Promise<void> {
  const doc = activeDocument();
  if (!doc) {
    await speak('No file is open.');
    return;
  }
  if (!isValidBreakpointLine(line, doc.lineCount)) {
    await speak(
      `Line ${line} does not exist in ${doc.fileName}, which has ${doc.lineCount} lines.`,
    );
    return;
  }
  const existing = breakpointOnLine(doc.uri, line);
  if (existing) {
    await speak(
      existing.enabled
        ? `There is already a breakpoint on line ${line}.`
        : `There is already a breakpoint on line ${line}, but it is disabled. Say enable breakpoint after moving to that line.`,
    );
    return;
  }
  vscode.debug.addBreakpoints([
    new vscode.SourceBreakpoint(
      new vscode.Location(doc.uri, new vscode.Position(line - 1, 0)),
    ),
  ]);
  await speak(`Breakpoint set on line ${line} of ${doc.fileName}.`);
}

/** "remove breakpoint on line 12" — in the active file. */
export async function removeBreakpointAtLine(
  line: number,
  speak: SpeakFn,
): Promise<void> {
  const doc = activeDocument();
  if (!doc) {
    await speak('No file is open.');
    return;
  }
  if (!isValidBreakpointLine(line, doc.lineCount)) {
    await speak(
      `Line ${line} does not exist in ${doc.fileName}, which has ${doc.lineCount} lines.`,
    );
    return;
  }
  const existing = breakpointOnLine(doc.uri, line);
  if (!existing) {
    await speak(`No breakpoint on line ${line}.`);
    return;
  }
  vscode.debug.removeBreakpoints([existing]);
  await speak(`Breakpoint on line ${line} removed.`);
}

/** "toggle breakpoint" — set one here, or remove the one here. */
export async function toggleBreakpointAtCursor(
  speak: SpeakFn,
): Promise<void> {
  const loc = cursorLocation();
  if (!loc) {
    await speak('No file is open.');
    return;
  }
  if (breakpointOnLine(loc.uri, loc.line)) {
    await removeBreakpointAtCursor(speak);
  } else {
    await setBreakpointAtCursor(speak);
  }
}

/**
 * "enable breakpoint" / "disable breakpoint" on the cursor line.
 * VS Code breakpoints are immutable, so the breakpoint is replaced,
 * preserving its condition, hit condition and log message.
 */
export async function setBreakpointEnabledAtCursor(
  enabled: boolean,
  speak: SpeakFn,
): Promise<void> {
  const loc = cursorLocation();
  if (!loc) {
    await speak('No file is open.');
    return;
  }
  const existing = breakpointOnLine(loc.uri, loc.line);
  if (!existing) {
    await speak(`No breakpoint on line ${loc.line}.`);
    return;
  }
  if (existing.enabled === enabled) {
    await speak(
      `The breakpoint on line ${loc.line} is already ${enabled ? 'enabled' : 'disabled'}.`,
    );
    return;
  }
  vscode.debug.removeBreakpoints([existing]);
  vscode.debug.addBreakpoints([
    new vscode.SourceBreakpoint(
      existing.location,
      enabled,
      existing.condition,
      existing.hitCondition,
      existing.logMessage,
    ),
  ]);
  await speak(
    `Breakpoint on line ${loc.line} ${enabled ? 'enabled' : 'disabled'}.`,
  );
}

// Removing every breakpoint is destructive and not undoable by voice,
// so it takes the same phrase twice within 30 seconds: the first
// speaks exactly what would go, the second does it.
let removeAllArmedAt = 0;

/** "remove all breakpoints" — spoken two-step confirm, then remove. */
export async function removeAllBreakpoints(speak: SpeakFn): Promise<void> {
  const all = vscode.debug.breakpoints;
  if (all.length === 0) {
    removeAllArmedAt = 0;
    await speak('No breakpoints set.');
    return;
  }
  const now = Date.now();
  if (now - removeAllArmedAt > 30_000) {
    removeAllArmedAt = now;
    await speak(
      `That would remove all ${all.length} breakpoint${all.length === 1 ? '' : 's'}. Say remove all breakpoints again within 30 seconds to confirm.`,
    );
    return;
  }
  removeAllArmedAt = 0;
  const count = all.length;
  vscode.debug.removeBreakpoints([...all]);
  await speak(
    `Removed all ${count} breakpoint${count === 1 ? '' : 's'}.`,
  );
}

/** "pause debugging" — pause the running session. */
export async function debugPause(speak: SpeakFn): Promise<void> {
  if (!activeSession()) {
    await speak('Not debugging. Say start debugging first.');
    return;
  }
  try {
    await vscode.commands.executeCommand('workbench.action.debug.pause');
  } catch {
    await speak('Pause did not run. The debug session may have ended.');
    return;
  }
  await speak('Paused. Say call stack or list variables to hear where you are.');
}

/** "restart debugging" — restart the active session. */
export async function debugRestart(speak: SpeakFn): Promise<void> {
  if (!activeSession()) {
    await speak('Not debugging. Say start debugging first.');
    return;
  }
  try {
    await vscode.commands.executeCommand('workbench.action.debug.restart');
  } catch {
    await speak('Restart did not run. The debug session may have ended.');
    return;
  }
  await speak('Debugging restarted.');
}

interface PausedState {
  frameId: number;
  frames: StackFrameInfo[];
}

/**
 * The paused top frame via the debug adapter protocol: threads, then
 * stackTrace. Undefined when there is no session, no thread, or the
 * program is running (adapters return no frames / reject stackTrace
 * while running) — callers speak that honestly instead of guessing.
 */
async function pausedState(
  session: vscode.DebugSession,
): Promise<PausedState | undefined> {
  try {
    const threads = await session.customRequest('threads');
    const threadId = firstThreadId(threads);
    if (threadId === undefined) {
      return undefined;
    }
    const trace = await session.customRequest('stackTrace', {
      threadId,
      startFrame: 0,
      levels: 20,
    });
    const frameId = topFrameId(trace);
    const frames = parseStackFrames(trace);
    if (frameId === undefined || frames.length === 0) {
      return undefined;
    }
    return { frameId, frames };
  } catch {
    return undefined;
  }
}

const NOT_PAUSED =
  'I could not read the paused state. The program may still be running — say pause debugging, or wait for a breakpoint.';

/** "call stack" / "where am i paused" — speak the stack, innermost first. */
export async function debugCallStack(speak: SpeakFn): Promise<void> {
  const session = activeSession();
  if (!session) {
    await speak('Not debugging. Say start debugging first.');
    return;
  }
  const paused = await pausedState(session);
  if (!paused) {
    await speak(NOT_PAUSED);
    return;
  }
  await speak(formatCallStack(paused.frames));
}

/**
 * "list variables" — speak the top frame's local variables (the scope
 * a sighted user reads in the Variables pane), via scopes + variables.
 */
export async function debugVariables(speak: SpeakFn): Promise<void> {
  const session = activeSession();
  if (!session) {
    await speak('Not debugging, so there are no variables to read. Say start debugging first.');
    return;
  }
  const paused = await pausedState(session);
  if (!paused) {
    await speak(NOT_PAUSED);
    return;
  }
  try {
    const scopesBody = await session.customRequest('scopes', {
      frameId: paused.frameId,
    });
    const scope = pickVariableScope(parseScopes(scopesBody));
    if (!scope) {
      await speak('No variables are available in this frame.');
      return;
    }
    const variablesBody = await session.customRequest('variables', {
      variablesReference: scope.variablesReference,
    });
    await speak(formatVariables(scope.name, parseVariables(variablesBody)));
  } catch {
    await speak('I could not read the variables in this frame.');
  }
}

// The watch list is this extension's own (VS Code exposes no watch
// API): expressions kept in memory for the session, evaluated in the
// active debug session whenever the list is read aloud.
let watchExpressions: string[] = [];

/** Current watch expressions (for tests and diagnostics). */
export function getWatchExpressions(): string[] {
  return [...watchExpressions];
}

/** "watch count" — add an expression to the watch list. */
export async function addWatch(
  expression: string,
  speak: SpeakFn,
): Promise<void> {
  const result = addWatchExpression(watchExpressions, expression);
  if (!result.added) {
    await speak(
      result.reason === 'duplicate'
        ? `${expression.trim()} is already on your watch list.`
        : result.reason === 'full'
          ? 'Your watch list is full. Remove one before adding another.'
          : 'What should I watch? Say watch, followed by an expression.',
    );
    return;
  }
  watchExpressions = result.list;
  await speak(
    `Watching ${expression.trim()}. It is number ${watchExpressions.length} on your watch list.`,
  );
}

/**
 * "read my watch list" — evaluate every expression in the active
 * session (in the paused frame when there is one) and speak each
 * value; a failed expression is named, never silently dropped.
 * Without a session the expressions are still listed.
 */
export async function listWatch(speak: SpeakFn): Promise<void> {
  if (watchExpressions.length === 0) {
    await speak(formatWatchList([]));
    return;
  }
  const session = activeSession();
  if (!session) {
    await speak(
      `Watch list, ${watchExpressions.length} expression${watchExpressions.length === 1 ? '' : 's'}: ${watchExpressions
        .map((e, i) => `${i + 1}. ${e}`)
        .join('; ')}. Not debugging, so there are no values yet.`,
    );
    return;
  }
  const paused = await pausedState(session);
  const results: WatchResult[] = [];
  for (const expression of watchExpressions) {
    try {
      const evaluated = await session.customRequest('evaluate', {
        expression,
        context: 'watch',
        ...(paused ? { frameId: paused.frameId } : {}),
      });
      const value =
        evaluated && typeof evaluated === 'object'
          ? (evaluated as Record<string, unknown>).result
          : evaluated;
      results.push({
        expression,
        value: value === undefined ? 'undefined' : String(value),
      });
    } catch {
      results.push({ expression, error: true });
    }
  }
  await speak(formatWatchList(results));
}

/** "remove watch 2" / "stop watching count". */
export async function removeWatch(
  target: string,
  speak: SpeakFn,
): Promise<void> {
  const result = removeWatchExpression(watchExpressions, target);
  if (!result.removed) {
    await speak(
      watchExpressions.length === 0
        ? 'Your watch list is empty.'
        : `No watch expression matches ${target.trim()}. Say read my watch list to hear them numbered.`,
    );
    return;
  }
  watchExpressions = result.list;
  await speak(`Stopped watching ${result.removed}.`);
}

/** "clear watch list". */
export async function clearWatch(speak: SpeakFn): Promise<void> {
  if (watchExpressions.length === 0) {
    await speak('Your watch list is already empty.');
    return;
  }
  const count = watchExpressions.length;
  watchExpressions = [];
  await speak(
    `Cleared ${count} watch expression${count === 1 ? '' : 's'}.`,
  );
}
