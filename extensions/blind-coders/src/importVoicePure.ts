/**
 * Imports by voice — pure TypeScript, no VS Code dependency
 * (loop 14, FEATURE AG).
 *
 * Parses what the open file imports so it can be spoken grouped
 * (built-in, external packages, local files), jumped to by name
 * ("go to import react"), and checked for unused imports. This
 * is a scan, not a compiler: it reads JavaScript/TypeScript
 * import + require, Python import / from-import, Dart import,
 * Java/Kotlin import, Go import blocks and Rust use statements.
 * Commented-out imports never count, and a name mentioned only
 * in a comment or a string is not a use. The honest limits are
 * spoken with the answers: Java/Kotlin and Go cannot tell a
 * project package from a library by looking at the import line
 * alone, a Dart import without an alias binds names this scan
 * cannot see, and the name-usage fallback can be fooled by
 * traits, macros, re-exports and dynamic access — which is why
 * the editor's own unused-import diagnostics win when they
 * exist, and why nothing here ever deletes an import. Removal
 * already exists as "organize imports" (the language server's
 * source action, which also drops unused imports); this module
 * deliberately does not duplicate it.
 */

export type ImportLanguage = 'en' | 'hi';

export type ImportFamily =
  | 'javascript'
  | 'python'
  | 'dart'
  | 'java'
  | 'go'
  | 'rust';

export type ImportKind = 'builtin' | 'external' | 'local';

export interface ImportEntry {
  /** Module specifier as written: "react", "./auth", "os.path". */
  source: string;
  /**
   * Names this import binds that code can use (aliases resolved,
   * so `import { login as signIn }` binds "signIn"). Empty for
   * side-effect, glob and whole-library imports.
   */
  names: string[];
  /** 0-based first line of the import statement. */
  line: number;
  /** 0-based last line (multi-line imports span several). */
  endLine: number;
  kind: ImportKind;
  /** Imported for its effect only (`import './setup'`, Go `_`). */
  sideEffect?: boolean;
  /** Re-exported (`export … from`, `pub use`): used by definition. */
  reExport?: boolean;
  /** `import *` / `use foo::*`: bound names are unknowable here. */
  glob?: boolean;
}

/** Which import syntax a file uses, from VS Code id or file name. */
export function importFamilyFor(
  languageId: string | undefined,
  fileName: string | undefined,
): ImportFamily | undefined {
  const id = (languageId ?? '').toLowerCase();
  const byId: Record<string, ImportFamily> = {
    javascript: 'javascript',
    javascriptreact: 'javascript',
    typescript: 'javascript',
    typescriptreact: 'javascript',
    python: 'python',
    dart: 'dart',
    java: 'java',
    kotlin: 'java',
    go: 'go',
    rust: 'rust',
  };
  if (byId[id]) {
    return byId[id];
  }
  const ext = (fileName ?? '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  const byExt: Record<string, ImportFamily> = {
    js: 'javascript',
    jsx: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    ts: 'javascript',
    tsx: 'javascript',
    mts: 'javascript',
    cts: 'javascript',
    py: 'python',
    pyi: 'python',
    dart: 'dart',
    java: 'java',
    kt: 'java',
    kts: 'java',
    go: 'go',
    rs: 'rust',
  };
  return ext ? byExt[ext] : undefined;
}

export const SUPPORTED_IMPORT_LANGUAGES =
  'JavaScript and TypeScript, Python, Dart, Java and Kotlin, Go, and Rust';

// --- Comment / string aware scanning ---------------------------------------
//
// One pass that knows where comments and strings are, so an
// import inside a comment or a string is never parsed and a name
// mentioned only there is never a use. Template-literal ${…} and
// Python f-string {…} interpolations are code and stay visible.

interface ScanResult {
  /** Comments blanked to spaces (newlines kept); strings intact. */
  noComments: string;
  /** Comments and string contents blanked; interpolations kept. */
  codeOnly: string;
  /** [start, end) spans of string literals in the original text. */
  stringSpans: Array<[number, number]>;
}

const CHAR_LITERAL_FAMILIES: ReadonlySet<ImportFamily> = new Set([
  'java',
  'go',
  'rust',
]);

