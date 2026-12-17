/**
 * Number and unit converter — pure TypeScript, no VS Code
 * dependency.
 *
 * Three jobs, all deterministic and offline:
 *  1. Number bases: the literal at the cursor (0x / 0b / 0o /
 *     decimal, underscores, a BigInt "n" suffix, a leading minus)
 *     spoken in hex / binary / decimal / octal, and spoken values
 *     ("convert 255 to hex", "convert ff hex to decimal").
 *     Integers are BigInt end to end, so values past 2^53 stay
 *     exact; a fraction is refused for base conversion rather
 *     than silently truncated, and a negative is spoken as sign
 *     and magnitude, never as two's complement.
 *  2. Units: bytes with KB/MB/GB/TB (powers of 1000) kept honestly
 *     apart from KiB/MiB/GiB/TiB (powers of 1024), and time in
 *     milliseconds / seconds / minutes / hours / days. A result
 *     that does not come out exact is spoken with "about".
 *  3. Unix timestamps: the literal at the cursor read as seconds
 *     or milliseconds, spoken in UTC and in the local time zone.
 *     Only a sane range is accepted (1980 to 2100 either way);
 *     anything else is refused instead of guessed, because a
 *     small count or an ID is not a date.
 *
 * Asked in Hindi/Hinglish, answers are spoken back in Hindi
 * (language: 'hi'); the digits and base names stay as they are
 * actually spoken.
 */

import { parseNumber } from './parserHelpers';

export type ConvertLanguage = 'en' | 'hi';
export type NumberBase = 'hex' | 'binary' | 'decimal' | 'octal';

const BASE_RADIX: Record<NumberBase, number> = {
  hex: 16,
  binary: 2,
  decimal: 10,
  octal: 8,
};

const BASE_NAME_EN: Record<NumberBase, string> = {
  hex: 'hexadecimal',
  binary: 'binary',
  decimal: 'decimal',
  octal: 'octal',
};

const BASE_NAME_HI: Record<NumberBase, string> = {
  hex: 'हेक्स',
  binary: 'बाइनरी',
  decimal: 'दशमलव',
  octal: 'ऑक्टल',
};

/** Words that name a base in a spoken phrase. */
const BASE_WORDS: Record<string, NumberBase> = {
  hex: 'hex',
  hexadecimal: 'hex',
  binary: 'binary',
  decimal: 'decimal',
  octal: 'octal',
  हेक्स: 'hex',
  हेक्साडेसिमल: 'hex',
  बाइनरी: 'binary',
  दशमलव: 'decimal',
  ऑक्टल: 'octal',
  अष्टाधारी: 'octal',
};

export function parseBaseWord(word: string): NumberBase | undefined {
  const key = word.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(BASE_WORDS, key)
    ? BASE_WORDS[key]
    : undefined;
}

export interface ParsedNumberLiteral {
  /** The literal as written, sign included. */
  text: string;
  base: NumberBase;
  /** Exact integer value; undefined for a non-integer fraction. */
  integer?: bigint;
  /** Numeric value (may lose precision past 2^53; integer is exact). */
  value: number;
  isFraction: boolean;
}

/** Underscores are only legal between two digits of the literal. */
function underscoresOk(digits: string): boolean {
  return !digits.startsWith('_') && !digits.endsWith('_') && !digits.includes('__');
}

/**
 * Parse one number literal exactly as written in code: 0xFF,
 * 0b1010, 0o17, 255, 1_000_000, 255n, -0x10, 3.14, .5, 1e3.
 * Returns undefined for anything malformed (0x, 0b2, 12a, 1__2,
 * _12, 12_) instead of guessing a nearby value.
 */
