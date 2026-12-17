/**
 * Tiltfile reader — pure TypeScript, no VS Code dependency.
 * Parses a Tiltfile statically (a focused Starlark scanner:
 * top-level calls such as docker_build / custom_build,
 * k8s_yaml, k8s_resource, local_resource, helm, load,
 * extension_repo and allow_k8s_contexts, with kwargs,
 * string/list/dict literals and comments) and speaks their
 * shape: the images built with their contexts, the
 * Kubernetes YAML files and helm charts named, the local
 * resources, port forwards, allowed contexts and loaded
 * extensions. Calls inside a def body are not read (a
 * helper defines nothing by being read); calls under an
 * if/for are read, since conditional resources are still
 * resources. Simple string/list variables are resolved,
 * never evaluated beyond that.
 *
 * Read-only by construction: tilt is never run, no cluster
 * is contacted and nothing is rendered or fetched. URLs
 * are spoken as host only (credentials, path and query
 * dropped), secret-looking kwarg / dict / assignment
 * values are hidden, names only, and a serve_cmd / cmd is
 * summarized as its first program, never read in full.
 * Unbalanced brackets or unterminated strings are warned
 * about by line, never half-read silently.
 */

import { isSecretVariableName } from './makefilePure';

export type TiltLanguage = 'en' | 'hi';

export const TILT_EXPLAIN_CAP = 8;
export const TILT_LIST_CAP = 12;

/** One parsed Starlark value; secret values never reach here. */
export type TiltValue =
  | { kind: 'string'; value: string }
  | { kind: 'number'; value: string }
  | { kind: 'bool'; value: boolean }
  | { kind: 'none' }
  | { kind: 'hidden' }
  | { kind: 'list'; items: TiltValue[] }
  | { kind: 'dict'; entries: { key?: string; value: TiltValue }[] }
  | {
      kind: 'call';
      name: string;
      args: TiltValue[];
      kwargs: Map<string, TiltValue>;
    }
  | {
      kind: 'expr';
      strings: string[];
      calls: string[];
      idents: string[];
    };

export interface TiltImage {
  /** docker_build or custom_build. */
  kind: string;
  ref?: string;
  /** True when the ref came from a variable we could not read. */
  refFromVariable: boolean;
  context?: string;
  dockerfile?: string;
  /** custom_build command, first program only. */
  commandProgram?: string;
  depsCount: number;
  /** live_update step names, e.g. sync / run (content unread). */
  liveUpdateSteps: string[];
  hiddenAttrs: string[];
}

export interface TiltK8sYaml {
  files: string[];
  /** Helm charts whose output feeds k8s_yaml. */
  helmCharts: string[];
  fromBlob: boolean;
  fromVariable: boolean;
}

export interface TiltK8sResource {
  name?: string;
  newName?: string;
  portForwards: string[];
  resourceDeps: string[];
  labels: string[];
}

export interface TiltLocalResource {
  name?: string;
  /** serve_cmd summarized as its first program. */
  serveProgram?: string;
  /** cmd summarized as its first program. */
  cmdProgram?: string;
  deps: string[];
  resourceDeps: string[];
  labels: string[];
  hiddenAttrs: string[];
}

export interface TiltHelm {
  chart?: string;
  name?: string;
  namespace?: string;
}

export interface TiltLoad {
  label: string;
  symbols: string[];
}

export interface TiltInfo {
  images: TiltImage[];
  k8sYaml: TiltK8sYaml[];
  k8sResources: TiltK8sResource[];
  localResources: TiltLocalResource[];
  helm: TiltHelm[];
  loads: TiltLoad[];
  extensionRepos: { name?: string; host?: string }[];
  allowContexts: string[];
  /** Other top-level call names, noted not read in detail. */
  otherCalls: string[];
  /** Attribute / variable names whose values were hidden. */
  hiddenAttrs: string[];
  /** Line numbers that did not parse cleanly. */
  malformed: number[];
}

export function isTiltfileName(name: string): boolean {
  return name === 'Tiltfile';
}

/**
 * Speakable form of one string literal: a URL becomes its
 * host only, a bare 64-hex hash and a secret-looking
 * assignment are hidden, and anything long is truncated.
 * Applied to every string we keep, so credentials in a
 * URL can never be spoken.
 */
export function sanitizeTiltString(value: string): string {
  const trimmed = value.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return 'hidden hash';
  }
  if (/(?:password|passwd|secret|token|api[_-]?key)\s*=/i.test(trimmed)) {
    return 'hidden value';
  }
  const url = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/(?:[^/@\s]*@)?([^/:\s?#]+)/.exec(
    trimmed,
  );
  if (url && !trimmed.startsWith('ext://')) {
    return url[1];
  }
  return value.length > 80 ? `${value.slice(0, 80)}…` : value;
}

/**
 * Sanitizing applied when a string literal is stored: URL
 * host, hash and length only. Secret-assignment hiding is
 * applied again at every spoken exit point (stringArg,
 * stringList, port forwards, YAML files), so a serve_cmd
 * like "DB_PASSWORD=… pg_ctl start" can still be
 * summarized as pg_ctl without the secret being kept in
 * any spoken field.
 */
function sanitizeStoredString(value: string): string {
  const trimmed = value.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return 'hidden hash';
  }
  const url = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/(?:[^/@\s]*@)?([^/:\s?#]+)/.exec(
    trimmed,
  );
  if (url && !trimmed.startsWith('ext://')) {
    return url[1];
  }
  return value.length > 200 ? `${value.slice(0, 200)}…` : value;
}

interface Token {
  kind: 'ident' | 'string' | 'number' | 'punct';
  value: string;
  line: number;
  col: number;
}

