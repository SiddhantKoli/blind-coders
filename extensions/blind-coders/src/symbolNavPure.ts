/**
 * Pure symbol-navigation helpers — no VS Code dependency.
 *
 * Voice navigation by symbol: list the functions / classes in a file,
 * jump to a named function ("go to function fetch user" must find
 * `fetchUser`), and step to the next / previous function from the
 * cursor. The VS Code wiring (document-symbol provider, cursor moves)
 * lives in symbolHandlers.ts; everything here is plain data in, plain
 * data / speakable strings out, so it is unit-testable with node.
 *
 * When a language has no symbol provider the handlers fall back to
 * scanSymbolsFromLines, a deliberately small regex scan of common
 * declaration shapes — enough to navigate, never presented as a parse.
 */

/** One navigable symbol. Lines are 1-based, as spoken. */
export interface NavSymbol {
  name: string;
  /** Spoken kind: 'function', 'method', 'class', 'interface', … */
  kindLabel: string;
  line: number;
  /** Enclosing symbol name (a method's class), when known. */
  container?: string;
}

/** Kinds the user means by "function": methods and constructors count. */
export const FUNCTION_KINDS = new Set(['function', 'method', 'constructor']);

/** Kinds the user means by "class": close type declarations count too. */
export const CLASS_KINDS = new Set([
  'class',
  'interface',
  'enum',
  'struct',
  'namespace',
  'module',
]);

export type SymbolGroup = 'function' | 'class';

/** Symbols of one group, in file order (line, then name). */
export function symbolsInGroup(
  symbols: NavSymbol[],
  group: SymbolGroup,
): NavSymbol[] {
  const kinds = group === 'function' ? FUNCTION_KINDS : CLASS_KINDS;
  return symbols
    .filter((s) => kinds.has(s.kindLabel))
    .sort((a, b) => a.line - b.line || a.name.localeCompare(b.name));
}

/**
 * Normalise a name for spoken matching: lower-case, and drop every
 * separator a transcript might insert or omit. "fetch user",
 * "fetch_user", "fetch-user" and `fetchUser` all become "fetchuser".
 */
export function normalizeSpokenName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Score how well a spoken query matches a symbol name.
 * 100 exact (after normalisation), 80 prefix, 60 substring,
 * 40 every spoken word appears in the name, else -1.
 */
export function scoreSymbolMatch(query: string, name: string): number {
  return scorePreparedSymbolMatch(prepareSymbolQuery(query), name);
}

interface PreparedSymbolQuery {
  q: string;
  words: string[];
}

function prepareSymbolQuery(query: string): PreparedSymbolQuery {
  return {
    q: normalizeSpokenName(query),
    words: query
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean),
  };
}

function scorePreparedSymbolMatch(
  prepared: PreparedSymbolQuery,
  name: string,
): number {
  const { q, words } = prepared;
  const n = normalizeSpokenName(name);
  if (!q || !n) {
    return -1;
  }
  if (n === q) {
    return 100;
  }
  if (n.startsWith(q)) {
    return 80;
  }
  if (n.includes(q)) {
    return 60;
  }
  if (words.length > 1 && words.every((w) => n.includes(w))) {
    return 40;
  }
  return -1;
}

/**
 * Ranked matches for a spoken name, best first; ties keep file order.
 * When `group` is given only that group is considered, so
 * "go to function user" never lands on the `User` class.
 */
export function findSymbolMatches(
  symbols: NavSymbol[],
  query: string,
  group?: SymbolGroup,
): NavSymbol[] {
  const pool = group ? symbolsInGroup(symbols, group) : symbols;
  const prepared = prepareSymbolQuery(query);
  return pool
    .map((symbol, index) => ({
      symbol,
      index,
      score: scorePreparedSymbolMatch(prepared, symbol.name),
    }))
    .filter((x) => x.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score || a.symbol.line - b.symbol.line || a.index - b.index,
    )
    .map((x) => x.symbol);
}

