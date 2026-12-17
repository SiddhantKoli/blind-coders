/**
 * Selection / line editing by voice — pure TypeScript, no VS Code
 * dependency, unit-testable with plain node (see
 * src/test/selectEdit.test.ts). selectEditHandlers.ts owns the
 * editor wiring.
 *
 * "Select this function" prefers the language's symbol provider in
 * the handler; the range finders here are the honest fallback when
 * there is no provider (plain text, an unsupported language): brace
 * matching that ignores braces inside strings and comments, and
 * indentation blocks for Python-style code. They are scans, not a
 * parse — a brace inside a regex literal or a heredoc can fool the
 * brace scan, which is why the handler always speaks the exact
 * lines it selected, so a wrong span is heard, not silent.
 *
 * Every editing operation is planned here as whole lines: the
 * handler replaces one contiguous span of lines with the planned
 * lines, so duplicate / move / comment / indent all land as a
 * single undoable edit and the spoken result names the lines.
 */

import type { CommentStyle } from './docsVoicePure';

/** Inclusive 0-based line range, as the editor counts lines. */
export interface LineRange {
  start: number;
  end: number;
}

/**
 * The whole lines a selection touches. A selection ending at
 * column 0 of a line does not include that line (the editor's own
 * convention when selecting whole lines), unless it is the only
 * line — a bare cursor still means its line.
 */
export function selectionLineRange(
  startLine: number,
  endLine: number,
  endCharacter: number,
): LineRange {
  const end =
    endCharacter === 0 && endLine > startLine ? endLine - 1 : endLine;
  return { start: startLine, end: Math.max(startLine, end) };
}

/** "line 5" / "lines 5 to 9", 1-based as spoken. */
export function describeLineRange(range: LineRange): string {
  return range.start === range.end
    ? `line ${range.start + 1}`
    : `lines ${range.start + 1} to ${range.end + 1}`;
}

/** How many lines a range spans, for "5 lines" in spoken results. */
export function lineRangeCount(range: LineRange): number {
  return range.end - range.start + 1;
}

/**
 * A line as read back before a destructive confirm: trimmed and
 * capped, so "delete this line" is confirmed against what the line
 * actually says. A blank line says so instead of reading silence.
 */
export function previewLine(text: string, limit = 80): string {
  const trimmed = text.trim();
  if (!trimmed) {
    return 'a blank line';
  }
  return trimmed.length > limit
    ? `${trimmed.slice(0, limit - 1).trimEnd()}…`
    : trimmed;
}

/**
 * The question a delete asks before it deletes — the exact lines
 * and their content, so a misheard "delete" is caught by ear.
 * Nothing is deleted until the user answers yes (see the handler).
 */
export function deleteConfirmPrompt(
  lines: string[],
  range: LineRange,
): string {
  if (range.start === range.end) {
    return (
      `Delete line ${range.start + 1}: ${previewLine(lines[range.start] ?? '')}? ` +
      'Say yes to delete it, or no to keep it.'
    );
  }
  const first = previewLine(lines[range.start] ?? '', 60);
  return (
    `Delete ${describeLineRange(range)}, ${lineRangeCount(range)} lines, ` +
    `starting with: ${first}? Say yes to delete them, or no to keep them.`
  );
}

function indentWidth(text: string): number {
  const match = text.match(/^[\t ]*/);
  return match ? match[0].replace(/\t/g, '    ').length : 0;
}

function isBlank(text: string): boolean {
  return text.trim() === '';
}

/**
 * Lines with strings and comments blanked out, so brace matching
 * is not fooled by `"}"` or `// }`. Handles line comments (`//`,
 * `#`), block comments across lines, and single / double /
 * backtick strings with backslash escapes. A `#` only starts a
 * comment at the start of the (trimmed) line or after whitespace,
 * so `a#b` in other languages keeps its braces. Template-literal
 * `${…}` expressions are blanked with the string — a block opened
 * only inside one is not a block the user can select anyway.
 */
