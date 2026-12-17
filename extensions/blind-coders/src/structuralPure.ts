/**
 * Structural selection / navigation — pure TypeScript, no VS Code
 * dependency (loop 13, FEATURE AB). structuralHandlers.ts owns the
 * editor wiring; everything here is plain text + offsets in,
 * ranges and speakable strings out, unit-testable with node.
 *
 * The sighted equivalents are Ctrl+Shift+\ (go to matching
 * bracket), editor text objects ("select inside parentheses") and
 * smart select (expand / shrink selection). A blind user cannot
 * see where a pair starts or ends, so every result here is spoken
 * with what was selected, its lines and its character count — and
 * when there is no pair around the cursor the answer says so
 * instead of selecting something else and calling it close enough.
 *
 * The pair scan ignores brackets inside strings and comments
 * (`"}"`, `// }`) and treats quotes as pairs of their own, so
 * "select inside quotes" takes the string content. It is a scan,
 * not a parse: brackets inside a regex literal, a template
 * literal's `${…}` expression, or a Rust lifetime (`'a`) can fool
 * it, and angle brackets are never pairs (generics vs comparison
 * is not decidable by scanning). The spoken line/character counts
 * are how a wrong span is heard, not silent.
 */

export type StructuralLanguage = 'en' | 'hi';

/** A delimiter pair kind. Bare "brackets" in a phrase means any. */
export type PairKind = 'parentheses' | 'squareBrackets' | 'braces' | 'quotes';
export type RequestedPair = PairKind | 'any';

/** A matched delimiter pair, as offsets into the document text. */
export interface DelimiterPair {
  kind: PairKind;
  /** Offset of the opening delimiter. */
  open: number;
  /** Offset of the closing delimiter. */
  close: number;
  /** Delimiter lengths (3 for Python triple quotes, else 1). */
  openLength: number;
  closeLength: number;
}

/** Half-open offset range [start, end), as the editor selects. */
export interface OffsetRange {
  start: number;
  end: number;
}

const OPENERS: Record<string, PairKind> = {
  '(': 'parentheses',
  '[': 'squareBrackets',
  '{': 'braces',
};
const CLOSERS: Record<string, PairKind> = {
  ')': 'parentheses',
  ']': 'squareBrackets',
  '}': 'braces',
};
const QUOTES = new Set(['"', "'", '`']);

/**
 * Every matched pair in the text: brackets matched by nesting,
 * quotes matched as string delimiters. Brackets inside strings
 * and comments never pair, and an unmatched closer is ignored
 * rather than paired with whatever happens to be open.
 */
export function scanPairs(text: string): DelimiterPair[] {
  const pairs: DelimiterPair[] = [];
  const stack: { kind: PairKind; open: number }[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1] ?? '';
    // Line comments: // anywhere, # at a line start or after
    // whitespace (the same rule selectEditPure uses, so `a#b`
    // keeps its braces and a Python comment loses its brackets).
    if (
      (ch === '/' && next === '/') ||
      (ch === '#' && (i === 0 || /\s/.test(text[i - 1])))
    ) {
      const eol = text.indexOf('\n', i);
      i = eol === -1 ? text.length : eol;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 2;
      continue;
    }
    if (QUOTES.has(ch)) {
      // An apostrophe inside or after a word ("don't", "users'")
      // is prose, not a string opener.
      if (ch === "'" && i > 0 && /[\p{L}\p{N}_]/u.test(text[i - 1])) {
        i += 1;
        continue;
      }
      const triple =
        ch !== '`' && text.startsWith(ch.repeat(3), i) ? 3 : 1;
      const delimiter = ch.repeat(triple);
      let j = i + triple;
      let closed = -1;
      while (j < text.length) {
        if (text[j] === '\\') {
          j += 2;
          continue;
        }
        if (text.startsWith(delimiter, j)) {
          closed = j;
          break;
        }
        // Single/double-quoted strings do not span lines; an
        // unterminated quote is not a pair.
        if (text[j] === '\n' && triple === 1 && ch !== '`') {
          break;
        }
        j += 1;
      }
      if (closed === -1) {
        // Skip just the opener and rescan: a later quote on the
        // line may still pair with one after it.
        i += triple;
        continue;
      }
      pairs.push({
        kind: 'quotes',
        open: i,
        close: closed,
        openLength: triple,
        closeLength: triple,
      });
      i = closed + triple;
      continue;
    }
    const openerKind = OPENERS[ch];
    if (openerKind) {
      stack.push({ kind: openerKind, open: i });
      i += 1;
      continue;
    }
    const closerKind = CLOSERS[ch];
    if (closerKind) {
      // Match the nearest open delimiter of this kind; anything
      // opened inside it and never closed is discarded, not
      // paired across this closer.
      for (let s = stack.length - 1; s >= 0; s--) {
        if (stack[s].kind === closerKind) {
          pairs.push({
            kind: closerKind,
            open: stack[s].open,
            close: i,
            openLength: 1,
            closeLength: 1,
          });
          stack.length = s;
          break;
        }
      }
      i += 1;
      continue;
    }
    i += 1;
  }
  return pairs.sort((a, b) => a.open - b.open);
}

