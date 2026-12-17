/**
 * Jenkinsfile reader — pure TypeScript, no VS Code
 * dependency. Parses a Jenkins pipeline statically (Groovy)
 * and speaks its shape: declarative `pipeline { … }` versus
 * scripted `node { … }` named as such, the agent (any, none,
 * a label, a docker image, dockerfile, kubernetes), stages
 * in order with parallel branches, nested stages, matrix
 * axes and `when` conditions noted, environment variable
 * NAMES only, parameters with type and — for non-password
 * types — their literal default, triggers (cron and pollSCM
 * expressions, upstream projects, githubPush), tools,
 * options, `post` conditions, shared libraries from
 * `@Library`, and one stage's steps summarized: sh / bat /
 * powershell as a command count plus the first program of
 * each line, echo text capped, junit / archiveArtifacts /
 * stash named by their paths and names, withCredentials as
 * a credentials binding with variable names and credential
 * IDs only.
 *
 * Read-only by construction: Jenkins is never run and
 * nothing is evaluated — a variable or expression is spoken
 * as its name, never resolved. Environment values are never
 * spoken, a password parameter's default is never even
 * read, full shell scripts are never spoken (a token inline
 * in a command cannot leak), and step arguments are only
 * read for the whitelisted steps above. Block tracking
 * respects strings (single, double and triple quoted, with
 * GString `${ … }` interpolation) and comments; unbalanced
 * braces or unterminated strings and comments are warned
 * about by line, never half-read silently. Slashy strings
 * and scripted `properties([ … ])` are not read; both are
 * named honestly instead of guessed at.
 */

import { firstProgram } from './gitlabCiPure';

export type JenkinsLanguage = 'en' | 'hi';

export const JENKINS_STAGE_CAP = 12;
export const JENKINS_NAME_CAP = 10;
export const JENKINS_STEP_CAP = 12;

/** True for Jenkinsfile and Jenkinsfile.<suffix> names. */
export function isJenkinsfileName(fileName: string): boolean {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  return /^jenkinsfile(\..+)?$/i.test(base);
}

export type JenkinsKind = 'declarative' | 'scripted' | 'unknown';

export interface JenkinsAgent {
  kind:
    | 'any'
    | 'none'
    | 'label'
    | 'docker'
    | 'dockerfile'
    | 'kubernetes'
    | 'node'
    | 'other';
  /** Label or docker image, when literal. */
  detail?: string;
}

export interface JenkinsParameter {
  name: string;
  type: string;
  /** Literal default, non-password types only. */
  defaultValue?: string;
  /** Choice values, capped when spoken. */
  choices?: string[];
}

export interface JenkinsTrigger {
  kind: string;
  /** Cron expression, upstream projects, … when literal. */
  detail?: string;
}

export interface JenkinsTool {
  type: string;
  installation?: string;
}

export interface JenkinsStep {
  kind:
    | 'shell'
    | 'echo'
    | 'junit'
    | 'archive'
    | 'stash'
    | 'unstash'
    | 'credentials'
    | 'checkout'
    | 'git'
    | 'script'
    | 'wrapper'
    | 'input'
    | 'message'
    | 'library'
    | 'known'
    | 'unknown';
  /** Step name as written (sh, withCredentials, …). */
  name: string;
  /** Safe detail: echo text, a path, an image, a label. */
  detail?: string;
  /** Shell steps: command count and first programs. */
  commands?: number;
  programs?: string[];
  /** Credentials bindings: variable names, credential IDs. */
  variables?: string[];
  credentialIds?: string[];
  /** Steps wrapped by this one (dir, timeout, script, …). */
  inner?: JenkinsStep[];
}

export interface JenkinsStage {
  name: string;
  /** Stage names under `parallel { … }`, in order. */
  parallelBranches: string[];
  /** Stage names under nested `stages { … }` or matrix. */
  nestedStages: string[];
  /** Matrix axis names, when this is a matrix stage. */
  matrixAxes: string[];
  /** Simple `when` facts ("branch main"); presence if empty. */
  whenFacts: string[];
  hasWhen: boolean;
  /** Stage-level agent, when overridden. */
  agent?: JenkinsAgent;
  environmentNames: string[];
  postConditions: string[];
  steps: JenkinsStep[];
  failFast: boolean;
}

export interface JenkinsInfo {
  kind: JenkinsKind;
  /** Shared library names, with version when written. */
  libraries: string[];
  /** Top-level agent. */
  agent?: JenkinsAgent;
  stages: JenkinsStage[];
  /** Every stage found, nested and parallel included. */
  allStages: JenkinsStage[];
  environmentNames: string[];
  /** Environment names bound from credentials('…'). */
  credentialBoundNames: string[];
  parameters: JenkinsParameter[];
  triggers: JenkinsTrigger[];
  tools: JenkinsTool[];
  options: string[];
  postConditions: string[];
  /** Scripted properties([ … ]) seen but not read. */
  hasProperties: boolean;
  malformed: number[];
}

// ---------------------------------------------------------------------
// Tokenizer: identifiers, string literals (single, double, triple,
// GString interpolation kept inside the string), numbers, symbols
// and newlines. Comments are dropped; braces inside strings or
// comments never reach the block tracker.
// ---------------------------------------------------------------------

export interface JenkinsToken {
  kind: 'ident' | 'string' | 'number' | 'symbol' | 'newline';
  value: string;
  line: number;
}