export function stripStringsAndComments(lines: string[]): string[] {
  const out: string[] = [];
  let inBlockComment = false;
  for (const line of lines) {
    let result = '';
    let quote: string | undefined;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      const next = line[i + 1] ?? '';
      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false;
          i += 1;
          result += '  ';
        } else {
          result += ' ';
        }
        continue;
      }
      if (quote) {
        result += ' ';
        if (ch === '\\') {
          if (i + 1 < line.length) {
            result += ' ';
            i += 1;
          }
        } else if (ch === quote) {
          quote = undefined;
        }
        continue;
      }
      if (ch === '/' && next === '/') {
        result += ' '.repeat(line.length - i);
        break;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        result += '  ';
        i += 1;
        continue;
      }
      if (
        ch === '#' &&
        (result.trim() === '' || /\s/.test(line[i - 1] ?? ' '))
      ) {
        result += ' '.repeat(line.length - i);
        break;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        quote = ch;
        result += ' ';
        continue;
      }
      result += ch;
    }
    out.push(result);
  }
  return out;
}

interface BracePair {
  openLine: number;
  closeLine: number;
}

/** Every matched `{ … }` pair, innermost last by opening order. */
function bracePairs(lines: string[]): BracePair[] {
  const stripped = stripStringsAndComments(lines);
  const pairs: BracePair[] = [];
  const stack: number[] = [];
  stripped.forEach((line, index) => {
    for (const ch of line) {
      if (ch === '{') {
        stack.push(index);
      } else if (ch === '}') {
        const openLine = stack.pop();
        if (openLine !== undefined) {
          pairs.push({ openLine, closeLine: index });
        }
      }
    }
  });
  return pairs;
}

/**
 * The brace block the cursor is in: the innermost `{ … }` pair
 * whose lines include the cursor, from the line that opens it to
 * the line that closes it. Undefined when no pair encloses the
 * cursor (top-level code, Python).
 */
export function findBraceBlockRange(
  lines: string[],
  cursorLine: number,
): LineRange | undefined {
  let best: BracePair | undefined;
  for (const pair of bracePairs(lines)) {
    if (pair.openLine <= cursorLine && cursorLine <= pair.closeLine) {
      if (
        !best ||
        pair.closeLine - pair.openLine < best.closeLine - best.openLine
      ) {
        best = pair;
      }
    }
  }
  return best ? { start: best.openLine, end: best.closeLine } : undefined;
}

/**
 * The indentation block the cursor is in (Python and friends): the
 * nearest header above — a less-indented line ending in `:` — plus
 * every following line indented deeper than it. A cursor on the
 * header itself selects that header's block. Blank lines inside
 * the block are kept; trailing blank lines are not. Undefined
 * when no header encloses the cursor.
 */
export function findIndentBlockRange(
  lines: string[],
  cursorLine: number,
): LineRange | undefined {
  const cursorText = lines[cursorLine] ?? '';
  const cursorIndent = isBlank(cursorText)
    ? Number.POSITIVE_INFINITY
    : indentWidth(cursorText);
  // Cursor on a header line: that line heads the block.
  let header = -1;
  if (
    !isBlank(cursorText) &&
    cursorText.trimEnd().endsWith(':') &&
    cursorLine + 1 < lines.length
  ) {
    header = cursorLine;
  } else {
    for (let i = cursorLine - 1; i >= 0; i--) {
      const text = lines[i];
      if (isBlank(text)) {
        continue;
      }
      const indent = indentWidth(text);
      if (indent < cursorIndent) {
        if (text.trimEnd().endsWith(':')) {
          header = i;
        }
        break;
      }
    }
  }
  if (header < 0) {
    return undefined;
  }
  const headerIndent = indentWidth(lines[header]);
  let end = header;
  for (let i = header + 1; i < lines.length; i++) {
    const text = lines[i];
    if (isBlank(text)) {
      continue;
    }
    if (indentWidth(text) <= headerIndent) {
      break;
    }
    end = i;
  }
  if (end === header || cursorLine > end) {
    return undefined;
  }
  return { start: header, end };
}

/**
 * "Select this block": the innermost brace block, else the
 * indentation block. Undefined when the cursor is not inside any
 * block — the handler says so rather than selecting the line and
 * calling it a block.
 */
