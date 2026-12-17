/**
  * Pure debug helpers — no VS Code dependency, unit-testable with plain
  * node (see src/test/debugPure.test.ts). debug.ts owns the VS Code
  * wiring and hands these plain shapes.
  */

/** One breakpoint, flattened for speech. */
export interface BreakpointInfo {
  /** Base file name for a source breakpoint. */
  file?: string;
  /** 1-based line for a source breakpoint. */
  line?: number;
  /** Function name for a function breakpoint. */
  functionName?: string;
  enabled: boolean;
  condition?: string;
}

function describeOne(bp: BreakpointInfo): string {
  const where = bp.functionName
    ? `function ${bp.functionName}`
    : `${bp.file ?? 'file'} line ${bp.line ?? '?'}`;
  const condition = bp.condition ? `, when ${bp.condition}` : '';
  const disabled = bp.enabled ? '' : ' (disabled)';
  return `${where}${condition}${disabled}`;
}

/** Spoken breakpoint list, capped at ten with the remainder counted. */
export function formatBreakpointList(
  breakpoints: BreakpointInfo[],
  conditionalOnly = false,
): string {
  const noun = conditionalOnly
    ? 'conditional breakpoint'
    : 'breakpoint';
  if (breakpoints.length === 0) {
    return conditionalOnly
      ? 'No conditional breakpoints set.'
      : 'No breakpoints set.';
  }
  const described = breakpoints.slice(0, 10).map(describeOne);
  const extra =
    breakpoints.length > 10
      ? `, and ${breakpoints.length - 10} more`
      : '';
  return (
    `${breakpoints.length} ${noun}${breakpoints.length === 1 ? '' : 's'}: ` +
    `${described.join(conditionalOnly ? '; ' : ', ')}${extra}.`
  );
}

/**
  * Spoken form of a debug `evaluate` result. Adapters return
  * `{ result: '42', ... }`; a missing or empty result is spoken as
  * undefined / empty, never as the quoted string `"undefined"` or a
  * trailing "is .". Long values are clipped for speech.
  */
export function formatDebugValue(variable: string, result: unknown): string {
  const record =
    result && typeof result === 'object'
      ? (result as Record<string, unknown>)
      : undefined;
  const value = record
    ? 'result' in record
      ? record.result
      : 'value' in record
        ? record.value
        : record.text
    : result;
  let text: string;
  if (value === undefined) {
    text = 'undefined';
  } else if (value === null) {
    text = 'null';
  } else if (typeof value === 'string') {
    text = value === '' ? 'an empty string' : value;
  } else {
    try {
      text = JSON.stringify(value) ?? String(value);
    } catch {
      text = String(value);
    }
  }
  const spoken = text.length > 200 ? `${text.slice(0, 200)}…` : text;
  return `${variable} is ${spoken}.`;
}

/** A launch configuration shape, as read from launch.json. */
export interface LaunchConfigLike {
  type?: unknown;
  request?: unknown;
  name?: unknown;
  [key: string]: unknown;
}

/**
  * First launch configuration that can actually start: a compound
  * configuration (a `configurations` list, no type/request of its own)
  * or a malformed entry is skipped instead of being handed to
  * `startDebugging` to fail silently.
  */
export function pickLaunchConfig<T extends LaunchConfigLike>(
  configs: readonly T[] | undefined,
): T | undefined {
  return configs?.find(
    (c) =>
      c &&
      typeof c.type === 'string' &&
      c.type !== '' &&
      typeof c.request === 'string' &&
      c.request !== '',
  );
}

/**
  * Fallback launch configuration for a file when the workspace has no
  * launch.json, or undefined for an unsupported language.
  */
