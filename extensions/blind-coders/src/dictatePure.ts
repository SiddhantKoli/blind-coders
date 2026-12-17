/**
 * Dictation "code speak" — pure TypeScript, no VS Code dependency.
 *
 * Plain dictation ("dictate hello world") inserts words verbatim, which
 * cannot write `user.name = "x";` by voice: the punctuation has no
 * spoken form. This module expands spoken punctuation and symbol names
 * into the characters themselves, with code spacing ("console dot log
 * open paren double quote hi double quote close paren semicolon" ->
 * `console.log("hi");`), in English, Hindi (Devanagari) and Roman
 * Hindi. "literal comma" keeps the word itself, so prose that really
 * means the word "comma" is still dictatable.
 *
 * Case conversion ("camel case user name") and spell mode ("spell
 * a u t h") layer on top of the same expansion; see below.
 */

type SymbolKind =
  | 'word' // ordinary word, space-separated
  | 'attachLeft' // , . ; : ? ! % ) ] } — hugs the previous token
  | 'attachRight' // ( [ { # $ @ — hugs the next token
  | 'attachBoth' // . _ - / in identifiers and paths — hugs both sides
  | 'operator' // = + - * < > … — spaced on both sides
  | 'quote' // " ' ` — toggles open/close
  | 'break'; // newline / tab / explicit space

interface SpokenSymbol {
  symbol: string;
  kind: SymbolKind;
}

/**
 * Spoken name -> symbol. Multi-word names are matched longest-first,
 * so "greater than or equal to" wins over "greater than".
 */
