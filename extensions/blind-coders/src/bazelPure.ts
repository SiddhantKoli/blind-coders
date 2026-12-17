/**
 * Bazel reader — pure TypeScript, no VS Code dependency.
 * Parses BUILD / BUILD.bazel, MODULE.bazel, WORKSPACE /
 * WORKSPACE.bazel and .bzl files statically (a focused
 * Starlark scanner: rule calls with name = "..." kwargs,
 * load() statements, string/list/dict literals, comments)
 * and speaks their shape: the module name and version with
 * its bazel_dep dependencies, or the workspace name with
 * its external repositories, and the targets a BUILD file
 * defines (rule kind plus name, binary/library/test told
 * apart) with the package default visibility.
 *
 * Read-only by construction: bazel is never run and
 * nothing is fetched. URLs are spoken as host only (any
 * credentials, path and query dropped), sha256 hashes are
 * never read out or even kept, and secret-looking
 * attribute values (KEY / TOKEN / SECRET / PASSWORD and
 * friends) are hidden, names only. select() is noted as
 * conditional and glob() is noted, never evaluated.
 * Unbalanced brackets or unterminated strings are warned
 * about by line, never half-read silently.
 */

import { isSecretVariableName } from './makefilePure';

export type BazelLanguage = 'en' | 'hi';
export type BazelFileKind = 'build' | 'module' | 'workspace' | 'bzl';

export const BAZEL_TARGET_CAP = 8;
export const BAZEL_LIST_CAP = 12;

/** One parsed Starlark value; secret values never reach here. */
export type BazelValue =
  | { kind: 'string'; value: string }
  | { kind: 'number'; value: string }
  | { kind: 'bool'; value: boolean }
  | { kind: 'none' }
  | { kind: 'hidden' }
  | { kind: 'list'; items: BazelValue[] }
  | { kind: 'dict'; entries: { key?: string; value: BazelValue }[] }
  | {
      kind: 'call';
      name: string;
      args: BazelValue[];
      kwargs: Map<string, BazelValue>;
    }
  | {
      kind: 'expr';
      /** String literals found inside, sanitized. */
      strings: string[];
      /** Calls found inside, e.g. select / glob. */
      calls: string[];
      /** Bare identifiers found inside (variables). */
      idents: string[];
    };

export interface BazelTarget {
  name: string;
  /** Rule kind as written, e.g. cc_binary. */
  rule: string;
  /** 'binary', 'library', 'test' or 'other'. */
  category: string;
  line: number;
  deps: string[];
  depsConditional: boolean;
  depsFromVariable: boolean;
  srcsCount: number;
  srcsGlobPatterns?: number;
  srcsConditional: boolean;
  visibility: string[];
  tags: string[];
  /** Attribute names whose values were hidden as secret-looking. */
  hiddenAttrs: string[];
}

export interface BazelDep {
  name: string;
  version?: string;
  dev: boolean;
}

export interface BazelExternalRepo {
  name: string;
  kind: string;
  /** URL hosts only — never credentials, path or query. */
  hosts: string[];
  hasSha256: boolean;
}

export interface BazelLoad {
  label: string;
  symbols: string[];
}

export interface BazelInfo {
  kind: BazelFileKind;
  moduleName?: string;
  moduleVersion?: string;
  bazelDeps: BazelDep[];
  extensions: { label: string; name: string }[];
  useRepos: string[];
  workspaceName?: string;
  externalRepos: BazelExternalRepo[];
  targets: BazelTarget[];
  loads: BazelLoad[];
  defaultVisibility: string[];
  exportsFiles: string[];
  /** Top-level assignment names; values are never spoken. */
  variables: { name: string; secret: boolean }[];
  /** Top-level def names (.bzl macros / rule implementations). */
  defs: string[];
  toolchains: string[];
  /** Line numbers that did not parse cleanly. */
  malformed: number[];
}

/** A companion file read by the handler (module/workspace/build). */
export interface BazelCompanion {
  fileName: string;
  text: string;
}

export interface BazelContext {
  fileName: string;
  text: string;
  module?: BazelCompanion;
  workspace?: BazelCompanion;
  build?: BazelCompanion;
  /** Spoken notes, e.g. a companion refused for size. */
  notes?: string[];
}

export function bazelFileKind(name: string): BazelFileKind | undefined {
  if (name === 'BUILD' || name === 'BUILD.bazel') {
    return 'build';
  }
  if (name === 'MODULE.bazel') {
    return 'module';
  }
  if (name === 'WORKSPACE' || name === 'WORKSPACE.bazel') {
    return 'workspace';
  }
  if (name.toLowerCase().endsWith('.bzl')) {
    return 'bzl';
  }
  return undefined;
}

export function isBazelFileName(name: string): boolean {
  return bazelFileKind(name) !== undefined;
}

/**
 * Speakable form of one string literal: a URL becomes its
 * host only, a bare 64-hex hash is hidden, and anything
 * long is truncated. Applied to every string we keep, so
 * credentials in a URL can never be spoken.
 */