export function scanJenkins(text: string): {
  tokens: JenkinsToken[];
  malformed: number[];
} {
  const tokens: JenkinsToken[] = [];
  const malformed: number[] = [];
  let i = 0;
  let line = 1;

  const peek = (offset = 0): string => text[i + offset] ?? '';
  const advance = (count = 1): void => {
    for (let n = 0; n < count && i < text.length; n++) {
      if (text[i] === '\n') {
        line += 1;
      }
      i += 1;
    }
  };

  /** Consume a quoted string starting at i; returns its value. */
  const readString = (): { value: string; closed: boolean } => {
    const quote = peek();
    const triple = peek(1) === quote && peek(2) === quote;
    const fence = triple ? quote.repeat(3) : quote;
    const interpolates = quote === '"';
    advance(fence.length);
    let value = '';
    while (i < text.length) {
      if (text.startsWith(fence, i)) {
        advance(fence.length);
        return { value, closed: true };
      }
      if (!triple && peek() === '\n') {
        return { value, closed: false };
      }
      if (peek() === '\\' && i + 1 < text.length) {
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
      if (interpolates && peek() === '$' && peek(1) === '{') {
        // GString interpolation: code inside ${ … }, with its
        // own strings and braces, stays part of this string.
        let depth = 0;
        while (i < text.length) {
          const ch = peek();
          if (ch === "'" || ch === '"') {
            const start = i;
            readString();
            value += text.slice(start, i);
            continue;
          }
          if (ch === '{') {
            depth += 1;
          } else if (ch === '}') {
            depth -= 1;
            value += ch;
            advance();
            if (depth === 0) {
              break;
            }
            continue;
          }
          value += ch;
          advance();
        }
        continue;
      }
      value += peek();
      advance();
    }
    return { value, closed: false };
  };

  while (i < text.length) {
    const ch = peek();
    if (ch === '\n') {
      tokens.push({ kind: 'newline', value: '\n', line });
      advance();
      continue;
    }
    if (/\s/.test(ch)) {
      advance();
      continue;
    }
    // Comments: // line and /* … */ block (Groovy block
    // comments do not nest).
    if (ch === '/' && peek(1) === '/') {
      while (i < text.length && peek() !== '\n') {
        advance();
      }
      continue;
    }
    if (ch === '/' && peek(1) === '*') {
      const startLine = line;
      advance(2);
      let closed = false;
      while (i < text.length) {
        if (peek() === '*' && peek(1) === '/') {
          advance(2);
          closed = true;
          break;
        }
        advance();
      }
      if (!closed) {
        malformed.push(startLine);
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      const startLine = line;
      const { value, closed } = readString();
      if (!closed) {
        malformed.push(startLine);
      }
      tokens.push({ kind: 'string', value, line: startLine });
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      const startLine = line;
      let value = '';
      while (i < text.length && /[A-Za-z0-9_$]/.test(peek())) {
        value += peek();
        advance();
      }
      tokens.push({ kind: 'ident', value, line: startLine });
      continue;
    }
    if (/[0-9]/.test(ch)) {
      const startLine = line;
      let value = '';
      while (i < text.length && /[0-9A-Za-z._]/.test(peek())) {
        if (peek() === '.' && !/[0-9]/.test(peek(1))) {
          break;
        }
        value += peek();
        advance();
      }
      tokens.push({ kind: 'number', value, line: startLine });
      continue;
    }
    const two = text.slice(i, i + 2);
    if (
      [
        '::', '->', '==', '!=', '>=', '<=', '+=', '-=', '?.', '?:',
        '..', '&&', '||', '=~', '==~', '**', '<<', '>>', '?.',
      ].includes(two)
    ) {
      tokens.push({ kind: 'symbol', value: two, line });
      advance(2);
      continue;
    }
    tokens.push({ kind: 'symbol', value: ch, line });
    advance();
  }

  // Balance check over (), [] and {} outside strings/comments.
  const openFor: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  const stack: { value: string; line: number }[] = [];
  for (const token of tokens) {
    if (token.kind !== 'symbol') {
      continue;
    }
    if (token.value === '(' || token.value === '[' || token.value === '{') {
      stack.push({ value: token.value, line: token.line });
    } else if (openFor[token.value]) {
      const top = stack.at(-1);
      if (top && top.value === openFor[token.value]) {
        stack.pop();
      } else {
        malformed.push(token.line);
      }
    }
  }
  for (const unclosed of stack) {
    malformed.push(unclosed.line);
  }
  return { tokens, malformed };
}

// ---------------------------------------------------------------------
// Statement parser over a token range: a statement is a name with
// parenthesized or bare arguments and an optional { … } block,
// an assignment, or an @Annotation. Chains (docker.image('x')
// .inside { … }) merge into one dotted name. Anything else is
// skipped token by token; this reads shape, not Groovy.
// ---------------------------------------------------------------------

interface Stmt {
  name: string;
  /** Argument tokens, newlines dropped. */
  args: JenkinsToken[];
  /** Token range inside the { … } block, when present. */
  block?: { start: number; end: number };
  assign: boolean;
  annotation: boolean;
  line: number;
}

class Parser {
  private readonly match = new Map<number, number>();

  constructor(private readonly tokens: JenkinsToken[]) {
    const openFor: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
    const stack: number[] = [];
    tokens.forEach((token, index) => {
      if (token.kind !== 'symbol') {
        return;
      }
      if (token.value === '(' || token.value === '[' || token.value === '{') {
        stack.push(index);
      } else if (openFor[token.value]) {
        const top = stack.at(-1);
        if (top !== undefined && tokens[top].value === openFor[token.value]) {
          this.match.set(top, index);
          this.match.set(index, top);
          stack.pop();
        }
      }
    });
  }

  private meaningful(index: number, end: number): number {
    let k = index;
    while (k < end && this.tokens[k].kind === 'newline') {
      k += 1;
    }
    return k;
  }

  private isSym(index: number, value: string): boolean {
    const token = this.tokens[index];
    return token?.kind === 'symbol' && token.value === value;
  }

  /** Statements directly inside token range [start, end). */
  statements(start: number, end: number): Stmt[] {
    const out: Stmt[] = [];
    let i = start;
    while (i < end) {
      i = this.meaningful(i, end);
      if (i >= end) {
        break;
      }
      const token = this.tokens[i];
      if (this.isSym(i, ';') || this.isSym(i, ',')) {
        i += 1;
        continue;
      }
      if (this.isSym(i, '@') && this.tokens[i + 1]?.kind === 'ident') {
        const stmt: Stmt = {
          name: this.tokens[i + 1].value,
          args: [],
          assign: false,
          annotation: true,
          line: token.line,
        };
        i = this.consumeArgsAndBlock(stmt, i + 2, end);
        out.push(stmt);
        continue;
      }
      if (token.kind !== 'ident') {
        // A stray literal or opener: skip it (and its match).
        const close = this.match.get(i);
        i = close !== undefined && close < end ? close + 1 : i + 1;
        continue;
      }
      const stmt: Stmt = {
        name: token.value,
        args: [],
        assign: false,
        annotation: false,
        line: token.line,
      };
      const next = this.meaningful(i + 1, end);
      if (this.isSym(next, '=')) {
        stmt.assign = true;
        i = this.consumeAssignment(stmt, next + 1, end);
        out.push(stmt);
        continue;
      }
      i = this.consumeArgsAndBlock(stmt, i + 1, end);
      out.push(stmt);
    }
    return out;
  }

  /** Assignment value: to the newline at depth zero. */
  private consumeAssignment(stmt: Stmt, start: number, end: number): number {
    let i = start;
    while (i < end) {
      const token = this.tokens[i];
      if (token.kind === 'newline' || this.isSym(i, ';')) {
        break;
      }
      const close = this.match.get(i);
      if (
        token.kind === 'symbol' &&
        (token.value === '(' || token.value === '[' || token.value === '{') &&
        close !== undefined &&
        close < end
      ) {
        // Keep the whole bracketed value, newlines dropped.
        for (let k = i; k <= close; k++) {
          if (this.tokens[k].kind !== 'newline') {
            stmt.args.push(this.tokens[k]);
          }
        }
        i = close + 1;
        continue;
      }
      stmt.args.push(token);
      i += 1;
    }
    return i;
  }

  /**
   * Arguments and an optional block after a statement name.
   * Parenthesized arguments are taken whole; bare arguments run
   * to the end of the line (a trailing comma continues them),
   * stopping before a { … } block — unless the brace is a map
   * value (parallel a: { … }), which stays an argument.
   */
  private consumeArgsAndBlock(stmt: Stmt, start: number, end: number): number {
    let i = this.meaningful(start, end);
    // A block or the next statement may sit on the next line
    // only when it is the block itself: `steps\n{ … }` is not
    // Groovy style, so bare arguments stay on the name's line.
    const sameLine = (index: number): boolean =>
      index < end && this.tokens[index].line === stmt.line;
    if (this.isSym(i, '(') && sameLine(i)) {
      const close = this.match.get(i);
      const stop = close !== undefined && close < end ? close : end;
      for (let k = i + 1; k < stop; k++) {
        if (this.tokens[k].kind !== 'newline') {
          stmt.args.push(this.tokens[k]);
        }
      }
      i = close !== undefined && close < end ? close + 1 : end;
    } else if (sameLine(i) && !this.isSym(i, '{')) {
      // Bare arguments on the name's line.
      let lastComma = false;
      while (i < end) {
        const token = this.tokens[i];
        if (token.kind === 'newline') {
          if (lastComma) {
            i += 1;
            continue;
          }
          break;
        }
        if (this.isSym(i, ';')) {
          break;
        }
        // Compact one-liners: `agent any stages { … }` — an
        // identifier opening a block after a complete bare
        // argument is the next statement, not an argument.
        if (
          token.kind === 'ident' &&
          stmt.args.length > 0 &&
          this.isSym(this.meaningful(i + 1, end), '{')
        ) {
          const prev = stmt.args.at(-1);
          if (
            prev?.kind !== 'symbol' ||
            ![':', ',', '.', '(', '['].includes(prev.value)
          ) {
            break;
          }
        }
        if (this.isSym(i, '{')) {
          const prev = stmt.args.at(-1);
          const mapValue =
            prev?.kind === 'symbol' &&
            (prev.value === ':' || prev.value === ',' || prev.value === '[');
          if (!mapValue) {
            break;
          }
        }
        const close = this.match.get(i);
        if (
          token.kind === 'symbol' &&
          (token.value === '(' || token.value === '[' || token.value === '{') &&
          close !== undefined &&
          close < end
        ) {
          for (let k = i; k <= close; k++) {
            if (this.tokens[k].kind !== 'newline') {
              stmt.args.push(this.tokens[k]);
            }
          }
          lastComma = false;
          i = close + 1;
          continue;
        }
        lastComma = this.isSym(i, ',');
        stmt.args.push(token);
        i += 1;
      }
    }
    // Optional block, possibly on the next line.
    const brace = this.meaningful(i, end);
    if (this.isSym(brace, '{')) {
      const close = this.match.get(brace);
      const stop = close !== undefined && close < end ? close : end;
      stmt.block = { start: brace + 1, end: stop };
      i = close !== undefined && close < end ? close + 1 : end;
    }
    // Chain: .inside { … }, .withRun(…) { … } and friends.
    for (;;) {
      const dot = this.meaningful(i, end);
      if (
        !this.isSym(dot, '.') ||
        this.tokens[dot + 1]?.kind !== 'ident' ||
        this.tokens[dot].line > stmt.line + 1
      ) {
        break;
      }
      stmt.name += `.${this.tokens[dot + 1].value}`;
      const chained: Stmt = {
        name: stmt.name,
        args: [],
        assign: false,
        annotation: false,
        line: this.tokens[dot + 1].line,
      };
      i = this.consumeArgsAndBlock(chained, dot + 2, end);
      stmt.args.push(...chained.args);
      if (chained.block) {
        stmt.block = chained.block;
      }
    }
    return i;
  }

  /**
   * Every stage('…') { … } call in the range, in order —
   * including stages inside scripted parallel closures, which
   * sit in argument braces rather than statement blocks.
   */
  stageCalls(start: number, end: number): Stmt[] {
    const out: Stmt[] = [];
    let prev = -1;
    for (let i = start; i < end; i++) {
      const token = this.tokens[i];
      if (token.kind === 'newline') {
        continue;
      }
      if (
        token.kind === 'ident' &&
        token.value === 'stage' &&
        !this.isSym(prev, '.')
      ) {
        const open = this.meaningful(i + 1, end);
        if (this.isSym(open, '(')) {
          const closeParen = this.match.get(open);
          if (closeParen !== undefined && closeParen < end) {
            const brace = this.meaningful(closeParen + 1, end);
            if (this.isSym(brace, '{')) {
              const closeBrace = this.match.get(brace);
              const stop =
                closeBrace !== undefined && closeBrace < end
                  ? closeBrace
                  : end;
              out.push({
                name: 'stage',
                args: this.tokens
                  .slice(open + 1, closeParen)
                  .filter((entry) => entry.kind !== 'newline'),
                block: { start: brace + 1, end: stop },
                assign: false,
                annotation: false,
                line: token.line,
              });
            }
          }
        }
      }
      prev = i;
    }
    return out;
  }
}

// ---------------------------------------------------------------------
// Argument helpers. Only literal values are read; an expression
// is reported as absent, never resolved.
// ---------------------------------------------------------------------

function firstString(args: JenkinsToken[]): string | undefined {
  return args.find((token) => token.kind === 'string')?.value;
}

/** Literal value of a named argument: name: 'x' / name: 3 / true. */
function namedLiteral(
  args: JenkinsToken[],
  name: string,
): string | undefined {
  for (let k = 0; k + 2 < args.length; k++) {
    if (
      args[k].kind === 'ident' &&
      args[k].value === name &&
      args[k + 1].kind === 'symbol' &&
      args[k + 1].value === ':'
    ) {
      const value = args[k + 2];
      if (
        value.kind === 'string' ||
        value.kind === 'number' ||
        (value.kind === 'ident' &&
          (value.value === 'true' || value.value === 'false'))
      ) {
        return value.value;
      }
      return undefined;
    }
  }
  return undefined;
}

/** String list of a named argument: choices: ['a', 'b']. */
function namedStringList(
  args: JenkinsToken[],
  name: string,
): string[] | undefined {
  for (let k = 0; k + 2 < args.length; k++) {
    if (
      args[k].kind === 'ident' &&
      args[k].value === name &&
      args[k + 1].value === ':' &&
      args[k + 2].value === '['
    ) {
      const values: string[] = [];
      let depth = 0;
      for (let j = k + 2; j < args.length; j++) {
        if (args[j].value === '[') {
          depth += 1;
        } else if (args[j].value === ']') {
          depth -= 1;
          if (depth === 0) {
            break;
          }
        } else if (depth === 1 && args[j].kind === 'string') {
          values.push(args[j].value);
        }
      }
      return values;
    }
  }
  return undefined;
}

/** Every `key: 'value'` string in the args, for one key name. */
function allNamedStrings(args: JenkinsToken[], key: string): string[] {
  const values: string[] = [];
  for (let k = 0; k + 2 < args.length; k++) {
    if (
      args[k].kind === 'ident' &&
      args[k].value === key &&
      args[k + 1].value === ':' &&
      args[k + 2].kind === 'string'
    ) {
      values.push(args[k + 2].value);
    }
  }
  return values;
}

/** A value safe to speak: interpolation named, length capped. */
function spokenSafe(
  value: string | undefined,
  cap = 80,
): string | undefined {
  if (!value) {
    return undefined;
  }
  const cleaned = value
    .replace(/\$\{[^}]*\}/g, '(variable)')
    .replace(/\$[A-Za-z_][A-Za-z0-9_]*/g, '(variable)')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return undefined;
  }
  return cleaned.length > cap ? `${cleaned.slice(0, cap)}…` : cleaned;
}

