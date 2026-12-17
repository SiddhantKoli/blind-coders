/**
 * JSON / JSONC / YAML structure navigation — pure TypeScript, no
 * VS Code dependency (loop 14, FEATURE AE).
 *
 * A sighted user scans indentation and braces to know which object
 * they are in; a blind user hears a flat stream of lines. This
 * module is the map: a small hand-written scanner (no dependency,
 * works offline) that turns a JSON/JSONC document (brace scanner,
 * strings and comments honoured, so a "}" inside a string never
 * closes an object) or a YAML document (indentation scanner, nested
 * maps and lists, quoted scalars, flow values, block scalars) into
 * a tree of key nodes with paths, lines and value kinds. On top of
 * the tree sit the spoken answers: the keys here, a jump to a named
 * key, a key's value (scalar spoken, object/array as type + size,
 * secret-looking values hidden, huge strings never dumped), the
 * key-path breadcrumb, and next/previous key at the same level.
 *
 * Anything that is not JSON/JSONC/YAML is refused honestly by the
 * handler (object literals in code are deliberately out of scope:
 * guessing where an object literal starts in arbitrary code would
 * mislead more than it helps), and malformed input is refused with
 * its line instead of being navigated as if it were fine.
 */

import { redactSecrets } from './redact';

export type JsonNavLanguage = 'en' | 'hi';
export type DataKind = 'json' | 'jsonc' | 'yaml';
export type DataValueKind =
  | 'object'
  | 'array'
  | 'string'
  | 'number'
  | 'boolean'
  | 'null';

export interface DataNode {
  /** Object key this node is the value of; undefined for root/items. */
  key?: string;
  /** Array index this node sits at; undefined for root/entries. */
  index?: number;
  /** Key path from the root, e.g. ['scripts', 'build'] or ['items', '[0]', 'name']. */
  path: string[];
  /** 0-based line where the key (or item / root value) starts. */
  line: number;
  /** 0-based column where the key (or item / root value) starts. */
  column: number;
  /** Column just past the key token, when this node has a key. */
  keyEndColumn?: number;
  /** 0-based line where the value ends. */
  endLine: number;
  /** Column just past the value on endLine. */
  endColumn: number;
  valueKind: DataValueKind;
  /** Decoded scalar text for string/number/boolean/null values. */
  scalar?: string;
  /** Entries for objects, items for arrays, empty otherwise. */
  children: DataNode[];
  parent?: DataNode;
}

export type ParsedData =
  | { ok: true; kind: DataKind; root: DataNode }
  | { ok: false; kind: DataKind; error: string; line: number };

/** Which data language a file is, by extension first, then language id. */
export function detectDataKind(
  fileName: string,
  languageId?: string,
): DataKind | undefined {
  const name = fileName.split(/[\\/]/).pop()?.toLowerCase() ?? '';
  if (name.endsWith('.jsonc')) {
    return 'jsonc';
  }
  if (name.endsWith('.json')) {
    return 'json';
  }
  if (name.endsWith('.yaml') || name.endsWith('.yml')) {
    return 'yaml';
  }
  if (languageId === 'jsonc') {
    return 'jsonc';
  }
  if (languageId === 'json') {
    return 'json';
  }
  if (languageId === 'yaml') {
    return 'yaml';
  }
  return undefined;
}

const SECRET_SEGMENTS = new Set([
  'token',
  'password',
  'passwd',
  'pwd',
  'secret',
  'credential',
  'credentials',
  'apikey',
  'auth',
  'authorization',
  'cookie',
  'session',
  'key',
]);

/**
 * Does this key name look like it holds a secret ("token",
 * "apiKey", "db_password", "privateKey")? Word segments only, so
 * "monkey" and "keyboard" are safe to speak. A bare "key" segment
 * counts: "api key" is exactly the value that must not be read out.
 */
export function isSecretKey(key: string | undefined): boolean {
  if (!key) {
    return false;
  }
  const segments = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return segments.some((segment) => SECRET_SEGMENTS.has(segment));
}

/** Spoken-name comparison form: "dev dependencies" ~ "devDependencies". */
export function normalizeKeyName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function makeNode(partial: Partial<DataNode> & { path: string[] }): DataNode {
  return {
    line: 0,
    column: 0,
    endLine: 0,
    endColumn: 0,
    valueKind: 'null',
    children: [],
    ...partial,
  };
}

/**
 * Nesting cap for every scanner. Real config files nest a handful of
 * levels; a generated/minified file can nest thousands, and the
 * recursive scanners used to die with an uncaught RangeError (stack
 * overflow) instead of refusing the file honestly. 200 is far past
 * any hand-written structure and far below the stack limit.
 */
const MAX_DATA_DEPTH = 200;

class DataParseError extends Error {
  constructor(
    message: string,
    readonly line: number,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// JSON / JSONC scanner
// ---------------------------------------------------------------------------

class JsonScanner {
  private pos = 0;
  private readonly lineStarts: number[] = [0];

  constructor(
    private readonly text: string,
    private readonly jsonc: boolean,
  ) {
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '\n') {
        this.lineStarts.push(i + 1);
      }
    }
  }

  private lineCol(offset: number): { line: number; column: number } {
    let lo = 0;
    let hi = this.lineStarts.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (this.lineStarts[mid] <= offset) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    return { line: lo, column: offset - this.lineStarts[lo] };
  }

  private fail(message: string, offset = this.pos): never {
    throw new DataParseError(message, this.lineCol(offset).line);
  }

