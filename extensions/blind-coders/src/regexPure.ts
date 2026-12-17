/**
 * Regex explainer — pure TypeScript, no VS Code dependency, no AI.
 *
 * A small deterministic parser turns a regular expression into a
 * spoken plain-language breakdown: anchors, character classes and
 * ranges, quantifiers (greedy/lazy, {n,m}), capturing / non-capturing
 * / named groups, alternation, escapes (\d \w \s \b \.), lookahead
 * and lookbehind, backreferences and flags. It also finds the regex
 * at or near the cursor on a line: a /literal/flags, a Python
 * r"..." string, a new RegExp("...", "flags") call, or a plain
 * string that plainly holds a pattern. And it can test a pattern
 * against a short sample — but only after refusing the shapes that
 * can hang a backtracking engine (a quantified group that itself
 * contains a quantifier, or a quantified alternation whose branches
 * can match the same start), because a synchronous RegExp cannot be
 * interrupted by a timeout once it starts. Refusing up front, with
 * the reason spoken, is the honest guard; sample and pattern length
 * are capped too.
 *
 * Honest limits: this explains the common JavaScript/Python syntax.
 * Exotic constructs (conditionals, atomic groups, inline flag
 * groups) are named as such rather than guessed at, a pattern over
 * the cap is refused instead of half-read, and testing runs the
 * JavaScript engine, so Python-only syntax is translated only where
 * the translation is exact ((?P<name>…), (?P=name)) and refused
 * otherwise. Asked in Hindi, the frame and the part descriptions
 * are Hindi; regex terms (anchor, group, quantifier) stay English,
 * the way they are actually spoken.
 */

export type RegexLanguage = 'en' | 'hi';

export const MAX_REGEX_PATTERN = 500;
export const MAX_REGEX_SAMPLE = 200;
const MAX_PARTS = 40;

export interface FoundRegex {
  pattern: string;
  flags: string;
  /** How it was written in the source, for the spoken intro. */
  source: 'literal' | 'rawString' | 'regExpCall' | 'string' | 'selection' | 'dictated';
  start: number;
  end: number;
}

export interface RegexProblem {
  ok: false;
  reason: string;
}

type ParseResult =
  | { ok: true; parts: string[]; groupCount: number; risky?: string }
  | RegexProblem;

/* ------------------------------------------------------------------ */
/* Finding the regex on a line                                         */
/* ------------------------------------------------------------------ */

const JS_FLAGS = 'dgimsuvy';

/** Unescape a quoted-string body the way JS/Python would read it. */
export function unescapeStringBody(body: string, raw: boolean): string {
  if (raw) {
    return body;
  }
  let out = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch !== '\\' || i + 1 >= body.length) {
      out += ch;
      continue;
    }
    const next = body[++i];
    switch (next) {
      case 'n': out += '\n'; break;
      case 'r': out += '\r'; break;
      case 't': out += '\t'; break;
      case 'f': out += '\f'; break;
      case 'v': out += '\v'; break;
      case '0': out += '\0'; break;
      case '\\': out += '\\'; break;
      case '/': out += '/'; break;
      case '"': out += '"'; break;
      case "'": out += "'"; break;
      case '`': out += '`'; break;
      default:
        // "\d" in a JS string is just "d" — but a pattern written
        // that way was meant as \d, and in Python "\d" keeps the
        // backslash. Keep it: the user asked about a regex.
        out += '\\' + next;
    }
  }
  return out;
}

interface StringToken {
  body: string;
  raw: boolean;
  start: number;
  end: number;
  quote: string;
}

/** Quoted strings on one line (single, double, backtick, r-prefixed). */
function scanStrings(line: string): StringToken[] {
  const tokens: StringToken[] = [];
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const rawPrefix =
      (ch === 'r' || ch === 'R') &&
      (line[i + 1] === '"' || line[i + 1] === "'") &&
      !/[A-Za-z0-9_$]/.test(line[i - 1] ?? ' ');
    if (rawPrefix) {
      const quote = line[i + 1];
      let j = i + 2;
      while (j < line.length && line[j] !== quote) {
        if (line[j] === '\\') { j++; }
        j++;
      }
      if (j < line.length) {
        tokens.push({
          body: line.slice(i + 2, j),
          raw: true,
          start: i,
          end: j + 1,
          quote,
        });
        i = j;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1;
      while (j < line.length && line[j] !== ch) {
        if (line[j] === '\\') { j++; }
        j++;
      }
      if (j < line.length) {
        tokens.push({
          body: line.slice(i + 1, j),
          raw: false,
          start: i,
          end: j + 1,
          quote: ch,
        });
        i = j;
      }
    }
  }
  return tokens;
}

