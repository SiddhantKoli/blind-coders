/**
 * Vagrantfile reader — pure TypeScript, no VS Code dependency.
 * Parses a Vagrantfile (Ruby) statically and speaks its shape:
 * the box and box version, hostname, providers with memory /
 * cpus / gui, networks (forwarded ports guest to host,
 * private/public IPs), synced folders, and provisioners in
 * order — shell provisioners summarized as an inline command
 * count plus the first program, or the script path, never the
 * script itself; ansible provisioners by playbook; docker
 * provisioners by image. Multi-machine `config.vm.define`
 * blocks are named per machine, with the shared outer config
 * spoken once.
 *
 * Read-only by construction: vagrant is never run, no box is
 * downloaded and nothing is evaluated — a variable or
 * expression is spoken as its name (a plain literal assigned
 * earlier in the file is read as written), ENV lookups are
 * named only, and secret-looking values (password / token /
 * secret / api key in provisioner args, env, extra_vars, or
 * ssh.password) are hidden, names only. The scanner respects
 * Ruby strings (single, double with interpolation, heredocs,
 * %w/%i lists), symbols, labels and comments; unbalanced
 * do/end, braces, parentheses or unterminated strings and
 * heredocs are warned about by line, never half-read silently.
 */

export type VagrantLanguage = 'en' | 'hi';

export const VAGRANT_LIST_CAP = 12;
export const VAGRANT_SMALL_CAP = 8;

export function isVagrantFileName(name: string): boolean {
  return name === 'Vagrantfile' || name.toLowerCase() === 'vagrantfile';
}

/** A spoken value: literal text, or an expression named only. */
export interface VagrantValue {
  text: string;
  /** True when the value is code (variable, ENV, interpolation). */
  expression?: boolean;
}

export interface VagrantNetwork {
  type: string;
  guest?: string;
  host?: string;
  guestIp?: string;
  hostIp?: string;
  ip?: string;
  protocol?: string;
  bridge?: string;
  dhcp?: boolean;
  autoCorrect?: boolean;
}

export interface VagrantSyncedFolder {
  source: VagrantValue;
  guest: VagrantValue;
  type?: string;
  disabled?: boolean;
}

export interface VagrantProvider {
  name: string;
  memory?: VagrantValue;
  cpus?: VagrantValue;
  gui?: boolean;
  vmName?: VagrantValue;
  image?: VagrantValue;
  customizeCount: number;
}

export interface VagrantProvisioner {
  type: string;
  name?: string;
  /** "always" / "never" when stated; undefined = default once. */
  run?: string;
  /** Shell: inline script summarized, never spoken in full. */
  inlineCommands?: number;
  inlineFirstProgram?: string;
  inlineUnknown?: boolean;
  path?: VagrantValue;
  playbook?: VagrantValue;
  inventory?: VagrantValue;
  /** Docker provisioner images (pull_images / run image:). */
  images: string[];
  buildPaths: string[];
  recipes: string[];
  /** Env / extra_vars names only; values are never spoken. */
  envNames: string[];
  secretNames: string[];
  argsCount?: number;
  argsSecret?: boolean;
  source?: VagrantValue;
  destination?: VagrantValue;
  privileged?: boolean;
  reboot?: boolean;
  /** Other notable string options, by key. */
  extra: Record<string, string>;
}

export interface VagrantMachine {
  /** Defined machine name; undefined for the shared outer config. */
  name?: string;
  primary?: boolean;
  autostart?: boolean;
  box?: VagrantValue;
  boxVersion?: VagrantValue;
  boxUrlHost?: string;
  hostname?: VagrantValue;
  guest?: VagrantValue;
  communicator?: VagrantValue;
  bootTimeout?: VagrantValue;
  boxCheckUpdate?: boolean;
  postUpMessage?: boolean;
  sshUsername?: VagrantValue;
  sshForwardAgent?: boolean;
  sshPasswordSet?: boolean;
  networks: VagrantNetwork[];
  syncedFolders: VagrantSyncedFolder[];
  providers: VagrantProvider[];
  provisioners: VagrantProvisioner[];
}

export interface VagrantInfo {
  apiVersion?: string;
  hasConfigure: boolean;
  shared: VagrantMachine;
  machines: VagrantMachine[];
  triggers: number;
  malformed: number[];
}

function emptyMachine(name?: string): VagrantMachine {
  return {
    name,
    networks: [],
    syncedFolders: [],
    providers: [],
    provisioners: [],
  };
}

const SECRET_NAME =
  /password|passwd|token|secret|api[_-]?key|private[_-]?key|credential|auth[_-]?key/i;

export function isSecretVagrantName(name: string): boolean {
  return SECRET_NAME.test(name);
}

// ---------------------------------------------------------------------
// Tokenizer: identifiers, constants, strings (single, double,
// heredoc, %w/%i/%q/%Q), symbols, labels, numbers, operators and
// newlines. Comments are dropped; braces and keywords inside
// strings or comments never reach the block tracker.
// ---------------------------------------------------------------------

export interface VagrantToken {
  kind:
    | 'ident'
    | 'const'
    | 'string'
    | 'symbol'
    | 'label'
    | 'number'
    | 'ivar'
    | 'gvar'
    | 'op'
    | 'newline';
  value: string;
  line: number;
  /** String came from a heredoc body. */
  heredoc?: boolean;
  /** Double-quoted string containing #{...} interpolation. */
  interpolated?: boolean;
}

const KEYWORDS = new Set([
  'do', 'end', 'def', 'class', 'module', 'if', 'unless', 'case',
  'begin', 'while', 'until', 'for', 'then', 'else', 'elsif',
  'rescue', 'ensure', 'when', 'return', 'yield', 'self', 'nil',
  'true', 'false', 'and', 'or', 'not', 'in', 'next', 'break',
  'redo', 'retry', 'super', 'alias', 'undef', 'defined',
]);