function joinSpoken(items: string[], language: JenkinsLanguage): string {
  if (items.length <= 1) {
    return items[0] ?? '';
  }
  const and = language === 'hi' ? 'और' : 'and';
  return `${items.slice(0, -1).join(', ')} ${and} ${items[items.length - 1]}`;
}

function cappedList(
  items: string[],
  cap: number,
  language: JenkinsLanguage,
): string {
  if (items.length <= cap) {
    return joinSpoken(items, language);
  }
  const rest = items.length - cap;
  const tail = language === 'hi' ? `और बाकी ${rest}` : `and ${rest} more`;
  return `${items.slice(0, cap).join(', ')}, ${tail}`;
}

/** camelCase step/option name as words: disableConcurrentBuilds. */
function spokenName(name: string): string {
  return name
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .trim();
}

// ---------------------------------------------------------------------
// Section parsers: agent, environment, parameters, triggers,
// tools, options, when, post. Values are read only where the
// header promises; everything else is names and presence.
// ---------------------------------------------------------------------

function parseAgent(stmt: Stmt, parser: Parser): JenkinsAgent {
  const bare = stmt.args.find((token) => token.kind === 'ident')?.value;
  if (!stmt.block) {
    if (bare === 'any') {
      return { kind: 'any' };
    }
    if (bare === 'none') {
      return { kind: 'none' };
    }
    return { kind: 'other', detail: bare };
  }
  const inner = parser.statements(stmt.block.start, stmt.block.end);
  for (const entry of inner) {
    if (entry.name === 'label') {
      return { kind: 'label', detail: spokenSafe(firstString(entry.args)) };
    }
    if (entry.name === 'docker') {
      const image = entry.block
        ? parser
            .statements(entry.block.start, entry.block.end)
            .find((child) => child.name === 'image')
        : undefined;
      return {
        kind: 'docker',
        detail: spokenSafe(
          image ? firstString(image.args) : firstString(entry.args),
        ),
      };
    }
    if (entry.name === 'dockerfile') {
      return { kind: 'dockerfile' };
    }
    if (entry.name === 'kubernetes') {
      return { kind: 'kubernetes' };
    }
    if (entry.name === 'node') {
      const label = entry.block
        ? parser
            .statements(entry.block.start, entry.block.end)
            .find((child) => child.name === 'label')
        : undefined;
      return {
        kind: 'node',
        detail: spokenSafe(
          label ? firstString(label.args) : firstString(entry.args),
        ),
      };
    }
  }
  return { kind: 'other', detail: inner[0]?.name };
}

function parseEnvironment(
  stmt: Stmt,
  parser: Parser,
): { names: string[]; credentialBound: string[] } {
  const names: string[] = [];
  const credentialBound: string[] = [];
  if (!stmt.block) {
    return { names, credentialBound };
  }
  for (const entry of parser.statements(stmt.block.start, stmt.block.end)) {
    if (!entry.assign) {
      continue;
    }
    names.push(entry.name);
    // FOO = credentials('id'): the name is bound from the
    // credential store; the value itself never exists here.
    if (
      entry.args.some(
        (token) => token.kind === 'ident' && token.value === 'credentials',
      )
    ) {
      credentialBound.push(entry.name);
    }
  }
  return { names, credentialBound };
}

function parseParameters(stmt: Stmt, parser: Parser): JenkinsParameter[] {
  if (!stmt.block) {
    return [];
  }
  const parameters: JenkinsParameter[] = [];
  for (const entry of parser.statements(stmt.block.start, stmt.block.end)) {
    const name = namedLiteral(entry.args, 'name');
    if (!name) {
      continue;
    }
    const parameter: JenkinsParameter = { name, type: entry.name };
    if (entry.name !== 'password') {
      // A password parameter's default is never even read.
      const fallback = namedLiteral(entry.args, 'defaultValue');
      if (fallback !== undefined) {
        parameter.defaultValue = spokenSafe(fallback, 60);
      }
      if (entry.name === 'choice') {
        const listed = namedStringList(entry.args, 'choices');
        const written = namedLiteral(entry.args, 'choices');
        parameter.choices =
          listed ??
          (written
            ? written.split('\n').map((choice) => choice.trim()).filter(Boolean)
            : undefined);
        if (parameter.defaultValue === undefined && parameter.choices?.[0]) {
          parameter.defaultValue = spokenSafe(parameter.choices[0], 60);
        }
      }
    }
    parameters.push(parameter);
  }
  return parameters;
}

function parseTriggers(stmt: Stmt, parser: Parser): JenkinsTrigger[] {
  if (!stmt.block) {
    return [];
  }
  return parser
    .statements(stmt.block.start, stmt.block.end)
    .map((entry) => {
      if (entry.name === 'cron' || entry.name === 'pollSCM') {
        return {
          kind: entry.name,
          detail: spokenSafe(
            firstString(entry.args) ?? namedLiteral(entry.args, 'spec'),
            60,
          ),
        };
      }
      if (entry.name === 'upstream') {
        return {
          kind: entry.name,
          detail: spokenSafe(
            namedLiteral(entry.args, 'upstreamProjects') ??
              firstString(entry.args),
            60,
          ),
        };
      }
      return { kind: entry.name };
    });
}

function parseTools(stmt: Stmt, parser: Parser): JenkinsTool[] {
  if (!stmt.block) {
    return [];
  }
  return parser
    .statements(stmt.block.start, stmt.block.end)
    .map((entry) => ({
      type: entry.name,
      installation: spokenSafe(firstString(entry.args), 60),
    }));
}

function parseOptions(stmt: Stmt, parser: Parser): string[] {
  if (!stmt.block) {
    return [];
  }
  return parser
    .statements(stmt.block.start, stmt.block.end)
    .map((entry) => {
      if (entry.name === 'timeout') {
        const time = namedLiteral(entry.args, 'time');
        const unit = namedLiteral(entry.args, 'unit');
        return time
          ? `timeout ${time}${unit ? ` ${unit.toLowerCase()}` : ''}`
          : 'timeout';
      }
      if (entry.name === 'retry') {
        const count = entry.args.find(
          (token) => token.kind === 'number',
        )?.value;
        return count ? `retry ${count}` : 'retry';
      }
      return spokenName(entry.name);
    });
}

const POST_CONDITIONS = new Set([
  'always', 'changed', 'fixed', 'regression', 'aborted',
  'failure', 'success', 'unstable', 'unsuccessful', 'cleanup',
]);

function parsePost(stmt: Stmt, parser: Parser): string[] {
  if (!stmt.block) {
    return [];
  }
  return parser
    .statements(stmt.block.start, stmt.block.end)
    .map((entry) => entry.name)
    .filter((name) => POST_CONDITIONS.has(name));
}

function parseWhen(stmt: Stmt, parser: Parser): string[] {
  if (!stmt.block) {
    return [];
  }
  const facts: string[] = [];
  const walk = (entries: Stmt[]): void => {
    for (const entry of entries) {
      if (entry.name === 'branch' || entry.name === 'tag') {
        const pattern =
          firstString(entry.args) ?? namedLiteral(entry.args, 'pattern');
        facts.push(
          pattern ? `${entry.name} ${spokenSafe(pattern, 60)}` : entry.name,
        );
      } else if (entry.name === 'environment') {
        const name = namedLiteral(entry.args, 'name');
        facts.push(name ? `environment ${name}` : 'environment');
      } else if (entry.name === 'changeset' || entry.name === 'changelog') {
        const pattern = firstString(entry.args);
        facts.push(
          pattern ? `${entry.name} ${spokenSafe(pattern, 60)}` : entry.name,
        );
      } else if (
        entry.name === 'anyOf' ||
        entry.name === 'allOf' ||
        entry.name === 'not'
      ) {
        if (entry.block) {
          walk(parser.statements(entry.block.start, entry.block.end));
        }
      } else if (
        !['beforeAgent', 'beforeInput', 'beforeOptions'].includes(entry.name)
      ) {
        // expression, equals, triggeredBy, buildingTag, …:
        // presence named, the condition itself never read.
        facts.push(spokenName(entry.name));
      }
    }
  };
  walk(parser.statements(stmt.block.start, stmt.block.end));
  return facts;
}

