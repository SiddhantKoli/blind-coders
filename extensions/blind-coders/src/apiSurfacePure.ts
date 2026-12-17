/**
 * Public API surface reader — pure TypeScript, no VS Code
 * dependency.
 *
 * A blind developer cannot glance at a module to see what
 * it offers, so this reads the export statements (or, for
 * Python, `__all__` / the public top-level names) and
 * speaks a grouped surface: functions with parameter names
 * and annotated return types, classes, constants,
 * interfaces, types, enums, re-exports and the default
 * export. It is a heuristic reading of the text, not a
 * type checker and not a full parse: strings and comments
 * are blanked first (so an "export" inside a string counts
 * for nothing), signatures are read by shape, and a
 * re-export's contents are named, never followed.
 *
 * Secret safety: constant values are never spoken — a
 * constant contributes its name and kind only, so an
 * exported API key's value cannot leak. Parameter default
 * values are likewise dropped, and a re-export source is
 * spoken as host/path only, with any credentials, query
 * string or fragment stripped.
 */

import { redactSecrets } from './redact';

export type ApiSurfaceLanguage = 'en' | 'hi';

export type ApiExportKind =
  | 'function'
  | 'class'
  | 'const'
  | 'variable'
  | 'interface'
  | 'type'
  | 'enum'
  | 'namespace'
  | 're-export'
  | 'export'
  | 'default';

export interface ApiExport {
  /** The name importers use (the alias, when aliased). */
  name: string;
  kind: ApiExportKind;
  /** Local name when it differs from the exported name. */
  localName?: string;
  isDefault?: boolean;
  isAsync?: boolean;
  isDeprecated?: boolean;
  /** Parameter names (functions only), capped when spoken. */
  params?: string[];
  /** Total parameter count, even past the spoken cap. */
  paramCount?: number;
  /** Annotated return type, when the source states one. */
  returnType?: string;
  /** Base classes / implemented interfaces, when stated. */
  extendsNames?: string[];
  /** Re-export source, host/path only. */
  source?: string;
  /** 1-based line of the export statement. */
  line: number;
}

export interface ApiSurface {
  entries: ApiExport[];
  total: number;
  defaultExport?: ApiExport;
  isPython: boolean;
  /** Python only: the surface came from an `__all__` list. */
  fromAll?: boolean;
}

/** Most entries spoken per kind group in one answer. */
export const API_GROUP_CAP = 8;
/** Most exported functions spoken in the functions list. */
export const API_FUNCTION_LIST_CAP = 10;
/** Most parameter names spoken for one function. */
export const API_PARAM_CAP = 6;

const IDENT = '[A-Za-z_$][\\w$]*';

/** Host/path only: no credentials, query or fragment. */
export function cleanExportSource(source: string): string {
  let cleaned = source.trim();
  cleaned = cleaned.split(/[?#]/)[0];
  const scheme = cleaned.match(/^([A-Za-z][\w+.-]*):\/\/([^/]*)(.*)$/);
  if (scheme) {
    const host = scheme[2].split('@').pop() ?? '';
    cleaned = host + scheme[3];
  }
  return cleaned.length > 80 ? `${cleaned.slice(0, 77)}...` : cleaned;
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') {
      starts.push(i + 1);
    }
  }
  return starts;
}

/**
 * Line of the declaration keyword inside a match, not of
 * the separator before it (the separator can sit lines
 * earlier, across blank lines).
 */
function matchLine(starts: number[], match: RegExpExecArray): number {
  const keyword = match[0].search(
    /\b(?:export|declare|abstract|async|function|class|interface|type|enum|namespace|const|let|var|module|exports)\b/,
  );
  return lineOf(starts, match.index + (keyword === -1 ? 0 : keyword));
}

function lineOf(starts: number[], index: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (starts[mid] <= index) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo + 1;
}

/**
 * Blank strings and comments, preserving length and
 * newlines so positions still line up with the original
 * (the re-export source is then read back from the
 * original at the same offset).
 */
function blankNoise(text: string): string {
  const out = text.split('');
  const blank = (from: number, to: number) => {
    for (let i = from; i < to && i < out.length; i++) {
      if (out[i] !== '\n') {
        out[i] = ' ';
      }
    }
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1] ?? '';
    if (ch === '/' && next === '/') {
      const end = text.indexOf('\n', i);
      blank(i, end === -1 ? text.length : end);
      i = end === -1 ? text.length : end;
    } else if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end === -1 ? text.length : end + 2;
      blank(i, stop);
      i = stop;
    } else if (ch === "'" || ch === '"' || ch === '`') {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === '\\') {
          j += 2;
          continue;
        }
        if (text[j] === ch) {
          j++;
          break;
        }
        if (ch !== '`' && text[j] === '\n') {
          break;
        }
        j++;
      }
      blank(i + 1, Math.max(i + 1, j - 1));
      i = j;
    } else {
      i++;
    }
  }
  return out.join('');
}

/** JSDoc block end offsets, and which carry @deprecated. */
interface JsDocInfo {
  ends: number[];
  deprecated: Set<number>;
}