/** How many symbols are spoken in one list before it is cut short. */
export const SYMBOL_LIST_LIMIT = 25;

/** "method login in class Auth, line 12" — container only when known. */
export function describeNavSymbol(symbol: NavSymbol): string {
  const where = symbol.container
    ? ` in ${symbol.container}`
    : '';
  return `${symbol.kindLabel} ${symbol.name}${where}, line ${symbol.line}`;
}

/**
 * Speakable list for one group: "auth.js has 2 functions: function
 * login, line 1; function logout, line 9. Say go to function, then a
 * name, to jump to it." An empty group says so plainly.
 */
export function formatSymbolList(
  symbols: NavSymbol[],
  group: SymbolGroup,
  fileName: string,
): string {
  const listed = symbolsInGroup(symbols, group);
  const noun = group === 'function' ? 'function' : 'class';
  const plural = group === 'function' ? 'functions' : 'classes';
  if (listed.length === 0) {
    return `No ${plural} found in ${fileName}.`;
  }
  const shown = listed.slice(0, SYMBOL_LIST_LIMIT);
  const body = shown.map(describeNavSymbol).join('; ');
  const extra =
    listed.length > SYMBOL_LIST_LIMIT
      ? ` And ${listed.length - SYMBOL_LIST_LIMIT} more.`
      : '';
  const count =
    listed.length === 1 ? `1 ${noun}` : `${listed.length} ${plural}`;
  return (
    `${fileName} has ${count}: ${body}.${extra} ` +
    `Say go to ${noun}, then a name, to jump to it.`
  );
}

export interface SymbolStep {
  symbol: NavSymbol;
  /** 1-based position within the group. */
  position: number;
  total: number;
}

/**
 * The next function after the cursor. A cursor before the first
 * function steps onto it; a cursor on or inside a function steps to
 * the following one. Returns undefined at (or past) the last one.
 */
export function nextSymbolAfter(
  symbols: NavSymbol[],
  group: SymbolGroup,
  cursorLine: number,
): SymbolStep | undefined {
  const listed = symbolsInGroup(symbols, group);
  const index = listed.findIndex((s) => s.line > cursorLine);
  if (index === -1) {
    return undefined;
  }
  return { symbol: listed[index], position: index + 1, total: listed.length };
}

/**
 * The previous function before the cursor: the last one starting
 * above the cursor line. A cursor inside a function steps to that
 * function's own start first when it starts above the cursor, which
 * is the "take me to the top of this function" move. Undefined when
 * nothing starts above the cursor.
 */