const SPOKEN_SYMBOLS: Record<string, SpokenSymbol> = {
  // --- English punctuation -------------------------------------------
  comma: { symbol: ',', kind: 'attachLeft' },
  period: { symbol: '.', kind: 'attachLeft' },
  'full stop': { symbol: '.', kind: 'attachLeft' },
  dot: { symbol: '.', kind: 'attachBoth' },
  semicolon: { symbol: ';', kind: 'attachLeft' },
  'semi colon': { symbol: ';', kind: 'attachLeft' },
  colon: { symbol: ':', kind: 'attachLeft' },
  'question mark': { symbol: '?', kind: 'attachLeft' },
  'exclamation mark': { symbol: '!', kind: 'attachLeft' },
  'exclamation point': { symbol: '!', kind: 'attachLeft' },
  'open paren': { symbol: '(', kind: 'attachBoth' },
  'open parenthesis': { symbol: '(', kind: 'attachBoth' },
  'left paren': { symbol: '(', kind: 'attachBoth' },
  'close paren': { symbol: ')', kind: 'attachLeft' },
  'close parenthesis': { symbol: ')', kind: 'attachLeft' },
  'right paren': { symbol: ')', kind: 'attachLeft' },
  'open bracket': { symbol: '[', kind: 'attachBoth' },
  'left bracket': { symbol: '[', kind: 'attachBoth' },
  'close bracket': { symbol: ']', kind: 'attachLeft' },
  'right bracket': { symbol: ']', kind: 'attachLeft' },
  'open brace': { symbol: '{', kind: 'attachRight' },
  'open curly brace': { symbol: '{', kind: 'attachRight' },
  'left brace': { symbol: '{', kind: 'attachRight' },
  'close brace': { symbol: '}', kind: 'attachLeft' },
  'close curly brace': { symbol: '}', kind: 'attachLeft' },
  'right brace': { symbol: '}', kind: 'attachLeft' },
  'open angle bracket': { symbol: '<', kind: 'attachBoth' },
  'close angle bracket': { symbol: '>', kind: 'attachLeft' },
  'double quote': { symbol: '"', kind: 'quote' },
  'single quote': { symbol: "'", kind: 'quote' },
  quote: { symbol: '"', kind: 'quote' },
  apostrophe: { symbol: "'", kind: 'attachBoth' },
  backtick: { symbol: '`', kind: 'quote' },
  underscore: { symbol: '_', kind: 'attachBoth' },
  hyphen: { symbol: '-', kind: 'attachBoth' },
  dash: { symbol: '-', kind: 'attachBoth' },
  slash: { symbol: '/', kind: 'attachBoth' },
  'forward slash': { symbol: '/', kind: 'attachBoth' },
  backslash: { symbol: '\\', kind: 'attachBoth' },
  pipe: { symbol: '|', kind: 'operator' },
  'double pipe': { symbol: '||', kind: 'operator' },
  ampersand: { symbol: '&', kind: 'operator' },
  'double ampersand': { symbol: '&&', kind: 'operator' },
  hash: { symbol: '#', kind: 'attachRight' },
  'hash sign': { symbol: '#', kind: 'attachRight' },
  'dollar sign': { symbol: '$', kind: 'attachRight' },
  dollar: { symbol: '$', kind: 'attachRight' },
  percent: { symbol: '%', kind: 'attachLeft' },
  'percent sign': { symbol: '%', kind: 'attachLeft' },
  'at sign': { symbol: '@', kind: 'attachRight' },
  caret: { symbol: '^', kind: 'operator' },
  tilde: { symbol: '~', kind: 'attachRight' },
  'ellipsis': { symbol: '...', kind: 'attachLeft' },
  'dot dot dot': { symbol: '...', kind: 'attachLeft' },
  // --- English operators ---------------------------------------------
  equals: { symbol: '=', kind: 'operator' },
  'equal sign': { symbol: '=', kind: 'operator' },
  'double equals': { symbol: '==', kind: 'operator' },
  'triple equals': { symbol: '===', kind: 'operator' },
  'not equals': { symbol: '!=', kind: 'operator' },
  'not equal to': { symbol: '!=', kind: 'operator' },
  'plus equals': { symbol: '+=', kind: 'operator' },
  'minus equals': { symbol: '-=', kind: 'operator' },
  'plus plus': { symbol: '++', kind: 'attachLeft' },
  'minus minus': { symbol: '--', kind: 'attachLeft' },
  plus: { symbol: '+', kind: 'operator' },
  minus: { symbol: '-', kind: 'operator' },
  times: { symbol: '*', kind: 'operator' },
  asterisk: { symbol: '*', kind: 'operator' },
  star: { symbol: '*', kind: 'operator' },
  'divided by': { symbol: '/', kind: 'operator' },
  'greater than or equal to': { symbol: '>=', kind: 'operator' },
  'less than or equal to': { symbol: '<=', kind: 'operator' },
  'greater than': { symbol: '>', kind: 'operator' },
  'less than': { symbol: '<', kind: 'operator' },
  arrow: { symbol: '=>', kind: 'operator' },
  'fat arrow': { symbol: '=>', kind: 'operator' },
  'thin arrow': { symbol: '->', kind: 'operator' },
  // --- Layout ---------------------------------------------------------
  'new line': { symbol: '\n', kind: 'break' },
  newline: { symbol: '\n', kind: 'break' },
  'new paragraph': { symbol: '\n\n', kind: 'break' },
  tab: { symbol: '\t', kind: 'break' },
  space: { symbol: ' ', kind: 'break' },
  // --- Hindi (Devanagari) --------------------------------------------
  'अल्पविराम': { symbol: ',', kind: 'attachLeft' },
  'पूर्ण विराम': { symbol: '.', kind: 'attachLeft' },
  'प्रश्न चिह्न': { symbol: '?', kind: 'attachLeft' },
  'विस्मयादिबोधक चिह्न': { symbol: '!', kind: 'attachLeft' },
  'कोलन': { symbol: ':', kind: 'attachLeft' },
  'सेमीकोलन': { symbol: ';', kind: 'attachLeft' },
  'खुला ब्रैकेट': { symbol: '(', kind: 'attachBoth' },
  'बंद ब्रैकेट': { symbol: ')', kind: 'attachLeft' },
  'खुला वर्ग ब्रैकेट': { symbol: '[', kind: 'attachBoth' },
  'बंद वर्ग ब्रैकेट': { symbol: ']', kind: 'attachLeft' },
  'खुला घुंघराला ब्रैकेट': { symbol: '{', kind: 'attachRight' },
  'बंद घुंघराला ब्रैकेट': { symbol: '}', kind: 'attachLeft' },
  'दोहरा उद्धरण': { symbol: '"', kind: 'quote' },
  'इकहरा उद्धरण': { symbol: "'", kind: 'quote' },
  'अंडरस्कोर': { symbol: '_', kind: 'attachBoth' },
  'बराबर': { symbol: '=', kind: 'operator' },
  'जोड़': { symbol: '+', kind: 'operator' },
  'घटा': { symbol: '-', kind: 'operator' },
  'गुणा': { symbol: '*', kind: 'operator' },
  'भाग': { symbol: '/', kind: 'operator' },
  'बड़ा है': { symbol: '>', kind: 'operator' },
  'छोटा है': { symbol: '<', kind: 'operator' },
  'नई लाइन': { symbol: '\n', kind: 'break' },
  'नया पैराग्राफ': { symbol: '\n\n', kind: 'break' },
  'खाली जगह': { symbol: ' ', kind: 'break' },
  // --- Roman Hindi -----------------------------------------------------
  'alpviram': { symbol: ',', kind: 'attachLeft' },
  'poorn viram': { symbol: '.', kind: 'attachLeft' },
  'purna viram': { symbol: '.', kind: 'attachLeft' },
  'prashn chinh': { symbol: '?', kind: 'attachLeft' },
  'prashna chinh': { symbol: '?', kind: 'attachLeft' },
  'khula bracket': { symbol: '(', kind: 'attachBoth' },
  'band bracket': { symbol: ')', kind: 'attachLeft' },
  'khula varg bracket': { symbol: '[', kind: 'attachBoth' },
  'band varg bracket': { symbol: ']', kind: 'attachLeft' },
  'barabar': { symbol: '=', kind: 'operator' },
  'jod': { symbol: '+', kind: 'operator' },
  'ghata': { symbol: '-', kind: 'operator' },
  'guna': { symbol: '*', kind: 'operator' },
  'bhaag': { symbol: '/', kind: 'operator' },
  'nayi line': { symbol: '\n', kind: 'break' },
  'nai line': { symbol: '\n', kind: 'break' },
  'naya paragraph': { symbol: '\n\n', kind: 'break' },
  'khali jagah': { symbol: ' ', kind: 'break' },
};

