/**
 * Terraform reader — pure TypeScript, no VS Code dependency.
 *
 * A focused HCL block scanner (read-only, offline): it tokenises
 * `.tf` text respecting strings (including `${...}` interpolation
 * with nested strings), heredocs and `#` / `//` / `/* *\/`
 * comments, then reads the top-level blocks — terraform, provider,
 * resource, data, module, variable, output, locals — by brace
 * matching. Nested blocks are counted, not deep-read, except the
 * two inside `terraform {}` that name the shape: `backend` (type
 * only, its config values are never kept) and `required_providers`.
 *
 * Safety is by construction: values that must never be spoken are
 * dropped while parsing, before any spoken string is built —
 * backend config, provider credentials, output values, locals
 * values, resource arguments, and the default of a variable that
 * is marked sensitive or named like a secret (password / secret /
 * token / key). Object and expression defaults are likewise never
 * read out (a map default can hide a password under an innocent
 * variable name). Interpolations in spoken strings are replaced
 * with the word "expression". Terraform is never run and state /
 * tfvars files are never opened by the handler; the formats say
 * so. Malformed or unbalanced HCL produces a spoken warning —
 * the summary is never half-read silently.
 */

export type TerraformLanguage = 'en' | 'hi';

export interface TerraformResource {
  type: string;
  name: string;
  file: string;
  line: number;
  hasCount: boolean;
  hasForEach: boolean;
  nestedBlocks: number;
}

export interface TerraformDataSource {
  type: string;
  name: string;
  file: string;
  line: number;
}

export interface TerraformModuleCall {
  name: string;
  source?: string;
  version?: string;
  file: string;
  line: number;
}

export type TerraformDefaultHidden =
  | 'sensitive'
  | 'expression'
  | 'complex'
  | 'heredoc';

export interface TerraformVariable {
  name: string;
  type?: string;
  hasDefault: boolean;
  /** Speakable default text; absent when hidden or not set. */
  defaultSpoken?: string;
  defaultHidden?: TerraformDefaultHidden;
  /** Marked `sensitive = true`. */
  sensitive: boolean;
  /** Named like a secret, whether marked or not. */
  sensitiveName: boolean;
  file: string;
  line: number;
}

export interface TerraformOutput {
  name: string;
  sensitive: boolean;
  file: string;
  line: number;
}

export interface TerraformProvider {
  name: string;
  alias?: string;
  source?: string;
  version?: string;
}

export type TerraformWarningKind =
  | 'unbalanced'
  | 'unterminated-string'
  | 'unterminated-comment'
  | 'unterminated-heredoc'
  | 'malformed';

export interface TerraformWarning {
  file: string;
  line: number;
  kind: TerraformWarningKind;
}

export interface TerraformUnreadFile {
  name: string;
  reason: 'too-large' | 'over-cap' | 'unreadable';
}

export interface TerraformModule {
  files: string[];
  requiredVersion?: string;
  backendType?: string;
  providers: TerraformProvider[];
  resources: TerraformResource[];
  dataSources: TerraformDataSource[];
  modules: TerraformModuleCall[];
  variables: TerraformVariable[];
  outputs: TerraformOutput[];
  localsCount: number;
  otherBlocks: { type: string; count: number }[];
  warnings: TerraformWarning[];
  unreadFiles: TerraformUnreadFile[];
  /** .tfvars / .tfstate names seen beside the module, never opened. */
  skippedSecretFiles: string[];
}

export const TERRAFORM_FILE_CAP = 20;
export const TERRAFORM_MAX_BYTES = 1024 * 1024;

export function isTerraformFileName(name: string): boolean {
  return /\.tf$/i.test(name);
}

/** Files that can hold secrets or state: named, never opened. */
export function isTerraformSecretFileName(name: string): boolean {
  return /\.tfvars(\.json)?$/i.test(name) || /\.tfstate(\.backup)?$/i.test(name);
}

/**
 * A variable name that looks like a secret: a name segment (split
 * on `_`, `-` and camelCase) that is or contains password, secret,
 * token, credential, or is exactly "key" (access_key, private_key)
 * — so "monkey" and "keyboard_layout" do not match.
 */
export function isSensitiveVariableName(name: string): boolean {
  const segments = name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return segments.some(
    (segment) =>
      segment === 'key' ||
      segment.includes('password') ||
      segment.includes('passwd') ||
      segment.includes('secret') ||
      segment.includes('token') ||
      segment.includes('credential'),
  );
}

/**
 * Pick which directory entries to read: `.tf` files only, the
 * active file first, then the rest sorted, capped; secret/state
 * files are reported as skipped, never read.
 */
export function selectTerraformFiles(
  names: string[],
  activeName?: string,
  cap: number = TERRAFORM_FILE_CAP,
): {
  read: string[];
  overCap: string[];
  skippedSecretFiles: string[];
} {
  const tf = names.filter(isTerraformFileName).sort();
  const ordered =
    activeName && tf.includes(activeName)
      ? [activeName, ...tf.filter((name) => name !== activeName)]
      : tf;
  return {
    read: ordered.slice(0, cap),
    overCap: ordered.slice(cap),
    skippedSecretFiles: names.filter(isTerraformSecretFileName).sort(),
  };
}

/**
 * Make a string speakable: `${...}` and `%{...}` template parts
 * become the word for "expression", whitespace collapses, and the
 * result is capped. Nothing raw from inside an interpolation is
 * ever read out.
 */