export function scanCode(text: string, family: ImportFamily): ScanResult {
  const noComments = text.split('');
  const codeOnly = text.split('');
  const stringSpans: Array<[number, number]> = [];
  const blank = (from: number, to: number, both: boolean): void => {
    for (let i = from; i < to && i < text.length; i++) {
      if (text[i] !== '\n') {
        codeOnly[i] = ' ';
        if (both) {
          noComments[i] = ' ';
        }
      }
    }
  };

  let i = 0;
  // Interpolation stack: brace depth inside ${…} / f-string {…},
  // and the quote to return to when it closes.
  const interp: Array<{ depth: number; quote: string; triple: boolean }> = [];

  const stringEnd = (start: number, quote: string, triple: boolean): number => {
    // Returns the index just past the closing quote(s).
    let j = start + (triple ? 3 : 1);
    const raw =
      family === 'go' && quote === '`'
        ? true
        : family === 'python' && /[rR]$/.test(text.slice(Math.max(0, start - 2), start));
    while (j < text.length) {
      const ch = text[j];
      if (!raw && ch === '\\') {
        j += 2;
        continue;
      }
      if (triple) {
        if (text.startsWith(quote.repeat(3), j)) {
          return j + 3;
        }
      } else if (ch === quote) {
        return j + 1;
      } else if (ch === '\n' && quote !== '`') {
        return j; // unterminated on this line; do not swallow the file
      }
      j++;
    }
    return j;
  };

  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1] ?? '';

    // Inside an interpolation the text is code until its brace.
    if (interp.length > 0) {
      const top = interp[interp.length - 1];
      if (ch === '{') {
        top.depth++;
        i++;
        continue;
      }
      if (ch === '}') {
        top.depth--;
        i++;
        if (top.depth === 0) {
          interp.pop();
          // Resume the string after the interpolation: blank its
          // remainder in codeOnly and record the whole span.
          const start = i;
          let j = i;
          while (j < text.length) {
            if (text[j] === '\\' && top.quote !== '`') {
              j += 2;
              continue;
            }
            if (top.triple && text.startsWith(top.quote.repeat(3), j)) {
              j += 3;
              break;
            }
            if (!top.triple && text[j] === top.quote) {
              j++;
              break;
            }
            if (
              (top.quote === '`' && text.startsWith('${', j)) ||
              (family === 'python' && text[j] === '{' && text[j + 1] !== '{')
            ) {
              interp.push({ depth: 1, quote: top.quote, triple: top.triple });
              j += top.quote === '`' ? 2 : 1;
              break;
            }
            if (text[j] === '\n' && top.quote !== '`' && !top.triple) {
              break;
            }
            j++;
          }
          blank(start, j, false);
          stringSpans.push([start, j]);
          i = j;
        }
        continue;
      }
      // Fall through: strings/comments inside interpolation are
      // handled by the normal branches below.
    }

    // Line comments.
    if (
      (family !== 'python' && ch === '/' && next === '/') ||
      (family === 'python' && ch === '#')
    ) {
      let j = i;
      while (j < text.length && text[j] !== '\n') {
        j++;
      }
      blank(i, j, true);
      i = j;
      continue;
    }
    // Block comments (nested in Rust and Kotlin; depth is safe
    // everywhere else too).
    if (family !== 'python' && ch === '/' && next === '*') {
      let j = i + 2;
      let depth = 1;
      while (j < text.length && depth > 0) {
        if (text.startsWith('/*', j)) {
          depth++;
          j += 2;
        } else if (text.startsWith('*/', j)) {
          depth--;
          j += 2;
        } else {
          j++;
        }
      }
      blank(i, j, true);
      i = j;
      continue;
    }
    // Strings and char literals.
    if (ch === '"' || ch === "'" || ch === '`') {
      if (ch === '`' && family !== 'javascript' && family !== 'go') {
        i++;
        continue;
      }
      if (
        ch === "'" &&
        CHAR_LITERAL_FAMILIES.has(family) &&
        !/^'(?:\\.|[^'\\\n])'/.test(text.slice(i, i + 6))
      ) {
        i++; // a Rust lifetime or a stray apostrophe, not a string
        continue;
      }
      const triple =
        (family === 'python' || family === 'java') &&
        (text.startsWith('"""', i) || text.startsWith("'''", i));
      const quote = ch;
      // Template / f-string: blank up to the first interpolation,
      // then let the interpolation branch keep the code visible.
      const isTemplate = family === 'javascript' && quote === '`';
      const isFString =
        family === 'python' &&
        /[fF][rR]?$|[rR][fF]$/.test(text.slice(Math.max(0, i - 2), i));
      if (isTemplate || isFString) {
        let j = i + (triple ? 3 : 1);
        let opened = false;
        while (j < text.length) {
          if (text[j] === '\\') {
            j += 2;
            continue;
          }
          if (triple && text.startsWith(quote.repeat(3), j)) {
            j += 3;
            break;
          }
          if (!triple && text[j] === quote) {
            j++;
            break;
          }
          if (isTemplate && text.startsWith('${', j)) {
            blank(i, j + 2, false);
            stringSpans.push([i, j + 2]);
            interp.push({ depth: 1, quote, triple });
            i = j + 2;
            opened = true;
            break;
          }
          if (isFString && text[j] === '{' && text[j + 1] !== '{') {
            blank(i, j + 1, false);
            stringSpans.push([i, j + 1]);
            interp.push({ depth: 1, quote, triple });
            i = j + 1;
            opened = true;
            break;
          }
          if (text[j] === '\n' && !triple && quote !== '`') {
            break;
          }
          j++;
        }
        if (!opened) {
          blank(i, j, false);
          stringSpans.push([i, j]);
          i = j;
        }
        continue;
      }
      const end = stringEnd(i, quote, triple);
      blank(i, end, false);
      stringSpans.push([i, end]);
      i = end;
      continue;
    }
    i++;
  }
  return {
    noComments: noComments.join(''),
    codeOnly: codeOnly.join(''),
    stringSpans,
  };
}

function insideString(spans: Array<[number, number]>, offset: number): boolean {
  return spans.some(([start, end]) => offset >= start && offset < end);
}

/** Line-start offsets, for offset → 0-based line. */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') {
      starts.push(i + 1);
    }
  }
  return starts;
}

function lineOf(starts: number[], offset: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (starts[mid] <= offset) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo;
}

// --- Per-language import parsing -------------------------------------------

const NODE_BUILTINS = new Set([
  'assert', 'buffer', 'child_process', 'cluster', 'console', 'crypto',
  'dgram', 'dns', 'events', 'fs', 'http', 'http2', 'https', 'net', 'os',
  'path', 'perf_hooks', 'process', 'querystring', 'readline', 'stream',
  'string_decoder', 'timers', 'tls', 'tty', 'url', 'util', 'v8', 'vm',
  'worker_threads', 'zlib',
]);