const MAX_PHRASE_WORDS = 5;

/** Longest spoken-symbol phrase starting at words[i], if any. */
function matchSymbol(
  words: string[],
  i: number,
): { entry: SpokenSymbol; length: number } | undefined {
  const max = Math.min(MAX_PHRASE_WORDS, words.length - i);
  for (let length = max; length >= 1; length--) {
    const phrase = words.slice(i, i + length).join(' ').toLowerCase();
    const entry = SPOKEN_SYMBOLS[phrase];
    if (entry) {
      return { entry, length };
    }
  }
  return undefined;
}

/**
 * Join expanded tokens with code spacing. `previous` is the kind of
 * the last token emitted, which decides whether a space goes before
 * the next one: closing punctuation hugs left, opening punctuation
 * hugs right, operators are spaced, words are space-separated.
 */
class DictationBuilder {
  private out = '';
  private previous: SymbolKind | 'start' = 'start';
  private openQuotes = new Set<string>();

  private needsSpaceBefore(kind: SymbolKind): boolean {
    if (this.previous === 'start' || this.previous === 'break') {
      return false;
    }
    if (kind === 'attachLeft' || kind === 'attachBoth' || kind === 'break') {
      return false;
    }
    // After an opening bracket/quote or an identifier-joiner, the next
    // token hugs it: "(hi", "user_name", "console.log".
    if (this.previous === 'attachRight' || this.previous === 'attachBoth') {
      return false;
    }
    return true;
  }