/** The range between a pair's delimiters (may be empty). */
export function pairInsideRange(pair: DelimiterPair): OffsetRange {
  return { start: pair.open + pair.openLength, end: pair.close };
}

/** The range of a pair including both delimiters. */
export function pairIncludingRange(pair: DelimiterPair): OffsetRange {
  return { start: pair.open, end: pair.close + pair.closeLength };
}

/**
 * Does this pair surround the cursor? The cursor counts as
 * inside when it sits on either delimiter or anywhere between
 * them — a cursor right after the closing delimiter is outside.
 */
function pairSurrounds(pair: DelimiterPair, cursor: number): boolean {
  return pair.open <= cursor && cursor <= pair.close;
}

/**
 * The innermost pair around the cursor, optionally of one kind.
 * "Brackets" with no kind named means the innermost pair of any
 * kind, quotes included; the spoken result names the actual kind
 * so the user hears which pair was taken.
 */
export function findEnclosingPair(
  text: string,
  cursor: number,
  requested: RequestedPair = 'any',
): DelimiterPair | undefined {
  let best: DelimiterPair | undefined;
  for (const pair of scanPairs(text)) {
    if (requested !== 'any' && pair.kind !== requested) {
      continue;
    }
    if (!pairSurrounds(pair, cursor)) {
      continue;
    }
    if (!best || pair.close - pair.open < best.close - best.open) {
      best = pair;
    }
  }
  return best;
}

export interface MatchingJump {
  pair: DelimiterPair;
  /** Offset of the delimiter the cursor was on. */
  from: number;
  /** Offset of its match — where the cursor lands. */
  to: number;
  /** Whether the match is the opening or the closing delimiter. */
  target: 'opening' | 'closing';
}

/**
 * "Go to matching bracket": the delimiter at the cursor (or just
 * before it, where a cursor after typing `)` sits) and its match.
 * Undefined when the cursor is not on a delimiter at all — the
 * handler says so rather than jumping to some enclosing pair's
 * end and pretending that was the match.
 */
export function findMatchingDelimiter(
  text: string,
  cursor: number,
): MatchingJump | undefined {
  const pairs = scanPairs(text);
  for (const offset of [cursor, cursor - 1]) {
    if (offset < 0 || offset >= text.length) {
      continue;
    }
    for (const pair of pairs) {
      if (offset >= pair.open && offset < pair.open + pair.openLength) {
        return { pair, from: pair.open, to: pair.close, target: 'closing' };
      }
      if (offset >= pair.close && offset < pair.close + pair.closeLength) {
        return { pair, from: pair.close, to: pair.open, target: 'opening' };
      }
    }
  }
  return undefined;
}

const WORD_CHAR = /[\p{L}\p{N}_$]/u;

