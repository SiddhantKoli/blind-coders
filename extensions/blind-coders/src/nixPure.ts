/**
 * Nix flake / shell reader — pure TypeScript, no VS Code
 * dependency.
 *
 * A focused Nix scanner (read-only, offline): it tokenises Nix
 * text respecting double-quoted strings (including `${...}`
 * interpolation with nested strings), indented `''...''` strings,
 * `#` and `/* *\/` comments and path literals, then reads the
 * expression shape — attribute sets (including dotted paths like
 * `inputs.nixpkgs.url`), `let`/`in`, function argument patterns
 * (`{ self, nixpkgs, ... }:`), lists, `with`, and applications
 * such as `pkgs.mkShell { ... }`. Nothing is ever evaluated:
 * expressions are named, not run, and nix is never invoked.
 *
 * Safety is by construction: values that must never be spoken
 * are dropped while summarising, before any spoken string is
 * built. Input URLs are reduced to host (or scheme) and ref
 * only, so credentials in a URL can never be read out;
 * secret-looking attribute values (password / secret / token /
 * api key / …) are counted and hidden; `shellHook` contents are
 * never read out, only their presence; `nixConfig` values are
 * never read out. `flake.lock` is read for locked input names
 * only — hashes in it are never extracted, let alone spoken.
 * Malformed or unbalanced Nix produces a spoken warning — the
 * summary is never half-read silently.
 */

export type NixLanguage = 'en' | 'hi';

export const NIX_MAX_BYTES = 1024 * 1024;

export interface NixInput {
  name: string;
  /** Host (github.com) or scheme (github) — never credentials. */
  urlHost?: string;
  /** Branch/tag ref only, sanitised. */
  urlRef?: string;
  urlKind?: 'host' | 'scheme' | 'local-path' | 'expression';
  /** `flake = false;` on the input. */
  flakeFalse?: boolean;
  follows: { path: string; target: string }[];
}

export interface NixOutputKind {
  kind: string;
  names: string[];
  systems: string[];
}

export interface NixShellGroup {
  label: 'packages' | 'buildInputs' | 'nativeBuildInputs';
  names: string[];
}

export interface NixShell {
  /** Where it was found, e.g. "devShells.x86_64-linux.default". */
  source: string;
  file: string;
  groups: NixShellGroup[];
  packageCount: number;
  shellHookLines?: number;
  otherAttrs: string[];
}

export type NixWarningKind =
  | 'unbalanced'
  | 'unterminated-string'
  | 'unterminated-comment'
  | 'malformed';

export interface NixWarning {
  file: string;
  line: number;
  kind: NixWarningKind;
}

export interface NixUnreadFile {
  name: string;
  reason: 'too-large' | 'unreadable';
}

export interface NixProject {
  files: string[];
  primaryFile: string;
  primaryKind: 'flake' | 'shell' | 'default' | 'nix';
  hasFlake: boolean;
  flakeFile?: string;
  description?: string;
  inputs: NixInput[];
  outputs: NixOutputKind[];
  otherOutputs: string[];
  systems: string[];
  eachDefaultSystem: boolean;
  shell?: NixShell;
  /** Generic shape of the primary file when it is not a flake. */
  genericKind?: string;
  topKeys: string[];
  functionArgs: string[];
  pname?: string;
  version?: string;
  derivationInputs: string[];
  nixConfigKeys: string[];
  lockPresent: boolean;
  lockedInputs: string[];
  lockMalformed: boolean;
  lockTooLarge: boolean;
  secretAttrsHidden: number;
  warnings: NixWarning[];
  unreadFiles: NixUnreadFile[];
}

export function isNixFileName(name: string): boolean {
  return name.endsWith('.nix');
}

const SECRET_ATTR =
  /(password|passwd|secret|token|api[-_]?key|private[-_]?key|credential|access[-_]?key|auth[-_]?key|client[-_]?secret|access[-_]?tokens)/i;

export function isSecretNixAttrName(name: string): boolean {
  return SECRET_ATTR.test(name);
}

/**
 * Make a literal string safe to speak: collapse whitespace,
 * strip URL credentials, redact secret-looking assignments and
 * long opaque blobs, then cap the length.
 */
export function spokenNixString(value: string, cap = 160): string {
  let text = value.replace(/\s+/g, ' ').trim();
  // scheme://user:pass@host -> scheme://host
  text = text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi, '$1');
  text = text.replace(
    /\b(password|passwd|secret|token|api[-_ ]?key|access[-_ ]?key)\b(\s*[:=]\s*)\S+/gi,
    '$1$2hidden',
  );
  // Long opaque blobs (hashes, keys) are never read out.
  text = text.replace(/\b[A-Za-z0-9+/=_-]{40,}\b/g, 'hidden');
  if (text.length > cap) {
    text = `${text.slice(0, cap).trimEnd()}...`;
  }
  return text;
}

export interface NixUrlSummary {
  host?: string;
  ref?: string;
  kind: 'host' | 'scheme' | 'local-path' | 'expression';
}

function cleanRef(ref: string | undefined): string | undefined {
  if (!ref) {
    return undefined;
  }
  let decoded = ref;
  try {
    decoded = decodeURIComponent(ref);
  } catch {
    decoded = ref;
  }
  const clean = decoded.replace(/[^A-Za-z0-9._\-/]/g, '').slice(0, 60);
  return clean || undefined;
}

/**
 * Reduce an input URL to host/scheme + ref only. The path, the
 * query (apart from `ref`), and any credentials are dropped, so
 * `https://user:pass@github.com/o/r?ref=main&token=x` speaks as
 * host github.com, ref main — nothing else survives.
 */