export function scanVagrant(text: string): {
  tokens: VagrantToken[];
  malformed: number[];
} {
  const tokens: VagrantToken[] = [];
  const malformed: number[] = [];
  let i = 0;
  let line = 1;
  // Heredocs whose bodies start after the current line ends.
  const pendingHeredocs: { marker: string; squiggly: boolean; token: VagrantToken }[] = [];

  const peek = (offset = 0): string => text[i + offset] ?? '';
  const advance = (count = 1): void => {
    for (let n = 0; n < count && i < text.length; n++) {
      if (text[i] === '\n') {
        line += 1;
      }
      i += 1;
    }
  };
  const prev = (): VagrantToken | undefined => tokens.at(-1);
  const atLineStart = (): boolean => {
    let j = i - 1;
    while (j >= 0 && (text[j] === ' ' || text[j] === '\t' || text[j] === '\r')) {
      j -= 1;
    }
    return j < 0 || text[j] === '\n';
  };

  /** Read heredoc bodies queued on the line that just ended. */
  const readHeredocBodies = (): void => {
    while (pendingHeredocs.length > 0) {
      const heredoc = pendingHeredocs.shift()!;
      const body: string[] = [];
      let closed = false;
      while (i < text.length) {
        let end = text.indexOf('\n', i);
        if (end === -1) {
          end = text.length;
        }
        const rawLine = text.slice(i, end);
        const comparable = heredoc.squiggly ? rawLine.trim() : rawLine.trimEnd();
        advance(end - i);
        if (peek() === '\n') {
          advance();
        }
        if (comparable === heredoc.marker) {
          closed = true;
          break;
        }
        body.push(rawLine);
      }
      heredoc.token.value = body.join('\n');
      if (!closed) {
        malformed.push(heredoc.token.line);
      }
    }
  };

  /** Scan a quoted string starting at the quote; returns its value. */
  const scanQuoted = (
    quote: string,
  ): { value: string; interpolated: boolean; closed: boolean } => {
    advance(); // opening quote
    let value = '';
    let interpolated = false;
    while (i < text.length) {
      const ch = peek();
      if (ch === quote) {
        advance();
        return { value, interpolated, closed: true };
      }
      if (ch === '\n' && quote !== '`') {
        // Ruby allows literal newlines in strings; keep scanning
        // but a string running to EOF is malformed.
        value += ch;
        advance();
        continue;
      }
      if (ch === '\\') {
        const next = peek(1);
        if (quote === "'") {
          if (next === '\\' || next === "'") {
            value += next;
            advance(2);
          } else {
            value += ch;
            advance();
          }
          continue;
        }
        const escapes: Record<string, string> = {
          n: '\n', t: '\t', r: '\r', s: ' ', '0': '\0',
        };
        value += escapes[next] ?? next;
        advance(2);
        continue;
      }
      if (quote !== "'" && ch === '#' && peek(1) === '{') {
        interpolated = true;
        // Skip the interpolation, respecting nested braces/strings.
        let depth = 0;
        while (i < text.length) {
          const c = peek();
          if (c === '{') {
            depth += 1;
          } else if (c === '}') {
            depth -= 1;
            advance();
            if (depth === 0) {
              break;
            }
            continue;
          } else if (c === '"' || c === "'") {
            scanQuoted(c);
            continue;
          }
          advance();
        }
        value += '#{}';
        continue;
      }
      value += ch;
      advance();
    }
    return { value, interpolated, closed: false };
  };

  while (i < text.length) {
    const ch = peek();

    if (ch === '\n') {
      advance();
      tokens.push({ kind: 'newline', value: '\n', line: line - 1 });
      if (pendingHeredocs.length > 0) {
        readHeredocBodies();
      }
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      advance();
      continue;
    }
    // =begin / =end block comments, only at line start.
    if (ch === '=' && atLineStart() && text.startsWith('=begin', i) &&
        /[\s]/.test(peek(6) || '\n')) {
      const startLine = line;
      let closed = false;
      while (i < text.length) {
        let end = text.indexOf('\n', i);
        if (end === -1) {
          end = text.length;
        }
        const rawLine = text.slice(i, end);
        advance(end - i);
        if (peek() === '\n') {
          advance();
        }
        if (rawLine.startsWith('=end')) {
          closed = true;
          break;
        }
      }
      if (!closed) {
        malformed.push(startLine);
      }
      tokens.push({ kind: 'newline', value: '\n', line });
      continue;
    }
    if (ch === '#') {
      while (i < text.length && peek() !== '\n') {
        advance();
      }
      continue;
    }
    // Heredoc start: <<-EOS, <<~EOS, <<EOS, <<"EOS", <<'EOS'.
    // Only where a value is expected, so `arr << ITEM` (shift)
    // and `a << b` stay operators; the marker must look like a
    // heredoc marker (quoted, or SHOUTY) unless dashed/squiggly.
    if (ch === '<' && peek(1) === '<') {
      const rest = text.slice(i, i + 40);
      const match = rest.match(
        /^<<([-~])?(?:'([A-Za-z_][A-Za-z0-9_]*)'|"([A-Za-z_][A-Za-z0-9_]*)"|([A-Za-z_][A-Za-z0-9_]*))/,
      );
      const before = prev();
      const valueExpected =
        !before ||
        before.kind === 'label' ||
        before.kind === 'newline' ||
        (before.kind === 'op' &&
          ['=', '(', ',', '[', '=>', ':', '==', '&&', '||', '!'].includes(before.value)) ||
        (before.kind === 'ident' && KEYWORDS.has(before.value));
      if (match && valueExpected) {
        const marker = match[2] ?? match[3] ?? match[4];
        const quoted = match[2] !== undefined || match[3] !== undefined;
        if (quoted || match[1] || /^[A-Z_]/.test(marker)) {
          const token: VagrantToken = {
            kind: 'string',
            value: '',
            line,
            heredoc: true,
            interpolated: match[2] === undefined,
          };
          tokens.push(token);
          pendingHeredocs.push({
            marker,
            squiggly: match[1] !== undefined,
            token,
          });
          advance(match[0].length);
          continue;
        }
      }
      tokens.push({ kind: 'op', value: '<<', line });
      advance(2);
      continue;
    }
    // Strings.
    if (ch === '"' || ch === "'" || ch === '`') {
      const startLine = line;
      const scanned = scanQuoted(ch);
      if (!scanned.closed) {
        malformed.push(startLine);
      }
      tokens.push({
        kind: 'string',
        value: scanned.value,
        line: startLine,
        interpolated: scanned.interpolated || undefined,
      });
      continue;
    }
    // %w / %i / %q / %Q / %r literals where a value is expected.
    if (ch === '%' && /[wiqQr]/.test(peek(1))) {
      const before = prev();
      const valueExpected =
        !before ||
        before.kind === 'label' ||
        before.kind === 'newline' ||
        (before.kind === 'op' &&
          ['=', '(', ',', '[', '=>', ':'].includes(before.value));
      const open = peek(2);
      const pairs: Record<string, string> = {
        '(': ')', '[': ']', '{': '}', '<': '>',
      };
      if (valueExpected && open && !/[A-Za-z0-9\s]/.test(open)) {
        const close = pairs[open] ?? open;
        const startLine = line;
        advance(3);
        let value = '';
        let depth = 1;
        let closed = false;
        while (i < text.length) {
          const c = peek();
          if (c === '\\') {
            value += peek(1);
            advance(2);
            continue;
          }
          if (pairs[open] && c === open) {
            depth += 1;
          } else if (c === close) {
            depth -= 1;
            if (depth === 0) {
              advance();
              closed = true;
              break;
            }
          }
          value += c;
          advance();
        }
        if (!closed) {
          malformed.push(startLine);
        }
        // %w/%i word lists become one space-joined string token;
        // the value parser splits them back into items.
        tokens.push({ kind: 'string', value, line: startLine });
        continue;
      }
    }
    // Regex literal where a value is expected (never division).
    if (ch === '/' && peek(1) !== '=') {
      const before = prev();
      const valueExpected =
        !before ||
        before.kind === 'label' ||
        before.kind === 'newline' ||
        (before.kind === 'op' &&
          ['=', '(', ',', '[', '=>', ':', '==', '!=', '=~', '&&', '||', '!'].includes(before.value)) ||
        (before.kind === 'ident' &&
          ['return', 'if', 'unless', 'while', 'until', 'when', 'and', 'or', 'not'].includes(before.value));
      if (valueExpected && peek(1) !== ' ' && peek(1) !== '\n') {
        const startLine = line;
        advance();
        let value = '';
        let inClass = false;
        let closed = false;
        while (i < text.length && peek() !== '\n') {
          const c = peek();
          if (c === '\\') {
            value += c + peek(1);
            advance(2);
            continue;
          }
          if (c === '[') {
            inClass = true;
          } else if (c === ']') {
            inClass = false;
          } else if (c === '/' && !inClass) {
            advance();
            closed = true;
            break;
          }
          value += c;
          advance();
        }
        if (!closed) {
          malformed.push(startLine);
        }
        while (/[a-z]/.test(peek())) {
          advance(); // flags
        }
        tokens.push({ kind: 'string', value, line: startLine });
        continue;
      }
    }
    // Symbols: :name, :"name", :'name'.
    if (ch === ':' && /[A-Za-z_]/.test(peek(1))) {
      let j = i + 1;
      while (j < text.length && /[A-Za-z0-9_]/.test(text[j])) {
        j += 1;
      }
      if (text[j] === '?' || text[j] === '!') {
        j += 1;
      }
      // `key: value` labels are handled in the ident branch;
      // a leading colon here is a symbol unless it is `::`.
      tokens.push({ kind: 'symbol', value: text.slice(i + 1, j), line });
      advance(j - i);
      continue;
    }
    if (ch === ':' && (peek(1) === '"' || peek(1) === "'")) {
      const startLine = line;
      advance();
      const scanned = scanQuoted(peek());
      if (!scanned.closed) {
        malformed.push(startLine);
      }
      tokens.push({ kind: 'symbol', value: scanned.value, line: startLine });
      continue;
    }
    // Numbers.
    if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < text.length && /[0-9_]/.test(text[j])) {
        j += 1;
      }
      if (text[j] === '.' && /[0-9]/.test(text[j + 1] ?? '')) {
        j += 1;
        while (j < text.length && /[0-9_]/.test(text[j])) {
          j += 1;
        }
      }
      tokens.push({
        kind: 'number',
        value: text.slice(i, j).replace(/_/g, ''),
        line,
      });
      advance(j - i);
      continue;
    }
    // Instance / class / global variables.
    if (ch === '@' || ch === '$') {
      let j = i + 1;
      if (text[j] === '@') {
        j += 1;
      }
      while (j < text.length && /[A-Za-z0-9_]/.test(text[j])) {
        j += 1;
      }
      tokens.push({
        kind: ch === '@' ? 'ivar' : 'gvar',
        value: text.slice(i, j),
        line,
      });
      advance(j - i);
      continue;
    }
    // Identifiers, constants and labels.
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < text.length && /[A-Za-z0-9_]/.test(text[j])) {
        j += 1;
      }
      let name = text.slice(i, j);
      if ((text[j] === '?' || text[j] === '!') && !KEYWORDS.has(name)) {
        name += text[j];
        j += 1;
      }
      // Label: `guest:` — colon glued on, not `::`, and not a
      // method call on a receiver (`obj.foo:` is not Ruby).
      if (text[j] === ':' && text[j + 1] !== ':' && !name.endsWith('?') &&
          !name.endsWith('!')) {
        tokens.push({ kind: 'label', value: name, line });
        advance(j - i + 1);
        continue;
      }
      tokens.push({
        kind: /^[A-Z]/.test(name) ? 'const' : 'ident',
        value: name,
        line,
      });
      advance(j - i);
      continue;
    }
    // Operators, longest first.
    const three = text.slice(i, i + 3);
    const two = text.slice(i, i + 2);
    if (['...', '**=', '<<=', '>>='].includes(three)) {
      tokens.push({ kind: 'op', value: three, line });
      advance(3);
      continue;
    }
    if (
      ['=>', '==', '!=', '<=', '>=', '=~', '!~', '&&', '||', '..',
       '+=', '-=', '*=', '/=', '%=', '**', '>>', '::', '&.', '->',
       '||=', '&&='].includes(two)
    ) {
      tokens.push({ kind: 'op', value: two, line });
      advance(2);
      continue;
    }
    tokens.push({ kind: 'op', value: ch, line });
    advance();
  }
  if (pendingHeredocs.length > 0) {
    readHeredocBodies();
  }
  return { tokens, malformed };
}