/** The word at an offset (cursor on it or right after it). */
export function wordRangeAt(
  text: string,
  offset: number,
): OffsetRange | undefined {
  let anchor = -1;
  if (offset < text.length && WORD_CHAR.test(text[offset])) {
    anchor = offset;
  } else if (offset > 0 && WORD_CHAR.test(text[offset - 1])) {
    anchor = offset - 1;
  }
  if (anchor === -1) {
    return undefined;
  }
  let start = anchor;
  while (start > 0 && WORD_CHAR.test(text[start - 1])) {
    start -= 1;
  }
  let end = anchor + 1;
  while (end < text.length && WORD_CHAR.test(text[end])) {
    end += 1;
  }
  return { start, end };
}

/** The whole line (without its newline) holding an offset. */
export function lineRangeAt(text: string, offset: number): OffsetRange {
  const clamped = Math.max(0, Math.min(offset, text.length));
  const start = text.lastIndexOf('\n', clamped - 1) + 1;
  const newline = text.indexOf('\n', clamped);
  return { start, end: newline === -1 ? text.length : newline };
}

/** 0-based line and column of an offset, as the editor counts. */
export function offsetToLineColumn(
  text: string,
  offset: number,
): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(offset, text.length));
  let line = 0;
  let lineStart = 0;
  for (let i = 0; i < clamped; i++) {
    if (text[i] === '\n') {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, column: clamped - lineStart };
}

/** Offset of a 0-based line/column, clamped to the text. */
export function lineColumnToOffset(
  text: string,
  line: number,
  column: number,
): number {
  let current = 0;
  let i = 0;
  while (current < line && i < text.length) {
    if (text[i] === '\n') {
      current += 1;
    }
    i += 1;
  }
  const range = lineRangeAt(text, i);
  return Math.min(range.start + Math.max(0, column), range.end);
}

/** 1-based first/last line a range touches, as spoken. */
export function rangeLines(
  text: string,
  range: OffsetRange,
): { first: number; last: number } {
  const first = offsetToLineColumn(text, range.start).line + 1;
  // The last included character decides the last line, so a range
  // ending at a line start does not claim that line.
  const lastOffset = range.end > range.start ? range.end - 1 : range.start;
  const last = offsetToLineColumn(text, lastOffset).line + 1;
  return { first, last: Math.max(first, last) };
}

// ---------------------------------------------------------------------------
// Expand / shrink ladder
// ---------------------------------------------------------------------------

export type CandidateKind =
  | 'word'
  | 'inside'
  | 'including'
  | 'line'
  | 'block'
  | 'function';

export interface StructuralCandidate extends OffsetRange {
  kind: CandidateKind;
  pairKind?: PairKind;
  /** Function name, for the spoken label. */
  name?: string;
}

/** Equal ranges keep the most specific label. */
const KIND_PRIORITY: Record<CandidateKind, number> = {
  function: 5,
  block: 4,
  including: 3,
  inside: 2,
  line: 1,
  word: 0,
};

function containsRange(outer: OffsetRange, inner: OffsetRange): boolean {
  return outer.start <= inner.start && inner.end <= outer.end;
}

/**
 * The expand/shrink ladder around the current selection: the
 * word, inside then including each enclosing pair (innermost
 * first by size), the line, and the block/function ranges the
 * handler supplies from the symbol provider or the brace scan.
 * Candidates are deduplicated and sorted smallest first; expand
 * and shrink then walk this list, so each step strictly grows or
 * shrinks — never sideways.
 */
export function buildExpandCandidates(
  text: string,
  current: OffsetRange,
  extras: StructuralCandidate[] = [],
): StructuralCandidate[] {
  const candidates: StructuralCandidate[] = [];
  const word =
    wordRangeAt(text, current.start) ??
    (current.end > current.start
      ? wordRangeAt(text, current.end - 1)
      : undefined);
  if (word) {
    candidates.push({ ...word, kind: 'word' });
  }
  for (const pair of scanPairs(text)) {
    const inside = pairInsideRange(pair);
    const including = pairIncludingRange(pair);
    const surrounds =
      current.start === current.end
        ? pairSurrounds(pair, current.start)
        : containsRange(including, current);
    if (!surrounds) {
      continue;
    }
    if (
      current.start === current.end || containsRange(inside, current)
    ) {
      candidates.push({ ...inside, kind: 'inside', pairKind: pair.kind });
    }
    candidates.push({ ...including, kind: 'including', pairKind: pair.kind });
  }
  candidates.push({ ...lineRangeAt(text, current.start), kind: 'line' });
  candidates.push(...extras);

  const byRange = new Map<string, StructuralCandidate>();
  for (const candidate of candidates) {
    const key = `${candidate.start}:${candidate.end}`;
    const existing = byRange.get(key);
    if (
      !existing ||
      KIND_PRIORITY[candidate.kind] > KIND_PRIORITY[existing.kind]
    ) {
      byRange.set(key, candidate);
    }
  }
  return [...byRange.values()].sort(
    (a, b) => a.end - a.start - (b.end - b.start) || b.start - a.start,
  );
}