/**
 * Tokenize Starlark source. Handles # comments, single /
 * double / triple quoted strings with escapes (and r/b
 * prefixes), identifiers, numbers and punctuation.
 * Unterminated strings and unbalanced brackets land in
 * `malformed` by line instead of being guessed at.
 */
export function scanTilt(text: string): {
  tokens: Token[];
  malformed: number[];
} {
  const tokens: Token[] = [];
  const malformed: number[] = [];
  let i = 0;
  let line = 1;
  let lineStart = 0;

  const peek = (offset = 0): string => text[i + offset] ?? '';
  const advance = (count = 1): void => {
    for (let n = 0; n < count && i < text.length; n++) {
      if (text[i] === '\n') {
        line += 1;
        lineStart = i + 1;
      }
      i += 1;
    }
  };

  while (i < text.length) {
    const ch = peek();
    if (/\s/.test(ch)) {
      advance();
      continue;
    }
    if (ch === '#') {
      while (i < text.length && peek() !== '\n') {
        advance();
      }
      continue;
    }
    const startLine = line;
    const col = i - lineStart;
    const prefix =
      /[rRbB]/.test(ch) && (peek(1) === '"' || peek(1) === "'") ? ch : '';
    const quoteAt = prefix ? peek(1) : ch;
    if (quoteAt === '"' || quoteAt === "'") {
      const raw = prefix.toLowerCase() === 'r';
      if (prefix) {
        advance();
      }
      const quote = peek();
      const triple = peek(1) === quote && peek(2) === quote;
      advance(triple ? 3 : 1);
      let value = '';
      let closed = false;
      while (i < text.length) {
        if (
          triple
            ? peek() === quote && peek(1) === quote && peek(2) === quote
            : peek() === quote
        ) {
          advance(triple ? 3 : 1);
          closed = true;
          break;
        }
        if (!triple && peek() === '\n') {
          break;
        }
        if (!raw && peek() === '\\' && i + 1 < text.length) {
          const escaped = peek(1);
          value +=
            escaped === 'n'
              ? '\n'
              : escaped === 't'
                ? '\t'
                : escaped === 'r'
                  ? '\r'
                  : escaped;
          advance(2);
          continue;
        }
        value += peek();
        advance();
      }
      if (!closed) {
        malformed.push(startLine);
      }
      tokens.push({ kind: 'string', value, line: startLine, col });
      continue;
    }
    const ident = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i));
    if (ident) {
      tokens.push({ kind: 'ident', value: ident[0], line: startLine, col });
      advance(ident[0].length);
      continue;
    }
    const number = /^[0-9][0-9A-Za-z._]*/.exec(text.slice(i));
    if (number) {
      tokens.push({ kind: 'number', value: number[0], line: startLine, col });
      advance(number[0].length);
      continue;
    }
    const two = text.slice(i, i + 2);
    if (['==', '!=', '<=', '>=', '**', '//', '+=', '-='].includes(two)) {
      tokens.push({ kind: 'punct', value: two, line: startLine, col });
      advance(2);
      continue;
    }
    tokens.push({ kind: 'punct', value: ch, line: startLine, col });
    advance();
  }

  const stack: { ch: string; line: number }[] = [];
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  for (const token of tokens) {
    if (token.kind !== 'punct') {
      continue;
    }
    if (['(', '[', '{'].includes(token.value)) {
      stack.push({ ch: token.value, line: token.line });
    } else if (pairs[token.value]) {
      if (stack.at(-1)?.ch === pairs[token.value]) {
        stack.pop();
      } else {
        malformed.push(token.line);
      }
    }
  }
  for (const open of stack) {
    malformed.push(open.line);
  }
  return { tokens, malformed };
}

interface Call {
  name: string;
  args: TiltValue[];
  kwargs: Map<string, TiltValue>;
  line: number;
}

const KNOWN_CALLS = new Set([
  'docker_build',
  'custom_build',
  'k8s_yaml',
  'k8s_resource',
  'local_resource',
  'helm',
  'load',
  'extension_repo',
  'allow_k8s_contexts',
]);

/** Recursive-descent over the token stream. */
class TiltParser {
  private pos = 0;
  readonly hiddenAttrs = new Set<string>();
  /** Simple string/list variables, resolved not evaluated. */
  private readonly variables = new Map<string, TiltValue>();