export function findBlockRange(
  lines: string[],
  cursorLine: number,
): LineRange | undefined {
  return (
    findBraceBlockRange(lines, cursorLine) ??
    findIndentBlockRange(lines, cursorLine)
  );
}

const FUNCTION_SIGNATURE =
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\s*\*?\s*([A-Za-z_$][\w$]*)|def\s+([A-Za-z_]\w*)|func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)|fn\s+([A-Za-z_]\w*))\b/;
const ARROW_SIGNATURE =
  /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>/;
const METHOD_SIGNATURE =
  /^\s*(?:public|private|protected|static|async|override|\s)*([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::[^{]+)?\{/;
const NOT_METHODS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'else', 'do',
]);

/** The function name a signature line declares, if it declares one. */
export function functionNameOnLine(text: string): string | undefined {
  const match =
    FUNCTION_SIGNATURE.exec(text) ??
    ARROW_SIGNATURE.exec(text) ??
    METHOD_SIGNATURE.exec(text);
  if (!match) {
    return undefined;
  }
  const name = match.slice(1).find((group) => group !== undefined);
  return name && !NOT_METHODS.has(name) ? name : undefined;
}

/**
 * Fallback "select this function" when no symbol provider answers:
 * scan up from the cursor for the nearest signature, then take its
 * brace block (or indentation block for `def …:`). The scan stops
 * at a dedented signature boundary only by distance — 200 lines up
 * is the honest limit, and the result must still contain the
 * cursor, so a function above the cursor is never selected.
 */
export function findFunctionRange(
  lines: string[],
  cursorLine: number,
): { name: string; range: LineRange } | undefined {
  for (let i = cursorLine; i >= Math.max(0, cursorLine - 200); i--) {
    const name = functionNameOnLine(lines[i] ?? '');
    if (!name) {
      continue;
    }
    const range =
      findBraceBlockRange(lines, i) ??
      findIndentBlockRange(lines, i) ??
      // One-line body (`const f = () => 1;`): the line itself.
      (i === cursorLine ? { start: i, end: i } : undefined);
    if (range && range.start <= cursorLine && cursorLine <= range.end) {
      return { name, range };
    }
    if (range && range.end < cursorLine) {
      // The nearest function above ends before the cursor: the
      // cursor is between functions, not inside one.
      return undefined;
    }
  }
  return undefined;
}

/** Is this line already a comment in the given style? */
export function isCommentedLine(text: string, style: CommentStyle): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith(style.open)) {
    return false;
  }
  return !style.close || trimmed.endsWith(style.close);
}

export interface ToggleCommentResult {
  lines: string[];
  action: 'commented' | 'uncommented';
  /** Non-blank lines changed. */
  changed: number;
}

/**
 * Toggle comments over whole lines, the way Ctrl+/ does: if every
 * non-blank line is already a comment, uncomment them all;
 * otherwise comment them all. The marker goes after each line's
 * own indent, so indentation (and Python blocks) survive. Blank
 * lines are left alone.
 */
export function toggleCommentLines(
  lines: string[],
  style: CommentStyle,
): ToggleCommentResult {
  const nonBlank = lines.filter((line) => !isBlank(line));
  const uncomment =
    nonBlank.length > 0 &&
    nonBlank.every((line) => isCommentedLine(line, style));
  let changed = 0;
  const out = lines.map((line) => {
    if (isBlank(line)) {
      return line;
    }
    changed += 1;
    const indent = line.match(/^\s*/)?.[0] ?? '';
    const body = line.slice(indent.length);
    if (uncomment) {
      let rest = body.slice(style.open.length);
      if (rest.startsWith(' ')) {
        rest = rest.slice(1);
      }
      if (style.close && rest.trimEnd().endsWith(style.close)) {
        rest = rest
          .trimEnd()
          .slice(0, rest.trimEnd().length - style.close.length)
          .trimEnd();
      }
      return indent + rest;
    }
    return style.close
      ? `${indent}${style.open} ${body} ${style.close}`
      : `${indent}${style.open} ${body}`;
  });
  return {
    lines: out,
    action: uncomment ? 'uncommented' : 'commented',
    changed,
  };
}