export function sanitizeNixUrl(url: string): NixUrlSummary {
  const text = url.trim();
  if (
    text.startsWith('./') ||
    text.startsWith('../') ||
    text.startsWith('/') ||
    text.startsWith('~/') ||
    text.startsWith('path:') ||
    text.startsWith('file:')
  ) {
    return { kind: 'local-path' };
  }
  const withHost =
    /^[a-z][a-z0-9+.-]*:\/\/(?:[^/@\s]+@)?([^/:\s?#]+)(?::\d+)?(?:\/[^?#]*)?(?:\?([^#]*))?/i.exec(
      text,
    );
  if (withHost) {
    const query = withHost[2] ?? '';
    const refMatch = /(?:^|&)ref=([^&]*)/.exec(query);
    return {
      kind: 'host',
      host: withHost[1].toLowerCase(),
      ref: cleanRef(refMatch?.[1]),
    };
  }
  const shorthand = /^([a-z][a-z0-9+.-]*):(.+)$/i.exec(text);
  if (shorthand) {
    const scheme = shorthand[1].toLowerCase();
    const rest = shorthand[2];
    if (scheme === 'github' || scheme === 'gitlab' || scheme === 'sourcehut') {
      // owner/repo[/ref...] — only the ref is spoken.
      const parts = rest.split('/').filter(Boolean);
      const ref = parts.length > 2 ? parts.slice(2).join('/') : undefined;
      return { kind: 'scheme', host: scheme, ref: cleanRef(ref) };
    }
    if (scheme === 'flake') {
      return { kind: 'scheme', host: 'flake registry' };
    }
    // git+ssh:host/path?ref=… and friends: host + ref only.
    const hostMatch = /^(?:[^/@\s]+@)?([^/:\s?#]+)/.exec(rest);
    const refMatch = /[?&]ref=([^&#]*)/.exec(rest);
    if (hostMatch && rest.includes('/')) {
      return {
        kind: 'host',
        host: hostMatch[1].toLowerCase(),
        ref: cleanRef(refMatch?.[1]),
      };
    }
    return { kind: 'scheme', host: scheme };
  }
  return { kind: 'expression' };
}

/**
 * Locked input names from flake.lock. Only the root node's
 * input names are read; every other field (hashes included) is
 * ignored by construction.
 */
export function parseFlakeLock(text: string): {
  names: string[];
  malformed: boolean;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { names: [], malformed: true };
  }
  const nodes = (parsed as { nodes?: Record<string, unknown> })?.nodes;
  if (!nodes || typeof nodes !== 'object') {
    return { names: [], malformed: true };
  }
  const root = nodes['root'] as { inputs?: Record<string, unknown> } | undefined;
  if (root?.inputs && typeof root.inputs === 'object') {
    return { names: Object.keys(root.inputs), malformed: false };
  }
  return {
    names: Object.keys(nodes).filter((name) => name !== 'root'),
    malformed: false,
  };
}

// ---------------------------------------------------------------------------
// Tokeniser
// ---------------------------------------------------------------------------

type TokenKind = 'ident' | 'string' | 'number' | 'path' | 'uri' | 'punct';

interface Token {
  kind: TokenKind;
  text: string;
  /** Literal string content (interpolations as "expression"). */
  value?: string;
  interpolated?: boolean;
  line: number;
}

const KEYWORDS = new Set([
  'let',
  'in',
  'rec',
  'with',
  'inherit',
  'assert',
  'if',
  'then',
  'else',
]);

function tokenise(
  text: string,
  file: string,
  warnings: NixWarning[],
): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  const n = text.length;

  const advance = (count: number): void => {
    for (let k = 0; k < count && i < n; k++) {
      if (text[i] === '\n') {
        line++;
      }
      i++;
    }
  };

  // Scan a double-quoted string starting at the opening quote.
  // Returns literal content with interpolations replaced.
  const scanDoubleString = (): { value: string; interpolated: boolean } => {
    const startLine = line;
    advance(1); // opening "
    let value = '';
    let interpolated = false;
    while (i < n) {
      const ch = text[i];
      if (ch === '"') {
        advance(1);
        return { value, interpolated };
      }
      if (ch === '\\' && i + 1 < n) {
        const esc = text[i + 1];
        if (esc === '$' && text[i + 2] === '{') {
          value += '${';
          advance(3);
          continue;
        }
        value +=
          esc === 'n' ? '\n' : esc === 'r' ? '\r' : esc === 't' ? '\t' : esc;
        advance(2);
        continue;
      }
      if (ch === '$' && text[i + 1] === '{') {
        interpolated = true;
        value += ' expression ';
        advance(2);
        skipInterpolation();
        continue;
      }
      value += ch;
      advance(1);
    }
    warnings.push({ file, line: startLine, kind: 'unterminated-string' });
    return { value, interpolated };
  };

  // Scan an indented ''...'' string starting at the first quote.
  const scanIndentedString = (): { value: string; interpolated: boolean } => {
    const startLine = line;
    advance(2); // opening ''
    let value = '';
    let interpolated = false;
    while (i < n) {
      if (text.startsWith("'''", i)) {
        value += "''";
        advance(3);
        continue;
      }
      if (text.startsWith("''$", i)) {
        value += '$';
        advance(3);
        continue;
      }
      if (text.startsWith("''\\", i) && i + 3 < n) {
        const esc = text[i + 3];
        value +=
          esc === 'n' ? '\n' : esc === 'r' ? '\r' : esc === 't' ? '\t' : esc;
        advance(4);
        continue;
      }
      if (text.startsWith("''", i)) {
        advance(2);
        return { value, interpolated };
      }
      if (text[i] === '$' && text[i + 1] === '{') {
        interpolated = true;
        value += ' expression ';
        advance(2);
        skipInterpolation();
        continue;
      }
      value += text[i];
      advance(1);
    }
    warnings.push({ file, line: startLine, kind: 'unterminated-string' });
    return { value, interpolated };
  };

  // Inside ${ ... } of a string: skip to the matching brace,
  // respecting nested strings and comments.
  const skipInterpolation = (): void => {
    let depth = 1;
    while (i < n && depth > 0) {
      const ch = text[i];
      if (ch === '"') {
        scanDoubleString();
        continue;
      }
      if (ch === "'" && text[i + 1] === "'") {
        scanIndentedString();
        continue;
      }
      if (ch === '#') {
        while (i < n && text[i] !== '\n') {
          advance(1);
        }
        continue;
      }
      if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
      }
      advance(1);
    }
  };

  while (i < n) {
    const ch = text[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      advance(1);
      continue;
    }
    if (ch === '#') {
      while (i < n && text[i] !== '\n') {
        advance(1);
      }
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const startLine = line;
      advance(2);
      let closed = false;
      while (i < n) {
        if (text[i] === '*' && text[i + 1] === '/') {
          advance(2);
          closed = true;
          break;
        }
        advance(1);
      }
      if (!closed) {
        warnings.push({ file, line: startLine, kind: 'unterminated-comment' });
      }
      continue;
    }
    const startLine = line;
    if (ch === '"') {
      const scanned = scanDoubleString();
      tokens.push({
        kind: 'string',
        text: scanned.value,
        value: scanned.value,
        interpolated: scanned.interpolated,
        line: startLine,
      });
      continue;
    }
    if (ch === "'" && text[i + 1] === "'") {
      const scanned = scanIndentedString();
      tokens.push({
        kind: 'string',
        text: scanned.value,
        value: scanned.value,
        interpolated: scanned.interpolated,
        line: startLine,
      });
      continue;
    }
    const rest = text.slice(i);
    // Angle-bracket path <nixpkgs>, <nixpkgs/lib>.
    const angle = /^<[A-Za-z0-9._\-+/]+>/.exec(rest);
    if (angle) {
      tokens.push({ kind: 'path', text: angle[0], line: startLine });
      advance(angle[0].length);
      continue;
    }
    // Relative / home / absolute path literals. An absolute path
    // after a value token is division instead (a / b).
    const prev = tokens[tokens.length - 1];
    const prevIsValue =
      prev !== undefined &&
      (prev.kind === 'ident' ||
        prev.kind === 'number' ||
        prev.kind === 'string' ||
        prev.kind === 'path' ||
        prev.text === ')' ||
        prev.text === ']' ||
        prev.text === '}');
    const pathMatch =
      /^(?:\.{1,2}\/|~\/)[A-Za-z0-9._\-+/]*/.exec(rest) ??
      (!prevIsValue
        ? /^\/[A-Za-z0-9._\-][A-Za-z0-9._\-+/]*/.exec(rest)
        : null);
    if (pathMatch && pathMatch[0].length > 1) {
      tokens.push({ kind: 'path', text: pathMatch[0], line: startLine });
      advance(pathMatch[0].length);
      continue;
    }
    // Bare URI literal (scheme://… or github:owner/repo).
    const uri =
      /^[a-z][a-z0-9+.-]*:\/\/[^\s;}\]\)"']+/i.exec(rest) ??
      /^(?:github|gitlab|sourcehut|git\+[a-z]+|path|flake):[^\s;}\]\)"']+/i.exec(
        rest,
      );
    if (uri) {
      tokens.push({ kind: 'uri', text: uri[0], line: startLine });
      advance(uri[0].length);
      continue;
    }
    const number = /^[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/.exec(rest);
    if (number) {
      tokens.push({ kind: 'number', text: number[0], line: startLine });
      advance(number[0].length);
      continue;
    }
    const ident = /^[A-Za-z_][A-Za-z0-9_'-]*/.exec(rest);
    if (ident) {
      tokens.push({ kind: 'ident', text: ident[0], line: startLine });
      advance(ident[0].length);
      continue;
    }
    const multi = /^(?:\.\.\.|==|!=|<=|>=|&&|\|\||->|\+\+|\/\/|\$\{)/.exec(rest);
    if (multi) {
      tokens.push({ kind: 'punct', text: multi[0], line: startLine });
      advance(multi[0].length);
      continue;
    }
    tokens.push({ kind: 'punct', text: ch, line: startLine });
    advance(1);
  }
  return tokens;
}

// ---------------------------------------------------------------------------
// Expression scanner (shape only — nothing is evaluated)
// ---------------------------------------------------------------------------

type Node =
  | { kind: 'attrset'; bindings: Binding[]; line: number }
  | { kind: 'list'; items: Node[]; line: number }
  | { kind: 'string'; value: string; interpolated: boolean; line: number }
  | { kind: 'ident'; name: string; line: number }
  | { kind: 'path'; text: string; line: number }
  | { kind: 'uri'; text: string; line: number }
  | { kind: 'number'; text: string; line: number }
  | { kind: 'function'; args: string[]; body: Node; line: number }
  | { kind: 'let'; bindings: Binding[]; body: Node; line: number }
  | { kind: 'with'; body: Node; line: number }
  | { kind: 'apply'; fn: Node; args: Node[]; line: number }
  | { kind: 'select'; path: string[]; line: number }
  | { kind: 'binary'; op: string; left: Node; right: Node; line: number }
  | { kind: 'other'; line: number };

interface Binding {
  /** Dotted attribute path segments (dynamic ones as "expression"). */
  path: string[];
  value: Node;
  line: number;
}

const BINARY_OPS = new Set([
  '==',
  '!=',
  '<',
  '<=',
  '>',
  '>=',
  '&&',
  '||',
  '->',
  '+',
  '-',
  '*',
  '/',
  '++',
  '//',
]);

class Parser {
  private pos = 0;

  constructor(
    private tokens: Token[],
    private file: string,
    private warnings: NixWarning[],
  ) {}

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.pos + offset];
  }

  private next(): Token | undefined {
    return this.tokens[this.pos++];
  }

  private warn(line: number, kind: NixWarningKind): void {
    this.warnings.push({ file: this.file, line, kind });
  }

  parseTop(): Node {
    const node = this.parseExpr();
    const leftover = this.peek();
    if (leftover) {
      this.warn(
        leftover.line,
        leftover.text === '}' || leftover.text === ']' || leftover.text === ')'
          ? 'unbalanced'
          : 'malformed',
      );
    }
    return node;
  }

  parseExpr(): Node {
    const token = this.peek();
    if (!token) {
      return { kind: 'other', line: this.tokens.at(-1)?.line ?? 1 };
    }
    if (token.kind === 'ident') {
      if (token.text === 'let') {
        this.next();
        const bindings = this.parseBindings('in');
        if (this.peek()?.text === 'in') {
          this.next();
        } else {
          this.warn(token.line, 'malformed');
        }
        return {
          kind: 'let',
          bindings,
          body: this.parseExpr(),
          line: token.line,
        };
      }
      if (token.text === 'with') {
        this.next();
        this.parseExpr(); // the scope expression, shape only
        if (this.peek()?.text === ';') {
          this.next();
        } else {
          this.warn(token.line, 'malformed');
        }
        return { kind: 'with', body: this.parseExpr(), line: token.line };
      }
      if (token.text === 'assert') {
        this.next();
        this.parseExpr();
        if (this.peek()?.text === ';') {
          this.next();
        }
        return this.parseExpr();
      }
      if (token.text === 'if') {
        this.next();
        this.parseExpr();
        if (this.peek()?.text === 'then') {
          this.next();
        }
        const thenNode = this.parseExpr();
        if (this.peek()?.text === 'else') {
          this.next();
          this.parseExpr();
        }
        return thenNode;
      }
      // Simple lambda: name: body — or name @ { pattern }: body.
      if (this.peek(1)?.text === ':') {
        this.next();
        this.next();
        return {
          kind: 'function',
          args: [token.text],
          body: this.parseExpr(),
          line: token.line,
        };
      }
      if (this.peek(1)?.text === '@' && this.peek(2)?.text === '{') {
        this.next();
        this.next();
        const args = this.parsePattern();
        if (this.peek()?.text === ':') {
          this.next();
        }
        return {
          kind: 'function',
          args: [token.text, ...args],
          body: this.parseExpr(),
          line: token.line,
        };
      }
    }
    if (token.text === '{' && this.isPatternAhead()) {
      const args = this.parsePattern();
      let allArgs = args;
      if (this.peek()?.text === '@') {
        this.next();
        const name = this.next();
        if (name?.kind === 'ident') {
          allArgs = [name.text, ...args];
        }
      }
      if (this.peek()?.text === ':') {
        this.next();
      }
      return {
        kind: 'function',
        args: allArgs,
        body: this.parseExpr(),
        line: token.line,
      };
    }
    return this.parseBinary(this.parseApply());
  }

  /** `{ ... }` followed by `:` or `@` is a function pattern. */
  private isPatternAhead(): boolean {
    let depth = 0;
    for (let i = this.pos; i < this.tokens.length; i++) {
      const text = this.tokens[i].text;
      if (text === '{' || text === '${') {
        depth++;
      } else if (text === '}') {
        depth--;
        if (depth === 0) {
          const after = this.tokens[i + 1]?.text;
          return after === ':' || after === '@';
        }
      }
    }
    return false;
  }

  private parsePattern(): string[] {
    const args: string[] = [];
    const open = this.next(); // {
    while (this.peek() && this.peek()?.text !== '}') {
      const token = this.next();
      if (!token) {
        break;
      }
      if (token.kind === 'ident' && !KEYWORDS.has(token.text)) {
        args.push(token.text);
        if (this.peek()?.text === '?') {
          this.next();
          this.parseExpr(); // default value, shape only
        }
      } else if (token.text === '...') {
        args.push('...');
      }
      if (this.peek()?.text === ',') {
        this.next();
      }
    }
    if (this.peek()?.text === '}') {
      this.next();
    } else {
      this.warn(open?.line ?? 1, 'unbalanced');
    }
    return args;
  }

  private parseBinary(left: Node): Node {
    for (;;) {
      const token = this.peek();
      if (!token) {
        return left;
      }
      if (token.text === '?') {
        // has-attribute: a ? b.c
        this.next();
        this.parseAttrPath();
        left = { kind: 'other', line: token.line };
        continue;
      }
      if (!BINARY_OPS.has(token.text)) {
        return left;
      }
      this.next();
      const right = this.parseApply();
      left = {
        kind: 'binary',
        op: token.text,
        left,
        right,
        line: token.line,
      };
    }
  }

  private canStartSimple(token: Token | undefined): boolean {
    if (!token) {
      return false;
    }
    if (token.kind === 'string' || token.kind === 'number') {
      return true;
    }
    if (token.kind === 'path' || token.kind === 'uri') {
      return true;
    }
    if (token.kind === 'ident') {
      return !KEYWORDS.has(token.text) && token.text !== 'or';
    }
    return token.text === '(' || token.text === '[' || token.text === '{';
  }

  private parseApply(): Node {
    const fn = this.parseSimple();
    const args: Node[] = [];
    while (this.canStartSimple(this.peek())) {
      // A `{` that opens a function pattern is not an argument.
      if (this.peek()?.text === '{' && this.isPatternAhead()) {
        break;
      }
      args.push(this.parseSimple());
    }
    if (args.length === 0) {
      return fn;
    }
    return { kind: 'apply', fn, args, line: fn.line };
  }

  private parseSimple(): Node {
    const token = this.peek();
    if (!token) {
      return { kind: 'other', line: this.tokens.at(-1)?.line ?? 1 };
    }
    let node: Node;
    if (token.kind === 'string') {
      this.next();
      node = {
        kind: 'string',
        value: token.value ?? '',
        interpolated: token.interpolated ?? false,
        line: token.line,
      };
    } else if (token.kind === 'number') {
      this.next();
      node = { kind: 'number', text: token.text, line: token.line };
    } else if (token.kind === 'path') {
      this.next();
      node = { kind: 'path', text: token.text, line: token.line };
    } else if (token.kind === 'uri') {
      this.next();
      node = { kind: 'uri', text: token.text, line: token.line };
    } else if (token.text === '(') {
      this.next();
      node = this.parseExpr();
      if (this.peek()?.text === ')') {
        this.next();
      } else {
        this.warn(token.line, 'unbalanced');
      }
    } else if (token.text === '[') {
      this.next();
      const items: Node[] = [];
      while (this.peek() && this.peek()?.text !== ']') {
        const before = this.pos;
        items.push(this.parseSimple());
        if (this.pos === before) {
          this.next(); // guarantee progress on malformed input
        }
      }
      if (this.peek()?.text === ']') {
        this.next();
      } else {
        this.warn(token.line, 'unbalanced');
      }
      node = { kind: 'list', items, line: token.line };
    } else if (token.text === '{') {
      node = this.parseAttrset();
    } else if (token.kind === 'ident' && token.text === 'rec' && this.peek(1)?.text === '{') {
      this.next();
      node = this.parseAttrset();
    } else if (token.text === '!' || token.text === '-') {
      this.next();
      this.parseSimple();
      node = { kind: 'other', line: token.line };
    } else if (token.kind === 'ident' && !KEYWORDS.has(token.text)) {
      this.next();
      node = { kind: 'ident', name: token.text, line: token.line };
    } else {
      // Unexpected token: consume it so parsing always progresses.
      this.next();
      this.warn(token.line, 'malformed');
      return { kind: 'other', line: token.line };
    }
    // Select chain: a.b."c".${expr} (or default)
    for (;;) {
      if (this.peek()?.text !== '.') {
        break;
      }
      const path: string[] =
        node.kind === 'ident'
          ? [node.name]
          : node.kind === 'select'
            ? [...node.path]
            : ['expression'];
      let consumed = false;
      while (this.peek()?.text === '.') {
        this.next();
        const segment = this.peek();
        if (segment?.kind === 'ident') {
          path.push(segment.text);
          this.next();
          consumed = true;
        } else if (segment?.kind === 'string') {
          path.push(segment.value ?? 'expression');
          this.next();
          consumed = true;
        } else if (segment?.text === '${') {
          this.skipDynamicAttr();
          path.push('expression');
          consumed = true;
        } else {
          this.warn(segment?.line ?? token.line, 'malformed');
          break;
        }
      }
      if (!consumed) {
        break;
      }
      node = { kind: 'select', path, line: token.line };
      if (this.peek()?.text === 'or') {
        this.next();
        this.parseSimple(); // default value, shape only
      }
    }
    return node;
  }

  private skipDynamicAttr(): void {
    let depth = 0;
    while (this.peek()) {
      const token = this.next();
      if (!token) {
        break;
      }
      if (token.text === '${' || token.text === '{') {
        depth++;
      } else if (token.text === '}') {
        depth--;
        if (depth === 0) {
          break;
        }
      }
    }
  }

  private parseAttrset(): Node {
    const open = this.next(); // {
    const bindings = this.parseBindings('}');
    if (this.peek()?.text === '}') {
      this.next();
    } else {
      this.warn(open?.line ?? 1, 'unbalanced');
    }
    return { kind: 'attrset', bindings, line: open?.line ?? 1 };
  }

  /** Attribute path segments: ident, "string", or ${dynamic}. */
  private parseAttrPath(): string[] {
    const path: string[] = [];
    for (;;) {
      const token = this.peek();
      if (token?.kind === 'ident') {
        path.push(token.text);
        this.next();
      } else if (token?.kind === 'string') {
        path.push(token.value ?? 'expression');
        this.next();
      } else if (token?.text === '${') {
        this.skipDynamicAttr();
        path.push('expression');
      } else {
        break;
      }
      if (this.peek()?.text === '.') {
        this.next();
        continue;
      }
      break;
    }
    return path;
  }

  private parseBindings(end: '}' | 'in'): Binding[] {
    const bindings: Binding[] = [];
    for (;;) {
      const token = this.peek();
      if (!token || token.text === end) {
        return bindings;
      }
      if (token.kind === 'ident' && token.text === 'inherit') {
        this.next();
        if (this.peek()?.text === '(') {
          this.next();
          this.parseExpr();
          if (this.peek()?.text === ')') {
            this.next();
          }
        }
        while (this.peek()?.kind === 'ident') {
          const name = this.next();
          if (name) {
            bindings.push({
              path: [name.text],
              value: { kind: 'ident', name: name.text, line: name.line },
              line: name.line,
            });
          }
        }
        if (this.peek()?.text === ';') {
          this.next();
        } else {
          this.warn(token.line, 'malformed');
        }
        continue;
      }
      const before = this.pos;
      const path = this.parseAttrPath();
      if (path.length === 0 || this.peek()?.text !== '=') {
        this.warn(token.line, 'malformed');
        // Recover at the next semicolon or the end marker.
        while (
          this.peek() &&
          this.peek()?.text !== ';' &&
          this.peek()?.text !== end
        ) {
          this.next();
        }
        if (this.peek()?.text === ';') {
          this.next();
        }
        if (this.pos === before) {
          this.next();
        }
        continue;
      }
      this.next(); // =
      const value = this.parseExpr();
      bindings.push({ path, value, line: token.line });
      if (this.peek()?.text === ';') {
        this.next();
      } else if (this.peek() && this.peek()?.text !== end) {
        this.warn(token.line, 'malformed');
      }
    }
  }
}