// ---------------------------------------------------------------------
// Structural parser over the token stream. It recognizes the
// Vagrant DSL shapes (configure / vm.define / vm.provider /
// vm.provision / vm.network / vm.synced_folder / vm.* and ssh.*
// assignments, provider and provisioner block bodies) and tracks
// generic Ruby blocks for balance. Nothing is evaluated: a plain
// literal assigned to a variable earlier in the file is read as
// written; anything else is named as an expression.
// ---------------------------------------------------------------------

type ParsedValue =
  | { kind: 'string'; text: string; heredoc?: boolean; interpolated?: boolean }
  | { kind: 'number'; text: string }
  | { kind: 'bool'; value: boolean }
  | { kind: 'symbol'; text: string }
  | { kind: 'nil' }
  | { kind: 'array'; items: ParsedValue[] }
  | { kind: 'hash'; pairs: { key: string; value: ParsedValue }[] }
  | { kind: 'expression'; label: string };

interface CallArgs {
  positional: ParsedValue[];
  options: Map<string, ParsedValue>;
  /** Index just past the argument list. */
  next: number;
}

const BLOCK_OPENERS = new Set([
  'def', 'class', 'module', 'case', 'begin', 'for',
]);
const MODIFIER_KEYWORDS = new Set(['if', 'unless', 'while', 'until']);

interface BlockContext {
  kind:
    | 'configure'
    | 'define'
    | 'provider'
    | 'provision'
    | 'other'
    | 'brace'
    | 'paren'
    | 'bracket';
  line: number;
  /** Receiver variable bound by `do |x|`, when known. */
  receiver?: string;
  machine?: VagrantMachine;
  provider?: VagrantProvider;
  provisioner?: VagrantProvisioner;
}