  constructor(private readonly tokens: Token[]) {}

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.pos + offset];
  }

  private next(): Token | undefined {
    const token = this.tokens[this.pos];
    this.pos += 1;
    return token;
  }

  private atPunct(value: string): boolean {
    const token = this.peek();
    return token?.kind === 'punct' && token.value === value;
  }

  private eatPunct(value: string): boolean {
    if (this.atPunct(value)) {
      this.pos += 1;
      return true;
    }
    return false;
  }

  private skipBalanced(open: string, close: string): void {
    if (!this.eatPunct(open)) {
      return;
    }
    let depth = 1;
    while (this.pos < this.tokens.length && depth > 0) {
      const token = this.next();
      if (token?.kind === 'punct' && token.value === open) {
        depth += 1;
      } else if (token?.kind === 'punct' && token.value === close) {
        depth -= 1;
      }
    }
  }

  /** Resolve a bare identifier to a simple variable's value. */
  private resolve(value: TiltValue): TiltValue {
    if (value.kind === 'expr' && value.idents.length === 1) {
      return this.variables.get(value.idents[0]) ?? value;
    }
    return value;
  }

  parseValue(): TiltValue {
    let value = this.parsePrimary();
    for (;;) {
      const token = this.peek();
      if (!token) {
        return this.resolve(value);
      }
      if (token.kind === 'punct' && token.value === '.') {
        const parts = this.exprParts(value);
        this.next();
        const attr = this.next();
        if (attr?.kind === 'ident') {
          parts.idents.push(attr.value);
          if (this.atPunct('(')) {
            const call = this.parseCallArgs(attr.value, attr.line);
            parts.calls.push(attr.value);
            parts.strings.push(...valueStrings(callValue(call)));
          }
        }
        value = { kind: 'expr', ...parts };
        continue;
      }
      if (token.kind === 'punct' && token.value === '[') {
        const parts = this.exprParts(value);
        this.next();
        const index = this.parseValue();
        parts.strings.push(...valueStrings(index));
        this.eatPunct(']');
        value = { kind: 'expr', ...parts };
        continue;
      }
      if (
        token.kind === 'punct' &&
        ['+', '-', '*', '/', '//', '%', '**'].includes(token.value)
      ) {
        const parts = this.exprParts(value);
        this.next();
        const rhs = this.parsePrimary();
        const rhsParts = this.exprParts(rhs);
        parts.strings.push(...rhsParts.strings);
        parts.calls.push(...rhsParts.calls);
        parts.idents.push(...rhsParts.idents);
        value = { kind: 'expr', ...parts };
        continue;
      }
      return this.resolve(value);
    }
  }

  private exprParts(value: TiltValue): {
    strings: string[];
    calls: string[];
    idents: string[];
  } {
    if (value.kind === 'expr') {
      return {
        strings: [...value.strings],
        calls: [...value.calls],
        idents: [...value.idents],
      };
    }
    if (value.kind === 'call') {
      return { strings: valueStrings(value), calls: [value.name], idents: [] };
    }
    return { strings: valueStrings(value), calls: [], idents: [] };
  }

  private parsePrimary(): TiltValue {
    const token = this.next();
    if (!token) {
      return { kind: 'none' };
    }
    if (token.kind === 'string') {
      return { kind: 'string', value: sanitizeStoredString(token.value) };
    }
    if (token.kind === 'number') {
      return { kind: 'number', value: token.value };
    }
    if (token.kind === 'ident') {
      if (token.value === 'True' || token.value === 'False') {
        return { kind: 'bool', value: token.value === 'True' };
      }
      if (token.value === 'None') {
        return { kind: 'none' };
      }
      if (this.atPunct('(')) {
        return callValue(this.parseCallArgs(token.value, token.line));
      }
      return { kind: 'expr', strings: [], calls: [], idents: [token.value] };
    }
    if (token.value === '[') {
      const items: TiltValue[] = [];
      while (this.pos < this.tokens.length && !this.atPunct(']')) {
        items.push(this.parseValue());
        if (this.peek()?.kind === 'ident' && this.peek()?.value === 'for') {
          const strings = items.flatMap((item) => valueStrings(item));
          let depth = 1;
          while (this.pos < this.tokens.length && depth > 0) {
            const inner = this.next();
            if (inner?.kind === 'punct' && inner.value === '[') {
              depth += 1;
            } else if (inner?.kind === 'punct' && inner.value === ']') {
              depth -= 1;
            } else if (inner?.kind === 'string') {
              strings.push(sanitizeStoredString(inner.value));
            }
          }
          return { kind: 'expr', strings, calls: [], idents: [] };
        }
        if (!this.eatPunct(',')) {
          break;
        }
      }
      this.eatPunct(']');
      return { kind: 'list', items };
    }
    if (token.value === '{') {
      const entries: { key?: string; value: TiltValue }[] = [];
      while (this.pos < this.tokens.length && !this.atPunct('}')) {
        const key = this.parseValue();
        if (this.eatPunct(':')) {
          const entryValue = this.parseValue();
          const keyName = key.kind === 'string' ? key.value : undefined;
          if (keyName && isSecretVariableName(keyName)) {
            this.hiddenAttrs.add(keyName);
            entries.push({ key: keyName, value: { kind: 'hidden' } });
          } else {
            entries.push({ key: keyName, value: entryValue });
          }
        } else {
          entries.push({ value: key });
        }
        if (!this.eatPunct(',')) {
          break;
        }
      }
      this.eatPunct('}');
      return { kind: 'dict', entries };
    }
    if (token.value === '(') {
      const first = this.parseValue();
      if (this.atPunct(',')) {
        const items = [first];
        while (this.eatPunct(',')) {
          if (this.atPunct(')')) {
            break;
          }
          items.push(this.parseValue());
        }
        this.eatPunct(')');
        return { kind: 'list', items };
      }
      this.eatPunct(')');
      return first;
    }
    if (token.value === '-') {
      const inner = this.parsePrimary();
      return inner.kind === 'number'
        ? { kind: 'number', value: `-${inner.value}` }
        : inner;
    }
    return { kind: 'expr', strings: [], calls: [], idents: [] };
  }

  /** Arguments of a call; the current token is '('. */
  parseCallArgs(name: string, line: number): Call {
    const args: TiltValue[] = [];
    const kwargs = new Map<string, TiltValue>();
    this.eatPunct('(');
    while (this.pos < this.tokens.length && !this.atPunct(')')) {
      const token = this.peek();
      const after = this.peek(1);
      if (
        token?.kind === 'ident' &&
        after?.kind === 'punct' &&
        after.value === '='
      ) {
        this.next();
        this.next();
        const value = this.parseValue();
        if (isSecretVariableName(token.value)) {
          this.hiddenAttrs.add(token.value);
          kwargs.set(token.value, { kind: 'hidden' });
        } else {
          kwargs.set(token.value, value);
        }
      } else if (token?.kind === 'punct' && token.value === '*') {
        this.next();
        this.eatPunct('*');
        args.push(this.parseValue());
      } else {
        args.push(this.parseValue());
      }
      if (!this.eatPunct(',')) {
        break;
      }
    }
    this.eatPunct(')');
    return { name, args, kwargs, line };
  }

  /**
   * Statements worth reading: known Tilt calls at any
   * indentation outside a def body (conditional resources
   * count), other calls and assignments at the top level.
   * A def body defines nothing by being read, so its lines
   * are skipped whole.
   */
  statements(): Call[] {
    const calls: Call[] = [];
    // Lines belonging to a def body: indented past the def.
    const defBodyLines = new Set<number>();
    const firstColByLine = new Map<number, number>();
    for (const token of this.tokens) {
      if (!firstColByLine.has(token.line)) {
        firstColByLine.set(token.line, token.col);
      }
    }
    for (let idx = 0; idx < this.tokens.length; idx++) {
      const token = this.tokens[idx];
      if (token.kind === 'ident' && token.value === 'def') {
        for (let line = token.line + 1; ; line++) {
          const col = firstColByLine.get(line);
          if (col === undefined) {
            // Blank or comment-only line: part of the body
            // only if a deeper line follows; keep scanning
            // a little, then stop.
            const ahead = [1, 2, 3].some((n) => {
              const c = firstColByLine.get(line + n);
              return c !== undefined && c > token.col;
            });
            if (!ahead) {
              break;
            }
            continue;
          }
          if (col <= token.col) {
            break;
          }
          defBodyLines.add(line);
        }
      }
    }

    while (this.pos < this.tokens.length) {
      const token = this.peek();
      if (!token) {
        break;
      }
      if (defBodyLines.has(token.line)) {
        this.pos += 1;
        continue;
      }
      if (token.kind === 'ident' && token.value === 'def') {
        this.next();
        this.next(); // name
        if (this.atPunct('(')) {
          this.skipBalanced('(', ')');
        }
        continue;
      }
      if (token.kind === 'ident') {
        const after = this.peek(1);
        if (after?.kind === 'punct' && after.value === '(') {
          if (KNOWN_CALLS.has(token.value) || token.col === 0) {
            this.next();
            calls.push(this.parseCallArgs(token.value, token.line));
          } else {
            this.pos += 1;
          }
          continue;
        }
        if (
          token.col === 0 &&
          after?.kind === 'punct' &&
          after.value === '='
        ) {
          this.next();
          this.next();
          const value = this.parseValue();
          if (isSecretVariableName(token.value)) {
            this.hiddenAttrs.add(token.value);
          } else if (value.kind === 'string' || value.kind === 'list') {
            this.variables.set(token.value, value);
          } else if (value.kind === 'call' && value.name === 'helm') {
            calls.push({
              name: 'helm',
              args: value.args,
              kwargs: value.kwargs,
              line: token.line,
            });
          }
          continue;
        }
        if (
          token.col === 0 &&
          after?.kind === 'punct' &&
          after.value === '.'
        ) {
          const value = this.parseValue();
          if (value.kind === 'expr' && value.calls.length > 0) {
            calls.push({
              name: value.calls.at(-1) ?? '',
              args: [],
              kwargs: new Map(),
              line: token.line,
            });
          }
          continue;
        }
        this.pos += 1;
        continue;
      }
      this.pos += 1;
    }
    return calls;
  }
}