function parseNixFile(
  name: string,
  text: string,
  warnings: NixWarning[],
): Node {
  const tokens = tokenise(text, name, warnings);
  return new Parser(tokens, name, warnings).parseTop();
}

// ---------------------------------------------------------------------------
// Extraction
// ---------------------------------------------------------------------------

/** Nested view of bindings, merging dotted paths and attrsets. */
interface Tree {
  node?: Node;
  children: Map<string, Tree>;
}

function treeFromBindings(bindings: Binding[]): Map<string, Tree> {
  const root = new Map<string, Tree>();
  for (const binding of bindings) {
    let level = root;
    let entry: Tree | undefined;
    for (const segment of binding.path) {
      entry = level.get(segment);
      if (!entry) {
        entry = { children: new Map() };
        level.set(segment, entry);
      }
      level = entry.children;
    }
    if (!entry) {
      continue;
    }
    entry.node = binding.value;
    if (binding.value.kind === 'attrset') {
      for (const [key, child] of treeFromBindings(binding.value.bindings)) {
        entry.children.set(key, child);
      }
    }
  }
  return root;
}

function unwrap(node: Node | undefined): Node | undefined {
  let current = node;
  for (let depth = 0; depth < 8 && current; depth++) {
    if (current.kind === 'function' || current.kind === 'let' || current.kind === 'with') {
      current = current.body;
      continue;
    }
    return current;
  }
  return current;
}

