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

/**
 * Expand spoken punctuation/symbol names in dictated text into the
 * characters themselves. Ordinary words pass through unchanged, so
 * "hello world" stays "hello world" while "hello comma world period"
 * becomes "hello, world.". "literal <name>" keeps the name as words.
 */
export function expandDictation(text: string): string {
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
