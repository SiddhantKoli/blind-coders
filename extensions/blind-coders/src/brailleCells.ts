/**
  * Braille cell formatter — pure TypeScript, no VS Code dependency.
  *
  * Turns plain text into Unicode braille cells (U+2800–U+28FF), the
  * form every braille transport in this extension works with:
  *
  * - Grade 1 Unified English Braille (UEB), uncontracted: one cell per
  *   letter, capital sign (dot 6, ⠠) before capitals, number sign
  *   (dots 3456, ⠼) before digit runs, grade-1 indicator (dots 56, ⠰)
  *   before a–j directly after digits. Letter and punctuation cells
  *   follow the UEB grade-1 tables (e.g. Hello → ⠠⠓⠑⠇⠇⠕,
  *   2024 → ⠼⠃⠚⠃⠙, 1a → ⠼⠁⠰⠁).
  * - Computer braille (BANA Computer Braille Code, the pre-2016 North
  *   American standard, virtually identical to Braille ASCII): every
  *   printable ASCII character has exactly one 6-dot cell, except
  *   capitals and a few symbols which take the shift prefix ⠸ (dots
  *   456) plus the base cell — so `A` is ⠸⠁, `{` is ⠸⠪, `_` is ⠸⠸.
  *   This is the default grade for code: it is unambiguous (digits
  *   differ from letters, `{}` differ from `()`), which grade 1 is not.
  *
  * Dot numbering (both grades, and the transports in brailleDisplay.ts):
  * a cell is U+2800 plus a bitmask where bit 0 is dot 1, bit 1 dot 2,
  * bit 2 dot 3, bit 3 dot 4, bit 4 dot 5, bit 5 dot 6, bit 6 dot 7,
  * bit 7 dot 8 — the ISO/TR 11548-1 coding BrlAPI and the USB HID
  * braille page (0x41) both use, so a cell's low byte IS its dot byte.
  *
  * Characters with no mapping in the chosen grade become ⣿ (all eight
  * dots), which neither grade ever produces for real text — so an
  * unknown character is visible as unknown instead of silently
  * becoming a space or a wrong letter.
  */

export type BrailleGrade = 'grade1' | 'computer';

/** One translated text: the cells, and the source offset of each cell. */
export interface BrailleTranslation {
  cells: string;
  /** map[i] is the index into the source text of cells[i]; -1 for a newline. */
  map: number[];
  grade: BrailleGrade;
}

/** The base of the Unicode Braille Patterns block. */
export const BRAILLE_BASE = 0x2800;
/** All eight dots up — the "unknown character" cell (never a real mapping). */
export const BRAILLE_UNKNOWN_CELL = '⣿';
/** Capital sign, dot 6. */
export const BRAILLE_CAPITAL_SIGN = '⠠';
/** Number sign, dots 3456. */
export const BRAILLE_NUMBER_SIGN = '⠼';
/** Grade-1 indicator, dots 56. */
export const BRAILLE_GRADE1_SIGN = '⠰';
/** Computer-braille shift prefix, dots 456. */
export const BRAILLE_SHIFT_PREFIX = '⠸';

/**
  * Dot bitmask -> Unicode braille cell. `dots` uses bit 0 = dot 1
  * through bit 7 = dot 8 (ISO/TR 11548-1).
  */
export function dotsToCell(dots: number): string {
  return String.fromCodePoint(BRAILLE_BASE + (dots & 0xff));
}

/** Unicode braille cell -> dot bitmask, or undefined for non-cells. */
export function cellToDots(cell: string): number | undefined {
  const code = cell.codePointAt(0);
  if (code === undefined || code < BRAILLE_BASE || code > BRAILLE_BASE + 0xff) {
    return undefined;
  }
  return code - BRAILLE_BASE;
}

/**
  * Braille cells -> one dot byte per cell (ISO/TR 11548-1), the frame
  * format BrlAPI's `brlapi_writeDots` and a HID braille output report
  * both take. Non-cell characters (newlines, spaces in the header) are
  * skipped, not turned into zero bytes.
  */
export function cellsToDotBytes(cells: string): Uint8Array {
  const bytes: number[] = [];
  for (const cell of cells) {
    const dots = cellToDots(cell);
    if (dots !== undefined) {
      bytes.push(dots);
    }
  }
  return Uint8Array.from(bytes);
}

