/**
 * "Where am I" + spell/check character — pure TypeScript, no VS Code
 * dependency.
 *
 * A sighted user glances at the breadcrumb bar, the status bar and the
 * highlighted text to know where they are; a blind user has none of
 * that, so these helpers turn the same facts (file, enclosing
 * class/function, line, column, indent, problems, selection) into one
 * short spoken sentence, and spell words character by character with
 * case and punctuation named — the only way to check whether a
 * variable is `authToken`, `auth_token` or `authtoken` by ear.
 * commands.ts gathers the editor facts; everything spoken is built
 * here so it is unit-testable with plain node.
 */

/** One enclosing symbol, outermost first (class, then its method, …). */
export interface BreadcrumbSymbol {
  name: string;
  /** Spoken kind label, e.g. "class", "method", "function". */
  kindLabel: string;
  /** 0-based inclusive range the symbol spans. */
  startLine: number;
  startCharacter: number;
  endLine: number;
  endCharacter: number;
  children: BreadcrumbSymbol[];
}

/**
 * The chain of symbols enclosing a position, outermost first. Only
 * structural kinds count as a place you can be "in" — a variable or
 * property whose range happens to cover the cursor is not a breadcrumb,
 * and including it would announce nonsense like "in variable token".
 * Kind labels are matched, not VS Code's numeric kinds, so this stays
 * pure; commands.ts maps SymbolKind to these labels.
 */
const BREADCRUMB_KINDS = new Set([
  'module',
  'namespace',
  'package',
  'class',
  'interface',
  'struct',
  'enum',
  'function',
  'method',
  'constructor',
]);

function contains(
  symbol: BreadcrumbSymbol,
  line: number,
  character: number,
): boolean {
  const afterStart =
    line > symbol.startLine ||
    (line === symbol.startLine && character >= symbol.startCharacter);
  const beforeEnd =
    line < symbol.endLine ||
    (line === symbol.endLine && character <= symbol.endCharacter);
  return afterStart && beforeEnd;
}

export function enclosingSymbols(
  symbols: BreadcrumbSymbol[],
  line: number,
  character: number,
): BreadcrumbSymbol[] {
  for (const symbol of symbols) {
    if (!contains(symbol, line, character)) {
      continue;
    }
    const inner = enclosingSymbols(symbol.children, line, character);
    return BREADCRUMB_KINDS.has(symbol.kindLabel)
      ? [symbol, ...inner]
      : inner;
  }
  return [];
}

/**
 * Display path for speech: relative to the workspace folder when the
 * file is inside it ("src/auth.ts" — enough to tell two auth.ts files
 * apart without reading a whole home-directory path aloud), otherwise
 * just the file name. Untitled buffers keep their name as-is.
 */
export function displayPath(
  fileName: string,
  workspaceFolderPath?: string,
): string {
  const normalized = fileName.replace(/\\/g, '/');
  if (workspaceFolderPath) {
    const folder = workspaceFolderPath.replace(/\\/g, '/').replace(/\/+$/, '');
    if (normalized.startsWith(`${folder}/`)) {
      return normalized.slice(folder.length + 1);
    }
  }
  return normalized.split('/').pop() ?? normalized;
}

export interface IndentInfo {
  /** Leading whitespace characters on the line. */
  width: number;
  tabs: number;
  spaces: number;
  /** Whole indent levels, when a tab size is known. */
  levels?: number;
}

/**
 * Indent of one line. Levels are only claimed when the arithmetic is
 * exact (tabs, or spaces divisible by the tab size) — announcing
 * "level 2" for 6 spaces at tab size 4 would be a lie a blind user
 * cannot check, so inexact indents report the raw counts instead.
 */