  private skipSpace(): void {
    for (;;) {
      while (this.pos < this.text.length && /\s/.test(this.text[this.pos])) {
        this.pos++;
      }
      if (this.text.startsWith('//', this.pos) || this.text.startsWith('/*', this.pos)) {
        if (!this.jsonc) {
          this.fail('comments are not allowed in plain JSON');
        }
        if (this.text.startsWith('//', this.pos)) {
          const end = this.text.indexOf('\n', this.pos);
          this.pos = end === -1 ? this.text.length : end;
        } else {
          const end = this.text.indexOf('*/', this.pos + 2);
          if (end === -1) {
            this.fail('unterminated comment');
          }
          this.pos = end + 2;
        }
        continue;
      }
      return;
    }
  }

  private peek(): string {
    return this.text[this.pos] ?? '';
  }

  private parseString(): { value: string; end: number } {
    const start = this.pos;
    this.pos++; // opening quote
    while (this.pos < this.text.length) {
      const ch = this.text[this.pos];
      if (ch === '\\') {
        this.pos += 2;
        continue;
      }
      if (ch === '"') {
        this.pos++;
        try {
          return {
            value: JSON.parse(this.text.slice(start, this.pos)) as string,
            end: this.pos,
          };
        } catch {
          this.fail('invalid string escape', start);
        }
      }
      if (ch === '\n') {
        this.fail('unterminated string', start);
      }
      this.pos++;
    }
    this.fail('unterminated string', start);
  }

  /** Fill node's value fields from the value at the cursor. */
  private parseValue(node: DataNode): void {
    if (node.path.length > MAX_DATA_DEPTH) {
      this.fail(`nested more than ${MAX_DATA_DEPTH} levels deep`);
    }
    this.skipSpace();
    const start = this.pos;
    const ch = this.peek();
    if (ch === '{') {
      node.valueKind = 'object';
      this.pos++;
      this.skipSpace();
      if (this.peek() === '}') {
        this.pos++;
      } else {
        for (;;) {
          this.skipSpace();
          if (this.peek() !== '"') {
            this.fail('expected a quoted key in object');
          }
          const keyStart = this.pos;
          const { value: key, end: keyEnd } = this.parseString();
          const keyPlace = this.lineCol(keyStart);
          const child = makeNode({
            key,
            path: [...node.path, key],
            line: keyPlace.line,
            column: keyPlace.column,
            keyEndColumn: this.lineCol(keyEnd).column,
            parent: node,
          });
          this.skipSpace();
          if (this.peek() !== ':') {
            this.fail(`expected a colon after key "${key}"`);
          }
          this.pos++;
          this.parseValue(child);
          node.children.push(child);
          this.skipSpace();
          if (this.peek() === ',') {
            this.pos++;
            this.skipSpace();
            if (this.peek() === '}') {
              if (!this.jsonc) {
                this.fail('trailing comma in object');
              }
              this.pos++;
              break;
            }
            continue;
          }
          if (this.peek() === '}') {
            this.pos++;
            break;
          }
          this.fail('expected a comma or closing brace in object');
        }
      }
    } else if (ch === '[') {
      node.valueKind = 'array';
      this.pos++;
      this.skipSpace();
      if (this.peek() === ']') {
        this.pos++;
      } else {
        for (let index = 0; ; index++) {
          this.skipSpace();
          const place = this.lineCol(this.pos);
          const child = makeNode({
            index,
            path: [...node.path, `[${index}]`],
            line: place.line,
            column: place.column,
            parent: node,
          });
          this.parseValue(child);
          node.children.push(child);
          this.skipSpace();
          if (this.peek() === ',') {
            this.pos++;
            this.skipSpace();
            if (this.peek() === ']') {
              if (!this.jsonc) {
                this.fail('trailing comma in array');
              }
              this.pos++;
              break;
            }
            continue;
          }
          if (this.peek() === ']') {
            this.pos++;
            break;
          }
          this.fail('expected a comma or closing bracket in array');
        }
      }
    } else if (ch === '"') {
      node.valueKind = 'string';
      node.scalar = this.parseString().value;
    } else if (ch === '-' || /[0-9]/.test(ch)) {
      // Sticky match at the cursor: slicing the rest of the file
      // for every number made a large JSON file quadratic (a copy
      // of the remaining megabytes per number token).
      const numberRe = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
      numberRe.lastIndex = this.pos;
      const match = numberRe.exec(this.text);
      if (!match) {
        this.fail('invalid number', start);
      }
      node.valueKind = 'number';
      node.scalar = match[0];
      this.pos += match[0].length;
    } else if (this.text.startsWith('true', this.pos)) {
      node.valueKind = 'boolean';
      node.scalar = 'true';
      this.pos += 4;
    } else if (this.text.startsWith('false', this.pos)) {
      node.valueKind = 'boolean';
      node.scalar = 'false';
      this.pos += 5;
    } else if (this.text.startsWith('null', this.pos)) {
      node.valueKind = 'null';
      node.scalar = 'null';
      this.pos += 4;
    } else if (ch === '') {
      this.fail('unexpected end of file', start);
    } else {
      this.fail(`unexpected character "${ch}"`, start);
    }
    const end = this.lineCol(this.pos);
    node.endLine = end.line;
    node.endColumn = end.column;
  }

  parse(): DataNode {
    this.skipSpace();
    if (this.pos >= this.text.length) {
      this.fail('the file is empty', 0);
    }
    const place = this.lineCol(this.pos);
    const root = makeNode({ path: [], line: place.line, column: place.column });
    this.parseValue(root);
    this.skipSpace();
    if (this.pos < this.text.length) {
      this.fail('unexpected content after the top-level value');
    }
    return root;
  }
}

// ---------------------------------------------------------------------------
// YAML indentation scanner
// ---------------------------------------------------------------------------

interface YamlLine {
  /** 0-based source line. */
  line: number;
  indent: number;
  /** Content with indentation and trailing comment removed. */
  content: string;
}