export function parseVagrant(text: string): VagrantInfo {
  const { tokens, malformed } = scanVagrant(text);
  const info: VagrantInfo = {
    hasConfigure: false,
    shared: emptyMachine(),
    machines: [],
    triggers: 0,
    malformed: [...malformed],
  };
  // Plain literals assigned earlier: `BOX = "ubuntu/jammy64"`.
  const literals = new Map<string, ParsedValue>();
  const stack: BlockContext[] = [];
  // Receivers that mean "the machine being configured": the
  // configure block variable, each define block variable, and —
  // when there is no configure block at all — any receiver used
  // with .vm. (collected into the shared machine).
  const machineReceivers = new Map<string, VagrantMachine>();
  const providerReceivers = new Map<string, VagrantProvider>();
  const provisionReceivers = new Map<string, VagrantProvisioner>();

  const tok = (index: number): VagrantToken | undefined => tokens[index];
  const isOp = (index: number, value: string): boolean =>
    tok(index)?.kind === 'op' && tok(index)?.value === value;
  const isIdent = (index: number, value?: string): boolean =>
    tok(index)?.kind === 'ident' &&
    (value === undefined || tok(index)?.value === value);

  /** Skip newlines (statement continuations after commas etc.). */
  const skipNewlines = (index: number): number => {
    let i = index;
    while (tok(i)?.kind === 'newline') {
      i += 1;
    }
    return i;
  };

  function parseValue(start: number): { value: ParsedValue; next: number } {
    const i = skipNewlines(start);
    const token = tok(i);
    if (!token) {
      return { value: { kind: 'nil' }, next: i };
    }
    // Unary minus / not.
    if (isOp(i, '-') && tok(i + 1)?.kind === 'number') {
      return {
        value: { kind: 'number', text: `-${tok(i + 1)!.value}` },
        next: i + 2,
      };
    }
    if (token.kind === 'string') {
      // Literal concatenation: "a" + "b".
      let value = token.value;
      let interpolated = token.interpolated;
      let next = i + 1;
      while (isOp(next, '+') && tok(next + 1)?.kind === 'string') {
        value += tok(next + 1)!.value;
        interpolated = interpolated || tok(next + 1)!.interpolated;
        next += 2;
      }
      return {
        value: {
          kind: 'string',
          text: value,
          heredoc: token.heredoc,
          interpolated,
        },
        next,
      };
    }
    if (token.kind === 'number') {
      return { value: { kind: 'number', text: token.value }, next: i + 1 };
    }
    if (token.kind === 'symbol') {
      return { value: { kind: 'symbol', text: token.value }, next: i + 1 };
    }
    if (isIdent(i, 'true') || isIdent(i, 'false')) {
      return {
        value: { kind: 'bool', value: token.value === 'true' },
        next: i + 1,
      };
    }
    if (isIdent(i, 'nil')) {
      return { value: { kind: 'nil' }, next: i + 1 };
    }
    if (isOp(i, '[')) {
      const items: ParsedValue[] = [];
      let next = skipNewlines(i + 1);
      while (next < tokens.length && !isOp(next, ']')) {
        const parsed = parseValue(next);
        items.push(parsed.value);
        next = skipNewlines(parsed.next);
        if (isOp(next, ',')) {
          next = skipNewlines(next + 1);
        } else {
          break;
        }
      }
      if (isOp(next, ']')) {
        next += 1;
      } else {
        info.malformed.push(token.line);
      }
      return { value: { kind: 'array', items }, next };
    }
    if (isOp(i, '{')) {
      const pairs: { key: string; value: ParsedValue }[] = [];
      let next = skipNewlines(i + 1);
      while (next < tokens.length && !isOp(next, '}')) {
        const pair = parsePair(next);
        if (!pair) {
          break;
        }
        pairs.push(pair.pair);
        next = skipNewlines(pair.next);
        if (isOp(next, ',')) {
          next = skipNewlines(next + 1);
        } else {
          break;
        }
      }
      if (isOp(next, '}')) {
        next += 1;
      } else {
        info.malformed.push(token.line);
      }
      return { value: { kind: 'hash', pairs }, next };
    }
    if (isOp(i, '(')) {
      const inner = parseValue(i + 1);
      let next = skipNewlines(inner.next);
      if (isOp(next, ')')) {
        next += 1;
      }
      return { value: inner.value, next };
    }
    // ENV["NAME"] / ENV.fetch("NAME") — named only, never read.
    if (token.kind === 'const' && token.value === 'ENV') {
      let name: string | undefined;
      if (isOp(i + 1, '[') && tok(i + 2)?.kind === 'string') {
        name = tok(i + 2)!.value;
      } else if (
        isOp(i + 1, '.') && isIdent(i + 2, 'fetch') &&
        isOp(i + 3, '(') && tok(i + 4)?.kind === 'string'
      ) {
        name = tok(i + 4)!.value;
      }
      const consumed = consumeExpression(i);
      return {
        value: {
          kind: 'expression',
          label: name ? `ENV["${name}"]` : 'ENV',
        },
        next: consumed,
      };
    }
    // A plain variable: resolve an earlier literal, else name it.
    if (
      (token.kind === 'ident' || token.kind === 'const') &&
      !KEYWORDS.has(token.value) &&
      !isOp(i + 1, '.') && !isOp(i + 1, '(') && !isOp(i + 1, '[')
    ) {
      const literal = literals.get(token.value);
      if (literal) {
        return { value: literal, next: i + 1 };
      }
      return {
        value: { kind: 'expression', label: token.value },
        next: i + 1,
      };
    }
    // Anything else: an expression, named by its first chain.
    const label = expressionLabel(i);
    return {
      value: { kind: 'expression', label },
      next: consumeExpression(i),
    };
  }

  /** Short spoken label for an expression starting at `start`. */
  function expressionLabel(start: number): string {
    const parts: string[] = [];
    let i = start;
    while (i < tokens.length && parts.length < 4) {
      const token = tok(i)!;
      if (
        token.kind === 'ident' || token.kind === 'const' ||
        token.kind === 'ivar' || token.kind === 'gvar'
      ) {
        parts.push(token.value);
        i += 1;
        if (isOp(i, '.') || isOp(i, '::') || isOp(i, '&.')) {
          i += 1;
          continue;
        }
      }
      break;
    }
    return parts.length > 0 ? parts.join('.') : 'an expression';
  }

  /** Consume an expression up to a top-level , ) ] } do or newline. */
  function consumeExpression(start: number): number {
    let i = start;
    let depth = 0;
    while (i < tokens.length) {
      const token = tok(i)!;
      if (token.kind === 'newline' && depth === 0) {
        break;
      }
      if (token.kind === 'op') {
        if (['(', '[', '{'].includes(token.value)) {
          depth += 1;
        } else if ([')', ']', '}'].includes(token.value)) {
          if (depth === 0) {
            break;
          }
          depth -= 1;
        } else if (token.value === ',' && depth === 0) {
          break;
        }
      }
      if (depth === 0 && isIdent(i, 'do')) {
        break;
      }
      i += 1;
    }
    return i;
  }

  /** One hash pair: `key: value`, `:key => value`, `"key" => value`. */
  function parsePair(
    start: number,
  ): { pair: { key: string; value: ParsedValue }; next: number } | undefined {
    const i = skipNewlines(start);
    const token = tok(i);
    if (!token) {
      return undefined;
    }
    if (token.kind === 'label') {
      const parsed = parseValue(i + 1);
      return {
        pair: { key: token.value, value: parsed.value },
        next: parsed.next,
      };
    }
    if (
      (token.kind === 'symbol' || token.kind === 'string') &&
      isOp(i + 1, '=>')
    ) {
      const parsed = parseValue(i + 2);
      return {
        pair: { key: token.value, value: parsed.value },
        next: parsed.next,
      };
    }
    return undefined;
  }

  /**
   * Argument list after a method name: parenthesized or bare,
   * positional values plus a trailing options hash (braced or
   * bare `key: value` pairs). Stops before `do`, `{` block,
   * newline at top level, or the closing paren.
   */
  function parseArgs(start: number): CallArgs {
    const positional: ParsedValue[] = [];
    const options = new Map<string, ParsedValue>();
    let i = start;
    const parenthesized = isOp(i, '(');
    if (parenthesized) {
      i = skipNewlines(i + 1);
      if (isOp(i, ')')) {
        return { positional, options, next: i + 1 };
      }
    }
    for (;;) {
      i = parenthesized ? skipNewlines(i) : i;
      const token = tok(i);
      if (!token || token.kind === 'newline') {
        break;
      }
      if (parenthesized && isOp(i, ')')) {
        i += 1;
        break;
      }
      if (!parenthesized && (isIdent(i, 'do') || isOp(i, '{') || isOp(i, ';'))) {
        break;
      }
      const pair = parsePair(i);
      if (pair) {
        options.set(pair.pair.key, pair.pair.value);
        i = pair.next;
      } else {
        const parsed = parseValue(i);
        if (parsed.value.kind === 'hash' && positional.length > 0) {
          for (const p of parsed.value.pairs) {
            options.set(p.key, p.value);
          }
        } else {
          positional.push(parsed.value);
        }
        i = parsed.next;
      }
      i = parenthesized ? skipNewlines(i) : i;
      if (isOp(i, ',')) {
        i += 1;
        // A trailing comma continues onto the next line even
        // without parentheses.
        i = skipNewlines(i);
        continue;
      }
      if (parenthesized && isOp(i, ')')) {
        i += 1;
      }
      break;
    }
    return { positional, options, next: i };
  }

  /** Block parameter after `do |x|` / `{ |x| }`, when present. */
  function blockParam(start: number): { name?: string; next: number } {
    let i = start;
    if (isOp(i, '|')) {
      const name = tok(i + 1);
      i += 2;
      while (i < tokens.length && !isOp(i, '|') && tok(i)?.kind !== 'newline') {
        i += 1;
      }
      if (isOp(i, '|')) {
        i += 1;
      }
      return {
        name: name?.kind === 'ident' ? name.value : undefined,
        next: i,
      };
    }
    return { next: i };
  }

  const asValue = (parsed: ParsedValue | undefined): VagrantValue | undefined => {
    if (!parsed) {
      return undefined;
    }
    switch (parsed.kind) {
      case 'string':
        return parsed.interpolated && !parsed.heredoc
          ? { text: 'an interpolated string', expression: true }
          : { text: parsed.text };
      case 'number':
      case 'symbol':
        return { text: parsed.text };
      case 'bool':
        return { text: parsed.value ? 'true' : 'false' };
      case 'expression':
        return { text: parsed.label, expression: true };
      default:
        return undefined;
    }
  };

  const asBool = (parsed: ParsedValue | undefined): boolean | undefined =>
    parsed?.kind === 'bool' ? parsed.value : undefined;

  const asText = (parsed: ParsedValue | undefined): string | undefined => {
    const value = asValue(parsed);
    return value && !value.expression ? value.text : undefined;
  };

  /** Host only for a URL: credentials and query never spoken. */
  const urlHost = (raw: string): string => {
    const match = raw.match(/^[A-Za-z][A-Za-z0-9+.-]*:\/\/(?:[^@/]*@)?([^/?#]+)/);
    return match ? match[1] : raw.split(/[/?#]/)[0];
  };

  /** Summarize a shell script: command count + first program. */
  function summarizeScript(script: string): {
    commands: number;
    firstProgram?: string;
  } {
    const lines = script
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'));
    let firstProgram: string | undefined;
    for (const lineText of lines) {
      let rest = lineText;
      // Strip leading `sudo`, env assignments and shell keywords
      // that are not the program being run.
      for (;;) {
        const stripped = rest.replace(
          /^(?:sudo(?:\s+-\w+)*\s+|[A-Za-z_][A-Za-z0-9_]*=\S+\s+|(?:set|export)\s+\S+\s*;\s*)/,
          '',
        );
        if (stripped === rest) {
          break;
        }
        rest = stripped;
      }
      const word = rest.split(/[\s;|&]+/)[0];
      if (word && !['set', 'export', 'echo', 'cd'].includes(word)) {
        firstProgram = word.split('/').at(-1);
        break;
      }
      if (word && !firstProgram) {
        firstProgram = word;
      }
    }
    return { commands: lines.length, firstProgram };
  }

  function applyProvisionerOptions(
    provisioner: VagrantProvisioner,
    options: Map<string, ParsedValue>,
  ): void {
    for (const [key, parsed] of options) {
      applyProvisionerOption(provisioner, key, parsed);
    }
  }

  function applyProvisionerOption(
    provisioner: VagrantProvisioner,
    key: string,
    parsed: ParsedValue,
  ): void {
    switch (key) {
      case 'inline': {
        if (parsed.kind === 'string') {
          const summary = summarizeScript(parsed.text);
          provisioner.inlineCommands = summary.commands;
          provisioner.inlineFirstProgram = summary.firstProgram;
        } else {
          provisioner.inlineUnknown = true;
        }
        return;
      }
      case 'path':
        provisioner.path = asValue(parsed);
        return;
      case 'playbook':
        provisioner.playbook = asValue(parsed);
        return;
      case 'inventory_path':
      case 'inventory':
        provisioner.inventory = asValue(parsed);
        return;
      case 'run':
        provisioner.run = asText(parsed);
        return;
      case 'name':
        provisioner.name = asText(parsed) ?? provisioner.name;
        return;
      case 'privileged':
        provisioner.privileged = asBool(parsed);
        return;
      case 'reboot':
        provisioner.reboot = asBool(parsed);
        return;
      case 'source':
        provisioner.source = asValue(parsed);
        return;
      case 'destination':
        provisioner.destination = asValue(parsed);
        return;
      case 'env':
      case 'extra_vars': {
        if (parsed.kind === 'hash') {
          for (const pair of parsed.pairs) {
            if (!provisioner.envNames.includes(pair.key)) {
              provisioner.envNames.push(pair.key);
            }
            if (
              isSecretVagrantName(pair.key) &&
              !provisioner.secretNames.includes(pair.key)
            ) {
              provisioner.secretNames.push(pair.key);
            }
          }
        }
        return;
      }
      case 'args': {
        const items =
          parsed.kind === 'array'
            ? parsed.items
            : parsed.kind === 'string'
              ? [parsed]
              : [];
        provisioner.argsCount = items.length;
        // Args are never spoken; only whether a secret-looking
        // one is among them.
        provisioner.argsSecret = items.some((item) => {
          const text =
            item.kind === 'string' || item.kind === 'symbol'
              ? item.text
              : '';
          return (
            isSecretVagrantName(text) ||
            /(?:password|passwd|token|secret|api[_-]?key)\s*[=:]/i.test(text)
          );
        });
        return;
      }
      case 'image': {
        const image = asText(parsed);
        if (image) {
          provisioner.images.push(image);
        }
        return;
      }
      default: {
        // Notable path-ish options are named; secret-looking
        // keys are names only, values never stored.
        if (isSecretVagrantName(key)) {
          if (!provisioner.secretNames.includes(key)) {
            provisioner.secretNames.push(key);
          }
          return;
        }
        const notable = [
          'cookbooks_path', 'manifests_path', 'manifest_file',
          'minion_config', 'grains_config', 'limit', 'tags',
          'verbose', 'upload_path', 'keep_input', 'binary',
          'powershell_args', 'script_path', 'working_dir',
        ];
        if (notable.includes(key)) {
          const value =
            parsed.kind === 'array'
              ? parsed.items
                  .map((item) => asText(item))
                  .filter(Boolean)
                  .join(', ')
              : asText(parsed);
          if (value) {
            provisioner.extra[key] = value;
          }
        }
      }
    }
  }

  function makeProvisioner(args: CallArgs): VagrantProvisioner {
    const first = asText(args.positional[0]);
    const typeOption = asText(args.options.get('type'));
    const provisioner: VagrantProvisioner = {
      type: typeOption ?? first ?? 'unknown',
      images: [],
      buildPaths: [],
      recipes: [],
      envNames: [],
      secretNames: [],
      extra: {},
    };
    if (typeOption && first) {
      provisioner.name = first;
    }
    const rest = new Map(args.options);
    rest.delete('type');
    applyProvisionerOptions(provisioner, rest);
    return provisioner;
  }

  function applyVmAssignment(
    machine: VagrantMachine,
    attr: string,
    parsed: ParsedValue,
  ): void {
    switch (attr) {
      case 'box':
        machine.box = asValue(parsed);
        return;
      case 'box_version':
        machine.boxVersion = asValue(parsed);
        return;
      case 'box_url': {
        const raw = asText(parsed);
        if (raw) {
          machine.boxUrlHost = urlHost(raw);
        }
        return;
      }
      case 'hostname':
        machine.hostname = asValue(parsed);
        return;
      case 'guest':
        machine.guest = asValue(parsed);
        return;
      case 'communicator':
        machine.communicator = asValue(parsed);
        return;
      case 'boot_timeout':
        machine.bootTimeout = asValue(parsed);
        return;
      case 'box_check_update':
        machine.boxCheckUpdate = asBool(parsed);
        return;
      case 'post_up_message':
        machine.postUpMessage = true;
        return;
      default:
        // Other vm.* settings are not spoken; secret-looking
        // ones doubly so.
        return;
    }
  }

  function applySshAssignment(
    machine: VagrantMachine,
    attr: string,
    parsed: ParsedValue,
  ): void {
    switch (attr) {
      case 'username':
        machine.sshUsername = asValue(parsed);
        return;
      case 'password':
        machine.sshPasswordSet = true;
        return;
      case 'forward_agent':
        machine.sshForwardAgent = asBool(parsed);
        return;
      default:
        return;
    }
  }

  function applyProviderAssignment(
    provider: VagrantProvider,
    attr: string,
    parsed: ParsedValue,
  ): void {
    switch (attr) {
      case 'memory':
        provider.memory = asValue(parsed);
        return;
      case 'cpus':
        provider.cpus = asValue(parsed);
        return;
      case 'gui':
        provider.gui = asBool(parsed);
        return;
      case 'name':
        provider.vmName = asValue(parsed);
        return;
      case 'image':
        provider.image = asValue(parsed);
        return;
      default:
        return;
    }
  }

  /** Machine for a receiver, registering unknown ones as shared. */
  function machineFor(receiver: string): VagrantMachine {
    let machine = machineReceivers.get(receiver);
    if (!machine) {
      machine = info.shared;
      machineReceivers.set(receiver, machine);
    }
    return machine;
  }

  let i = 0;
  while (i < tokens.length) {
    const token = tok(i)!;

    // Block closers.
    if (isIdent(i, 'end')) {
      // Pop to the nearest do-style block; stray `end` is warned.
      let popped = false;
      for (let s = stack.length - 1; s >= 0; s--) {
        if (!['brace', 'paren', 'bracket'].includes(stack[s].kind)) {
          // Brackets left open inside the block are unbalanced.
          for (let t = s + 1; t < stack.length; t++) {
            info.malformed.push(stack[t].line);
          }
          stack.length = s;
          popped = true;
          break;
        }
      }
      if (!popped) {
        info.malformed.push(token.line);
      }
      i += 1;
      continue;
    }
    if (isOp(i, '}')) {
      let popped = false;
      for (let s = stack.length - 1; s >= 0; s--) {
        if (stack[s].kind === 'brace') {
          stack.length = s;
          popped = true;
          break;
        }
      }
      if (!popped) {
        info.malformed.push(token.line);
      }
      i += 1;
      continue;
    }
    if (isOp(i, ')') || isOp(i, ']')) {
      const kind = token.value === ')' ? 'paren' : 'bracket';
      for (let s = stack.length - 1; s >= 0; s--) {
        if (stack[s].kind === kind) {
          stack.length = s;
          break;
        }
      }
      i += 1;
      continue;
    }
    if (isOp(i, '(')) {
      stack.push({ kind: 'paren', line: token.line });
      i += 1;
      continue;
    }
    if (isOp(i, '[')) {
      stack.push({ kind: 'bracket', line: token.line });
      i += 1;
      continue;
    }
    if (isOp(i, '{')) {
      // A brace block or a hash literal; balance is what matters.
      const param = blockParam(i + 1);
      stack.push({
        kind: 'brace',
        line: token.line,
        receiver: param.name,
      });
      i = param.next;
      continue;
    }

    // Vagrant.configure("2") do |config|
    if (
      token.kind === 'const' && token.value === 'Vagrant' &&
      isOp(i + 1, '.') && isIdent(i + 2, 'configure')
    ) {
      info.hasConfigure = true;
      const args = parseArgs(i + 3);
      const version = asText(args.positional[0]);
      if (version) {
        info.apiVersion = version;
      }
      i = args.next;
      if (isIdent(i, 'do')) {
        const param = blockParam(i + 1);
        const receiver = param.name ?? 'config';
        machineReceivers.set(receiver, info.shared);
        stack.push({
          kind: 'configure',
          line: token.line,
          receiver,
          machine: info.shared,
        });
        i = param.next;
      }
      continue;
    }

    // <recv>.vm.<method> ... and <recv>.ssh.<attr> = ...
    if (
      (token.kind === 'ident' || token.kind === 'const') &&
      isOp(i + 1, '.') &&
      (isIdent(i + 2, 'vm') || isIdent(i + 2, 'ssh') ||
        isIdent(i + 2, 'trigger')) &&
      isOp(i + 3, '.') &&
      tok(i + 4)?.kind === 'ident'
    ) {
      const receiver = token.value;
      const section = tok(i + 2)!.value;
      const method = tok(i + 4)!.value;
      const machine = machineFor(receiver);
      if (section === 'trigger') {
        if (method === 'before' || method === 'after') {
          info.triggers += 1;
        }
        i = consumeExpression(i);
        continue;
      }
      if (isOp(i + 5, '=')) {
        const parsed = parseValue(i + 6);
        if (section === 'vm') {
          applyVmAssignment(machine, method, parsed.value);
        } else {
          applySshAssignment(machine, method, parsed.value);
        }
        i = parsed.next;
        continue;
      }
      if (section === 'ssh') {
        i = consumeExpression(i);
        continue;
      }
      const args = parseArgs(i + 5);
      i = args.next;
      if (method === 'define') {
        const name = asText(args.positional[0]) ?? 'unnamed';
        const defined = emptyMachine(name);
        defined.primary = asBool(args.options.get('primary'));
        defined.autostart = asBool(args.options.get('autostart'));
        info.machines.push(defined);
        if (isIdent(i, 'do')) {
          const param = blockParam(i + 1);
          if (param.name) {
            machineReceivers.set(param.name, defined);
          }
          stack.push({
            kind: 'define',
            line: token.line,
            receiver: param.name,
            machine: defined,
          });
          i = param.next;
        } else if (isOp(i, '{')) {
          const param = blockParam(i + 1);
          if (param.name) {
            machineReceivers.set(param.name, defined);
          }
          stack.push({
            kind: 'brace',
            line: token.line,
            receiver: param.name,
            machine: defined,
          });
          i = param.next;
        }
        continue;
      }
      if (method === 'provider') {
        const name =
          asText(args.positional[0]) ?? 'unknown';
        const provider: VagrantProvider = { name, customizeCount: 0 };
        machine.providers.push(provider);
        // Inline options hash can carry memory/cpus on some
        // providers; block assignments override.
        for (const attr of ['memory', 'cpus', 'gui', 'name', 'image']) {
          const option = args.options.get(attr);
          if (option) {
            applyProviderAssignment(provider, attr, option);
          }
        }
        if (isIdent(i, 'do')) {
          const param = blockParam(i + 1);
          if (param.name) {
            providerReceivers.set(param.name, provider);
          }
          stack.push({
            kind: 'provider',
            line: token.line,
            receiver: param.name,
            provider,
          });
          i = param.next;
        } else if (isOp(i, '{')) {
          const param = blockParam(i + 1);
          if (param.name) {
            providerReceivers.set(param.name, provider);
          }
          stack.push({
            kind: 'brace',
            line: token.line,
            receiver: param.name,
            provider,
          });
          i = param.next;
        }
        continue;
      }
      if (method === 'provision') {
        const provisioner = makeProvisioner(args);
        machine.provisioners.push(provisioner);
        if (isIdent(i, 'do')) {
          const param = blockParam(i + 1);
          if (param.name) {
            provisionReceivers.set(param.name, provisioner);
          }
          stack.push({
            kind: 'provision',
            line: token.line,
            receiver: param.name,
            provisioner,
          });
          i = param.next;
        } else if (isOp(i, '{')) {
          const param = blockParam(i + 1);
          if (param.name) {
            provisionReceivers.set(param.name, provisioner);
          }
          stack.push({
            kind: 'brace',
            line: token.line,
            receiver: param.name,
            provisioner,
          });
          i = param.next;
        }
        continue;
      }
      if (method === 'network') {
        const type = asText(args.positional[0]) ?? 'unknown';
        const network: VagrantNetwork = { type };
        network.guest = asText(args.options.get('guest'));
        network.host = asText(args.options.get('host'));
        network.guestIp = asText(args.options.get('guest_ip'));
        network.hostIp = asText(args.options.get('host_ip'));
        network.ip = asText(args.options.get('ip'));
        network.protocol = asText(args.options.get('protocol'));
        network.bridge = asText(args.options.get('bridge'));
        network.autoCorrect = asBool(args.options.get('auto_correct'));
        if (asText(args.options.get('type')) === 'dhcp') {
          network.dhcp = true;
        }
        machine.networks.push(network);
        continue;
      }
      if (method === 'synced_folder') {
        const source = asValue(args.positional[0]);
        const guest = asValue(args.positional[1]);
        if (source && guest) {
          machine.syncedFolders.push({
            source,
            guest,
            type: asText(args.options.get('type')),
            disabled: asBool(args.options.get('disabled')),
          });
        }
        continue;
      }
      // Any other vm.* call: skip its arguments.
      continue;
    }

    // Provider / provisioner block bodies: <p>.<attr> = value,
    // <p>.customize [...], docker d.pull_images / d.run, chef
    // add_recipe / add_role.
    if (
      token.kind === 'ident' &&
      isOp(i + 1, '.') &&
      tok(i + 2)?.kind === 'ident' &&
      (providerReceivers.has(token.value) ||
        provisionReceivers.has(token.value))
    ) {
      const method = tok(i + 2)!.value;
      const provider = providerReceivers.get(token.value);
      const provisioner = provisionReceivers.get(token.value);
      if (isOp(i + 3, '=')) {
        const parsed = parseValue(i + 4);
        if (provider) {
          applyProviderAssignment(provider, method, parsed.value);
        }
        if (provisioner) {
          applyProvisionerOption(provisioner, method, parsed.value);
        }
        i = parsed.next;
        continue;
      }
      const args = parseArgs(i + 3);
      i = args.next;
      if (provider && method === 'customize') {
        provider.customizeCount += 1;
      }
      if (provisioner) {
        if (method === 'pull_images') {
          for (const item of args.positional) {
            const image = asText(item);
            if (image) {
              provisioner.images.push(image);
            }
          }
        } else if (method === 'run') {
          const image = asText(args.options.get('image'));
          if (image) {
            provisioner.images.push(image);
          }
          const runName = asText(args.positional[0]);
          if (runName && !provisioner.name) {
            // Container name, kept as an extra, not the
            // provisioner name.
            provisioner.extra['container'] = runName;
          }
          const runArgs = args.options.get('args');
          if (runArgs) {
            applyProvisionerOption(provisioner, 'args', runArgs);
          }
          const env = args.options.get('env');
          if (env) {
            applyProvisionerOption(provisioner, 'env', env);
          }
        } else if (method === 'build_image') {
          const path = asText(args.positional[0]);
          if (path) {
            provisioner.buildPaths.push(path);
          }
        } else if (method === 'add_recipe' || method === 'add_role') {
          const recipe = asText(args.positional[0]);
          if (recipe) {
            provisioner.recipes.push(
              method === 'add_role' ? `role ${recipe}` : recipe,
            );
          }
        }
      }
      // A block may follow (e.g. d.run ... do |c|); let the
      // generic do handling push it.
      continue;
    }

    // Plain literal assignment: BOX = "...", memory = 2048.
    if (
      (token.kind === 'ident' || token.kind === 'const') &&
      !KEYWORDS.has(token.value) &&
      isOp(i + 1, '=') &&
      !machineReceivers.has(token.value)
    ) {
      const parsed = parseValue(i + 2);
      if (
        parsed.value.kind === 'string' && !parsed.value.interpolated ||
        parsed.value.kind === 'number' ||
        parsed.value.kind === 'symbol' ||
        parsed.value.kind === 'bool'
      ) {
        literals.set(token.value, parsed.value);
      } else {
        literals.delete(token.value);
      }
      i = parsed.next;
      continue;
    }

    // Generic block openers.
    if (token.kind === 'ident' && BLOCK_OPENERS.has(token.value)) {
      stack.push({ kind: 'other', line: token.line });
      i += 1;
      continue;
    }
    if (token.kind === 'ident' && MODIFIER_KEYWORDS.has(token.value)) {
      // Modifier form (`x if y`) opens nothing; statement form
      // does. Statement start = previous token is a newline,
      // semicolon, opener, or another keyword like then/else/do.
      const before = tok(i - 1);
      const statementStart =
        !before ||
        before.kind === 'newline' ||
        (before.kind === 'op' && [';', '(', '[', '{', '='].includes(before.value)) ||
        (before.kind === 'ident' &&
          ['then', 'else', 'elsif', 'do', 'begin', 'rescue', 'ensure'].includes(before.value));
      if (statementStart) {
        stack.push({ kind: 'other', line: token.line });
      }
      i += 1;
      continue;
    }
    if (isIdent(i, 'do')) {
      // `while ... do` shares the while's end.
      const before = tok(i - 1);
      const afterLoop =
        before?.kind === 'ident' &&
        ['while', 'until', 'for'].includes(before.value);
      const param = blockParam(i + 1);
      if (!afterLoop) {
        stack.push({
          kind: 'other',
          line: token.line,
          receiver: param.name,
        });
      }
      i = param.next;
      continue;
    }

    i += 1;
  }

  // Anything still open at EOF is unbalanced; warn by line.
  for (const context of stack) {
    info.malformed.push(context.line);
  }
  info.malformed = [...new Set(info.malformed)].sort((a, b) => a - b);
  return info;
}

// ---------------------------------------------------------------------
// Spoken formatters (English and Hindi/Devanagari).
// ---------------------------------------------------------------------

function capped(
  items: string[],
  cap: number,
  language: VagrantLanguage,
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
  malformed: number[],
  language: VagrantLanguage,
): string | undefined {
  if (malformed.length === 0) {
    return undefined;
  }
  const lines = [...new Set(malformed)].slice(0, 4).join(', ');
  return language === 'hi'
    ? `चेतावनी: कुछ हिस्सा ठीक से नहीं पढ़ा गया (लाइन ${lines}), इसलिए यह जानकारी अधूरी हो सकती है।`
    : `Warning: part of the file did not parse cleanly (line ${lines}), so this may be incomplete.`;
}

function readOnlyNote(language: VagrantLanguage): string {
  return language === 'hi'
    ? 'मैंने vagrant नहीं चलाया और कोई box download नहीं किया; यह सिर्फ पढ़ना है।'
    : 'I did not run vagrant or download a box; this is read-only.';
}

/** Value as spoken: literal text, or "set from X" for code. */
function valueLabel(
  value: VagrantValue,
  language: VagrantLanguage,
): string {
  if (!value.expression) {
    return value.text;
  }
  return language === 'hi'
    ? `${value.text} से तय`
    : `set from ${value.text}`;
}

function networkLabel(
  network: VagrantNetwork,
  language: VagrantLanguage,
): string {
  const hi = language === 'hi';
  if (network.type === 'forwarded_port') {
    const guest = network.guest ?? '?';
    const host = network.host ?? '?';
    const notes: string[] = [];
    if (network.protocol && network.protocol !== 'tcp') {
      notes.push(network.protocol);
    }
    if (network.hostIp) {
      notes.push(hi ? `host IP ${network.hostIp}` : `host IP ${network.hostIp}`);
    }
    if (network.guestIp) {
      notes.push(`guest IP ${network.guestIp}`);
    }
    if (network.autoCorrect) {
      notes.push(hi ? 'auto-correct चालू' : 'auto-correct on');
    }
    const base = hi
      ? `forwarded port guest ${guest} से host ${host}`
      : `forwarded port guest ${guest} to host ${host}`;
    return notes.length > 0 ? `${base} (${notes.join(', ')})` : base;
  }
  if (network.type === 'private_network') {
    if (network.dhcp) {
      return hi ? 'private network, DHCP से IP' : 'private network with DHCP';
    }
    return network.ip
      ? hi
        ? `private network IP ${network.ip}`
        : `private network at ${network.ip}`
      : hi
        ? 'private network'
        : 'private network';
  }
  if (network.type === 'public_network') {
    const notes: string[] = [];
    if (network.ip) {
      notes.push(`IP ${network.ip}`);
    }
    if (network.bridge) {
      notes.push(hi ? `bridge ${network.bridge}` : `bridge ${network.bridge}`);
    }
    if (network.dhcp) {
      notes.push('DHCP');
    }
    const base = hi ? 'public network' : 'public network';
    return notes.length > 0 ? `${base} (${notes.join(', ')})` : base;
  }
  return network.ip ? `${network.type} ${network.ip}` : network.type;
}

function syncedFolderLabel(
  folder: VagrantSyncedFolder,
  language: VagrantLanguage,
): string {
  const hi = language === 'hi';
  const base = hi
    ? `${valueLabel(folder.source, language)} से guest के ${valueLabel(folder.guest, language)} पर`
    : `${valueLabel(folder.source, language)} to ${valueLabel(folder.guest, language)} in the guest`;
  const notes: string[] = [];
  if (folder.type) {
    notes.push(folder.type);
  }
  if (folder.disabled) {
    notes.push(hi ? 'बंद' : 'disabled');
  }
  return notes.length > 0 ? `${base} (${notes.join(', ')})` : base;
}

function providerLabel(
  provider: VagrantProvider,
  language: VagrantLanguage,
): string {
  const hi = language === 'hi';
  const notes: string[] = [];
  if (provider.memory) {
    notes.push(
      hi
        ? `memory ${valueLabel(provider.memory, language)} MB`
        : `memory ${valueLabel(provider.memory, language)} MB`,
    );
  }
  if (provider.cpus) {
    notes.push(
      hi
        ? `${valueLabel(provider.cpus, language)} CPU`
        : `${valueLabel(provider.cpus, language)} CPUs`,
    );
  }
  if (provider.gui !== undefined) {
    notes.push(
      provider.gui
        ? hi
          ? 'GUI चालू'
          : 'GUI on'
        : hi
          ? 'GUI बंद'
          : 'GUI off',
    );
  }
  if (provider.vmName) {
    notes.push(
      hi
        ? `VM का नाम ${valueLabel(provider.vmName, language)}`
        : `VM name ${valueLabel(provider.vmName, language)}`,
    );
  }
  if (provider.image) {
    notes.push(`image ${valueLabel(provider.image, language)}`);
  }
  if (provider.customizeCount > 0) {
    notes.push(
      hi
        ? `${provider.customizeCount} customize आदेश`
        : `${provider.customizeCount} customize ${provider.customizeCount === 1 ? 'call' : 'calls'}`,
    );
  }
  return notes.length > 0
    ? `${provider.name} (${notes.join(', ')})`
    : provider.name;
}

function provisionerLabel(
  provisioner: VagrantProvisioner,
  language: VagrantLanguage,
  detailed = false,
): string {
  const hi = language === 'hi';
  const parts: string[] = [];
  const head = provisioner.name
    ? `${provisioner.type} "${provisioner.name}"`
    : provisioner.type;
  parts.push(head);
  if (provisioner.run === 'always') {
    parts.push(hi ? 'हर बार चलता है' : 'runs always');
  } else if (provisioner.run === 'never') {
    parts.push(hi ? 'अपने आप कभी नहीं चलता' : 'never runs on its own');
  }
  if (provisioner.inlineCommands !== undefined) {
    const count = provisioner.inlineCommands;
    let summary = hi
      ? `inline script, ${count} आदेश`
      : `inline script with ${count} ${count === 1 ? 'command' : 'commands'}`;
    if (provisioner.inlineFirstProgram) {
      summary += hi
        ? `, पहला program ${provisioner.inlineFirstProgram}`
        : `, first program ${provisioner.inlineFirstProgram}`;
    }
    parts.push(summary);
  } else if (provisioner.inlineUnknown) {
    parts.push(
      hi ? 'inline script code से तय' : 'inline script set from code',
    );
  }
  if (provisioner.path) {
    parts.push(
      hi
        ? `script ${valueLabel(provisioner.path, language)}`
        : `script ${valueLabel(provisioner.path, language)}`,
    );
  }
  if (provisioner.playbook) {
    parts.push(`playbook ${valueLabel(provisioner.playbook, language)}`);
  }
  if (provisioner.inventory) {
    parts.push(`inventory ${valueLabel(provisioner.inventory, language)}`);
  }
  if (provisioner.images.length > 0) {
    parts.push(
      hi
        ? `images: ${capped(provisioner.images, VAGRANT_SMALL_CAP, language)}`
        : `images: ${capped(provisioner.images, VAGRANT_SMALL_CAP, language)}`,
    );
  }
  if (provisioner.buildPaths.length > 0) {
    parts.push(
      hi
        ? `image बनाता है ${capped(provisioner.buildPaths, VAGRANT_SMALL_CAP, language)} से`
        : `builds an image from ${capped(provisioner.buildPaths, VAGRANT_SMALL_CAP, language)}`,
    );
  }
  if (provisioner.recipes.length > 0) {
    parts.push(
      `recipes: ${capped(provisioner.recipes, VAGRANT_SMALL_CAP, language)}`,
    );
  }
  if (provisioner.source && provisioner.destination) {
    parts.push(
      hi
        ? `${valueLabel(provisioner.source, language)} से ${valueLabel(provisioner.destination, language)} पर copy`
        : `copies ${valueLabel(provisioner.source, language)} to ${valueLabel(provisioner.destination, language)}`,
    );
  }
  if (detailed) {
    for (const [key, value] of Object.entries(provisioner.extra)) {
      parts.push(`${key} ${value}`);
    }
    if (provisioner.envNames.length > 0) {
      parts.push(
        hi
          ? `env के नाम: ${capped(provisioner.envNames, VAGRANT_SMALL_CAP, language)} (values नहीं बोली गईं)`
          : `env names: ${capped(provisioner.envNames, VAGRANT_SMALL_CAP, language)} (values not spoken)`,
      );
    }
    if (provisioner.argsCount !== undefined && provisioner.argsCount > 0) {
      parts.push(
        hi
          ? `${provisioner.argsCount} arguments (नहीं बोले गए)`
          : `${provisioner.argsCount} ${provisioner.argsCount === 1 ? 'argument' : 'arguments'} (not spoken)`,
      );
    }
    if (provisioner.privileged === false) {
      parts.push(hi ? 'बिना sudo' : 'not privileged');
    }
    if (provisioner.reboot) {
      parts.push(hi ? 'बाद में reboot' : 'reboots after');
    }
  }
  if (provisioner.argsSecret || provisioner.secretNames.length > 0) {
    const names = provisioner.secretNames;
    parts.push(
      hi
        ? names.length > 0
          ? `गुप्त values छिपाई गईं (${names.join(', ')})`
          : 'arguments में गुप्त value छिपाई गई'
        : names.length > 0
          ? `secret values hidden (${names.join(', ')})`
          : 'a secret-looking argument hidden',
    );
  }
  return parts.join(', ');
}

/** Sentences describing one machine's own settings. */
function machineSentences(
  machine: VagrantMachine,
  language: VagrantLanguage,
): string[] {
  const hi = language === 'hi';
  const sentences: string[] = [];
  if (machine.box) {
    let sentence = hi
      ? `Box ${valueLabel(machine.box, language)}`
      : `Box ${valueLabel(machine.box, language)}`;
    if (machine.boxVersion) {
      sentence += hi
        ? `, version ${valueLabel(machine.boxVersion, language)}`
        : `, version ${valueLabel(machine.boxVersion, language)}`;
    }
    if (machine.boxUrlHost) {
      sentence += hi
        ? `, ${machine.boxUrlHost} से download होता है`
        : `, downloaded from ${machine.boxUrlHost}`;
    }
    sentences.push(`${sentence}.`);
  } else if (machine.boxVersion) {
    sentences.push(
      hi
        ? `Box version ${valueLabel(machine.boxVersion, language)} तय है, पर box का नाम नहीं मिला।`
        : `Box version ${valueLabel(machine.boxVersion, language)} is set, but no box name was found.`,
    );
  }
  if (machine.hostname) {
    sentences.push(
      hi
        ? `Hostname ${valueLabel(machine.hostname, language)}।`
        : `Hostname ${valueLabel(machine.hostname, language)}.`,
    );
  }
  const basics: string[] = [];
  if (machine.guest) {
    basics.push(
      hi
        ? `guest ${valueLabel(machine.guest, language)}`
        : `guest ${valueLabel(machine.guest, language)}`,
    );
  }
  if (machine.communicator) {
    basics.push(`communicator ${valueLabel(machine.communicator, language)}`);
  }
  if (machine.bootTimeout) {
    basics.push(
      hi
        ? `boot timeout ${valueLabel(machine.bootTimeout, language)} second`
        : `boot timeout ${valueLabel(machine.bootTimeout, language)} seconds`,
    );
  }
  if (machine.boxCheckUpdate === false) {
    basics.push(hi ? 'box update check बंद' : 'box update check off');
  }
  if (machine.sshUsername) {
    basics.push(
      hi
        ? `SSH user ${valueLabel(machine.sshUsername, language)}`
        : `SSH user ${valueLabel(machine.sshUsername, language)}`,
    );
  }
  if (machine.sshForwardAgent) {
    basics.push(hi ? 'SSH agent forwarding चालू' : 'SSH agent forwarding on');
  }
  if (machine.sshPasswordSet) {
    basics.push(
      hi ? 'SSH password तय है (छिपाया गया)' : 'SSH password set (hidden)',
    );
  }
  if (basics.length > 0) {
    sentences.push(`${basics.join(', ')}${hi ? '।' : '.'}`);
  }
  if (machine.providers.length > 0) {
    sentences.push(
      hi
        ? `Provider: ${capped(machine.providers.map((p) => providerLabel(p, language)), VAGRANT_SMALL_CAP, language)}।`
        : `${machine.providers.length === 1 ? 'Provider' : 'Providers'}: ${capped(machine.providers.map((p) => providerLabel(p, language)), VAGRANT_SMALL_CAP, language)}.`,
    );
  }
  if (machine.networks.length > 0) {
    sentences.push(
      hi
        ? `Networks: ${capped(machine.networks.map((n) => networkLabel(n, language)), VAGRANT_SMALL_CAP, language)}।`
        : `Networks: ${capped(machine.networks.map((n) => networkLabel(n, language)), VAGRANT_SMALL_CAP, language)}.`,
    );
  }
  if (machine.syncedFolders.length > 0) {
    sentences.push(
      hi
        ? `Synced folders: ${capped(machine.syncedFolders.map((f) => syncedFolderLabel(f, language)), VAGRANT_SMALL_CAP, language)}।`
        : `Synced folders: ${capped(machine.syncedFolders.map((f) => syncedFolderLabel(f, language)), VAGRANT_SMALL_CAP, language)}.`,
    );
  }
  if (machine.provisioners.length > 0) {
    const labels = machine.provisioners.map(
      (p, index) => `${index + 1} ${provisionerLabel(p, language)}`,
    );
    sentences.push(
      hi
        ? `${machine.provisioners.length} provisioners: ${capped(labels, VAGRANT_SMALL_CAP, language)}।`
        : `${machine.provisioners.length} ${machine.provisioners.length === 1 ? 'provisioner' : 'provisioners'}: ${capped(labels, VAGRANT_SMALL_CAP, language)}.`,
    );
  }
  return sentences;
}

function machineIsEmpty(machine: VagrantMachine): boolean {
  return (
    !machine.box && !machine.hostname &&
    machine.networks.length === 0 &&
    machine.syncedFolders.length === 0 &&
    machine.providers.length === 0 &&
    machine.provisioners.length === 0
  );
}

export function formatVagrantExplain(
  text: string,
  language: VagrantLanguage = 'en',
  fileName = 'Vagrantfile',
): string {
  const hi = language === 'hi';
  const info = parseVagrant(text);
  const warning = malformedWarning(info.malformed, language);
  const parts: string[] = [];
  if (!info.hasConfigure && machineIsEmpty(info.shared) &&
      info.machines.length === 0) {
    parts.push(
      hi
        ? `${fileName} में कोई Vagrant.configure block नहीं मिला, इसलिए यह vagrant की फाइल नहीं लगती।`
        : `${fileName} has no Vagrant.configure block, so it does not look like a Vagrantfile.`,
    );
    parts.push(readOnlyNote(language));
    if (warning) {
      parts.push(warning);
    }
    return parts.join(' ');
  }
  parts.push(
    hi
      ? `${fileName} एक vagrant फाइल है${info.apiVersion ? ` (API version ${info.apiVersion})` : ''}।`
      : `${fileName} is a Vagrantfile${info.apiVersion ? ` (API version ${info.apiVersion})` : ''}.`,
  );
  if (info.machines.length > 0) {
    const names = info.machines.map((m) => {
      const notes: string[] = [];
      if (m.primary) {
        notes.push(hi ? 'primary' : 'primary');
      }
      if (m.autostart === false) {
        notes.push(hi ? 'autostart बंद' : 'autostart off');
      }
      return notes.length > 0 ? `${m.name} (${notes.join(', ')})` : m.name!;
    });
    parts.push(
      hi
        ? `इसमें ${info.machines.length} machines हैं: ${capped(names, VAGRANT_LIST_CAP, language)}।`
        : `It defines ${info.machines.length} ${info.machines.length === 1 ? 'machine' : 'machines'}: ${capped(names, VAGRANT_LIST_CAP, language)}.`,
    );
    if (!machineIsEmpty(info.shared)) {
      parts.push(hi ? 'सबके लिए साझा setting:' : 'Shared by all machines:');
      parts.push(...machineSentences(info.shared, language));
    }
    for (const machine of info.machines.slice(0, VAGRANT_SMALL_CAP)) {
      const sentences = machineSentences(machine, language);
      if (sentences.length > 0) {
        parts.push(
          hi ? `Machine ${machine.name}:` : `Machine ${machine.name}:`,
          ...sentences,
        );
      } else {
        parts.push(
          hi
            ? `Machine ${machine.name} की अपनी कोई अलग setting नहीं है।`
            : `Machine ${machine.name} has no settings of its own.`,
        );
      }
    }
    if (info.machines.length > VAGRANT_SMALL_CAP) {
      parts.push(
        hi
          ? `और ${info.machines.length - VAGRANT_SMALL_CAP} machines और हैं।`
          : `And ${info.machines.length - VAGRANT_SMALL_CAP} more machines.`,
      );
    }
  } else {
    const sentences = machineSentences(info.shared, language);
    if (sentences.length > 0) {
      parts.push(...sentences);
    } else {
      parts.push(
        hi
          ? 'इसमें box, network या provisioner कुछ तय नहीं है।'
          : 'It sets no box, networks or provisioners.',
      );
    }
  }
  if (info.triggers > 0) {
    parts.push(
      hi
        ? `${info.triggers} triggers भी हैं।`
        : `It also has ${info.triggers} ${info.triggers === 1 ? 'trigger' : 'triggers'}.`,
    );
  }
  parts.push(readOnlyNote(language));
  if (warning) {
    parts.push(warning);
  }
  return parts.join(' ');
}

export function formatVagrantPorts(
  text: string,
  language: VagrantLanguage = 'en',
  fileName = 'Vagrantfile',
): string {
  const hi = language === 'hi';
  const info = parseVagrant(text);
  const warning = malformedWarning(info.malformed, language);
  const forwarded: string[] = [];
  const otherNetworks: string[] = [];
  const collect = (machine: VagrantMachine): void => {
    for (const network of machine.networks) {
      const label = machine.name
        ? `${machine.name}: ${networkLabel(network, language)}`
        : networkLabel(network, language);
      if (network.type === 'forwarded_port') {
        forwarded.push(label);
      } else {
        otherNetworks.push(label);
      }
    }
  };
  collect(info.shared);
  for (const machine of info.machines) {
    collect(machine);
  }
  const parts: string[] = [];
  if (forwarded.length === 0) {
    parts.push(
      hi
        ? `${fileName} कोई port forward नहीं करता।`
        : `${fileName} forwards no ports.`,
    );
    if (otherNetworks.length > 0) {
      parts.push(
        hi
          ? `दूसरे networks हैं: ${capped(otherNetworks, VAGRANT_SMALL_CAP, language)}।`
          : `It does have other networks: ${capped(otherNetworks, VAGRANT_SMALL_CAP, language)}.`,
      );
    }
  } else {
    parts.push(
      hi
        ? `${fileName} ${forwarded.length} ports forward करता है: ${capped(forwarded, VAGRANT_LIST_CAP, language)}।`
        : `${fileName} forwards ${forwarded.length} ${forwarded.length === 1 ? 'port' : 'ports'}: ${capped(forwarded, VAGRANT_LIST_CAP, language)}.`,
    );
  }
  parts.push(readOnlyNote(language));
  if (warning) {
    parts.push(warning);
  }
  return parts.join(' ');
}

export function formatVagrantProvisioners(
  text: string,
  language: VagrantLanguage = 'en',
  fileName = 'Vagrantfile',
): string {
  const hi = language === 'hi';
  const info = parseVagrant(text);
  const warning = malformedWarning(info.malformed, language);
  const groups: { machine?: string; provisioners: VagrantProvisioner[] }[] = [];
  if (info.shared.provisioners.length > 0) {
    groups.push({
      machine: info.machines.length > 0 ? undefined : undefined,
      provisioners: info.shared.provisioners,
    });
  }
  for (const machine of info.machines) {
    if (machine.provisioners.length > 0) {
      groups.push({ machine: machine.name, provisioners: machine.provisioners });
    }
  }
  const total = groups.reduce((sum, g) => sum + g.provisioners.length, 0);
  const parts: string[] = [];
  if (total === 0) {
    parts.push(
      hi
        ? `${fileName} में कोई provisioner नहीं है।`
        : `${fileName} runs no provisioners.`,
    );
  } else {
    parts.push(
      hi
        ? `${fileName} में ${total} provisioners हैं, इसी क्रम में:`
        : `${fileName} runs ${total} ${total === 1 ? 'provisioner' : 'provisioners'}, in this order:`,
    );
    for (const group of groups) {
      const labels = group.provisioners.map(
        (p, index) =>
          `${index + 1} ${provisionerLabel(p, language, true)}`,
      );
      const list = capped(labels, VAGRANT_LIST_CAP, language);
      if (group.machine) {
        parts.push(
          hi ? `Machine ${group.machine}: ${list}।` : `Machine ${group.machine}: ${list}.`,
        );
      } else if (info.machines.length > 0) {
        parts.push(hi ? `सबके लिए: ${list}।` : `For all machines: ${list}.`);
      } else {
        parts.push(`${list}${hi ? '।' : '.'}`);
      }
    }
  }
  parts.push(readOnlyNote(language));
  if (warning) {
    parts.push(warning);
  }
  return parts.join(' ');
}

export function formatVagrantNoFile(
  openName: string | undefined,
  language: VagrantLanguage = 'en',
): string {
  if (language === 'hi') {
    return openName
      ? `खुली फाइल ${openName} है, कोई Vagrantfile नहीं, और इस फोल्डर से project folder तक कोई Vagrantfile नहीं मिली। पहले वह फाइल खोलिए।`
      : 'कोई Vagrantfile नहीं मिली। पहले Vagrantfile खोलिए, फिर पूछिए।';
  }
  return openName
    ? `The open file is ${openName}, not a Vagrantfile, and I found no Vagrantfile beside it or up to the project folder. Open the Vagrantfile first.`
    : 'I found no Vagrantfile. Open a Vagrantfile first, then ask again.';
}

export function formatVagrantTooLarge(
  fileName: string,
  language: VagrantLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा।`
    : `${fileName} is over one megabyte, so I did not read it.`;
}
