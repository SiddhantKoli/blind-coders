/**
 * Packer template reader — pure TypeScript, no VS Code
 * dependency.
 *
 * A focused HCL block scanner (read-only, offline), following
 * the terraformPure.ts approach: it tokenises `.pkr.hcl` text
 * respecting strings (including `${...}` interpolation with
 * nested strings), heredocs and `#` / `//` / `/* *\/` comments,
 * then reads the top-level blocks — packer, source, build,
 * variable, locals, data — by brace matching. Inside `build {}`
 * the provisioner and post-processor blocks are read in order.
 *
 * Safety is by construction: values that must never be spoken
 * are dropped while parsing, before any spoken string is built.
 * Source blocks keep only a whitelist of key attributes
 * (region, instance type, image name patterns and friends) —
 * credentials such as access_key / secret_key are never kept.
 * Shell provisioners are summarised as a command count plus the
 * first program name; the commands themselves are not kept. The
 * default of a variable marked sensitive or named like a secret
 * is dropped. `.pkrvars` files contribute their variable NAMES
 * only — values are never stored or spoken. A legacy JSON
 * template is named as seen but never opened. Interpolations
 * and `{{...}}` template parts in spoken strings are replaced
 * with the word "expression". Packer is never run and no image
 * is built; the formats say so. Malformed or unbalanced HCL
 * produces a spoken warning — never a silent half-read.
 */

export type PackerLanguage = 'en' | 'hi';

export interface PackerPlugin {
  name: string;
  version?: string;
  source?: string;
  /** Host part of the source, e.g. github.com. */
  sourceHost?: string;
}

export interface PackerSource {
  type: string;
  name: string;
  file: string;
  line: number;
  /** Whitelisted key attributes only, already speakable. */
  attributes: { key: string; value: string }[];
  nestedBlocks: number;
}

export interface PackerProvisioner {
  type: string;
  buildName?: string;
  file: string;
  line: number;
  /** `name = "..."` when the provisioner carries one. */
  name?: string;
  /** Shell/powershell inline commands: count only, never kept. */
  inlineCount?: number;
  /** First program of the first inline command, no arguments. */
  firstProgram?: string;
  /** script / scripts paths, named. */
  scripts: string[];
  /** file provisioner source and destination. */
  sourcePath?: string;
  destinationPath?: string;
  /** ansible / ansible-local playbook_file, named. */
  playbook?: string;
  onlyFor: string[];
  exceptFor: string[];
}

export interface PackerPostProcessor {
  type: string;
  buildName?: string;
  name?: string;
}

export interface PackerBuild {
  name?: string;
  sources: string[];
  provisionerTypes: string[];
  postProcessorTypes: string[];
  file: string;
  line: number;
}

export type PackerDefaultHidden =
  | 'sensitive'
  | 'expression'
  | 'complex'
  | 'heredoc';

export interface PackerVariable {
  name: string;
  type?: string;
  hasDefault: boolean;
  /** Speakable default text; absent when hidden or not set. */
  defaultSpoken?: string;
  defaultHidden?: PackerDefaultHidden;
  /** Marked `sensitive = true`. */
  sensitive: boolean;
  /** Named like a secret, whether marked or not. */
  sensitiveName: boolean;
  file: string;
  line: number;
}

export type PackerWarningKind =
  | 'unbalanced'
  | 'unterminated-string'
  | 'unterminated-comment'
  | 'unterminated-heredoc'
  | 'malformed';

export interface PackerWarning {
  file: string;
  line: number;
  kind: PackerWarningKind;
}

export interface PackerUnreadFile {
  name: string;
  reason: 'too-large' | 'over-cap' | 'unreadable';
}

/** A `.pkrvars` file: variable names only, values never kept. */
export interface PackerVarFile {
  name: string;
  keys: string[];
  unread?: 'too-large' | 'over-cap' | 'unreadable' | 'malformed';
}

export interface PackerTemplate {
  files: string[];
  requiredVersion?: string;
  plugins: PackerPlugin[];
  sources: PackerSource[];
  builds: PackerBuild[];
  provisioners: PackerProvisioner[];
  postProcessors: PackerPostProcessor[];
  variables: PackerVariable[];
  localsCount: number;
  dataSources: { type: string; name: string }[];
  otherBlocks: { type: string; count: number }[];
  warnings: PackerWarning[];
  unreadFiles: PackerUnreadFile[];
  /** Legacy JSON templates seen beside the folder, never opened. */
  legacyJsonFiles: string[];
  varFiles: PackerVarFile[];
}

export const PACKER_FILE_CAP = 20;
export const PACKER_VAR_FILE_CAP = 10;
export const PACKER_MAX_BYTES = 1024 * 1024;

export function isPackerFileName(name: string): boolean {
  return /\.pkr\.hcl$/i.test(name);
}

export function isPackerVarFileName(name: string): boolean {
  return /\.pkrvars\.(hcl|json)$/i.test(name);
}

/**
 * Legacy JSON templates are recognised by name only (packer.json,
 * aws-packer.json, packer-template.json, template.json) and are
 * named as seen, never opened — they can hold cloud credentials.
 */
export function isLegacyPackerJsonName(name: string): boolean {
  return (
    /(^|[._-])packer([._-][^/]*)?\.json$/i.test(name) ||
    /^template\.json$/i.test(name)
  );
}

/**
 * A variable name that looks like a secret: a name segment (split
 * on `_`, `-` and camelCase) that is or contains password,
 * secret, token, credential, or is exactly "key" — so "monkey"
 * and "keyboard_layout" do not match. Same rule as terraform.
 */
