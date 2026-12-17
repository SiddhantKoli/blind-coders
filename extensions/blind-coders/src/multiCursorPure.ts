/**
 * Multi-cursor editing by voice — pure TypeScript, no VS Code
 * dependency, unit-testable with plain node (see
 * src/test/multiCursor.test.ts). multiCursorHandlers.ts owns the
 * editor wiring.
 *
 * A blind user cannot see how many cursors are live or where they
 * sit, so every operation here is planned as data first and the
 * handler speaks the result: which line the new cursor landed on,
 * how many cursors there are now and on which lines, and when an
 * add is refused (top/bottom of file, or a cursor already there)
 * instead of silently doing nothing.
 */

export interface CursorPosition {
  /** 0-based line, as the editor counts. */
  line: number;
  /** 0-based character offset within the line. */
  character: number;
}

/**
 * One cursor/selection, anchor/active like vscode.Selection so a
 * reversed selection keeps its direction when it is copied to the
 * line above or below.
 */
export interface CursorSelection {
  anchor: CursorPosition;
  active: CursorPosition;
}

export type CursorDirection = 'above' | 'below';

function comparePosition(a: CursorPosition, b: CursorPosition): number {
  return a.line - b.line || a.character - b.character;
}

export function selectionStart(sel: CursorSelection): CursorPosition {
  return comparePosition(sel.anchor, sel.active) <= 0 ? sel.anchor : sel.active;
}

export function selectionEnd(sel: CursorSelection): CursorPosition {
  return comparePosition(sel.anchor, sel.active) <= 0 ? sel.active : sel.anchor;
}

export function isEmptySelection(sel: CursorSelection): boolean {
  return (
    sel.anchor.line === sel.active.line &&
    sel.anchor.character === sel.active.character
  );
}

function sameSelection(a: CursorSelection, b: CursorSelection): boolean {
  return (
    a.anchor.line === b.anchor.line &&
    a.anchor.character === b.anchor.character &&
    a.active.line === b.active.line &&
    a.active.character === b.active.character
  );
}

/** Selections in document order (by start, then end). */
export function sortSelections(
  selections: readonly CursorSelection[],
): CursorSelection[] {
  return [...selections].sort(
    (a, b) =>
      comparePosition(selectionStart(a), selectionStart(b)) ||
      comparePosition(selectionEnd(a), selectionEnd(b)),
  );
}

export type AddCursorPlan =
  | {
      ok: true;
      /** Every selection after the add, in document order. */
      selections: CursorSelection[];
      /** The cursor that was added. */
      added: CursorSelection;
    }
  | { ok: false; reason: 'top' | 'bottom' | 'already-there' | 'no-cursor' };

/**
 * Plan "add cursor above/below".
 *
 * The new cursor goes one line past the outermost existing cursor
 * in that direction (topmost for above, bottommost for below), so
 * saying the phrase again keeps extending the stack instead of
 * re-adding beside the original cursor. A single-line selection is
 * copied with its span, columns clamped to the target line's
 * length, so "select this word, add cursor below, type" edits the
 * same columns on both lines; a multi-line selection collapses to
 * a bare cursor at its active column, since copying the whole span
 * would overlap the original. Refuses at the file edge and when an
 * identical cursor already sits on the target line.
 */
export function planAddCursor(
  selections: readonly CursorSelection[],
  direction: CursorDirection,
  lineLengths: readonly number[],
): AddCursorPlan {
  if (selections.length === 0 || lineLengths.length === 0) {
    return { ok: false, reason: 'no-cursor' };
  }
  const sorted = sortSelections(selections);
  const base = direction === 'below' ? sorted[sorted.length - 1] : sorted[0];
  const baseLine =
    direction === 'below' ? selectionEnd(base).line : selectionStart(base).line;
  const targetLine = baseLine + (direction === 'below' ? 1 : -1);
  if (targetLine < 0) {
    return { ok: false, reason: 'top' };
  }
  if (targetLine >= lineLengths.length) {
    return { ok: false, reason: 'bottom' };
  }
  const clamp = (character: number): number =>
    Math.max(0, Math.min(character, lineLengths[targetLine]));
  const singleLine = base.anchor.line === base.active.line;
  const added: CursorSelection = singleLine
    ? {
        anchor: { line: targetLine, character: clamp(base.anchor.character) },
        active: { line: targetLine, character: clamp(base.active.character) },
      }
    : {
        anchor: { line: targetLine, character: clamp(base.active.character) },
        active: { line: targetLine, character: clamp(base.active.character) },
      };
  if (selections.some((sel) => sameSelection(sel, added))) {
    return { ok: false, reason: 'already-there' };
  }
  return { ok: true, selections: sortSelections([...selections, added]), added };
}

/**
 * The identifier at a column, for bare "select all occurrences"
 * (the word under the cursor). A cursor touching either end of the
 * word counts. Returns the word and its span, or undefined when
 * the cursor sits on punctuation or whitespace with no word beside
 * it.
 */
