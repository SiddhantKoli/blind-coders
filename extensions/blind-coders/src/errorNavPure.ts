/**
 * Error navigation — pure helpers, no VS Code dependency.
 *
 * Diagnostics arrive from language servers in whatever order the server
 * felt like, with severities a sighted user reads off the squiggle
 * colour. A blind user hears them one at a time, so this module owns
 * the parts that must be predictable: sorting (file, then position,
 * then severity), de-duplicating the same diagnostic reported twice,
 * honest severity counts (information/hint are not "warnings"),
 * cursor-relative next/previous with wrap-around announced, picking
 * the diagnostic actually at the cursor, and spoken list formatting
 * with a cap so "list errors" never becomes a five-minute monologue.
 */

export type ErrorSeverity = 'error' | 'warning' | 'information' | 'hint';

export interface ErrorItem {
  /** Display name (basename or workspace-relative); absent for one file. */
  file?: string;
  /** 0-based start line, as VS Code reports it. */
  line: number;
  /** 0-based start column. */
  character: number;
  endLine: number;
  endCharacter: number;
  severity: ErrorSeverity;
  message: string;
  source?: string;
  code?: string;
}

const SEVERITY_RANK: Record<ErrorSeverity, number> = {
  error: 0,
  warning: 1,
  information: 2,
  hint: 3,
};

/** VS Code DiagnosticSeverity values (Error=0 … Hint=3) to our names. */
export function severityFromVscode(value: number): ErrorSeverity {
  switch (value) {
    case 0:
      return 'error';
    case 1:
      return 'warning';
    case 3:
      return 'hint';
    default:
      return 'information';
  }
}

export function severityLabel(severity: ErrorSeverity): string {
  switch (severity) {
    case 'error':
      return 'Error';
    case 'warning':
      return 'Warning';
    case 'information':
      return 'Information';
    case 'hint':
      return 'Hint';
  }
}

function cleanMessage(message: string): string {
  const flat = message.replace(/\s+/g, ' ').trim();
  return flat.length > 300 ? `${flat.slice(0, 297)}...` : flat;
}

/**
 * Sort by file, then position, then severity, then message, and drop
 * exact duplicates (two servers, or one server twice, reporting the
 * identical diagnostic would otherwise be read aloud twice).
 */
export function sortErrors(items: readonly ErrorItem[]): ErrorItem[] {
  const seen = new Set<string>();
  const out: ErrorItem[] = [];
  for (const item of items) {
    const key = [
      item.file ?? '',
      item.line,
      item.character,
      item.endLine,
      item.endCharacter,
      item.severity,
      item.message,
    ].join('\0');
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(item);
  }
  out.sort(
    (a, b) =>
      (a.file ?? '').localeCompare(b.file ?? '') ||
      a.line - b.line ||
      a.character - b.character ||
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      a.message.localeCompare(b.message),
  );
  return out;
}

export interface SeverityCounts {
  error: number;
  warning: number;
  information: number;
  hint: number;
  total: number;
}

export function countSeverities(items: readonly ErrorItem[]): SeverityCounts {
  const counts: SeverityCounts = {
    error: 0,
    warning: 0,
    information: 0,
    hint: 0,
    total: items.length,
  };
  for (const item of items) {
    counts[item.severity] += 1;
  }
  return counts;
}

function plural(n: number, singular: string, pluralForm?: string): string {
  return `${n} ${n === 1 ? singular : (pluralForm ?? `${singular}s`)}`;
}

/** "2 errors, 1 warning" — zero severities omitted, never mislabelled. */
export function formatCounts(items: readonly ErrorItem[]): string {
  const c = countSeverities(items);
  const parts: string[] = [];
  if (c.error > 0) {
    parts.push(plural(c.error, 'error'));
  }
  if (c.warning > 0) {
    parts.push(plural(c.warning, 'warning'));
  }
  if (c.information > 0) {
    parts.push(plural(c.information, 'information note'));
  }
  if (c.hint > 0) {
    parts.push(plural(c.hint, 'hint'));
  }
  return parts.length > 0 ? parts.join(', ') : 'no problems';
}

/** One diagnostic as a spoken sentence. Line/column are 1-based aloud. */
export function formatErrorItem(
  item: ErrorItem,
  opts: { index?: number; total?: number; includeFile?: boolean } = {},
): string {
  const head =
    opts.index !== undefined && opts.total !== undefined
      ? `Problem ${opts.index + 1} of ${opts.total}. `
      : '';
  const where = opts.includeFile && item.file ? `${item.file}, ` : '';
  const origin = [
    item.source ? `from ${item.source}` : '',
    item.code ? `code ${item.code}` : '',
  ]
    .filter(Boolean)
    .join(', ');
  return (
    `${head}${severityLabel(item.severity)}, ${where}` +
    `line ${item.line + 1}, column ${item.character + 1}` +
    `${origin ? `, ${origin}` : ''}: ${cleanMessage(item.message)}`
  );
}

export const ERROR_LIST_LIMIT = 10;

/**
 * Spoken list for one file or the whole workspace. Capped: past the
 * limit the remainder is counted and the user is pointed at
 * next-error walking instead of being read the entire workspace.
 */