export function fallbackLaunchConfigForFile(
  fileName: string,
): Record<string, string> | undefined {
  if (/\.pyw?$/i.test(fileName)) {
    return {
      type: 'debugpy',
      request: 'launch',
      name: 'Blind Coders: Debug Python File',
      program: '${file}',
      console: 'integratedTerminal',
    };
  }
  if (/\.(mjs|cjs|jsx|mts|cts|tsx|js|ts)$/i.test(fileName)) {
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

/** True when a spoken 1-based line exists in a document of lineCount lines. */
export function isValidBreakpointLine(
  line: number,
  lineCount: number,
): boolean {
  return (
    Number.isInteger(line) && line >= 1 && line <= Math.max(0, lineCount)
  );
}

/** One call-stack frame, flattened for speech. */
export interface StackFrameInfo {
  name: string;
  file?: string;
  line?: number;
}

/**
 * Spoken call stack, innermost frame first (the order adapters return),
 * capped at ten frames with the remainder counted. Frame 1 is where
 * execution is paused.
 */
export function formatCallStack(frames: StackFrameInfo[]): string {
  if (frames.length === 0) {
    return 'The call stack is empty. The program may not be paused.';
  }
  const described = frames.slice(0, 10).map((frame, i) => {
    const where =
      frame.file && frame.line
        ? ` in ${frame.file} line ${frame.line}`
        : frame.file
          ? ` in ${frame.file}`
          : '';
    return `${i + 1}. ${frame.name || 'anonymous'}${where}`;
  });
  const extra =
    frames.length > 10 ? `, and ${frames.length - 10} more frames` : '';
  return `Call stack, ${frames.length} frame${frames.length === 1 ? '' : 's'}: ${described.join('; ')}${extra}.`;
}

/** One variable in a scope, flattened for speech. */
export interface VariableInfo {
  name: string;
  value: string;
  type?: string;
}

const MAX_SPOKEN_VALUE = 80;

function clipValue(value: string): string {
  return value.length > MAX_SPOKEN_VALUE
    ? `${value.slice(0, MAX_SPOKEN_VALUE)}…`
    : value;
}

/**
 * Spoken variable list for one scope, capped at fifteen with the
 * remainder counted. Values are clipped so one huge object cannot
 * monopolise speech; say "what is the value of X" for the full value.
 */
export function formatVariables(
  scopeName: string,
  variables: VariableInfo[],
): string {
  const scope = scopeName.trim() || 'Variables';
  if (variables.length === 0) {
    return `No variables in ${scope}.`;
  }
  const described = variables
    .slice(0, 15)
    .map((v) => `${v.name} is ${clipValue(v.value === '' ? 'an empty string' : v.value)}`);
  const extra =
    variables.length > 15
      ? `, and ${variables.length - 15} more`
      : '';
  return `${scope}, ${variables.length} variable${variables.length === 1 ? '' : 's'}: ${described.join(', ')}${extra}.`;
}

/** A debug-adapter scope, flattened. */
export interface ScopeInfo {
  name: string;
  variablesReference: number;
  expensive: boolean;
}

/**
 * The scope whose variables to speak: a local scope wins, then any
 * non-expensive scope, then the first scope with variables. Expensive
 * scopes (globals) are last because adapters may take long to build
 * them and they drown the locals a blind user asked for.
 */
export function pickVariableScope(
  scopes: ScopeInfo[],
): ScopeInfo | undefined {
  const usable = scopes.filter((s) => s.variablesReference > 0);
  return (
    usable.find((s) => /^(local|locals)$/i.test(s.name.trim())) ??
    usable.find((s) => !s.expensive) ??
    usable[0]
  );
}

export const MAX_WATCH_EXPRESSIONS = 20;

/**
 * Add a watch expression to a list (pure: returns a new list).
 * Duplicates and blanks are refused with a reason; the list is capped
 * so "read my watch list" stays speakable.
 */
export function addWatchExpression(
  list: readonly string[],
  expression: string,
): { list: string[]; added: boolean; reason?: string } {
  const trimmed = expression.trim();
  if (!trimmed) {
    return { list: [...list], added: false, reason: 'empty' };
  }
  if (list.includes(trimmed)) {
    return { list: [...list], added: false, reason: 'duplicate' };
  }
  if (list.length >= MAX_WATCH_EXPRESSIONS) {
    return { list: [...list], added: false, reason: 'full' };
  }
  return { list: [...list, trimmed], added: true };
}

/**
 * Remove a watch expression by exact text or by 1-based spoken index
 * ("remove watch 2"). Returns the removed expression, if any.
 */
export function removeWatchExpression(
  list: readonly string[],
  target: string,
): { list: string[]; removed?: string } {
  const trimmed = target.trim();
  const asIndex = /^\d+$/.test(trimmed) ? Number(trimmed) : undefined;
  const index =
    asIndex !== undefined && asIndex >= 1 && asIndex <= list.length
      ? asIndex - 1
      : list.indexOf(trimmed);
  if (index < 0) {
    return { list: [...list] };
  }
  const next = [...list];
  const [removed] = next.splice(index, 1);
  return { list: next, removed };
}

/** One evaluated (or failed) watch expression, for speech. */
export interface WatchResult {
  expression: string;
  value?: string;
  error?: boolean;
}

/** Spoken watch list: each expression with its current value or failure. */
export function formatWatchList(results: WatchResult[]): string {
  if (results.length === 0) {
    return 'Your watch list is empty. Say watch, followed by an expression, to add one.';
  }
  const described = results.map((r, i) =>
    r.error || r.value === undefined
      ? `${i + 1}. ${r.expression}: could not be read`
      : `${i + 1}. ${r.expression} is ${clipValue(r.value === '' ? 'an empty string' : r.value)}`,
  );
  return `Watch list, ${results.length} expression${results.length === 1 ? '' : 's'}: ${described.join('; ')}.`;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : undefined;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** First thread id from a DAP `threads` response body, if any. */
export function firstThreadId(body: unknown): number | undefined {
  for (const thread of asArray(asRecord(body)?.threads)) {
    const id = asRecord(thread)?.id;
    if (typeof id === 'number') {
      return id;
    }
  }
  return undefined;
}

/** Stack frames from a DAP `stackTrace` response body, innermost first. */
export function parseStackFrames(body: unknown): StackFrameInfo[] {
  return asArray(asRecord(body)?.stackFrames).flatMap((raw) => {
    const frame = asRecord(raw);
    if (!frame) {
      return [];
    }
    const source = asRecord(frame.source);
    const path =
      typeof source?.path === 'string'
        ? source.path
        : typeof source?.name === 'string'
          ? source.name
          : undefined;
    return [
      {
        name: typeof frame.name === 'string' ? frame.name : 'anonymous',
        file: path ? baseName(path) : undefined,
        line: typeof frame.line === 'number' ? frame.line : undefined,
      },
    ];
  });
}

/** Top frame id from a DAP `stackTrace` response body, if any. */
export function topFrameId(body: unknown): number | undefined {
  const first = asArray(asRecord(body)?.stackFrames)[0];
  const id = asRecord(first)?.id;
  return typeof id === 'number' ? id : undefined;
}

/** Scopes from a DAP `scopes` response body. */
export function parseScopes(body: unknown): ScopeInfo[] {
  return asArray(asRecord(body)?.scopes).flatMap((raw) => {
    const scope = asRecord(raw);
    if (!scope || typeof scope.variablesReference !== 'number') {
      return [];
    }
    return [
      {
        name: typeof scope.name === 'string' ? scope.name : 'Variables',
        variablesReference: scope.variablesReference,
        expensive: scope.expensive === true,
      },
    ];
  });
}

/** Variables from a DAP `variables` response body. */
export function parseVariables(body: unknown): VariableInfo[] {
  return asArray(asRecord(body)?.variables).flatMap((raw) => {
    const variable = asRecord(raw);
    if (!variable || typeof variable.name !== 'string') {
      return [];
    }
    return [
      {
        name: variable.name,
        value:
          typeof variable.value === 'string'
            ? variable.value
            : String(variable.value ?? ''),
        type:
          typeof variable.type === 'string' ? variable.type : undefined,
      },
    ];
  });
}