/** Does this string body plainly hold a regex pattern? */
function looksLikePattern(body: string): boolean {
  return (
    /\\[dDwWsSbB]/.test(body) ||
    /\[[^\]]+\][*+?{]/.test(body) ||
    /^\^/.test(body) ||
    /\$$/.test(body) ||
    /\(\?/.test(body) ||
    /\.\*/.test(body)
  );
}

/**
 * Find the regex at or nearest the cursor on one line. A candidate
 * containing the cursor wins; otherwise the nearest candidate on the
 * line. Division (a / b) and comment slashes are not literals: a
 * literal slash must follow an operator-ish character or a keyword.
 */
export function findRegexOnLine(
  line: string,
  column: number,
): FoundRegex | undefined {
  const candidates: FoundRegex[] = [];
  const strings = scanStrings(line);
  const inString = (pos: number) =>
    strings.some((s) => pos >= s.start && pos < s.end);

  // new RegExp("...", "flags") / RegExp('...')
  const callRe = /\bRegExp\s*\(\s*/g;
  let call: RegExpExecArray | null;
  while ((call = callRe.exec(line)) !== null) {
    const argStart = call.index + call[0].length;
    const first = strings.find((s) => s.start === argStart);
    if (!first || (first.quote === '`' && first.body.includes('${'))) {
      continue; // interpolated template: the pattern is not static
    }
    let flags = '';
    let end = first.end;
    const rest = line.slice(first.end);
    const flagMatch = /^\s*,\s*/.exec(rest);
    if (flagMatch) {
      const second = strings.find(
        (s) => s.start === first.end + flagMatch[0].length,
      );
      if (second) {
        flags = unescapeStringBody(second.body, second.raw);
        end = second.end;
      }
    }
    candidates.push({
      pattern: unescapeStringBody(first.body, first.raw),
      flags,
      source: 'regExpCall',
      start: call.index,
      end,
    });
  }

  // Python re.compile(r"...") / re.search("...", ...) and bare r"..."
  for (const token of strings) {
    if (candidates.some((c) => token.start >= c.start && token.start < c.end)) {
      continue;
    }
    if (token.quote === '`' && token.body.includes('${')) {
      continue; // interpolated template: the pattern is not static
    }
    const before = line.slice(Math.max(0, token.start - 24), token.start);
    const inReCall = /\bre\.(?:compile|search|match|fullmatch|findall|finditer|sub|split)\s*\(\s*$/.test(before);
    if (token.raw || inReCall) {
      const rest = line.slice(token.end, token.end + 40);
      const flagNames: Record<string, string> = {
        I: 'i', IGNORECASE: 'i', M: 'm', MULTILINE: 'm',
        S: 's', DOTALL: 's', X: 'x', VERBOSE: 'x',
      };
      const flags = [...rest.matchAll(/\bre\.([A-Z]+)\b/g)]
        .map((m) => flagNames[m[1]] ?? '')
        .join('');
      candidates.push({
        pattern: unescapeStringBody(token.body, token.raw),
        flags,
        source: 'rawString',
        start: token.start,
        end: token.end,
      });
    } else if (looksLikePattern(token.body)) {
      candidates.push({
        pattern: unescapeStringBody(token.body, token.raw),
        flags: '',
        source: 'string',
        start: token.start,
        end: token.end,
      });
    }
  }

  // /literal/flags
  for (let i = 0; i < line.length; i++) {
    if (line[i] !== '/' || inString(i)) {
      continue;
    }
    if (line[i + 1] === '/' || line[i + 1] === '*') {
      break; // comment: nothing after it is code on this line
    }
    const before = line.slice(0, i).replace(/\s+$/, '');
    const prev = before[before.length - 1] ?? '';
    const keyword = /\b(?:return|case|typeof|in|of|new|delete|void|yield|await)$/.test(before);
    if (!keyword && prev !== '' && !'(=:[,!&|?{};+-*%<>^~'.includes(prev)) {
      continue; // division, not a literal
    }
    let j = i + 1;
    let inClass = false;
    while (j < line.length) {
      const ch = line[j];
      if (ch === '\\') { j += 2; continue; }
      if (ch === '[') { inClass = true; }
      if (ch === ']') { inClass = false; }
      if (ch === '/' && !inClass) { break; }
      j++;
    }
    if (j >= line.length || j === i + 1) {
      continue;
    }
    let k = j + 1;
    while (k < line.length && /[a-z]/.test(line[k])) { k++; }
    const flags = line.slice(j + 1, k);
    if ([...flags].some((f) => !JS_FLAGS.includes(f))) {
      continue;
    }
    candidates.push({
      pattern: line.slice(i + 1, j),
      flags,
      source: 'literal',
      start: i,
      end: k,
    });
    i = k - 1;
  }

  if (candidates.length === 0) {
    return undefined;
  }
  const containing = candidates.filter(
    (c) => column >= c.start && column <= c.end,
  );
  if (containing.length > 0) {
    return containing.sort((a, b) => a.end - a.start - (b.end - b.start))[0];
  }
  return candidates.sort((a, b) => {
    const dist = (c: FoundRegex) =>
      column < c.start ? c.start - column : column - c.end;
    return dist(a) - dist(b);
  })[0];
}

/**
 * A selection (or a dictated pattern) as a regex: /.../flags and
 * r"..." are unwrapped, anything else is the pattern itself.
 */
export function parseRegexSource(text: string): FoundRegex {
  const trimmed = text.trim();
  const literal = /^\/(.*)\/([a-z]*)$/s.exec(trimmed);
  if (literal && literal[1].length > 0) {
    return {
      pattern: literal[1],
      flags: literal[2],
      source: 'selection',
      start: 0,
      end: trimmed.length,
    };
  }
  const raw = /^[rR](["'])(.*)\1$/s.exec(trimmed);
  if (raw) {
    return {
      pattern: raw[2],
      flags: '',
      source: 'rawString',
      start: 0,
      end: trimmed.length,
    };
  }
  const quoted = /^(["'`])(.*)\1$/s.exec(trimmed);
  if (quoted) {
    return {
      pattern: unescapeStringBody(quoted[2], false),
      flags: '',
      source: 'string',
      start: 0,
      end: trimmed.length,
    };
  }
  return {
    pattern: trimmed,
    flags: '',
    source: 'selection',
    start: 0,
    end: trimmed.length,
  };
}

/* ------------------------------------------------------------------ */
/* The parser                                                          */
/* ------------------------------------------------------------------ */

interface Node {
  /** Spoken description of this piece. */
  say: string;
  /** True when this piece carries a quantifier. */
  quantified?: boolean;
  /** True when a quantifier appears anywhere inside this piece. */
  containsQuantifier?: boolean;
  /** Alternation branch first-literals, for the ambiguity guard. */
  branchStarts?: string[];
}

class RegexParseError extends Error {}

function charName(ch: string, lang: RegexLanguage): string {
  const names: Record<string, [string, string]> = {
    ' ': ['a space', 'एक space'],
    '\t': ['a tab', 'एक tab'],
    '\n': ['a newline', 'एक newline'],
    '\r': ['a carriage return', 'एक carriage return'],
    '.': ['a dot', 'एक dot'],
    '-': ['a hyphen', 'एक hyphen'],
    '_': ['an underscore', 'एक underscore'],
    '@': ['an at sign', 'एक at sign'],
    '/': ['a slash', 'एक slash'],
    '\\': ['a backslash', 'एक backslash'],
  };
  const entry = names[ch];
  if (entry) {
    return lang === 'hi' ? entry[1] : entry[0];
  }
  if (/[A-Za-z0-9]/.test(ch)) {
    return lang === 'hi' ? `"${ch}"` : `the letter ${ch}`;
  }
  return `"${ch}"`;
}

const ESCAPE_SAY: Record<string, [string, string]> = {
  d: ['a digit (0 to 9)', 'एक digit (0 से 9)'],
  D: ['a non-digit', 'एक non-digit'],
  w: ['a word character (letter, digit or underscore)', 'एक word character (letter, digit या underscore)'],
  W: ['a non-word character', 'एक non-word character'],
  s: ['whitespace (space, tab or newline)', 'whitespace (space, tab या newline)'],
  S: ['a non-whitespace character', 'एक non-whitespace character'],
  b: ['a word boundary', 'एक word boundary'],
  B: ['not a word boundary', 'word boundary नहीं'],
  n: ['a newline', 'एक newline'],
  r: ['a carriage return', 'एक carriage return'],
  t: ['a tab', 'एक tab'],
  f: ['a form feed', 'एक form feed'],
  v: ['a vertical tab', 'एक vertical tab'],
  A: ['the start of the whole text', 'पूरे text की शुरुआत'],
  z: ['the end of the whole text', 'पूरे text का अंत'],
  Z: ['the end of the text (or just before a final newline)', 'text का अंत (या आखिरी newline से ठीक पहले)'],
  G: ['where the previous match ended', 'जहाँ पिछला match खत्म हुआ'],
};

class Parser {
  private pos = 0;
  groupCount = 0;
  readonly groupNames = new Map<string, number>();

  constructor(
    private readonly pattern: string,
    private readonly lang: RegexLanguage,
  ) {}

  private get hi(): boolean {
    return this.lang === 'hi';
  }

  private peek(): string {
    return this.pattern[this.pos] ?? '';
  }

  private fail(reasonEn: string, reasonHi: string): never {
    throw new RegexParseError(this.hi ? reasonHi : reasonEn);
  }

  parse(): Node[] {
    const branches = this.parseAlternation(false);
    if (this.pos < this.pattern.length) {
      if (this.peek() === ')') {
        this.fail(
          'there is a closing parenthesis with no opening one',
          'एक closing parenthesis है जिसका opening नहीं है',
        );
      }
      this.fail(
        `I could not read the part at position ${this.pos + 1}`,
        `position ${this.pos + 1} वाला हिस्सा पढ़ा नहीं गया`,
      );
    }
    return branches;
  }

  /** Branches of an alternation, as one Node per branch. */
  private parseAlternation(inGroup: boolean): Node[] {
    const branches: Node[] = [];
    let items = this.parseSequence(inGroup);
    while (this.peek() === '|') {
      this.pos++;
      branches.push(this.sequenceNode(items));
      items = this.parseSequence(inGroup);
    }
    branches.push(this.sequenceNode(items));
    if (branches.length === 1) {
      return branches;
    }
    const starts = branches.map((b) => b.branchStarts?.[0] ?? '');
    const joined = branches.map((b) => b.say).join(this.hi ? ', या ' : ', or ');
    return [
      {
        say: this.hi
          ? `इनमें से कोई एक: ${joined}`
          : `one of: ${joined}`,
        containsQuantifier: branches.some(
          (b) => b.quantified || b.containsQuantifier,
        ),
        branchStarts: starts,
      },
    ];
  }

  private sequenceNode(items: Node[]): Node {
    if (items.length === 0) {
      return {
        say: this.hi ? 'खाली (कुछ नहीं)' : 'empty (matches nothing)',
        branchStarts: [''],
      };
    }
    return {
      say: items.map((i) => i.say).join(this.hi ? ', फिर ' : ', then '),
      containsQuantifier: items.some(
        (i) => i.quantified || i.containsQuantifier,
      ),
      branchStarts: items[0].branchStarts ?? [''],
    };
  }

  private parseSequence(inGroup: boolean): Node[] {
    const items: Node[] = [];
    let literalRun = '';
    const flush = () => {
      if (literalRun.length > 0) {
        const text = literalRun;
        items.push({
          say:
            text.length === 1
              ? charName(text, this.lang)
              : this.hi
                ? `text "${text}"`
                : `the text "${text}"`,
          branchStarts: [text[0]],
        });
        literalRun = '';
      }
    };
    while (this.pos < this.pattern.length) {
      const ch = this.peek();
      if (ch === '|' || (ch === ')' && inGroup)) {
        break;
      }
      if (ch === ')' && !inGroup) {
        break; // parse() reports it
      }
      if (ch === '*' || ch === '+' || ch === '?') {
        this.fail(
          `the quantifier "${ch}" at position ${this.pos + 1} has nothing before it to repeat`,
          `position ${this.pos + 1} पर quantifier "${ch}" से पहले repeat करने को कुछ नहीं है`,
        );
      }
      if (ch === '{' && this.quantifierAhead()) {
        this.fail(
          `the quantifier at position ${this.pos + 1} has nothing before it to repeat`,
          `position ${this.pos + 1} पर quantifier से पहले repeat करने को कुछ नहीं है`,
        );
      }
      // A plain literal character joins the run, unless a quantifier
      // follows it — then it is its own piece ("a, one or more").
      if (!'^$.[\\('.includes(ch)) {
        const next = this.pattern[this.pos + 1] ?? '';
        if (next === '*' || next === '+' || next === '?' ||
            (next === '{' && this.quantifierAhead(this.pos + 1))) {
          flush();
          this.pos++;
          items.push(
            this.applyQuantifier({
              say: charName(ch, this.lang),
              branchStarts: [ch],
            }),
          );
        } else {
          literalRun += ch;
          this.pos++;
        }
        continue;
      }
      flush();
      const atom = this.parseAtom();
      items.push(this.applyQuantifier(atom));
    }
    flush();
    return items;
  }

  /** Is there a well-formed {n} / {n,} / {n,m} at `at`? */
  private quantifierAhead(at = this.pos): boolean {
    return /^\{\d+(?:,\d*)?\}/.test(this.pattern.slice(at));
  }

  private applyQuantifier(atom: Node): Node {
    const ch = this.peek();
    let say: string | undefined;
    if (ch === '*' || ch === '+' || ch === '?') {
      this.pos++;
      say =
        ch === '*'
          ? this.hi ? 'zero या ज़्यादा बार' : 'zero or more times'
          : ch === '+'
            ? this.hi ? 'एक या ज़्यादा बार' : 'one or more times'
            : this.hi ? 'optional (zero या एक बार)' : 'optional (zero or one time)';
    } else if (ch === '{' && this.quantifierAhead()) {
      const match = /^\{(\d+)(?:,(\d*))?\}/.exec(
        this.pattern.slice(this.pos),
      )!;
      this.pos += match[0].length;
      const min = Number(match[1]);
      if (match[2] === undefined) {
        say = this.hi ? `ठीक ${min} बार` : `exactly ${min} times`;
      } else if (match[2] === '') {
        say = this.hi ? `${min} या ज़्यादा बार` : `${min} or more times`;
      } else {
        const max = Number(match[2]);
        if (max < min) {
          this.fail(
            `the quantifier {${min},${max}} has its maximum below its minimum`,
            `quantifier {${min},${max}} में maximum, minimum से छोटा है`,
          );
        }
        say = this.hi
          ? `${min} से ${max} बार के बीच`
          : `between ${min} and ${max} times`;
      }
    }
    if (say === undefined) {
      return atom;
    }
    let mode = '';
    if (this.peek() === '?') {
      this.pos++;
      mode = this.hi
        ? ', lazy (जितना कम हो सके)'
        : ', lazy (as few as possible)';
    } else if (this.peek() === '+') {
      this.pos++;
      mode = this.hi
        ? ', possessive (backtrack नहीं करेगा)'
        : ', possessive (never gives characters back)';
    }
    const next = this.peek();
    if (next === '*' || next === '+' || next === '?' ||
        (next === '{' && this.quantifierAhead())) {
      this.fail(
        `two quantifiers in a row at position ${this.pos + 1}`,
        `position ${this.pos + 1} पर दो quantifier एक साथ हैं`,
      );
    }
    return {
      say: `${atom.say}, ${say}${mode}`,
      quantified: true,
      containsQuantifier: atom.containsQuantifier,
      branchStarts: atom.branchStarts,
    };
  }

  private parseAtom(): Node {
    const ch = this.peek();
    if (ch === '^') {
      this.pos++;
      return {
        say: this.hi
          ? 'line की शुरुआत (anchor ^)'
          : 'the start of the line (anchor ^)',
        branchStarts: ['^'],
      };
    }
    if (ch === '$') {
      this.pos++;
      return {
        say: this.hi
          ? 'line का अंत (anchor $)'
          : 'the end of the line (anchor $)',
        branchStarts: ['$'],
      };
    }
    if (ch === '.') {
      this.pos++;
      return {
        say: this.hi
          ? 'कोई भी एक character (newline छोड़कर)'
          : 'any single character (except a newline)',
        branchStarts: ['.'],
      };
    }
    if (ch === '[') {
      return this.parseClass();
    }
    if (ch === '(') {
      return this.parseGroup();
    }
    if (ch === '\\') {
      return this.parseEscape();
    }
    this.pos++;
    return { say: charName(ch, this.lang), branchStarts: [ch] };
  }

  private parseEscape(): Node {
    const start = this.pos;
    this.pos++; // backslash
    const ch = this.peek();
    if (ch === '') {
      this.fail(
        'the pattern ends with a lone backslash',
        'pattern एक अकेले backslash पर खत्म होता है',
      );
    }
    this.pos++;
    if (ch >= '1' && ch <= '9') {
      let digits = ch;
      while (/[0-9]/.test(this.peek()) && digits.length < 2) {
        digits += this.pattern[this.pos++];
      }
      const n = Number(digits);
      return {
        say: this.hi
          ? `group ${n} ने जो match किया वही फिर से (backreference \\${digits})`
          : `the same text group ${n} matched (backreference \\${digits})`,
        branchStarts: ['\\'],
      };
    }
    if (ch === 'k' && this.peek() === '<') {
      const close = this.pattern.indexOf('>', this.pos);
      if (close === -1) {
        this.fail(
          'a named backreference \\k<…> is missing its closing >',
          'named backreference \\k<…> का closing > गायब है',
        );
      }
      const name = this.pattern.slice(this.pos + 1, close);
      this.pos = close + 1;
      return {
        say: this.hi
          ? `group "${name}" ने जो match किया वही फिर से (backreference)`
          : `the same text the group "${name}" matched (backreference)`,
        branchStarts: ['\\'],
      };
    }
    if ((ch === 'p' || ch === 'P') && this.peek() === '{') {
      const close = this.pattern.indexOf('}', this.pos);
      if (close === -1) {
        this.fail(
          `the Unicode property \\${ch}{…} is missing its closing brace`,
          `Unicode property \\${ch}{…} का closing brace गायब है`,
        );
      }
      const prop = this.pattern.slice(this.pos + 1, close);
      this.pos = close + 1;
      return {
        say: this.hi
          ? ch === 'p'
            ? `Unicode property "${prop}" वाला एक character`
            : `Unicode property "${prop}" के बिना एक character`
          : ch === 'p'
            ? `a character with the Unicode property "${prop}"`
            : `a character without the Unicode property "${prop}"`,
        branchStarts: ['\\'],
      };
    }
    if (ch === 'x' || ch === 'u') {
      const braced = ch === 'u' && this.peek() === '{';
      const hex = braced
        ? /^\{([0-9a-fA-F]+)\}/.exec(this.pattern.slice(this.pos))
        : new RegExp(`^[0-9a-fA-F]{${ch === 'x' ? 2 : 4}}`).exec(
            this.pattern.slice(this.pos),
          );
      if (hex) {
        this.pos += hex[0].length;
        const code = parseInt(braced ? hex[1] : hex[0], 16);
        const printable =
          code >= 32 && code < 127 ? ` ("${String.fromCharCode(code)}")` : '';
        return {
          say: this.hi
            ? `character code ${code}${printable}`
            : `the character with code ${code}${printable}`,
          branchStarts: ['\\'],
        };
      }
      // Not a valid hex escape: fall through as an escaped letter.
      this.pos = start + 2;
    }
    const known = ESCAPE_SAY[ch];
    if (known) {
      return {
        say: this.hi ? known[1] : known[0],
        branchStarts: ['\\'],
      };
    }
    if (/[A-Za-z]/.test(ch)) {
      return {
        say: this.hi
          ? `escape \\${ch} (इस flavor में खास मतलब नहीं, शायद literal "${ch}")`
          : `the escape \\${ch} (no special meaning in this flavor, likely a literal "${ch}")`,
        branchStarts: [ch],
      };
    }
    return {
      say: this.hi
        ? `literal ${charName(ch, this.lang)} (escaped \\${ch})`
        : `a literal ${charName(ch, this.lang).replace(/^an? /, '')} (escaped \\${ch})`,
      branchStarts: [ch],
    };
  }

  private parseClass(): Node {
    // Unicode-set operations ([[a-z]&&[^e]]) are not unpacked:
    // refuse with the reason rather than misread the class.
    const ahead = this.pattern.slice(this.pos, this.pos + 200);
    if (/^\[[^\]]*&&/.test(ahead)) {
      this.fail(
        'this character class uses Unicode set operations (&&), which I do not unpack yet',
        'इस character class में Unicode set operations (&&) हैं, जिन्हें मैं अभी नहीं खोलता',
      );
    }
    this.pos++; // [
    let negated = false;
    if (this.peek() === '^') {
      negated = true;
      this.pos++;
    }
    const pieces: string[] = [];
    let first = true;
    const readClassChar = (): { say: string; raw: string } => {
      const ch = this.peek();
      if (ch === '\\') {
        const node = this.parseEscape();
        return { say: node.say, raw: '' };
      }
      this.pos++;
      return { say: charName(ch, this.lang), raw: ch };
    };
    while (true) {
      const ch = this.peek();
      if (ch === '') {
        this.fail(
          'a character class [ … is never closed',
          'एक character class [ … बंद ही नहीं हुआ',
        );
      }
      if (ch === ']' && !first) {
        this.pos++;
        break;
      }
      first = false;
      // POSIX class [:alpha:] inside the brackets.
      if (ch === '[' && this.pattern[this.pos + 1] === ':') {
        const close = this.pattern.indexOf(':]', this.pos + 2);
        if (close !== -1) {
          const name = this.pattern.slice(this.pos + 2, close);
          this.pos = close + 2;
          pieces.push(
            this.hi ? `POSIX class ${name}` : `the POSIX class ${name}`,
          );
          continue;
        }
      }
      const lo = readClassChar();
      if (
        this.peek() === '-' &&
        this.pattern[this.pos + 1] !== ']' &&
        this.pattern[this.pos + 1] !== ''
      ) {
        this.pos++; // -
        const hiChar = readClassChar();
        if (lo.raw && hiChar.raw && lo.raw > hiChar.raw) {
          this.fail(
            `the range ${lo.raw}-${hiChar.raw} in a character class runs backwards`,
            `character class में range ${lo.raw}-${hiChar.raw} उल्टा चलता है`,
          );
        }
        pieces.push(
          this.hi
            ? `${lo.say} से ${hiChar.say} तक`
            : `${lo.say} through ${hiChar.say}`,
        );
      } else {
        pieces.push(lo.say);
      }
    }
    if (pieces.length === 0) {
      this.fail(
        'an empty character class [] matches nothing and is likely a mistake',
        'खाली character class [] कुछ match नहीं करता, शायद गलती है',
      );
    }
    const list = pieces.join(this.hi ? ', ' : ', ');
    return {
      say: negated
        ? this.hi
          ? `इनमें से कोई नहीं: ${list} (negated character class)`
          : `any character except: ${list} (negated character class)`
        : this.hi
          ? `इनमें से एक character: ${list} (character class)`
          : `one character from: ${list} (character class)`,
      branchStarts: ['['],
    };
  }

  private parseGroup(): Node {
    this.pos++; // (
    let kind: 'capturing' | 'nonCapturing' | 'named' | 'lookahead' |
      'negativeLookahead' | 'lookbehind' | 'negativeLookbehind' |
      'atomic' | 'comment' | 'inlineFlags' | 'conditional' = 'capturing';
    let name = '';
    let inlineFlags = '';
    if (this.peek() === '?') {
      const rest = this.pattern.slice(this.pos);
      const named = /^\?<([A-Za-z_$][\w$]*)>/.exec(rest);
      const pyNamed = /^\?P<([A-Za-z_]\w*)>/.exec(rest);
      const pyRef = /^\?P=([A-Za-z_]\w*)\)/.exec(rest);
      const flagsGroup = /^\?([a-zA-Z-]*)([:)])/.exec(rest);
      if (rest.startsWith('?:')) {
        kind = 'nonCapturing';
        this.pos += 2;
      } else if (rest.startsWith('?=')) {
        kind = 'lookahead';
        this.pos += 2;
      } else if (rest.startsWith('?!')) {
        kind = 'negativeLookahead';
        this.pos += 2;
      } else if (rest.startsWith('?<=')) {
        kind = 'lookbehind';
        this.pos += 3;
      } else if (rest.startsWith('?<!')) {
        kind = 'negativeLookbehind';
        this.pos += 3;
      } else if (rest.startsWith('?>')) {
        kind = 'atomic';
        this.pos += 2;
      } else if (rest.startsWith('?#')) {
        kind = 'comment';
        const close = this.pattern.indexOf(')', this.pos);
        if (close === -1) {
          this.fail(
            'a regex comment (?#… is never closed',
            'regex comment (?#… बंद ही नहीं हुआ',
          );
        }
        const text = this.pattern.slice(this.pos + 2, close);
        this.pos = close + 1;
        return {
          say: this.hi
            ? `एक comment "${text}" (match पर कोई असर नहीं)`
            : `a comment "${text}" (does not affect matching)`,
          branchStarts: ['('],
        };
      } else if (named || pyNamed) {
        kind = 'named';
        name = (named ?? pyNamed)![1];
        this.pos += (named ?? pyNamed)![0].length;
      } else if (pyRef) {
        this.pos += pyRef[0].length;
        return {
          say: this.hi
            ? `group "${pyRef[1]}" ने जो match किया वही फिर से (backreference)`
            : `the same text the group "${pyRef[1]}" matched (backreference)`,
          branchStarts: ['\\'],
        };
      } else if (/^\?\(/.test(rest)) {
        kind = 'conditional';
        // Consume to the matching close, counting nesting.
        let depth = 0;
        let i = this.pos - 1;
        while (i < this.pattern.length) {
          if (this.pattern[i] === '\\') { i += 2; continue; }
          if (this.pattern[i] === '(') { depth++; }
          if (this.pattern[i] === ')') {
            depth--;
            if (depth === 0) { break; }
          }
          i++;
        }
        if (depth !== 0) {
          this.fail(
            'a conditional group (?(…)…) is never closed',
            'conditional group (?(…)…) बंद ही नहीं हुआ',
          );
        }
        this.pos = i + 1;
        return {
          say: this.hi
            ? 'एक conditional group (पहले का group match हुआ या नहीं, इस पर निर्भर) — इसकी बारीकी मैं नहीं खोल रहा'
            : 'a conditional group (depends on whether an earlier group matched) — I am not unpacking its details',
          branchStarts: ['('],
        };
      } else if (
        flagsGroup &&
        /^[aiLmsux]+(?:-[aiLmsux]+)?$/.test(flagsGroup[1])
      ) {
        kind = flagsGroup[2] === ')' ? 'inlineFlags' : 'nonCapturing';
        inlineFlags = flagsGroup[1];
        this.pos += flagsGroup[0].length;
        if (kind === 'inlineFlags') {
          return {
            say: this.hi
              ? `यहाँ से आगे के लिए flags ${inlineFlags} (inline flags)`
              : `flags ${inlineFlags} switched on from here (inline flags)`,
            branchStarts: ['('],
          };
        }
      } else {
        const bad = rest.slice(0, 3);
        this.fail(
          `the group opener "(${bad}" is not a group kind I recognise`,
          `group opener "(${bad}" ऐसा group नहीं है जो मैं पहचानता हूँ`,
        );
      }
    }
    let groupNumber = 0;
    if (kind === 'capturing' || kind === 'named') {
      groupNumber = ++this.groupCount;
      if (name) {
        this.groupNames.set(name, groupNumber);
      }
    }
    const inner = this.parseAlternation(true);
    if (this.peek() !== ')') {
      this.fail(
        'a group ( … is never closed',
        'एक group ( … बंद ही नहीं हुआ',
      );
    }
    this.pos++; // )
    const innerSay = inner.map((n) => n.say).join('');
    const containsQuantifier = inner.some(
      (n) => n.quantified || n.containsQuantifier,
    );
    const branchStarts = inner[0]?.branchStarts;
    const label = (() => {
      switch (kind) {
        case 'capturing':
          return this.hi
            ? `capturing group ${groupNumber}: ${innerSay}`
            : `capturing group ${groupNumber}: ${innerSay}`;
        case 'named':
          return this.hi
            ? `named group "${name}" (group ${groupNumber}): ${innerSay}`
            : `named group "${name}" (group ${groupNumber}): ${innerSay}`;
        case 'nonCapturing':
          return inlineFlags
            ? this.hi
              ? `flags ${inlineFlags} वाला group: ${innerSay}`
              : `a group with flags ${inlineFlags}: ${innerSay}`
            : this.hi
              ? `non-capturing group: ${innerSay}`
              : `a non-capturing group: ${innerSay}`;
        case 'lookahead':
          return this.hi
            ? `आगे देखो (lookahead): इसके ठीक बाद ${innerSay} होना चाहिए, पर वह match में शामिल नहीं होता`
            : `lookahead: what follows must be ${innerSay}, but that part is not included in the match`;
        case 'negativeLookahead':
          return this.hi
            ? `negative lookahead: इसके ठीक बाद ${innerSay} नहीं होना चाहिए`
            : `negative lookahead: what follows must not be ${innerSay}`;
        case 'lookbehind':
          return this.hi
            ? `पीछे देखो (lookbehind): इससे ठीक पहले ${innerSay} होना चाहिए, पर वह match में शामिल नहीं होता`
            : `lookbehind: what comes just before must be ${innerSay}, but that part is not included in the match`;
        case 'negativeLookbehind':
          return this.hi
            ? `negative lookbehind: इससे ठीक पहले ${innerSay} नहीं होना चाहिए`
            : `negative lookbehind: what comes just before must not be ${innerSay}`;
        case 'atomic':
          return this.hi
            ? `atomic group: ${innerSay} (एक बार match हुआ तो backtrack नहीं)`
            : `an atomic group: ${innerSay} (once matched, never backtracks)`;
        default:
          return innerSay;
      }
    })();
    return { say: label, containsQuantifier, branchStarts };
  }
}

function parsePattern(pattern: string, lang: RegexLanguage): ParseResult {
  if (pattern.length === 0) {
    return {
      ok: false,
      reason:
        lang === 'hi'
          ? 'pattern खाली है'
          : 'the pattern is empty',
    };
  }
  if (pattern.length > MAX_REGEX_PATTERN) {
    return {
      ok: false,
      reason:
        lang === 'hi'
          ? `pattern ${pattern.length} characters लंबा है, मेरी सीमा ${MAX_REGEX_PATTERN} है — इतना लंबा pattern मैं आधा-अधूरा नहीं पढ़ूँगा`
          : `the pattern is ${pattern.length} characters, over my ${MAX_REGEX_PATTERN} limit — I will not half-read a pattern that long`,
    };
  }
  const parser = new Parser(pattern, lang);
  try {
    const branches = parser.parse();
    // Risk scan for the tester: a quantified piece whose inside
    // already quantifies, or a quantified alternation with branches
    // that can start the same way, can backtrack catastrophically.
    const risky = findRisky(pattern, branches, lang);
    return {
      ok: true,
      parts: branches.map((b) => b.say),
      groupCount: parser.groupCount,
      risky,
    };
  } catch (err) {
    if (err instanceof RegexParseError) {
      return { ok: false, reason: err.message };
    }
    throw err;
  }
}

/**
 * The catastrophic-backtracking guard, on the parsed shape plus a
 * source scan for the quantified-group form (the parser flattens
 * sequences, so the source scan is what reliably sees "(a+)+").
 */
function findRisky(
  pattern: string,
  branches: Node[],
  lang: RegexLanguage,
): string | undefined {
  const hi = lang === 'hi';
  // Quantified group whose body contains a quantifier: (a+)+, (.*)*,
  // ([a-z]+)*, (a|b+)+ … Scan groups with nesting and escapes.
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] === '\\') { i++; continue; }
    if (pattern[i] === '[') {
      i++;
      while (i < pattern.length && pattern[i] !== ']') {
        if (pattern[i] === '\\') { i++; }
        i++;
      }
      continue;
    }
    if (pattern[i] !== '(') { continue; }
    let depth = 1;
    let j = i + 1;
    let bodyHasQuantifier = false;
    let bodyHasAlternation = false;
    const branchFirsts: string[] = [];
    let atBranchStart = true;
    while (j < pattern.length && depth > 0) {
      const ch = pattern[j];
      if (ch === '\\') {
        if (atBranchStart && depth === 1) {
          branchFirsts.push('\\' + (pattern[j + 1] ?? ''));
          atBranchStart = false;
        }
        j += 2;
        continue;
      }
      if (ch === '[') {
        if (atBranchStart && depth === 1) {
          branchFirsts.push('[');
          atBranchStart = false;
        }
        j++;
        while (j < pattern.length && pattern[j] !== ']') {
          if (pattern[j] === '\\') { j++; }
          j++;
        }
        j++;
        continue;
      }
      if (ch === '(') { depth++; }
      if (ch === ')') { depth--; }
      if (depth === 1) {
        if (ch === '*' || ch === '+' || ch === '{') {
          bodyHasQuantifier = true;
        }
        if (ch === '|') {
          bodyHasAlternation = true;
          atBranchStart = true;
        } else if (atBranchStart && ch !== '(' && !pattern.startsWith('?', j)) {
          branchFirsts.push(ch);
          atBranchStart = false;
        }
      }
      j++;
    }
    const after = pattern[j] ?? '';
    const groupQuantified =
      after === '*' || after === '+' ||
      (after === '{' && /^\{\d+(?:,\d*)?\}/.test(pattern.slice(j)));
    if (!groupQuantified) {
      continue;
    }
    if (bodyHasQuantifier) {
      return hi
        ? 'इसमें nested quantifier है — quantified group के अंदर भी quantifier — जो backtracking में बहुत देर तक अटक सकता है'
        : 'it has a nested quantifier — a quantified group that itself contains a quantifier — which can hang in backtracking';
    }
    if (bodyHasAlternation) {
      const seen = new Set<string>();
      for (const first of branchFirsts) {
        if (first && seen.has(first)) {
          return hi
            ? 'इसमें quantified alternation है जिसकी branches एक ही तरह शुरू हो सकती हैं, जो backtracking में अटक सकता है'
            : 'it has a quantified alternation whose branches can start the same way, which can hang in backtracking';
        }
        seen.add(first);
      }
    }
  }
  void branches;
  return undefined;
}

/* ------------------------------------------------------------------ */
/* Spoken explanation                                                  */
/* ------------------------------------------------------------------ */

function validateFlags(
  flags: string,
  lang: RegexLanguage,
): string | undefined {
  const seen = new Set<string>();
  for (const flag of flags) {
    if (!'dgimsuvyx'.includes(flag)) {
      return lang === 'hi'
        ? `flag "${flag}" ऐसा flag नहीं है जो मैं पहचानता हूँ`
        : `the flag "${flag}" is not a flag I recognise`;
    }
    if (seen.has(flag)) {
      return lang === 'hi'
        ? `flag "${flag}" दो बार आया है`
        : `the flag "${flag}" appears twice`;
    }
    seen.add(flag);
  }
  if (seen.has('u') && seen.has('v')) {
    return lang === 'hi'
      ? 'flags u और v एक साथ नहीं चल सकते'
      : 'the flags u and v cannot be combined';
  }
  return undefined;
}

const FLAG_SAY: Record<string, [string, string]> = {
  g: ['g, global: find every match, not just the first', 'g, global: पहला ही नहीं, हर match ढूँढो'],
  i: ['i, case-insensitive: upper and lower case match each other', 'i, case-insensitive: बड़े और छोटे अक्षर एक जैसे match होते हैं'],
  m: ['m, multiline: ^ and $ match at every line start and end', 'm, multiline: ^ और $ हर line की शुरुआत और अंत पर match होते हैं'],
  s: ['s, dotAll: the dot also matches newlines', 's, dotAll: dot newline को भी match करता है'],
  u: ['u, unicode: full Unicode matching', 'u, unicode: पूरा Unicode matching'],
  v: ['v, unicode sets: Unicode matching with set operations in classes', 'v, unicode sets: classes में set operations के साथ Unicode matching'],
  y: ['y, sticky: match only exactly at the current position', 'y, sticky: सिर्फ ठीक current position पर match'],
  d: ['d, indices: report where each group matched', 'd, indices: हर group कहाँ match हुआ यह भी बताओ'],
  x: ['x, verbose: whitespace and comments in the pattern are ignored', 'x, verbose: pattern में whitespace और comments ignore होते हैं'],
};

export function explainRegex(
  found: FoundRegex,
  lang: RegexLanguage = 'en',
): string {
  const hi = lang === 'hi';
  const flagProblem = validateFlags(found.flags, lang);
  const parsed = flagProblem
    ? { ok: false as const, reason: flagProblem }
    : parsePattern(found.pattern, lang);
  const shown =
    found.pattern.length > 80
      ? `${found.pattern.slice(0, 80)}…`
      : found.pattern;
  if (!parsed.ok) {
    return hi
      ? `यह regex ठीक नहीं लगता: ${parsed.reason}। Pattern था: ${shown}। मैंने कुछ नहीं चलाया।`
      : `That regex does not look valid: ${parsed.reason}. The pattern was: ${shown}. I did not run anything.`;
  }
  const sourceSay = hi
    ? {
        literal: 'regex literal',
        rawString: 'raw string में रखा pattern',
        regExpCall: 'RegExp call में रखा pattern',
        string: 'string में रखा pattern',
        selection: 'चुना हुआ pattern',
        dictated: 'बोला गया pattern',
      }[found.source]
    : {
        literal: 'regex literal',
        rawString: 'pattern in a raw string',
        regExpCall: 'pattern in a RegExp call',
        string: 'pattern in a string',
        selection: 'selected pattern',
        dictated: 'dictated pattern',
      }[found.source];
  const parts = parsed.parts;
  const capped =
    parts.length > MAX_PARTS
      ? hi
        ? ` और आगे ${parts.length - MAX_PARTS} हिस्से और हैं, पूरे नहीं पढ़ रहा।`
        : ` And ${parts.length - MAX_PARTS} more parts follow, which I am not reading in full.`
      : '';
  let body = parts.slice(0, MAX_PARTS).join(hi ? '। फिर ' : '. Then ');
  // A 500-character pattern can expand to minutes of speech; cap the
  // spoken breakdown and say plainly that it was cut.
  let cutNote = '';
  if (body.length > 1400) {
    const window = body.slice(0, 1400);
    const cut = Math.max(window.lastIndexOf(', then '), window.lastIndexOf(', फिर '));
    body = window.slice(0, cut > 700 ? cut : 1400);
    cutNote = hi
      ? ' आगे के हिस्से बहुत लंबे हैं, पूरे नहीं पढ़ रहा।'
      : ' The remaining parts are too long to read in full.';
  }
  let flagsSay = '';
  if (found.flags) {
    const described = [...found.flags].map(
      (f) => (FLAG_SAY[f] ? (hi ? FLAG_SAY[f][1] : FLAG_SAY[f][0]) : f),
    );
    flagsSay = hi
      ? ` Flags: ${described.join('; ')}।`
      : ` Flags: ${described.join('; ')}.`;
  }
  const groupsSay =
    parsed.groupCount > 0
      ? hi
        ? ` कुल ${parsed.groupCount} capturing group${parsed.groupCount === 1 ? '' : 's'}।`
        : ` ${parsed.groupCount} capturing group${parsed.groupCount === 1 ? '' : 's'} in total.`
      : '';
  return hi
    ? `${sourceSay}: ${shown}${found.flags ? `, flags ${found.flags}` : ''}। यह match करता है: ${body}।${capped}${cutNote}${flagsSay}${groupsSay}`
    : `The ${sourceSay} ${shown}${found.flags ? ` with flags ${found.flags}` : ''}. It matches: ${body}.${capped}${cutNote}${flagsSay}${groupsSay}`;
}

export function formatNoRegex(lang: RegexLanguage = 'en'): string {
  return lang === 'hi'
    ? 'इस line पर cursor के पास कोई regex नहीं मिला — न /literal/, न r"..." string, न RegExp call। Regex select करके फिर कहो, या pattern बोलकर कहो: explain regex, फिर pattern।'
    : 'I found no regex near the cursor on this line — no /literal/, no r"..." string, no RegExp call. Select the regex and ask again, or dictate it: say explain regex, then the pattern.';
}

export function formatRegexNoEditor(lang: RegexLanguage = 'en'): string {
  return lang === 'hi'
    ? 'कोई file खुली नहीं है, इसलिए cursor के पास का regex नहीं पढ़ सकता। Pattern बोलकर भी कह सकते हो: explain regex, फिर pattern।'
    : 'No file is open, so I cannot read a regex near the cursor. You can dictate one instead: say explain regex, then the pattern.';
}

/* ------------------------------------------------------------------ */
/* Safe testing                                                        */
/* ------------------------------------------------------------------ */

/**
 * Test a pattern against a short sample with the JavaScript engine,
 * refusing up front anything that could hang it. There is no way to
 * interrupt a synchronous RegExp, so the guard is refusal, not a
 * timeout — and the refusal says so.
 */
export function testRegex(
  found: FoundRegex,
  sample: string,
  lang: RegexLanguage = 'en',
): string {
  const hi = lang === 'hi';
  if (sample.length > MAX_REGEX_SAMPLE) {
    return hi
      ? `sample ${sample.length} characters लंबा है, मेरी सीमा ${MAX_REGEX_SAMPLE} है। छोटा sample दो; मैंने कुछ नहीं चलाया।`
      : `That sample is ${sample.length} characters, over my ${MAX_REGEX_SAMPLE} limit. Give me a shorter sample; I did not run anything.`;
  }
  const flagProblem = validateFlags(found.flags, lang);
  const parsed = flagProblem
    ? { ok: false as const, reason: flagProblem }
    : parsePattern(found.pattern, lang);
  if (!parsed.ok) {
    return hi
      ? `यह regex ठीक नहीं लगता: ${parsed.reason}। मैंने कुछ नहीं चलाया।`
      : `That regex does not look valid: ${parsed.reason}. I did not run anything.`;
  }
  if (parsed.risky) {
    return hi
      ? `मैं यह regex test नहीं करूँगा: ${parsed.risky}। चलता हुआ regex बीच में रोका नहीं जा सकता, इसलिए मैं पहले ही मना करता हूँ। समझाना फिर भी कर सकता हूँ: explain this regex कहो।`
      : `I will not test that regex: ${parsed.risky}. A running regex cannot be interrupted, so I refuse before starting rather than risk a hang. I can still explain it: say explain this regex.`;
  }
  // Exact Python-to-JS translations only; anything else Python-only
  // is refused for testing (explaining still works).
  const pattern = found.pattern
    .replace(/\(\?P<([A-Za-z_]\w*)>/g, '(?<$1>')
    .replace(/\(\?P=([A-Za-z_]\w*)\)/g, '\\k<$1>');
  const pythonOnly =
    /\(\?[aiLmsux]+\)|\(\?>|\\[AzZG]|\(\?\(|\(\?#/.test(pattern);
  if (pythonOnly) {
    return hi
      ? 'इस pattern में Python-खास syntax है जिसे JavaScript engine ठीक-ठाक नहीं चला सकता, इसलिए test नहीं कर रहा। समझाना फिर भी कर सकता हूँ।'
      : 'That pattern uses Python-specific syntax the JavaScript engine cannot run faithfully, so I will not test it. I can still explain it.';
  }
  const flags = [...found.flags].filter((f) => JS_FLAGS.includes(f)).join('');
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, flags.replace(/[gy]/g, ''));
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return hi
      ? `JavaScript engine ने यह regex ठुकरा दिया: ${detail}। मैंने कुछ नहीं चलाया।`
      : `The JavaScript engine rejected that regex: ${detail}. I did not run it.`;
  }
  const match = regex.exec(sample);
  const shownSample =
    sample.length > 60 ? `${sample.slice(0, 60)}…` : sample;
  if (!match) {
    return hi
      ? `कोई match नहीं: pattern "${shownSample}" में कहीं match नहीं हुआ।`
      : `No match: the pattern does not match anywhere in "${shownSample}".`;
  }
  const groups: string[] = [];
  for (let i = 1; i < match.length; i++) {
    groups.push(
      match[i] === undefined
        ? hi ? `group ${i} खाली` : `group ${i} empty`
        : hi ? `group ${i} "${match[i]}"` : `group ${i} "${match[i]}"`,
    );
  }
  if (match.groups) {
    for (const [name, value] of Object.entries(match.groups)) {
      if (value !== undefined) {
        groups.push(
          hi ? `named group "${name}" "${value}"` : `named group "${name}" "${value}"`,
        );
      }
    }
  }
  const emptyNote =
    match[0].length === 0
      ? hi
        ? ' यह खाली match है, कोई character नहीं खाया।'
        : ' That is an empty match; it consumed no characters.'
      : '';
  const groupsSay = groups.length > 0 ? ` ${groups.join(', ')}.` : '';
  return hi
    ? `Match हुआ: "${match[0]}", position ${match.index + 1} पर, "${shownSample}" में।${emptyNote}${groupsSay}`
    : `Match: "${match[0]}" at position ${match.index + 1} in "${shownSample}".${emptyNote}${groupsSay}`;
}