/** Remove a trailing " # comment" outside quotes. */
function stripYamlComment(text: string): string {
  let single = false;
  let double = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (double) {
      if (ch === '\\') {
        i++;
      } else if (ch === '"') {
        double = false;
      }
    } else if (single) {
      if (ch === "'") {
        if (text[i + 1] === "'") {
          i++;
        } else {
          single = false;
        }
      }
    } else if (ch === '"') {
      double = true;
    } else if (ch === "'") {
      single = true;
    } else if (ch === '#' && (i === 0 || /\s/.test(text[i - 1]))) {
      return text.slice(0, i).replace(/\s+$/, '');
    }
  }
  return text.replace(/\s+$/, '');
}

function decodeYamlQuoted(token: string): string | undefined {
  if (token.startsWith('"') && token.endsWith('"') && token.length >= 2) {
    try {
      return JSON.parse(token) as string;
    } catch {
      return token.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
  }
  if (token.startsWith("'") && token.endsWith("'") && token.length >= 2) {
    return token.slice(1, -1).replace(/''/g, "'");
  }
  return undefined;
}

interface KeyMatch {
  key: string;
  /** Offset in content just past the key token. */
  keyEnd: number;
  /** Value text after the colon, trimmed of leading space. */
  rest: string;
  /** Offset in content where rest starts. */
  restStart: number;
}

/** "key: value" / "\"quoted key\": value" at the start of content. */
function matchYamlKey(content: string): KeyMatch | undefined {
  if (content.startsWith('"') || content.startsWith("'")) {
    const quote = content[0];
    let i = 1;
    while (i < content.length) {
      if (quote === '"' && content[i] === '\\') {
        i += 2;
        continue;
      }
      if (content[i] === quote) {
        if (quote === "'" && content[i + 1] === "'") {
          i += 2;
          continue;
        }
        break;
      }
      i++;
    }
    if (i >= content.length) {
      return undefined;
    }
    const key = decodeYamlQuoted(content.slice(0, i + 1));
    let j = i + 1;
    while (content[j] === ' ') {
      j++;
    }
    if (key === undefined || content[j] !== ':' || (j + 1 < content.length && content[j + 1] !== ' ')) {
      return undefined;
    }
    let restStart = j + 1;
    while (content[restStart] === ' ') {
      restStart++;
    }
    return { key, keyEnd: i + 1, rest: content.slice(restStart), restStart };
  }
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (ch === ':' && (i + 1 === content.length || content[i + 1] === ' ')) {
      const key = content.slice(0, i).trim();
      if (!key || /[\[\]{},]/.test(key)) {
        return undefined;
      }
      let restStart = i + 1;
      while (content[restStart] === ' ') {
        restStart++;
      }
      return { key, keyEnd: i, rest: content.slice(restStart), restStart };
    }
  }
  return undefined;
}

function classifyYamlScalar(token: string): { kind: DataValueKind; scalar: string } {
  const quoted = decodeYamlQuoted(token);
  if (quoted !== undefined) {
    return { kind: 'string', scalar: quoted };
  }
  if (/^(?:true|false)$/i.test(token)) {
    return { kind: 'boolean', scalar: token.toLowerCase() };
  }
  if (/^(?:null|~)$/i.test(token) || token === '') {
    return { kind: 'null', scalar: 'null' };
  }
  if (/^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(token)) {
    return { kind: 'number', scalar: token };
  }
  return { kind: 'string', scalar: token };
}

/** Net open flow brackets in text, ignoring quoted parts. */
function flowBalance(text: string): number {
  let depth = 0;
  let single = false;
  let double = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (double) {
      if (ch === '\\') {
        i++;
      } else if (ch === '"') {
        double = false;
      }
    } else if (single) {
      if (ch === "'") {
        single = false;
      }
    } else if (ch === '"') {
      double = true;
    } else if (ch === "'") {
      single = true;
    } else if (ch === '{' || ch === '[') {
      depth++;
    } else if (ch === '}' || ch === ']') {
      depth--;
    }
  }
  return depth;
}

