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