function callValue(call: Call): TiltValue {
  return {
    kind: 'call',
    name: call.name,
    args: call.args,
    kwargs: call.kwargs,
  };
}

/** Every string literal inside a value, sanitized. */
export function tiltValueStrings(value: TiltValue): string[] {
  return valueStrings(value);
}

function valueStrings(value: TiltValue): string[] {
  switch (value.kind) {
    case 'string':
      return [value.value];
    case 'list':
      return value.items.flatMap((item) => valueStrings(item));
    case 'dict':
      return value.entries.flatMap((entry) => valueStrings(entry.value));
    case 'call':
      return [
        ...value.args.flatMap((arg) => valueStrings(arg)),
        ...[...value.kwargs.values()].flatMap((arg) => valueStrings(arg)),
      ];
    case 'expr':
      return [...value.strings];
    default:
      return [];
  }
}

function stringArg(
  call: Call,
  index: number,
  kwarg?: string,
): string | undefined {
  const value =
    (kwarg ? call.kwargs.get(kwarg) : undefined) ?? call.args[index];
  return value?.kind === 'string'
    ? sanitizeTiltString(value.value)
    : undefined;
}

function stringList(value: TiltValue | undefined): string[] {
  if (!value) {
    return [];
  }
  if (value.kind === 'string') {
    return [sanitizeTiltString(value.value)];
  }
  if (value.kind === 'list') {
    return value.items.flatMap((item) =>
      item.kind === 'string' ? [sanitizeTiltString(item.value)] : [],
    );
  }
  return [];
}

function hiddenOf(call: Call): string[] {
  return [...call.kwargs.entries()]
    .filter(([, value]) => value.kind === 'hidden')
    .map(([name]) => name);
}

/**
 * A shell command summarized as its first program: leading
 * VAR=value assignments are skipped (and never spoken),
 * the rest of the command is not read out.
 */
export function firstProgram(
  value: TiltValue | undefined,
): string | undefined {
  if (!value) {
    return undefined;
  }
  if (value.kind === 'list') {
    const first = value.items.find((item) => item.kind === 'string');
    return first?.kind === 'string'
      ? sanitizeTiltString(first.value.split(/\s+/)[0])
      : undefined;
  }
  if (value.kind !== 'string') {
    return undefined;
  }
  const words = value.value.trim().split(/\s+/).filter(Boolean);
  for (const word of words) {
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) {
      continue;
    }
    return sanitizeTiltString(word);
  }
  return undefined;
}