// ---------------------------------------------------------------------
// Step summarizer. Arguments are read only for whitelisted
// steps; an unknown step is its name, plus its wrapped steps.
// ---------------------------------------------------------------------

const WRAPPER_STEPS = new Set([
  'dir', 'timeout', 'retry', 'withEnv', 'withMaven', 'withGradle',
  'withAnt', 'withSonarQubeEnv', 'withDockerRegistry',
  'withKubeConfig', 'configFileProvider', 'lock', 'ws',
  'catchError', 'warnError', 'ansiColor', 'timestamps', 'node',
  'sshagent', 'withAWS', 'withCredentials', 'script',
]);

const KNOWN_STEPS = new Set([
  'cleanWs', 'deleteDir', 'pwd', 'sleep', 'milestone',
  'fingerprint', 'writeFile', 'readFile', 'readJSON', 'readYaml',
  'fileExists', 'isUnix', 'tool', 'publishHTML', 'jacoco',
  'recordIssues', 'warnings', 'step', 'wrap', 'waitUntil',
  'getContext', 'resolveScm', 'withContext', 'docker', 'findFiles',
  'readTrusted', 'libraryResource', 'tool', 'envVarsForTool',
  'withTool', 'bat', 'sh', 'powershell', 'pwsh', 'echo', 'junit',
  'archiveArtifacts', 'stash', 'unstash', 'checkout', 'git',
  'input', 'error', 'unstable', 'library', 'parallel', 'stage',
  'withCredentials', 'credentials', 'usernamePassword', 'string',
  'file', 'sshUserPrivateKey', 'certificate',
  'usernameColonPassword',
]);

function shellSummary(script: string | undefined): {
  commands: number;
  programs: string[];
} {
  if (!script) {
    return { commands: 0, programs: [] };
  }
  const programs = script
    .split('\n')
    .map((line) => firstProgram(line))
    .filter(
      (program): program is string =>
        Boolean(program) && /^[A-Za-z0-9_.\/-]+$/.test(program as string),
    );
  return { commands: programs.length, programs };
}