export function prevSymbolBefore(
  symbols: NavSymbol[],
  group: SymbolGroup,
  cursorLine: number,
): SymbolStep | undefined {
  const listed = symbolsInGroup(symbols, group);
  for (let i = listed.length - 1; i >= 0; i--) {
    if (listed[i].line < cursorLine) {
      return { symbol: listed[i], position: i + 1, total: listed.length };
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Fallback scan (no symbol provider for the language)
// ---------------------------------------------------------------------------

interface ScanPattern {
  kindLabel: string;
  pattern: RegExp;
}

const SCAN_PATTERNS: ScanPattern[] = [
  // JS/TS: function foo(, async function, export default function
  { kindLabel: 'function', pattern: /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/ },
  // JS/TS arrow / function expression assigned to a name
  { kindLabel: 'function', pattern: /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/ },
  { kindLabel: 'function', pattern: /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?function\b/ },
  // class / interface / enum / struct (JS/TS/Java/C#/Rust/Go-ish)
  { kindLabel: 'class', pattern: /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:public\s+|private\s+|protected\s+)?class\s+([A-Za-z_$][\w$]*)\b/ },
  { kindLabel: 'interface', pattern: /^\s*(?:export\s+)?(?:public\s+)?interface\s+([A-Za-z_$][\w$]*)\b/ },
  { kindLabel: 'enum', pattern: /^\s*(?:export\s+)?(?:const\s+)?(?:public\s+)?enum\s+([A-Za-z_$][\w$]*)\b/ },
  { kindLabel: 'struct', pattern: /^\s*(?:pub\s+)?struct\s+([A-Za-z_]\w*)\b/ },
  // Python: def / async def / class
  { kindLabel: 'function', pattern: /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/ },
  // Go: func Name( / func (r Receiver) Name(
  { kindLabel: 'function', pattern: /^func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(/ },
  // Rust: fn name( / pub fn / async fn
  { kindLabel: 'function', pattern: /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)\s*[(<]/ },
  // Indented method shape: "  login(user) {" / "  async login(user) {"
  // Keywords that look like calls are excluded in the scan below.
  { kindLabel: 'method', pattern: /^\s+(?:(?:public|private|protected|static|async|override|readonly)\s+)*([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::[^{]+)?\{\s*$/ },
];

const METHOD_KEYWORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'function',
  'else', 'do', 'with', 'typeof', 'new', 'await', 'yield',
]);

/**
 * Scan source lines for declarations. One entry per declaration line;
 * duplicate names at different lines are kept (overloads, same-named
 * methods in different classes) because navigation must reach each.
 */
/**
 * Which SCAN_PATTERNS (by index) a line starting with each keyword
 * can possibly match, in pattern order. Dispatching on the first
 * word means a `const x = compute()` line tries two regexes instead
 * of eleven; a non-keyword line can only be the indented method
 * shape (pattern 10).
 */
const SCAN_DISPATCH: Record<string, number[]> = {
  export: [0, 1, 2, 3, 4, 5],
  default: [0, 3],
  async: [0, 7, 9, 10],
  function: [0],
  const: [1, 2, 5],
  let: [1, 2],
  var: [1, 2],
  class: [3],
  interface: [4],
  enum: [5],
  struct: [6],
  abstract: [3],
  public: [3, 4, 10],
  private: [3, 10],
  protected: [3, 10],
  static: [10],
  override: [10],
  readonly: [10],
  pub: [6, 9],
  def: [7],
  func: [8],
  fn: [9],
};

export function scanSymbolsFromLines(lines: string[]): NavSymbol[] {
  const out: NavSymbol[] = [];
  for (let i = 0; i < lines.length; i++) {
    // Quick reject: declaration patterns start with a keyword above;
    // the one exception is the indented method shape
    // ("  login(user) {"), which must contain '(' and end with '{'.
    // Most lines in a file are neither, and skip all eleven regexes.
    const line = lines[i];
    let start = 0;
    while (start < line.length && (line[start] === ' ' || line[start] === '\t')) {
      start++;
    }
    let end = start;
    while (end < line.length) {
      const c = line.charCodeAt(end);
      if (!((c >= 65 && c <= 90) || (c >= 97 && c <= 122))) {
        break;
      }
      end++;
    }
    const starter = line.slice(start, end);
    // Own-key only: a method named "constructor" must not resolve
    // through Object.prototype.
    let patternIndexes = Object.prototype.hasOwnProperty.call(
      SCAN_DISPATCH,
      starter,
    )
      ? SCAN_DISPATCH[starter]
      : undefined;
    if (!patternIndexes) {
      const trimmedEnd = line.trimEnd();
      if (
        start === 0 ||
        !trimmedEnd.endsWith('{') ||
        !line.includes('(')
      ) {
        continue;
      }
      patternIndexes = [10];
    }
    for (const patternIndex of patternIndexes) {
      const { kindLabel, pattern } = SCAN_PATTERNS[patternIndex];
      const match = lines[i].match(pattern);
      if (!match) {
        continue;
      }
      const name = match[1];
      if (kindLabel === 'method' && METHOD_KEYWORDS.has(name)) {
        break;
      }
      out.push({ name, kindLabel, line: i + 1 });
      break;
    }
  }
  return out;
}