const PYTHON_STDLIB = new Set([
  'abc', 'argparse', 'ast', 'asyncio', 'base64', 'collections', 'copy',
  'csv', 'dataclasses', 'datetime', 'enum', 'functools', 'glob', 'hashlib',
  'io', 'itertools', 'json', 'logging', 'math', 'os', 'pathlib', 'random',
  're', 'shutil', 'sqlite3', 'string', 'subprocess', 'sys', 'tempfile',
  'threading', 'time', 'typing', 'unittest', 'urllib', 'uuid',
]);

function jsKind(source: string): ImportKind {
  if (source.startsWith('./') || source.startsWith('../') || source.startsWith('/')) {
    return 'local';
  }
  if (source.startsWith('node:') || NODE_BUILTINS.has(source.split('/')[0])) {
    return 'builtin';
  }
  return 'external';
}

/** Bound names from a JS import clause: default, * as ns, {a, b as c}. */
function jsClauseNames(clause: string): string[] {
  const names: string[] = [];
  const trimmed = clause.trim().replace(/^type\s+/, '');
  const brace = trimmed.match(/\{([\s\S]*)\}/);
  if (brace) {
    for (const part of brace[1].split(',')) {
      const item = part.trim().replace(/^type\s+/, '');
      if (!item) {
        continue;
      }
      const alias = item.match(/\bas\s+([A-Za-z_$][\w$]*)$/);
      const plain = item.match(/^([A-Za-z_$][\w$]*)$/);
      if (alias) {
        names.push(alias[1]);
      } else if (plain) {
        names.push(plain[1]);
      }
    }
  }
  const beforeBrace = brace ? trimmed.slice(0, brace.index) : trimmed;
  const namespace = beforeBrace.match(/\*\s+as\s+([A-Za-z_$][\w$]*)/);
  if (namespace) {
    names.unshift(namespace[1]);
  }
  const defaultName = beforeBrace
    .replace(/\*\s+as\s+[A-Za-z_$][\w$]*/, '')
    .match(/([A-Za-z_$][\w$]*)/);
  if (defaultName && defaultName[1] !== 'type') {
    names.unshift(defaultName[1]);
  }
  return names;
}

