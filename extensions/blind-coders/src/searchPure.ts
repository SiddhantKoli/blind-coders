/**
 * Voice search — pure helpers, no VS Code dependency.
 *
 * Find/replace by ear needs predictable answers to four questions:
 * how many matches are there, where is the next/previous one from
 * where the cursor actually is, what exactly will a replace change
 * (previewed before anything is touched), and is that preview still
 * true when the user confirms. This module owns those decisions as
 * plain data in, plain data / speakable strings out; the VS Code
 * wiring (scanning documents, opening files, applying edits) lives
 * in edit.ts.
 *
 * Matching itself is literal and case-insensitive (editUtils) —
 * never regex. A spoken pattern cannot be inspected visually, so a
 * regex surprise ("dot" matching everything) would be invisible
 * until after the edit. Literal text is what the preview promises.
 */

export type SearchScope = 'file' | 'workspace';

/** One match. Lines/columns are 0-based, as VS Code reports them. */
export interface SearchMatch {
  /** Workspace-relative path or basename; absent for a single file. */
  file?: string;
  /** Stable identity of the containing file (fsPath/uri), for stepping. */
  fileKey?: string;
  line: number;
  character: number;
  length: number;
  /** The full source line, for the spoken landing/preview. */
  lineText?: string;
}

/**
 * Matches kept from one scan. Past this a count is spoken as "at
 * least N" and a replace is refused outright: previewing only the
 * first 200 changes and then applying just those, while the user
 * believes everything was replaced, is the one outcome voice
 * replace must never produce.
 */
export const SEARCH_MATCH_LIMIT = 200;

/** How long a replace preview stays confirmable. */
export const REPLACE_PREVIEW_TTL_MS = 2 * 60 * 1000;

/** Sample before/after lines spoken in a replace preview. */
export const REPLACE_PREVIEW_SAMPLES = 3;

/** Cap on one spoken source line, so a minified line is not read out. */
export const SPOKEN_LINE_LIMIT = 120;

function compareMatches(a: SearchMatch, b: SearchMatch): number {
  return (
    (a.fileKey ?? a.file ?? '').localeCompare(b.fileKey ?? b.file ?? '') ||
    a.line - b.line ||
    a.character - b.character
  );
}

/** Matches in walking order: file, then position. Input is not mutated. */
export function sortMatches(matches: readonly SearchMatch[]): SearchMatch[] {
  return [...matches].sort(compareMatches);
}

export interface MatchCursor {
  fileKey?: string;
  line: number;
  character: number;
}

export interface MatchStep {
  match: SearchMatch;
  /** 0-based index into the sorted matches. */
  index: number;
  total: number;
  /** True when stepping wrapped past the end (or the start). */
  wrapped: boolean;
}

function compareToCursor(match: SearchMatch, cursor: MatchCursor): number {
  const key = match.fileKey ?? match.file ?? '';
  const cursorKey = cursor.fileKey ?? '';
  // Only compare file identity when both sides name a file: in a
  // single-file search the cursor has no fileKey and position alone
  // decides. In a workspace search the handler always supplies the
  // active file's key, so cross-file stepping follows file order.
  if (key && cursorKey) {
    const byFile = key.localeCompare(cursorKey);
    if (byFile !== 0) {
      return byFile;
    }
  }
  return match.line - cursor.line || match.character - cursor.character;
}

/**
 * Cursor-relative next/previous match, wrapping with the wrap
 * reported. Landing selects the match, so the cursor sits at its
 * start and the following "next match" steps past it. Move the
 * cursor by hand and the next step is relative to the new spot —
 * no remembered index goes stale. `currentIndex` only disambiguates
 * several matches sharing one start position.
 */