function stringValue(node: Node | undefined): string | undefined {
  const unwrapped = unwrap(node);
  if (unwrapped?.kind === 'string') {
    return unwrapped.value;
  }
  if (unwrapped?.kind === 'uri') {
    return unwrapped.text;
  }
  return undefined;
}

function isInterpolated(node: Node | undefined): boolean {
  const unwrapped = unwrap(node);
  return unwrapped?.kind === 'string' && unwrapped.interpolated;
}

const SYSTEM_NAME =
  /^(?:x86_64|aarch64|i686|armv[0-9]+l?|riscv64|powerpc64le|s390x|mips64el)-(?:linux|darwin|freebsd|netbsd|openbsd|windows)$/;

const OUTPUT_KINDS = [
  'packages',
  'devShells',
  'apps',
  'checks',
  'formatter',
  'nixosConfigurations',
  'homeConfigurations',
];

function collectFollows(
  tree: Map<string, Tree>,
  prefix: string,
  into: { path: string; target: string }[],
): void {
  for (const [name, entry] of tree) {
    // inputs.<name>.inputs.<sub>.follows speaks as <name>.<sub>.
    const here =
      name === 'inputs' ? prefix : prefix ? `${prefix}.${name}` : name;
    if (name === 'follows') {
      const target = stringValue(entry.node);
      if (target) {
        into.push({ path: prefix, target: spokenNixString(target, 60) });
      }
      continue;
    }
    collectFollows(entry.children, here, into);
  }
}

function extractInputs(flakeTree: Map<string, Tree>): NixInput[] {
  const inputsTree = flakeTree.get('inputs')?.children;
  if (!inputsTree) {
    return [];
  }
  const inputs: NixInput[] = [];
  for (const [name, entry] of inputsTree) {
    const input: NixInput = { name, follows: [] };
    const urlNode = entry.children.get('url')?.node;
    if (urlNode) {
      if (isInterpolated(urlNode)) {
        input.urlKind = 'expression';
      } else {
        const url = stringValue(urlNode);
        if (url !== undefined) {
          const summary = sanitizeNixUrl(url);
          input.urlKind = summary.kind;
          input.urlHost = summary.host;
          input.urlRef = summary.ref;
        }
      }
    }
    const flakeNode = unwrap(entry.children.get('flake')?.node);
    if (flakeNode?.kind === 'ident' && flakeNode.name === 'false') {
      input.flakeFalse = true;
    }
    // inputs.<name>.inputs.<sub>.follows = "…" and a direct
    // inputs.<name>.follows = "…" both count as relationships.
    const nested: { path: string; target: string }[] = [];
    collectFollows(entry.children, name, nested);
    input.follows = nested;
    inputs.push(input);
  }
  return inputs;
}

/**
 * Find attribute-set shapes inside an outputs expression without
 * evaluating it: unwrap functions/let/with, and look inside
 * application arguments (eachDefaultSystem (system: { … })).
 */
function outputTrees(node: Node | undefined, depth = 0): Map<string, Tree>[] {
  if (!node || depth > 6) {
    return [];
  }
  const unwrapped = unwrap(node);
  if (!unwrapped) {
    return [];
  }
  if (unwrapped.kind === 'attrset') {
    return [treeFromBindings(unwrapped.bindings)];
  }
  if (unwrapped.kind === 'apply') {
    const trees: Map<string, Tree>[] = [];
    for (const arg of unwrapped.args) {
      trees.push(...outputTrees(arg, depth + 1));
    }
    return trees;
  }
  if (unwrapped.kind === 'binary' && unwrapped.op === '//') {
    return [
      ...outputTrees(unwrapped.left, depth + 1),
      ...outputTrees(unwrapped.right, depth + 1),
    ];
  }
  return [];
}

function namesUnder(entry: Tree | undefined): { names: string[]; systems: string[] } {
  const names: string[] = [];
  const systems: string[] = [];
  if (!entry) {
    return { names, systems };
  }
  // Direct children may be systems (packages.x86_64-linux.default)
  // or plain names (nixosConfigurations.laptop).
  for (const [key, child] of entry.children) {
    if (SYSTEM_NAME.test(key)) {
      systems.push(key);
      for (const name of child.children.keys()) {
        if (!names.includes(name)) {
          names.push(name);
        }
      }
      if (child.children.size === 0 && child.node) {
        // formatter.x86_64-linux = pkgs.nixfmt; — no name under it.
      }
    } else if (!names.includes(key)) {
      names.push(key);
    }
  }
  // Value built by a helper: packages = forAllSystems (system:
  // { default = …; }); — names hide in the inner attribute set.
  if (names.length === 0 && entry.node) {
    for (const tree of outputTrees(entry.node)) {
      for (const key of tree.keys()) {
        if (SYSTEM_NAME.test(key)) {
          if (!systems.includes(key)) {
            systems.push(key);
          }
        } else if (!names.includes(key)) {
          names.push(key);
        }
      }
    }
  }
  return { names, systems };
}