  addWord(word: string): void {
    if (this.needsSpaceBefore('word')) {
      this.out += ' ';
    }
    this.out += word;
    this.previous = 'word';
  }

  addSymbol(entry: SpokenSymbol): void {
    let { symbol, kind } = entry;
    if (kind === 'quote') {
      // A quote name toggles: first use opens (hugs right), next closes
      // (hugs left), so `double quote hi double quote` is `"hi"`.
      if (this.openQuotes.has(symbol)) {
        this.openQuotes.delete(symbol);
        kind = 'attachLeft';
      } else {
        this.openQuotes.add(symbol);
        kind = 'attachRight';
      }
    }
    // Unary minus/plus right after an operator or opening bracket
    // hugs its operand: "x equals minus five" is "x = -five", not
    // "x = - five".
    if (
      (symbol === '-' || symbol === '+') &&
      (this.previous === 'operator' || this.previous === 'attachRight')
    ) {
      kind = 'attachRight';
    }
    if (this.needsSpaceBefore(kind)) {
      this.out += ' ';
    }
    this.out += symbol;
    this.previous = kind;
  }

  result(): string {
    return this.out.trim();
  }
}


/** Identifier styles a dictated phrase can be converted into. */
export type DictationCaseStyle =
  | 'camel'
  | 'snake'
  | 'pascal'
  | 'kebab'
  | 'constant'
  | 'title'
  | 'upper'
  | 'lower';

/** Spoken style name -> style. Hindi names are transliterations. */
const CASE_STYLES: Record<string, DictationCaseStyle> = {
  camel: 'camel',
  snake: 'snake',
  pascal: 'pascal',
  kebab: 'kebab',
  constant: 'constant',
  'screaming snake': 'constant',
  title: 'title',
  upper: 'upper',
  lower: 'lower',
  'कैमल': 'camel',
  'स्नेक': 'snake',
  'पास्कल': 'pascal',
  'कबाब': 'kebab',
};

/** Words that end a case segment ("camel case user name end case"). */
const CASE_END_MARKERS = [
  'end case',
  'case end',
  'stop case',
  'case khatam',
  'khatam case',
  'केस खत्म',
  'केस ख़त्म',
];

/** Split a dictated name into words, breaking existing camelCase too. */
function splitDictatedWords(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s\-_]+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter(Boolean);
}