function sanitizeUrl(url: string): string {
  const stripped = url
    .replace(/^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)[^/@]*@/, '$1')
    .split(/[?#]/)[0];
  return stripped.length > 80 ? `${stripped.slice(0, 80)}…` : stripped;
}

function summarizeStep(stmt: Stmt, parser: Parser, depth: number): JenkinsStep {
  const name = stmt.name;
  const inner = (): JenkinsStep[] =>
    stmt.block && depth < 4
      ? summarizeSteps(
          parser.statements(stmt.block.start, stmt.block.end),
          parser,
          depth + 1,
        )
      : [];

  if (name === 'sh' || name === 'bat' || name === 'powershell' || name === 'pwsh') {
    const script =
      namedLiteral(stmt.args, 'script') ??
      (stmt.args[0]?.kind === 'string' ? stmt.args[0].value : undefined);
    const { commands, programs } = shellSummary(script);
    return {
      kind: 'shell',
      name,
      detail: spokenSafe(namedLiteral(stmt.args, 'label'), 60),
      commands,
      programs,
    };
  }
  if (name === 'echo') {
    return {
      kind: 'echo',
      name,
      detail: spokenSafe(
        firstString(stmt.args) ?? namedLiteral(stmt.args, 'message'),
        60,
      ),
    };
  }
  if (name === 'junit') {
    return {
      kind: 'junit',
      name,
      detail: spokenSafe(
        namedLiteral(stmt.args, 'testResults') ?? firstString(stmt.args),
        60,
      ),
    };
  }
  if (name === 'archiveArtifacts') {
    return {
      kind: 'archive',
      name,
      detail: spokenSafe(
        namedLiteral(stmt.args, 'artifacts') ?? firstString(stmt.args),
        60,
      ),
    };
  }
  if (name === 'stash' || name === 'unstash') {
    return {
      kind: name,
      name,
      detail: spokenSafe(
        namedLiteral(stmt.args, 'name') ?? firstString(stmt.args),
        60,
      ),
    };
  }
  if (name === 'withCredentials') {
    const variables: string[] = [];
    for (let k = 0; k + 2 < stmt.args.length; k++) {
      const key = stmt.args[k];
      if (
        key.kind === 'ident' &&
        (key.value === 'variable' || key.value.endsWith('Variable')) &&
        stmt.args[k + 1].value === ':' &&
        stmt.args[k + 2].kind === 'string'
      ) {
        variables.push(stmt.args[k + 2].value);
      }
    }
    return {
      kind: 'credentials',
      name,
      variables,
      credentialIds: allNamedStrings(stmt.args, 'credentialsId'),
      inner: inner(),
    };
  }
  if (name === 'checkout') {
    const branch = allNamedStrings(stmt.args, 'name')[0];
    const isScm = stmt.args.some(
      (token) => token.kind === 'ident' && token.value === 'scm',
    );
    return {
      kind: 'checkout',
      name,
      detail: branch
        ? `branch ${spokenSafe(branch, 60)}`
        : isScm
          ? 'scm'
          : undefined,
    };
  }
  if (name === 'git') {
    const url = namedLiteral(stmt.args, 'url') ?? firstString(stmt.args);
    const branch = namedLiteral(stmt.args, 'branch');
    const parts = [
      branch ? `branch ${spokenSafe(branch, 60)}` : undefined,
      url ? sanitizeUrl(url) : undefined,
    ].filter(Boolean);
    return { kind: 'git', name, detail: parts.join(', ') || undefined };
  }
  if (name === 'input') {
    return {
      kind: 'input',
      name,
      detail: spokenSafe(
        namedLiteral(stmt.args, 'message') ?? firstString(stmt.args),
        60,
      ),
    };
  }
  if (name === 'error' || name === 'unstable') {
    return {
      kind: 'message',
      name,
      detail: spokenSafe(firstString(stmt.args), 60),
    };
  }
  if (name === 'library') {
    return {
      kind: 'library',
      name,
      detail: spokenSafe(
        namedLiteral(stmt.args, 'identifier') ?? firstString(stmt.args),
        60,
      ),
    };
  }
  if (name === 'script') {
    // Arbitrary Groovy: only recognized steps inside are
    // counted, the code itself is never read.
    const steps = stmt.block
      ? parser
          .statements(stmt.block.start, stmt.block.end)
          .filter(
            (entry) =>
              KNOWN_STEPS.has(entry.name.split('.')[0]) ||
              WRAPPER_STEPS.has(entry.name),
          )
          .map((entry) => summarizeStep(entry, parser, depth + 1))
      : [];
    return { kind: 'script', name, inner: steps };
  }
  if (name.startsWith('docker.') || name === 'docker') {
    return {
      kind: 'wrapper',
      name: 'docker',
      detail: spokenSafe(firstString(stmt.args), 60),
      inner: inner(),
    };
  }
  if (WRAPPER_STEPS.has(name)) {
    const step: JenkinsStep = { kind: 'wrapper', name, inner: inner() };
    if (name === 'dir' || name === 'node' || name === 'ws') {
      step.detail = spokenSafe(firstString(stmt.args), 60);
    }
    if (name === 'withEnv') {
      step.variables = stmt.args
        .filter((token) => token.kind === 'string')
        .map((token) => token.value.split('=')[0].trim())
        .filter(Boolean);
    }
    if (name === 'sshagent') {
      step.credentialIds = stmt.args
        .filter((token) => token.kind === 'string')
        .map((token) => token.value);
    }
    return step;
  }
  if (KNOWN_STEPS.has(name)) {
    return {
      kind: 'known',
      name,
      detail:
        name === 'writeFile' || name === 'readFile'
          ? spokenSafe(namedLiteral(stmt.args, 'file'), 60)
          : undefined,
      inner: stmt.block ? inner() : undefined,
    };
  }
  return {
    kind: 'unknown',
    name,
    inner: stmt.block ? inner() : undefined,
  };
}

function summarizeSteps(
  stmts: Stmt[],
  parser: Parser,
  depth: number,
): JenkinsStep[] {
  return stmts
    .filter((stmt) => !stmt.assign && !stmt.annotation)
    .map((stmt) => summarizeStep(stmt, parser, depth));
}

// ---------------------------------------------------------------------
// Stage parsing, declarative and scripted.
// ---------------------------------------------------------------------

function emptyStage(name: string): JenkinsStage {
  return {
    name,
    parallelBranches: [],
    nestedStages: [],
    matrixAxes: [],
    whenFacts: [],
    hasWhen: false,
    environmentNames: [],
    postConditions: [],
    steps: [],
    failFast: false,
  };
}

function stageName(stmt: Stmt): string {
  return spokenSafe(firstString(stmt.args), 60) ?? 'unnamed stage';
}

function parseDeclarativeStage(
  stmt: Stmt,
  parser: Parser,
  allStages: JenkinsStage[],
): JenkinsStage {
  const stage = emptyStage(stageName(stmt));
  allStages.push(stage);
  if (!stmt.block) {
    return stage;
  }
  for (const entry of parser.statements(stmt.block.start, stmt.block.end)) {
    if (entry.name === 'steps' && entry.block) {
      stage.steps = summarizeSteps(
        parser.statements(entry.block.start, entry.block.end),
        parser,
        0,
      );
    } else if (entry.name === 'parallel' && entry.block) {
      for (const branch of parser.statements(
        entry.block.start,
        entry.block.end,
      )) {
        if (branch.name === 'stage') {
          const parsed = parseDeclarativeStage(branch, parser, allStages);
          stage.parallelBranches.push(parsed.name);
        } else if (branch.name === 'failFast') {
          stage.failFast = true;
        }
      }
    } else if (entry.name === 'stages' && entry.block) {
      for (const nested of parser.statements(
        entry.block.start,
        entry.block.end,
      )) {
        if (nested.name === 'stage') {
          const parsed = parseDeclarativeStage(nested, parser, allStages);
          stage.nestedStages.push(parsed.name);
        }
      }
    } else if (entry.name === 'matrix' && entry.block) {
      for (const part of parser.statements(
        entry.block.start,
        entry.block.end,
      )) {
        if (part.name === 'axes' && part.block) {
          for (const axis of parser.statements(
            part.block.start,
            part.block.end,
          )) {
            if (axis.name === 'axis' && axis.block) {
              const nameStmt = parser
                .statements(axis.block.start, axis.block.end)
                .find((child) => child.name === 'name');
              const axisName = nameStmt
                ? firstString(nameStmt.args)
                : undefined;
              if (axisName) {
                stage.matrixAxes.push(axisName);
              }
            }
          }
        } else if (part.name === 'stages' && part.block) {
          for (const nested of parser.statements(
            part.block.start,
            part.block.end,
          )) {
            if (nested.name === 'stage') {
              const parsed = parseDeclarativeStage(nested, parser, allStages);
              stage.nestedStages.push(parsed.name);
            }
          }
        }
      }
    } else if (entry.name === 'when') {
      stage.hasWhen = true;
      stage.whenFacts = parseWhen(entry, parser);
    } else if (entry.name === 'agent') {
      stage.agent = parseAgent(entry, parser);
    } else if (entry.name === 'environment') {
      stage.environmentNames = parseEnvironment(entry, parser).names;
    } else if (entry.name === 'post') {
      stage.postConditions = parsePost(entry, parser);
    } else if (entry.name === 'failFast') {
      stage.failFast = true;
    }
  }
  return stage;
}

/** Branch names of a scripted parallel a: { … }, b: { … }. */
function scriptedParallelBranches(stmt: Stmt): string[] {
  const branches: string[] = [];
  for (let k = 0; k + 2 < stmt.args.length; k++) {
    if (
      stmt.args[k].kind === 'ident' &&
      stmt.args[k + 1].value === ':' &&
      stmt.args[k + 2].value === '{'
    ) {
      branches.push(stmt.args[k].value);
    }
  }
  return branches;
}

function parseScriptedStage(
  stmt: Stmt,
  parser: Parser,
  stepsFrom: Stmt[],
): JenkinsStage {
  const stage = emptyStage(stageName(stmt));
  const body = stmt.block
    ? parser.statements(stmt.block.start, stmt.block.end)
    : stepsFrom;
  const stepStmts: Stmt[] = [];
  for (const entry of body) {
    if (entry.name === 'parallel') {
      stage.parallelBranches.push(...scriptedParallelBranches(entry));
      stepStmts.push(entry);
    } else if (entry.name === 'when') {
      stage.hasWhen = true;
      stage.whenFacts = parseWhen(entry, parser);
    } else if (entry.name === 'environment') {
      stage.environmentNames = parseEnvironment(entry, parser).names;
    } else if (entry.name === 'post') {
      stage.postConditions = parsePost(entry, parser);
    } else if (entry.name !== 'stage') {
      stepStmts.push(entry);
    }
  }
  stage.steps = summarizeSteps(stepStmts, parser, 0);
  return stage;
}

/** Every stage('…') { … } call in the file, in order. */
function collectScriptedStages(
  tokens: JenkinsToken[],
  parser: Parser,
): JenkinsStage[] {
  const stages = parser
    .stageCalls(0, tokens.length)
    .map((stmt) => parseScriptedStage(stmt, parser, []));
  if (stages.length > 0) {
    return stages;
  }
  // Classic scripted markers: stage 'Build' with the steps
  // following it inside the node block, until the next marker.
  const top = parser.statements(0, tokens.length);
  for (const entry of top) {
    if (entry.name !== 'node' || !entry.block) {
      continue;
    }
    let current: { stmt: Stmt; steps: Stmt[] } | undefined;
    for (const child of parser.statements(entry.block.start, entry.block.end)) {
      if (child.name === 'stage' && !child.block) {
        if (current) {
          stages.push(parseScriptedStage(current.stmt, parser, current.steps));
        }
        current = { stmt: child, steps: [] };
      } else if (current) {
        current.steps.push(child);
      }
    }
    if (current) {
      stages.push(parseScriptedStage(current.stmt, parser, current.steps));
    }
  }
  return stages;
}

function libraryLabel(raw: string): string {
  const at = raw.lastIndexOf('@');
  if (at > 0 && at < raw.length - 1) {
    return `${raw.slice(0, at)} version ${raw.slice(at + 1)}`;
  }
  return raw;
}

export function parseJenkinsfile(text: string): JenkinsInfo {
  const { tokens, malformed } = scanJenkins(text);
  const parser = new Parser(tokens);
  const info: JenkinsInfo = {
    kind: 'unknown',
    libraries: [],
    stages: [],
    allStages: [],
    environmentNames: [],
    credentialBoundNames: [],
    parameters: [],
    triggers: [],
    tools: [],
    options: [],
    postConditions: [],
    hasProperties: false,
    malformed,
  };

  const top = parser.statements(0, tokens.length);
  for (const entry of top) {
    if (entry.annotation && entry.name === 'Library') {
      const written =
        namedLiteral(entry.args, 'value') !== undefined
          ? [namedLiteral(entry.args, 'value') as string]
          : entry.args
              .filter((token) => token.kind === 'string')
              .map((token) => token.value);
      for (const raw of written) {
        const label = libraryLabel(raw);
        if (!info.libraries.includes(label)) {
          info.libraries.push(label);
        }
      }
    } else if (entry.name === 'library' && !entry.block) {
      const raw =
        namedLiteral(entry.args, 'identifier') ?? firstString(entry.args);
      if (raw) {
        const label = libraryLabel(raw);
        if (!info.libraries.includes(label)) {
          info.libraries.push(label);
        }
      }
    } else if (entry.name === 'properties') {
      info.hasProperties = true;
    }
  }

  const pipeline = top.find(
    (entry) => entry.name === 'pipeline' && entry.block,
  );
  if (pipeline?.block) {
    info.kind = 'declarative';
    for (const entry of parser.statements(
      pipeline.block.start,
      pipeline.block.end,
    )) {
      if (entry.name === 'agent') {
        info.agent = parseAgent(entry, parser);
      } else if (entry.name === 'environment') {
        const parsed = parseEnvironment(entry, parser);
        info.environmentNames = parsed.names;
        info.credentialBoundNames = parsed.credentialBound;
      } else if (entry.name === 'parameters') {
        info.parameters = parseParameters(entry, parser);
      } else if (entry.name === 'triggers') {
        info.triggers = parseTriggers(entry, parser);
      } else if (entry.name === 'tools') {
        info.tools = parseTools(entry, parser);
      } else if (entry.name === 'options') {
        info.options = parseOptions(entry, parser);
      } else if (entry.name === 'post') {
        info.postConditions = parsePost(entry, parser);
      } else if (entry.name === 'stages' && entry.block) {
        for (const stageStmt of parser.statements(
          entry.block.start,
          entry.block.end,
        )) {
          if (stageStmt.name === 'stage') {
            info.stages.push(
              parseDeclarativeStage(stageStmt, parser, info.allStages),
            );
          }
        }
      }
    }
    return info;
  }

  const node = top.find((entry) => entry.name === 'node');
  const stages = collectScriptedStages(tokens, parser);
  if (node || stages.length > 0) {
    info.kind = 'scripted';
    info.stages = stages;
    info.allStages = stages;
    if (node) {
      const label = spokenSafe(firstString(node.args), 60);
      info.agent = label
        ? { kind: 'label', detail: label }
        : { kind: 'any' };
      if (
        node.block &&
        parser
          .statements(node.block.start, node.block.end)
          .some((entry) => entry.name === 'properties')
      ) {
        info.hasProperties = true;
      }
    }
  }
  return info;
}

// ---------------------------------------------------------------------
// Spoken formats, English and Hindi. Names, labels, images and
// paths stay as written; the sentence around them is Hindi
// when the ask was Hindi.
// ---------------------------------------------------------------------

function readOnlyTail(language: JenkinsLanguage): string {
  return language === 'hi'
    ? 'मैंने Jenkins नहीं चलाया; यह सिर्फ़ पढ़ना है, offline।'
    : 'I did not run Jenkins; this is read-only and offline.';
}

function malformedWarning(
  malformed: number[],
  language: JenkinsLanguage,
): string | undefined {
  if (malformed.length === 0) {
    return undefined;
  }
  const lines = [...new Set(malformed)].slice(0, 4).join(', ');
  return language === 'hi'
    ? `चेतावनी: braces या strings संतुलित नहीं लगते (लाइन ${lines}), इसलिए यह जानकारी अधूरी हो सकती है।`
    : `Warning: the braces or strings look unbalanced (line ${lines}), so this reading may be incomplete.`;
}

function agentSpoken(
  agent: JenkinsAgent,
  language: JenkinsLanguage,
): string {
  const hi = language === 'hi';
  switch (agent.kind) {
    case 'any':
      return hi ? 'कोई भी agent (any)' : 'any agent';
    case 'none':
      return hi ? 'कोई agent नहीं (none)' : 'no agent (none)';
    case 'label':
      return agent.detail ? `label ${agent.detail}` : 'a label';
    case 'docker':
      return agent.detail
        ? `docker image ${agent.detail}`
        : hi
          ? 'docker agent'
          : 'a docker agent';
    case 'dockerfile':
      return hi ? 'dockerfile agent' : 'a dockerfile agent';
    case 'kubernetes':
      return hi ? 'kubernetes agent' : 'a kubernetes agent';
    case 'node':
      return agent.detail
        ? `node label ${agent.detail}`
        : hi
          ? 'node agent'
          : 'a node agent';
    default:
      return agent.detail ?? (hi ? 'agent' : 'an agent');
  }
}

function stageLabel(stage: JenkinsStage, language: JenkinsLanguage): string {
  const notes: string[] = [];
  if (stage.parallelBranches.length > 0) {
    notes.push(
      language === 'hi'
        ? `${stage.parallelBranches.length} parallel branches`
        : `${stage.parallelBranches.length} parallel ${stage.parallelBranches.length === 1 ? 'branch' : 'branches'}`,
    );
  }
  if (stage.nestedStages.length > 0) {
    notes.push(
      language === 'hi'
        ? `${stage.nestedStages.length} nested stages`
        : `${stage.nestedStages.length} nested ${stage.nestedStages.length === 1 ? 'stage' : 'stages'}`,
    );
  }
  if (stage.matrixAxes.length > 0) {
    notes.push(`matrix: ${stage.matrixAxes.join(', ')}`);
  }
  return notes.length > 0 ? `${stage.name} (${notes.join('; ')})` : stage.name;
}

function parameterSpoken(
  parameter: JenkinsParameter,
  language: JenkinsLanguage,
): string {
  const hi = language === 'hi';
  const type =
    parameter.type === 'booleanParam'
      ? 'boolean'
      : spokenName(parameter.type);
  const notes: string[] = [type];
  if (parameter.type === 'password') {
    notes.push(hi ? 'default कभी नहीं पढ़ा जाता' : 'default never read');
  } else if (parameter.defaultValue !== undefined) {
    notes.push(`default ${parameter.defaultValue}`);
  }
  if (parameter.choices && parameter.choices.length > 0) {
    notes.push(
      `${hi ? 'choices' : 'choices'}: ${cappedList(parameter.choices, 6, language)}`,
    );
  }
  return `${parameter.name} (${notes.join(', ')})`;
}

function triggerSpoken(
  trigger: JenkinsTrigger,
  language: JenkinsLanguage,
): string {
  const hi = language === 'hi';
  switch (trigger.kind) {
    case 'cron':
      return trigger.detail ? `cron '${trigger.detail}'` : 'cron';
    case 'pollSCM':
      return trigger.detail
        ? `${hi ? 'poll SCM' : 'poll SCM'} '${trigger.detail}'`
        : 'poll SCM';
    case 'upstream':
      return trigger.detail
        ? `${hi ? 'upstream projects' : 'upstream projects'} ${trigger.detail}`
        : 'upstream';
    case 'githubPush':
      return 'github push';
    default:
      return spokenName(trigger.kind);
  }
}

function introSentences(
  info: JenkinsInfo,
  fileName: string,
  language: JenkinsLanguage,
): string[] {
  const hi = language === 'hi';
  const sentences: string[] = [];
  if (info.kind === 'declarative') {
    sentences.push(
      hi
        ? `यह ${fileName} है, एक declarative Jenkins pipeline।`
        : `This is ${fileName}, a declarative Jenkins pipeline.`,
    );
  } else if (info.kind === 'scripted') {
    sentences.push(
      hi
        ? `यह ${fileName} है, एक scripted Jenkins pipeline (node block, declarative pipeline नहीं)।`
        : `This is ${fileName}, a scripted Jenkins pipeline (a node block, not a declarative pipeline).`,
    );
  } else {
    sentences.push(
      hi
        ? `यह ${fileName} है, लेकिन इसमें न declarative pipeline block दिखा, न scripted node या stage, इसलिए यह Jenkins pipeline नहीं लगता।`
        : `This is ${fileName}, but I can see no declarative pipeline block and no scripted node or stage, so it does not look like a Jenkins pipeline.`,
    );
  }
  const warning = malformedWarning(info.malformed, language);
  if (warning) {
    sentences.push(warning);
  }
  if (info.libraries.length > 0) {
    sentences.push(
      hi
        ? `Shared libraries: ${cappedList(info.libraries, JENKINS_NAME_CAP, language)}।`
        : `Shared libraries: ${cappedList(info.libraries, JENKINS_NAME_CAP, language)}.`,
    );
  }
  return sentences;
}

export function formatJenkinsExplain(
  text: string,
  language: JenkinsLanguage = 'en',
  fileName = 'Jenkinsfile',
): string {
  const hi = language === 'hi';
  const info = parseJenkinsfile(text);
  const sentences = introSentences(info, fileName, language);
  if (info.kind === 'unknown') {
    sentences.push(readOnlyTail(language));
    return sentences.join(' ');
  }

  sentences.push(
    info.agent
      ? hi
        ? `Agent: ${agentSpoken(info.agent, language)}।`
        : `The agent is ${agentSpoken(info.agent, language)}.`
      : hi
        ? 'कोई top-level agent नहीं लिखा है।'
        : 'No top-level agent is written.',
  );

  if (info.stages.length > 0) {
    sentences.push(
      hi
        ? `इसमें ${info.stages.length} stages हैं, इस क्रम में: ${cappedList(info.stages.map((stage) => stageLabel(stage, language)), JENKINS_STAGE_CAP, language)}।`
        : `It has ${info.stages.length} ${info.stages.length === 1 ? 'stage' : 'stages'}, in order: ${cappedList(info.stages.map((stage) => stageLabel(stage, language)), JENKINS_STAGE_CAP, language)}.`,
    );
  } else {
    sentences.push(
      hi
        ? 'इसमें कोई stages नहीं दिखे।'
        : 'I can see no stages in it.',
    );
  }

  if (info.environmentNames.length > 0) {
    sentences.push(
      hi
        ? `Environment variables, सिर्फ़ नाम: ${cappedList(info.environmentNames, JENKINS_NAME_CAP, language)}। मैं environment values कभी नहीं पढ़ता।`
        : `Environment variables, names only: ${cappedList(info.environmentNames, JENKINS_NAME_CAP, language)}. I never read environment values.`,
    );
    if (info.credentialBoundNames.length > 0) {
      sentences.push(
        hi
          ? `Credential store से bound: ${cappedList(info.credentialBoundNames, JENKINS_NAME_CAP, language)}।`
          : `Of those, ${cappedList(info.credentialBoundNames, JENKINS_NAME_CAP, language)} ${info.credentialBoundNames.length === 1 ? 'is' : 'are'} bound from the credential store.`,
      );
    }
  }

  if (info.parameters.length > 0) {
    sentences.push(
      hi
        ? `Parameters: ${cappedList(info.parameters.map((parameter) => parameterSpoken(parameter, language)), JENKINS_NAME_CAP, language)}।`
        : `Parameters: ${cappedList(info.parameters.map((parameter) => parameterSpoken(parameter, language)), JENKINS_NAME_CAP, language)}.`,
    );
  }

  if (info.triggers.length > 0) {
    sentences.push(
      hi
        ? `Triggers: ${cappedList(info.triggers.map((trigger) => triggerSpoken(trigger, language)), JENKINS_NAME_CAP, language)}।`
        : `Triggers: ${cappedList(info.triggers.map((trigger) => triggerSpoken(trigger, language)), JENKINS_NAME_CAP, language)}.`,
    );
  } else if (info.kind === 'declarative') {
    sentences.push(
      hi ? 'कोई triggers नहीं लिखे हैं।' : 'No triggers are written.',
    );
  }

  if (info.tools.length > 0) {
    sentences.push(
      hi
        ? `Tools: ${cappedList(info.tools.map((tool) => (tool.installation ? `${tool.type} ${tool.installation}` : tool.type)), JENKINS_NAME_CAP, language)}।`
        : `Tools: ${cappedList(info.tools.map((tool) => (tool.installation ? `${tool.type} ${tool.installation}` : tool.type)), JENKINS_NAME_CAP, language)}.`,
    );
  }

  if (info.options.length > 0) {
    sentences.push(
      hi
        ? `Options: ${cappedList(info.options, JENKINS_NAME_CAP, language)}।`
        : `Options: ${cappedList(info.options, JENKINS_NAME_CAP, language)}.`,
    );
  }

  if (info.postConditions.length > 0) {
    sentences.push(
      hi
        ? `Post conditions: ${joinSpoken(info.postConditions, language)}।`
        : `Post conditions: ${joinSpoken(info.postConditions, language)}.`,
    );
  } else if (info.kind === 'declarative') {
    sentences.push(
      hi ? 'कोई post block नहीं लिखा है।' : 'No post block is written.',
    );
  }

  if (info.hasProperties) {
    sentences.push(
      hi
        ? 'Build properties code में properties(...) से set हैं; parameters और triggers वहाँ से नहीं पढ़े गए।'
        : 'Build properties are set in code with properties(...); parameters and triggers there are not read.',
    );
  }

  sentences.push(readOnlyTail(language));
  return sentences.join(' ');
}

export function formatJenkinsStages(
  text: string,
  language: JenkinsLanguage = 'en',
  fileName = 'Jenkinsfile',
): string {
  const hi = language === 'hi';
  const info = parseJenkinsfile(text);
  const sentences = introSentences(info, fileName, language);
  if (info.kind === 'unknown' || info.stages.length === 0) {
    if (info.kind !== 'unknown') {
      sentences.push(
        hi ? 'इसमें कोई stages नहीं दिखे।' : 'I can see no stages in it.',
      );
    }
    sentences.push(readOnlyTail(language));
    return sentences.join(' ');
  }

  sentences.push(
    hi
      ? `इस Jenkins pipeline में ${info.stages.length} stages हैं, इस क्रम में।`
      : `This Jenkins pipeline has ${info.stages.length} ${info.stages.length === 1 ? 'stage' : 'stages'}, in order.`,
  );
  const spoken = info.stages.slice(0, JENKINS_STAGE_CAP);
  spoken.forEach((stage, index) => {
    const parts: string[] = [
      hi ? `Stage ${index + 1}, ${stage.name}` : `Stage ${index + 1}, ${stage.name}`,
    ];
    if (stage.hasWhen) {
      parts.push(
        stage.whenFacts.length > 0
          ? hi
            ? `सिर्फ़ तब चलता है जब: ${cappedList(stage.whenFacts, 6, language)}`
            : `runs only when: ${cappedList(stage.whenFacts, 6, language)}`
          : hi
            ? 'इसमें when condition है'
            : 'has a when condition',
      );
    }
    if (stage.parallelBranches.length > 0) {
      parts.push(
        hi
          ? `${stage.parallelBranches.length} parallel branches: ${cappedList(stage.parallelBranches, JENKINS_NAME_CAP, language)}`
          : `${stage.parallelBranches.length} parallel ${stage.parallelBranches.length === 1 ? 'branch' : 'branches'}: ${cappedList(stage.parallelBranches, JENKINS_NAME_CAP, language)}`,
      );
    }
    if (stage.nestedStages.length > 0) {
      parts.push(
        hi
          ? `nested stages: ${cappedList(stage.nestedStages, JENKINS_NAME_CAP, language)}`
          : `nested stages: ${cappedList(stage.nestedStages, JENKINS_NAME_CAP, language)}`,
      );
    }
    if (stage.matrixAxes.length > 0) {
      parts.push(`matrix axes: ${stage.matrixAxes.join(', ')}`);
    }
    if (stage.agent) {
      parts.push(
        hi
          ? `agent ${agentSpoken(stage.agent, language)}`
          : `agent ${agentSpoken(stage.agent, language)}`,
      );
    }
    if (stage.failFast) {
      parts.push(hi ? 'fail fast चालू है' : 'fail fast is on');
    }
    sentences.push(`${parts.join('; ')}${hi ? '।' : '.'}`);
  });
  if (info.stages.length > spoken.length) {
    const rest = info.stages.length - spoken.length;
    sentences.push(
      hi
        ? `और बाकी ${rest} stages नहीं बताए गए।`
        : `And ${rest} more ${rest === 1 ? 'stage is' : 'stages are'} not listed.`,
    );
  }
  sentences.push(readOnlyTail(language));
  return sentences.join(' ');
}

const KNOWN_STEP_SPOKEN: Record<string, { en: string; hi: string }> = {
  cleanWs: { en: 'cleans the workspace', hi: 'workspace साफ़ करता है' },
  deleteDir: { en: 'deletes the directory', hi: 'directory हटाता है' },
  pwd: { en: 'prints the working directory', hi: 'working directory बताता है' },
  sleep: { en: 'sleeps', hi: 'रुकता है (sleep)' },
  milestone: { en: 'a milestone', hi: 'milestone' },
  fingerprint: { en: 'fingerprints files', hi: 'files fingerprint करता है' },
  publishHTML: { en: 'publishes an HTML report', hi: 'HTML report publish करता है' },
  jacoco: { en: 'publishes JaCoCo coverage', hi: 'JaCoCo coverage publish करता है' },
  recordIssues: { en: 'records issues', hi: 'issues record करता है' },
  waitUntil: {
    en: 'waits until a condition holds',
    hi: 'condition पूरी होने तक रुकता है',
  },
  parallel: { en: 'runs parallel branches', hi: 'parallel branches चलाता है' },
};

function innerSpoken(
  step: JenkinsStep,
  language: JenkinsLanguage,
): string {
  if (!step.inner || step.inner.length === 0) {
    return '';
  }
  const described = step.inner
    .slice(0, 4)
    .map((child) => describeStep(child, language));
  const rest = step.inner.length - described.length;
  const tail =
    rest > 0
      ? language === 'hi'
        ? `; और बाकी ${rest} steps`
        : `; and ${rest} more ${rest === 1 ? 'step' : 'steps'}`
      : '';
  return `: ${described.join('; ')}${tail}`;
}

/** One step summarized; full scripts and arguments never spoken. */
function describeStep(step: JenkinsStep, language: JenkinsLanguage): string {
  const hi = language === 'hi';
  switch (step.kind) {
    case 'shell': {
      const kind =
        step.name === 'bat'
          ? hi
            ? 'Windows batch step'
            : 'a Windows batch step'
          : step.name === 'powershell' || step.name === 'pwsh'
            ? hi
              ? 'PowerShell step'
              : 'a PowerShell step'
            : hi
              ? 'shell step'
              : 'a shell step';
      const body =
        step.commands && step.commands > 0
          ? hi
            ? `${kind}, ${step.commands} commands, शुरुआत: ${cappedList(step.programs ?? [], 6, language)}`
            : `${kind} with ${step.commands} ${step.commands === 1 ? 'command' : 'commands'}, starting with: ${cappedList(step.programs ?? [], 6, language)}`
          : hi
            ? `${kind}, कोई command नहीं दिखा`
            : `${kind} with no commands I can see`;
      return step.detail ? `'${step.detail}' (${body})` : body;
    }
    case 'echo':
      return step.detail
        ? `echo '${step.detail}'`
        : hi
          ? 'echo step'
          : 'an echo step';
    case 'junit':
      return step.detail
        ? hi
          ? `JUnit results publish करता है: '${step.detail}'`
          : `publishes JUnit results from '${step.detail}'`
        : hi
          ? 'JUnit results publish करता है'
          : 'publishes JUnit results';
    case 'archive':
      return step.detail
        ? hi
          ? `artifacts archive करता है: '${step.detail}'`
          : `archives artifacts '${step.detail}'`
        : hi
          ? 'artifacts archive करता है'
          : 'archives artifacts';
    case 'stash':
      return step.detail
        ? hi
          ? `stash '${step.detail}'`
          : `stashes '${step.detail}'`
        : hi
          ? 'stash step'
          : 'a stash step';
    case 'unstash':
      return step.detail
        ? hi
          ? `stash '${step.detail}' वापस लाता है`
          : `restores stash '${step.detail}'`
        : hi
          ? 'unstash step'
          : 'an unstash step';
    case 'credentials': {
      const notes: string[] = [];
      if (step.variables && step.variables.length > 0) {
        notes.push(
          `${hi ? 'variables' : 'variables'}: ${cappedList(step.variables, JENKINS_NAME_CAP, language)}`,
        );
      }
      if (step.credentialIds && step.credentialIds.length > 0) {
        notes.push(
          `${hi ? 'credential IDs' : 'credential IDs'}: ${cappedList(step.credentialIds, JENKINS_NAME_CAP, language)}`,
        );
      }
      const head = hi
        ? `credentials binding${notes.length > 0 ? ` (${notes.join('; ')})` : ''}`
        : `a credentials binding${notes.length > 0 ? ` (${notes.join('; ')})` : ''}`;
      return `${head}${innerSpoken(step, language)}`;
    }
    case 'checkout':
      return step.detail === 'scm'
        ? hi
          ? 'pipeline का अपना source code checkout करता है (checkout scm)'
          : "checks out the pipeline's own source code (checkout scm)"
        : hi
          ? `source code checkout करता है${step.detail ? ` (${step.detail})` : ''}`
          : `checks out source code${step.detail ? ` (${step.detail})` : ''}`;
    case 'git':
      return hi
        ? `git repository clone करता है${step.detail ? ` (${step.detail})` : ''}`
        : `clones a git repository${step.detail ? ` (${step.detail})` : ''}`;
    case 'input':
      return step.detail
        ? hi
          ? `input का इंतज़ार करता है: '${step.detail}'`
          : `waits for input: '${step.detail}'`
        : hi
          ? 'input का इंतज़ार करता है'
          : 'waits for input';
    case 'message':
      if (step.name === 'error') {
        return step.detail
          ? hi
            ? `error से fail करता है: '${step.detail}'`
            : `fails with an error: '${step.detail}'`
          : hi
            ? 'error से fail करता है'
            : 'fails with an error';
      }
      return step.detail
        ? hi
          ? `build को unstable करता है: '${step.detail}'`
          : `marks the build unstable: '${step.detail}'`
        : hi
          ? 'build को unstable करता है'
          : 'marks the build unstable';
    case 'library':
      return step.detail
        ? hi
          ? `shared library ${libraryLabel(step.detail)} load करता है`
          : `loads shared library ${libraryLabel(step.detail)}`
        : hi
          ? 'shared library load करता है'
          : 'loads a shared library';
    case 'script': {
      if (!step.inner || step.inner.length === 0) {
        return hi
          ? 'script block (Groovy code, नहीं पढ़ा गया)'
          : 'a script block (Groovy code, not read)';
      }
      const counts = new Map<string, number>();
      for (const child of step.inner) {
        const label =
          child.kind === 'shell'
            ? hi
              ? 'shell steps'
              : 'shell steps'
            : child.kind === 'echo'
              ? 'echo'
              : spokenName(child.name);
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
      const parts = [...counts.entries()].map(
        ([label, count]) => `${count} ${label}`,
      );
      return hi
        ? `script block, जिसमें ${joinSpoken(parts, language)} हैं`
        : `a script block holding ${joinSpoken(parts, language)}`;
    }
    case 'wrapper': {
      let head: string;
      if (step.name === 'dir') {
        head = step.detail
          ? hi
            ? `directory '${step.detail}' में`
            : `in directory '${step.detail}'`
          : hi
            ? 'एक directory में'
            : 'in a directory';
      } else if (step.name === 'docker') {
        head = step.detail
          ? hi
            ? `docker image '${step.detail}' में`
            : `in docker image '${step.detail}'`
          : hi
            ? 'docker में'
            : 'in docker';
      } else if (step.name === 'node') {
        head = step.detail
          ? hi
            ? `agent label ${step.detail} पर`
            : `on an agent with label ${step.detail}`
          : hi
            ? 'एक agent पर'
            : 'on an agent';
      } else if (step.name === 'withEnv') {
        head =
          step.variables && step.variables.length > 0
            ? hi
              ? `environment variables ${cappedList(step.variables, JENKINS_NAME_CAP, language)} के साथ`
              : `with environment variables ${cappedList(step.variables, JENKINS_NAME_CAP, language)} set`
            : hi
              ? 'environment variables के साथ'
              : 'with environment variables set';
      } else if (step.name === 'sshagent') {
        head =
          step.credentialIds && step.credentialIds.length > 0
            ? hi
              ? `ssh credentials के साथ (IDs: ${cappedList(step.credentialIds, JENKINS_NAME_CAP, language)})`
              : `with ssh credentials (IDs: ${cappedList(step.credentialIds, JENKINS_NAME_CAP, language)})`
            : hi
              ? 'ssh credentials के साथ'
              : 'with ssh credentials';
      } else if (step.name === 'timeout') {
        head = hi ? 'timeout के साथ' : 'with a timeout';
      } else if (step.name === 'retry') {
        head = hi ? 'retry के साथ' : 'with retries';
      } else {
        head = hi
          ? `${spokenName(step.name)} block`
          : `a ${spokenName(step.name)} block`;
      }
      return `${head}${innerSpoken(step, language)}`;
    }
    case 'known': {
      const known = KNOWN_STEP_SPOKEN[step.name];
      const head = known
        ? hi
          ? known.hi
          : known.en
        : hi
          ? `${spokenName(step.name)} step`
          : `a ${spokenName(step.name)} step`;
      const detail = step.detail ? ` '${step.detail}'` : '';
      return `${head}${detail}${innerSpoken(step, language)}`;
    }
    default: {
      const head = hi
        ? `${spokenName(step.name)} step`
        : `a ${spokenName(step.name)} step`;
      return `${head}${innerSpoken(step, language)}`;
    }
  }
}

function normalizeStageName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function formatJenkinsStage(
  text: string,
  wanted: string,
  language: JenkinsLanguage = 'en',
  fileName = 'Jenkinsfile',
): string {
  const hi = language === 'hi';
  const info = parseJenkinsfile(text);
  const sentences = introSentences(info, fileName, language);
  if (info.kind === 'unknown') {
    sentences.push(readOnlyTail(language));
    return sentences.join(' ');
  }

  const exact = info.allStages.filter(
    (stage) => stage.name.toLowerCase() === wanted.trim().toLowerCase(),
  );
  const matches =
    exact.length > 0
      ? exact
      : info.allStages.filter(
          (stage) =>
            normalizeStageName(stage.name) === normalizeStageName(wanted),
        );
  const stage = matches[0];
  if (!stage) {
    sentences.push(
      hi
        ? `${fileName} में ${wanted} नाम का कोई stage नहीं मिला। Stages हैं: ${cappedList(info.allStages.map((entry) => entry.name), JENKINS_STAGE_CAP, language)}।`
        : `I could not find a stage called ${wanted} in ${fileName}. The stages are: ${cappedList(info.allStages.map((entry) => entry.name), JENKINS_STAGE_CAP, language)}.`,
    );
    sentences.push(readOnlyTail(language));
    return sentences.join(' ');
  }

  sentences.push(
    hi
      ? `${fileName} में stage ${stage.name}।`
      : `Stage ${stage.name} in ${fileName}.`,
  );
  if (stage.hasWhen) {
    sentences.push(
      stage.whenFacts.length > 0
        ? hi
          ? `यह सिर्फ़ तब चलता है जब: ${cappedList(stage.whenFacts, 6, language)}।`
          : `It runs only when: ${cappedList(stage.whenFacts, 6, language)}.`
        : hi
          ? 'इसमें when condition है; condition खुद नहीं पढ़ी गई।'
          : 'It has a when condition; the condition itself is not read.',
    );
  }
  if (stage.agent) {
    sentences.push(
      hi
        ? `इसका agent ${agentSpoken(stage.agent, language)} है।`
        : `Its agent is ${agentSpoken(stage.agent, language)}.`,
    );
  }
  if (stage.environmentNames.length > 0) {
    sentences.push(
      hi
        ? `Stage के environment variables, सिर्फ़ नाम: ${cappedList(stage.environmentNames, JENKINS_NAME_CAP, language)}।`
        : `Stage environment variables, names only: ${cappedList(stage.environmentNames, JENKINS_NAME_CAP, language)}.`,
    );
  }
  if (stage.parallelBranches.length > 0) {
    sentences.push(
      hi
        ? `यह ${stage.parallelBranches.length} parallel branches चलाता है: ${cappedList(stage.parallelBranches, JENKINS_NAME_CAP, language)}${stage.failFast ? ', fail fast चालू है' : ''}। किसी branch के बारे में नाम से पूछिए।`
        : `It runs ${stage.parallelBranches.length} parallel ${stage.parallelBranches.length === 1 ? 'branch' : 'branches'}: ${cappedList(stage.parallelBranches, JENKINS_NAME_CAP, language)}${stage.failFast ? ', with fail fast on' : ''}. Ask about a branch by name.`,
    );
  }
  if (stage.nestedStages.length > 0) {
    sentences.push(
      hi
        ? `इसमें nested stages हैं: ${cappedList(stage.nestedStages, JENKINS_NAME_CAP, language)}${stage.matrixAxes.length > 0 ? `, matrix axes: ${stage.matrixAxes.join(', ')}` : ''}।`
        : `It holds nested stages: ${cappedList(stage.nestedStages, JENKINS_NAME_CAP, language)}${stage.matrixAxes.length > 0 ? `, matrix axes: ${stage.matrixAxes.join(', ')}` : ''}.`,
    );
  }
  if (stage.steps.length > 0) {
    const described = stage.steps
      .slice(0, JENKINS_STEP_CAP)
      .map((step) => describeStep(step, language));
    const rest = stage.steps.length - described.length;
    const tail =
      rest > 0
        ? hi
          ? `; और बाकी ${rest} steps`
          : `; and ${rest} more ${rest === 1 ? 'step' : 'steps'}`
        : '';
    sentences.push(
      hi
        ? `इसमें ${stage.steps.length} steps हैं: ${described.join('; ')}${tail}।`
        : `It has ${stage.steps.length} ${stage.steps.length === 1 ? 'step' : 'steps'}: ${described.join('; ')}${tail}.`,
    );
  } else if (
    stage.parallelBranches.length === 0 &&
    stage.nestedStages.length === 0
  ) {
    sentences.push(
      hi ? 'इसमें कोई steps नहीं दिखे।' : 'I can see no steps in it.',
    );
  }
  if (stage.postConditions.length > 0) {
    sentences.push(
      hi
        ? `Stage के बाद post conditions: ${joinSpoken(stage.postConditions, language)}।`
        : `After the stage, post conditions: ${joinSpoken(stage.postConditions, language)}.`,
    );
  }
  sentences.push(
    hi
      ? 'पूरी shell scripts मैं कभी नहीं पढ़ता।'
      : 'I never read full shell scripts aloud.',
  );
  sentences.push(readOnlyTail(language));
  return sentences.join(' ');
}

export function formatJenkinsNoFile(
  openName: string | undefined,
  language: JenkinsLanguage = 'en',
): string {
  if (language === 'hi') {
    return openName
      ? `${openName} के पास या workspace root तक कोई Jenkinsfile नहीं मिली, इसलिए Jenkins pipeline नहीं पढ़ सकता। मैंने Jenkins नहीं चलाया।`
      : 'कोई Jenkinsfile नहीं मिली, इसलिए Jenkins pipeline नहीं पढ़ सकता। पहले workspace खोलिए। मैंने Jenkins नहीं चलाया।';
  }
  return openName
    ? `I could not find a Jenkinsfile beside ${openName} or walking up to the workspace root, so I cannot read the Jenkins pipeline. I did not run Jenkins.`
    : 'I could not find a Jenkinsfile, so I cannot read the Jenkins pipeline. Open a workspace first. I did not run Jenkins.';
}

export function formatJenkinsTooLarge(
  fileName: string,
  language: JenkinsLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ा है, इसलिए मैं उसे आधा नहीं पढ़ूँगा। मैंने Jenkins नहीं चलाया।`
    : `${fileName} is over one megabyte, so I will not half-read it. I did not run Jenkins.`;
}