/** Parse a YAML flow value "{a: 1, b: [2]}" / "[a, b]" into node. */
function parseYamlFlow(
  text: string,
  node: DataNode,
  line: number,
  column: number,
): void {
  let pos = 0;
  const fail = (message: string): never => {
    throw new DataParseError(message, line);
  };
  const skip = () => {
    while (text[pos] === ' ') {
      pos++;
    }
  };
  const parseFlow = (target: DataNode): void => {
    if (target.path.length > MAX_DATA_DEPTH) {
      fail(`nested more than ${MAX_DATA_DEPTH} levels deep`);
    }
    skip();
    const startColumn = column + pos;
    const ch = text[pos] ?? '';
    if (ch === '{') {
      target.valueKind = 'object';
      pos++;
      skip();
      if (text[pos] === '}') {
        pos++;
      } else {
        for (;;) {
          skip();
          const keyColumn = column + pos;
          let key: string;
          if (text[pos] === '"' || text[pos] === "'") {
            const quote = text[pos];
            let i = pos + 1;
            while (i < text.length && text[i] !== quote) {
              if (quote === '"' && text[i] === '\\') {
                i++;
              }
              i++;
            }
            if (i >= text.length) {
              fail('unterminated quoted key in flow mapping');
            }
            key = decodeYamlQuoted(text.slice(pos, i + 1)) ?? '';
            pos = i + 1;
          } else {
            const colon = text.indexOf(':', pos);
            if (colon === -1) {
              fail('expected a colon in flow mapping');
            }
            key = text.slice(pos, colon).trim();
            pos = colon;
          }
          if (!key) {
            fail('empty key in flow mapping');
          }
          skip();
          if (text[pos] !== ':') {
            fail(`expected a colon after key "${key}" in flow mapping`);
          }
          pos++;
          const child = makeNode({
            key,
            path: [...target.path, key],
            line,
            column: keyColumn,
            keyEndColumn: keyColumn + key.length,
            endLine: line,
            parent: target,
          });
          parseFlow(child);
          child.endLine = line;
          child.endColumn = column + pos;
          target.children.push(child);
          skip();
          if (text[pos] === ',') {
            pos++;
            continue;
          }
          if (text[pos] === '}') {
            pos++;
            break;
          }
          fail('expected a comma or closing brace in flow mapping');
        }
      }
    } else if (ch === '[') {
      target.valueKind = 'array';
      pos++;
      skip();
      if (text[pos] === ']') {
        pos++;
      } else {
        for (let index = 0; ; index++) {
          skip();
          const child = makeNode({
            index,
            path: [...target.path, `[${index}]`],
            line,
            column: column + pos,
            endLine: line,
            parent: target,
          });
          parseFlow(child);
          child.endLine = line;
          child.endColumn = column + pos;
          target.children.push(child);
          skip();
          if (text[pos] === ',') {
            pos++;
            continue;
          }
          if (text[pos] === ']') {
            pos++;
            break;
          }
          fail('expected a comma or closing bracket in flow sequence');
        }
      }
    } else if (ch === '"' || ch === "'") {
      let i = pos + 1;
      while (i < text.length && text[i] !== ch) {
        if (ch === '"' && text[i] === '\\') {
          i++;
        }
        i++;
      }
      if (i >= text.length) {
        fail('unterminated quoted string in flow value');
      }
      target.valueKind = 'string';
      target.scalar = decodeYamlQuoted(text.slice(pos, i + 1)) ?? '';
      pos = i + 1;
    } else {
      let i = pos;
      while (i < text.length && !',}]'.includes(text[i])) {
        i++;
      }
      const token = text.slice(pos, i).trim();
      if (!token) {
        fail('empty value in flow collection');
      }
      const classified = classifyYamlScalar(token);
      target.valueKind = classified.kind;
      target.scalar = classified.scalar;
      pos = i;
    }
    if (target.line === 0 && target.column === 0) {
      target.line = line;
      target.column = startColumn;
    }
    target.endLine = line;
    target.endColumn = column + pos;
  };
  parseFlow(node);
  skip();
  if (pos < text.length) {
    fail('unexpected content after flow value');
  }
}

class YamlScanner {
  private readonly lines: YamlLine[] = [];
  private idx = 0;

  constructor(text: string) {
    const rawLines = text.split(/\r?\n/);
    let sawContent = false;
    for (let i = 0; i < rawLines.length; i++) {
      const raw = rawLines[i];
      if (/^\t/.test(raw) || /^ +\t/.test(raw)) {
        throw new DataParseError('tab indentation is not allowed in YAML', i);
      }
      const indent = raw.length - raw.replace(/^ +/, '').length;
      const content = stripYamlComment(raw.slice(indent));
      if (!content) {
        continue;
      }
      if (content === '---') {
        if (sawContent) {
          throw new DataParseError(
            'multiple YAML documents in one file are not supported',
            i,
          );
        }
        continue;
      }
      if (content === '...') {
        continue;
      }
      sawContent = true;
      this.lines.push({ line: i, indent, content });
    }
  }

  private peek(): YamlLine | undefined {
    return this.lines[this.idx];
  }

  parse(): DataNode {
    if (this.lines.length === 0) {
      throw new DataParseError('the file is empty', 0);
    }
    const first = this.lines[0];
    const root = makeNode({ path: [], line: first.line, column: first.indent });
    this.parseBlock(root, first.indent);
    const leftover = this.peek();
    if (leftover) {
      throw new DataParseError(
        'unexpected indentation or content that does not fit the structure above',
        leftover.line,
      );
    }
    return root;
  }

  /** Fill node from the block starting at the current line. */
  private parseBlock(node: DataNode, indent: number): void {
    if (node.path.length > MAX_DATA_DEPTH) {
      throw new DataParseError(
        `nested more than ${MAX_DATA_DEPTH} levels deep`,
        node.line,
      );
    }
    const line = this.peek();
    if (!line || line.indent < indent) {
      node.valueKind = 'null';
      node.scalar = 'null';
      node.endLine = node.line;
      node.endColumn = node.column;
      return;
    }
    if (line.content === '-' || line.content.startsWith('- ')) {
      this.parseSequence(node, line.indent);
    } else if (matchYamlKey(line.content)) {
      this.parseMapping(node, line.indent);
    } else {
      // A lone scalar (possibly folded over more-indented lines).
      this.idx++;
      const parts = [line.content];
      node.endLine = line.line;
      node.endColumn = line.indent + line.content.length;
      while (this.peek() && this.peek()!.indent > indent) {
        const cont = this.lines[this.idx++];
        parts.push(cont.content);
        node.endLine = cont.line;
        node.endColumn = cont.indent + cont.content.length;
      }
      const classified = classifyYamlScalar(parts.join(' '));
      node.valueKind = classified.kind;
      node.scalar = classified.scalar;
    }
  }