function capitalizeWord(word: string): string {
  const lower = word.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/**
 * Convert dictated words into an identifier style: "user name" is
 * `userName` in camel, `user_name` in snake, `UserName` in pascal,
 * `user-name` in kebab, `USER_NAME` in constant.
 */
export function convertDictatedCase(
  style: DictationCaseStyle,
  text: string,
): string {
  const words = splitDictatedWords(text);
  if (words.length === 0) {
    return '';
  }
  switch (style) {
    case 'camel':
      return (
        words[0].toLowerCase() + words.slice(1).map(capitalizeWord).join('')
      );
    case 'snake':
      return words.map((w) => w.toLowerCase()).join('_');
    case 'pascal':
      return words.map(capitalizeWord).join('');
    case 'kebab':
      return words.map((w) => w.toLowerCase()).join('-');
    case 'constant':
      return words.map((w) => w.toUpperCase()).join('_');
    case 'title':
      return words.map(capitalizeWord).join(' ');
    case 'upper':
      return words.map((w) => w.toUpperCase()).join(' ');
    case 'lower':
      return words.map((w) => w.toLowerCase()).join(' ');
  }
}

/**
 * A case-segment opener at words[i]: "camel case", "camelcase",
 * "screaming snake case", "कैमल केस", optionally followed by the Hindi
 * "mein"/"में" ("camel case mein user name"). Returns the style and
 * how many words the opener spans.
 */
function matchCaseOpener(
  words: string[],
  i: number,
): { style: DictationCaseStyle; length: number } | undefined {
  const lower = words.map((w) => w.toLowerCase());
  // One-word forms STT produces: "camelcase", "snake_case", "camelCase".
  const squashed = lower[i].replace(/[^a-z]/g, '');
  const oneWord: Record<string, DictationCaseStyle> = {
    camelcase: 'camel',
    snakecase: 'snake',
    pascalcase: 'pascal',
    kebabcase: 'kebab',
    constantcase: 'constant',
  };
  if (oneWord[squashed] && squashed.length === lower[i].replace(/_/g, '').length) {
    return { style: oneWord[squashed], length: 1 };
  }
  for (const nameWords of [2, 1]) {
    const name = lower.slice(i, i + nameWords).join(' ');
    const style = CASE_STYLES[name];
    const caseWord = lower[i + nameWords];
    if (style && (caseWord === 'case' || caseWord === 'केस')) {
      let length = nameWords + 1;
      if (lower[i + length] === 'mein' || lower[i + length] === 'में') {
        length += 1;
      }
      return { style, length };
    }
  }
  return undefined;
}

/** Length of a case end-marker at words[i], or 0. */
function matchCaseEnd(words: string[], i: number): number {
  const lower = words.map((w) => w.toLowerCase());
  for (const marker of CASE_END_MARKERS) {
    const parts = marker.split(' ');
    if (parts.every((part, j) => lower[i + j] === part)) {
      return parts.length;
    }
  }
  // "end camel" / "end snake" style-specific closers.
  if (lower[i] === 'end' && CASE_STYLES[lower[i + 1] ?? '']) {
    return 2;
  }
  return 0;
}


/** NATO phonetic names, for spelling identifiers unambiguously. */
const NATO_LETTERS: Record<string, string> = {
  alpha: 'a', bravo: 'b', charlie: 'c', delta: 'd', echo: 'e',
  foxtrot: 'f', golf: 'g', hotel: 'h', india: 'i', juliett: 'j',
  juliet: 'j', kilo: 'k', lima: 'l', mike: 'm', november: 'n',
  oscar: 'o', papa: 'p', quebec: 'q', romeo: 'r', sierra: 's',
  tango: 't', uniform: 'u', victor: 'v', whiskey: 'w', xray: 'x',
  'x-ray': 'x', yankee: 'y', zulu: 'z',
};

/** Spoken digit names in spell mode (English, Hindi, Roman Hindi). */
const SPELL_DIGITS: Record<string, string> = {
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5',
  six: '6', seven: '7', eight: '8', nine: '9',
  'शून्य': '0', 'एक': '1', 'दो': '2', 'तीन': '3', 'चार': '4',
  'पाँच': '5', 'पांच': '5', 'छह': '6', 'सात': '7', 'आठ': '8', 'नौ': '9',
  shunya: '0', ek: '1', do: '2', teen: '3', char: '4', panch: '5',
  chhah: '6', saat: '7', aath: '8', nau: '9',
};

/**
 * Spell-mode expansion: every token is one character, joined with no
 * spaces, so an identifier STT would mangle can be dictated exactly:
 * "a u t h capital t o k e n" is `authToken`. "capital" (or Hindi
 * "बड़ा") upper-cases the next letter, digit names and NATO phonetic
 * names work, symbol names insert their character, and "space" /
 * "new line" are the only ways to get whitespace. A multi-letter
 * token STT grouped together ("auth") is kept as-is.
 */
export function expandSpelledDictation(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  let out = '';
  let capitalizeNext = false;
  let upperNext = false;
  for (let i = 0; i < words.length; ) {
    const word = words[i];
    const lower = word.toLowerCase();
    if (
      lower === 'capital' ||
      lower === 'uppercase' ||
      lower === 'big' ||
      lower === 'बड़ा' ||
      lower === 'bada'
    ) {
      capitalizeNext = true;
      i += 1;
      continue;
    }
    if (lower === 'all' && words[i + 1]?.toLowerCase() === 'caps') {
      upperNext = true;
      i += 2;
      continue;
    }
    const symbol = matchSymbol(words, i);
    let chunk: string;
    if (symbol && symbol.length > 1) {
      chunk = symbol.entry.symbol;
      i += symbol.length;
    } else if (NATO_LETTERS[lower]) {
      chunk = NATO_LETTERS[lower];
      i += 1;
    } else if (SPELL_DIGITS[lower]) {
      chunk = SPELL_DIGITS[lower];
      i += 1;
    } else if (symbol && symbol.entry.kind !== 'word') {
      // One-word symbol names: "underscore", "dot", "comma", "space".
      chunk = symbol.entry.symbol;
      i += 1;
    } else {
      chunk = word;
      i += 1;
    }
    if (upperNext) {
      chunk = chunk.toUpperCase();
    } else if (capitalizeNext) {
      chunk = chunk.charAt(0).toUpperCase() + chunk.slice(1);
    }
    capitalizeNext = false;
    upperNext = false;
    out += chunk;
  }
  return out;
}

export interface DictationOptions {
  /** Interpret the text letter-by-letter (see expandSpelledDictation). */
  spellMode?: boolean;
}

/**
 * Expand spoken punctuation/symbol names in dictated text into the
 * characters themselves. Ordinary words pass through unchanged, so
 * "hello world" stays "hello world" while "hello comma world period"
 * becomes "hello, world.". "literal <name>" keeps the name as words.
 */
export function expandDictation(
  text: string,
  options: DictationOptions = {},
): string {
  if (options.spellMode) {
    return expandSpelledDictation(text);
  }
  // Hindi trailing form: "user name camel case mein" / "user name
  // कैमल केस में" converts the whole phrase before it.
  const trailing = text
    .trim()
    .match(
      /^(.+?)\s+(camel|snake|pascal|kebab|constant|title|upper|lower|कैमल|स्नेक|पास्कल)\s+(?:case|केस)\s+(?:mein|me|में)$/i,
    );
  if (trailing) {
    const style = CASE_STYLES[trailing[2].toLowerCase()];
    if (style) {
      return convertDictatedCase(style, expandDictation(trailing[1]));
    }
  }
  const words = text.trim().split(/\s+/).filter(Boolean);
  const builder = new DictationBuilder();
  for (let i = 0; i < words.length; ) {
    if (words[i].toLowerCase() === 'literal' && i + 1 < words.length) {
      // Keep the following symbol name (or word) as spoken words.
      const match = matchSymbol(words, i + 1);
      const length = match ? match.length : 1;
      for (let j = 0; j < length; j++) {
        builder.addWord(words[i + 1 + j]);
      }
      i += 1 + length;
      continue;
    }
    const opener = matchCaseOpener(words, i);
    if (opener) {
      // Collect the segment: words until an end marker, a spoken
      // symbol ("camel case user name equals x" stops at "equals"),
      // another opener, or the end of the utterance.
      const segment: string[] = [];
      let j = i + opener.length;
      while (j < words.length) {
        const endLength = matchCaseEnd(words, j);
        if (endLength > 0) {
          j += endLength;
          break;
        }
        if (matchSymbol(words, j) || matchCaseOpener(words, j)) {
          break;
        }
        segment.push(words[j]);
        j += 1;
      }
      if (segment.length > 0) {
        builder.addWord(convertDictatedCase(opener.style, segment.join(' ')));
        i = j;
        continue;
      }
      // "camel case" with nothing after it is just prose.
    }
    const match = matchSymbol(words, i);
    if (match) {
      builder.addSymbol(match.entry);
      i += match.length;
      continue;
    }
    builder.addWord(words[i]);
    i += 1;
  }
  return builder.result();
}