function liveUpdateSteps(value: TiltValue | undefined): string[] {
  if (value?.kind !== 'list') {
    return [];
  }
  return value.items.map((item) =>
    item.kind === 'call' ? item.name : 'step',
  );
}

function portForwards(value: TiltValue | undefined): string[] {
  const items =
    value?.kind === 'list' ? value.items : value ? [value] : [];
  const forwards: string[] = [];
  for (const item of items) {
    if (item.kind === 'number' || item.kind === 'string') {
      forwards.push(sanitizeTiltString(item.value));
    } else if (item.kind === 'call' && item.name === 'port_forward') {
      const local = item.args[0];
      const container = item.args[1] ?? item.kwargs.get('container_port');
      const name = item.kwargs.get('name');
      const localText =
        local?.kind === 'number' || local?.kind === 'string'
          ? local.value
          : undefined;
      if (!localText) {
        continue;
      }
      const containerText =
        container?.kind === 'number' || container?.kind === 'string'
          ? container.value
          : undefined;
      const label =
        containerText && containerText !== localText
          ? `${localText} to ${containerText}`
          : localText;
      forwards.push(
        name?.kind === 'string' ? `${label} (${name.value})` : label,
      );
    }
  }
  return forwards;
}

function helmOf(call: Call): TiltHelm {
  return {
    chart: stringArg(call, 0, 'path'),
    name: stringArg(call, -1, 'name'),
    namespace: stringArg(call, -1, 'namespace'),
  };
}

/** Parse Tiltfile text into its spoken shape. Never runs tilt. */
export function parseTilt(text: string): TiltInfo {
  const { tokens, malformed } = scanTilt(text);
  const parser = new TiltParser(tokens);
  const calls = parser.statements();
  const info: TiltInfo = {
    images: [],
    k8sYaml: [],
    k8sResources: [],
    localResources: [],
    helm: [],
    loads: [],
    extensionRepos: [],
    allowContexts: [],
    otherCalls: [],
    hiddenAttrs: [],
    malformed,
  };

  for (const call of calls) {
    switch (call.name) {
      case 'docker_build':
      case 'custom_build': {
        const refValue = call.args[0] ?? call.kwargs.get('ref');
        info.images.push({
          kind: call.name,
          ref:
            refValue?.kind === 'string'
              ? sanitizeTiltString(refValue.value)
              : undefined,
          refFromVariable:
            refValue !== undefined && refValue.kind !== 'string',
          context:
            call.name === 'docker_build'
              ? (stringArg(call, 1, 'context') ?? '.')
              : undefined,
          dockerfile: stringArg(call, -1, 'dockerfile'),
          commandProgram:
            call.name === 'custom_build'
              ? firstProgram(call.args[1] ?? call.kwargs.get('command'))
              : undefined,
          depsCount: stringList(
            call.args[2] ?? call.kwargs.get('deps'),
          ).length,
          liveUpdateSteps: liveUpdateSteps(call.kwargs.get('live_update')),
          hiddenAttrs: hiddenOf(call),
        });
        break;
      }
      case 'k8s_yaml': {
        const entry: TiltK8sYaml = {
          files: [],
          helmCharts: [],
          fromBlob: false,
          fromVariable: false,
        };
        const visit = (value: TiltValue | undefined): void => {
          if (!value) {
            return;
          }
          if (value.kind === 'string') {
            entry.files.push(sanitizeTiltString(value.value));
          } else if (value.kind === 'list') {
            value.items.forEach(visit);
          } else if (value.kind === 'call' && value.name === 'helm') {
            const helm = helmOf({
              name: 'helm',
              args: value.args,
              kwargs: value.kwargs,
              line: call.line,
            });
            info.helm.push(helm);
            if (helm.chart) {
              entry.helmCharts.push(helm.chart);
            }
          } else if (value.kind === 'call' && value.name === 'blob') {
            entry.fromBlob = true;
          } else if (value.kind === 'expr') {
            entry.fromVariable = true;
            entry.files.push(...value.strings.map(sanitizeTiltString));
          }
        };
        call.args.forEach(visit);
        visit(call.kwargs.get('yaml'));
        info.k8sYaml.push(entry);
        break;
      }
      case 'k8s_resource': {
        info.k8sResources.push({
          name: stringArg(call, 0, 'workload'),
          newName: stringArg(call, -1, 'new_name'),
          portForwards: portForwards(call.kwargs.get('port_forwards')),
          resourceDeps: stringList(call.kwargs.get('resource_deps')),
          labels: stringList(call.kwargs.get('labels')),
        });
        break;
      }
      case 'local_resource': {
        info.localResources.push({
          name: stringArg(call, 0, 'name'),
          serveProgram: firstProgram(call.kwargs.get('serve_cmd')),
          cmdProgram: firstProgram(
            call.args[1] ?? call.kwargs.get('cmd'),
          ),
          deps: stringList(call.kwargs.get('deps')),
          resourceDeps: stringList(call.kwargs.get('resource_deps')),
          labels: stringList(call.kwargs.get('labels')),
          hiddenAttrs: hiddenOf(call),
        });
        break;
      }
      case 'helm': {
        info.helm.push(helmOf(call));
        break;
      }
      case 'load': {
        const label = stringArg(call, 0);
        if (label) {
          info.loads.push({
            label,
            symbols: call.args
              .slice(1)
              .flatMap((arg) =>
                arg.kind === 'string' ? [sanitizeTiltString(arg.value)] : [],
              ),
          });
        }
        break;
      }
      case 'extension_repo': {
        const url = stringArg(call, 1, 'url');
        info.extensionRepos.push({
          name: stringArg(call, 0, 'name'),
          host: url ? sanitizeTiltString(url) : undefined,
        });
        break;
      }
      case 'allow_k8s_contexts': {
        for (const arg of call.args) {
          info.allowContexts.push(...stringList(arg));
        }
        info.allowContexts.push(
          ...stringList(call.kwargs.get('contexts')),
        );
        break;
      }
      default: {
        if (call.name && !info.otherCalls.includes(call.name)) {
          info.otherCalls.push(call.name);
        }
      }
    }
  }
  info.hiddenAttrs = [...parser.hiddenAttrs];
  return info;
}