export interface IndentResult {
  lines: string[];
  /** Lines whose indent actually changed. */
  changed: number;
}

/** Indent whole lines by one unit. Blank lines stay blank. */
export function indentLines(lines: string[], unit: string): IndentResult {
  let changed = 0;
  const out = lines.map((line) => {
    if (isBlank(line)) {
      return line;
    }
    changed += 1;
    return unit + line;
  });
  return { lines: out, changed };
}

/**
 * Outdent whole lines by one level: a leading tab, the exact
 * indent unit, or up to `tabSize` leading spaces — whichever the
 * line actually has. Lines already at the left margin are left
 * alone and not counted, so the handler can say so honestly.
 */
export function outdentLines(
  lines: string[],
  unit: string,
  tabSize: number,
): IndentResult {
  let changed = 0;
  const out = lines.map((line) => {
    if (isBlank(line)) {
      return line;
    }
    if (line.startsWith('\t')) {
      changed += 1;
      return line.slice(1);
    }
    if (unit && line.startsWith(unit)) {
      changed += 1;
      return line.slice(unit.length);
    }
    const spaces = line.match(/^ +/)?.[0].length ?? 0;
    if (spaces > 0) {
      changed += 1;
      return line.slice(Math.min(spaces, Math.max(1, tabSize)));
    }
    return line;
  });
  return { lines: out, changed };
}

export interface MovePlan {
  /** Span of lines to replace (the block plus its neighbour). */
  segment: LineRange;
  /** Replacement lines for that span, in their new order. */
  segmentLines: string[];
  /** Where the moved block lands. */
  newRange: LineRange;
}

/**
 * Move whole lines one line up or down, swapping with the single
 * neighbouring line. Undefined at the top / bottom of the file —
 * there is nowhere to move to, and the handler says so.
 */
export function planMoveLines(
  lines: string[],
  range: LineRange,
  direction: 'up' | 'down',
): MovePlan | undefined {
  const block = lines.slice(range.start, range.end + 1);
  if (direction === 'up') {
    if (range.start === 0) {
      return undefined;
    }
    return {
      segment: { start: range.start - 1, end: range.end },
      segmentLines: [...block, lines[range.start - 1]],
      newRange: { start: range.start - 1, end: range.end - 1 },
    };
  }
  if (range.end >= lines.length - 1) {
    return undefined;
  }
  return {
    segment: { start: range.start, end: range.end + 1 },
    segmentLines: [lines[range.end + 1], ...block],
    newRange: { start: range.start + 1, end: range.end + 1 },
  };
}

/**
 * Duplicate whole lines directly below themselves. The copy's
 * range is returned so the handler can select it — the user hears
 * where the copy landed and can delete or edit it next.
 */
export function planDuplicateLines(
  lines: string[],
  range: LineRange,
): { segmentLines: string[]; copyRange: LineRange } {
  const block = lines.slice(range.start, range.end + 1);
  const count = block.length;
  return {
    segmentLines: [...block, ...block],
    copyRange: { start: range.start + count, end: range.end + count },
  };
}

export interface DeletePlan {
  startLine: number;
  startCharacter: number;
  endLine: number;
  endCharacter: number;
}

/**
 * The exact character span that removes whole lines including
 * their newline: from the first line's start to the next line's
 * start, or — for the last line — from the previous line's end.
 * Deleting the only line of a file leaves one empty line, as the
 * editor itself does.
 */
export function planDeleteLines(
  lines: string[],
  range: LineRange,
): DeletePlan {
  if (range.end + 1 < lines.length) {
    return {
      startLine: range.start,
      startCharacter: 0,
      endLine: range.end + 1,
      endCharacter: 0,
    };
  }
  if (range.start > 0) {
    return {
      startLine: range.start - 1,
      startCharacter: (lines[range.start - 1] ?? '').length,
      endLine: range.end,
      endCharacter: (lines[range.end] ?? '').length,
    };
  }
  return {
    startLine: 0,
    startCharacter: 0,
    endLine: range.end,
    endCharacter: (lines[range.end] ?? '').length,
  };
}