function extractOutputs(
  flakeTree: Map<string, Tree>,
  systems: Set<string>,
): { outputs: NixOutputKind[]; otherOutputs: string[] } {
  const outputsEntry = flakeTree.get('outputs');
  const trees = outputTrees(outputsEntry?.node);
  const byKind = new Map<string, NixOutputKind>();
  const other = new Set<string>();
  for (const tree of trees) {
    for (const [key, entry] of tree) {
      if (OUTPUT_KINDS.includes(key)) {
        const found = namesUnder(entry);
        const existing = byKind.get(key) ?? { kind: key, names: [], systems: [] };
        for (const name of found.names) {
          if (!existing.names.includes(name)) {
            existing.names.push(name);
          }
        }
        for (const system of found.systems) {
          if (!existing.systems.includes(system)) {
            existing.systems.push(system);
          }
          systems.add(system);
        }
        byKind.set(key, existing);
      } else if (!isSecretNixAttrName(key)) {
        other.add(key);
      }
    }
  }
  return {
    outputs: OUTPUT_KINDS.filter((kind) => byKind.has(kind)).map(
      (kind) => byKind.get(kind) as NixOutputKind,
    ),
    otherOutputs: [...other],
  };
}

/** Systems named in let bindings: systems = [ "x86_64-linux" ]; */
function collectLetSystems(node: Node, systems: Set<string>, depth = 0): void {
  if (depth > 10) {
    return;
  }
  if (node.kind === 'let') {
    for (const binding of node.bindings) {
      const last = binding.path.at(-1);
      const value = unwrap(binding.value);
      if (last === 'systems' && value?.kind === 'list') {
        for (const item of value.items) {
          const text = stringValue(item);
          if (text && SYSTEM_NAME.test(text)) {
            systems.add(text);
          }
        }
      }
      if (last === 'system') {
        const text = stringValue(binding.value);
        if (text && SYSTEM_NAME.test(text)) {
          systems.add(text);
        }
      }
      collectLetSystems(binding.value, systems, depth + 1);
    }
    collectLetSystems(node.body, systems, depth + 1);
  } else if (node.kind === 'function' || node.kind === 'with') {
    collectLetSystems(node.body, systems, depth + 1);
  } else if (node.kind === 'attrset') {
    for (const binding of node.bindings) {
      collectLetSystems(binding.value, systems, depth + 1);
    }
  } else if (node.kind === 'apply') {
    for (const arg of node.args) {
      collectLetSystems(arg, systems, depth + 1);
    }
  }
}

function mentionsEachDefaultSystem(text: string): boolean {
  return /\beachDefaultSystem\b/.test(text);
}

function fnName(node: Node): string | undefined {
  if (node.kind === 'ident') {
    return node.name;
  }
  if (node.kind === 'select') {
    return node.path.at(-1);
  }
  return undefined;
}

function packageName(item: Node): string {
  const unwrapped = unwrap(item) ?? item;
  if (unwrapped.kind === 'ident') {
    return unwrapped.name;
  }
  if (unwrapped.kind === 'select') {
    let parts = [...unwrapped.path];
    if (parts[0] === 'pkgs' || parts[0] === 'self') {
      parts.shift();
    }
    // nixpkgs.legacyPackages.x86_64-linux.openssl -> openssl:
    // everything up to a system segment is plumbing, not name.
    const systemIndex = parts.findIndex((part) => SYSTEM_NAME.test(part));
    if (systemIndex >= 0 && systemIndex < parts.length - 1) {
      parts = parts.slice(systemIndex + 1);
    }
    return parts.slice(-2).join('.') || 'expression';
  }
  if (unwrapped.kind === 'string') {
    return unwrapped.interpolated
      ? 'expression'
      : spokenNixString(unwrapped.value, 60);
  }
  if (unwrapped.kind === 'path') {
    return unwrapped.text.split('/').filter(Boolean).at(-1) ?? 'path';
  }
  if (unwrapped.kind === 'apply') {
    const name = fnName(unwrapped.fn);
    const firstString = unwrapped.args
      .map((arg) => stringValue(arg))
      .find((value) => value !== undefined);
    if (
      firstString &&
      name &&
      /write|mk|build/.test(name) &&
      !isSecretNixAttrName(firstString)
    ) {
      return spokenNixString(firstString, 60);
    }
    return name ?? 'expression';
  }
  return 'expression';
}

function packageNames(node: Node | undefined, depth = 0): string[] {
  if (!node || depth > 6) {
    return [];
  }
  const unwrapped = unwrap(node);
  if (!unwrapped) {
    return [];
  }
  if (unwrapped.kind === 'list') {
    return unwrapped.items.map((item) => packageName(item));
  }
  if (unwrapped.kind === 'binary' && unwrapped.op === '++') {
    return [
      ...packageNames(unwrapped.left, depth + 1),
      ...packageNames(unwrapped.right, depth + 1),
    ];
  }
  if (unwrapped.kind === 'apply') {
    // lib.optionals cond [ … ] and friends: lists in arguments.
    const names: string[] = [];
    for (const arg of unwrapped.args) {
      names.push(...packageNames(arg, depth + 1));
    }
    return names;
  }
  return [];
}

function shellFromAttrset(
  tree: Map<string, Tree>,
  source: string,
  file: string,
): NixShell {
  const groups: NixShellGroup[] = [];
  for (const label of ['packages', 'buildInputs', 'nativeBuildInputs'] as const) {
    const names = packageNames(tree.get(label)?.node);
    if (names.length > 0) {
      groups.push({ label, names });
    }
  }
  const hookNode = unwrap(tree.get('shellHook')?.node);
  let shellHookLines: number | undefined;
  if (hookNode) {
    const hookText = stringValue(hookNode);
    shellHookLines = hookText
      ? Math.max(1, hookText.trim().split('\n').length)
      : 1;
  }
  const known = new Set([
    'packages',
    'buildInputs',
    'nativeBuildInputs',
    'shellHook',
  ]);
  const otherAttrs = [...tree.keys()].filter((key) => !known.has(key));
  return {
    source,
    file,
    groups,
    packageCount: groups.reduce((sum, group) => sum + group.names.length, 0),
    shellHookLines,
    otherAttrs,
  };
}

/** First mkShell / mkShellNoCC application inside an expression. */
function findMkShell(
  node: Node | undefined,
  source: string,
  file: string,
  depth = 0,
): NixShell | undefined {
  if (!node || depth > 12) {
    return undefined;
  }
  const unwrapped = unwrap(node);
  if (!unwrapped) {
    return undefined;
  }
  if (unwrapped.kind === 'apply') {
    const name = fnName(unwrapped.fn);
    if (name === 'mkShell' || name === 'mkShellNoCC') {
      const arg = unwrapped.args
        .map((candidate) => unwrap(candidate))
        .find((candidate) => candidate?.kind === 'attrset');
      if (arg?.kind === 'attrset') {
        return shellFromAttrset(treeFromBindings(arg.bindings), source, file);
      }
      return {
        source,
        file,
        groups: [],
        packageCount: 0,
        otherAttrs: [],
      };
    }
    for (const arg of unwrapped.args) {
      const found = findMkShell(arg, source, file, depth + 1);
      if (found) {
        return found;
      }
    }
    return findMkShell(unwrapped.fn, source, file, depth + 1);
  }
  if (unwrapped.kind === 'attrset') {
    for (const binding of unwrapped.bindings) {
      const found = findMkShell(binding.value, source, file, depth + 1);
      if (found) {
        return found;
      }
    }
  }
  if (unwrapped.kind === 'binary') {
    return (
      findMkShell(unwrapped.left, source, file, depth + 1) ??
      findMkShell(unwrapped.right, source, file, depth + 1)
    );
  }
  if (unwrapped.kind === 'list') {
    for (const item of unwrapped.items) {
      const found = findMkShell(item, source, file, depth + 1);
      if (found) {
        return found;
      }
    }
  }
  return undefined;
}

/** Dev shell declared under flake outputs, with its label. */
function flakeDevShell(
  flakeTree: Map<string, Tree>,
  file: string,
): NixShell | undefined {
  const trees = outputTrees(flakeTree.get('outputs')?.node);
  for (const tree of trees) {
    for (const kind of ['devShells', 'devShell']) {
      const entry = tree.get(kind);
      if (!entry) {
        continue;
      }
      // devShells.<system>.<name>, devShells.default, or a
      // helper-built set: search the value for mkShell.
      const direct = findMkShell(entry.node, kind, file);
      if (direct) {
        // Prefer a precise label when the shape is literal.
        for (const [key, child] of entry.children) {
          if (SYSTEM_NAME.test(key)) {
            const name = [...child.children.keys()][0] ?? 'default';
            return { ...direct, source: `${kind}.${key}.${name}` };
          }
        }
        const firstName = [...entry.children.keys()][0];
        return {
          ...direct,
          source: firstName ? `${kind}.${firstName}` : kind,
        };
      }
      // devShells.x86_64-linux.default = pkgs.mkShell { … } via
      // dotted bindings: the tree holds the value at the leaf.
      for (const [key, child] of entry.children) {
        if (SYSTEM_NAME.test(key)) {
          for (const [name, leaf] of child.children) {
            const found = findMkShell(leaf.node, `${kind}.${key}.${name}`, file);
            if (found) {
              return found;
            }
          }
        } else {
          const found = findMkShell(child.node, `${kind}.${key}`, file);
          if (found) {
            return found;
          }
        }
      }
    }
  }
  return undefined;
}