export function spokenTerraformString(
  value: string,
  language: TerraformLanguage = 'en',
): string {
  const word = language === 'hi' ? 'expression' : 'expression';
  let out = '';
  let i = 0;
  while (i < value.length) {
    if (
      (value[i] === '$' || value[i] === '%') &&
      value[i + 1] === '{' &&
      value[i - 1] !== '$' &&
      value[i - 1] !== '%'
    ) {
      let depth = 1;
      i += 2;
      while (i < value.length && depth > 0) {
        if (value[i] === '"') {
          // A nested string may hold braces of its own.
          i += 1;
          while (i < value.length && value[i] !== '"') {
            if (value[i] === '\\') {
              i += 1;
            }
            i += 1;
          }
          i += 1;
          continue;
        }
        if (value[i] === '{') {
          depth += 1;
        } else if (value[i] === '}') {
          depth -= 1;
        }
        i += 1;
      }
      out += word;
      continue;
    }
    out += value[i];
    i += 1;
  }
  const flat = out.replace(/\s+/g, ' ').trim();
  return flat.length > 120 ? `${flat.slice(0, 117)}...` : flat;
}

/** Strip any userinfo from a module source URL before speaking it. */
function spokenModuleSource(source: string): string {
  return source.replace(/(:\/\/)[^/@\s]+@/g, '$1');
}

// --- Tokeniser --------------------------------------------------------------

interface Token {
  kind: 'ident' | 'string' | 'heredoc' | 'number' | 'symbol';
  value: string;
  line: number;
}

function isIdentStart(ch: string): boolean {
  return /[A-Za-z_]/.test(ch) || ch.charCodeAt(0) > 127;
}

function isIdentChar(ch: string): boolean {
  return /[A-Za-z0-9_-]/.test(ch) || ch.charCodeAt(0) > 127;
}

/**
 * Scan a quoted string starting at `start` (the opening quote).
 * Returns the inner text and the index just past the closing
 * quote, or -1 when unterminated. Interpolation `${...}` may hold
 * nested strings and braces; they do not end the string.
 */
function scanString(
  text: string,
  start: number,
): { value: string; end: number } {
  let i = start + 1;
  let value = '';
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\n') {
      return { value, end: -1 };
    }
    if (ch === '\\' && i + 1 < text.length) {
      const next = text[i + 1];
      value +=
        next === 'n'
          ? '\n'
          : next === 't'
            ? '\t'
            : next === 'r'
              ? '\r'
              : next;
      i += 2;
      continue;
    }
    if ((ch === '$' || ch === '%') && text[i + 1] === '{') {
      // Template part: keep it verbatim (spoken formats replace
      // it), tracking nested braces and nested strings.
      let depth = 1;
      value += ch + '{';
      i += 2;
      while (i < text.length && depth > 0) {
        const inner = text[i];
        if (inner === '"') {
          const nested = scanString(text, i);
          if (nested.end === -1) {
            return { value, end: -1 };
          }
          value += text.slice(i, nested.end);
          i = nested.end;
          continue;
        }
        if (inner === '{') {
          depth += 1;
        } else if (inner === '}') {
          depth -= 1;
        } else if (inner === '\n') {
          return { value, end: -1 };
        }
        value += inner;
        i += 1;
      }
      if (depth > 0) {
        return { value, end: -1 };
      }
      continue;
    }
    if (ch === '"') {
      return { value, end: i + 1 };
    }
    value += ch;
    i += 1;
  }
  return { value, end: -1 };
}

function tokenise(
  text: string,
  file: string,
  warnings: TerraformWarning[],
): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  const advance = (to: number): void => {
    while (i < to) {
      if (text[i] === '\n') {
        line += 1;
      }
      i += 1;
    }
  };
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\n') {
      line += 1;
      i += 1;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i += 1;
      continue;
    }
    // Comments: #, // to end of line; /* */ across lines.
    if (ch === '#' || (ch === '/' && text[i + 1] === '/')) {
      while (i < text.length && text[i] !== '\n') {
        i += 1;
      }
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      if (close === -1) {
        warnings.push({ file, line, kind: 'unterminated-comment' });
        advance(text.length);
        break;
      }
      advance(close + 2);
      continue;
    }
    // Heredoc: <<EOF or <<-EOF, ends at a line holding only EOF.
    if (ch === '<' && text[i + 1] === '<') {
      const match = /^<<-?[ \t]*([A-Za-z_][A-Za-z0-9_]*)/.exec(
        text.slice(i),
      );
      if (match) {
        const marker = match[1];
        const startLine = line;
        let cursor = text.indexOf('\n', i);
        if (cursor === -1) {
          warnings.push({ file, line: startLine, kind: 'unterminated-heredoc' });
          advance(text.length);
          break;
        }
        cursor += 1;
        let closed = false;
        while (cursor <= text.length) {
          const eol = text.indexOf('\n', cursor);
          const row = text.slice(cursor, eol === -1 ? text.length : eol);
          if (row.trim() === marker) {
            closed = true;
            cursor = eol === -1 ? text.length : eol;
            break;
          }
          if (eol === -1) {
            cursor = text.length;
            break;
          }
          cursor = eol + 1;
        }
        if (!closed) {
          warnings.push({ file, line: startLine, kind: 'unterminated-heredoc' });
        }
        tokens.push({ kind: 'heredoc', value: '', line: startLine });
        advance(cursor);
        continue;
      }
    }
    if (ch === '"') {
      const startLine = line;
      const scanned = scanString(text, i);
      if (scanned.end === -1) {
        warnings.push({ file, line: startLine, kind: 'unterminated-string' });
        // Resync at the next line so the rest can still be read,
        // with the warning spoken.
        const eol = text.indexOf('\n', i);
        tokens.push({ kind: 'string', value: scanned.value, line: startLine });
        advance(eol === -1 ? text.length : eol);
        continue;
      }
      tokens.push({ kind: 'string', value: scanned.value, line: startLine });
      advance(scanned.end);
      continue;
    }
    if (/[0-9]/.test(ch)) {
      const match = /^[0-9][0-9_]*(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/.exec(
        text.slice(i),
      );
      const value = match ? match[0] : ch;
      tokens.push({ kind: 'number', value, line });
      i += value.length;
      continue;
    }
    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < text.length && isIdentChar(text[j])) {
        j += 1;
      }
      tokens.push({ kind: 'ident', value: text.slice(i, j), line });
      i = j;
      continue;
    }
    const three = text.slice(i, i + 3);
    const two = text.slice(i, i + 2);
    if (three === '...') {
      tokens.push({ kind: 'symbol', value: '...', line });
      i += 3;
      continue;
    }
    if (['=>', '==', '!=', '<=', '>=', '&&', '||'].includes(two)) {
      tokens.push({ kind: 'symbol', value: two, line });
      i += 2;
      continue;
    }
    tokens.push({ kind: 'symbol', value: ch, line });
    i += 1;
  }
  return tokens;
}