function capped(
  items: string[],
  cap: number,
  language: TiltLanguage,
): string {
  const shown = items.slice(0, cap);
  const rest = items.length - shown.length;
  if (rest <= 0) {
    return shown.join(', ');
  }
  return language === 'hi'
    ? `${shown.join(', ')}, और ${rest} और`
    : `${shown.join(', ')}, and ${rest} more`;
}

function malformedWarning(
  info: TiltInfo,
  language: TiltLanguage,
): string | undefined {
  if (info.malformed.length === 0) {
    return undefined;
  }
  const lines = [...new Set(info.malformed)].slice(0, 4).join(', ');
  return language === 'hi'
    ? `चेतावनी: कुछ हिस्सा ठीक से नहीं पढ़ा गया (लाइन ${lines}), इसलिए यह जानकारी अधूरी हो सकती है।`
    : `Warning: part of the file did not parse cleanly (line ${lines}), so this may be incomplete.`;
}

function hiddenSentence(
  info: TiltInfo,
  language: TiltLanguage,
): string | undefined {
  if (info.hiddenAttrs.length === 0) {
    return undefined;
  }
  return language === 'hi'
    ? `Secret जैसी values छिपी हैं, सिर्फ नाम: ${capped(info.hiddenAttrs, TILT_EXPLAIN_CAP, language)}।`
    : `Secret-looking values are hidden, names only: ${capped(info.hiddenAttrs, TILT_EXPLAIN_CAP, language)}.`;
}

function imageLabel(image: TiltImage, language: TiltLanguage): string {
  const ref =
    image.ref ??
    (language === 'hi'
      ? 'variable से आया image नाम'
      : 'an image name from a variable');
  const notes: string[] = [];
  if (image.kind === 'custom_build') {
    notes.push('custom_build');
    if (image.commandProgram) {
      notes.push(
        language === 'hi'
          ? `command ${image.commandProgram} से शुरू होता है`
          : `command starts with ${image.commandProgram}`,
      );
    }
  } else if (image.context) {
    notes.push(
      language === 'hi'
        ? `context ${image.context}`
        : `context ${image.context}`,
    );
  }
  if (image.dockerfile) {
    notes.push(`dockerfile ${image.dockerfile}`);
  }
  if (image.liveUpdateSteps.length > 0) {
    notes.push(
      language === 'hi'
        ? `${image.liveUpdateSteps.length} live_update steps`
        : `${image.liveUpdateSteps.length} live_update ${image.liveUpdateSteps.length === 1 ? 'step' : 'steps'}`,
    );
  }
  return notes.length > 0 ? `${ref} (${notes.join(', ')})` : ref;
}

function localLabel(
  resource: TiltLocalResource,
  language: TiltLanguage,
  detailed: boolean,
): string {
  const name =
    resource.name ??
    (language === 'hi' ? 'बिना नाम का local resource' : 'an unnamed local resource');
  const notes: string[] = [];
  if (resource.serveProgram) {
    notes.push(
      language === 'hi'
        ? `serve_cmd ${resource.serveProgram} से शुरू होता है`
        : `serve_cmd starts with ${resource.serveProgram}`,
    );
  }
  if (resource.cmdProgram) {
    notes.push(
      language === 'hi'
        ? `cmd ${resource.cmdProgram} से शुरू होता है`
        : `cmd starts with ${resource.cmdProgram}`,
    );
  }
  if (detailed && resource.deps.length > 0) {
    notes.push(
      language === 'hi'
        ? `deps: ${capped(resource.deps, TILT_EXPLAIN_CAP, language)}`
        : `deps: ${capped(resource.deps, TILT_EXPLAIN_CAP, language)}`,
    );
  }
  if (detailed && resource.resourceDeps.length > 0) {
    notes.push(
      `resource_deps: ${capped(resource.resourceDeps, TILT_EXPLAIN_CAP, language)}`,
    );
  }
  return notes.length > 0 ? `${name} (${notes.join('; ')})` : name;
}