/** The smallest candidate strictly containing the current range. */
export function nextExpandCandidate(
  candidates: StructuralCandidate[],
  current: OffsetRange,
): StructuralCandidate | undefined {
  return candidates.find(
    (candidate) =>
      containsRange(candidate, current) &&
      candidate.end - candidate.start > current.end - current.start,
  );
}

/** The largest candidate strictly inside the current range. */
export function prevShrinkCandidate(
  candidates: StructuralCandidate[],
  current: OffsetRange,
): StructuralCandidate | undefined {
  const inside = candidates.filter(
    (candidate) =>
      containsRange(current, candidate) &&
      candidate.end - candidate.start < current.end - current.start,
  );
  return inside[inside.length - 1];
}

// ---------------------------------------------------------------------------
// Spoken formatting (English / Hindi)
// ---------------------------------------------------------------------------

const PAIR_LABEL: Record<PairKind, string> = {
  parentheses: 'parentheses',
  squareBrackets: 'square brackets',
  braces: 'braces',
  quotes: 'quotes',
};
const PAIR_SINGULAR: Record<PairKind, string> = {
  parentheses: 'parenthesis',
  squareBrackets: 'square bracket',
  braces: 'brace',
  quotes: 'quote',
};

export function pairLabel(kind: PairKind): string {
  return PAIR_LABEL[kind];
}

/** What a candidate is called when spoken, in either language. */
export function candidateLabel(
  candidate: StructuralCandidate,
  language: StructuralLanguage = 'en',
): string {
  const pair = candidate.pairKind ? PAIR_LABEL[candidate.pairKind] : 'brackets';
  if (language === 'hi') {
    switch (candidate.kind) {
      case 'word':
        return 'शब्द';
      case 'inside':
        return `${pair} के अंदर`;
      case 'including':
        return `${pair} समेत`;
      case 'line':
        return 'यह लाइन';
      case 'block':
        return 'यह ब्लॉक';
      case 'function':
        return candidate.name ? `function ${candidate.name}` : 'यह function';
    }
  }
  switch (candidate.kind) {
    case 'word':
      return 'the word';
    case 'inside':
      return `inside the ${pair}`;
    case 'including':
      return `including the ${pair}`;
    case 'line':
      return 'this line';
    case 'block':
      return 'this block';
    case 'function':
      return candidate.name ? `function ${candidate.name}` : 'this function';
  }
}

const PREVIEW_LIMIT = 80;

/** Selected text as read back: whitespace flattened, capped. */
export function previewSelection(text: string, range: OffsetRange): string {
  const flat = text
    .slice(range.start, range.end)
    .replace(/\s+/g, ' ')
    .trim();
  if (flat.length <= PREVIEW_LIMIT) {
    return flat;
  }
  return `${flat.slice(0, PREVIEW_LIMIT - 1).trimEnd()}…`;
}

export type SelectionVerb = 'selected' | 'expanded' | 'shrunk';

/**
 * The spoken result of a selection: what it is, where it is, how
 * big it is, and what it says — the four things a sighted user
 * gets from the highlight, in one utterance.
 */