  private parseMapping(
    node: DataNode,
    indent: number,
    firstEntry?: { line: YamlLine; content: string; column: number },
  ): void {
    if (node.path.length > MAX_DATA_DEPTH) {
      throw new DataParseError(
        `nested more than ${MAX_DATA_DEPTH} levels deep`,
        node.line,
      );
    }
    node.valueKind = 'object';
    let pending = firstEntry;
    for (;;) {
      let line: YamlLine;
      let content: string;
      let column: number;
      if (pending) {
        ({ line, content, column } = pending);
        pending = undefined;
      } else {
        const next = this.peek();
        if (!next || next.indent !== indent || !matchYamlKey(next.content)) {
          break;
        }
        line = next;
        content = next.content;
        column = next.indent;
        this.idx++;
      }
      const match = matchYamlKey(content)!;
      const child = makeNode({
        key: match.key,
        path: [...node.path, match.key],
        line: line.line,
        column,
        keyEndColumn: column + match.keyEnd,
        endLine: line.line,
        parent: node,
      });
      this.parseInlineOrNested(child, match, line, column, indent);
      node.children.push(child);
      node.endLine = child.endLine;
      node.endColumn = child.endColumn;
    }
    if (node.children.length === 0) {
      throw new DataParseError('expected a key in mapping', node.line);
    }
  }

  private parseSequence(node: DataNode, indent: number): void {
    if (node.path.length > MAX_DATA_DEPTH) {
      throw new DataParseError(
        `nested more than ${MAX_DATA_DEPTH} levels deep`,
        node.line,
      );
    }
    node.valueKind = 'array';
    for (let index = 0; ; index++) {
      const line = this.peek();
      if (
        !line ||
        line.indent !== indent ||
        !(line.content === '-' || line.content.startsWith('- '))
      ) {
        break;
      }
      this.idx++;
      const afterDash = line.content.slice(1);
      const itemContent = afterDash.replace(/^ +/, '');
      const itemColumn = indent + 1 + (afterDash.length - itemContent.length);
      const child = makeNode({
        index,
        path: [...node.path, `[${index}]`],
        line: line.line,
        column: indent,
        endLine: line.line,
        endColumn: indent + line.content.length,
        parent: node,
      });
      if (!itemContent) {
        const next = this.peek();
        if (next && next.indent > indent) {
          child.line = line.line;
          this.parseBlock(child, next.indent);
          child.line = line.line;
          child.column = indent;
        } else {
          child.valueKind = 'null';
          child.scalar = 'null';
        }
      } else if (itemContent === '-' || itemContent.startsWith('- ')) {
        // Nested sequence on the same line: rewind as a virtual line.
        this.lines.splice(this.idx, 0, {
          line: line.line,
          indent: itemColumn,
          content: itemContent,
        });
        this.parseSequence(child, itemColumn);
        child.line = line.line;
        child.column = indent;
      } else if (matchYamlKey(itemContent)) {
        this.parseMapping(child, itemColumn, {
          line,
          content: itemContent,
          column: itemColumn,
        });
        child.line = line.line;
        child.column = indent;
      } else {
        this.parseInlineValue(child, itemContent, line, itemColumn, indent);
      }
      node.children.push(child);
      node.endLine = child.endLine;
      node.endColumn = child.endColumn;
    }
  }

  /** A mapping entry's value: inline, block scalar, or nested block. */
  private parseInlineOrNested(
    child: DataNode,
    match: KeyMatch,
    line: YamlLine,
    column: number,
    mapIndent: number,
  ): void {
    let rest = match.rest;
    // Anchors and tags before the value ("key: &a 1", "key: !!str x")
    // do not change the structure; drop the token.
    rest = rest.replace(/^(?:&[\w-]+|![\w!/-]+)(?:\s+|$)/, '');
    if (!rest) {
      const next = this.peek();
      if (next && next.indent > mapIndent) {
        this.parseBlock(child, next.indent);
        child.line = line.line;
        child.column = column;
        child.keyEndColumn = column + match.keyEnd;
        return;
      }
      if (
        next &&
        next.indent === mapIndent &&
        (next.content === '-' || next.content.startsWith('- '))
      ) {
        // Indentless sequence under the key.
        this.parseSequence(child, mapIndent);
        child.line = line.line;
        child.column = column;
        child.keyEndColumn = column + match.keyEnd;
        return;
      }
      child.valueKind = 'null';
      child.scalar = 'null';
      child.endLine = line.line;
      child.endColumn = column + match.keyEnd + 1;
      return;
    }
    if (/^[|>][+-]?\d*$/.test(rest)) {
      // Block scalar: the more-indented lines below are the string.
      const folded = rest.startsWith('>');
      const parts: string[] = [];
      child.endLine = line.line;
      child.endColumn = column + match.restStart + rest.length;
      while (this.peek() && this.peek()!.indent > mapIndent) {
        const part = this.lines[this.idx++];
        parts.push(part.content);
        child.endLine = part.line;
        child.endColumn = part.indent + part.content.length;
      }
      child.valueKind = 'string';
      child.scalar = parts.join(folded ? ' ' : '\n');
      return;
    }
    this.parseInlineValue(
      child,
      rest,
      line,
      column + match.restStart + (match.rest.length - rest.length),
      mapIndent,
    );
    child.line = line.line;
    child.column = column;
    child.keyEndColumn = column + match.keyEnd;
  }

  /** An inline value on one line (flow, quoted, or plain scalar). */
  private parseInlineValue(
    node: DataNode,
    text: string,
    line: YamlLine,
    column: number,
    blockIndent: number,
  ): void {
    let value = text.replace(/^(?:&[\w-]+|![\w!/-]+)(?:\s+|$)/, '');
    if (value.startsWith('{') || value.startsWith('[')) {
      // Flow collections may span lines; join until balanced.
      let joined = value;
      let lastLine = line;
      while (flowBalance(joined) > 0) {
        const next = this.peek();
        if (!next) {
          throw new DataParseError('unterminated flow collection', line.line);
        }
        this.idx++;
        joined += ` ${next.content}`;
        lastLine = next;
      }
      if (flowBalance(joined) < 0) {
        throw new DataParseError('unbalanced flow collection', line.line);
      }
      parseYamlFlow(joined, node, line.line, column);
      node.endLine = lastLine.line;
      return;
    }
    if (
      (value.startsWith('"') && !(value.length >= 2 && value.endsWith('"'))) ||
      (value.startsWith("'") && !(value.length >= 2 && value.endsWith("'")))
    ) {
      throw new DataParseError('unterminated quoted string', line.line);
    }
    const classified = classifyYamlScalar(value);
    node.valueKind = classified.kind;
    node.scalar = classified.scalar;
    node.endLine = line.line;
    node.endColumn = column + value.length;
    // Plain scalars may fold onto more-indented continuation lines.
    if (classified.kind === 'string' && decodeYamlQuoted(value) === undefined) {
      while (this.peek() && this.peek()!.indent > blockIndent) {
        const cont = this.lines[this.idx++];
        node.scalar = `${node.scalar} ${cont.content}`;
        node.endLine = cont.line;
        node.endColumn = cont.indent + cont.content.length;
      }
    }
  }
}