export function formatTiltExplain(
  fileName: string,
  text: string,
  language: TiltLanguage = 'en',
): string {
  const info = parseTilt(text);
  const parts: string[] = [
    language === 'hi'
      ? `यह ${fileName} है। मैंने tilt नहीं चलाया; यह सिर्फ पढ़ना है, offline है, और किसी cluster से संपर्क नहीं हुआ।`
      : `This is ${fileName}. I did not run tilt; this is read-only and offline, and no cluster was contacted.`,
  ];

  if (info.images.length > 0) {
    const labels = info.images.map((image) => imageLabel(image, language));
    parts.push(
      language === 'hi'
        ? `${info.images.length} images बनती हैं: ${capped(labels, TILT_EXPLAIN_CAP, language)}।`
        : `${info.images.length} ${info.images.length === 1 ? 'image is' : 'images are'} built: ${capped(labels, TILT_EXPLAIN_CAP, language)}.`,
    );
  } else {
    parts.push(
      language === 'hi'
        ? 'कोई docker_build या custom_build नहीं है।'
        : 'No docker_build or custom_build calls.',
    );
  }

  const yamlFiles = info.k8sYaml.flatMap((entry) => entry.files);
  const yamlNotes: string[] = [];
  if (info.k8sYaml.some((entry) => entry.fromBlob)) {
    yamlNotes.push(
      language === 'hi' ? 'blob() से आया YAML' : 'YAML from blob()',
    );
  }
  if (info.k8sYaml.some((entry) => entry.fromVariable)) {
    yamlNotes.push(
      language === 'hi'
        ? 'variable से आए YAML नाम'
        : 'YAML names from a variable',
    );
  }
  if (yamlFiles.length > 0 || yamlNotes.length > 0) {
    const all = [...yamlFiles, ...yamlNotes];
    parts.push(
      language === 'hi'
        ? `Kubernetes YAML इनसे आता है: ${capped(all, TILT_EXPLAIN_CAP, language)}।`
        : `Kubernetes YAML comes from: ${capped(all, TILT_EXPLAIN_CAP, language)}.`,
    );
  } else if (info.k8sYaml.length === 0) {
    parts.push(
      language === 'hi'
        ? 'कोई k8s_yaml नहीं है।'
        : 'No k8s_yaml calls.',
    );
  }

  if (info.helm.length > 0) {
    const labels = info.helm.map((helm) => {
      const notes = [
        ...(helm.name ? [`name ${helm.name}`] : []),
        ...(helm.namespace ? [`namespace ${helm.namespace}`] : []),
      ];
      const chart =
        helm.chart ??
        (language === 'hi' ? 'variable से आया chart' : 'a chart from a variable');
      return notes.length > 0 ? `${chart} (${notes.join(', ')})` : chart;
    });
    parts.push(
      language === 'hi'
        ? `${info.helm.length} helm charts हैं (यहाँ render नहीं किए गए): ${capped(labels, TILT_EXPLAIN_CAP, language)}।`
        : `${info.helm.length} helm ${info.helm.length === 1 ? 'chart' : 'charts'} (not rendered here): ${capped(labels, TILT_EXPLAIN_CAP, language)}.`,
    );
  }

  if (info.k8sResources.length > 0) {
    const labels = info.k8sResources.map((resource) => {
      const name =
        resource.newName ??
        resource.name ??
        (language === 'hi' ? 'बिना नाम का k8s_resource' : 'an unnamed k8s_resource');
      const notes: string[] = [];
      if (resource.newName && resource.name) {
        notes.push(
          language === 'hi'
            ? `workload ${resource.name}`
            : `workload ${resource.name}`,
        );
      }
      if (resource.portForwards.length > 0) {
        notes.push(
          language === 'hi'
            ? `port forwards: ${capped(resource.portForwards, TILT_EXPLAIN_CAP, language)}`
            : `port forwards: ${capped(resource.portForwards, TILT_EXPLAIN_CAP, language)}`,
        );
      }
      if (resource.resourceDeps.length > 0) {
        notes.push(
          `resource_deps: ${capped(resource.resourceDeps, TILT_EXPLAIN_CAP, language)}`,
        );
      }
      return notes.length > 0 ? `${name} (${notes.join('; ')})` : name;
    });
    parts.push(
      language === 'hi'
        ? `${info.k8sResources.length} k8s resources हैं: ${capped(labels, TILT_EXPLAIN_CAP, language)}।`
        : `${info.k8sResources.length} k8s ${info.k8sResources.length === 1 ? 'resource' : 'resources'}: ${capped(labels, TILT_EXPLAIN_CAP, language)}.`,
    );
  }

  if (info.localResources.length > 0) {
    const labels = info.localResources.map((resource) =>
      localLabel(resource, language, false),
    );
    parts.push(
      language === 'hi'
        ? `${info.localResources.length} local resources हैं: ${capped(labels, TILT_EXPLAIN_CAP, language)}।`
        : `${info.localResources.length} local ${info.localResources.length === 1 ? 'resource' : 'resources'}: ${capped(labels, TILT_EXPLAIN_CAP, language)}.`,
    );
  } else {
    parts.push(
      language === 'hi'
        ? 'कोई local_resource नहीं है।'
        : 'No local_resource calls.',
    );
  }

  if (info.allowContexts.length > 0) {
    parts.push(
      language === 'hi'
        ? `allow_k8s_contexts इन contexts की अनुमति देता है: ${capped(info.allowContexts, TILT_EXPLAIN_CAP, language)}।`
        : `allow_k8s_contexts allows these contexts: ${capped(info.allowContexts, TILT_EXPLAIN_CAP, language)}.`,
    );
  } else {
    parts.push(
      language === 'hi'
        ? 'कोई allow_k8s_contexts नहीं है, इसलिए यहाँ कोई context रोक नहीं लिखी गई।'
        : 'No allow_k8s_contexts call, so no context restriction is written here.',
    );
  }

  const extensions = info.loads.filter((load) =>
    load.label.startsWith('ext://'),
  );
  const fileLoads = info.loads.filter(
    (load) => !load.label.startsWith('ext://'),
  );
  if (extensions.length > 0) {
    const labels = extensions.map((load) =>
      load.symbols.length > 0
        ? `${load.label} (${capped(load.symbols, 4, language)})`
        : load.label,
    );
    parts.push(
      language === 'hi'
        ? `Extensions loaded हैं: ${capped(labels, TILT_EXPLAIN_CAP, language)}।`
        : `Extensions loaded: ${capped(labels, TILT_EXPLAIN_CAP, language)}.`,
    );
  }
  if (info.extensionRepos.length > 0) {
    const labels = info.extensionRepos.map((repo) =>
      repo.host ? `${repo.name ?? 'repo'} (${repo.host})` : (repo.name ?? 'repo'),
    );
    parts.push(
      language === 'hi'
        ? `Extension repos: ${capped(labels, TILT_EXPLAIN_CAP, language)}।`
        : `Extension repos: ${capped(labels, TILT_EXPLAIN_CAP, language)}.`,
    );
  }
  if (fileLoads.length > 0) {
    const labels = fileLoads.map((load) =>
      load.symbols.length > 0
        ? `${load.label} (${capped(load.symbols, 4, language)})`
        : load.label,
    );
    parts.push(
      language === 'hi'
        ? `Loaded फाइलें: ${capped(labels, TILT_EXPLAIN_CAP, language)}।`
        : `Loaded files: ${capped(labels, TILT_EXPLAIN_CAP, language)}.`,
    );
  }
  if (info.otherCalls.length > 0) {
    parts.push(
      language === 'hi'
        ? `अन्य top-level calls सिर्फ नाम से नोट किए गए: ${capped(info.otherCalls, TILT_EXPLAIN_CAP, language)}।`
        : `Other top-level calls noted by name only: ${capped(info.otherCalls, TILT_EXPLAIN_CAP, language)}.`,
    );
  }
  const hidden = hiddenSentence(info, language);
  if (hidden) {
    parts.push(hidden);
  }
  const warning = malformedWarning(info, language);
  if (warning) {
    parts.push(warning);
  }
  return parts.join(' ');
}