/** Count secret-looking attribute bindings; values never kept. */
function countSecretAttrs(node: Node, depth = 0): number {
  if (depth > 14) {
    return 0;
  }
  let count = 0;
  const visitBindings = (bindings: Binding[]): void => {
    for (const binding of bindings) {
      if (binding.path.some((segment) => isSecretNixAttrName(segment))) {
        count++;
      }
      count += countSecretAttrs(binding.value, depth + 1);
    }
  };
  if (node.kind === 'attrset') {
    visitBindings(node.bindings);
  } else if (node.kind === 'let') {
    visitBindings(node.bindings);
    count += countSecretAttrs(node.body, depth + 1);
  } else if (node.kind === 'function' || node.kind === 'with') {
    count += countSecretAttrs(node.body, depth + 1);
  } else if (node.kind === 'apply') {
    for (const arg of node.args) {
      count += countSecretAttrs(arg, depth + 1);
    }
  } else if (node.kind === 'list') {
    for (const item of node.items) {
      count += countSecretAttrs(item, depth + 1);
    }
  } else if (node.kind === 'binary') {
    count += countSecretAttrs(node.left, depth + 1);
    count += countSecretAttrs(node.right, depth + 1);
  }
  return count;
}

export interface NixFileInput {
  name: string;
  text: string;
}

export interface NixProjectOptions {
  activeName?: string;
  /** Nearest candidate wins over a companion flake found higher up. */
  primaryName?: string;
  lockText?: string;
  lockTooLarge?: boolean;
  unreadFiles?: NixUnreadFile[];
}

export function parseNixProject(
  files: NixFileInput[],
  options: NixProjectOptions = {},
): NixProject {
  const warnings: NixWarning[] = [];
  const parsed = new Map<string, { node: Node; text: string }>();
  for (const file of files) {
    parsed.set(file.name, {
      node: parseNixFile(file.name, file.text, warnings),
      text: file.text,
    });
  }
  const names = files.map((file) => file.name);
  const primaryFile =
    (options.primaryName && parsed.has(options.primaryName)
      ? options.primaryName
      : undefined) ??
    (options.activeName && parsed.has(options.activeName)
      ? options.activeName
      : undefined) ??
    (parsed.has('flake.nix')
      ? 'flake.nix'
      : parsed.has('shell.nix')
        ? 'shell.nix'
        : parsed.has('default.nix')
          ? 'default.nix'
          : names[0]) ??
    'flake.nix';
  const primary = parsed.get(primaryFile);
  const primaryNode = primary?.node;
  const primaryUnwrapped = unwrap(primaryNode);

  const treeOf = (name: string): Map<string, Tree> | undefined => {
    const node = unwrap(parsed.get(name)?.node);
    return node?.kind === 'attrset'
      ? treeFromBindings(node.bindings)
      : undefined;
  };
  const looksLikeFlake = (tree: Map<string, Tree> | undefined): boolean =>
    !!tree &&
    (tree.has('inputs') || tree.has('outputs') || tree.has('description'));

  let flakeFile: string | undefined;
  if (parsed.has('flake.nix')) {
    flakeFile = 'flake.nix';
  } else if (looksLikeFlake(treeOf(primaryFile))) {
    flakeFile = primaryFile;
  }
  const flakeTree = flakeFile ? treeOf(flakeFile) : undefined;
  const hasFlake = !!flakeTree;

  const systems = new Set<string>();
  let description: string | undefined;
  let inputs: NixInput[] = [];
  let outputs: NixOutputKind[] = [];
  let otherOutputs: string[] = [];
  let nixConfigKeys: string[] = [];
  if (flakeTree && flakeFile) {
    const rawDescription = stringValue(flakeTree.get('description')?.node);
    if (rawDescription !== undefined) {
      description = spokenNixString(rawDescription, 160);
    }
    inputs = extractInputs(flakeTree);
    const extracted = extractOutputs(flakeTree, systems);
    outputs = extracted.outputs;
    otherOutputs = extracted.otherOutputs;
    nixConfigKeys = [
      ...(flakeTree.get('nixConfig')?.children.keys() ?? []),
    ];
    const flakeNode = parsed.get(flakeFile)?.node;
    if (flakeNode) {
      collectLetSystems(flakeNode, systems);
    }
  }
  if (primaryNode) {
    collectLetSystems(primaryNode, systems);
  }

  // Shell: the primary file's own mkShell first, then the
  // flake's devShells, then shell.nix / default.nix companions.
  let shell: NixShell | undefined;
  if (primaryNode && primaryFile !== flakeFile) {
    shell = findMkShell(primaryNode, `${primaryFile} mkShell`, primaryFile);
  }
  if (!shell && flakeTree && flakeFile) {
    shell = flakeDevShell(flakeTree, flakeFile);
  }
  if (!shell) {
    for (const companion of ['shell.nix', 'default.nix']) {
      const node = parsed.get(companion)?.node;
      if (node) {
        shell = findMkShell(node, `${companion} mkShell`, companion);
        if (shell) {
          break;
        }
      }
    }
  }

  // Generic shape of the primary file (non-flake explain).
  let genericKind: string | undefined;
  let topKeys: string[] = [];
  let functionArgs: string[] = [];
  let pname: string | undefined;
  let version: string | undefined;
  let derivationInputs: string[] = [];
  if (primaryNode?.kind === 'function') {
    functionArgs = primaryNode.args;
  }
  if (primaryUnwrapped?.kind === 'attrset') {
    topKeys = [...treeOf(primaryFile)?.keys() ?? []];
    genericKind = 'attribute set';
  }
  if (primaryUnwrapped?.kind === 'apply') {
    const name = fnName(primaryUnwrapped.fn);
    if (name === 'mkShell' || name === 'mkShellNoCC') {
      genericKind = 'mkShell development shell';
    } else if (name && /mkDerivation|build\w*Package|stdenv/.test(name)) {
      genericKind = 'derivation';
      const arg = primaryUnwrapped.args
        .map((candidate) => unwrap(candidate))
        .find((candidate) => candidate?.kind === 'attrset');
      if (arg?.kind === 'attrset') {
        const tree = treeFromBindings(arg.bindings);
        const rawPname = stringValue(tree.get('pname')?.node);
        const rawVersion = stringValue(tree.get('version')?.node);
        pname = rawPname ? spokenNixString(rawPname, 60) : undefined;
        version = rawVersion ? spokenNixString(rawVersion, 40) : undefined;
        derivationInputs = [
          ...packageNames(tree.get('buildInputs')?.node),
          ...packageNames(tree.get('nativeBuildInputs')?.node),
        ];
        topKeys = [...tree.keys()];
      }
    } else if (name) {
      genericKind = `${name} application`;
    }
  }
  if (!genericKind && primaryNode?.kind === 'function') {
    genericKind = 'function';
  }

  const lock =
    options.lockText !== undefined
      ? parseFlakeLock(options.lockText)
      : { names: [], malformed: false };

  let secretAttrsHidden = 0;
  for (const { node } of parsed.values()) {
    secretAttrsHidden += countSecretAttrs(node);
  }

  const primaryKind: NixProject['primaryKind'] =
    primaryFile === flakeFile
      ? 'flake'
      : primaryFile === 'shell.nix'
        ? 'shell'
        : primaryFile === 'default.nix'
          ? 'default'
          : 'nix';

  return {
    files: names,
    primaryFile,
    primaryKind,
    hasFlake,
    flakeFile,
    description,
    inputs,
    outputs,
    otherOutputs,
    systems: [...systems],
    eachDefaultSystem: [...parsed.values()].some(({ text }) =>
      mentionsEachDefaultSystem(text),
    ),
    shell,
    genericKind,
    topKeys,
    functionArgs,
    pname,
    version,
    derivationInputs,
    nixConfigKeys,
    lockPresent: options.lockText !== undefined || !!options.lockTooLarge,
    lockedInputs: lock.names,
    lockMalformed: lock.malformed,
    lockTooLarge: !!options.lockTooLarge,
    secretAttrsHidden,
    warnings,
    unreadFiles: options.unreadFiles ?? [],
  };
}

// ---------------------------------------------------------------------------
// Spoken formats (English / Hindi Devanagari)
// ---------------------------------------------------------------------------