export function indentOf(lineText: string, tabSize?: number): IndentInfo {
  const leading = /^[ \t]*/.exec(lineText)?.[0] ?? '';
  const tabs = [...leading].filter((c) => c === '\t').length;
  const spaces = leading.length - tabs;
  const info: IndentInfo = { width: leading.length, tabs, spaces };
  if (leading.length === 0) {
    info.levels = 0;
  } else if (tabs > 0 && spaces === 0) {
    info.levels = tabs;
  } else if (
    tabSize !== undefined &&
    tabSize > 0 &&
    tabs === 0 &&
    spaces % tabSize === 0
  ) {
    info.levels = spaces / tabSize;
  }
  return info;
}

function describeIndent(info: IndentInfo): string {
  if (info.width === 0) {
    return 'no indent';
  }
  if (info.levels !== undefined) {
    return `indent level ${info.levels}`;
  }
  const parts: string[] = [];
  if (info.tabs > 0) {
    parts.push(`${info.tabs} tab${info.tabs === 1 ? '' : 's'}`);
  }
  if (info.spaces > 0) {
    parts.push(`${info.spaces} space${info.spaces === 1 ? '' : 's'}`);
  }
  return `indented ${parts.join(' and ')}`;
}

export interface WhereAmIFacts {
  /** Display path (see displayPath). */
  file: string;
  /** 1-based cursor line and column. */
  line: number;
  column: number;
  totalLines: number;
  /** Enclosing symbols, outermost first; empty at top level. */
  breadcrumb: { name: string; kindLabel: string }[];
  indent: IndentInfo;
  /** Diagnostics in the whole file. */
  errors: number;
  warnings: number;
  /** Diagnostics touching the cursor line. */
  errorsOnLine: number;
  warningsOnLine: number;
  /** True when the buffer has unsaved changes. */
  dirty?: boolean;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/**
 * The spoken breadcrumb, most useful fact first: file, then where
 * inside it, then exact position, indent, and problems. Errors on the
 * cursor line are called out separately from the file totals, because
 * "3 errors in this file" and "this line has an error" lead to
 * different next actions.
 */
export function formatWhereAmI(facts: WhereAmIFacts): string {
  const where =
    facts.breadcrumb.length > 0
      ? `in ${facts.breadcrumb
          .map((s) => `${s.kindLabel} ${s.name}`)
          .join(', in ')}`
      : 'at the top level, not inside any function or class';
  const problems: string[] = [];
  if (facts.errorsOnLine > 0 || facts.warningsOnLine > 0) {
    const onLine: string[] = [];
    if (facts.errorsOnLine > 0) {
      onLine.push(plural(facts.errorsOnLine, 'error'));
    }
    if (facts.warningsOnLine > 0) {
      onLine.push(plural(facts.warningsOnLine, 'warning'));
    }
    problems.push(`This line has ${onLine.join(' and ')}.`);
  }
  if (facts.errors === 0 && facts.warnings === 0) {
    problems.push('No errors or warnings in this file.');
  } else {
    const totals: string[] = [];
    if (facts.errors > 0) {
      totals.push(plural(facts.errors, 'error'));
    }
    if (facts.warnings > 0) {
      totals.push(plural(facts.warnings, 'warning'));
    }
    problems.push(`${totals.join(' and ')} in this file.`);
  }
  return (
    `You are in ${facts.file}${facts.dirty ? ' (unsaved changes)' : ''}, ` +
    `${where}. Line ${facts.line} of ${facts.totalLines}, ` +
    `column ${facts.column}, ${describeIndent(facts.indent)}. ` +
    problems.join(' ')
  );
}

/** Spoken names for characters TTS would otherwise skip or mangle. */
const CHARACTER_NAMES: Record<string, string> = {
  ' ': 'space',
  '\t': 'tab',
  '\n': 'new line',
  '\r': 'carriage return',
  '_': 'underscore',
  '-': 'hyphen',
  '.': 'dot',
  ',': 'comma',
  ':': 'colon',
  ';': 'semicolon',
  '(': 'open paren',
  ')': 'close paren',
  '[': 'open bracket',
  ']': 'close bracket',
  '{': 'open brace',
  '}': 'close brace',
  '<': 'less than',
  '>': 'greater than',
  '=': 'equals',
  '+': 'plus',
  '*': 'asterisk',
  '/': 'slash',
  '\\': 'backslash',
  '|': 'pipe',
  '&': 'ampersand',
  '%': 'percent',
  '$': 'dollar',
  '#': 'hash',
  '@': 'at sign',
  '!': 'exclamation mark',
  '?': 'question mark',
  "'": 'single quote',
  '"': 'double quote',
  '`': 'backtick',
  '~': 'tilde',
  '^': 'caret',
};

/**
 * One character as it should be spoken when checking spelling: capitals
 * are announced ("capital A") because case is exactly what spelling
 * checks are for, digits and punctuation are named, anything else
 * (Devanagari, emoji, accented letters) is spoken as itself.
 */
export function spellCharacter(char: string): string {
  if (/^[A-Z]$/.test(char)) {
    return `capital ${char}`;
  }
  if (/^[a-z]$/.test(char)) {
    return char;
  }
  if (/^[0-9]$/.test(char)) {
    return `digit ${char}`;
  }
  return CHARACTER_NAMES[char] ?? char;
}

/**
 * Spell text character by character: "authToken: a, u, t, h, capital
 * T, o, k, e, n — 9 characters." Iterates code points, not UTF-16
 * units, so an emoji or a Devanagari conjunct is one spoken unit.
 * Very long text is truncated with the real count stated, so a
 * select-all cannot turn into minutes of spelling.
 */
export const MAX_SPELLED_CHARACTERS = 120;

export function spellText(text: string, label?: string): string {
  const chars = [...text];
  if (chars.length === 0) {
    return 'Nothing to spell.';
  }
  const shown = chars.slice(0, MAX_SPELLED_CHARACTERS);
  const spelled = shown.map(spellCharacter).join(', ');
  const truncated =
    chars.length > shown.length
      ? `, and ${chars.length - shown.length} more`
      : '';
  const head = label ? `${label}: ` : '';
  return `${head}${spelled}${truncated} — ${plural(chars.length, 'character')}.`;
}

export interface SelectionFacts {
  /** Selected text ('' when nothing is selected). */
  text: string;
  /** 1-based start/end lines of the selection. */
  startLine: number;
  endLine: number;
  /** Number of cursors/selections in the editor. */
  selectionCount: number;
  /** Word under the cursor, for the nothing-selected case. */
  wordAtCursor?: string;
  /** 1-based cursor line, for the nothing-selected case. */
  cursorLine: number;
}

/**
 * "What is selected?" — the answer a sighted user gets from the
 * highlight. States the size and span before the text, because a
 * selection's extent is usually the question; long selections are
 * previewed, not dumped (read selection already reads them whole).
 * With nothing selected it says so and names the word at the cursor,
 * which is what spell/rename-style commands would act on.
 */
export const MAX_SELECTION_PREVIEW_CHARS = 200;

export function formatSelection(facts: SelectionFacts): string {
  if (!facts.text) {
    const word = facts.wordAtCursor
      ? ` The word at the cursor is ${facts.wordAtCursor}.`
      : '';
    return `Nothing is selected. Cursor is on line ${facts.cursorLine}.${word}`;
  }
  const chars = [...facts.text].length;
  const lines = facts.endLine - facts.startLine + 1;
  const span =
    lines === 1
      ? `on line ${facts.startLine}`
      : `from line ${facts.startLine} to line ${facts.endLine} (${plural(lines, 'line')})`;
  const multi =
    facts.selectionCount > 1
      ? ` ${facts.selectionCount} selections in total; this is the main one.`
      : '';
  const preview =
    facts.text.length > MAX_SELECTION_PREVIEW_CHARS
      ? `${facts.text.slice(0, MAX_SELECTION_PREVIEW_CHARS)}… (say read selection to hear it all)`
      : facts.text;
  return `Selected ${plural(chars, 'character')} ${span}: ${preview}${multi}`;
}