export function formatStructuralSelection(
  text: string,
  range: OffsetRange,
  label: string,
  verb: SelectionVerb = 'selected',
  language: StructuralLanguage = 'en',
): string {
  const { first, last } = rangeLines(text, range);
  const chars = range.end - range.start;
  const preview = previewSelection(text, range);
  if (language === 'hi') {
    const head =
      verb === 'expanded'
        ? 'Selection बढ़ाया'
        : verb === 'shrunk'
          ? 'Selection घटाया'
          : 'चुना';
    const lines =
      first === last ? `लाइन ${first}` : `लाइन ${first} से ${last}`;
    const body = preview ? `: ${preview}` : ' — खाली है';
    return `${head}: ${label}, ${lines}, ${chars} characters${body}।`;
  }
  const head =
    verb === 'expanded'
      ? 'Expanded selection to'
      : verb === 'shrunk'
        ? 'Shrank selection to'
        : 'Selected';
  const lines = first === last ? `line ${first}` : `lines ${first} to ${last}`;
  const body = preview ? `: ${preview}` : ' — it is empty';
  return (
    `${head} ${label}, ${lines}, ` +
    `${chars} ${chars === 1 ? 'character' : 'characters'}${body}.`
  );
}

/** "Matching closing parenthesis, line 1, column 20: …" */
export function formatMatchingJump(
  text: string,
  jump: MatchingJump,
  language: StructuralLanguage = 'en',
): string {
  const { line, column } = offsetToLineColumn(text, jump.to);
  const lineRange = lineRangeAt(text, jump.to);
  const preview = previewSelection(text, lineRange);
  const singular = PAIR_SINGULAR[jump.pair.kind];
  if (language === 'hi') {
    const which = jump.target === 'closing' ? 'बंद' : 'खुला';
    return (
      `मिलता हुआ ${which} ${singular}, लाइन ${line + 1}, ` +
      `column ${column + 1}: ${preview}।`
    );
  }
  return (
    `Matching ${jump.target} ${singular}, line ${line + 1}, ` +
    `column ${column + 1}: ${preview}.`
  );
}

export type StructuralFailure =
  | 'noFile'
  | 'emptyFile'
  | 'noPair'
  | 'notOnBracket'
  | 'noExpand'
  | 'noShrink';

/** Honest spoken refusals — nothing selected, nothing moved. */
export function structuralFailure(
  kind: StructuralFailure,
  language: StructuralLanguage = 'en',
  requested: RequestedPair = 'any',
): string {
  if (language === 'hi') {
    switch (kind) {
      case 'noFile':
        return 'कोई file खुली नहीं है।';
      case 'emptyFile':
        return 'यह file खाली है, चुनने को कुछ नहीं है।';
      case 'noPair':
        return requested === 'any'
          ? 'Cursor के आसपास कोई bracket या quote नहीं है। किसी bracket के अंदर cursor रखो, फिर कहो।'
          : `Cursor के आसपास कोई ${PAIR_LABEL[requested]} नहीं है। उनके अंदर cursor रखो, फिर कहो।`;
      case 'notOnBracket':
        return 'Cursor किसी bracket पर नहीं है। Bracket पर cursor रखो, फिर "matching bracket par jao" कहो।';
      case 'noExpand':
        return 'इससे बड़ा कोई structural selection नहीं है — यही सबसे बड़ा है। वापस जाने के लिए "selection ghatao" कहो।';
      case 'noShrink':
        return 'इससे छोटा कोई structural selection नहीं है — यही सबसे छोटा है।';
    }
  }
  switch (kind) {
    case 'noFile':
      return 'No file is open.';
    case 'emptyFile':
      return 'This file is empty, so there is nothing to select.';
    case 'noPair':
      return requested === 'any'
        ? 'There are no brackets or quotes around the cursor. ' +
            'Put the cursor inside a pair, then ask again.'
        : `There are no ${PAIR_LABEL[requested]} around the cursor. ` +
            'Put the cursor inside them, then ask again.';
    case 'notOnBracket':
      return (
        'The cursor is not on a bracket. Put it on a bracket, ' +
        'then say go to matching bracket.'
      );
    case 'noExpand':
      return (
        'Nothing larger to expand to — this is already the largest ' +
        'structural selection here. Say shrink selection to go back.'
      );
    case 'noShrink':
      return 'Nothing smaller to shrink to — this is already the smallest structural selection here.';
  }
}