export function wordAtColumn(
  lineText: string,
  character: number,
): { text: string; start: number; end: number } | undefined {
  const isWordChar = (ch: string | undefined): boolean =>
    ch !== undefined && /[\p{L}\p{N}_$]/u.test(ch);
  let start = Math.max(0, Math.min(character, lineText.length));
  let end = start;
  while (start > 0 && isWordChar(lineText[start - 1])) {
    start -= 1;
  }
  while (end < lineText.length && isWordChar(lineText[end])) {
    end += 1;
  }
  if (end === start) {
    return undefined;
  }
  const text = lineText.slice(start, end);
  // A bare number is not a word worth multi-selecting.
  if (!/[\p{L}_$]/u.test(text)) {
    return undefined;
  }
  return { text, start, end };
}

export interface OccurrenceMatch {
  line: number;
  character: number;
  length: number;
}

const WORD_CHAR = /[\p{L}\p{N}_$]/u;

/**
 * Every whole-word, case-sensitive occurrence of `word` — the
 * rename-style match bare "select all occurrences" wants, so
 * selecting `token` does not also grab the `token` inside
 * `userToken` or `Token`. (The named form, "select all
 * occurrences of token", keeps its older case-insensitive
 * substring match in edit.ts.)
 */
export function findWholeWordOccurrences(
  lines: readonly string[],
  word: string,
): OccurrenceMatch[] {
  if (!word) {
    return [];
  }
  const matches: OccurrenceMatch[] = [];
  lines.forEach((lineText, line) => {
    let from = 0;
    for (;;) {
      const at = lineText.indexOf(word, from);
      if (at < 0) {
        break;
      }
      const before = at > 0 ? lineText[at - 1] : undefined;
      const after = lineText[at + word.length];
      if (
        (before === undefined || !WORD_CHAR.test(before)) &&
        (after === undefined || !WORD_CHAR.test(after))
      ) {
        matches.push({ line, character: at, length: word.length });
      }
      from = at + word.length;
    }
  });
  return matches;
}

/**
 * Every exact (case-sensitive) occurrence of arbitrary selected
 * text, for when the selection is not a plain identifier
 * ("foo(", "a + b"). Overlapping matches are not double-counted.
 */
export function findExactOccurrences(
  lines: readonly string[],
  text: string,
): OccurrenceMatch[] {
  if (!text) {
    return [];
  }
  const matches: OccurrenceMatch[] = [];
  lines.forEach((lineText, line) => {
    let from = 0;
    for (;;) {
      const at = lineText.indexOf(text, from);
      if (at < 0) {
        break;
      }
      matches.push({ line, character: at, length: text.length });
      from = at + text.length;
    }
  });
  return matches;
}

/** True when the text is one identifier, so whole-word matching applies. */
export function isIdentifier(text: string): boolean {
  return /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(text);
}

/** "line 5" / "lines 2, 5 and 9" (1-based), capped with "and N more". */
export function describeCursorLines(
  selections: readonly CursorSelection[],
  maxLines = 8,
): string {
  const lines = sortSelections(selections).map(
    (sel) => selectionStart(sel).line + 1,
  );
  const shown = lines.slice(0, maxLines);
  const parts = shown.map(String);
  const extra = lines.length - shown.length;
  if (extra > 0) {
    parts.push(`${extra} more`);
  }
  if (parts.length === 1) {
    return `line ${parts[0]}`;
  }
  return `lines ${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** Spoken answer to "how many cursors": count plus where they sit. */
export function formatCursorCount(
  selections: readonly CursorSelection[],
): string {
  if (selections.length === 0) {
    return 'No cursor. Open a file first.';
  }
  if (selections.length === 1) {
    const only = selections[0];
    const line = selectionStart(only).line + 1;
    return isEmptySelection(only)
      ? `One cursor, on line ${line}.`
      : `One cursor, with a selection on line ${line}.`;
  }
  const selecting = selections.filter((sel) => !isEmptySelection(sel)).length;
  const selectingNote =
    selecting === selections.length
      ? ' Each one has text selected.'
      : selecting > 0
        ? ` ${selecting} of them have text selected.`
        : '';
  return (
    `${selections.length} cursors, on ${describeCursorLines(selections)}.` +
    selectingNote +
    ' Say collapse cursors to go back to one.'
  );
}

/** Spoken result of a successful add, naming the new line and total. */
export function formatAddedCursor(
  direction: CursorDirection,
  added: CursorSelection,
  total: number,
): string {
  const line = selectionStart(added).line + 1;
  const span = isEmptySelection(added)
    ? ''
    : `, selecting columns ${selectionStart(added).character + 1} to ${selectionEnd(added).character}`;
  return `Added a cursor ${direction}, on line ${line}${span}. ${total} cursors now.`;
}

/** Spoken refusal when an add cannot happen. */
export function formatAddCursorRefusal(
  direction: CursorDirection,
  reason: 'top' | 'bottom' | 'already-there' | 'no-cursor',
  total: number,
): string {
  switch (reason) {
    case 'top':
      return `Already at the top of the file — no line above for another cursor. ${total} ${total === 1 ? 'cursor' : 'cursors'}.`;
    case 'bottom':
      return `Already at the bottom of the file — no line below for another cursor. ${total} ${total === 1 ? 'cursor' : 'cursors'}.`;
    case 'already-there':
      return `A cursor is already there ${direction}. ${total} cursors.`;
    case 'no-cursor':
      return 'No cursor. Open a file first.';
  }
}