// --- Block parser -------------------------------------------------------------

interface Block {
  type: string;
  labels: string[];
  line: number;
  attrs: Map<string, Token[]>;
  nested: Block[];
}

const MAX_DEPTH = 24;
const CONTINUATION_END = new Set([
  ',', '?', ':', '.', '+', '-', '*', '/', '%', '=', '!', '<', '>',
  '&&', '||', '=>', '...', '(', '[', '{',
]);
const CONTINUATION_START = new Set(['.', '?', ':', '&&', '||']);

/** Index of the `}` matching the `{` at `open`, or -1. */
function matchingBrace(tokens: Token[], open: number, end: number): number {
  let depth = 0;
  for (let i = open; i < end; i += 1) {
    if (tokens[i].kind !== 'symbol') {
      continue;
    }
    if (tokens[i].value === '{') {
      depth += 1;
    } else if (tokens[i].value === '}') {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

/**
 * Parse a token range as a block body: attributes (`name = value`,
 * value ends at a newline outside brackets, with operator
 * continuations) and nested blocks (`type "label" { ... }`).
 * Stray tokens are counted so the caller can warn once per file.
 */
function parseBody(
  tokens: Token[],
  start: number,
  end: number,
  file: string,
  warnings: TerraformWarning[],
  depth: number,
): { attrs: Map<string, Token[]>; nested: Block[]; stray: number } {
  const attrs = new Map<string, Token[]>();
  const nested: Block[] = [];
  let stray = 0;
  let i = start;
  while (i < end) {
    const token = tokens[i];
    if (token.kind !== 'ident') {
      stray += 1;
      i += 1;
      continue;
    }
    const next = tokens[i + 1];
    if (next && next.kind === 'symbol' && next.value === '=') {
      // Attribute value.
      const value: Token[] = [];
      let bracket = 0;
      let j = i + 2;
      while (j < end) {
        const part = tokens[j];
        if (bracket === 0 && value.length > 0) {
          // A following `name =` at this level starts the next
          // attribute even on the same line (HCL has no assignment
          // expressions, and object entries sit inside braces), as
          // does a following nested block header. Without this a
          // one-line block would swallow its later attributes —
          // including a sensitive default — into the first value.
          const after = tokens[j + 1];
          if (
            part.kind === 'ident' &&
            after &&
            ((after.kind === 'symbol' &&
              (after.value === '=' || after.value === '{')) ||
              after.kind === 'string')
          ) {
            break;
          }
        }
        if (bracket === 0 && value.length > 0 && part.line > value[value.length - 1].line) {
          const prev = value[value.length - 1];
          const continues =
            (prev.kind === 'symbol' && CONTINUATION_END.has(prev.value)) ||
            (prev.kind === 'ident' &&
              ['for', 'in', 'if'].includes(prev.value)) ||
            (part.kind === 'symbol' && CONTINUATION_START.has(part.value));
          if (!continues) {
            break;
          }
        }
        if (part.kind === 'symbol') {
          if (part.value === '{' || part.value === '[' || part.value === '(') {
            bracket += 1;
          } else if (
            part.value === '}' ||
            part.value === ']' ||
            part.value === ')'
          ) {
            if (bracket === 0) {
              break;
            }
            bracket -= 1;
          }
        }
        value.push(part);
        j += 1;
      }
      attrs.set(token.value, value);
      i = j;
      continue;
    }
    // Nested block: labels (strings or idents) then `{`.
    const labels: string[] = [];
    let j = i + 1;
    while (
      j < end &&
      labels.length < 4 &&
      (tokens[j].kind === 'string' || tokens[j].kind === 'ident')
    ) {
      labels.push(tokens[j].value);
      j += 1;
    }
    if (j < end && tokens[j].kind === 'symbol' && tokens[j].value === '{') {
      const close = matchingBrace(tokens, j, end);
      if (close === -1) {
        warnings.push({ file, line: token.line, kind: 'unbalanced' });
        const body =
          depth < MAX_DEPTH
            ? parseBody(tokens, j + 1, end, file, warnings, depth + 1)
            : { attrs: new Map<string, Token[]>(), nested: [], stray: 0 };
        nested.push({
          type: token.value,
          labels,
          line: token.line,
          attrs: body.attrs,
          nested: body.nested,
        });
        stray += body.stray;
        i = end;
        continue;
      }
      const body =
        depth < MAX_DEPTH
          ? parseBody(tokens, j + 1, close, file, warnings, depth + 1)
          : { attrs: new Map<string, Token[]>(), nested: [], stray: 0 };
      nested.push({
        type: token.value,
        labels,
        line: token.line,
        attrs: body.attrs,
        nested: body.nested,
      });
      stray += body.stray;
      i = close + 1;
      continue;
    }
    stray += 1;
    i += 1;
  }
  return { attrs, nested, stray };
}

// --- Attribute helpers --------------------------------------------------------

function stringAttr(
  attrs: Map<string, Token[]>,
  name: string,
): string | undefined {
  const value = attrs.get(name);
  if (value && value.length === 1 && value[0].kind === 'string') {
    return value[0].value;
  }
  return undefined;
}

function boolAttr(
  attrs: Map<string, Token[]>,
  name: string,
): boolean {
  const value = attrs.get(name);
  return Boolean(
    value &&
      value.length === 1 &&
      value[0].kind === 'ident' &&
      value[0].value === 'true',
  );
}

/** Compact spoken form of a type expression, capped. */
function exprText(tokens: Token[]): string {
  let out = '';
  for (const token of tokens) {
    const piece =
      token.kind === 'string'
        ? `"${spokenTerraformString(token.value)}"`
        : token.kind === 'heredoc'
          ? 'text block'
          : token.value;
    if (!out) {
      out = piece;
    } else if (['(', ')', ',', '.', '[', ']', '...'].includes(piece)) {
      out += piece;
    } else if (out.endsWith('(') || out.endsWith('.') || out.endsWith('[')) {
      out += piece;
    } else {
      out += ` ${piece}`;
    }
  }
  const flat = out.replace(/\s+/g, ' ').trim();
  return flat.length > 90 ? `${flat.slice(0, 87)}...` : flat;
}

/**
 * The speakable form of a variable default, or why it is hidden.
 * Only scalars and short lists of scalars are spoken; maps,
 * objects, function calls, references and heredocs are not read
 * out at all.
 */
function defaultSpoken(
  tokens: Token[],
): { spoken?: string; hidden?: TerraformDefaultHidden } {
  if (tokens.length === 1) {
    const only = tokens[0];
    if (only.kind === 'string') {
      return { spoken: `"${spokenTerraformString(only.value)}"` };
    }
    if (only.kind === 'number') {
      return { spoken: only.value };
    }
    if (only.kind === 'heredoc') {
      return { hidden: 'heredoc' };
    }
    if (
      only.kind === 'ident' &&
      ['true', 'false', 'null'].includes(only.value)
    ) {
      return { spoken: only.value };
    }
    return { hidden: 'expression' };
  }
  if (
    tokens.length === 2 &&
    tokens[0].kind === 'symbol' &&
    tokens[0].value === '-' &&
    tokens[1].kind === 'number'
  ) {
    return { spoken: `-${tokens[1].value}` };
  }
  // Short list of scalars: [ "a", 1, true ]
  if (
    tokens[0]?.kind === 'symbol' &&
    tokens[0].value === '[' &&
    tokens[tokens.length - 1]?.value === ']'
  ) {
    const items: string[] = [];
    let expectItem = true;
    for (let i = 1; i < tokens.length - 1; i += 1) {
      const token = tokens[i];
      if (expectItem) {
        if (token.kind === 'string') {
          items.push(`"${spokenTerraformString(token.value)}"`);
        } else if (token.kind === 'number') {
          items.push(token.value);
        } else if (
          token.kind === 'ident' &&
          ['true', 'false', 'null'].includes(token.value)
        ) {
          items.push(token.value);
        } else if (
          token.kind === 'symbol' &&
          token.value === '-' &&
          tokens[i + 1]?.kind === 'number'
        ) {
          items.push(`-${tokens[i + 1].value}`);
          i += 1;
        } else {
          return { hidden: 'complex' };
        }
        expectItem = false;
      } else if (token.kind === 'symbol' && token.value === ',') {
        expectItem = true;
      } else {
        return { hidden: 'complex' };
      }
    }
    if (items.length === 0) {
      return { spoken: 'an empty list' };
    }
    if (items.length > 5) {
      return {
        spoken: `a list of ${items.length}: ${items.slice(0, 5).join(', ')}, and ${items.length - 5} more`,
      };
    }
    return { spoken: `[${items.join(', ')}]` };
  }
  const hasBrace = tokens.some(
    (token) => token.kind === 'symbol' && token.value === '{',
  );
  return { hidden: hasBrace ? 'complex' : 'expression' };
}

// --- Module assembly ----------------------------------------------------------

const KNOWN_BLOCKS = new Set([
  'terraform',
  'provider',
  'resource',
  'data',
  'module',
  'variable',
  'output',
  'locals',
]);

interface PartialModule {
  requiredVersion?: string;
  backendType?: string;
  requiredProviders: TerraformProvider[];
  providerBlocks: TerraformProvider[];
  resources: TerraformResource[];
  dataSources: TerraformDataSource[];
  modules: TerraformModuleCall[];
  variables: TerraformVariable[];
  outputs: TerraformOutput[];
  localsCount: number;
  otherBlocks: Map<string, number>;
  warnings: TerraformWarning[];
}

function emptyPartial(): PartialModule {
  return {
    requiredProviders: [],
    providerBlocks: [],
    resources: [],
    dataSources: [],
    modules: [],
    variables: [],
    outputs: [],
    localsCount: 0,
    otherBlocks: new Map(),
    warnings: [],
  };
}

function readTerraformBlock(block: Block, into: PartialModule): void {
  const required = stringAttr(block.attrs, 'required_version');
  if (required && !into.requiredVersion) {
    into.requiredVersion = required;
  }
  for (const nested of block.nested) {
    if (nested.type === 'backend' && nested.labels[0]) {
      // Type only — the backend config values are dropped here.
      into.backendType = nested.labels[0];
    } else if (nested.type === 'cloud') {
      into.backendType = 'cloud';
    } else if (nested.type === 'required_providers') {
      for (const [name, value] of nested.attrs) {
        const provider: TerraformProvider = { name };
        if (value.length === 1 && value[0].kind === 'string') {
          provider.version = value[0].value;
        } else {
          // { source = "hashicorp/aws", version = "~> 5.0" }
          for (let i = 0; i + 2 < value.length; i += 1) {
            if (
              value[i].kind === 'ident' &&
              value[i + 1].kind === 'symbol' &&
              value[i + 1].value === '=' &&
              value[i + 2].kind === 'string'
            ) {
              if (value[i].value === 'source') {
                provider.source = value[i + 2].value;
              } else if (value[i].value === 'version') {
                provider.version = value[i + 2].value;
              }
            }
          }
        }
        into.requiredProviders.push(provider);
      }
    }
  }
}

function readFile(name: string, text: string, into: PartialModule): void {
  const warnings: TerraformWarning[] = [];
  const tokens = tokenise(text, name, warnings);
  const body = parseBody(tokens, 0, tokens.length, name, warnings, 0);
  if (body.attrs.size > 0 || body.stray > 0) {
    warnings.push({ file: name, line: 1, kind: 'malformed' });
  }
  into.warnings.push(...warnings);
  for (const block of body.nested) {
    switch (block.type) {
      case 'terraform':
        readTerraformBlock(block, into);
        break;
      case 'provider':
        if (block.labels[0]) {
          // Name, alias and legacy version only; credentials and
          // every other provider argument are dropped.
          into.providerBlocks.push({
            name: block.labels[0],
            alias: stringAttr(block.attrs, 'alias'),
            version: stringAttr(block.attrs, 'version'),
          });
        }
        break;
      case 'resource':
        if (block.labels[0] && block.labels[1]) {
          into.resources.push({
            type: block.labels[0],
            name: block.labels[1],
            file: name,
            line: block.line,
            hasCount: block.attrs.has('count'),
            hasForEach: block.attrs.has('for_each'),
            nestedBlocks: block.nested.length,
          });
        } else {
          into.warnings.push({ file: name, line: block.line, kind: 'malformed' });
        }
        break;
      case 'data':
        if (block.labels[0] && block.labels[1]) {
          into.dataSources.push({
            type: block.labels[0],
            name: block.labels[1],
            file: name,
            line: block.line,
          });
        } else {
          into.warnings.push({ file: name, line: block.line, kind: 'malformed' });
        }
        break;
      case 'module':
        if (block.labels[0]) {
          const source = stringAttr(block.attrs, 'source');
          into.modules.push({
            name: block.labels[0],
            source: source ? spokenModuleSource(source) : undefined,
            version: stringAttr(block.attrs, 'version'),
            file: name,
            line: block.line,
          });
        }
        break;
      case 'variable':
        if (block.labels[0]) {
          const varName = block.labels[0];
          const sensitive = boolAttr(block.attrs, 'sensitive');
          const sensitiveName = isSensitiveVariableName(varName);
          const typeTokens = block.attrs.get('type');
          const defaultTokens = block.attrs.get('default');
          const variable: TerraformVariable = {
            name: varName,
            type: typeTokens ? exprText(typeTokens) : undefined,
            hasDefault: defaultTokens !== undefined,
            sensitive,
            sensitiveName,
            file: name,
            line: block.line,
          };
          if (defaultTokens !== undefined) {
            if (sensitive || sensitiveName) {
              // The value is dropped, never stored or spoken.
              variable.defaultHidden = 'sensitive';
            } else {
              const spoken = defaultSpoken(defaultTokens);
              variable.defaultSpoken = spoken.spoken;
              variable.defaultHidden = spoken.hidden;
            }
          }
          into.variables.push(variable);
        }
        break;
      case 'output':
        if (block.labels[0]) {
          into.outputs.push({
            name: block.labels[0],
            sensitive: boolAttr(block.attrs, 'sensitive'),
            file: name,
            line: block.line,
          });
        }
        break;
      case 'locals':
        into.localsCount += block.attrs.size;
        break;
      default:
        if (!KNOWN_BLOCKS.has(block.type)) {
          into.otherBlocks.set(
            block.type,
            (into.otherBlocks.get(block.type) ?? 0) + 1,
          );
        }
        break;
    }
  }
}

/**
 * Parse a whole module: every `.tf` file in the folder. Unread
 * and skipped-secret file names are carried through so the spoken
 * summary can be honest about what was not read.
 */
export function parseTerraformModule(
  files: { name: string; text: string }[],
  extras: {
    unreadFiles?: TerraformUnreadFile[];
    skippedSecretFiles?: string[];
  } = {},
): TerraformModule {
  const partial = emptyPartial();
  for (const file of files) {
    readFile(file.name, file.text, partial);
  }
  // Merge providers: required_providers entries first, then
  // provider blocks that add an alias or are not declared there.
  const providers: TerraformProvider[] = [...partial.requiredProviders];
  for (const block of partial.providerBlocks) {
    const declared = providers.find(
      (provider) => provider.name === block.name && !provider.alias,
    );
    if (block.alias) {
      providers.push({
        name: block.name,
        alias: block.alias,
        source: declared?.source,
        version: block.version ?? declared?.version,
      });
    } else if (!declared) {
      providers.push(block);
    } else if (block.version && !declared.version) {
      declared.version = block.version;
    }
  }
  return {
    files: files.map((file) => file.name),
    requiredVersion: partial.requiredVersion,
    backendType: partial.backendType,
    providers,
    resources: partial.resources,
    dataSources: partial.dataSources,
    modules: partial.modules,
    variables: partial.variables,
    outputs: partial.outputs,
    localsCount: partial.localsCount,
    otherBlocks: [...partial.otherBlocks.entries()]
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type)),
    warnings: partial.warnings,
    unreadFiles: extras.unreadFiles ?? [],
    skippedSecretFiles: extras.skippedSecretFiles ?? [],
  };
}

// --- Spoken formats -----------------------------------------------------------

const READ_ONLY_EN =
  ' Read-only: terraform was not run, state files were not read, and .tfvars values are not read.';
const READ_ONLY_HI =
  ' यह सिर्फ़ पढ़कर बताया है: terraform चलाया नहीं गया, state file नहीं पढ़ी गई, और .tfvars की values नहीं पढ़ी जातीं।';

function readOnly(language: TerraformLanguage): string {
  return language === 'hi' ? READ_ONLY_HI : READ_ONLY_EN;
}

function cappedList(
  items: string[],
  cap: number,
  language: TerraformLanguage,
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

function countByType(
  entries: { type: string }[],
): { type: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    counts.set(entry.type, (counts.get(entry.type) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}

function warningNote(
  mod: TerraformModule,
  language: TerraformLanguage,
): string {
  let out = '';
  if (mod.warnings.length > 0) {
    const first = mod.warnings[0];
    out +=
      language === 'hi'
        ? ` चेतावनी: ${first.file} line ${first.line} के पास HCL अधूरा या बिगड़ा हुआ लगता है (${mod.warnings.length} चेतावनी), इसलिए यह सारांश अधूरा हो सकता है — मैंने चुपचाप आधा नहीं पढ़ा।`
        : ` Warning: the HCL near ${first.file} line ${first.line} looks malformed or unbalanced (${mod.warnings.length} ${mod.warnings.length === 1 ? 'warning' : 'warnings'}), so this summary may be incomplete — I did not half-read it silently.`;
  }
  if (mod.unreadFiles.length > 0) {
    const named = mod.unreadFiles
      .slice(0, 3)
      .map((file) =>
        file.reason === 'too-large'
          ? language === 'hi'
            ? `${file.name} (1 megabyte से बड़ी, नहीं पढ़ी)`
            : `${file.name} (over 1 megabyte, not read)`
          : file.reason === 'over-cap'
            ? language === 'hi'
              ? `${file.name} (${TERRAFORM_FILE_CAP} file की सीमा से आगे, नहीं पढ़ी)`
              : `${file.name} (beyond the ${TERRAFORM_FILE_CAP}-file cap, not read)`
            : language === 'hi'
              ? `${file.name} (पढ़ी नहीं जा सकी)`
              : `${file.name} (could not be read)`,
      )
      .join(', ');
    const rest = mod.unreadFiles.length - Math.min(3, mod.unreadFiles.length);
    out +=
      language === 'hi'
        ? ` ${mod.unreadFiles.length} .tf file नहीं पढ़ी गईं: ${named}${rest > 0 ? `, और ${rest} और` : ''}।`
        : ` ${mod.unreadFiles.length} .tf ${mod.unreadFiles.length === 1 ? 'file was' : 'files were'} not read: ${named}${rest > 0 ? `, and ${rest} more` : ''}.`;
  }
  if (mod.skippedSecretFiles.length > 0) {
    const names = cappedList(mod.skippedSecretFiles, 3, language);
    out +=
      language === 'hi'
        ? ` मैंने ${names} देखीं लेकिन खोली नहीं — उनमें secret या state हो सकता है।`
        : ` I saw ${names} but did not open ${mod.skippedSecretFiles.length === 1 ? 'it' : 'them'} — ${mod.skippedSecretFiles.length === 1 ? 'it' : 'they'} can hold secrets or state.`;
  }
  return out;
}

function variableSpoken(
  variable: TerraformVariable,
  language: TerraformLanguage,
): string {
  const parts: string[] = [];
  if (variable.type) {
    parts.push(
      language === 'hi' ? `type ${variable.type}` : `type ${variable.type}`,
    );
  }
  if (variable.sensitive || variable.sensitiveName) {
    parts.push(language === 'hi' ? 'sensitive' : 'sensitive');
  }
  if (!variable.hasDefault) {
    parts.push(
      language === 'hi' ? 'कोई default नहीं, ज़रूरी है' : 'no default, required',
    );
  } else if (variable.defaultHidden === 'sensitive') {
    parts.push(
      language === 'hi'
        ? 'default छिपाया गया है क्योंकि यह sensitive है'
        : 'default hidden because it is sensitive',
    );
  } else if (variable.defaultSpoken) {
    parts.push(
      language === 'hi'
        ? `default ${variable.defaultSpoken}`
        : `default ${variable.defaultSpoken}`,
    );
  } else if (variable.defaultHidden === 'heredoc') {
    parts.push(
      language === 'hi'
        ? 'default एक text block है, पढ़कर नहीं सुनाया'
        : 'default is a text block, not read out',
    );
  } else {
    parts.push(
      language === 'hi'
        ? 'default सेट है, expression पढ़कर नहीं सुनाया'
        : 'a default is set, an expression, not read out',
    );
  }
  return `${variable.name} (${parts.join(', ')})`;
}

export function formatExplainTerraform(
  mod: TerraformModule,
  label: string,
  language: TerraformLanguage = 'en',
): string {
  const hi = language === 'hi';
  const sentences: string[] = [];
  sentences.push(
    hi
      ? `${label} में terraform module है: ${mod.files.length} .tf file पढ़ीं (${cappedList(mod.files, 6, language)})।`
      : `Terraform module in ${label}: ${mod.files.length} .tf ${mod.files.length === 1 ? 'file' : 'files'} read (${cappedList(mod.files, 6, language)}).`,
  );
  if (mod.requiredVersion) {
    sentences.push(
      hi
        ? `Terraform का required version ${spokenTerraformString(mod.requiredVersion, language)} है।`
        : `Required Terraform version ${spokenTerraformString(mod.requiredVersion, language)}.`,
    );
  }
  if (mod.backendType) {
    sentences.push(
      hi
        ? `Backend ${mod.backendType} है — सिर्फ़ type बताया है, backend की settings नहीं पढ़ी जातीं।`
        : `Backend is ${mod.backendType} — only the type is named; backend settings are not read out.`,
    );
  }
  if (mod.providers.length > 0) {
    const list = mod.providers.map((provider) => {
      const parts: string[] = [];
      if (provider.alias) {
        parts.push(hi ? `alias ${provider.alias}` : `alias ${provider.alias}`);
      }
      if (provider.source) {
        parts.push(
          hi
            ? `source ${spokenTerraformString(provider.source, language)}`
            : `source ${spokenTerraformString(provider.source, language)}`,
        );
      }
      if (provider.version) {
        parts.push(
          hi
            ? `version ${spokenTerraformString(provider.version, language)}`
            : `version ${spokenTerraformString(provider.version, language)}`,
        );
      }
      return parts.length
        ? `${provider.name} (${parts.join(', ')})`
        : provider.name;
    });
    sentences.push(
      hi
        ? `Providers: ${cappedList(list, 8, language)}।`
        : `Providers: ${cappedList(list, 8, language)}.`,
    );
  }
  const resourceTypes = countByType(mod.resources).map(
    (entry) => `${entry.type} ${entry.count}`,
  );
  sentences.push(
    mod.resources.length === 0
      ? hi
        ? 'कोई resource नहीं है।'
        : 'No resources.'
      : hi
        ? `${mod.resources.length} resource हैं: ${cappedList(resourceTypes, 8, language)}।`
        : `${mod.resources.length} ${mod.resources.length === 1 ? 'resource' : 'resources'}: ${cappedList(resourceTypes, 8, language)}.`,
  );
  if (mod.dataSources.length > 0) {
    const dataTypes = countByType(mod.dataSources).map(
      (entry) => `${entry.type} ${entry.count}`,
    );
    sentences.push(
      hi
        ? `${mod.dataSources.length} data source हैं: ${cappedList(dataTypes, 6, language)}।`
        : `${mod.dataSources.length} data ${mod.dataSources.length === 1 ? 'source' : 'sources'}: ${cappedList(dataTypes, 6, language)}.`,
    );
  }
  if (mod.modules.length > 0) {
    const list = mod.modules.map((call) => {
      const parts: string[] = [];
      if (call.source) {
        parts.push(
          hi
            ? `source ${spokenTerraformString(call.source, language)}`
            : `from ${spokenTerraformString(call.source, language)}`,
        );
      }
      if (call.version) {
        parts.push(
          hi
            ? `version ${spokenTerraformString(call.version, language)}`
            : `version ${spokenTerraformString(call.version, language)}`,
        );
      }
      return parts.length ? `${call.name} (${parts.join(', ')})` : call.name;
    });
    sentences.push(
      hi
        ? `Modules: ${cappedList(list, 8, language)}।`
        : `Modules: ${cappedList(list, 8, language)}.`,
    );
  }
  if (mod.variables.length > 0) {
    const list = mod.variables.map((variable) =>
      variableSpoken(variable, language),
    );
    sentences.push(
      hi
        ? `Variables: ${cappedList(list, 10, language)}।`
        : `Variables: ${cappedList(list, 10, language)}.`,
    );
  }
  if (mod.outputs.length > 0) {
    const list = mod.outputs.map((output) =>
      output.sensitive
        ? hi
          ? `${output.name} (sensitive)`
          : `${output.name} (sensitive)`
        : output.name,
    );
    sentences.push(
      hi
        ? `Outputs: ${cappedList(list, 12, language)}।`
        : `Outputs: ${cappedList(list, 12, language)}.`,
    );
  }
  if (mod.localsCount > 0) {
    sentences.push(
      hi
        ? `${mod.localsCount} local value हैं, उनकी values नहीं सुनाई जातीं।`
        : `${mod.localsCount} local ${mod.localsCount === 1 ? 'value' : 'values'}, values not read out.`,
    );
  }
  if (mod.otherBlocks.length > 0) {
    const list = mod.otherBlocks.map(
      (entry) => `${entry.type} ${entry.count}`,
    );
    sentences.push(
      hi
        ? `अन्य block: ${cappedList(list, 6, language)}।`
        : `Other blocks: ${cappedList(list, 6, language)}.`,
    );
  }
  return sentences.join(' ') + warningNote(mod, language) + readOnly(language);
}

export function formatListTerraformResources(
  mod: TerraformModule,
  label: string,
  language: TerraformLanguage = 'en',
): string {
  const hi = language === 'hi';
  if (mod.resources.length === 0) {
    return (
      (hi
        ? `${label} के terraform में कोई resource नहीं है।`
        : `No terraform resources in ${label}.`) +
      warningNote(mod, language) +
      readOnly(language)
    );
  }
  const list = mod.resources.map((resource) => {
    const notes: string[] = [];
    if (resource.hasCount) {
      notes.push('count');
    }
    if (resource.hasForEach) {
      notes.push('for_each');
    }
    return notes.length
      ? `${resource.type}.${resource.name} (${notes.join(', ')})`
      : `${resource.type}.${resource.name}`;
  });
  const byType = countByType(mod.resources).map(
    (entry) => `${entry.type} ${entry.count}`,
  );
  return (
    (hi
      ? `${label} में ${mod.resources.length} terraform resource हैं: ${cappedList(list, 15, language)}। Type के हिसाब से: ${cappedList(byType, 8, language)}।`
      : `${mod.resources.length} terraform ${mod.resources.length === 1 ? 'resource' : 'resources'} in ${label}: ${cappedList(list, 15, language)}. By type: ${cappedList(byType, 8, language)}.`) +
    (mod.dataSources.length > 0
      ? hi
        ? ` साथ में ${mod.dataSources.length} data source भी हैं।`
        : ` There ${mod.dataSources.length === 1 ? 'is' : 'are'} also ${mod.dataSources.length} data ${mod.dataSources.length === 1 ? 'source' : 'sources'}.`
      : '') +
    warningNote(mod, language) +
    readOnly(language)
  );
}

export function formatTerraformVariables(
  mod: TerraformModule,
  label: string,
  language: TerraformLanguage = 'en',
): string {
  const hi = language === 'hi';
  const tfvarsNote = hi
    ? ' .tfvars file की values नहीं पढ़ी जातीं, इसलिए कोई ज़रूरी variable वहाँ पहले से सेट हो सकता है।'
    : ' Values in .tfvars files are not read, so a required variable may already be set there.';
  if (mod.variables.length === 0) {
    return (
      (hi
        ? `${label} के terraform में कोई variable घोषित नहीं है।`
        : `No variables are declared in the terraform in ${label}.`) +
      tfvarsNote +
      warningNote(mod, language) +
      readOnly(language)
    );
  }
  const required = mod.variables.filter((variable) => !variable.hasDefault);
  const optional = mod.variables.filter((variable) => variable.hasDefault);
  const sentences: string[] = [];
  if (required.length > 0) {
    const list = required.map((variable) =>
      variableSpoken(variable, language),
    );
    sentences.push(
      hi
        ? `इस terraform को ${required.length} variable चाहिए जिनका कोई default नहीं है: ${cappedList(list, 15, language)}।`
        : `This terraform needs ${required.length} ${required.length === 1 ? 'variable' : 'variables'} with no default: ${cappedList(list, 15, language)}.`,
    );
  } else {
    sentences.push(
      hi
        ? 'कोई variable ज़रूरी नहीं है — सबके default हैं।'
        : 'No variable is required — every one has a default.',
    );
  }
  if (optional.length > 0) {
    const list = optional.map((variable) =>
      variableSpoken(variable, language),
    );
    sentences.push(
      hi
        ? `${optional.length} और variable के default हैं: ${cappedList(list, 15, language)}।`
        : `${optional.length} more ${optional.length === 1 ? 'has' : 'have'} defaults: ${cappedList(list, 15, language)}.`,
    );
  }
  return (
    sentences.join(' ') +
    tfvarsNote +
    warningNote(mod, language) +
    readOnly(language)
  );
}

export function formatNoTerraform(
  label: string,
  language: TerraformLanguage = 'en',
): string {
  return language === 'hi'
    ? `${label} में कोई .tf file नहीं मिली। Terraform module वही folder होता है जिसमें .tf file हों — module के folder की कोई file खोलकर फिर पूछिए।`
    : `No .tf files found in ${label}. A Terraform module is the folder holding the .tf files — open a file in the module folder and ask again.`;
}

export function formatTerraformNoWorkspace(
  language: TerraformLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई workspace या file खुली नहीं है, इसलिए terraform module नहीं ढूँढ सकता।'
    : 'No workspace or file is open, so I cannot look for a Terraform module.';
}