/** Parse a JSON/JSONC/YAML document; malformed input is refused. */
export function parseDataDocument(text: string, kind: DataKind): ParsedData {
  try {
    const root =
      kind === 'yaml'
        ? new YamlScanner(text).parse()
        : new JsonScanner(text, kind === 'jsonc').parse();
    return { ok: true, kind, root };
  } catch (err) {
    if (err instanceof DataParseError) {
      return { ok: false, kind, error: err.message, line: err.line };
    }
    if (err instanceof RangeError) {
      // Belt and braces behind MAX_DATA_DEPTH: a stack overflow on
      // hostile nesting is a refusal, never a crash in the handler.
      return {
        ok: false,
        kind,
        error: `nested more than ${MAX_DATA_DEPTH} levels deep`,
        line: 0,
      };
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Cursor context, key lookup, stepping
// ---------------------------------------------------------------------------

function contains(node: DataNode, line: number, column: number): boolean {
  if (line < node.line || line > node.endLine) {
    return false;
  }
  if (line === node.line && column < node.column) {
    return false;
  }
  if (line === node.endLine && column > node.endColumn) {
    return false;
  }
  return true;
}

/** The deepest node whose span holds the cursor (root as fallback). */
export function deepestNodeAt(
  root: DataNode,
  line: number,
  column: number,
): DataNode {
  let node = root;
  for (;;) {
    const child = node.children.find((c) => contains(c, line, column));
    if (!child) {
      return node;
    }
    node = child;
  }
}

function onKeyToken(node: DataNode, line: number, column: number): boolean {
  return (
    node.key !== undefined &&
    line === node.line &&
    column >= node.column &&
    column <= (node.keyEndColumn ?? node.column)
  );
}

/**
 * The object whose keys are "here": inside an object's value (but
 * not on its key token, where "here" is the parent object), or the
 * parent object of the entry the cursor sits in. Undefined when the
 * cursor is in an array of scalars or a lone scalar.
 */
export function contextObjectAt(
  root: DataNode,
  line: number,
  column: number,
): DataNode | undefined {
  const deepest = deepestNodeAt(root, line, column);
  if (deepest.valueKind === 'object' && !onKeyToken(deepest, line, column)) {
    return deepest;
  }
  if (deepest.parent?.valueKind === 'object') {
    return deepest.parent;
  }
  if (deepest.valueKind === 'object') {
    return deepest;
  }
  return undefined;
}

/**
 * The object whose keys "list keys in this object" means. Like
 * contextObjectAt, except standing on an object-valued key itself
 * ("scripts": { … }) lists that object's keys — that is the object
 * the user just jumped to — while next/previous key still steps
 * between its siblings.
 */
export function keysContextAt(
  root: DataNode,
  line: number,
  column: number,
): DataNode | undefined {
  const deepest = deepestNodeAt(root, line, column);
  if (deepest.valueKind === 'object') {
    return deepest;
  }
  return contextObjectAt(root, line, column);
}

/** The entry of the context object the cursor is in, if any. */
function currentEntryAt(
  root: DataNode,
  line: number,
  column: number,
): { context: DataNode; entry?: DataNode } | undefined {
  const context = contextObjectAt(root, line, column);
  if (!context) {
    return undefined;
  }
  const deepest = deepestNodeAt(root, line, column);
  // Walk up from the deepest node to the child of the context object.
  let node: DataNode | undefined = deepest;
  while (node && node.parent !== context) {
    node = node.parent;
  }
  // Inside the context object's own value but in no entry (a blank
  // line between keys): no current entry, stepping starts at an edge.
  const entry = node && node !== context ? node : undefined;
  return { context, entry };
}

function allEntries(root: DataNode): DataNode[] {
  const out: DataNode[] = [];
  const walk = (node: DataNode) => {
    for (const child of node.children) {
      if (child.key !== undefined) {
        out.push(child);
      }
      walk(child);
    }
  };
  walk(root);
  return out;
}

/**
 * Find a key by spoken name. Preference: a key of the object the
 * cursor is in, then a descendant of it, then anywhere in the file.
 * "scripts.build" / "scripts > build" matches a path suffix, and
 * comparison ignores case and separators, so "dev dependencies"
 * finds devDependencies.
 */
export function findDataKey(
  root: DataNode,
  name: string,
  line: number,
  column: number,
): DataNode | undefined {
  const segments = name
    .split(/\s*(?:\.|>|\/)\s*/)
    .map(normalizeKeyName)
    .filter(Boolean);
  if (segments.length === 0) {
    return undefined;
  }
  const wanted = segments[segments.length - 1];
  const matches = allEntries(root).filter((entry) => {
    if (normalizeKeyName(entry.key!) !== wanted) {
      return false;
    }
    if (segments.length === 1) {
      return true;
    }
    const path = entry.path.map(normalizeKeyName);
    return segments.every(
      (segment, i) => path[path.length - segments.length + i] === segment,
    );
  });
  if (matches.length === 0) {
    // "value of the version key": the trailing word key is
    // scaffolding when no key actually ends in it ("api key" above
    // already matched apiKey, so it never reaches this fallback).
    const stripped = name.replace(/\s+key$/i, '');
    return stripped !== name
      ? findDataKey(root, stripped, line, column)
      : undefined;
  }
  const context = contextObjectAt(root, line, column);
  const tier = (entry: DataNode): number => {
    if (!context) {
      return 2;
    }
    if (entry.parent === context) {
      return 0;
    }
    let node: DataNode | undefined = entry;
    while (node) {
      if (node === context) {
        return 1;
      }
      node = node.parent;
    }
    return 2;
  };
  return [...matches].sort((a, b) => {
    const byTier = tier(a) - tier(b);
    if (byTier !== 0) {
      return byTier;
    }
    const exactA = a.key === name.trim() ? 0 : 1;
    const exactB = b.key === name.trim() ? 0 : 1;
    return exactA - exactB;
  })[0];
}

export type StepResult =
  | { ok: true; entry: DataNode }
  | { ok: false; reason: 'notObject' | 'empty' | 'edge'; entry?: DataNode };

/** Next/previous key at the same level as the cursor's entry. */
export function stepDataKey(
  root: DataNode,
  line: number,
  column: number,
  direction: 'next' | 'previous',
): StepResult {
  const current = currentEntryAt(root, line, column);
  if (!current) {
    return { ok: false, reason: 'notObject' };
  }
  const keys = current.context.children;
  if (keys.length === 0) {
    return { ok: false, reason: 'empty' };
  }
  if (!current.entry) {
    return {
      ok: true,
      entry: direction === 'next' ? keys[0] : keys[keys.length - 1],
    };
  }
  const index = keys.indexOf(current.entry);
  const target = index + (direction === 'next' ? 1 : -1);
  if (target < 0 || target >= keys.length) {
    return { ok: false, reason: 'edge', entry: current.entry };
  }
  return { ok: true, entry: keys[target] };
}

/** The entry whose value "what is the value of this key" means. */
export function entryAtCursor(
  root: DataNode,
  line: number,
  column: number,
): DataNode | undefined {
  const deepest = deepestNodeAt(root, line, column);
  let node: DataNode | undefined = deepest;
  while (node && node.key === undefined) {
    node = node.parent;
  }
  return node;
}

// ---------------------------------------------------------------------------
// Spoken formatting
// ---------------------------------------------------------------------------

const KEY_LIST_LIMIT = 20;
const SCALAR_SPEAK_LIMIT = 80;

function describeValue(node: DataNode, language: JsonNavLanguage): string {
  switch (node.valueKind) {
    case 'object': {
      const count = node.children.length;
      return language === 'hi'
        ? `object, ${count} ${count === 1 ? 'key' : 'keys'}`
        : `object with ${count} ${count === 1 ? 'key' : 'keys'}`;
    }
    case 'array': {
      const count = node.children.length;
      return language === 'hi'
        ? `array, ${count} ${count === 1 ? 'item' : 'items'}`
        : `array with ${count} ${count === 1 ? 'item' : 'items'}`;
    }
    default:
      return node.valueKind;
  }
}

function pathText(node: DataNode): string {
  return node.path.join(' > ');
}

/** "What keys are here" — the context object's keys with their kinds. */
export function formatDataKeys(
  context: DataNode,
  language: JsonNavLanguage = 'en',
): string {
  const where = context.path.length > 0 ? pathText(context) : undefined;
  if (context.children.length === 0) {
    return language === 'hi'
      ? `${where ?? 'यहाँ'} object खाली है, कोई key नहीं है।`
      : `${where ?? 'This object'} is empty, it has no keys.`;
  }
  const shown = context.children.slice(0, KEY_LIST_LIMIT);
  const list = shown
    .map((child) => `${child.key} (${describeValue(child, language)})`)
    .join(', ');
  const more = context.children.length - shown.length;
  if (language === 'hi') {
    const head = where
      ? `${where} में ${context.children.length} keys हैं`
      : `यहाँ ${context.children.length} keys हैं`;
    return `${head}: ${list}${more > 0 ? `, और ${more} और` : ''}।`;
  }
  const head = where
    ? `${where} has ${context.children.length} ${context.children.length === 1 ? 'key' : 'keys'}`
    : `Here there are ${context.children.length} ${context.children.length === 1 ? 'key' : 'keys'}`;
  return `${head}: ${list}${more > 0 ? `, and ${more} more` : ''}.`;
}

/** A key's value: scalar spoken, container as type + size, secrets hidden. */
export function formatDataValue(
  entry: DataNode,
  language: JsonNavLanguage = 'en',
): string {
  const name = entry.key ?? pathText(entry);
  const secret = isSecretKey(entry.key);
  if (secret && (entry.valueKind === 'string' || entry.valueKind === 'number')) {
    return language === 'hi'
      ? `${name} की value छिपी हुई है, सुरक्षा के लिए नहीं बताई जाएगी।`
      : `The value of ${name} is hidden, it looks like a secret, so I will not read it aloud.`;
  }
  if (entry.valueKind === 'object' || entry.valueKind === 'array') {
    const size = describeValue(entry, language);
    if (entry.valueKind === 'object' && !secret && entry.children.length > 0) {
      const names = entry.children
        .slice(0, 10)
        .map((child) => child.key)
        .join(', ');
      const more = entry.children.length - Math.min(10, entry.children.length);
      return language === 'hi'
        ? `${name} एक ${size} है: ${names}${more > 0 ? `, और ${more} और` : ''}।`
        : `${name} is an ${size}: ${names}${more > 0 ? `, and ${more} more` : ''}.`;
    }
    return language === 'hi'
      ? `${name} एक ${size} है।`
      : `${name} is an ${size}.`;
  }
  if (entry.valueKind === 'string') {
    const value = redactSecrets(entry.scalar ?? '', []);
    if (value.length > SCALAR_SPEAK_LIMIT) {
      const head = value.slice(0, 60);
      return language === 'hi'
        ? `${name} एक ${value.length} characters की string है, शुरुआत: "${head}"। पूरी value नहीं पढ़ी गई।`
        : `${name} is a string of ${value.length} characters, starting "${head}". I did not read the whole value.`;
    }
    return language === 'hi'
      ? `${name} की value "${value}" है।`
      : `The value of ${name} is "${value}".`;
  }
  return language === 'hi'
    ? `${name} की value ${entry.scalar} है।`
    : `The value of ${name} is ${entry.scalar}.`;
}

/** "Where am I in this JSON" — the key-path breadcrumb. */
export function formatDataWhereAmI(
  root: DataNode,
  line: number,
  column: number,
  language: JsonNavLanguage = 'en',
): string {
  const deepest = deepestNodeAt(root, line, column);
  const lineNumber = line + 1;
  if (deepest.path.length === 0) {
    const size = describeValue(root, language);
    return language === 'hi'
      ? `आप फ़ाइल के सबसे ऊपर के स्तर पर हैं, लाइन ${lineNumber}। यहाँ एक ${size} है।`
      : `You are at the top level of the file, line ${lineNumber}. It is ${/^[aeiou]/.test(size) ? 'an' : 'a'} ${size}.`;
  }
  const size = describeValue(deepest, language);
  const article = /^[aeiou]/.test(size) ? 'an' : 'a';
  return language === 'hi'
    ? `आप ${pathText(deepest)} पर हैं, लाइन ${lineNumber}। यह एक ${size} है।`
    : `You are at ${pathText(deepest)}, line ${lineNumber}. It is ${article} ${size}.`;
}

/** Landing announcement after jumping to a key. */
export function formatDataJump(
  entry: DataNode,
  language: JsonNavLanguage = 'en',
  step?: 'next' | 'previous',
): string {
  const size = describeValue(entry, language);
  const lineNumber = entry.line + 1;
  if (language === 'hi') {
    const lead =
      step === 'next'
        ? 'अगली key'
        : step === 'previous'
          ? 'पिछली key'
          : 'key';
    return `${lead} ${entry.key}, लाइन ${lineNumber}। यह एक ${size} है। रास्ता: ${pathText(entry)}।`;
  }
  const lead =
    step === 'next' ? 'Next key' : step === 'previous' ? 'Previous key' : 'Key';
  const article = /^[aeiou]/.test(size) ? 'an' : 'a';
  return `${lead} ${entry.key}, line ${lineNumber}. It is ${article} ${size}. Path: ${pathText(entry)}.`;
}

export type JsonNavFailure =
  | 'noFile'
  | 'notData'
  | 'malformed'
  | 'keyNotFound'
  | 'notObject'
  | 'empty'
  | 'edgeNext'
  | 'edgePrevious'
  | 'noEntry';

export function jsonNavFailure(
  failure: JsonNavFailure,
  language: JsonNavLanguage = 'en',
  detail?: string,
): string {
  if (language === 'hi') {
    switch (failure) {
      case 'noFile':
        return 'कोई फ़ाइल खुली नहीं है। पहले कोई JSON या YAML फ़ाइल खोलिए।';
      case 'notData':
        return `${detail ?? 'यह फ़ाइल'} JSON या YAML नहीं है, इसलिए keys की navigation यहाँ नहीं चलेगी। यह सिर्फ़ .json, .jsonc, .yaml और .yml फ़ाइलों में काम करती है।`;
      case 'malformed':
        return `यह फ़ाइल सही नहीं लग रही, इसलिए navigation नहीं की गई। ${detail ?? ''}`.trim();
      case 'keyNotFound':
        return `इस फ़ाइल में ${detail ?? 'वह'} नाम की कोई key नहीं मिली।`;
      case 'notObject':
        return 'आप किसी object के अंदर नहीं हैं, इसलिए यहाँ keys नहीं हैं।';
      case 'empty':
        return 'यह object खाली है, कोई key नहीं है।';
      case 'edgeNext':
        return `${detail ?? 'यह'} इस स्तर की आख़िरी key है, आगे कोई key नहीं है।`;
      case 'edgePrevious':
        return `${detail ?? 'यह'} इस स्तर की पहली key है, पीछे कोई key नहीं है।`;
      case 'noEntry':
        return 'आप किसी key पर नहीं हैं। पहले किसी key पर जाइए, या key का नाम कहिए।';
    }
  }
  switch (failure) {
    case 'noFile':
      return 'No file is open. Open a JSON or YAML file first.';
    case 'notData':
      return `${detail ?? 'This file'} is not JSON or YAML, so key navigation does not work here. It works in .json, .jsonc, .yaml and .yml files only.`;
    case 'malformed':
      return `This file does not parse, so I did not navigate it. ${detail ?? ''}`.trim();
    case 'keyNotFound':
      return `There is no key named ${detail ?? 'that'} in this file.`;
    case 'notObject':
      return 'You are not inside an object here, so there are no keys to list.';
    case 'empty':
      return 'This object is empty, it has no keys.';
    case 'edgeNext':
      return `${detail ?? 'This'} is the last key at this level, there is no next key.`;
    case 'edgePrevious':
      return `${detail ?? 'This'} is the first key at this level, there is no previous key.`;
    case 'noEntry':
      return 'You are not on a key. Move to a key first, or say the key name.';
  }
}