/** Grade-1 letter cells, as dot bitmasks (bit 0 = dot 1, ... bit 5 = dot 6). */
const GRADE1_LETTERS: Record<string, number> = {
  a: 1, b: 3, c: 9, d: 25, e: 17, f: 11, g: 27, h: 19, i: 10, j: 26,
  k: 5, l: 7, m: 13, n: 29, o: 21, p: 15, q: 31, r: 23, s: 14, t: 30,
  u: 37, v: 39, w: 58, x: 45, y: 61, z: 53,
};

/**
  * Grade-1 punctuation, as one or two cells each. Only the punctuation
  * this table is sure of is listed; anything else is unknown (⣿).
  * `.` is the literary full stop ⠲ — inside numbers UEB would use the
  * decimal point ⠨, which this formatter does not special-case.
  */
const GRADE1_PUNCTUATION: Record<string, number[]> = {
  '.': [50],
  ',': [2],
  ';': [6],
  ':': [18],
  '!': [22],
  '?': [38],
  "'": [4],
  '-': [36],
  '(': [16, 35],
  ')': [16, 28],
};

/**
  * Computer braille (BANA Computer Braille Code) for printable ASCII,
  * as dot bitmasks per cell. Capitals and the shifted symbols are two
  * cells: the shift prefix ⠸ (56) plus the base cell.
  */
const COMPUTER: Record<string, number[]> = {
  ' ': [0],
  '!': [46],
  '"': [16],
  '#': [60],
  $: [43],
  '%': [41],
  '&': [47],
  "'": [4],
  '(': [55],
  ')': [62],
  '*': [33],
  '+': [44],
  ',': [32],
  '-': [36],
  '.': [40],
  '/': [12],
  '0': [52],
  '1': [2],
  '2': [6],
  '3': [18],
  '4': [50],
  '5': [34],
  '6': [22],
  '7': [54],
  '8': [38],
  '9': [20],
  ':': [49],
  ';': [48],
  '<': [35],
  '=': [63],
  '>': [28],
  '?': [57],
  '@': [8],
  '[': [42],
  '\\': [51],
  ']': [59],
  '^': [24],
  _: [56, 56],
  '`': [56, 8],
  '{': [56, 42],
  '|': [56, 51],
  '}': [56, 59],
  '~': [56, 24],
};

for (const [letter, dots] of Object.entries(GRADE1_LETTERS)) {
  COMPUTER[letter] = [dots];
  COMPUTER[letter.toUpperCase()] = [56, dots];
}

/** Emit `cells` for source index `i`, keeping the cell->source map. */
function emit(
  out: string[],
  map: number[],
  cells: string,
  sourceIndex: number,
): void {
  for (const cell of cells) {
    out.push(cell);
    map.push(sourceIndex);
  }
}

function emitDots(
  out: string[],
  map: number[],
  dots: number[],
  sourceIndex: number,
): void {
  for (const d of dots) {
    out.push(dotsToCell(d));
    map.push(sourceIndex);
  }
}