function jsDocInfo(text: string): JsDocInfo {
  const ends: number[] = [];
  const deprecated = new Set<number>();
  const re = /\/\*\*[\s\S]*?\*\//g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const end = match.index + match[0].length;
    ends.push(end);
    if (/@deprecated\b/i.test(match[0])) {
      deprecated.add(end);
    }
  }
  return { ends, deprecated };
}

function precededByDeprecated(
  masked: string,
  index: number,
  info: JsDocInfo,
): boolean {
  // The nearest JSDoc block before the declaration, with
  // only whitespace between it and the keyword. (Walking
  // back over whitespace alone would cross the blanked
  // comment itself.)
  let nearest: number | undefined;
  for (const end of info.ends) {
    if (end <= index && (nearest === undefined || end > nearest)) {
      nearest = end;
    }
  }
  if (nearest === undefined) {
    return false;
  }
  return (
    info.deprecated.has(nearest) &&
    /^\s*$/.test(masked.slice(nearest, index))
  );
}

/**
 * Deprecated check for a regex match whose leading
 * separator/whitespace may reach back into the blanked
 * JSDoc block itself: anchor on the declaration keyword.
 */
function deprecatedForMatch(
  masked: string,
  match: RegExpExecArray,
  info: JsDocInfo,
): boolean {
  const keyword = match[0].search(
    /\b(?:export|declare|abstract|async|function|class|interface|type|enum|const|let|var)\b/,
  );
  const at = keyword === -1 ? match.index : match.index + keyword;
  return precededByDeprecated(masked, at, info);
}

/** Balanced (...) starting at `open`; returns inner + end. */
function readParens(
  text: string,
  open: number,
): { inner: string; end: number } | undefined {
  if (text[open] !== '(') {
    return undefined;
  }
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') {
      depth++;
    } else if (text[i] === ')') {
      depth--;
      if (depth === 0) {
        return { inner: text.slice(open + 1, i), end: i + 1 };
      }
    }
  }
  return undefined;
}

/** Split on commas that sit at bracket depth zero. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let angle = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' || ch === '[' || ch === '{') {
      depth++;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      depth--;
    } else if (ch === '<' && depth === 0) {
      const prev = text.slice(0, i).trimEnd().slice(-1);
      if (/[\w$>\]]/.test(prev)) {
        angle++;
      }
    } else if (ch === '>' && depth === 0 && angle > 0) {
      if (text[i - 1] !== '=') {
        angle--;
      }
    } else if (ch === ',' && depth === 0 && angle === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

function paramNames(inner: string, python: boolean): string[] {
  const names: string[] = [];
  for (const raw of splitTopLevel(inner)) {
    let part = raw.replace(/^@[\w$.]+(?:\([^)]*\))?\s*/, '').trim();
    if (python && (part === '*' || part === '/')) {
      continue;
    }
    if (part.startsWith('{') || part.startsWith('[')) {
      names.push('destructured');
      continue;
    }
    part = part.replace(/^\.\.\./, '').replace(/^\*\*?/, '');
    part = part.replace(
      /^(?:public|private|protected|readonly|override)\s+/g,
      '',
    );
    const match = part.match(new RegExp(`^(${IDENT})`));
    if (!match) {
      continue;
    }
    if (!python && match[1] === 'this') {
      continue;
    }
    names.push(match[1]);
  }
  return names;
}