export function isSensitivePackerName(name: string): boolean {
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
 * Pick which directory entries to read: `.pkr.hcl` files only,
 * the active file first, then the rest sorted, capped; legacy
 * JSON templates are reported as seen, never read; `.pkrvars`
 * files are listed for their variable names only.
 */
export function selectPackerFiles(
  names: string[],
  activeName?: string,
  cap: number = PACKER_FILE_CAP,
): {
  read: string[];
  overCap: string[];
  legacyJsonFiles: string[];
  varFiles: string[];
} {
  const templates = names.filter(isPackerFileName).sort();
  const ordered =
    activeName && templates.includes(activeName)
      ? [activeName, ...templates.filter((name) => name !== activeName)]
      : templates;
  return {
    read: ordered.slice(0, cap),
    overCap: ordered.slice(cap),
    legacyJsonFiles: names.filter(isLegacyPackerJsonName).sort(),
    varFiles: names.filter(isPackerVarFileName).sort(),
  };
}

/**
 * Make a string speakable: `${...}`, `%{...}` and `{{...}}`
 * template parts become the word "expression", whitespace
 * collapses, and the result is capped. Nothing raw from inside
 * a template part is ever read out.
 */
export function spokenPackerString(value: string): string {
  let out = '';
  let i = 0;
  while (i < value.length) {
    const two = value.slice(i, i + 2);
    if (
      (two === '${' || two === '%{' || two === '{{') &&
      value[i - 1] !== '$' &&
      value[i - 1] !== '%' &&
      value[i - 1] !== '{'
    ) {
      const close = two === '{{' ? '}}' : '}';
      let depth = 1;
      i += 2;
      while (i < value.length && depth > 0) {
        if (value[i] === '"') {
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
        if (close === '}}') {
          if (value.slice(i, i + 2) === '{{') {
            depth += 1;
            i += 1;
          } else if (value.slice(i, i + 2) === '}}') {
            depth -= 1;
            i += 1;
          }
        } else if (value[i] === '{') {
          depth += 1;
        } else if (value[i] === '}') {
          depth -= 1;
        }
        i += 1;
      }
      out += 'expression';
      continue;
    }
    out += value[i];
    i += 1;
  }
  const flat = out.replace(/\s+/g, ' ').trim();
  return flat.length > 120 ? `${flat.slice(0, 117)}...` : flat;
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
 * quote, or -1 when unterminated. Interpolation `${...}` may
 * hold nested strings and braces; they do not end the string.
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
  warnings: PackerWarning[],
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
 * Parse a token range as a block body: attributes (`name =
 * value`, value ends at a newline outside brackets, with
 * operator continuations) and nested blocks (`type "label" {
 * ... }`), in order. Stray tokens are counted so the caller
 * can warn once per file. Same approach as terraformPure.
 */
function parseBody(
  tokens: Token[],
  start: number,
  end: number,
  file: string,
  warnings: PackerWarning[],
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
      const value: Token[] = [];
      let bracket = 0;
      let j = i + 2;
      while (j < end) {
        const part = tokens[j];
        if (bracket === 0 && value.length > 0) {
          // A following `name =` or block header at this level
          // starts the next item even on the same line, so a
          // one-line block never swallows a sensitive default
          // into the first value.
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
        if (
          bracket === 0 &&
          value.length > 0 &&
          part.line > value[value.length - 1].line
        ) {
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

function boolAttr(attrs: Map<string, Token[]>, name: string): boolean {
  const value = attrs.get(name);
  return Boolean(
    value &&
      value.length === 1 &&
      value[0].kind === 'ident' &&
      value[0].value === 'true',
  );
}

/** String literals in a list attribute, e.g. scripts = ["a.sh"]. */
function stringListAttr(
  attrs: Map<string, Token[]>,
  name: string,
): string[] | undefined {
  const value = attrs.get(name);
  if (!value) {
    return undefined;
  }
  if (
    value[0]?.kind === 'symbol' &&
    value[0].value === '[' &&
    value[value.length - 1]?.value === ']'
  ) {
    const items: string[] = [];
    for (let i = 1; i < value.length - 1; i += 1) {
      if (value[i].kind === 'string') {
        items.push(value[i].value);
      } else if (!(value[i].kind === 'symbol' && value[i].value === ',')) {
        return undefined;
      }
    }
    return items;
  }
  return undefined;
}

/**
 * A speakable scalar attribute: a string/number/bool literal is
 * spoken (template parts replaced); anything else is the word
 * "expression" — references and calls are not read out.
 */
function scalarSpoken(tokens: Token[] | undefined): string | undefined {
  if (!tokens || tokens.length === 0) {
    return undefined;
  }
  if (tokens.length === 1) {
    const only = tokens[0];
    if (only.kind === 'string') {
      return spokenPackerString(only.value);
    }
    if (only.kind === 'number') {
      return only.value;
    }
    if (
      only.kind === 'ident' &&
      ['true', 'false', 'null'].includes(only.value)
    ) {
      return only.value;
    }
  }
  if (
    tokens.length === 2 &&
    tokens[0].kind === 'symbol' &&
    tokens[0].value === '-' &&
    tokens[1].kind === 'number'
  ) {
    return `-${tokens[1].value}`;
  }
  return 'expression';
}

/** Compact spoken form of a type expression, capped. */
function exprText(tokens: Token[]): string {
  let out = '';
  for (const token of tokens) {
    const piece =
      token.kind === 'string'
        ? `"${spokenPackerString(token.value)}"`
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
 * The speakable form of a variable default, or why it is
 * hidden. Only scalars and short lists of scalars are spoken;
 * maps, objects, function calls, references and heredocs are
 * not read out at all.
 */
function defaultSpoken(
  tokens: Token[],
): { spoken?: string; hidden?: PackerDefaultHidden } {
  if (tokens.length === 1) {
    const only = tokens[0];
    if (only.kind === 'string') {
      return { spoken: `"${spokenPackerString(only.value)}"` };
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
          items.push(`"${spokenPackerString(token.value)}"`);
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

/**
 * The first program of a shell command, with no arguments:
 * leading environment assignments and `sudo` are skipped, and
 * only a plain program name (or path basename) is kept, so a
 * command's arguments — which can hold secrets — never leak.
 */
export function firstProgramOf(command: string): string | undefined {
  const words = command.trim().split(/\s+/).filter(Boolean);
  let i = 0;
  while (
    i < words.length &&
    (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i]) || words[i] === 'sudo')
  ) {
    i += 1;
    // Skip sudo flags such as -E or -u user (value not kept).
    while (i < words.length && /^-[A-Za-z]+$/.test(words[i])) {
      i += 1;
    }
  }
  const word = words[i];
  if (!word || /[${}<>|&;`$()]/.test(word)) {
    return undefined;
  }
  const base = word.replace(/^["']|["']$/g, '').split('/').pop() ?? '';
  return /^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(base) ? base : undefined;
}

// --- Template assembly --------------------------------------------------------

const KNOWN_BLOCKS = new Set([
  'packer',
  'source',
  'build',
  'variable',
  'locals',
  'data',
]);

/**
 * Source attributes that may be spoken: where it builds and
 * what image it makes. Everything else — credentials, ids,
 * network settings, user data — is dropped while parsing.
 */
const SOURCE_KEY_ATTRIBUTES = [
  'region',
  'zone',
  'instance_type',
  'machine_type',
  'vm_size',
  'ami_name',
  'image_name',
  'image_family',
  'source_image',
  'source_image_family',
  'image_publisher',
  'image_offer',
  'image_sku',
  'image',
  'project_id',
  'location',
  'os_type',
  'disk_size',
  'ssh_username',
];

interface PartialTemplate {
  requiredVersion?: string;
  plugins: PackerPlugin[];
  sources: PackerSource[];
  builds: PackerBuild[];
  provisioners: PackerProvisioner[];
  postProcessors: PackerPostProcessor[];
  variables: PackerVariable[];
  localsCount: number;
  dataSources: { type: string; name: string }[];
  otherBlocks: Map<string, number>;
  warnings: PackerWarning[];
}

function emptyPartial(): PartialTemplate {
  return {
    plugins: [],
    sources: [],
    builds: [],
    provisioners: [],
    postProcessors: [],
    variables: [],
    localsCount: 0,
    dataSources: [],
    otherBlocks: new Map(),
    warnings: [],
  };
}

function sourceHostOf(source: string): string | undefined {
  const first = source.split('/')[0];
  return first && first.includes('.') ? first : undefined;
}

function readPackerBlock(block: Block, into: PartialTemplate): void {
  const required = stringAttr(block.attrs, 'required_version');
  if (required && !into.requiredVersion) {
    into.requiredVersion = required;
  }
  for (const nested of block.nested) {
    if (nested.type !== 'required_plugins') {
      continue;
    }
    for (const [name, value] of nested.attrs) {
      const plugin: PackerPlugin = { name };
      if (value.length === 1 && value[0].kind === 'string') {
        plugin.version = value[0].value;
      } else {
        // { version = ">= 1.2.8", source = "github.com/hashicorp/amazon" }
        for (let i = 0; i + 2 < value.length; i += 1) {
          if (
            value[i].kind === 'ident' &&
            value[i + 1].kind === 'symbol' &&
            value[i + 1].value === '=' &&
            value[i + 2].kind === 'string'
          ) {
            if (value[i].value === 'source') {
              plugin.source = value[i + 2].value;
            } else if (value[i].value === 'version') {
              plugin.version = value[i + 2].value;
            }
          }
        }
      }
      if (plugin.source) {
        plugin.sourceHost = sourceHostOf(plugin.source);
      }
      into.plugins.push(plugin);
    }
  }
}

function readSourceBlock(
  block: Block,
  file: string,
  into: PartialTemplate,
): void {
  if (!block.labels[0] || !block.labels[1]) {
    into.warnings.push({ file, line: block.line, kind: 'malformed' });
    return;
  }
  const attributes: { key: string; value: string }[] = [];
  for (const key of SOURCE_KEY_ATTRIBUTES) {
    const value = scalarSpoken(block.attrs.get(key));
    if (value !== undefined) {
      attributes.push({ key, value });
    }
  }
  // source_ami_filter { filters { name = "ubuntu/images/..." } }
  // names the base image pattern without reading the rest.
  for (const nested of block.nested) {
    if (nested.type !== 'source_ami_filter') {
      continue;
    }
    // The common form is a map: filters = { name = "..." }.
    const filtersMap = nested.attrs.get('filters');
    if (filtersMap) {
      for (let i = 0; i + 2 < filtersMap.length; i += 1) {
        if (
          filtersMap[i].kind === 'ident' &&
          filtersMap[i].value === 'name' &&
          filtersMap[i + 1].kind === 'symbol' &&
          filtersMap[i + 1].value === '=' &&
          filtersMap[i + 2].kind === 'string'
        ) {
          attributes.push({
            key: 'source image pattern',
            value: spokenPackerString(filtersMap[i + 2].value),
          });
        }
      }
    }
    for (const inner of nested.nested) {
      if (inner.type !== 'filters') {
        continue;
      }
      const pattern = scalarSpoken(inner.attrs.get('name'));
      if (pattern !== undefined) {
        attributes.push({ key: 'source image pattern', value: pattern });
      }
    }
  }
  into.sources.push({
    type: block.labels[0],
    name: block.labels[1],
    file,
    line: block.line,
    attributes,
    nestedBlocks: block.nested.length,
  });
}

function readProvisioner(
  block: Block,
  file: string,
  buildName: string | undefined,
): PackerProvisioner | undefined {
  const type = block.labels[0];
  if (!type) {
    return undefined;
  }
  const provisioner: PackerProvisioner = {
    type,
    buildName,
    file,
    line: block.line,
    scripts: [],
    onlyFor: stringListAttr(block.attrs, 'only') ?? [],
    exceptFor: stringListAttr(block.attrs, 'except') ?? [],
  };
  const name = stringAttr(block.attrs, 'name');
  if (name) {
    provisioner.name = spokenPackerString(name);
  }
  const inline = stringListAttr(block.attrs, 'inline');
  if (inline) {
    // Count plus first program only; the commands are dropped.
    provisioner.inlineCount = inline.length;
    if (inline.length > 0) {
      provisioner.firstProgram = firstProgramOf(inline[0]);
    }
  }
  const script = stringAttr(block.attrs, 'script');
  if (script) {
    provisioner.scripts.push(spokenPackerString(script));
  }
  for (const entry of stringListAttr(block.attrs, 'scripts') ?? []) {
    provisioner.scripts.push(spokenPackerString(entry));
  }
  if (type === 'file') {
    const source = scalarSpoken(block.attrs.get('source'));
    const destination = scalarSpoken(block.attrs.get('destination'));
    if (source !== undefined) {
      provisioner.sourcePath = source;
    }
    if (destination !== undefined) {
      provisioner.destinationPath = destination;
    }
  }
  if (type === 'ansible' || type === 'ansible-local') {
    const playbook = scalarSpoken(block.attrs.get('playbook_file'));
    if (playbook !== undefined) {
      provisioner.playbook = playbook;
    }
  }
  return provisioner;
}

function readPostProcessor(
  block: Block,
  buildName: string | undefined,
): PackerPostProcessor | undefined {
  const type = block.labels[0];
  if (!type) {
    return undefined;
  }
  const name = stringAttr(block.attrs, 'name');
  return {
    type,
    buildName,
    name: name ? spokenPackerString(name) : undefined,
  };
}

/** Build sources: string literals or bare source.type.name refs. */
function buildSources(block: Block): string[] {
  const listed = stringListAttr(block.attrs, 'sources');
  if (listed) {
    return listed.map((entry) => spokenPackerString(entry));
  }
  const value = block.attrs.get('sources');
  if (!value) {
    return [];
  }
  // sources = [source.amazon-ebs.ubuntu, source.docker.web]
  const refs: string[] = [];
  let current = '';
  for (const token of value) {
    if (token.kind === 'ident') {
      current += token.value;
    } else if (token.kind === 'symbol' && token.value === '.') {
      current += '.';
    } else if (token.kind === 'symbol' && token.value === ',') {
      if (current) {
        refs.push(current);
      }
      current = '';
    }
  }
  if (current) {
    refs.push(current);
  }
  return refs.filter((ref) => ref.startsWith('source.'));
}

function readBuildBlock(
  block: Block,
  file: string,
  into: PartialTemplate,
): void {
  const nameAttr = stringAttr(block.attrs, 'name');
  const buildName = nameAttr ? spokenPackerString(nameAttr) : undefined;
  const build: PackerBuild = {
    name: buildName,
    sources: buildSources(block),
    provisionerTypes: [],
    postProcessorTypes: [],
    file,
    line: block.line,
  };
  for (const nested of block.nested) {
    if (nested.type === 'provisioner') {
      const provisioner = readProvisioner(nested, file, buildName);
      if (provisioner) {
        into.provisioners.push(provisioner);
        build.provisionerTypes.push(provisioner.type);
      } else {
        into.warnings.push({ file, line: nested.line, kind: 'malformed' });
      }
    } else if (nested.type === 'post-processor') {
      const post = readPostProcessor(nested, buildName);
      if (post) {
        into.postProcessors.push(post);
        build.postProcessorTypes.push(post.type);
      }
    } else if (nested.type === 'post-processors') {
      // Chained post-processors run in order.
      for (const inner of nested.nested) {
        if (inner.type === 'post-processor') {
          const post = readPostProcessor(inner, buildName);
          if (post) {
            into.postProcessors.push(post);
            build.postProcessorTypes.push(post.type);
          }
        }
      }
    } else if (nested.type === 'source') {
      // A build-local source override names its base source.
      if (nested.labels[0] && nested.labels[1]) {
        const ref = `source.${nested.labels[0]}.${nested.labels[1]}`;
        if (!build.sources.includes(ref)) {
          build.sources.push(ref);
        }
      }
    }
  }
  into.builds.push(build);
}

function readFile(name: string, text: string, into: PartialTemplate): void {
  const warnings: PackerWarning[] = [];
  const tokens = tokenise(text, name, warnings);
  const body = parseBody(tokens, 0, tokens.length, name, warnings, 0);
  if (body.attrs.size > 0 || body.stray > 0) {
    warnings.push({ file: name, line: 1, kind: 'malformed' });
  }
  into.warnings.push(...warnings);
  for (const block of body.nested) {
    switch (block.type) {
      case 'packer':
        readPackerBlock(block, into);
        break;
      case 'source':
        readSourceBlock(block, name, into);
        break;
      case 'build':
        readBuildBlock(block, name, into);
        break;
      case 'variable':
        if (block.labels[0]) {
          const varName = block.labels[0];
          const sensitive = boolAttr(block.attrs, 'sensitive');
          const sensitiveName = isSensitivePackerName(varName);
          const typeTokens = block.attrs.get('type');
          const defaultTokens = block.attrs.get('default');
          const variable: PackerVariable = {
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
      case 'locals':
        into.localsCount += block.attrs.size;
        break;
      case 'data':
        if (block.labels[0] && block.labels[1]) {
          into.dataSources.push({
            type: block.labels[0],
            name: block.labels[1],
          });
        }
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
 * Parse a whole template folder: every `.pkr.hcl` file beside
 * the active file. Unread files, legacy JSON names and
 * `.pkrvars` variable names are carried through so the spoken
 * summary can be honest about what was not read.
 */
export function parsePackerTemplate(
  files: { name: string; text: string }[],
  extras: {
    unreadFiles?: PackerUnreadFile[];
    legacyJsonFiles?: string[];
    varFiles?: PackerVarFile[];
  } = {},
): PackerTemplate {
  const partial = emptyPartial();
  for (const file of files) {
    readFile(file.name, file.text, partial);
  }
  return {
    files: files.map((file) => file.name),
    requiredVersion: partial.requiredVersion,
    plugins: partial.plugins,
    sources: partial.sources,
    builds: partial.builds,
    provisioners: partial.provisioners,
    postProcessors: partial.postProcessors,
    variables: partial.variables,
    localsCount: partial.localsCount,
    dataSources: partial.dataSources,
    otherBlocks: [...partial.otherBlocks.entries()]
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type)),
    warnings: partial.warnings,
    unreadFiles: extras.unreadFiles ?? [],
    legacyJsonFiles: extras.legacyJsonFiles ?? [],
    varFiles: extras.varFiles ?? [],
  };
}

/**
 * Variable NAMES set by a `.pkrvars` file. Values are dropped
 * while parsing and never stored or spoken — only the top-level
 * attribute names (or JSON keys) survive this function.
 */
export function parsePkrvarsKeys(
  name: string,
  text: string,
): { keys: string[]; malformed: boolean } {
  if (/\.json$/i.test(name)) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { keys: Object.keys(parsed).sort(), malformed: false };
      }
      return { keys: [], malformed: true };
    } catch {
      return { keys: [], malformed: true };
    }
  }
  const warnings: PackerWarning[] = [];
  const tokens = tokenise(text, name, warnings);
  const body = parseBody(tokens, 0, tokens.length, name, warnings, 0);
  return {
    keys: [...body.attrs.keys()].sort(),
    malformed: warnings.length > 0 || body.stray > 0 || body.nested.length > 0,
  };
}

// --- Spoken formats -----------------------------------------------------------

const READ_ONLY_EN =
  ' Read-only: packer was not run, no image was built, and .pkrvars values are never read — only their variable names.';
const READ_ONLY_HI =
  ' यह सिर्फ़ पढ़कर बताया है: packer चलाया नहीं गया, कोई image नहीं बनाई गई, और .pkrvars की values कभी नहीं पढ़ी जातीं — सिर्फ़ variable के नाम पढ़े जाते हैं।';

function readOnly(language: PackerLanguage): string {
  return language === 'hi' ? READ_ONLY_HI : READ_ONLY_EN;
}

function cappedList(
  items: string[],
  cap: number,
  language: PackerLanguage,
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

function legacyNote(
  template: PackerTemplate,
  language: PackerLanguage,
): string {
  if (template.legacyJsonFiles.length === 0) {
    return '';
  }
  const names = cappedList(template.legacyJsonFiles, 3, language);
  return language === 'hi'
    ? ` मैंने legacy JSON template ${names} देखी लेकिन खोली नहीं — उसमें credentials हो सकते हैं, और मैं सिर्फ़ .pkr.hcl पढ़ता हूँ।`
    : ` I saw the legacy JSON template ${names} but did not open it — it can hold credentials, and I only read .pkr.hcl.`;
}

function warningNote(
  template: PackerTemplate,
  language: PackerLanguage,
): string {
  let out = '';
  if (template.warnings.length > 0) {
    const first = template.warnings[0];
    out +=
      language === 'hi'
        ? ` चेतावनी: ${first.file} line ${first.line} के पास HCL अधूरा या बिगड़ा हुआ लगता है (${template.warnings.length} चेतावनी), इसलिए यह सारांश अधूरा हो सकता है — मैंने चुपचाप आधा नहीं पढ़ा।`
        : ` Warning: the HCL near ${first.file} line ${first.line} looks malformed or unbalanced (${template.warnings.length} ${template.warnings.length === 1 ? 'warning' : 'warnings'}), so this summary may be incomplete — I did not half-read it silently.`;
  }
  if (template.unreadFiles.length > 0) {
    const named = template.unreadFiles
      .slice(0, 3)
      .map((file) =>
        file.reason === 'too-large'
          ? language === 'hi'
            ? `${file.name} (1 megabyte से बड़ी, नहीं पढ़ी)`
            : `${file.name} (over 1 megabyte, not read)`
          : file.reason === 'over-cap'
            ? language === 'hi'
              ? `${file.name} (${PACKER_FILE_CAP} file की सीमा से आगे, नहीं पढ़ी)`
              : `${file.name} (beyond the ${PACKER_FILE_CAP}-file cap, not read)`
            : language === 'hi'
              ? `${file.name} (पढ़ी नहीं जा सकी)`
              : `${file.name} (could not be read)`,
      )
      .join(', ');
    const rest =
      template.unreadFiles.length - Math.min(3, template.unreadFiles.length);
    out +=
      language === 'hi'
        ? ` ${template.unreadFiles.length} .pkr.hcl file नहीं पढ़ी गईं: ${named}${rest > 0 ? `, और ${rest} और` : ''}।`
        : ` ${template.unreadFiles.length} .pkr.hcl ${template.unreadFiles.length === 1 ? 'file was' : 'files were'} not read: ${named}${rest > 0 ? `, and ${rest} more` : ''}.`;
  }
  out += legacyNote(template, language);
  return out;
}

function varFilesNote(
  template: PackerTemplate,
  language: PackerLanguage,
): string {
  if (template.varFiles.length === 0) {
    return '';
  }
  const hi = language === 'hi';
  const parts = template.varFiles.slice(0, 4).map((varFile) => {
    if (varFile.unread === 'too-large') {
      return hi
        ? `${varFile.name} (1 megabyte से बड़ी, नाम भी नहीं पढ़े)`
        : `${varFile.name} (over 1 megabyte, even its names were not read)`;
    }
    if (varFile.unread) {
      return hi
        ? `${varFile.name} (पढ़ी नहीं जा सकी)`
        : `${varFile.name} (could not be read)`;
    }
    if (varFile.keys.length === 0) {
      return hi
        ? `${varFile.name} (कोई variable नहीं)`
        : `${varFile.name} (sets no variables)`;
    }
    return hi
      ? `${varFile.name} ये variable सेट करती है: ${cappedList(varFile.keys, 10, language)}`
      : `${varFile.name} sets: ${cappedList(varFile.keys, 10, language)}`;
  });
  const rest = template.varFiles.length - parts.length;
  return (
    (hi
      ? ` Variable files: ${parts.join('; ')}${rest > 0 ? `, और ${rest} और` : ''} — सिर्फ़ नाम, values कभी नहीं पढ़ी जातीं।`
      : ` Variable files: ${parts.join('; ')}${rest > 0 ? `, and ${rest} more` : ''} — names only, values are never read.`)
  );
}

function variableSpoken(
  variable: PackerVariable,
  language: PackerLanguage,
  setInVarFile: boolean,
): string {
  const hi = language === 'hi';
  const parts: string[] = [];
  if (variable.type) {
    parts.push(`type ${variable.type}`);
  }
  if (variable.sensitive || variable.sensitiveName) {
    parts.push('sensitive');
  }
  if (!variable.hasDefault) {
    parts.push(hi ? 'कोई default नहीं, ज़रूरी है' : 'no default, required');
  } else if (variable.defaultHidden === 'sensitive') {
    parts.push(
      hi
        ? 'default छिपाया गया है क्योंकि यह sensitive है'
        : 'default hidden because it is sensitive',
    );
  } else if (variable.defaultSpoken) {
    parts.push(`default ${variable.defaultSpoken}`);
  } else if (variable.defaultHidden === 'heredoc') {
    parts.push(
      hi
        ? 'default एक text block है, पढ़कर नहीं सुनाया'
        : 'default is a text block, not read out',
    );
  } else {
    parts.push(
      hi
        ? 'default सेट है, expression पढ़कर नहीं सुनाया'
        : 'a default is set, an expression, not read out',
    );
  }
  if (setInVarFile) {
    parts.push(
      hi
        ? '.pkrvars file में सेट है, value नहीं पढ़ी'
        : 'set in a .pkrvars file, value not read',
    );
  }
  return `${variable.name} (${parts.join(', ')})`;
}

function varFileKeys(template: PackerTemplate): Set<string> {
  const keys = new Set<string>();
  for (const varFile of template.varFiles) {
    for (const key of varFile.keys) {
      keys.add(key);
    }
  }
  return keys;
}

function pluginSpoken(plugin: PackerPlugin, language: PackerLanguage): string {
  const hi = language === 'hi';
  const parts: string[] = [];
  if (plugin.version) {
    parts.push(`version ${spokenPackerString(plugin.version)}`);
  }
  if (plugin.source) {
    parts.push(
      hi
        ? `source ${spokenPackerString(plugin.source)}`
        : `source ${spokenPackerString(plugin.source)}`,
    );
    if (plugin.sourceHost) {
      parts.push(hi ? `host ${plugin.sourceHost}` : `host ${plugin.sourceHost}`);
    }
  }
  return parts.length ? `${plugin.name} (${parts.join(', ')})` : plugin.name;
}

function sourceSpoken(source: PackerSource): string {
  const parts = source.attributes.map(
    (attribute) => `${attribute.key} ${attribute.value}`,
  );
  return parts.length
    ? `${source.type}.${source.name} (${parts.join(', ')})`
    : `${source.type}.${source.name}`;
}

function legacyOnly(
  template: PackerTemplate,
  label: string,
  language: PackerLanguage,
): string | undefined {
  if (template.files.length > 0 || template.legacyJsonFiles.length === 0) {
    return undefined;
  }
  const names = cappedList(template.legacyJsonFiles, 3, language);
  return (
    (language === 'hi'
      ? `${label} में कोई .pkr.hcl template नहीं मिली। वहाँ सिर्फ़ legacy JSON template ${names} है, जो मैंने खोली नहीं — उसमें credentials हो सकते हैं, और मैं सिर्फ़ .pkr.hcl पढ़ता हूँ।`
      : `No .pkr.hcl template found in ${label}. There is only the legacy JSON template ${names}, which I did not open — it can hold credentials, and I only read .pkr.hcl.`) +
    warningNote({ ...template, legacyJsonFiles: [] }, language) +
    readOnly(language)
  );
}

export function formatExplainPacker(
  template: PackerTemplate,
  label: string,
  language: PackerLanguage = 'en',
): string {
  const legacy = legacyOnly(template, label, language);
  if (legacy) {
    return legacy;
  }
  const hi = language === 'hi';
  const sentences: string[] = [];
  sentences.push(
    hi
      ? `${label} में packer template है: ${template.files.length} .pkr.hcl file पढ़ीं (${cappedList(template.files, 6, language)})।`
      : `Packer template in ${label}: ${template.files.length} .pkr.hcl ${template.files.length === 1 ? 'file' : 'files'} read (${cappedList(template.files, 6, language)}).`,
  );
  if (template.requiredVersion) {
    sentences.push(
      hi
        ? `Packer का required version ${spokenPackerString(template.requiredVersion)} है।`
        : `Required Packer version ${spokenPackerString(template.requiredVersion)}.`,
    );
  }
  if (template.plugins.length > 0) {
    const list = template.plugins.map((plugin) =>
      pluginSpoken(plugin, language),
    );
    sentences.push(
      hi
        ? `Required plugins: ${cappedList(list, 8, language)}।`
        : `Required plugins: ${cappedList(list, 8, language)}.`,
    );
  }
  if (template.sources.length > 0) {
    const list = template.sources.map(sourceSpoken);
    sentences.push(
      hi
        ? `${template.sources.length} source हैं: ${cappedList(list, 6, language)}।`
        : `${template.sources.length} ${template.sources.length === 1 ? 'source' : 'sources'}: ${cappedList(list, 6, language)}.`,
    );
  } else {
    sentences.push(hi ? 'कोई source नहीं है।' : 'No sources.');
  }
  if (template.builds.length > 0) {
    const list = template.builds.map((build, index) => {
      const parts: string[] = [];
      if (build.sources.length > 0) {
        parts.push(
          hi
            ? `sources ${cappedList(build.sources, 6, language)}`
            : `sources ${cappedList(build.sources, 6, language)}`,
        );
      }
      parts.push(
        build.provisionerTypes.length > 0
          ? hi
            ? `${build.provisionerTypes.length} provisioner: ${cappedList(build.provisionerTypes, 10, language)}`
            : `${build.provisionerTypes.length} ${build.provisionerTypes.length === 1 ? 'provisioner' : 'provisioners'}: ${cappedList(build.provisionerTypes, 10, language)}`
          : hi
            ? 'कोई provisioner नहीं'
            : 'no provisioners',
      );
      if (build.postProcessorTypes.length > 0) {
        parts.push(
          hi
            ? `post-processors: ${cappedList(build.postProcessorTypes, 8, language)}`
            : `post-processors: ${cappedList(build.postProcessorTypes, 8, language)}`,
        );
      }
      const title = build.name ?? (hi ? `build ${index + 1}` : `build ${index + 1}`);
      return `${title} (${parts.join('; ')})`;
    });
    sentences.push(
      hi
        ? `${template.builds.length} build हैं: ${cappedList(list, 4, language)}।`
        : `${template.builds.length} ${template.builds.length === 1 ? 'build' : 'builds'}: ${cappedList(list, 4, language)}.`,
    );
  } else {
    sentences.push(hi ? 'कोई build block नहीं है।' : 'No build blocks.');
  }
  if (template.variables.length > 0) {
    const keys = varFileKeys(template);
    const list = template.variables.map((variable) =>
      variableSpoken(variable, language, keys.has(variable.name)),
    );
    sentences.push(
      hi
        ? `Variables: ${cappedList(list, 10, language)}।`
        : `Variables: ${cappedList(list, 10, language)}.`,
    );
  }
  if (template.dataSources.length > 0) {
    const list = template.dataSources.map(
      (data) => `${data.type}.${data.name}`,
    );
    sentences.push(
      hi
        ? `Data sources: ${cappedList(list, 6, language)}।`
        : `Data sources: ${cappedList(list, 6, language)}.`,
    );
  }
  if (template.localsCount > 0) {
    sentences.push(
      hi
        ? `${template.localsCount} local value हैं, उनकी values नहीं सुनाई जातीं।`
        : `${template.localsCount} local ${template.localsCount === 1 ? 'value' : 'values'}, values not read out.`,
    );
  }
  if (template.otherBlocks.length > 0) {
    const list = template.otherBlocks.map(
      (entry) => `${entry.type} ${entry.count}`,
    );
    sentences.push(
      hi
        ? `अन्य block: ${cappedList(list, 6, language)}।`
        : `Other blocks: ${cappedList(list, 6, language)}.`,
    );
  }
  return (
    sentences.join(' ') +
    varFilesNote(template, language) +
    warningNote(template, language) +
    readOnly(language)
  );
}

function provisionerSpoken(
  provisioner: PackerProvisioner,
  language: PackerLanguage,
  showBuild: boolean,
): string {
  const hi = language === 'hi';
  const parts: string[] = [];
  if (showBuild && provisioner.buildName) {
    parts.push(hi ? `build ${provisioner.buildName}` : `build ${provisioner.buildName}`);
  }
  if (provisioner.name) {
    parts.push(hi ? `नाम ${provisioner.name}` : `named ${provisioner.name}`);
  }
  if (provisioner.inlineCount !== undefined) {
    parts.push(
      hi
        ? `${provisioner.inlineCount} inline command${provisioner.firstProgram ? `, पहला program ${provisioner.firstProgram}` : ''}`
        : `${provisioner.inlineCount} inline ${provisioner.inlineCount === 1 ? 'command' : 'commands'}${provisioner.firstProgram ? `, first program ${provisioner.firstProgram}` : ''}`,
    );
  }
  if (provisioner.scripts.length > 0) {
    parts.push(
      hi
        ? `scripts: ${cappedList(provisioner.scripts, 5, language)}`
        : `scripts: ${cappedList(provisioner.scripts, 5, language)}`,
    );
  }
  if (provisioner.sourcePath !== undefined || provisioner.destinationPath !== undefined) {
    parts.push(
      `${provisioner.sourcePath ?? 'expression'} -> ${provisioner.destinationPath ?? 'expression'}`,
    );
  }
  if (provisioner.playbook !== undefined) {
    parts.push(hi ? `playbook ${provisioner.playbook}` : `playbook ${provisioner.playbook}`);
  }
  if (provisioner.onlyFor.length > 0) {
    parts.push(
      hi
        ? `सिर्फ़ ${cappedList(provisioner.onlyFor, 4, language)} के लिए`
        : `only for ${cappedList(provisioner.onlyFor, 4, language)}`,
    );
  }
  if (provisioner.exceptFor.length > 0) {
    parts.push(
      hi
        ? `${cappedList(provisioner.exceptFor, 4, language)} को छोड़कर`
        : `except ${cappedList(provisioner.exceptFor, 4, language)}`,
    );
  }
  return parts.length
    ? `${provisioner.type} (${parts.join(', ')})`
    : provisioner.type;
}

export function formatListPackerProvisioners(
  template: PackerTemplate,
  label: string,
  language: PackerLanguage = 'en',
): string {
  const legacy = legacyOnly(template, label, language);
  if (legacy) {
    return legacy;
  }
  const hi = language === 'hi';
  if (template.provisioners.length === 0) {
    return (
      (hi
        ? `${label} के packer template में कोई provisioner नहीं है।`
        : `No provisioners in the packer template in ${label}.`) +
      warningNote(template, language) +
      readOnly(language)
    );
  }
  const showBuild = template.builds.length > 1;
  const list = template.provisioners.map(
    (provisioner, index) =>
      `${index + 1}. ${provisionerSpoken(provisioner, language, showBuild)}`,
  );
  return (
    (hi
      ? `${label} में ${template.provisioners.length} packer provisioner हैं, इसी क्रम में: ${cappedList(list, 15, language)}।`
      : `${template.provisioners.length} packer ${template.provisioners.length === 1 ? 'provisioner' : 'provisioners'} in ${label}, in order: ${cappedList(list, 15, language)}.`) +
    warningNote(template, language) +
    readOnly(language)
  );
}

export function formatPackerVariables(
  template: PackerTemplate,
  label: string,
  language: PackerLanguage = 'en',
): string {
  const legacy = legacyOnly(template, label, language);
  if (legacy) {
    return legacy;
  }
  const hi = language === 'hi';
  if (template.variables.length === 0) {
    return (
      (hi
        ? `${label} के packer template में कोई variable घोषित नहीं है।`
        : `No variables are declared in the packer template in ${label}.`) +
      varFilesNote(template, language) +
      warningNote(template, language) +
      readOnly(language)
    );
  }
  const keys = varFileKeys(template);
  const required = template.variables.filter(
    (variable) => !variable.hasDefault,
  );
  const optional = template.variables.filter(
    (variable) => variable.hasDefault,
  );
  const sentences: string[] = [];
  if (required.length > 0) {
    const list = required.map((variable) =>
      variableSpoken(variable, language, keys.has(variable.name)),
    );
    sentences.push(
      hi
        ? `इस packer template को ${required.length} variable चाहिए जिनका कोई default नहीं है: ${cappedList(list, 15, language)}।`
        : `This packer template needs ${required.length} ${required.length === 1 ? 'variable' : 'variables'} with no default: ${cappedList(list, 15, language)}.`,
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
      variableSpoken(variable, language, keys.has(variable.name)),
    );
    sentences.push(
      hi
        ? `${optional.length} और variable के default हैं: ${cappedList(list, 15, language)}।`
        : `${optional.length} more ${optional.length === 1 ? 'has' : 'have'} defaults: ${cappedList(list, 15, language)}.`,
    );
  }
  return (
    sentences.join(' ') +
    varFilesNote(template, language) +
    warningNote(template, language) +
    readOnly(language)
  );
}

export function formatNoPacker(
  label: string,
  language: PackerLanguage = 'en',
): string {
  return language === 'hi'
    ? `${label} में कोई .pkr.hcl file नहीं मिली। Packer template वही folder होता है जिसमें .pkr.hcl file हों — template के folder की कोई file खोलकर फिर पूछिए।`
    : `No .pkr.hcl files found in ${label}. A Packer template is the folder holding the .pkr.hcl files — open a file in the template folder and ask again.`;
}

export function formatPackerNoWorkspace(
  language: PackerLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई workspace या file खुली नहीं है, इसलिए packer template नहीं ढूँढ सकता।'
    : 'No workspace or file is open, so I cannot look for a Packer template.';
}