function cappedList(items: string[], cap: number, language: NixLanguage): string {
  const shown = items.slice(0, cap);
  const rest = items.length - shown.length;
  if (rest <= 0) {
    return shown.join(', ');
  }
  return language === 'hi'
    ? `${shown.join(', ')}, तथा ${rest} अन्य`
    : `${shown.join(', ')}, and ${rest} more`;
}

function warningNote(project: NixProject, language: NixLanguage): string {
  const hi = language === 'hi';
  let note = '';
  if (project.warnings.length > 0) {
    const first = project.warnings[0];
    note += hi
      ? ` चेतावनी: ${first.file} पंक्ति ${first.line} के पास अधूरा या बिगड़ा हुआ लगता है, इसलिए यह सारांश अधूरा हो सकता है।`
      : ` Warning: ${first.file} looks malformed or unbalanced near line ${first.line}, so this summary may be incomplete.`;
  }
  for (const unread of project.unreadFiles) {
    note +=
      unread.reason === 'too-large'
        ? hi
          ? ` ${unread.name} एक megabyte से बड़ी है, इसलिए वह पढ़ी नहीं गई।`
          : ` ${unread.name} is over one megabyte, so it was not read.`
        : hi
          ? ` ${unread.name} पढ़ी नहीं जा सकी।`
          : ` ${unread.name} could not be read.`;
  }
  if (project.lockMalformed) {
    note += hi
      ? ' flake.lock पढ़ी नहीं जा सकी, इसलिए locked inputs नहीं बताए गए।'
      : ' flake.lock could not be parsed, so locked inputs are not named.';
  }
  if (project.lockTooLarge) {
    note += hi
      ? ' flake.lock एक megabyte से बड़ी है, इसलिए वह पढ़ी नहीं गई।'
      : ' flake.lock is over one megabyte, so it was not read.';
  }
  if (project.secretAttrsHidden > 0) {
    note += hi
      ? ` ${project.secretAttrsHidden} गुप्त-जैसी attribute values छिपाई गई हैं।`
      : ` ${project.secretAttrsHidden} secret-looking attribute ${project.secretAttrsHidden === 1 ? 'value was' : 'values were'} hidden.`;
  }
  return note;
}

function readOnlyNote(language: NixLanguage): string {
  return language === 'hi'
    ? ' यह सिर्फ़ पढ़ा गया है: nix चलाया नहीं गया, कुछ evaluate या fetch नहीं किया गया, और कोई input download नहीं हुआ।'
    : ' Read-only: nix was not run, nothing was evaluated or fetched, and no input was downloaded.';
}

function inputSpoken(input: NixInput, language: NixLanguage): string {
  const hi = language === 'hi';
  const parts: string[] = [];
  if (input.urlKind === 'local-path') {
    parts.push(hi ? 'local path' : 'local path');
  } else if (input.urlKind === 'expression') {
    parts.push(hi ? 'url एक expression है, पढ़ा नहीं गया' : 'url is an expression, not read out');
  } else if (input.urlHost) {
    parts.push(input.urlHost);
  }
  if (input.urlRef) {
    parts.push(`ref ${input.urlRef}`);
  }
  if (input.flakeFalse) {
    parts.push(hi ? 'flake नहीं है' : 'not a flake');
  }
  return parts.length ? `${input.name} (${parts.join(', ')})` : input.name;
}

function followsSpoken(project: NixProject): string[] {
  const follows: string[] = [];
  for (const input of project.inputs) {
    for (const follow of input.follows) {
      follows.push(`${follow.path} follows ${follow.target}`);
    }
  }
  return follows;
}

function shellSummary(shell: NixShell, language: NixLanguage): string {
  const hi = language === 'hi';
  const allNames = shell.groups.flatMap((group) => group.names);
  if (allNames.length === 0) {
    return hi
      ? 'dev shell में कोई package सूची नहीं मिली।'
      : 'no package list was found in the dev shell.';
  }
  return hi
    ? `dev shell ${allNames.length} packages देता है: ${cappedList(allNames, 12, language)}।`
    : `the dev shell provides ${allNames.length} ${allNames.length === 1 ? 'package' : 'packages'}: ${cappedList(allNames, 12, language)}.`;
}

export function formatExplainNix(
  project: NixProject,
  label: string,
  language: NixLanguage = 'en',
): string {
  const hi = language === 'hi';
  const sentences: string[] = [];
  if (project.primaryKind === 'flake') {
    sentences.push(
      hi
        ? `${label} में nix flake है (${project.primaryFile})।`
        : `Nix flake in ${label} (${project.primaryFile}).`,
    );
    sentences.push(
      project.description
        ? hi
          ? `विवरण: "${project.description}"।`
          : `Description: "${project.description}".`
        : hi
          ? 'कोई विवरण नहीं है।'
          : 'No description.',
    );
    if (project.inputs.length > 0) {
      const list = project.inputs.map((input) => inputSpoken(input, language));
      sentences.push(
        hi
          ? `${project.inputs.length} inputs हैं: ${cappedList(list, 10, language)}।`
          : `${project.inputs.length} ${project.inputs.length === 1 ? 'input' : 'inputs'}: ${cappedList(list, 10, language)}.`,
      );
      const follows = followsSpoken(project);
      if (follows.length > 0) {
        sentences.push(
          hi
            ? `Follows संबंध: ${cappedList(follows, 8, language)}।`
            : `Follows: ${cappedList(follows, 8, language)}.`,
        );
      }
    } else {
      sentences.push(hi ? 'कोई input घोषित नहीं है।' : 'No inputs are declared.');
    }
    if (project.lockPresent && !project.lockMalformed && !project.lockTooLarge) {
      sentences.push(
        hi
          ? `flake.lock में ${project.lockedInputs.length} locked inputs हैं: ${cappedList(project.lockedInputs, 10, language)}।`
          : `flake.lock locks ${project.lockedInputs.length} ${project.lockedInputs.length === 1 ? 'input' : 'inputs'}: ${cappedList(project.lockedInputs, 10, language)}.`,
      );
    } else if (!project.lockPresent) {
      sentences.push(
        hi
          ? 'साथ में कोई flake.lock नहीं पढ़ी गई।'
          : 'No flake.lock beside it was read.',
      );
    }
    if (project.outputs.length > 0) {
      const list = project.outputs.map((output) => {
        const details: string[] = [];
        if (output.names.length > 0) {
          details.push(cappedList(output.names, 8, language));
        }
        if (output.systems.length > 0) {
          details.push(
            hi
              ? `${cappedList(output.systems, 4, language)} के लिए`
              : `for ${cappedList(output.systems, 4, language)}`,
          );
        }
        return details.length
          ? `${output.kind} (${details.join('; ')})`
          : output.kind;
      });
      sentences.push(
        hi
          ? `Outputs: ${list.join(', ')}।`
          : `Outputs: ${list.join(', ')}.`,
      );
      if (project.otherOutputs.length > 0) {
        sentences.push(
          hi
            ? `अन्य outputs: ${cappedList(project.otherOutputs, 8, language)}।`
            : `Other outputs: ${cappedList(project.otherOutputs, 8, language)}.`,
        );
      }
    } else {
      sentences.push(
        hi
          ? 'बिना evaluate किए कोई मानक output नहीं मिला — outputs किसी function या helper से बन सकते हैं।'
          : 'No standard outputs were found without evaluating it — outputs may be built by a function or helper.',
      );
    }
    if (project.systems.length > 0) {
      sentences.push(
        hi
          ? `उल्लिखित systems: ${cappedList(project.systems, 6, language)}।`
          : `Systems mentioned: ${cappedList(project.systems, 6, language)}.`,
      );
    } else if (project.eachDefaultSystem) {
      sentences.push(
        hi
          ? 'यह eachDefaultSystem का उपयोग करता है, इसलिए systems सीधे नहीं लिखे हैं।'
          : 'It uses eachDefaultSystem, so systems are not listed literally.',
      );
    } else {
      sentences.push(
        hi
          ? 'कोई system नाम सीधे नहीं लिखा है।'
          : 'No system names are mentioned literally.',
      );
    }
    if (project.shell) {
      const summary = shellSummary(project.shell, language);
      sentences.push(
        hi ? `साथ ही, ${summary}` : `Also, ${summary}`,
      );
    }
    const companions = project.files.filter(
      (name) => name !== project.primaryFile,
    );
    if (companions.length > 0) {
      sentences.push(
        hi
          ? `साथ में ${cappedList(companions, 4, language)} भी है।`
          : `Beside it: ${cappedList(companions, 4, language)}.`,
      );
    }
    if (project.nixConfigKeys.length > 0) {
      sentences.push(
        hi
          ? `nixConfig में ${project.nixConfigKeys.length} settings हैं; उनकी values नहीं पढ़ी जातीं।`
          : `nixConfig has ${project.nixConfigKeys.length} ${project.nixConfigKeys.length === 1 ? 'setting' : 'settings'}; its values are not read out.`,
      );
    }
  } else {
    // Primary file is shell.nix / default.nix / another .nix file.
    const kindText = project.genericKind ?? 'nix expression';
    sentences.push(
      hi
        ? `${label} में ${project.primaryFile} है: ${kindText}।`
        : `${project.primaryFile} in ${label}: a ${kindText}.`,
    );
    if (project.functionArgs.length > 0) {
      sentences.push(
        hi
          ? `Function arguments: ${cappedList(project.functionArgs, 10, language)}।`
          : `Function arguments: ${cappedList(project.functionArgs, 10, language)}.`,
      );
    }
    if (project.pname || project.version) {
      sentences.push(
        hi
          ? `Package ${project.pname ?? 'अज्ञात'}${project.version ? `, version ${project.version}` : ''}।`
          : `Package ${project.pname ?? 'unnamed'}${project.version ? `, version ${project.version}` : ''}.`,
      );
    }
    if (project.shell && project.shell.file === project.primaryFile) {
      const summary = shellSummary(project.shell, language);
      sentences.push(hi ? `यह ${summary}` : `It defines ${summary}`);
      if (project.shell.shellHookLines !== undefined) {
        sentences.push(
          hi
            ? `एक shellHook है (लगभग ${project.shell.shellHookLines} पंक्तियाँ); उसकी सामग्री नहीं पढ़ी जाती।`
            : `A shellHook is present (about ${project.shell.shellHookLines} ${project.shell.shellHookLines === 1 ? 'line' : 'lines'}); its contents are not read out.`,
        );
      }
    } else if (project.derivationInputs.length > 0) {
      sentences.push(
        hi
          ? `Build inputs: ${cappedList(project.derivationInputs, 12, language)}।`
          : `Build inputs: ${cappedList(project.derivationInputs, 12, language)}.`,
      );
    } else if (project.topKeys.length > 0) {
      sentences.push(
        hi
          ? `ऊपरी keys: ${cappedList(project.topKeys, 12, language)}।`
          : `Top-level keys: ${cappedList(project.topKeys, 12, language)}.`,
      );
    }
    if (project.hasFlake && project.flakeFile !== project.primaryFile) {
      sentences.push(
        hi
          ? `पास में ${project.flakeFile} भी है, जिसमें ${project.inputs.length} inputs हैं; "flake inputs बताओ" पूछने पर वे बताए जाएँगे।`
          : `A ${project.flakeFile} nearby has ${project.inputs.length} ${project.inputs.length === 1 ? 'input' : 'inputs'}; ask to list flake inputs for those.`,
      );
    }
  }
  return sentences.join(' ') + warningNote(project, language) + readOnlyNote(language);
}