function cleanType(raw: string | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  const cleaned = raw.replace(/\s+/g, ' ').trim().replace(/[;{]+$/, '').trim();
  if (!cleaned) {
    return undefined;
  }
  return cleaned.length > 80 ? `${cleaned.slice(0, 77)}...` : cleaned;
}

/**
 * After a parameter list: an optional `: returnType` (TS)
 * or `-> returnType` (Python) up to the body opener.
 */
function returnTypeAfter(
  text: string,
  from: number,
  python: boolean,
): string | undefined {
  const rest = text.slice(from, from + 300);
  const match = python
    ? rest.match(/^\s*->\s*([^:{]+?)\s*:/)
    : rest.match(/^\s*:\s*([^{;=]+?)(?=\s*(?:\{|;|=>|$))/);
  return cleanType(match?.[1]);
}

interface LocalDecl {
  kind: ApiExportKind;
  isAsync?: boolean;
  isDeprecated?: boolean;
  params?: string[];
  returnType?: string;
  extendsNames?: string[];
}

/** Signature details for `name(params) [: ret]` at `open`. */
function signatureAt(
  masked: string,
  open: number,
): { params: string[]; returnType?: string } {
  const parens = readParens(masked, open);
  if (!parens) {
    return { params: [] };
  }
  return {
    params: paramNames(parens.inner, false),
    returnType: returnTypeAfter(masked, parens.end, false),
  };
}

/** Arrow / function-expression signature after `name =`. */
function arrowSignature(
  masked: string,
  from: number,
  typeContext = false,
): { params: string[]; returnType?: string; isAsync: boolean } | undefined {
  const rest = masked.slice(from, from + 600);
  let match = rest.match(/^\s*(async\s+)?function\s*\*?\s*(?:[A-Za-z_$][\w$]*)?\s*\(/);
  if (match) {
    const sig = signatureAt(masked, from + match[0].length - 1);
    return { ...sig, isAsync: Boolean(match[1]) };
  }
  match = rest.match(/^\s*(async\s+)?(?:<[^;{}]*?>\s*)?\(/);
  if (match) {
    const open = from + match[0].length - 1;
    const parens = readParens(masked, open);
    const afterParens = masked.slice(parens?.end ?? 0, (parens?.end ?? 0) + 200);
    if (parens && /^\s*(?::[^=]+?)?=>/.test(afterParens)) {
      // In a type alias, `(req) => Response` states the
      // return type after the arrow; in a value arrow the
      // annotation, when present, sits before it.
      const arrowReturn = typeContext
        ? cleanType(afterParens.match(/^\s*=>\s*([^;\n]+)/)?.[1])
        : undefined;
      return {
        params: paramNames(parens.inner, false),
        returnType:
          returnTypeAfter(masked, parens.end, false) ?? arrowReturn,
        isAsync: Boolean(match[1]),
      };
    }
    return undefined;
  }
  match = rest.match(new RegExp(`^\\s*(async\\s+)?(${IDENT})\\s*=>`));
  if (match) {
    return { params: [match[2]], isAsync: Boolean(match[1]) };
  }
  return undefined;
}

function extendsNamesAfter(masked: string, from: number): string[] | undefined {
  const rest = masked.slice(from, from + 300);
  const match = rest.match(
    /^\s*(?:<[^>{}]*>)?\s*(?:extends\s+([\w$.]+(?:\s*,\s*[\w$.]+)*))?\s*(?:implements\s+([\w$.]+(?:\s*,\s*[\w$.]+)*))?\s*\{/,
  );
  if (!match) {
    return undefined;
  }
  const names = [match[1], match[2]]
    .filter(Boolean)
    .flatMap((part) => (part as string).split(',').map((n) => n.trim()))
    .filter(Boolean)
    .slice(0, 4);
  return names.length ? names : undefined;
}

/** Every named top-level-ish declaration, for export {x}. */
function localDeclarations(
  masked: string,
  deprecatedEnds: JsDocInfo,
): Map<string, LocalDecl> {
  const decls = new Map<string, LocalDecl>();
  const add = (name: string, decl: LocalDecl) => {
    if (!decls.has(name)) {
      decls.set(name, decl);
    }
  };
  let match: RegExpExecArray | null;

  const fnRe = new RegExp(
    `(?:^|[;\\n{}])[ \\t]*(?:export\\s+)?(?:declare\\s+)?(async\\s+)?function\\s*\\*?\\s*(${IDENT})\\s*(?:<[^>{}]*>)?\\s*\\(`,
    'g',
  );
  while ((match = fnRe.exec(masked)) !== null) {
    const sig = signatureAt(masked, match.index + match[0].length - 1);
    add(match[2], {
      kind: 'function',
      isAsync: Boolean(match[1]),
      isDeprecated: deprecatedForMatch(masked, match, deprecatedEnds),
      params: sig.params,
      returnType: sig.returnType,
    });
  }

  const classRe = new RegExp(
    `(?:^|[;\\n{}])[ \\t]*(?:export\\s+)?(?:declare\\s+)?(?:abstract\\s+)?class\\s+(${IDENT})`,
    'g',
  );
  while ((match = classRe.exec(masked)) !== null) {
    add(match[1], {
      kind: 'class',
      isDeprecated: deprecatedForMatch(masked, match, deprecatedEnds),
      extendsNames: extendsNamesAfter(masked, match.index + match[0].length),
    });
  }

  const typeRe = new RegExp(
    `(?:^|[;\\n{}])[ \\t]*(?:export\\s+)?(?:declare\\s+)?(interface|type|enum|namespace)\\s+(${IDENT})`,
    'g',
  );
  while ((match = typeRe.exec(masked)) !== null) {
    add(match[2], {
      kind: match[1] as ApiExportKind,
      isDeprecated: deprecatedForMatch(masked, match, deprecatedEnds),
      extendsNames:
        match[1] === 'interface'
          ? extendsNamesAfter(masked, match.index + match[0].length)
          : undefined,
    });
  }

  const varRe = new RegExp(
    `(?:^|[;\\n{}])[ \\t]*(?:export\\s+)?(?:declare\\s+)?(const|let|var)\\s+(${IDENT})\\s*(?::[^=;\\n]+)?=`,
    'g',
  );
  while ((match = varRe.exec(masked)) !== null) {
    const arrow = arrowSignature(masked, match.index + match[0].length);
    add(match[2], {
      kind: arrow ? 'function' : match[1] === 'const' ? 'const' : 'variable',
      isAsync: arrow?.isAsync,
      isDeprecated: deprecatedForMatch(masked, match, deprecatedEnds),
      params: arrow?.params,
      returnType: arrow?.returnType,
    });
  }
  return decls;
}

function analyseTypeScript(text: string): ApiSurface {
  // Declaration regexes anchor on (?:^|[;\n{}])[ \t]*, never
  // \s*: after a newline \s* eats every following blank or
  // comment-blanked line and backtracks per line, quadratic
  // on comment-heavy files (audit39 fuzz: 80k chars of line
  // comments took 17s). The last newline before a declaration
  // is itself a separator, so horizontal space is enough.
  const masked = blankNoise(text);
  const starts = lineStarts(text);
  const deprecatedEnds = jsDocInfo(text);
  const locals = localDeclarations(masked, deprecatedEnds);
  const entries: ApiExport[] = [];
  const seen = new Set<string>();
  const push = (rawEntry: ApiExport) => {
    // Export names and re-export sources are spoken: a
    // credential-shaped one is redacted (audit39 fuzz).
    const entry: ApiExport = {
      ...rawEntry,
      name: redactSecrets(rawEntry.name, []),
      localName: rawEntry.localName
        ? redactSecrets(rawEntry.localName, [])
        : undefined,
      source: rawEntry.source
        ? redactSecrets(rawEntry.source, [])
        : undefined,
    };
    const key = [
      entry.name,
      entry.kind,
      entry.isDefault ? 'default' : '',
      entry.source ?? '',
    ].join('|');
    if (!seen.has(key)) {
      seen.add(key);
      entries.push(entry);
    }
  };
  const fromLocal = (
    name: string,
    localName: string,
    line: number,
    extra: Partial<ApiExport> = {},
  ): ApiExport => {
    const local = locals.get(localName);
    return {
      name,
      kind: local?.kind ?? 'export',
      localName: localName !== name ? localName : undefined,
      isAsync: local?.isAsync,
      isDeprecated: local?.isDeprecated,
      params: local?.params,
      paramCount: local?.params?.length,
      returnType: local?.returnType,
      extendsNames: local?.extendsNames,
      line,
      ...extra,
    };
  };

  let match: RegExpExecArray | null;

  // export default …
  const defaultRe =
    /(?:^|[;\n{}])[ \t]*export\s+default\s+(async\s+)?(function|class)?\s*\*?\s*([A-Za-z_$][\w$]*)?/g;
  while ((match = defaultRe.exec(masked)) !== null) {
    const line = matchLine(starts, match);
    const deprecated = deprecatedForMatch(masked, match, deprecatedEnds);
    const after = match.index + match[0].length;
    if (match[2]) {
      const named = match[3] && match[3] !== 'extends' ? match[3] : undefined;
      if (match[2] === 'function') {
        const open = masked.indexOf('(', match.index);
        const sig =
          open !== -1 && open - match.index < match[0].length + 80
            ? signatureAt(masked, open)
            : { params: [] as string[], returnType: undefined };
        push({
          name: named ?? 'anonymous',
          kind: 'function',
          isDefault: true,
          isAsync: Boolean(match[1]),
          isDeprecated: deprecated,
          params: sig.params,
          paramCount: sig.params.length,
          returnType: sig.returnType,
          line,
        });
      } else {
        push({
          name: named ?? 'anonymous',
          kind: 'class',
          isDefault: true,
          isDeprecated: deprecated,
          extendsNames: extendsNamesAfter(masked, after),
          line,
        });
      }
    } else if (match[3] && !/^\s*\(/.test(masked.slice(after, after + 4))) {
      // export default identifier;
      push(
        fromLocal(match[3], match[3], line, {
          isDefault: true,
          isDeprecated: deprecated || locals.get(match[3])?.isDeprecated,
        }),
      );
    } else {
      // export default (a) => … / export default expression
      const arrow = arrowSignature(masked, match.index + match[0].indexOf('default') + 7);
      push({
        name: 'anonymous',
        kind: arrow ? 'function' : 'default',
        isDefault: true,
        isAsync: arrow?.isAsync,
        isDeprecated: deprecated,
        params: arrow?.params,
        paramCount: arrow?.params.length,
        returnType: arrow?.returnType,
        line,
      });
    }
  }

  // export { a, b as c, type D } [from '…']
  const listRe = /(?:^|[;\n{}])[ \t]*export\s+(type\s+)?\{([^}]*)\}\s*(from\s*)?/g;
  while ((match = listRe.exec(masked)) !== null) {
    const line = matchLine(starts, match);
    const deprecated = deprecatedForMatch(masked, match, deprecatedEnds);
    let source: string | undefined;
    if (match[3]) {
      const quoteAt = match.index + match[0].length;
      const quote = text[quoteAt];
      if (quote === "'" || quote === '"') {
        const end = text.indexOf(quote, quoteAt + 1);
        if (end !== -1) {
          source = cleanExportSource(text.slice(quoteAt + 1, end));
        }
      }
    }
    for (const part of splitTopLevel(match[2])) {
      const item = part.match(
        new RegExp(`^(type\\s+)?(${IDENT})(?:\\s+as\\s+(${IDENT}|default))?$`),
      );
      if (!item) {
        continue;
      }
      const localName = item[2];
      const exported = item[3] ?? localName;
      const isDefault = exported === 'default';
      if (source !== undefined || match[3]) {
        push({
          name: isDefault ? localName : exported,
          kind: 're-export',
          localName: localName !== exported ? localName : undefined,
          isDefault: isDefault || undefined,
          isDeprecated: deprecated,
          source,
          line,
        });
      } else if (item[1] || match[1]) {
        push({
          name: exported,
          kind: 'type',
          localName: localName !== exported ? localName : undefined,
          isDefault: isDefault || undefined,
          isDeprecated: deprecated,
          line,
        });
      } else {
        push(
          fromLocal(isDefault ? localName : exported, localName, line, {
            isDefault: isDefault || undefined,
            isDeprecated: deprecated || locals.get(localName)?.isDeprecated,
          }),
        );
      }
    }
  }

  // export * from '…' / export * as ns from '…'
  const starRe =
    /(?:^|[;\n{}])[ \t]*export\s+(type\s+)?\*\s*(?:as\s+([A-Za-z_$][\w$]*)\s*)?from\s*/g;
  while ((match = starRe.exec(masked)) !== null) {
    const quoteAt = match.index + match[0].length;
    const quote = text[quoteAt];
    let source: string | undefined;
    if (quote === "'" || quote === '"') {
      const end = text.indexOf(quote, quoteAt + 1);
      if (end !== -1) {
        source = cleanExportSource(text.slice(quoteAt + 1, end));
      }
    }
    push({
      name: match[2] ?? 'everything',
      kind: 're-export',
      isDeprecated: deprecatedForMatch(masked, match, deprecatedEnds),
      source,
      line: matchLine(starts, match),
    });
  }

  // export function/class/interface/type/enum/namespace
  const declRe = new RegExp(
    `(?:^|[;\\n{}])[ \\t]*export\\s+(?:declare\\s+)?(?:abstract\\s+)?(async\\s+)?(function|class|interface|type|const\\s+enum|enum|namespace)\\s*\\*?\\s*(${IDENT})`,
    'g',
  );
  while ((match = declRe.exec(masked)) !== null) {
    const kind = (match[2].includes('enum') ? 'enum' : match[2]) as ApiExportKind;
    const name = match[3];
    const line = matchLine(starts, match);
    const deprecated = deprecatedForMatch(masked, match, deprecatedEnds);
    const after = match.index + match[0].length;
    if (kind === 'function') {
      const open = masked.indexOf('(', after);
      const sig =
        open !== -1 && open - after < 120
          ? signatureAt(masked, open)
          : { params: [] as string[], returnType: undefined };
      push({
        name,
        kind,
        isAsync: Boolean(match[1]),
        isDeprecated: deprecated,
        params: sig.params,
        paramCount: sig.params.length,
        returnType: sig.returnType,
        line,
      });
    } else if (kind === 'class' || kind === 'interface') {
      push({
        name,
        kind,
        isDeprecated: deprecated,
        extendsNames: extendsNamesAfter(masked, after),
        line,
      });
    } else if (kind === 'type') {
      // type Handler = (req) => void keeps its signature.
      const eq = masked.slice(after, after + 120).match(/^\s*(?:<[^>{}]*>)?\s*=\s*/);
      const arrow = eq
        ? arrowSignature(masked, after + eq[0].length, true)
        : undefined;
      push({
        name,
        kind,
        isDeprecated: deprecated,
        params: arrow?.params,
        paramCount: arrow?.params.length,
        returnType: arrow?.returnType,
        line,
      });
    } else {
      push({ name, kind, isDeprecated: deprecated, line });
    }
  }

  // export const/let/var a = …, b = …;
  const varRe =
    /(?:^|[;\n{}])[ \t]*export\s+(?:declare\s+)?(const|let|var)\s+/g;
  while ((match = varRe.exec(masked)) !== null) {
    const declKind = match[1];
    const line = matchLine(starts, match);
    const deprecated = deprecatedForMatch(masked, match, deprecatedEnds);
    const bodyStart = match.index + match[0].length;
    if (/^enum\s/.test(masked.slice(bodyStart, bodyStart + 8))) {
      continue; // export const enum — handled above
    }
    // Statement runs to the first depth-zero semicolon.
    let depth = 0;
    let end = bodyStart;
    while (end < masked.length) {
      const ch = masked[end];
      if (ch === '(' || ch === '[' || ch === '{') {
        depth++;
      } else if (ch === ')' || ch === ']' || ch === '}') {
        if (depth === 0) {
          break;
        }
        depth--;
      } else if (ch === ';' && depth === 0) {
        break;
      }
      end++;
    }
    for (const declarator of splitTopLevel(masked.slice(bodyStart, end))) {
      const destructured = declarator.match(/^\{([^}]*)\}/);
      if (destructured) {
        for (const part of splitTopLevel(destructured[1])) {
          const item = part.match(
            new RegExp(`^(?:\\.\\.\\.)?${IDENT}(?:\\s*:\\s*(${IDENT}))?`),
          );
          if (item) {
            push({
              name: item[1] ?? part.replace(/^\.\.\./, '').match(new RegExp(`^${IDENT}`))?.[0] ?? part,
              kind: declKind === 'const' ? 'const' : 'variable',
              isDeprecated: deprecated,
              line,
            });
          }
        }
        continue;
      }
      const nameMatch = declarator.match(new RegExp(`^(${IDENT})`));
      if (!nameMatch) {
        continue;
      }
      const name = nameMatch[1];
      const eqAt = declarator.indexOf('=', name.length);
      const arrow =
        eqAt !== -1 && declarator[eqAt + 1] !== '>'
          ? arrowSignature(declarator, eqAt + 1)
          : undefined;
      // A declare-only const (no value) is still a constant.
      push({
        name,
        kind: arrow ? 'function' : declKind === 'const' ? 'const' : 'variable',
        isAsync: arrow?.isAsync,
        isDeprecated: deprecated,
        params: arrow?.params,
        paramCount: arrow?.params.length,
        returnType: arrow?.returnType,
        line,
      });
    }
  }

  // CommonJS: exports.foo = … / module.exports = { a, b }
  const cjsRe = new RegExp(
    `(?:^|[;\\n{}])[ \\t]*(?:module\\.)?exports\\.(${IDENT})\\s*=`,
    'g',
  );
  while ((match = cjsRe.exec(masked)) !== null) {
    const arrow = arrowSignature(masked, match.index + match[0].length);
    push({
      name: match[1],
      kind: arrow ? 'function' : 'export',
      isAsync: arrow?.isAsync,
      params: arrow?.params,
      paramCount: arrow?.params.length,
      returnType: arrow?.returnType,
      line: matchLine(starts, match),
    });
  }
  const cjsObj = /(?:^|[;\n{}])[ \t]*module\.exports\s*=\s*\{([^}]*)\}/g;
  while ((match = cjsObj.exec(masked)) !== null) {
    for (const part of splitTopLevel(match[1])) {
      const item = part.match(new RegExp(`^(${IDENT})(?:\\s*:\\s*(${IDENT}))?`));
      if (item) {
        push(
          fromLocal(item[1], item[2] ?? item[1], matchLine(starts, match)),
        );
      }
    }
  }

  entries.sort((a, b) => a.line - b.line);
  return {
    entries,
    total: entries.length,
    defaultExport: entries.find((entry) => entry.isDefault),
    isPython: false,
  };
}

function pythonDocstringDeprecated(lines: string[], from: number): boolean {
  for (let i = from; i < Math.min(lines.length, from + 6); i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      continue;
    }
    const quote = trimmed.startsWith('"""')
      ? '"""'
      : trimmed.startsWith("'''")
        ? "'''"
        : undefined;
    if (!quote) {
      return false;
    }
    let doc = trimmed.slice(3);
    let j = i;
    while (!doc.includes(quote) && j + 1 < lines.length && j < i + 12) {
      j++;
      doc += `\n${lines[j]}`;
    }
    return /\bdeprecated\b/i.test(doc);
  }
  return false;
}

function analysePython(text: string): ApiSurface {
  const lines = text.split('\n');
  const decls = new Map<string, ApiExport>();
  const imports = new Map<string, string>();
  let pendingDeprecated = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s/.test(line) || !line.trim() || line.trim().startsWith('#')) {
      continue;
    }
    if (/^@/.test(line)) {
      if (/deprecated/i.test(line)) {
        pendingDeprecated = true;
      }
      continue;
    }
    const deprecated = pendingDeprecated;
    pendingDeprecated = false;

    const fromImport = line.match(
      /^from\s+([\w.]+)\s+import\s+(.+)$/,
    );
    if (fromImport) {
      const names = fromImport[2].replace(/[()]/g, '');
      for (const part of names.split(',')) {
        const item = part.trim().match(/^([\w]+)(?:\s+as\s+([\w]+))?$/);
        if (item) {
          imports.set(item[2] ?? item[1], fromImport[1]);
        }
      }
      continue;
    }
    const plainImport = line.match(/^import\s+(.+)$/);
    if (plainImport) {
      for (const part of plainImport[1].split(',')) {
        const item = part.trim().match(/^([\w.]+)(?:\s+as\s+([\w]+))?$/);
        if (item) {
          imports.set(item[2] ?? item[1].split('.')[0], item[1]);
        }
      }
      continue;
    }

    const def = line.match(/^(async\s+)?def\s+([A-Za-z_]\w*)\s*\(/);
    if (def) {
      // Join continuation lines until the parameter list
      // closes, so multiline signatures still read.
      let joined = line;
      let j = i;
      while (
        (joined.match(/\(/g)?.length ?? 0) >
          (joined.match(/\)/g)?.length ?? 0) &&
        j + 1 < lines.length
      ) {
        j++;
        joined += `\n${lines[j]}`;
      }
      const open = joined.indexOf('(');
      const parens = readParens(blankNoise(joined), open);
      const params = parens ? paramNames(parens.inner, true) : [];
      decls.set(def[2], {
        name: def[2],
        kind: 'function',
        isAsync: Boolean(def[1]),
        isDeprecated:
          deprecated || pythonDocstringDeprecated(lines, j + 1),
        params,
        paramCount: params.length,
        returnType: parens
          ? returnTypeAfter(joined, parens.end, true)
          : undefined,
        line: i + 1,
      });
      continue;
    }

    const cls = line.match(/^class\s+([A-Za-z_]\w*)\s*(?:\(([^)]*)\))?\s*:/);
    if (cls) {
      const bases = (cls[2] ?? '')
        .split(',')
        .map((base) => base.trim().split('=')[0].trim())
        .filter((base) => /^[\w.]+$/.test(base) && base !== 'object')
        .slice(0, 4);
      decls.set(cls[1], {
        name: cls[1],
        kind: 'class',
        isDeprecated: deprecated || pythonDocstringDeprecated(lines, i + 1),
        extendsNames: bases.length ? bases : undefined,
        line: i + 1,
      });
      continue;
    }

    const assign = line.match(
      /^([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)/,
    );
    if (assign && assign[1] !== '__all__') {
      const name = assign[1];
      decls.set(name, {
        name,
        kind: /^[A-Z][A-Z0-9_]*$/.test(name) ? 'const' : 'variable',
        isDeprecated: deprecated,
        line: i + 1,
      });
    }
  }

  // __all__ = ["a", "b"] (possibly +=, possibly multiline)
  const allNames: string[] = [];
  const allSeen = new Set<string>();
  const allRe = /^__all__\s*(?::[^=\n]+)?\+?=\s*[[(]([\s\S]*?)[\])]/gm;
  let match: RegExpExecArray | null;
  while ((match = allRe.exec(text)) !== null) {
    const stringRe = /['"]([^'"]+)['"]/g;
    let item: RegExpExecArray | null;
    while ((item = stringRe.exec(match[1])) !== null) {
      if (!allSeen.has(item[1])) {
        allSeen.add(item[1]);
        allNames.push(item[1]);
      }
    }
  }

  let entries: ApiExport[];
  if (allNames.length > 0) {
    entries = allNames.map((name) => {
      const decl = decls.get(name);
      if (decl) {
        return decl;
      }
      const source = imports.get(name);
      if (source) {
        return {
          name,
          kind: 're-export' as ApiExportKind,
          source: cleanExportSource(source),
          line: 1,
        };
      }
      return { name, kind: 'export' as ApiExportKind, line: 1 };
    });
  } else {
    entries = [...decls.values()].filter(
      (entry) =>
        !entry.name.startsWith('_') &&
        (entry.kind === 'function' ||
          entry.kind === 'class' ||
          entry.kind === 'const'),
    );
    entries.sort((a, b) => a.line - b.line);
  }

  const safeEntries = entries.map((entry) => ({
    ...entry,
    name: redactSecrets(entry.name, []),
    source: entry.source ? redactSecrets(entry.source, []) : undefined,
  }));
  return {
    entries: safeEntries,
    total: safeEntries.length,
    isPython: true,
    fromAll: allNames.length > 0,
  };
}

export function isPythonApiSource(
  languageId: string | undefined,
  fileName: string | undefined,
): boolean {
  if (languageId) {
    return languageId === 'python';
  }
  return /\.pyw?$/i.test(fileName ?? '');
}

export function analyseApiSurface(
  text: string,
  python = false,
): ApiSurface {
  return python ? analysePython(text) : analyseTypeScript(text);
}

const KIND_LABEL_EN: Record<ApiExportKind, string> = {
  function: 'Functions',
  class: 'Classes',
  const: 'Constants',
  variable: 'Variables',
  interface: 'Interfaces',
  type: 'Types',
  enum: 'Enums',
  namespace: 'Namespaces',
  're-export': 'Re-exports',
  export: 'Other exports',
  default: 'Default export',
};

const KIND_ORDER: ApiExportKind[] = [
  'function',
  'class',
  'const',
  'variable',
  'interface',
  'type',
  'enum',
  'namespace',
  're-export',
  'export',
  'default',
];

const HEURISTIC_EN =
  'This is a heuristic reading of the export statements, ' +
  'not a type checker, so inferred types are not shown.';
const HEURISTIC_PY_EN =
  'This is a heuristic reading of the public names, ' +
  'not a type checker, so inferred types are not shown.';
const HEURISTIC_HI =
  'यह export statements को पढ़कर लगाया गया heuristic अनुमान है, ' +
  'type checker नहीं है, इसलिए inferred types नहीं दिखाए गए हैं।';

function describeEntry(entry: ApiExport, language: ApiSurfaceLanguage): string {
  let text = entry.name;
  if (entry.kind === 'function' || entry.params) {
    const params = entry.params ?? [];
    const shown = params.slice(0, API_PARAM_CAP);
    const rest = params.length - shown.length;
    text += `(${shown.join(', ')}${rest > 0 ? `, and ${rest} more` : ''})`;
    if (entry.isAsync) {
      text = language === 'hi' ? `async ${text}` : `async ${text}`;
    }
    if (entry.returnType) {
      text +=
        language === 'hi'
          ? `, ${entry.returnType} लौटाता है`
          : ` returns ${entry.returnType}`;
    }
  }
  if (entry.extendsNames?.length) {
    text +=
      language === 'hi'
        ? ` (${entry.extendsNames.join(', ')} से)`
        : ` (extends ${entry.extendsNames.join(', ')})`;
  }
  if (entry.kind === 're-export' && entry.source) {
    text += language === 'hi' ? `, ${entry.source} से` : ` from ${entry.source}`;
  }
  if (entry.isDefault) {
    text += language === 'hi' ? ' (default export)' : ' (the default export)';
  }
  if (entry.isDeprecated) {
    text += language === 'hi' ? ' (deprecated)' : ' (deprecated)';
  }
  return text;
}

export function formatNoFileForApiSurface(
  language: ApiSurfaceLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई file खुली नहीं है, इसलिए उसका public API नहीं बता सकता।'
    : 'No file is open, so I cannot read its public API.';
}

function formatEmpty(
  surface: ApiSurface,
  fileName: string,
  language: ApiSurfaceLanguage,
): string {
  if (language === 'hi') {
    return (
      `${fileName} में कोई export नहीं मिला, इसलिए बताने के लिए ` +
      `कोई public API नहीं है। ${HEURISTIC_HI}`
    );
  }
  return (
    `I found no exports in ${fileName}, so there is no ` +
    `public API surface to report. ` +
    (surface.isPython ? HEURISTIC_PY_EN : HEURISTIC_EN)
  );
}

export function formatApiSurface(
  surface: ApiSurface,
  fileName: string,
  language: ApiSurfaceLanguage = 'en',
): string {
  fileName = redactSecrets(fileName, []);
  if (surface.total === 0) {
    return formatEmpty(surface, fileName, language);
  }
  const groups: string[] = [];
  for (const kind of KIND_ORDER) {
    const inKind = surface.entries.filter((entry) => entry.kind === kind);
    if (inKind.length === 0) {
      continue;
    }
    const shown = inKind.slice(0, API_GROUP_CAP);
    const rest = inKind.length - shown.length;
    const list = shown.map((entry) => describeEntry(entry, language)).join('; ');
    const remainder =
      rest > 0
        ? language === 'hi'
          ? `; और ${rest} और`
          : `; and ${rest} more`
        : '';
    groups.push(`${KIND_LABEL_EN[kind]} (${inKind.length}): ${list}${remainder}.`);
  }
  if (language === 'hi') {
    return (
      `${fileName} का public API: कुल ${surface.total} exports` +
      `${surface.fromAll ? ' (__all__ से)' : ''}। ` +
      `${groups.join(' ')} ${HEURISTIC_HI}`
    );
  }
  return (
    `Public API of ${fileName}: ${surface.total} ` +
    `export${surface.total === 1 ? '' : 's'}` +
    `${surface.fromAll ? ' (from __all__)' : ''}. ` +
    `${groups.join(' ')} ` +
    (surface.isPython ? HEURISTIC_PY_EN : HEURISTIC_EN)
  );
}

export function formatExportedFunctions(
  surface: ApiSurface,
  fileName: string,
  language: ApiSurfaceLanguage = 'en',
): string {
  fileName = redactSecrets(fileName, []);
  const functions = surface.entries.filter(
    (entry) => entry.kind === 'function',
  );
  if (functions.length === 0) {
    if (language === 'hi') {
      return (
        `${fileName} कोई function export नहीं करता` +
        `${surface.total > 0 ? `, हालांकि कुल ${surface.total} exports हैं` : ''}। ` +
        HEURISTIC_HI
      );
    }
    return (
      `${fileName} exports no functions` +
      `${surface.total > 0 ? `, though it has ${surface.total} other export${surface.total === 1 ? '' : 's'}` : ''}. ` +
      (surface.isPython ? HEURISTIC_PY_EN : HEURISTIC_EN)
    );
  }
  const shown = functions.slice(0, API_FUNCTION_LIST_CAP);
  const rest = functions.length - shown.length;
  const list = shown.map((entry) => describeEntry(entry, language)).join('; ');
  if (language === 'hi') {
    return (
      `${fileName} ${functions.length} functions export करता है: ` +
      `${list}${rest > 0 ? `; और ${rest} और` : ''}। ${HEURISTIC_HI}`
    );
  }
  return (
    `${fileName} exports ${functions.length} ` +
    `function${functions.length === 1 ? '' : 's'}: ${list}` +
    `${rest > 0 ? `; and ${rest} more` : ''}. ` +
    (surface.isPython ? HEURISTIC_PY_EN : HEURISTIC_EN)
  );
}

export function formatDefaultExport(
  surface: ApiSurface,
  fileName: string,
  language: ApiSurfaceLanguage = 'en',
): string {
  fileName = redactSecrets(fileName, []);
  const fallback = surface.defaultExport;
  if (!fallback) {
    if (language === 'hi') {
      return surface.isPython
        ? `${fileName} का कोई default export नहीं है; Python modules में default export नहीं होता। ${HEURISTIC_HI}`
        : `${fileName} का कोई default export नहीं है; इसके ${surface.total} exports सभी named हैं। ${HEURISTIC_HI}`;
    }
    return surface.isPython
      ? `${fileName} has no default export; Python modules do not have one. ${HEURISTIC_PY_EN}`
      : `${fileName} has no default export; all ${surface.total} of its exports are named. ${HEURISTIC_EN}`;
  }
  const kindWord =
    fallback.kind === 'default' ? 'value' : fallback.kind;
  if (language === 'hi') {
    return (
      `${fileName} का default export ${describeEntry(fallback, language)} है, ` +
      `एक ${kindWord}, line ${fallback.line} पर। ${HEURISTIC_HI}`
    );
  }
  return (
    `The default export of ${fileName} is ` +
    `${describeEntry(fallback, language)}, a ${kindWord} ` +
    `at line ${fallback.line}. ${HEURISTIC_EN}`
  );
}