export function sanitizeBazelString(value: string): string {
  if (/^[0-9a-fA-F]{64}$/.test(value.trim())) {
    return 'hidden hash';
  }
  const url = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/(?:[^/@\s]*@)?([^/:\s?#]+)/.exec(
    value,
  );
  if (url) {
    return url[1];
  }
  return value.length > 80 ? `${value.slice(0, 80)}…` : value;
}

function isSecretAttr(name: string): boolean {
  return (
    name === 'sha256' ||
    name === 'integrity' ||
    isSecretVariableName(name)
  );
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
export function scanBazel(text: string): {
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
    // String, possibly with an r/b prefix.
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
    // Two-character operators that matter (==, !=, <=, >=,
    // **, //, +=, -=) stay one token so '=' alone means a
    // kwarg or an assignment.
    const two = text.slice(i, i + 2);
    if (['==', '!=', '<=', '>=', '**', '//', '+=', '-='].includes(two)) {
      tokens.push({ kind: 'punct', value: two, line: startLine, col });
      advance(2);
      continue;
    }
    tokens.push({ kind: 'punct', value: ch, line: startLine, col });
    advance();
  }

  // Bracket balance over the whole file.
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
  args: BazelValue[];
  kwargs: Map<string, BazelValue>;
  line: number;
}

/** Recursive-descent over the token stream, top level only. */
class BazelParser {
  private pos = 0;

  constructor(
    private readonly tokens: Token[],
    readonly malformed: number[],
  ) {}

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

  /** Skip to just past the matching close bracket. */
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

  /**
   * One value: string, number, bool/None, list, dict,
   * tuple, a call (glob/select/use_extension/…), or a
   * wider expression (+ concatenation, attribute access,
   * indexing, comprehensions) summarized by the strings,
   * calls and identifiers inside it. Secret-looking kwarg
   * values are replaced by the caller, never kept.
   */
  parseValue(): BazelValue {
    let value = this.parsePrimary();
    // Operators and postfixes fold the value into an expr.
    for (;;) {
      const token = this.peek();
      if (!token) {
        return value;
      }
      if (token.kind === 'punct' && token.value === '.') {
        // Attribute access, possibly a chained call: a.b(...)
        const parts = this.exprParts(value);
        this.next(); // '.'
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
        this.next(); // '['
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
        this.next(); // operator
        const rhs = this.parsePrimary();
        const rhsParts = this.exprParts(rhs);
        parts.strings.push(...rhsParts.strings);
        parts.calls.push(...rhsParts.calls);
        parts.idents.push(...rhsParts.idents);
        value = { kind: 'expr', ...parts };
        continue;
      }
      return value;
    }
  }

  private exprParts(value: BazelValue): {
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
      return {
        strings: valueStrings(value),
        calls: [value.name],
        idents: [],
      };
    }
    return { strings: valueStrings(value), calls: [], idents: [] };
  }

  private parsePrimary(): BazelValue {
    const token = this.next();
    if (!token) {
      return { kind: 'none' };
    }
    if (token.kind === 'string') {
      return { kind: 'string', value: sanitizeBazelString(token.value) };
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
      const items: BazelValue[] = [];
      while (this.pos < this.tokens.length && !this.atPunct(']')) {
        items.push(this.parseValue());
        if (this.peek()?.kind === 'ident' && this.peek()?.value === 'for') {
          // Comprehension: summarized, not evaluated.
          const strings = items.flatMap((item) => valueStrings(item));
          let depth = 1;
          while (this.pos < this.tokens.length && depth > 0) {
            const inner = this.next();
            if (inner?.kind === 'punct' && inner.value === '[') {
              depth += 1;
            } else if (inner?.kind === 'punct' && inner.value === ']') {
              depth -= 1;
            } else if (inner?.kind === 'string') {
              strings.push(sanitizeBazelString(inner.value));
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
      const entries: { key?: string; value: BazelValue }[] = [];
      while (this.pos < this.tokens.length && !this.atPunct('}')) {
        const key = this.parseValue();
        if (this.eatPunct(':')) {
          const entryValue = this.parseValue();
          entries.push({
            key: key.kind === 'string' ? key.value : undefined,
            value: entryValue,
          });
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
    // Anything else (a stray operator): an empty expression,
    // so callers keep moving instead of looping forever.
    return { kind: 'expr', strings: [], calls: [], idents: [] };
  }

  /** Arguments of a call; the current token is '('. */
  parseCallArgs(name: string, line: number): Call {
    const args: BazelValue[] = [];
    const kwargs = new Map<string, BazelValue>();
    this.eatPunct('(');
    while (this.pos < this.tokens.length && !this.atPunct(')')) {
      const token = this.peek();
      const after = this.peek(1);
      if (
        token?.kind === 'ident' &&
        after?.kind === 'punct' &&
        after.value === '='
      ) {
        this.next(); // name
        this.next(); // '='
        const value = this.parseValue();
        kwargs.set(
          token.value,
          isSecretAttr(token.value) ? { kind: 'hidden' } : value,
        );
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
   * Top-level statements: calls, assignments and defs.
   * Indented bodies (inside def/if/for) are skipped — a
   * macro body does not define targets by being read.
   */
  statements(): { calls: Call[]; assignments: { name: string; value: BazelValue }[]; defs: string[] } {
    const calls: Call[] = [];
    const assignments: { name: string; value: BazelValue }[] = [];
    const defs: string[] = [];
    while (this.pos < this.tokens.length) {
      const token = this.peek();
      if (!token) {
        break;
      }
      if (token.col > 0) {
        // Indented: part of a def/if/for body, not top level.
        this.pos += 1;
        continue;
      }
      if (token.kind === 'ident' && token.value === 'def') {
        this.next();
        const name = this.next();
        if (name?.kind === 'ident') {
          defs.push(name.value);
        }
        if (this.atPunct('(')) {
          this.skipBalanced('(', ')');
        }
        continue;
      }
      if (token.kind === 'ident') {
        const after = this.peek(1);
        if (after?.kind === 'punct' && after.value === '(') {
          this.next();
          calls.push(this.parseCallArgs(token.value, token.line));
          continue;
        }
        if (after?.kind === 'punct' && after.value === '=') {
          this.next();
          this.next();
          const value = this.parseValue();
          assignments.push({
            name: token.value,
            value: isSecretAttr(token.value) ? { kind: 'hidden' } : value,
          });
          continue;
        }
        if (after?.kind === 'punct' && after.value === '.') {
          // Chained statement call: maven.install(...),
          // ext.tag(...) — recorded under its last name.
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
      if (token.kind === 'punct' && token.value === '@') {
        // Decorator line; the def under it is read next.
        while (
          this.pos < this.tokens.length &&
          this.peek()?.line === token.line
        ) {
          this.pos += 1;
        }
        continue;
      }
      this.pos += 1;
    }
    return { calls, assignments, defs };
  }
}

function callValue(call: Call): BazelValue {
  return {
    kind: 'call',
    name: call.name,
    args: call.args,
    kwargs: call.kwargs,
  };
}

/** Every string literal inside a value, sanitized. */
export function valueStrings(value: BazelValue): string[] {
  switch (value.kind) {
    case 'string':
      return [value.value];
    case 'list':
      return value.items.flatMap((item) => valueStrings(item));
    case 'dict':
      // Values only: select() condition keys are not deps,
      // and dict keys (env names and friends) are not spoken.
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

function stringKwarg(call: Call, name: string): string | undefined {
  const value = call.kwargs.get(name);
  return value?.kind === 'string' ? value.value : undefined;
}

function listStrings(value: BazelValue | undefined): string[] {
  if (!value) {
    return [];
  }
  if (value.kind === 'list') {
    return value.items.flatMap((item) =>
      item.kind === 'string' ? [item.value] : valueStrings(item),
    );
  }
  return valueStrings(value);
}

function valueCalls(value: BazelValue | undefined): string[] {
  if (!value) {
    return [];
  }
  if (value.kind === 'call') {
    return [value.name];
  }
  if (value.kind === 'expr') {
    return value.calls;
  }
  if (value.kind === 'list') {
    return value.items.flatMap((item) => valueCalls(item));
  }
  return [];
}

function targetCategory(rule: string): string {
  if (rule.endsWith('_binary') || rule === 'binary') {
    return 'binary';
  }
  if (rule.endsWith('_library') || rule === 'library') {
    return 'library';
  }
  if (rule.endsWith('_test') || rule === 'test_suite') {
    return 'test';
  }
  return 'other';
}

const EXTERNAL_REPO_RULES = new Set([
  'http_archive', 'http_file', 'http_jar', 'git_repository',
  'new_git_repository', 'local_repository', 'new_local_repository',
  'maven_jar', 'bind',
]);

const NON_TARGET_CALLS = new Set([
  'load', 'package', 'licenses', 'exports_files', 'module',
  'bazel_dep', 'use_extension', 'use_repo', 'workspace',
  'register_toolchains', 'register_execution_platforms',
  'register_host_platform', 'register_local_toolchains',
  'override_module', 'single_version_override',
  'multiple_version_override', 'local_path_override',
  'git_override', 'archive_override', 'inject_repo',
  'use_repo_rule', 'archive_override', 'vendored',
]);

export function parseBazel(text: string, fileName?: string): BazelInfo {
  const { tokens, malformed } = scanBazel(text);
  const parser = new BazelParser(tokens, malformed);
  const { calls, assignments, defs } = parser.statements();
  const info: BazelInfo = {
    kind: (fileName && bazelFileKind(fileName)) || 'build',
    bazelDeps: [],
    extensions: [],
    useRepos: [],
    externalRepos: [],
    targets: [],
    loads: [],
    defaultVisibility: [],
    exportsFiles: [],
    variables: assignments.map((assignment) => ({
      name: assignment.name,
      secret: isSecretAttr(assignment.name),
    })),
    defs,
    toolchains: [],
    malformed,
  };
  let inferred: BazelFileKind | undefined;

  const noteExtension = (value: BazelValue): void => {
    if (value.kind === 'call' && value.name === 'use_extension') {
      const label =
        value.args[0]?.kind === 'string' ? value.args[0].value : '';
      const name =
        value.args[1]?.kind === 'string' ? value.args[1].value : '';
      info.extensions.push({ label, name });
    }
  };
  for (const assignment of assignments) {
    noteExtension(assignment.value);
  }

  for (const call of calls) {
    switch (call.name) {
      case 'load': {
        const label =
          call.args[0]?.kind === 'string' ? call.args[0].value : '';
        const symbols = [
          ...call.args
            .slice(1)
            .flatMap((arg) => (arg.kind === 'string' ? [arg.value] : [])),
          ...call.kwargs.keys(),
        ];
        info.loads.push({ label, symbols });
        break;
      }
      case 'package': {
        info.defaultVisibility = listStrings(
          call.kwargs.get('default_visibility'),
        );
        break;
      }
      case 'exports_files': {
        info.exportsFiles = listStrings(call.args[0]);
        break;
      }
      case 'module': {
        inferred = 'module';
        info.moduleName = stringKwarg(call, 'name');
        info.moduleVersion = stringKwarg(call, 'version');
        break;
      }
      case 'bazel_dep': {
        inferred = 'module';
        const name = stringKwarg(call, 'name');
        if (name) {
          const dev = call.kwargs.get('dev_dependency');
          info.bazelDeps.push({
            name,
            version: stringKwarg(call, 'version'),
            dev: dev?.kind === 'bool' && dev.value,
          });
        }
        break;
      }
      case 'use_extension': {
        inferred = 'module';
        noteExtension(callValue(call));
        break;
      }
      case 'use_repo': {
        inferred = 'module';
        info.useRepos.push(
          ...call.args
            .slice(1)
            .flatMap((arg) => (arg.kind === 'string' ? [arg.value] : [])),
        );
        break;
      }
      case 'workspace': {
        inferred = 'workspace';
        info.workspaceName = stringKwarg(call, 'name');
        break;
      }
      case 'register_toolchains':
      case 'register_execution_platforms': {
        info.toolchains.push(
          ...call.args.flatMap((arg) => listStrings(arg)),
        );
        break;
      }
      default: {
        if (EXTERNAL_REPO_RULES.has(call.name)) {
          inferred = inferred ?? 'workspace';
          const name = stringKwarg(call, 'name');
          if (name) {
            const urls = [
              ...listStrings(call.kwargs.get('urls')),
              ...listStrings(call.kwargs.get('url')),
              ...listStrings(call.kwargs.get('remote')),
            ];
            info.externalRepos.push({
              name,
              kind: call.name,
              // Strings were sanitized at scan time, so a
              // URL here is already host-only.
              hosts: [...new Set(urls)],
              hasSha256: call.kwargs.has('sha256'),
            });
          }
          break;
        }
        if (NON_TARGET_CALLS.has(call.name)) {
          break;
        }
        const name = stringKwarg(call, 'name');
        if (!name) {
          break;
        }
        const depsValue = call.kwargs.get('deps');
        const srcsValue = call.kwargs.get('srcs');
        const srcsCalls = valueCalls(srcsValue);
        const globCall =
          srcsValue?.kind === 'call' && srcsValue.name === 'glob'
            ? srcsValue
            : undefined;
        info.targets.push({
          name,
          rule: call.name,
          category: targetCategory(call.name),
          line: call.line,
          deps: listStrings(depsValue),
          depsConditional: valueCalls(depsValue).includes('select'),
          depsFromVariable:
            depsValue?.kind === 'expr' && depsValue.idents.length > 0,
          srcsCount: globCall
            ? 0
            : srcsValue?.kind === 'list'
              ? srcsValue.items.length
              : listStrings(srcsValue).length,
          srcsGlobPatterns: globCall
            ? listStrings(globCall.args[0]).length
            : srcsCalls.includes('glob')
              ? listStrings(srcsValue).length
              : undefined,
          srcsConditional: srcsCalls.includes('select'),
          visibility: listStrings(call.kwargs.get('visibility')),
          tags: listStrings(call.kwargs.get('tags')),
          hiddenAttrs: [...call.kwargs.entries()]
            .filter(([, value]) => value.kind === 'hidden')
            .map(([attr]) => attr),
        });
      }
    }
  }
  if (!fileName && inferred) {
    info.kind = inferred;
  } else if (!fileName && defs.length > 0 && info.targets.length === 0) {
    info.kind = 'bzl';
  }
  return info;
}

function capped(
  items: string[],
  cap: number,
  language: BazelLanguage,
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
  info: BazelInfo,
  language: BazelLanguage,
): string | undefined {
  if (info.malformed.length === 0) {
    return undefined;
  }
  const lines = [...new Set(info.malformed)].slice(0, 4).join(', ');
  return language === 'hi'
    ? `चेतावनी: कुछ हिस्सा ठीक से नहीं पढ़ा गया (लाइन ${lines}), इसलिए यह जानकारी अधूरी हो सकती है।`
    : `Warning: part of the file did not parse cleanly (line ${lines}), so this may be incomplete.`;
}

function targetLabel(target: BazelTarget): string {
  return target.category === 'other'
    ? `${target.name} (${target.rule})`
    : `${target.name} (${target.rule}, ${target.category})`;
}

function categoryCounts(
  targets: BazelTarget[],
  language: BazelLanguage,
): string {
  const count = (category: string): number =>
    targets.filter((target) => target.category === category).length;
  const parts: string[] = [];
  if (count('binary') > 0) {
    parts.push(
      language === 'hi'
        ? `${count('binary')} binary`
        : `${count('binary')} ${count('binary') === 1 ? 'binary' : 'binaries'}`,
    );
  }
  if (count('library') > 0) {
    parts.push(
      language === 'hi'
        ? `${count('library')} library`
        : `${count('library')} ${count('library') === 1 ? 'library' : 'libraries'}`,
    );
  }
  if (count('test') > 0) {
    parts.push(
      language === 'hi'
        ? `${count('test')} test`
        : `${count('test')} ${count('test') === 1 ? 'test' : 'tests'}`,
    );
  }
  if (count('other') > 0) {
    parts.push(
      language === 'hi' ? `${count('other')} अन्य` : `${count('other')} other`,
    );
  }
  return parts.join(', ');
}

function targetsSentence(
  info: BazelInfo,
  language: BazelLanguage,
  cap: number,
): string {
  if (info.targets.length === 0) {
    return language === 'hi'
      ? 'इस BUILD फाइल में कोई target नहीं बनाया गया।'
      : 'No targets are defined in this BUILD file.';
  }
  const labels = info.targets.map((target) => targetLabel(target));
  return language === 'hi'
    ? `${info.targets.length} targets हैं (${categoryCounts(info.targets, language)}): ${capped(labels, cap, language)}।`
    : `${info.targets.length} ${info.targets.length === 1 ? 'target' : 'targets'} (${categoryCounts(info.targets, language)}): ${capped(labels, cap, language)}.`;
}

function moduleSentence(info: BazelInfo, language: BazelLanguage): string[] {
  const parts: string[] = [];
  if (info.moduleName) {
    const version = info.moduleVersion
      ? language === 'hi'
        ? `, version ${info.moduleVersion}`
        : `, version ${info.moduleVersion}`
      : '';
    parts.push(
      language === 'hi'
        ? `Module ${info.moduleName} है${version}।`
        : `The module is ${info.moduleName}${version}.`,
    );
  }
  if (info.bazelDeps.length > 0) {
    const labels = info.bazelDeps.map((dep) => {
      const notes = [
        ...(dep.version ? [dep.version] : []),
        ...(dep.dev ? ['dev'] : []),
      ];
      return notes.length > 0 ? `${dep.name} (${notes.join(', ')})` : dep.name;
    });
    parts.push(
      language === 'hi'
        ? `${info.bazelDeps.length} bazel dependencies हैं: ${capped(labels, BAZEL_TARGET_CAP, language)}।`
        : `${info.bazelDeps.length} bazel ${info.bazelDeps.length === 1 ? 'dependency' : 'dependencies'}: ${capped(labels, BAZEL_TARGET_CAP, language)}.`,
    );
  } else {
    parts.push(
      language === 'hi'
        ? 'कोई bazel_dep dependency नहीं है।'
        : 'It has no bazel_dep dependencies.',
    );
  }
  if (info.extensions.length > 0) {
    const labels = info.extensions.map((extension) =>
      extension.name
        ? `${extension.name} (${extension.label})`
        : extension.label,
    );
    parts.push(
      language === 'hi'
        ? `${info.extensions.length} module extensions इस्तेमाल हुए हैं: ${capped(labels, BAZEL_TARGET_CAP, language)}।`
        : `${info.extensions.length} module ${info.extensions.length === 1 ? 'extension is' : 'extensions are'} used: ${capped(labels, BAZEL_TARGET_CAP, language)}.`,
    );
  }
  if (info.useRepos.length > 0) {
    parts.push(
      language === 'hi'
        ? `Extensions से आए repos: ${capped(info.useRepos, BAZEL_TARGET_CAP, language)}।`
        : `Repos brought in by extensions: ${capped(info.useRepos, BAZEL_TARGET_CAP, language)}.`,
    );
  }
  return parts;
}

function workspaceSentence(
  info: BazelInfo,
  language: BazelLanguage,
): string[] {
  const parts: string[] = [];
  if (info.workspaceName) {
    parts.push(
      language === 'hi'
        ? `Workspace का नाम ${info.workspaceName} है।`
        : `The workspace is named ${info.workspaceName}.`,
    );
  }
  if (info.externalRepos.length > 0) {
    const labels = info.externalRepos.map((repo) => {
      const notes = [repo.kind, ...repo.hosts];
      return `${repo.name} (${notes.join(', ')})`;
    });
    parts.push(
      language === 'hi'
        ? `${info.externalRepos.length} external repositories हैं: ${capped(labels, BAZEL_TARGET_CAP, language)}। URL सिर्फ host तक पढ़े गए हैं और sha256 hashes नहीं पढ़े गए।`
        : `${info.externalRepos.length} external ${info.externalRepos.length === 1 ? 'repository' : 'repositories'}: ${capped(labels, BAZEL_TARGET_CAP, language)}. URLs are read as host only and sha256 hashes are not read out.`,
    );
  } else {
    parts.push(
      language === 'hi'
        ? 'कोई external repository नहीं बनाया गया।'
        : 'No external repositories are defined.',
    );
  }
  if (info.toolchains.length > 0) {
    parts.push(
      language === 'hi'
        ? `Registered toolchains: ${capped(info.toolchains, BAZEL_TARGET_CAP, language)}।`
        : `Registered toolchains: ${capped(info.toolchains, BAZEL_TARGET_CAP, language)}.`,
    );
  }
  return parts;
}

function buildSentences(info: BazelInfo, language: BazelLanguage): string[] {
  const parts: string[] = [targetsSentence(info, language, BAZEL_TARGET_CAP)];
  if (info.defaultVisibility.length > 0) {
    parts.push(
      language === 'hi'
        ? `Package की default visibility है: ${capped(info.defaultVisibility, BAZEL_TARGET_CAP, language)}।`
        : `The package default visibility is: ${capped(info.defaultVisibility, BAZEL_TARGET_CAP, language)}.`,
    );
  } else {
    parts.push(
      language === 'hi'
        ? 'Package की कोई default visibility नहीं रखी गई, इसलिए targets private हैं जब तक वे खुद कुछ और न कहें।'
        : 'No package default visibility is set, so targets are private unless they say otherwise.',
    );
  }
  if (info.exportsFiles.length > 0) {
    parts.push(
      language === 'hi'
        ? `Export की गई फाइलें: ${capped(info.exportsFiles, BAZEL_TARGET_CAP, language)}।`
        : `Exported files: ${capped(info.exportsFiles, BAZEL_TARGET_CAP, language)}.`,
    );
  }
  return parts;
}

function loadsSentence(
  info: BazelInfo,
  language: BazelLanguage,
): string | undefined {
  if (info.loads.length === 0) {
    return undefined;
  }
  const labels = info.loads.map((load) =>
    load.symbols.length > 0
      ? `${load.label} (${capped(load.symbols, 4, language)})`
      : load.label,
  );
  return language === 'hi'
    ? `${info.loads.length} load statements हैं: ${capped(labels, BAZEL_TARGET_CAP, language)}।`
    : `${info.loads.length} load ${info.loads.length === 1 ? 'statement' : 'statements'}: ${capped(labels, BAZEL_TARGET_CAP, language)}.`;
}

function hiddenSentence(
  infos: BazelInfo[],
  language: BazelLanguage,
): string | undefined {
  const names = [
    ...new Set(
      infos.flatMap((info) => [
        ...info.targets.flatMap((target) => target.hiddenAttrs),
        ...info.variables
          .filter((variable) => variable.secret)
          .map((variable) => variable.name),
      ]),
    ),
  ];
  if (names.length === 0) {
    return undefined;
  }
  return language === 'hi'
    ? `Secret जैसी values छिपी हैं, सिर्फ नाम: ${capped(names, BAZEL_TARGET_CAP, language)}।`
    : `Secret-looking values are hidden, names only: ${capped(names, BAZEL_TARGET_CAP, language)}.`;
}

export function formatBazelExplain(
  context: BazelContext,
  language: BazelLanguage = 'en',
): string {
  const info = parseBazel(context.text, context.fileName);
  const moduleInfo = context.module
    ? parseBazel(context.module.text, context.module.fileName)
    : undefined;
  const workspaceInfo = context.workspace
    ? parseBazel(context.workspace.text, context.workspace.fileName)
    : undefined;
  const buildInfo = context.build
    ? parseBazel(context.build.text, context.build.fileName)
    : undefined;
  const parts: string[] = [
    language === 'hi'
      ? `यह ${context.fileName} है। मैंने bazel नहीं चलाया; यह सिर्फ पढ़ना है, कुछ build या fetch नहीं हुआ।`
      : `This is ${context.fileName}. I did not run bazel; this is read-only, nothing was built or fetched.`,
  ];

  if (info.kind === 'module') {
    parts.push(...moduleSentence(info, language));
    if (workspaceInfo) {
      parts.push(...workspaceSentence(workspaceInfo, language));
    }
    if (buildInfo) {
      parts.push(
        language === 'hi'
          ? `साथ वाली ${context.build?.fileName} में: ${targetsSentence(buildInfo, language, BAZEL_TARGET_CAP)}`
          : `In the neighbouring ${context.build?.fileName}: ${targetsSentence(buildInfo, language, BAZEL_TARGET_CAP)}`,
      );
    }
  } else if (info.kind === 'workspace') {
    parts.push(...workspaceSentence(info, language));
    if (moduleInfo) {
      parts.push(...moduleSentence(moduleInfo, language));
    }
    if (buildInfo) {
      parts.push(
        language === 'hi'
          ? `साथ वाली ${context.build?.fileName} में: ${targetsSentence(buildInfo, language, BAZEL_TARGET_CAP)}`
          : `In the neighbouring ${context.build?.fileName}: ${targetsSentence(buildInfo, language, BAZEL_TARGET_CAP)}`,
      );
    }
  } else if (info.kind === 'bzl') {
    if (info.defs.length > 0) {
      parts.push(
        language === 'hi'
          ? `${info.defs.length} macros या functions बनाए गए हैं: ${capped(info.defs, BAZEL_LIST_CAP, language)}।`
          : `${info.defs.length} ${info.defs.length === 1 ? 'macro or function is' : 'macros or functions are'} defined: ${capped(info.defs, BAZEL_LIST_CAP, language)}.`,
      );
    } else {
      parts.push(
        language === 'hi'
          ? 'इस .bzl फाइल में कोई macro या function नहीं बनाया गया।'
          : 'No macros or functions are defined in this .bzl file.',
      );
    }
    if (info.variables.length > 0) {
      parts.push(
        language === 'hi'
          ? `ऊपर के variables: ${capped(info.variables.map((v) => v.name), BAZEL_TARGET_CAP, language)}।`
          : `Top-level variables: ${capped(info.variables.map((v) => v.name), BAZEL_TARGET_CAP, language)}.`,
      );
    }
    if (info.targets.length > 0) {
      parts.push(targetsSentence(info, language, BAZEL_TARGET_CAP));
    }
    if (moduleInfo) {
      parts.push(...moduleSentence(moduleInfo, language));
    } else if (workspaceInfo) {
      parts.push(...workspaceSentence(workspaceInfo, language));
    }
  } else {
    parts.push(...buildSentences(info, language));
    if (moduleInfo) {
      parts.push(...moduleSentence(moduleInfo, language));
    } else if (workspaceInfo) {
      parts.push(...workspaceSentence(workspaceInfo, language));
    }
  }

  const loads = loadsSentence(info, language);
  if (loads) {
    parts.push(loads);
  }
  const hidden = hiddenSentence(
    [info, moduleInfo, workspaceInfo, buildInfo].filter(
      (entry): entry is BazelInfo => entry !== undefined,
    ),
    language,
  );
  if (hidden) {
    parts.push(hidden);
  }
  for (const note of context.notes ?? []) {
    parts.push(note);
  }
  const warning = malformedWarning(info, language);
  if (warning) {
    parts.push(warning);
  }
  return parts.join(' ');
}

/** The BUILD info for a context, wherever it came from. */
function buildInfoOf(context: BazelContext): {
  info?: BazelInfo;
  fileName?: string;
} {
  const info = parseBazel(context.text, context.fileName);
  if (info.kind === 'build') {
    return { info, fileName: context.fileName };
  }
  if (context.build) {
    return {
      info: parseBazel(context.build.text, context.build.fileName),
      fileName: context.build.fileName,
    };
  }
  return {};
}

export function formatBazelTargets(
  context: BazelContext,
  language: BazelLanguage = 'en',
): string {
  const { info, fileName } = buildInfoOf(context);
  if (!info) {
    const missing =
      language === 'hi'
        ? `${context.fileName} के साथ कोई BUILD फाइल नहीं मिली, इसलिए targets नहीं बता सकता।`
        : `I found no BUILD file beside ${context.fileName}, so I cannot list targets.`;
    return [missing, ...(context.notes ?? [])].join(' ');
  }
  const warning = malformedWarning(info, language);
  if (info.targets.length === 0) {
    const empty =
      language === 'hi'
        ? `इस ${fileName} में कोई target नहीं मिला।`
        : `This ${fileName} defines no targets.`;
    return [empty, ...(context.notes ?? []), ...(warning ? [warning] : [])].join(' ');
  }
  const labels = info.targets.map((target) => targetLabel(target));
  const list =
    language === 'hi'
      ? `इस bazel फाइल में ${info.targets.length} targets हैं (${categoryCounts(info.targets, language)}): ${capped(labels, BAZEL_LIST_CAP, language)}।`
      : `This bazel file has ${info.targets.length} ${info.targets.length === 1 ? 'target' : 'targets'} (${categoryCounts(info.targets, language)}): ${capped(labels, BAZEL_LIST_CAP, language)}.`;
  return [list, ...(context.notes ?? []), ...(warning ? [warning] : [])].join(' ');
}

export function formatBazelTargetDeps(
  context: BazelContext,
  targetName: string,
  language: BazelLanguage = 'en',
): string {
  const { info, fileName } = buildInfoOf(context);
  if (!info) {
    const missing =
      language === 'hi'
        ? `${context.fileName} के साथ कोई BUILD फाइल नहीं मिली, इसलिए target नहीं बता सकता।`
        : `I found no BUILD file beside ${context.fileName}, so I cannot read a target.`;
    return [missing, ...(context.notes ?? [])].join(' ');
  }
  const warning = malformedWarning(info, language);
  const wanted = targetName.trim();
  const names = info.targets.map((target) => target.name);
  if (!wanted) {
    const ask =
      language === 'hi'
        ? `कौनसा target? Targets हैं: ${capped(names, BAZEL_LIST_CAP, language)}।`
        : `Which target? This ${fileName} has: ${capped(names, BAZEL_LIST_CAP, language)}.`;
    return [ask, ...(warning ? [warning] : [])].join(' ');
  }
  const target = info.targets.find((entry) => entry.name === wanted);
  if (!target) {
    const missing =
      language === 'hi'
        ? `इस bazel फाइल में ${wanted} नाम का कोई target नहीं है। Targets हैं: ${capped(names, BAZEL_LIST_CAP, language)}।`
        : `This bazel file has no target named ${wanted}. Its targets are: ${capped(names, BAZEL_LIST_CAP, language)}.`;
    return [missing, ...(warning ? [warning] : [])].join(' ');
  }
  const parts: string[] = [
    language === 'hi'
      ? `${target.name} एक ${target.rule} target है${target.category === 'other' ? '' : ` (${target.category})`}।`
      : `${target.name} is a ${target.rule} target${target.category === 'other' ? '' : ` (${target.category})`}.`,
  ];
  if (target.deps.length > 0) {
    parts.push(
      language === 'hi'
        ? `यह इन पर निर्भर है: ${capped(target.deps, BAZEL_LIST_CAP, language)}।`
        : `It depends on: ${capped(target.deps, BAZEL_LIST_CAP, language)}.`,
    );
  } else if (target.depsFromVariable) {
    parts.push(
      language === 'hi'
        ? 'इसकी deps एक variable से आती हैं, इसलिए नाम नहीं पढ़े गए।'
        : 'Its deps come from a variable, so the names were not read out.',
    );
  } else {
    parts.push(
      language === 'hi'
        ? 'इसकी कोई deps नहीं लिखी गई।'
        : 'It declares no deps.',
    );
  }
  if (target.depsConditional) {
    parts.push(
      language === 'hi'
        ? 'कुछ deps select() से आती हैं, यानी वे शर्त पर निर्भर हैं।'
        : 'Some deps come from select(), so they are conditional.',
    );
  }
  if (target.srcsGlobPatterns !== undefined) {
    parts.push(
      language === 'hi'
        ? `srcs glob() से आते हैं (${target.srcsGlobPatterns} patterns), इसलिए फाइलें गिनी नहीं गईं।`
        : `Its srcs come from glob() (${target.srcsGlobPatterns} ${target.srcsGlobPatterns === 1 ? 'pattern' : 'patterns'}), so the files were not counted.`,
    );
  } else if (target.srcsCount > 0) {
    parts.push(
      language === 'hi'
        ? `इसके ${target.srcsCount} srcs हैं।`
        : `It has ${target.srcsCount} ${target.srcsCount === 1 ? 'src' : 'srcs'}.`,
    );
  } else {
    parts.push(
      language === 'hi' ? 'इसके कोई srcs नहीं लिखे गए।' : 'It declares no srcs.',
    );
  }
  if (target.srcsConditional) {
    parts.push(
      language === 'hi'
        ? 'कुछ srcs select() से आते हैं, यानी वे शर्त पर निर्भर हैं।'
        : 'Some srcs come from select(), so they are conditional.',
    );
  }
  if (target.visibility.length > 0) {
    parts.push(
      language === 'hi'
        ? `Visibility: ${capped(target.visibility, BAZEL_LIST_CAP, language)}।`
        : `Visibility: ${capped(target.visibility, BAZEL_LIST_CAP, language)}.`,
    );
  } else if (info.defaultVisibility.length > 0) {
    parts.push(
      language === 'hi'
        ? `इसकी अपनी visibility नहीं है; package की default visibility लागू है: ${capped(info.defaultVisibility, BAZEL_LIST_CAP, language)}।`
        : `It has no visibility of its own; the package default applies: ${capped(info.defaultVisibility, BAZEL_LIST_CAP, language)}.`,
    );
  } else {
    parts.push(
      language === 'hi'
        ? 'इसकी कोई visibility नहीं लिखी गई, इसलिए यह private है।'
        : 'It declares no visibility, so it is private.',
    );
  }
  if (target.tags.length > 0) {
    parts.push(
      language === 'hi'
        ? `Tags: ${capped(target.tags, BAZEL_LIST_CAP, language)}।`
        : `Tags: ${capped(target.tags, BAZEL_LIST_CAP, language)}.`,
    );
  }
  if (target.hiddenAttrs.length > 0) {
    parts.push(
      language === 'hi'
        ? `Secret जैसी attribute values छिपी हैं, सिर्फ नाम: ${target.hiddenAttrs.join(', ')}।`
        : `Secret-looking attribute values are hidden, names only: ${target.hiddenAttrs.join(', ')}.`,
    );
  }
  parts.push(
    language === 'hi'
      ? 'मैंने bazel नहीं चलाया; यह सिर्फ पढ़ना है।'
      : 'I did not run bazel; this is read-only.',
  );
  for (const note of context.notes ?? []) {
    parts.push(note);
  }
  if (warning) {
    parts.push(warning);
  }
  return parts.join(' ');
}

export function formatBazelNoFile(
  openName: string | undefined,
  language: BazelLanguage = 'en',
): string {
  if (language === 'hi') {
    return openName
      ? `खुली फाइल ${openName} है, bazel फाइल नहीं, और इस फोल्डर के साथ कोई BUILD फाइल या ऊपर तक कोई MODULE.bazel या WORKSPACE नहीं मिला। पहले वह फाइल खोलिए।`
      : 'कोई bazel फाइल नहीं मिली। पहले BUILD, MODULE.bazel या WORKSPACE खोलिए, फिर पूछिए।';
  }
  return openName
    ? `The open file is ${openName}, not a bazel file, and I found no BUILD file beside it and no MODULE.bazel or WORKSPACE up to the project folder. Open a bazel file first.`
    : 'I found no bazel file. Open a BUILD, MODULE.bazel or WORKSPACE file first, then ask again.';
}

export function formatBazelTooLarge(
  fileName: string,
  language: BazelLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा।`
    : `${fileName} is over one megabyte, so I did not read it.`;
}
