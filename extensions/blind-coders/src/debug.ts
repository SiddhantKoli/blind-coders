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
  if (breakpointOnLine(loc.uri, loc.line)) {
    await speak(`There is already a breakpoint on line ${loc.line}.`);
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
  const breakpoints = vscode.debug.breakpoints;
  if (breakpoints.length === 0) {
    await speak('No breakpoints set.');
    return;
  }
  const described = breakpoints.slice(0, 10).map((bp) => {
    if (bp instanceof vscode.SourceBreakpoint) {
      const file = bp.location.uri.fsPath
        .split(/[\\/]/)
        .pop();
      return `${file} line ${bp.location.range.start.line + 1}`;
    }
    return 'a function breakpoint';
  });
  const extra =
    breakpoints.length > 10
      ? `, and ${breakpoints.length - 10} more`
      : '';
  await speak(
    `${breakpoints.length} breakpoint${breakpoints.length === 1 ? '' : 's'}: ${described.join(', ')}${extra}.`,
  );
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
  const conditional = vscode.debug.breakpoints.filter(
    (bp): bp is vscode.SourceBreakpoint =>
      bp instanceof vscode.SourceBreakpoint && !!bp.condition,
  );
  if (conditional.length === 0) {
    await speak('No conditional breakpoints set.');
    return;
  }
  const described = conditional.slice(0, 10).map((bp) => {
    const file = bp.location.uri.fsPath.split(/[\\/]/).pop();
    return `${file} line ${bp.location.range.start.line + 1}, when ${bp.condition}`;
  });
  const extra =
    conditional.length > 10
      ? `, and ${conditional.length - 10} more`
      : '';
  await speak(
    `${conditional.length} conditional breakpoint${conditional.length === 1 ? '' : 's'}: ${described.join('; ')}${extra}.`,
  );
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
  const file = editor.document.fileName;
  if (/\.py$/i.test(file)) {
    return {
      type: 'debugpy',
      request: 'launch',
      name: 'Blind Coders: Debug Python File',
      program: '${file}',
      console: 'integratedTerminal',
    };
  }
  if (/\.(mjs|cjs|js|ts)$/i.test(file)) {
    return {
      type: 'node',
      request: 'launch',
      name: 'Blind Coders: Debug Current File',
      program: '${file}',
      console: 'integratedTerminal',
    };
  }
  return undefined;
}

/**
  * "start debugging" — use the workspace launch config if one exists,
  * otherwise generate one from the active file (Node / Python). Speaks
  * clearly when no config can be built.
  */
export async function startDebugging(speak: SpeakFn): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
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
  if (configs && configs.length > 0) {
    // Use the workspace's first launch configuration as-is.
    config = configs[0];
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
  const started = await vscode.debug.startDebugging(folder, config);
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
  await vscode.commands.executeCommand(STEP_COMMANDS[step]);
  await speak(STEP_LABELS[step]);
}

/** "continue" — resume the paused debug session. */
export async function debugContinue(speak: SpeakFn): Promise<void> {
  if (!activeSession()) {
    await speak('Not debugging. Say start debugging first.');
    return;
  }
  await vscode.commands.executeCommand('workbench.action.debug.continue');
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
    const value =
      result?.result ?? result?.value ?? result?.text ?? result;
    const text =
      typeof value === 'string' ? value : JSON.stringify(value ?? 'undefined');
    const spoken = text.length > 200 ? `${text.slice(0, 200)}…` : text;
    await speak(`${variable} is ${spoken}.`);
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
  await vscode.debug.stopDebugging(session);
  await speak('Debugging stopped.');
}