function isAsciiLetter(ch: string): boolean {
  return /^[A-Za-z]$/.test(ch);
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

/** Translate text as Grade 1 UEB (uncontracted). */
function translateGrade1(text: string): BrailleTranslation {
  const out: string[] = [];
  const map: number[] = [];
  let inNumber = false;
  for (let i = 0; i < text.length; ) {
    // One code point at a time: a surrogate pair is one unknown
    // character (one cell), not two, and the map points at its start.
    const ch = String.fromCodePoint(text.codePointAt(i)!);
    const step = ch.length;
    i += step;
    const at = i - step;
    if (ch === '\n') {
      out.push('\n');
      map.push(-1);
      inNumber = false;
      continue;
    }
    if (ch === '\t') {
      emit(out, map, '⠀', at);
      emit(out, map, '⠀', at);
      inNumber = false;
      continue;
    }
    if (ch === ' ') {
      emit(out, map, '⠀', at);
      inNumber = false;
      continue;
    }
    if (isDigit(ch)) {
      if (!inNumber) {
        emit(out, map, BRAILLE_NUMBER_SIGN, at);
        inNumber = true;
      }
      // Digits reuse the cells of a–j: 1 is a, ..., 9 is i, 0 is j.
      const digitLetter = 'abcdefghij'[ch === '0' ? 9 : Number(ch) - 1];
      emitDots(out, map, [GRADE1_LETTERS[digitLetter]], at);
      continue;
    }
    if (isAsciiLetter(ch)) {
      const lower = ch.toLowerCase();
      if (inNumber && 'abcdefghij'.includes(lower)) {
        // A letter a–j straight after digits would read as more digits.
        emit(out, map, BRAILLE_GRADE1_SIGN, at);
      }
      inNumber = false;
      if (ch === lower) {
        emitDots(out, map, [GRADE1_LETTERS[lower]], at);
        continue;
      }
      // Capital: a run of two or more takes one double capital sign,
      // a lone capital takes a single one (UEB rule). The sign is
      // emitted once, at the start of the run.
      const prev = text[at - 1];
      const runStart = prev === undefined || !(prev >= 'A' && prev <= 'Z');
      let doubleSign = false;
      if (runStart) {
        let run = 0;
        while (
          at + run < text.length &&
          text[at + run] >= 'A' &&
          text[at + run] <= 'Z'
        ) {
          run++;
        }
        // The double sign capitalises a whole word. A run followed by
        // a lowercase letter (ABCd) is not a capitalised word — the
        // double sign would swallow the d — so each capital there
        // takes its own single sign.
        const after = text[at + run];
        doubleSign =
          run >= 2 && !(after !== undefined && after >= 'a' && after <= 'z');
        emit(
          out,
          map,
          doubleSign
            ? BRAILLE_CAPITAL_SIGN + BRAILLE_CAPITAL_SIGN
            : BRAILLE_CAPITAL_SIGN,
          at,
        );
      } else {
        // Inside a capitalised word the double sign already covered
        // this letter; inside a mixed run it did not.
        let runEnd = at;
        while (
          runEnd < text.length &&
          text[runEnd] >= 'A' &&
          text[runEnd] <= 'Z'
        ) {
          runEnd++;
        }
        const after = text[runEnd];
        const covered =
          !(after !== undefined && after >= 'a' && after <= 'z');
        if (!covered) {
          emit(out, map, BRAILLE_CAPITAL_SIGN, at);
        }
      }
      emitDots(out, map, [GRADE1_LETTERS[lower]], at);
      continue;
    }
    if (ch === '.' && inNumber && isDigit(text[i] ?? '')) {
      // Decimal point inside a number: ⠨ (dots 46), number mode continues,
      // so 3.14 does not restart with a second number sign.
      emitDots(out, map, [40], at);
      continue;
    }
    inNumber = false;
    const punct = GRADE1_PUNCTUATION[ch];
    if (punct) {
      emitDots(out, map, punct, at);
      continue;
    }
    emit(out, map, BRAILLE_UNKNOWN_CELL, at);
  }
  return { cells: out.join(''), map, grade: 'grade1' };
}

/** Translate text as computer braille (BANA code, one cell per ASCII char). */
function translateComputer(text: string): BrailleTranslation {
  const out: string[] = [];
  const map: number[] = [];
  for (let i = 0; i < text.length; ) {
    const ch = String.fromCodePoint(text.codePointAt(i)!);
    const at = i;
    i += ch.length;
    if (ch === '\n') {
      out.push('\n');
      map.push(-1);
      continue;
    }
    if (ch === '\t') {
      emit(out, map, '⠀', at);
      emit(out, map, '⠀', at);
      continue;
    }
    const cells = COMPUTER[ch];
    if (cells) {
      emitDots(out, map, cells, at);
      continue;
    }
    emit(out, map, BRAILLE_UNKNOWN_CELL, at);
  }
  return { cells: out.join(''), map, grade: 'computer' };
}

/**
  * Translate `text` into Unicode braille cells in the chosen grade.
  * The returned `map` lets a caller route a cell back to the source
  * character it came from (see BrailleSession.routeToCell).
  */
export function translateToBraille(
  text: string,
  grade: BrailleGrade,
): BrailleTranslation {
  return grade === 'grade1' ? translateGrade1(text) : translateComputer(text);
}