export function parseNumberLiteral(raw: string): ParsedNumberLiteral | undefined {
  const text = raw.trim();
  if (!text) {
    return undefined;
  }
  let body = text;
  let sign = 1n;
  if (body.startsWith('-') || body.startsWith('+')) {
    sign = body.startsWith('-') ? -1n : 1n;
    body = body.slice(1);
  }
  let bigIntSuffix = false;
  if (body.endsWith('n')) {
    bigIntSuffix = true;
    body = body.slice(0, -1);
  }
  if (!body) {
    return undefined;
  }

  const prefixed = /^0[xXbBoO](.+)$/.exec(body);
  if (prefixed) {
    const kind = body[1].toLowerCase();
    const base: NumberBase =
      kind === 'x' ? 'hex' : kind === 'b' ? 'binary' : 'octal';
    const digits = prefixed[1];
    const digitPattern =
      base === 'hex' ? /^[0-9a-fA-F_]+$/ : base === 'binary' ? /^[01_]+$/ : /^[0-7_]+$/;
    if (!digitPattern.test(digits) || !underscoresOk(digits)) {
      return undefined;
    }
    const clean = digits.replace(/_/g, '');
    const integer = sign * BigInt(`0${kind}${clean}`);
    return { text, base, integer, value: Number(integer), isFraction: false };
  }

  // Decimal: integer, fraction, or exponent form.
  const decimal =
    /^(?:(\d[\d_]*)(?:\.(\d[\d_]*)?)?|\.(\d[\d_]*))(?:[eE]([+-]?\d+))?$/.exec(body);
  if (!decimal) {
    return undefined;
  }
  const [, intPart, fracPart, leadingFrac, exponent] = decimal;
  for (const part of [intPart, fracPart, leadingFrac]) {
    if (part !== undefined && !underscoresOk(part)) {
      return undefined;
    }
  }
  const cleanInt = (intPart ?? '0').replace(/_/g, '');
  const cleanFrac = (fracPart ?? leadingFrac ?? '').replace(/_/g, '');
  const hasDot = body.includes('.');
  if (bigIntSuffix && (hasDot || exponent !== undefined)) {
    return undefined;
  }
  if (!hasDot && exponent === undefined) {
    const integer = sign * BigInt(cleanInt);
    return { text, base: 'decimal', integer, value: Number(integer), isFraction: false };
  }
  const value =
    Number(sign) *
    Number(`${cleanInt}.${cleanFrac || '0'}${exponent ? `e${exponent}` : ''}`);
  if (!Number.isFinite(value)) {
    return undefined;
  }
  const isInteger = Number.isInteger(value);
  return {
    text,
    base: 'decimal',
    integer: isInteger ? BigInt(value) : undefined,
    value,
    isFraction: !isInteger,
  };
}

export interface NumberOnLine {
  start: number;
  end: number;
  literal: ParsedNumberLiteral;
  /** True when the cursor is on (or immediately after) the literal. */
  atCursor: boolean;
}

const LITERAL_SCAN =
  /0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?|\.\d[\d_]*/g;

/**
 * Every number literal on a line. Digits inside an identifier
 * (x255, var1), a colour (#1e90ff — that is the colour reader's),
 * or a version / address (1.2.3) are not numbers here.
 */
export function findNumberLiterals(line: string): NumberOnLine[] {
  const found: NumberOnLine[] = [];
  LITERAL_SCAN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LITERAL_SCAN.exec(line)) !== null) {
    let start = match.index;
    let end = start + match[0].length;
    const before = start > 0 ? line[start - 1] : '';
    // Inside an identifier, a colour, or a dotted version: skip.
    if (/[A-Za-z0-9_$#]/.test(before)) {
      continue;
    }
    if (before === '.' && /\d/.test(line[start - 2] ?? '')) {
      continue;
    }
    // A BigInt suffix belongs to the literal; any other trailing
    // letter or digit-underscore makes it an identifier, not a number.
    if (line[end] === 'n' && !/[A-Za-z0-9_$]/.test(line[end + 1] ?? '')) {
      end += 1;
    } else if (/[A-Za-z0-9_$]/.test(line[end] ?? '')) {
      continue;
    }
    // 1.2.3 is a version, not 1.2 followed by .3.
    if (line[end] === '.' && /\d/.test(line[end + 1] ?? '')) {
      continue;
    }
    // A leading minus is part of the value when it cannot be a
    // subtraction: "x = -255" yes, "a-255" and "5-3" no.
    if (
      before === '-' &&
      !/[A-Za-z0-9_$\])]/.test(line[start - 2] ?? '')
    ) {
      start -= 1;
    }
    const literal = parseNumberLiteral(line.slice(start, end));
    if (literal) {
      found.push({ start, end, literal, atCursor: false });
    }
  }
  return found;
}