export function formatErrorList(
  items: readonly ErrorItem[],
  opts: { scope: 'file' | 'workspace'; fileName?: string; limit?: number },
): string {
  const sorted = sortErrors(items);
  if (sorted.length === 0) {
    return opts.scope === 'workspace'
      ? 'No problems in the workspace. Everything is clean.'
      : `No problems in ${opts.fileName ?? 'this file'}.`;
  }
  const limit = opts.limit ?? ERROR_LIST_LIMIT;
  const shown = sorted.slice(0, limit);
  const files = new Set(sorted.map((i) => i.file ?? '')).size;
  const header =
    opts.scope === 'workspace'
      ? `${plural(sorted.length, 'problem')} in the workspace: ` +
        `${formatCounts(sorted)}, across ${plural(files, 'file')}.`
      : `${plural(sorted.length, 'problem')} in ${opts.fileName ?? 'this file'}: ` +
        `${formatCounts(sorted)}.`;
  const lines = shown.map((item, i) =>
    formatErrorItem(item, {
      index: i,
      total: sorted.length,
      includeFile: opts.scope === 'workspace',
    }),
  );
  const rest = sorted.length - shown.length;
  const tail =
    rest > 0
      ? ` And ${plural(rest, 'more problem')}. Say next error to walk through them one by one.`
      : ' Say next error to jump to one.';
  return `${header} ${lines.join('. ')}.${tail}`;
}

export interface CursorPos {
  line: number;
  character: number;
}

function comparePos(
  aLine: number,
  aChar: number,
  bLine: number,
  bChar: number,
): number {
  return aLine - bLine || aChar - bChar;
}

/**
 * The diagnostic the cursor is actually on: one whose range contains
 * the cursor first (worst severity wins a tie), then one starting on
 * the cursor's line nearest the column. Undefined when the cursor is
 * not on any diagnostic — callers must not silently explain some
 * other error as if it were "this error".
 */
export function pickCurrentError(
  items: readonly ErrorItem[],
  cursor: CursorPos,
): ErrorItem | undefined {
  const sorted = sortErrors(items);
  const containing = sorted.filter(
    (i) =>
      comparePos(i.line, i.character, cursor.line, cursor.character) <= 0 &&
      comparePos(cursor.line, cursor.character, i.endLine, i.endCharacter) <= 0,
  );
  if (containing.length > 0) {
    return [...containing].sort(
      (a, b) =>
        SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
        comparePos(b.line, b.character, a.line, a.character),
    )[0];
  }
  const sameLine = sorted.filter((i) => i.line === cursor.line);
  if (sameLine.length > 0) {
    return [...sameLine].sort(
      (a, b) =>
        Math.abs(a.character - cursor.character) -
          Math.abs(b.character - cursor.character) ||
        SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity],
    )[0];
  }
  return undefined;
}

/** Nearest diagnostic by line distance; ties prefer the one below. */
export function nearestError(
  items: readonly ErrorItem[],
  cursor: CursorPos,
): ErrorItem | undefined {
  const sorted = sortErrors(items);
  let best: ErrorItem | undefined;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const item of sorted) {
    const distance = Math.abs(item.line - cursor.line);
    const score = distance * 2 + (item.line < cursor.line ? 1 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return best;
}

export interface ErrorStep {
  item: ErrorItem;
  /** 0-based index into the sorted list. */
  index: number;
  total: number;
  /** True when stepping wrapped past the end (or the start). */
  wrapped: boolean;
}

/**
 * Cursor-relative next/previous. Unlike an index remembered from the
 * last jump, this follows the cursor: move by hand, then "next error"
 * means the next one after where you actually are. Landing on a
 * diagnostic puts the cursor at its start, so the following "next"
 * steps past it; `currentIndex` (the last index landed on, when the
 * cursor still sits at that diagnostic's start) disambiguates several
 * diagnostics sharing one start position.
 */
export function stepError(
  items: readonly ErrorItem[],
  cursor: CursorPos,
  direction: 1 | -1,
  currentIndex?: number,
): ErrorStep | undefined {
  const sorted = sortErrors(items);
  if (sorted.length === 0) {
    return undefined;
  }
  const atCursor = (i: ErrorItem): boolean =>
    i.line === cursor.line && i.character === cursor.character;
  const hintValid =
    currentIndex !== undefined &&
    currentIndex >= 0 &&
    currentIndex < sorted.length &&
    atCursor(sorted[currentIndex]);

  let index: number;
  let wrapped = false;
  if (direction === 1) {
    index = sorted.findIndex(
      (item, i) =>
        comparePos(item.line, item.character, cursor.line, cursor.character) >
          0 ||
        (hintValid && atCursor(item) && i > (currentIndex as number)),
    );
    if (index === -1) {
      index = 0;
      wrapped = sorted.length > 1 || !atCursor(sorted[0]);
    }
  } else {
    index = -1;
    for (let i = sorted.length - 1; i >= 0; i--) {
      const item = sorted[i];
      if (
        comparePos(item.line, item.character, cursor.line, cursor.character) <
          0 ||
        (hintValid && atCursor(item) && i < (currentIndex as number))
      ) {
        index = i;
        break;
      }
    }
    if (index === -1) {
      index = sorted.length - 1;
      wrapped = sorted.length > 1 || !atCursor(sorted[index]);
    }
  }
  return { item: sorted[index], index, total: sorted.length, wrapped };
}

/** First or last diagnostic in sorted order. */
export function edgeError(
  items: readonly ErrorItem[],
  edge: 'first' | 'last',
): ErrorStep | undefined {
  const sorted = sortErrors(items);
  if (sorted.length === 0) {
    return undefined;
  }
  const index = edge === 'first' ? 0 : sorted.length - 1;
  return { item: sorted[index], index, total: sorted.length, wrapped: false };
}

/** Spoken landing line for next/previous/first/last. */
export function formatErrorStep(step: ErrorStep, direction: 1 | -1 | 0): string {
  const wrapNote = step.wrapped
    ? direction === 1
      ? 'Wrapped back to the first problem. '
      : 'Wrapped to the last problem. '
    : '';
  return (
    wrapNote +
    formatErrorItem(step.item, { index: step.index, total: step.total }) +
    '. Say explain this error to hear what it means.'
  );
}