export function formatNixShellPackages(
  project: NixProject,
  label: string,
  language: NixLanguage = 'en',
): string {
  const hi = language === 'hi';
  if (!project.shell) {
    const derivationNote =
      project.derivationInputs.length > 0
        ? hi
          ? ` ${project.primaryFile} एक derivation है जिसके build inputs हैं: ${cappedList(project.derivationInputs, 12, language)} — वह dev shell नहीं है।`
          : ` ${project.primaryFile} is a derivation with build inputs: ${cappedList(project.derivationInputs, 12, language)} — that is not a dev shell.`
        : '';
    return (
      (hi
        ? `${label} में बिना evaluate किए कोई dev shell नहीं मिला। मैंने flake.nix में devShells और shell.nix / default.nix में mkShell खोजा।`
        : `No dev shell was found in ${label} without evaluating it. I looked for devShells in flake.nix and mkShell in shell.nix and default.nix.`) +
      derivationNote +
      warningNote(project, language) +
      readOnlyNote(language)
    );
  }
  const shell = project.shell;
  const sentences: string[] = [];
  sentences.push(
    hi
      ? `यह shell (${shell.file} में ${shell.source}) ${shell.packageCount} packages देता है।`
      : `This shell (${shell.source} in ${shell.file}) provides ${shell.packageCount} ${shell.packageCount === 1 ? 'package' : 'packages'}.`,
  );
  for (const group of shell.groups) {
    sentences.push(
      hi
        ? `${group.label}: ${cappedList(group.names, 20, language)}।`
        : `${group.label}: ${cappedList(group.names, 20, language)}.`,
    );
  }
  if (shell.groups.length === 0) {
    sentences.push(
      hi
        ? 'कोई package सूची नहीं मिली — packages किसी expression से बन सकते हैं, जो evaluate नहीं किया गया।'
        : 'No package list was found — packages may be built by an expression, which was not evaluated.',
    );
  }
  if (shell.shellHookLines !== undefined) {
    sentences.push(
      hi
        ? `एक shellHook है (लगभग ${shell.shellHookLines} पंक्तियाँ); उसकी सामग्री नहीं पढ़ी जाती।`
        : `A shellHook is present (about ${shell.shellHookLines} ${shell.shellHookLines === 1 ? 'line' : 'lines'}); its contents are not read out.`,
    );
  }
  if (shell.otherAttrs.length > 0) {
    sentences.push(
      hi
        ? `अन्य shell settings: ${cappedList(shell.otherAttrs, 10, language)}; उनकी values नहीं पढ़ी जातीं।`
        : `Other shell settings: ${cappedList(shell.otherAttrs, 10, language)}; their values are not read out.`,
    );
  }
  return sentences.join(' ') + warningNote(project, language) + readOnlyNote(language);
}

export function formatListFlakeInputs(
  project: NixProject,
  label: string,
  language: NixLanguage = 'en',
): string {
  const hi = language === 'hi';
  if (!project.hasFlake) {
    return (
      (hi
        ? `${label} में कोई flake.nix नहीं मिली, इसलिए कोई flake input नहीं है। ${project.primaryFile} एक flake नहीं है।`
        : `No flake.nix was found in ${label}, so there are no flake inputs. ${project.primaryFile} is not a flake.`) +
      warningNote(project, language) +
      readOnlyNote(language)
    );
  }
  const sentences: string[] = [];
  if (project.inputs.length === 0) {
    sentences.push(
      hi
        ? `${project.flakeFile} में कोई input घोषित नहीं है।`
        : `No inputs are declared in ${project.flakeFile}.`,
    );
  } else {
    const list = project.inputs.map((input) => inputSpoken(input, language));
    sentences.push(
      hi
        ? `${project.flakeFile} में ${project.inputs.length} flake inputs हैं: ${cappedList(list, 15, language)}।`
        : `${project.inputs.length} flake ${project.inputs.length === 1 ? 'input' : 'inputs'} in ${project.flakeFile}: ${cappedList(list, 15, language)}.`,
    );
    const follows = followsSpoken(project);
    if (follows.length > 0) {
      sentences.push(
        hi
          ? `Follows संबंध: ${cappedList(follows, 10, language)}।`
          : `Follows: ${cappedList(follows, 10, language)}.`,
      );
    } else {
      sentences.push(
        hi ? 'कोई follows संबंध नहीं है।' : 'No follows relationships.',
      );
    }
  }
  if (project.lockPresent && !project.lockMalformed && !project.lockTooLarge) {
    sentences.push(
      hi
        ? `flake.lock में ${project.lockedInputs.length} locked inputs हैं: ${cappedList(project.lockedInputs, 15, language)}।`
        : `flake.lock locks ${project.lockedInputs.length} ${project.lockedInputs.length === 1 ? 'input' : 'inputs'}: ${cappedList(project.lockedInputs, 15, language)}.`,
    );
  } else if (!project.lockPresent) {
    sentences.push(
      hi
        ? 'साथ में कोई flake.lock नहीं पढ़ी गई।'
        : 'No flake.lock beside it was read.',
    );
  }
  return sentences.join(' ') + warningNote(project, language) + readOnlyNote(language);
}

export function formatNoNix(
  label: string,
  language: NixLanguage = 'en',
): string {
  return language === 'hi'
    ? `${label} में या उसके ऊपर workspace root तक कोई flake.nix, shell.nix या default.nix नहीं मिली। Nix project के folder की कोई file खोलकर फिर पूछिए।`
    : `No flake.nix, shell.nix or default.nix found in ${label} or walking up to the workspace root. Open a file in the Nix project folder and ask again.`;
}

export function formatNixTooLarge(
  name: string,
  language: NixLanguage = 'en',
): string {
  return language === 'hi'
    ? `${name} एक megabyte से बड़ी है, इसलिए वह पढ़ी नहीं गई।`
    : `${name} is over one megabyte, so it was not read.`;
}

export function formatNixNoWorkspace(
  language: NixLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई workspace या file खुली नहीं है, इसलिए nix flake नहीं ढूँढ सकता।'
    : 'No workspace or file is open, so I cannot look for a Nix flake.';
}