/**
 * The number the user means: the literal under the cursor when
 * there is one, else the nearest on the line (the spoken answer
 * says "nearest" so it never pretends the cursor was on it).
 */
export function numberNearOffset(
  line: string,
  offset: number,
): NumberOnLine | undefined {
  const all = findNumberLiterals(line);
  if (all.length === 0) {
    return undefined;
  }
  let best: NumberOnLine | undefined;
  let bestDistance = Infinity;
  for (const candidate of all) {
    const distance =
      offset < candidate.start
        ? candidate.start - offset
        : offset > candidate.end
          ? offset - candidate.end
          : 0;
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best ? { ...best, atCursor: bestDistance === 0 } : undefined;
}

/** Exact digits of an integer in a base, sign included, no prefix. */
export function integerInBase(value: bigint, base: NumberBase): string {
  const digits = (value < 0n ? -value : value)
    .toString(BASE_RADIX[base])
    .toUpperCase();
  return value < 0n ? `-${digits}` : digits;
}

/**
 * Digits spaced so speech reads them one by one: hex "F F",
 * binary "1 1 1 1", octal "3 7 7". Decimal keeps comma grouping,
 * which speech reads as a number. A binary past 128 bits is too
 * long to speak bit by bit, so it is refused with its bit count
 * and hex instead of truncated.
 */
function spokenDigits(value: bigint, base: NumberBase, language: ConvertLanguage): string {
  if (base === 'decimal') {
    return groupDecimal(value);
  }
  const raw = integerInBase(value, base);
  const negative = raw.startsWith('-');
  const digits = negative ? raw.slice(1) : raw;
  if (base === 'binary' && digits.length > 128) {
    const hex = integerInBase(value, 'hex');
    return language === 'hi'
      ? `बाइनरी में यह ${digits.length} बिट लंबा है, बोलकर सुनाने के लिए बहुत लंबा। हेक्स में ${hex} है`
      : `in binary that is ${digits.length} bits long, too long to speak bit by bit; in hex it is ${hex}`;
  }
  const spaced = digits.split('').join(' ');
  return negative ? `minus ${spaced}` : spaced;
}

function groupDecimal(value: bigint): string {
  const raw = value.toString();
  const negative = raw.startsWith('-');
  const digits = negative ? raw.slice(1) : raw;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return negative ? `-${grouped}` : grouped;
}

function fractionRefusal(
  literal: ParsedNumberLiteral,
  language: ConvertLanguage,
): string {
  return language === 'hi'
    ? `${literal.text} एक भिन्न संख्या है, इसलिए इसे हेक्स या बाइनरी में नहीं बदल सकता। सिर्फ़ पूर्णांक बदलता हूँ, भिन्न को काटकर नहीं दिखाऊँगा।`
    : `${literal.text} is a fraction, so it has no exact hex or binary form here. I convert whole numbers only and will not truncate it.`;
}

/**
 * Speak one literal in a target base: "255 in hexadecimal is
 * F F." / "0xFF is 255 in decimal." A negative says it is sign
 * and magnitude, not two's complement.
 */
export function formatBaseConversion(
  literal: ParsedNumberLiteral,
  to: NumberBase,
  language: ConvertLanguage = 'en',
  nearest = false,
): string {
  if (literal.integer === undefined) {
    return fractionRefusal(literal, language);
  }
  const value = literal.integer;
  const prefix = nearest
    ? language === 'hi'
      ? 'इस लाइन पर सबसे करीब संख्या '
      : 'The nearest number on this line, '
    : '';
  const negativeNote =
    value < 0n && to !== 'decimal'
      ? language === 'hi'
        ? ' यह चिह्न और मान है, two\'s complement नहीं।'
        : " That is sign and magnitude, not two's complement."
      : '';
  if (language === 'hi') {
    if (literal.base === to) {
      return `${prefix}${literal.text} पहले से ${BASE_NAME_HI[to]} में है: ${spokenDigits(value, to, language)}।${negativeNote}`;
    }
    return `${prefix}${literal.text} ${BASE_NAME_HI[to]} में ${spokenDigits(value, to, language)} है।${negativeNote}`;
  }
  if (literal.base === to) {
    return `${prefix}${literal.text} is already ${BASE_NAME_EN[to]}: ${spokenDigits(value, to, language)}.${negativeNote}`;
  }
  return `${prefix}${literal.text} in ${BASE_NAME_EN[to]} is ${spokenDigits(value, to, language)}.${negativeNote}`;
}

/** "What is this number": every base at once, decimal first. */
export function formatAllBases(
  literal: ParsedNumberLiteral,
  language: ConvertLanguage = 'en',
  nearest = false,
): string {
  if (literal.integer === undefined) {
    return fractionRefusal(literal, language);
  }
  const value = literal.integer;
  const prefix = nearest
    ? language === 'hi'
      ? 'इस लाइन पर सबसे करीब संख्या '
      : 'The nearest number on this line, '
    : '';
  if (language === 'hi') {
    return `${prefix}${literal.text}: दशमलव ${spokenDigits(value, 'decimal', language)}, हेक्स ${spokenDigits(value, 'hex', language)}, बाइनरी ${spokenDigits(value, 'binary', language)}, ऑक्टल ${spokenDigits(value, 'octal', language)}।`;
  }
  return `${prefix}${literal.text}: decimal ${spokenDigits(value, 'decimal', language)}, hex ${spokenDigits(value, 'hex', language)}, binary ${spokenDigits(value, 'binary', language)}, octal ${spokenDigits(value, 'octal', language)}.`;
}

export function formatNoNumberOnLine(language: ConvertLanguage = 'en'): string {
  return language === 'hi'
    ? 'इस लाइन पर कोई संख्या नहीं मिली। कर्सर किसी संख्या पर रखिए, जैसे 255 या 0xFF, या कहिए convert 255 to hex।'
    : 'No number found on this line. Put the cursor on a number like 255 or 0xFF, or say convert 255 to hex.';
}

export function formatConvertNoEditor(language: ConvertLanguage = 'en'): string {
  return language === 'hi'
    ? 'कोई फाइल खुली नहीं है, इसलिए कर्सर पर संख्या नहीं पढ़ सकता। फिर भी कह सकते हैं convert 255 to hex।'
    : 'No file is open, so there is no number at the cursor to read. You can still say convert 255 to hex.';
}

/* ------------------------------------------------------------------ */
/* Units                                                               */
/* ------------------------------------------------------------------ */

export type UnitKind = 'bytes' | 'time';

export interface UnitDef {
  id: string;
  kind: UnitKind;
  /** How many base units (bytes, or milliseconds) one of these is. */
  factor: number;
  /** Scale family for the KB-versus-KiB note: 'kilo' | 'mega' | … */
  scale?: string;
  binary?: boolean;
  en: string;
  hi: string;
  aliases: string[];
}

export const UNITS: UnitDef[] = [
  { id: 'byte', kind: 'bytes', factor: 1, en: 'bytes', hi: 'बाइट', aliases: ['byte', 'bytes', 'b', 'बाइट', 'बाइट्स'] },
  { id: 'kilobyte', kind: 'bytes', factor: 1000, scale: 'kilo', en: 'kilobytes', hi: 'किलोबाइट', aliases: ['kilobyte', 'kilobytes', 'kb', 'किलोबाइट'] },
  { id: 'megabyte', kind: 'bytes', factor: 1000 ** 2, scale: 'mega', en: 'megabytes', hi: 'मेगाबाइट', aliases: ['megabyte', 'megabytes', 'mb', 'मेगाबाइट'] },
  { id: 'gigabyte', kind: 'bytes', factor: 1000 ** 3, scale: 'giga', en: 'gigabytes', hi: 'गीगाबाइट', aliases: ['gigabyte', 'gigabytes', 'gb', 'गीगाबाइट'] },
  { id: 'terabyte', kind: 'bytes', factor: 1000 ** 4, scale: 'tera', en: 'terabytes', hi: 'टेराबाइट', aliases: ['terabyte', 'terabytes', 'tb', 'टेराबाइट'] },
  { id: 'kibibyte', kind: 'bytes', factor: 1024, scale: 'kilo', binary: true, en: 'kibibytes', hi: 'किबिबाइट', aliases: ['kibibyte', 'kibibytes', 'kib', 'किबिबाइट'] },
  { id: 'mebibyte', kind: 'bytes', factor: 1024 ** 2, scale: 'mega', binary: true, en: 'mebibytes', hi: 'मेबिबाइट', aliases: ['mebibyte', 'mebibytes', 'mib', 'मेबिबाइट'] },
  { id: 'gibibyte', kind: 'bytes', factor: 1024 ** 3, scale: 'giga', binary: true, en: 'gibibytes', hi: 'गिबिबाइट', aliases: ['gibibyte', 'gibibytes', 'gib', 'गिबिबाइट'] },
  { id: 'tebibyte', kind: 'bytes', factor: 1024 ** 4, scale: 'tera', binary: true, en: 'tebibytes', hi: 'टेबिबाइट', aliases: ['tebibyte', 'tebibytes', 'tib', 'टेबिबाइट'] },
  { id: 'millisecond', kind: 'time', factor: 1, en: 'milliseconds', hi: 'मिलीसेकंड', aliases: ['millisecond', 'milliseconds', 'ms', 'मिलीसेकंड'] },
  { id: 'second', kind: 'time', factor: 1000, en: 'seconds', hi: 'सेकंड', aliases: ['second', 'seconds', 'sec', 'secs', 's', 'सेकंड'] },
  { id: 'minute', kind: 'time', factor: 60_000, en: 'minutes', hi: 'मिनट', aliases: ['minute', 'minutes', 'min', 'mins', 'मिनट'] },
  { id: 'hour', kind: 'time', factor: 3_600_000, en: 'hours', hi: 'घंटे', aliases: ['hour', 'hours', 'hr', 'hrs', 'h', 'घंटा', 'घंटे', 'ghanta', 'ghante'] },
  { id: 'day', kind: 'time', factor: 86_400_000, en: 'days', hi: 'दिन', aliases: ['day', 'days', 'दिन', 'din'] },
];

const UNIT_BY_ALIAS = new Map<string, UnitDef>();
for (const unit of UNITS) {
  for (const alias of unit.aliases) {
    UNIT_BY_ALIAS.set(alias, unit);
  }
}

export function parseUnitWord(word: string): UnitDef | undefined {
  return UNIT_BY_ALIAS.get(word.trim().toLowerCase());
}

/** A spoken amount: digits, a literal, or number words ("ninety"). */
export interface SpokenAmount {
  value: number;
  integer?: bigint;
  isFraction: boolean;
  text: string;
}

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

/**
 * Parse the amount in "convert … to …": 255, 1.5, -40, 1_000,
 * 0xFF, ff (only when a hex source is named), ninety, नब्बे,
 * "one point five". Anything else is refused, never guessed.
 */
export function parseSpokenAmount(
  raw: string,
  fromBase?: NumberBase,
): SpokenAmount | undefined {
  const text = raw
    .trim()
    .toLowerCase()
    .replace(/[०-९]/g, (digit) => DEVANAGARI_DIGITS[digit]);
  if (!text) {
    return undefined;
  }
  // "ff hex": bare hex digits, only because the source base is named.
  if (fromBase === 'hex' && /^-?[0-9a-f][0-9a-f_]*$/.test(text)) {
    const literal = parseNumberLiteral(
      text.startsWith('-') ? `-0x${text.slice(1)}` : `0x${text}`,
    );
    if (literal?.integer !== undefined) {
      return { value: literal.value, integer: literal.integer, isFraction: false, text: raw.trim() };
    }
    return undefined;
  }
  if (fromBase === 'binary' && /^-?[01][01_]*$/.test(text)) {
    const literal = parseNumberLiteral(
      text.startsWith('-') ? `-0b${text.slice(1)}` : `0b${text}`,
    );
    if (literal?.integer !== undefined) {
      return { value: literal.value, integer: literal.integer, isFraction: false, text: raw.trim() };
    }
    return undefined;
  }
  if (fromBase === 'octal' && /^-?[0-7][0-7_]*$/.test(text)) {
    const literal = parseNumberLiteral(
      text.startsWith('-') ? `-0o${text.slice(1)}` : `0o${text}`,
    );
    if (literal?.integer !== undefined) {
      return { value: literal.value, integer: literal.integer, isFraction: false, text: raw.trim() };
    }
    return undefined;
  }
  const literal = parseNumberLiteral(text);
  if (literal) {
    return {
      value: literal.value,
      integer: literal.integer,
      isFraction: literal.isFraction,
      text: raw.trim(),
    };
  }
  // Number words, with an optional minus and "point" fraction.
  let words = text;
  let sign = 1;
  if (/^(?:minus|negative)\s+/.test(words)) {
    sign = -1;
    words = words.replace(/^(?:minus|negative)\s+/, '');
  }
  const pointParts = words.split(/\s+point\s+/);
  if (pointParts.length > 2) {
    return undefined;
  }
  const whole = parseNumber(pointParts[0]);
  if (whole === undefined) {
    return undefined;
  }
  let value = whole;
  let isFraction = false;
  if (pointParts.length === 2) {
    const digits = pointParts[1]
      .split(/\s+/)
      .map((word) => parseNumber(word));
    if (digits.some((digit) => digit === undefined || digit > 9)) {
      return undefined;
    }
    value = Number(`${whole}.${digits.join('')}`);
    isFraction = !Number.isInteger(value);
  }
  value *= sign;
  return {
    value,
    integer: Number.isInteger(value) ? BigInt(value) : undefined,
    isFraction,
    text: raw.trim(),
  };
}

/** Trim a result for speech: at most 6 decimal places, grouped. */
export function formatAmount(value: number): string {
  if (Object.is(value, -0)) {
    value = 0;
  }
  const rounded = Number(value.toFixed(6));
  const [intPart, fracPart] = String(Math.abs(rounded)).split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${rounded < 0 ? '-' : ''}${grouped}${fracPart ? `.${fracPart}` : ''}`;
}

export interface UnitConversion {
  result: number;
  /** False when the spoken 6-place result is a rounding. */
  exact: boolean;
}

export function convertUnitValue(
  value: number,
  from: UnitDef,
  to: UnitDef,
): UnitConversion | undefined {
  if (from.kind !== to.kind || !Number.isFinite(value)) {
    return undefined;
  }
  const result = (value * from.factor) / to.factor;
  const spoken = Number(result.toFixed(6));
  const exact =
    Math.abs(spoken * to.factor - value * from.factor) <=
    Math.max(1e-9, Math.abs(value * from.factor) * 1e-12);
  return { result: spoken, exact };
}

/**
 * Speak a unit conversion. Cross-kind asks (bytes to hours) are
 * refused; a decimal/binary byte pair at the same scale carries
 * the honest note that a kilobyte is 1000 bytes and a kibibyte
 * is 1024.
 */
/** English unit name agreeing with the amount: 1 hour, 2 hours. */
function unitNameEn(unit: UnitDef, amount: number): string {
  return Math.abs(amount) === 1 ? unit.en.replace(/s$/, '') : unit.en;
}

export function formatUnitConversion(
  amount: SpokenAmount,
  from: UnitDef,
  to: UnitDef,
  language: ConvertLanguage = 'en',
): string {
  if (from.kind !== to.kind) {
    return language === 'hi'
      ? `${from.hi} को ${to.hi} में नहीं बदल सकता, ये अलग-अलग चीज़ें हैं। बाइट किलोबाइट में, या मिनट घंटे में कहिए।`
      : `I cannot convert ${from.en} to ${to.en}; they measure different things. Try bytes to kilobytes, or minutes to hours.`;
  }
  const conversion = convertUnitValue(amount.value, from, to);
  if (!conversion) {
    return language === 'hi'
      ? 'यह संख्या बदलने के लिए बहुत बड़ी है।'
      : 'That number is too large to convert.';
  }
  const about = conversion.exact ? '' : language === 'hi' ? 'लगभग ' : 'about ';
  let spoken =
    language === 'hi'
      ? `${formatAmount(amount.value)} ${from.hi} ${about}${formatAmount(conversion.result)} ${to.hi} ${conversion.exact ? 'है' : 'होता है'}।`
      : `${formatAmount(amount.value)} ${unitNameEn(from, amount.value)} is ${about}${formatAmount(conversion.result)} ${unitNameEn(to, conversion.result)}.`;
  if (
    from.kind === 'bytes' &&
    from.scale !== undefined &&
    from.scale === to.scale &&
    from.binary !== to.binary
  ) {
    const decimalUnit = from.binary ? to : from;
    const binaryUnit = from.binary ? from : to;
    spoken +=
      language === 'hi'
        ? ` ध्यान दें: 1 ${decimalUnit.hi} ${formatAmount(decimalUnit.factor)} बाइट होता है, 1 ${binaryUnit.hi} ${formatAmount(binaryUnit.factor)} बाइट।`
        : ` Note: 1 ${decimalUnit.en.replace(/s$/, '')} is ${formatAmount(decimalUnit.factor)} bytes, 1 ${binaryUnit.en.replace(/s$/, '')} is ${formatAmount(binaryUnit.factor)} bytes.`;
  } else if (from.kind === 'bytes' && to.scale !== undefined && !to.binary && from.id === 'byte') {
    // "1024 bytes to kilobytes": name the binary twin too, because
    // that is the confusion this command exists to clear up.
    const twin = UNITS.find((unit) => unit.scale === to.scale && unit.binary);
    if (twin) {
      const twinResult = convertUnitValue(amount.value, from, twin);
      if (twinResult) {
        const twinAbout = twinResult.exact ? '' : language === 'hi' ? 'लगभग ' : 'about ';
        spoken +=
          language === 'hi'
            ? ` ${twinAbout}${formatAmount(twinResult.result)} ${twin.hi} भी, क्योंकि 1 ${to.hi} ${formatAmount(to.factor)} बाइट और 1 ${twin.hi} ${formatAmount(twin.factor)} बाइट होता है।`
            : ` That is also ${twinAbout}${formatAmount(twinResult.result)} ${unitNameEn(twin, twinResult.result)}, since 1 ${to.en.replace(/s$/, '')} is ${formatAmount(to.factor)} bytes and 1 ${twin.en.replace(/s$/, '')} is ${formatAmount(twin.factor)} bytes.`;
      }
    }
  }
  return spoken;
}

/**
 * "How many bytes is this": a byte count spoken both ways, so
 * 1024 bytes is 1.024 kilobytes and exactly 1 kibibyte.
 */
export function formatByteSize(
  bytes: number,
  language: ConvertLanguage = 'en',
  what?: string,
): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return language === 'hi'
      ? 'बाइट की संख्या ऋणात्मक नहीं हो सकती।'
      : 'A byte count cannot be negative.';
  }
  const subject = what
    ? language === 'hi'
      ? `${what} `
      : `${what} is `
    : '';
  if (bytes < 1000) {
    return language === 'hi'
      ? `${subject}${formatAmount(bytes)} बाइट है।`
      : `${subject}${formatAmount(bytes)} bytes.`;
  }
  const pick = (binary: boolean): UnitDef => {
    const family = UNITS.filter(
      (unit) => unit.kind === 'bytes' && Boolean(unit.binary) === binary,
    );
    let chosen = family[0];
    for (const unit of family) {
      if (bytes / unit.factor >= 1) {
        chosen = unit;
      }
    }
    return chosen;
  };
  const decimalUnit = pick(false);
  const binaryUnit = pick(true);
  const decimal = convertUnitValue(bytes, UNITS[0], decimalUnit)!;
  const binary = convertUnitValue(bytes, UNITS[0], binaryUnit)!;
  const about = (exact: boolean) =>
    exact ? '' : language === 'hi' ? 'लगभग ' : 'about ';
  if (language === 'hi') {
    return `${subject}${formatAmount(bytes)} बाइट है, यानी ${about(decimal.exact)}${formatAmount(decimal.result)} ${decimalUnit.hi}, या ${about(binary.exact)}${formatAmount(binary.result)} ${binaryUnit.hi}।`;
  }
  return `${subject}${formatAmount(bytes)} bytes, which is ${about(decimal.exact)}${formatAmount(decimal.result)} ${unitNameEn(decimalUnit, decimal.result)}, or ${about(binary.exact)}${formatAmount(binary.result)} ${unitNameEn(binaryUnit, binary.result)}.`;
}

/* ------------------------------------------------------------------ */
/* Unix timestamps                                                     */
/* ------------------------------------------------------------------ */

/** Sane range either way: 1980-01-01 to 2100-01-01. */
const TIMESTAMP_MIN_MS = Date.UTC(1980, 0, 1);
const TIMESTAMP_MAX_MS = Date.UTC(2100, 0, 1);

export interface InterpretedTimestamp {
  unit: 'seconds' | 'milliseconds';
  ms: number;
}

/**
 * Read a value as a Unix timestamp. Seconds and milliseconds
 * ranges do not overlap inside the sane window, so the unit is
 * never a guess; outside it, undefined — refuse, do not guess.
 */
export function interpretTimestamp(value: bigint): InterpretedTimestamp | undefined {
  const minSeconds = BigInt(TIMESTAMP_MIN_MS / 1000);
  const maxSeconds = BigInt(TIMESTAMP_MAX_MS / 1000);
  if (value >= minSeconds && value <= maxSeconds) {
    return { unit: 'seconds', ms: Number(value) * 1000 };
  }
  if (value >= BigInt(TIMESTAMP_MIN_MS) && value <= BigInt(TIMESTAMP_MAX_MS)) {
    return { unit: 'milliseconds', ms: Number(value) };
  }
  return undefined;
}

const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAYS_HI = ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'];
const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const MONTHS_HI = [
  'जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून',
  'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर',
];

function datePartsInZone(
  ms: number,
  timeZone: string,
): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  const get = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour') % 24,
    minute: get('minute'),
    second: get('second'),
  };
}

function spokenDateTime(
  ms: number,
  timeZone: string,
  language: ConvertLanguage,
): string {
  const { year, month, day, hour, minute, second } = datePartsInZone(ms, timeZone);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = `${pad(hour)}:${pad(minute)}:${pad(second)}`;
  if (language === 'hi') {
    return `${WEEKDAYS_HI[weekday]}, ${day} ${MONTHS_HI[month - 1]} ${year}, ${time}`;
  }
  return `${WEEKDAYS_EN[weekday]}, ${day} ${MONTHS_EN[month - 1]} ${year}, ${time}`;
}

export interface TimestampOptions {
  /** Local zone to also speak; omit or 'UTC' for UTC only. */
  timeZone?: string;
}

/**
 * Speak a timestamp literal in UTC and, when a different local
 * zone is given, in that zone too. Out-of-range values are
 * refused with the range named.
 */
export function formatTimestamp(
  value: bigint,
  language: ConvertLanguage = 'en',
  options: TimestampOptions = {},
  nearest = false,
): string {
  const interpreted = interpretTimestamp(value);
  if (!interpreted) {
    return language === 'hi'
      ? `${groupDecimal(value)} एक सही टाइमस्टैम्प नहीं लगता। मैं 1980 से 2100 तक के सेकंड या मिलीसेकंड ही पढ़ता हूँ, इसलिए तारीख़ का अंदाज़ा नहीं लगाऊँगा।`
      : `${groupDecimal(value)} does not look like a timestamp I can trust. I read Unix seconds or milliseconds between 1980 and 2100, so I will not guess a date for it.`;
  }
  const { unit, ms } = interpreted;
  const remainder = ms % 1000;
  const prefix = nearest
    ? language === 'hi'
      ? 'इस लाइन पर सबसे करीब संख्या, '
      : 'The nearest number on this line, '
    : '';
  const utc = spokenDateTime(ms, 'UTC', language);
  const zone = options.timeZone;
  const local =
    zone && zone !== 'UTC'
      ? spokenDateTime(ms, zone, language)
      : undefined;
  if (language === 'hi') {
    const unitHi = unit === 'seconds' ? 'सेकंड' : 'मिलीसेकंड';
    let spoken = `${prefix}${groupDecimal(value)} यूनिक्स ${unitHi} है: UTC में ${utc}`;
    if (remainder) {
      spoken += ` और ${remainder} मिलीसेकंड`;
    }
    spoken += '।';
    if (local) {
      spoken += ` ${zone} में ${local}।`;
    }
    return spoken;
  }
  let spoken = `${prefix}${groupDecimal(value)} as Unix ${unit} is ${utc} UTC`;
  if (remainder) {
    spoken += ` and ${remainder} milliseconds`;
  }
  spoken += '.';
  if (local) {
    spoken += ` In ${zone}, ${local}.`;
  }
  return spoken;
}