export function formatTiltImages(
  fileName: string,
  text: string,
  language: TiltLanguage = 'en',
): string {
  const info = parseTilt(text);
  const warning = malformedWarning(info, language);
  if (info.images.length === 0) {
    const empty =
      language === 'hi'
        ? `इस ${fileName} में कोई docker_build या custom_build नहीं है, इसलिए tilt यहाँ कोई image नहीं बनाता। मैंने tilt नहीं चलाया; यह सिर्फ पढ़ना है।`
        : `This ${fileName} has no docker_build or custom_build calls, so tilt builds no images here. I did not run tilt; this is read-only.`;
    return [empty, ...(warning ? [warning] : [])].join(' ');
  }
  const labels = info.images.map((image) => {
    const base = imageLabel(image, language);
    if (image.liveUpdateSteps.length === 0) {
      return base;
    }
    const steps = capped(image.liveUpdateSteps, 4, language);
    return language === 'hi'
      ? `${base} [live_update: ${steps}]`
      : `${base} [live_update: ${steps}]`;
  });
  const list =
    language === 'hi'
      ? `tilt ${info.images.length} images बनाता है: ${capped(labels, TILT_LIST_CAP, language)}। मैंने tilt नहीं चलाया; यह सिर्फ पढ़ना है।`
      : `Tilt builds ${info.images.length} ${info.images.length === 1 ? 'image' : 'images'}: ${capped(labels, TILT_LIST_CAP, language)}. I did not run tilt; this is read-only.`;
  const hidden = hiddenSentence(info, language);
  return [list, ...(hidden ? [hidden] : []), ...(warning ? [warning] : [])].join(
    ' ',
  );
}

export function formatTiltLocalResources(
  fileName: string,
  text: string,
  language: TiltLanguage = 'en',
): string {
  const info = parseTilt(text);
  const warning = malformedWarning(info, language);
  if (info.localResources.length === 0) {
    const empty =
      language === 'hi'
        ? `इस ${fileName} में कोई local_resource नहीं बनाया गया। मैंने tilt नहीं चलाया; यह सिर्फ पढ़ना है।`
        : `This ${fileName} defines no local resources. I did not run tilt; this is read-only.`;
    return [empty, ...(warning ? [warning] : [])].join(' ');
  }
  const labels = info.localResources.map((resource) =>
    localLabel(resource, language, true),
  );
  const list =
    language === 'hi'
      ? `इस tiltfile में ${info.localResources.length} local resources हैं: ${capped(labels, TILT_LIST_CAP, language)}। Commands सिर्फ पहले program तक पढ़े गए हैं। मैंने tilt नहीं चलाया; यह सिर्फ पढ़ना है।`
      : `This tiltfile defines ${info.localResources.length} local ${info.localResources.length === 1 ? 'resource' : 'resources'}: ${capped(labels, TILT_LIST_CAP, language)}. Commands are read as their first program only. I did not run tilt; this is read-only.`;
  const hidden = hiddenSentence(info, language);
  return [list, ...(hidden ? [hidden] : []), ...(warning ? [warning] : [])].join(
    ' ',
  );
}

export function formatTiltNoFile(
  openName: string | undefined,
  language: TiltLanguage = 'en',
): string {
  if (language === 'hi') {
    return openName
      ? `खुली फाइल ${openName} है, Tiltfile नहीं, और इस फोल्डर से ऊपर project folder तक कोई Tiltfile नहीं मिला। पहले Tiltfile खोलिए।`
      : 'कोई Tiltfile नहीं मिला। पहले Tiltfile खोलिए, फिर पूछिए।';
  }
  return openName
    ? `The open file is ${openName}, not a Tiltfile, and I found no Tiltfile beside it or up to the project folder. Open a Tiltfile first.`
    : 'I found no Tiltfile. Open a Tiltfile first, then ask again.';
}

export function formatTiltTooLarge(
  fileName: string,
  language: TiltLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा।`
    : `${fileName} is over one megabyte, so I did not read it.`;
}