export function stepMatch(
  matches: readonly SearchMatch[],
  cursor: MatchCursor,
  direction: 1 | -1,
  currentIndex?: number,
): MatchStep | undefined {
  const sorted = sortMatches(matches);
  if (sorted.length === 0) {
    return undefined;
  }
  const atCursor = (m: SearchMatch): boolean => compareToCursor(m, cursor) === 0;
  const hintValid =
    currentIndex !== undefined &&
    currentIndex >= 0 &&
    currentIndex < sorted.length &&
    atCursor(sorted[currentIndex]);

  let index: number;
  let wrapped = false;
  if (direction === 1) {
    index = sorted.findIndex(
      (match, i) =>
        compareToCursor(match, cursor) > 0 ||
        (hintValid && atCursor(match) && i > (currentIndex as number)),
    );
    if (index === -1) {
      index = 0;
      wrapped = sorted.length > 1 || !atCursor(sorted[0]);
    }
  } else {
    index = -1;
    for (let i = sorted.length - 1; i >= 0; i--) {
      const match = sorted[i];
      if (
        compareToCursor(match, cursor) < 0 ||
        (hintValid && atCursor(match) && i < (currentIndex as number))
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
  return { match: sorted[index], index, total: sorted.length, wrapped };
}

/** First or last match in walking order. */
export function edgeMatch(
  matches: readonly SearchMatch[],
  edge: 'first' | 'last',
): MatchStep | undefined {
  const sorted = sortMatches(matches);
  if (sorted.length === 0) {
    return undefined;
  }
  const index = edge === 'first' ? 0 : sorted.length - 1;
  return { match: sorted[index], index, total: sorted.length, wrapped: false };
}

/** One source line, trimmed and capped for speech. */
export function spokenLine(lineText: string | undefined): string {
  const flat = (lineText ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > SPOKEN_LINE_LIMIT
    ? `${flat.slice(0, SPOKEN_LINE_LIMIT - 3)}...`
    : flat;
}

function plural(n: number, singular: string, pluralForm?: string): string {
  return `${n} ${n === 1 ? singular : (pluralForm ?? `${singular}s`)}`;
}

/** Spoken landing line: "Match 2 of 5, auth.js, line 3, column 9: …". */
export function formatMatchStep(
  step: MatchStep,
  direction: 1 | -1 | 0,
  query: string,
): string {
  const wrapNote = step.wrapped
    ? direction === 1
      ? 'Wrapped back to the first match. '
      : 'Wrapped to the last match. '
    : '';
  const where = step.match.file ? `${step.match.file}, ` : '';
  const line = spokenLine(step.match.lineText);
  return (
    `${wrapNote}Match ${step.index + 1} of ${step.total} for ${query}, ` +
    `${where}line ${step.match.line + 1}, column ${step.match.character + 1}` +
    `${line ? `: ${line}` : ''}. Say next match or previous match to keep walking.`
  );
}

/**
 * Honest count line. `truncated` means the scan stopped at the
 * limit, so the count is a floor, never spoken as exact.
 */
export function formatMatchCount(opts: {
  query: string;
  scope: SearchScope;
  count: number;
  fileCount?: number;
  truncated?: boolean;
}): string {
  const where =
    opts.scope === 'workspace' ? 'in the workspace' : 'in this file';
  if (opts.count === 0) {
    return `No matches for ${opts.query} ${where}.`;
  }
  const atLeast = opts.truncated ? 'at least ' : '';
  const files =
    opts.scope === 'workspace' && opts.fileCount !== undefined
      ? ` in ${plural(opts.fileCount, 'file')}`
      : '';
  const tail = opts.truncated
    ? ` The search stopped at ${SEARCH_MATCH_LIMIT} matches, so there may be more.`
    : ' Say next match to jump to one.';
  return `${atLeast}${plural(opts.count, 'match', 'matches')} for ${opts.query} ${where}${files}.${tail}`;
}

/** The line as it would read after replacing this one occurrence. */
export function previewLineAfter(
  match: SearchMatch,
  replacement: string,
): string {
  const line = match.lineText ?? '';
  const after =
    line.slice(0, match.character) +
    replacement +
    line.slice(match.character + match.length);
  return spokenLine(after);
}

export interface ReplaceValidation {
  ok: boolean;
  /** Spoken refusal, when not ok. */
  reason?: string;
}

/**
 * Refuse a replace that cannot mean what was said: nothing to find,
 * or replacing text with itself. A case-only change ("login" ->
 * "Login") is allowed — matching is case-insensitive, so it is a
 * real, previewable edit. An empty replacement is allowed too: it
 * deletes the text, and the preview says so in those words.
 */
export function validateReplace(from: string, to: string): ReplaceValidation {
  if (!from.trim()) {
    return { ok: false, reason: 'Replace what? Say the text to replace.' };
  }
  if (from === to) {
    return {
      ok: false,
      reason: `${from} replaced with itself would change nothing. Nothing was changed.`,
    };
  }
  return { ok: true };
}

/**
 * The spoken replace preview — the contract the confirm applies.
 * Count, scope, sample before/after lines, and the exact confirm /
 * cancel phrases. Nothing has changed when this is spoken.
 */
export function formatReplacePreview(opts: {
  from: string;
  to: string;
  scope: SearchScope;
  matches: readonly SearchMatch[];
  fileCount?: number;
}): string {
  const sorted = sortMatches(opts.matches);
  const total = sorted.length;
  const where =
    opts.scope === 'workspace'
      ? `in ${plural(opts.fileCount ?? new Set(sorted.map((m) => m.fileKey ?? m.file ?? '')).size, 'file')} in the workspace`
      : 'in this file';
  const replacement = opts.to === '' ? 'nothing, deleting it' : opts.to;
  const samples = sorted
    .slice(0, REPLACE_PREVIEW_SAMPLES)
    .map((match) => {
      const file = match.file ? `${match.file}, ` : '';
      const before = spokenLine(match.lineText);
      const after = previewLineAfter(match, opts.to);
      return before
        ? `${file}line ${match.line + 1}: ${before} becomes ${after}`
        : `${file}line ${match.line + 1}`;
    })
    .join('. ');
  const more =
    total > REPLACE_PREVIEW_SAMPLES
      ? ` And ${plural(total - REPLACE_PREVIEW_SAMPLES, 'more change')}.`
      : '';
  return (
    `Replace preview: ${plural(total, 'match', 'matches')} of ${opts.from} ${where}, ` +
    `to become ${replacement}. ${samples}.${more} ` +
    'Nothing has changed yet. Say confirm replace, or yes, to apply it, or cancel replace to stop.'
  );
}

/**
 * Identity of a previewed match set. Confirming re-scans and
 * compares fingerprints: if any file changed since the preview —
 * a match moved, appeared, or vanished — the fingerprints differ
 * and the stale confirm applies nothing.
 */
export function matchFingerprint(matches: readonly SearchMatch[]): string {
  return sortMatches(matches)
    .map(
      (m) =>
        `${m.fileKey ?? m.file ?? ''}\0${m.line}\0${m.character}\0${m.length}`,
    )
    .join('\n');
}

export function sameMatches(
  a: readonly SearchMatch[],
  b: readonly SearchMatch[],
): boolean {
  return matchFingerprint(a) === matchFingerprint(b);
}

/** A preview older than the TTL must be re-previewed, not applied. */
export function isPreviewExpired(
  createdAt: number,
  now: number,
  ttlMs: number = REPLACE_PREVIEW_TTL_MS,
): boolean {
  return now - createdAt > ttlMs;
}