function parseJavaScript(scan: ScanResult, starts: number[]): ImportEntry[] {
  const text = scan.noComments;
  const entries: ImportEntry[] = [];
  const push = (
    offset: number,
    endOffset: number,
    source: string,
    names: string[],
    extra: Partial<ImportEntry> = {},
  ): void => {
    entries.push({
      source,
      names,
      line: lineOf(starts, offset),
      endLine: lineOf(starts, Math.max(offset, endOffset - 1)),
      kind: jsKind(source),
      ...extra,
    });
  };

  // import … from 'src' / import 'src' / export … from 'src',
  // possibly spanning lines. Anchored at a line start so a call
  // like foo.import(…) or a property never matches.
  // The clause may span lines but never a semicolon or a quote,
  // so a side-effect import cannot swallow the next statement
  // while hunting for its "from".
  const staticRe =
    /^[ \t]*(import|export)\s+(?:type\s+)?([^;'"]*?)\s+from\s+(['"])([^'"]+)\3|^[ \t]*import\s+(['"])([^'"]+)\5/gm;
  for (const match of text.matchAll(staticRe)) {
    const offset = match.index ?? 0;
    if (insideString(scan.stringSpans, offset)) {
      continue;
    }
    if (match[6] !== undefined) {
      push(offset, offset + match[0].length, match[6], [], {
        sideEffect: true,
      });
    } else {
      const isExport = match[1] === 'export';
      push(offset, offset + match[0].length, match[4], jsClauseNames(match[2]), {
        ...(isExport ? { reExport: true } : {}),
        ...(match[2].includes('*') && !/\bas\b/.test(match[2])
          ? { glob: true }
          : {}),
      });
    }
  }
  // Dynamic import('src') anywhere in code.
  const dynamicRe = /\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g;
  for (const match of text.matchAll(dynamicRe)) {
    const offset = match.index ?? 0;
    if (insideString(scan.stringSpans, offset)) {
      continue;
    }
    push(offset, offset + match[0].length, match[2], [], {
      sideEffect: true,
    });
  }
  // require('src'), with const/let/var/import destructuring names.
  const requireRe =
    /(?:\b(?:const|let|var)\s+(\{[^}]*\}|[A-Za-z_$][\w$]*)\s*=\s*|\bimport\s+([A-Za-z_$][\w$]*)\s*=\s*)?require\s*\(\s*(['"])([^'"]+)\3\s*\)/g;
  for (const match of text.matchAll(requireRe)) {
    const offset = match.index ?? 0;
    if (insideString(scan.stringSpans, offset)) {
      continue;
    }
    const names: string[] = [];
    if (match[2]) {
      names.push(match[2]);
    } else if (match[1]?.startsWith('{')) {
      for (const part of match[1].slice(1, -1).split(',')) {
        const item = part.trim();
        const renamed = item.match(/:\s*([A-Za-z_$][\w$]*)$/);
        const plain = item.match(/^([A-Za-z_$][\w$]*)$/);
        if (renamed) {
          names.push(renamed[1]);
        } else if (plain) {
          names.push(plain[1]);
        }
      }
    } else if (match[1]) {
      names.push(match[1]);
    }
    push(offset, offset + match[0].length, match[4], names, {
      ...(names.length === 0 ? { sideEffect: true } : {}),
    });
  }
  return entries.sort((a, b) => a.line - b.line);
}

function parsePython(scan: ScanResult, starts: number[]): ImportEntry[] {
  const lines = scan.noComments.split('\n');
  const entries: ImportEntry[] = [];
  const offsets: number[] = [];
  let running = 0;
  for (const line of lines) {
    offsets.push(running);
    running += line.length + 1;
  }
  void starts;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (insideString(scan.stringSpans, offsets[i] + (line.length - line.trimStart().length))) {
      continue;
    }
    // from X import a, b as c — possibly parenthesized over lines.
    const fromMatch = line.match(/^\s*from\s+(\.*)([\w.]*)\s+import\s+(.*)$/);
    if (fromMatch) {
      const dots = fromMatch[1];
      const module = fromMatch[2];
      let rest = fromMatch[3];
      let endLine = i;
      while (
        rest.includes('(') &&
        !rest.includes(')') &&
        endLine + 1 < lines.length
      ) {
        endLine++;
        rest += ` ${lines[endLine].trim()}`;
      }
      // Backslash continuation.
      while (rest.trimEnd().endsWith('\\') && endLine + 1 < lines.length) {
        endLine++;
        rest = `${rest.replace(/\\\s*$/, '')} ${lines[endLine].trim()}`;
      }
      const source = dots + module || '.';
      const glob = /(^|[\s(,])\*([\s),]|$)/.test(rest);
      const names: string[] = [];
      if (!glob) {
        for (const part of rest.replace(/[()]/g, ' ').split(',')) {
          const item = part.trim();
          const alias = item.match(/\bas\s+([A-Za-z_]\w*)$/);
          const plain = item.match(/^([A-Za-z_]\w*)$/);
          if (alias) {
            names.push(alias[1]);
          } else if (plain) {
            names.push(plain[1]);
          }
        }
      }
      entries.push({
        source,
        names,
        line: i,
        endLine,
        kind: dots
          ? 'local'
          : PYTHON_STDLIB.has(module.split('.')[0])
            ? 'builtin'
            : 'external',
        ...(glob ? { glob: true } : {}),
      });
      i = endLine;
      continue;
    }
    // import a.b.c, d as e
    const importMatch = line.match(/^\s*import\s+(.+)$/);
    if (importMatch) {
      let rest = importMatch[1];
      let endLine = i;
      while (rest.trimEnd().endsWith('\\') && endLine + 1 < lines.length) {
        endLine++;
        rest = `${rest.replace(/\\\s*$/, '')} ${lines[endLine].trim()}`;
      }
      for (const part of rest.split(',')) {
        const item = part.trim().replace(/;.*$/, '').trim();
        const match = item.match(/^([\w.]+)(?:\s+as\s+([A-Za-z_]\w*))?$/);
        if (!match) {
          continue;
        }
        const source = match[1];
        entries.push({
          source,
          names: [match[2] ?? source.split('.')[0]],
          line: i,
          endLine,
          kind: PYTHON_STDLIB.has(source.split('.')[0])
            ? 'builtin'
            : 'external',
        });
      }
      i = endLine;
    }
  }
  return entries;
}

function parseDart(scan: ScanResult, starts: number[]): ImportEntry[] {
  const text = scan.noComments;
  const entries: ImportEntry[] = [];
  const re =
    /^[ \t]*(import|export)\s+(['"])([^'"]+)\2([^;]*);/gm;
  for (const match of text.matchAll(re)) {
    const offset = match.index ?? 0;
    if (insideString(scan.stringSpans, offset)) {
      continue;
    }
    const source = match[3];
    const tail = match[4] ?? '';
    const alias = tail.match(/\bas\s+([A-Za-z_]\w*)/);
    entries.push({
      source,
      // Without an alias the library's names are not visible in
      // the import line, so there is nothing honest to check.
      names: alias ? [alias[1]] : [],
      line: lineOf(starts, offset),
      endLine: lineOf(starts, offset + match[0].length - 1),
      kind: source.startsWith('dart:')
        ? 'builtin'
        : source.startsWith('package:')
          ? 'external'
          : 'local',
      ...(match[1] === 'export' ? { reExport: true } : {}),
    });
  }
  return entries;
}

function parseJava(scan: ScanResult, starts: number[]): ImportEntry[] {
  const text = scan.noComments;
  const entries: ImportEntry[] = [];
  const re =
    /^[ \t]*import\s+(static\s+)?([\w]+(?:\.[\w]+)*(?:\.\*)?)(?:\s+as\s+([A-Za-z_]\w*))?\s*;?/gm;
  for (const match of text.matchAll(re)) {
    const offset = match.index ?? 0;
    if (insideString(scan.stringSpans, offset)) {
      continue;
    }
    const source = match[2];
    const glob = source.endsWith('.*');
    const last = source.replace(/\.\*$/, '').split('.').pop() ?? source;
    entries.push({
      source,
      names: glob ? [] : [match[3] ?? last],
      line: lineOf(starts, offset),
      endLine: lineOf(starts, offset + match[0].length - 1),
      kind:
        source.startsWith('java.') ||
        source.startsWith('javax.') ||
        source.startsWith('kotlin.')
          ? 'builtin'
          : 'external',
      ...(glob ? { glob: true } : {}),
    });
  }
  return entries;
}

function parseGo(scan: ScanResult, starts: number[]): ImportEntry[] {
  const lines = scan.noComments.split('\n');
  const entries: ImportEntry[] = [];
  void starts;
  const addLine = (lineIndex: number, raw: string): boolean => {
    const match = raw.match(
      /^\s*(?:([A-Za-z_]\w*|\.|_)\s+)?"([^"]+)"/,
    );
    if (!match) {
      return false;
    }
    const source = match[2];
    const alias = match[1];
    const segments = source.split('/');
    let guessed = segments[segments.length - 1];
    if (/^v\d+$/.test(guessed) && segments.length > 1) {
      guessed = segments[segments.length - 2];
    }
    guessed = guessed.replace(/[^A-Za-z0-9_]/g, '');
    entries.push({
      source,
      names:
        alias === '_' || alias === '.'
          ? []
          : [alias ?? guessed],
      line: lineIndex,
      endLine: lineIndex,
      kind: segments[0].includes('.') ? 'external' : 'builtin',
      ...(alias === '_' ? { sideEffect: true } : {}),
      ...(alias === '.' ? { glob: true } : {}),
    });
    return true;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*import\s*\(\s*$/.test(line)) {
      // import ( … ) block: one spec per line until the close.
      for (let j = i + 1; j < lines.length; j++) {
        if (/^\s*\)/.test(lines[j])) {
          i = j;
          break;
        }
        addLine(j, lines[j]);
        if (j === lines.length - 1) {
          i = j;
        }
      }
      continue;
    }
    const single = line.match(/^\s*import\s+(.*)$/);
    if (single) {
      addLine(i, single[1]);
    }
  }
  return entries;
}

/** Leaf names of a Rust use tree: a::{b, c as d, e::{f}} → b, d, f. */
function rustUseNames(tree: string): { names: string[]; glob: boolean } {
  const names: string[] = [];
  let glob = false;
  const walk = (part: string): void => {
    const trimmed = part.trim().replace(/;$/, '').trim();
    if (!trimmed) {
      return;
    }
    if (trimmed === '*') {
      glob = true;
      return;
    }
    const brace = trimmed.match(/^(?:[\w:]+::)?\{([\s\S]*)\}$/);
    if (brace) {
      // Split on top-level commas only.
      let depth = 0;
      let current = '';
      for (const ch of brace[1]) {
        if (ch === '{') depth++;
        if (ch === '}') depth--;
        if (ch === ',' && depth === 0) {
          walk(current);
          current = '';
        } else {
          current += ch;
        }
      }
      walk(current);
      return;
    }
    const alias = trimmed.match(/\bas\s+([A-Za-z_]\w*)$/);
    if (alias) {
      names.push(alias[1]);
      return;
    }
    const segments = trimmed.split('::').filter(Boolean);
    const last = segments[segments.length - 1];
    if (last === '*') {
      glob = true;
    } else if (last === 'self') {
      const parent = segments[segments.length - 2];
      if (parent) {
        names.push(parent);
      }
    } else if (last && /^[A-Za-z_]\w*$/.test(last)) {
      names.push(last);
    }
  };
  walk(tree);
  return { names, glob };
}

function parseRust(scan: ScanResult, starts: number[]): ImportEntry[] {
  const text = scan.noComments;
  const entries: ImportEntry[] = [];
  const re = /^[ \t]*(pub(?:\s*\([^)]*\))?\s+)?use\s+([^;]+);/gm;
  for (const match of text.matchAll(re)) {
    const offset = match.index ?? 0;
    if (insideString(scan.stringSpans, offset)) {
      continue;
    }
    const tree = match[2].replace(/\s+/g, ' ').trim();
    const root = tree.split(/::|\s/)[0];
    const { names, glob } = rustUseNames(tree);
    entries.push({
      source: tree.replace(/\s*::\s*/g, '::'),
      names,
      line: lineOf(starts, offset),
      endLine: lineOf(starts, offset + match[0].length - 1),
      kind:
        root === 'crate' || root === 'super' || root === 'self'
          ? 'local'
          : root === 'std' || root === 'core' || root === 'alloc'
            ? 'builtin'
            : 'external',
      ...(match[1] ? { reExport: true } : {}),
      ...(glob ? { glob: true } : {}),
    });
  }
  const externRe = /^[ \t]*extern\s+crate\s+([A-Za-z_]\w*)(?:\s+as\s+([A-Za-z_]\w*))?\s*;/gm;
  for (const match of text.matchAll(externRe)) {
    const offset = match.index ?? 0;
    if (insideString(scan.stringSpans, offset)) {
      continue;
    }
    entries.push({
      source: match[1],
      names: [match[2] ?? match[1]],
      line: lineOf(starts, offset),
      endLine: lineOf(starts, offset + match[0].length - 1),
      kind: 'external',
    });
  }
  return entries.sort((a, b) => a.line - b.line);
}

/** Every import in the file, in file order. */
export function parseImports(
  text: string,
  family: ImportFamily,
): ImportEntry[] {
  const scan = scanCode(text, family);
  const starts = lineStarts(text);
  switch (family) {
    case 'javascript':
      return parseJavaScript(scan, starts);
    case 'python':
      return parsePython(scan, starts);
    case 'dart':
      return parseDart(scan, starts);
    case 'java':
      return parseJava(scan, starts);
    case 'go':
      return parseGo(scan, starts);
    case 'rust':
      return parseRust(scan, starts);
  }
}

// --- Unused imports ---------------------------------------------------------

export interface UnusedImport {
  entry: ImportEntry;
  /** The bound names nothing uses (a subset of entry.names). */
  unusedNames: string[];
}

/**
 * Names a Python __all__ re-exports: they are used by being
 * listed there, even though the list itself is strings.
 */
function pythonAllNames(text: string): Set<string> {
  const names = new Set<string>();
  const match = text.match(/__all__\s*(?:\+=|=)\s*[\[(]([\s\S]*?)[\])]/);
  if (match) {
    for (const quoted of match[1].matchAll(/['"]([A-Za-z_]\w*)['"]/g)) {
      names.add(quoted[1]);
    }
  }
  return names;
}

/**
 * The name-usage fallback: a bound name with no occurrence in
 * code (comments and strings blanked, the import statements
 * themselves removed) looks unused. Honest limits: a local
 * variable with the same name hides a truly unused import, and
 * trait/macro/dynamic uses can make a used import look unused —
 * the spoken answer says this is a scan, not a compiler.
 */
export function findUnusedByScan(
  text: string,
  family: ImportFamily,
  entries: ImportEntry[],
): UnusedImport[] {
  const scan = scanCode(text, family);
  const lines = scan.codeOnly.split('\n');
  for (const entry of entries) {
    for (let line = entry.line; line <= entry.endLine && line < lines.length; line++) {
      lines[line] = '';
    }
  }
  const body = lines.join('\n');
  const allNames = family === 'python' ? pythonAllNames(text) : new Set<string>();
  // Classic JSX runtime: JSX compiles to React.createElement, so
  // a React import with any JSX tag present is used even when
  // the word React never appears again.
  const hasJsx = family === 'javascript' && /<[A-Za-z][\w.]*/.test(body);

  const unused: UnusedImport[] = [];
  for (const entry of entries) {
    if (
      entry.sideEffect ||
      entry.reExport ||
      entry.glob ||
      entry.names.length === 0
    ) {
      continue;
    }
    const unusedNames = entry.names.filter((name) => {
      if (allNames.has(name)) {
        return false;
      }
      if (name === 'React' && hasJsx) {
        return false;
      }
      const pattern = new RegExp(
        `(?<![\\w$])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$])`,
      );
      return !pattern.test(body);
    });
    if (unusedNames.length > 0) {
      unused.push({ entry, unusedNames });
    }
  }
  return unused;
}

/** A VS Code diagnostic, flattened for the pure layer. */
export interface DiagnosticLike {
  message: string;
  /** 0-based line the diagnostic sits on. */
  line: number;
  /** DiagnosticTag values; 1 is Unnecessary (faded unused code). */
  tags?: number[];
  code?: string | number;
}

const UNUSED_MESSAGE =
  /unused|never (?:read|used)|not used|declared but|imported but/i;
const UNUSED_CODES = new Set([
  '6133', '6192', '6196', 'F401', 'reportUnusedImport',
  'unused_import', 'unused-import', 'UNUSED_IMPORT',
]);

/**
 * Unused imports the editor's own diagnostics already flag:
 * an Unnecessary-tagged or unused-worded diagnostic sitting on
 * an import line. The named import is taken from the message
 * when it mentions one; otherwise the whole entry is blamed.
 */
export function unusedFromDiagnostics(
  entries: ImportEntry[],
  diagnostics: DiagnosticLike[],
): UnusedImport[] {
  const byEntry = new Map<ImportEntry, Set<string>>();
  for (const diagnostic of diagnostics) {
    const flagged =
      (diagnostic.tags ?? []).includes(1) ||
      UNUSED_MESSAGE.test(diagnostic.message) ||
      (diagnostic.code !== undefined &&
        UNUSED_CODES.has(String(diagnostic.code)));
    if (!flagged) {
      continue;
    }
    const entry = entries.find(
      (candidate) =>
        diagnostic.line >= candidate.line &&
        diagnostic.line <= candidate.endLine,
    );
    if (!entry || entry.sideEffect || entry.reExport) {
      continue;
    }
    const named = entry.names.filter((name) =>
      new RegExp(`(?<![\\w$])${name}(?![\\w$])`).test(diagnostic.message),
    );
    const blamed = named.length > 0 ? named : entry.names;
    if (blamed.length === 0) {
      continue;
    }
    const set = byEntry.get(entry) ?? new Set<string>();
    for (const name of blamed) {
      set.add(name);
    }
    byEntry.set(entry, set);
  }
  return entries
    .filter((entry) => byEntry.has(entry))
    .map((entry) => ({
      entry,
      unusedNames: entry.names.filter((name) => byEntry.get(entry)?.has(name)),
    }));
}

// --- "Go to import react" resolution ----------------------------------------

/** Spoken and written forms compared letters-and-digits only. */
function squash(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function entryKeys(entry: ImportEntry): string[] {
  const keys = [squash(entry.source)];
  for (const name of entry.names) {
    keys.push(squash(name));
  }
  const segments = entry.source.split(/[/:.]+/).filter(Boolean);
  if (segments.length > 0) {
    keys.push(squash(segments[segments.length - 1]));
    keys.push(squash(segments[0]));
  }
  keys.push(squash(entry.source.replace(/\.[a-z]+$/i, '')));
  return [...new Set(keys)].filter(Boolean);
}

export type ImportResolution =
  | { kind: 'found'; entry: ImportEntry }
  | { kind: 'ambiguous'; candidates: ImportEntry[] }
  | { kind: 'missing' };

/**
 * Resolve a spoken import name ("react", "the fs import",
 * "node fs", "auth") to one import. Exact squashed matches on
 * source, bound name or last path segment win; a substring
 * match is only trusted when it is unique. Genuine ambiguity is
 * reported, never guessed.
 */
export function resolveImport(
  entries: ImportEntry[],
  query: string,
): ImportResolution {
  const wanted = squash(query.replace(/^(?:the|a|an)\s+/i, ''));
  if (!wanted || entries.length === 0) {
    return { kind: 'missing' };
  }
  // Tiered exactness: a bound name ("fs" for node:fs) beats a
  // whole source, which beats a shared last path segment.
  const tiers = [
    entries.filter((entry) =>
      entry.names.some((name) => squash(name) === wanted),
    ),
    entries.filter((entry) => squash(entry.source) === wanted),
    entries.filter((entry) => entryKeys(entry).includes(wanted)),
  ];
  const exact = tiers.find((tier) => tier.length > 0) ?? [];
  if (exact.length === 1) {
    return { kind: 'found', entry: exact[0] };
  }
  if (exact.length > 1) {
    // Same source imported twice is one destination in spirit;
    // different sources sharing a name are truly ambiguous.
    const sources = new Set(exact.map((entry) => entry.source));
    return sources.size === 1
      ? { kind: 'found', entry: exact[0] }
      : { kind: 'ambiguous', candidates: exact };
  }
  const partial = entries.filter((entry) =>
    entryKeys(entry).some((key) => key.includes(wanted)),
  );
  if (partial.length === 1) {
    return { kind: 'found', entry: partial[0] };
  }
  if (partial.length > 1) {
    return { kind: 'ambiguous', candidates: partial };
  }
  return { kind: 'missing' };
}

// --- Spoken formatting ------------------------------------------------------

const GROUP_CAP = 5;
const NAME_CAP = 4;

function spokenEntry(entry: ImportEntry, language: ImportLanguage): string {
  const lineWord = language === 'hi' ? 'लाइन' : 'line';
  const names = entry.names.slice(0, NAME_CAP);
  const extra = entry.names.length - names.length;
  const namePart =
    names.length > 0
      ? ` (${names.join(', ')}${extra > 0 ? `, +${extra}` : ''}; ${lineWord} ${entry.line + 1})`
      : ` (${lineWord} ${entry.line + 1})`;
  return `${entry.source}${namePart}`;
}

function spokenGroup(
  entries: ImportEntry[],
  language: ImportLanguage,
): string {
  const shown = entries.slice(0, GROUP_CAP);
  const extra = entries.length - shown.length;
  const parts = shown.map((entry) => spokenEntry(entry, language));
  if (extra > 0) {
    parts.push(
      language === 'hi' ? `और ${extra} और` : `and ${extra} more`,
    );
  }
  return parts.join(', ');
}

/** Caveat for families where local vs library is not visible. */
function familyNote(
  family: ImportFamily,
  language: ImportLanguage,
): string {
  if (family === 'java') {
    return language === 'hi'
      ? ' Java/Kotlin में project के package और library import line से अलग नहीं दिखते, इसलिए वे external में गिने हैं।'
      : ' In Java and Kotlin a project package looks the same as a library on the import line, so those count as external.';
  }
  if (family === 'go') {
    return language === 'hi'
      ? ' Go में अपने module के import भी external में गिने हैं — go.mod देखे बिना वे अलग नहीं दिखते।'
      : ' In Go your own module imports count as external too — they look the same without reading go.mod.';
  }
  return '';
}

/** "list imports": grouped built-in / external / local, capped. */
export function formatImportList(
  fileName: string,
  family: ImportFamily,
  entries: ImportEntry[],
  language: ImportLanguage = 'en',
): string {
  if (entries.length === 0) {
    return language === 'hi'
      ? `${fileName} में कोई import नहीं मिला।`
      : `${fileName} has no imports I can find.`;
  }
  const groups: Array<{ kind: ImportKind; en: string; hi: string }> = [
    { kind: 'builtin', en: 'Built-in', hi: 'Built-in' },
    { kind: 'external', en: 'External packages', hi: 'External packages' },
    { kind: 'local', en: 'Local files', hi: 'Local files' },
  ];
  const parts = groups
    .map((group) => ({
      label: language === 'hi' ? group.hi : group.en,
      items: entries.filter((entry) => entry.kind === group.kind),
    }))
    .filter((group) => group.items.length > 0)
    .map(
      (group) => `${group.label}: ${spokenGroup(group.items, language)}.`,
    );
  const head =
    language === 'hi'
      ? `${fileName} में ${entries.length} imports हैं।`
      : `${fileName} imports ${entries.length} ${entries.length === 1 ? 'thing' : 'things'}.`;
  const tail =
    language === 'hi'
      ? ' किसी एक पर जाने के लिए कहें: go to import, फिर उसका नाम।'
      : ' Say go to import and a name to jump to one.';
  return `${head} ${parts.join(' ')}${familyNote(family, language)}${tail}`;
}

export function formatNoEditor(language: ImportLanguage = 'en'): string {
  return language === 'hi'
    ? 'कोई फाइल खुली नहीं है। पहले कोई फाइल खोलें, फिर imports पूछें।'
    : 'No file is open. Open a file first, then ask about its imports.';
}

export function formatUnsupported(
  fileName: string,
  language: ImportLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} के imports मैं अभी नहीं पढ़ सकता। मैं ${SUPPORTED_IMPORT_LANGUAGES} पढ़ता हूँ।`
    : `I cannot read imports in ${fileName} yet. I read ${SUPPORTED_IMPORT_LANGUAGES}.`;
}

/** Landing announcement for "go to import react". */
export function formatImportJump(
  entry: ImportEntry,
  lineText: string,
  language: ImportLanguage = 'en',
): string {
  const line = lineText.trim();
  return language === 'hi'
    ? `${entry.source} import, लाइन ${entry.line + 1}: ${line}`
    : `Import ${entry.source}, line ${entry.line + 1}: ${line}`;
}

export function formatImportAmbiguous(
  query: string,
  candidates: ImportEntry[],
  language: ImportLanguage = 'en',
): string {
  const list = candidates
    .slice(0, GROUP_CAP)
    .map((entry) => spokenEntry(entry, language))
    .join(', ');
  return language === 'hi'
    ? `${query} नाम के ${candidates.length} imports मिले: ${list}। ज़्यादा साफ़ नाम कहें, मैं कहीं नहीं गया।`
    : `${candidates.length} imports match ${query}: ${list}. Say a more specific name — I have not moved.`;
}

export function formatImportMissing(
  query: string,
  entries: ImportEntry[],
  language: ImportLanguage = 'en',
): string {
  if (entries.length === 0) {
    return language === 'hi'
      ? `इस फाइल में कोई import नहीं है, ${query} भी नहीं। मैं कहीं नहीं गया।`
      : `This file has no imports, so there is no ${query} import. I have not moved.`;
  }
  const list = spokenGroup(entries, language);
  return language === 'hi'
    ? `${query} नाम का कोई import नहीं मिला। इस फाइल के imports हैं: ${list}। मैं कहीं नहीं गया।`
    : `No import matches ${query}. This file imports: ${list}. I have not moved.`;
}

function spokenUnused(
  unused: UnusedImport[],
  language: ImportLanguage,
): string {
  const shown = unused.slice(0, GROUP_CAP);
  const extra = unused.length - shown.length;
  const parts = shown.map(({ entry, unusedNames }) => {
    const names = unusedNames.join(', ');
    const from =
      entry.names.length > unusedNames.length
        ? language === 'hi'
          ? ` (${entry.source} से)`
          : ` (from ${entry.source})`
        : ` (${entry.source})`;
    const lineWord = language === 'hi' ? 'लाइन' : 'line';
    return `${names}${from}, ${lineWord} ${entry.line + 1}`;
  });
  if (extra > 0) {
    parts.push(language === 'hi' ? `और ${extra} और` : `and ${extra} more`);
  }
  return parts.join('; ');
}

/**
 * "any unused imports": diagnostics first, name scan as the
 * labelled fallback (or as unconfirmed extras beside the
 * diagnostics). Nothing is ever removed here; removal is the
 * existing "organize imports" language-server action.
 */
export function formatUnusedImports(
  fileName: string,
  family: ImportFamily,
  entries: ImportEntry[],
  fromDiagnostics: UnusedImport[],
  fromScan: UnusedImport[],
  language: ImportLanguage = 'en',
): string {
  if (entries.length === 0) {
    return language === 'hi'
      ? `${fileName} में कोई import नहीं है, इसलिए अप्रयुक्त भी कोई नहीं।`
      : `${fileName} has no imports, so none are unused.`;
  }
  const removeHint =
    language === 'hi'
      ? ' मैंने कुछ हटाया नहीं है। हटाने के लिए organize imports कहें — language server अप्रयुक्त imports हटाकर बाकी सजा देता है।'
      : ' I have not removed anything. Say organize imports to let the language server remove the unused ones and sort the rest.';
  const dartNote =
    family === 'dart'
      ? language === 'hi'
        ? ' बिना alias वाले Dart imports के नाम import line में नहीं दिखते, इसलिए वे इस जाँच में नहीं हैं।'
        : ' Dart imports without an alias bind names the import line does not show, so they are not checked.'
      : '';

  if (fromDiagnostics.length > 0) {
    const head =
      language === 'hi'
        ? `Editor के diagnostics के अनुसार ${fileName} में ${fromDiagnostics.length} अप्रयुक्त ${fromDiagnostics.length === 1 ? 'import है' : 'imports हैं'}: ${spokenUnused(fromDiagnostics, language)}।`
        : `The editor's diagnostics flag ${fromDiagnostics.length} unused ${fromDiagnostics.length === 1 ? 'import' : 'imports'} in ${fileName}: ${spokenUnused(fromDiagnostics, language)}.`;
    const extras = fromScan.filter(
      (suspect) =>
        !fromDiagnostics.some(
          (known) =>
            known.entry === suspect.entry &&
            suspect.unusedNames.every((name) =>
              known.unusedNames.includes(name),
            ),
        ),
    );
    const extraPart =
      extras.length > 0
        ? language === 'hi'
          ? ` मेरे नाम-scan को ${extras.length} और पर शक है, बिना पुष्टि के: ${spokenUnused(extras, language)}।`
          : ` My name scan also suspects ${extras.length} more, unconfirmed: ${spokenUnused(extras, language)}.`
        : '';
    return `${head}${extraPart}${dartNote}${removeHint}`;
  }

  if (fromScan.length > 0) {
    return language === 'hi'
      ? `Editor ने कोई अप्रयुक्त import नहीं बताया, इसलिए मैंने नाम scan किया — यह compiler नहीं है, trait, macro या dynamic उपयोग इसे धोखा दे सकते हैं। ${fileName} में ${fromScan.length} imports अप्रयुक्त लगते हैं: ${spokenUnused(fromScan, language)}।${dartNote}${removeHint}`
      : `The editor flagged no unused imports, so I scanned the names myself — that is not a compiler, and trait, macro or dynamic uses can fool it. ${fromScan.length} ${fromScan.length === 1 ? 'import looks' : 'imports look'} unused in ${fileName}: ${spokenUnused(fromScan, language)}.${dartNote}${removeHint}`;
  }

  return language === 'hi'
    ? `${fileName} के ${entries.length} imports में कोई अप्रयुक्त नहीं मिला — editor ने कोई नहीं बताया और मेरे नाम-scan में हर नाम कहीं न कहीं इस्तेमाल हुआ।${dartNote}`
    : `No unused imports in ${fileName}: the editor flagged none, and in my name scan every imported name is used somewhere.${dartNote}`;
}
