/**
 * SQL query reader — pure TypeScript, no VS Code dependency, no AI,
 * and it NEVER executes SQL: there is no database connection here,
 * only a tokenizer and a shallow structural parser that describes
 * a statement out loud for a blind developer.
 *
 * What it reads: the statement type (select / insert / update /
 * delete / create / drop / truncate / alter), the tables involved,
 * the selected columns (or "all columns"), joins with type and a
 * capped spoken condition, where / group by / having / order by /
 * limit, and subqueries / CTEs counted and named. Destructive
 * statements (delete, drop, truncate, update with no where) are
 * flagged first, loudly.
 *
 * Safety rules baked into the rendering, not left to callers:
 * string literals are never spoken (a condition says "a text
 * value"), INSERT value rows are counted, never dumped, and every
 * spoken list and condition is capped with the rest counted.
 * Keywords inside strings and comments are not counted — the
 * tokenizer consumes both before any keyword scan runs.
 */

export type SqlLanguage = 'en' | 'hi';

export type SqlStatementType =
  | 'select'
  | 'insert'
  | 'update'
  | 'delete'
  | 'create'
  | 'drop'
  | 'truncate'
  | 'alter'
  | 'replace';

export interface SqlJoin {
  /** "left", "inner", "cross", … as spoken. */
  kind: string;
  table: string;
  /** Capped spoken ON/USING condition, when present. */
  condition?: string;
}

export interface SqlInfo {
  type: SqlStatementType;
  /** Real tables (CTE names excluded), deduplicated, in order. */
  tables: string[];
  /** Selected / inserted / updated / created columns, capped. */
  columns: string[];
  columnsTruncated: number;
  allColumns: boolean;
  distinct: boolean;
  joins: SqlJoin[];
  joinsTruncated: number;
  where?: string;
  groupBy?: string;
  having?: string;
  orderBy?: string;
  limit?: string;
  /** CTE names from a WITH clause, in order. */
  ctes: string[];
  subqueries: number;
  /** UNION / INTERSECT / EXCEPT at the top level. */
  combined: number;
  /** INSERT … VALUES row count; the values are never spoken. */
  valueRows?: number;
  /** Object kind for create/drop/alter: table, view, index, … */
  objectKind?: string;
  /** Statements after the first, by leading keyword. */
  extraStatements: string[];
  destructive: boolean;
  /** Why, in one clause, when destructive or merely modifying. */
  warning?: string;
  /** The same warning clause in Hindi, for Hindi answers. */
  warningHi?: string;
  modifies: boolean;
}

export type SqlParse =
  | { ok: true; info: SqlInfo }
  | { ok: false; error: string };

const STATEMENT_KEYWORDS = new Set([
  'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'CREATE', 'DROP',
  'TRUNCATE', 'ALTER', 'REPLACE', 'WITH',
]);

/** Words that can never be a bare table/column name in our scans. */
const CLAUSE_KEYWORDS = new Set([
  'WHERE', 'GROUP', 'HAVING', 'ORDER', 'LIMIT', 'OFFSET', 'FETCH',
  'UNION', 'INTERSECT', 'EXCEPT', 'JOIN', 'INNER', 'LEFT', 'RIGHT',
  'FULL', 'CROSS', 'NATURAL', 'ON', 'USING', 'SET', 'VALUES',
  'RETURNING', 'WINDOW', 'FOR', 'INTO', 'FROM', 'SELECT', 'AS',
  'AND', 'OR', 'NOT', 'WHEN', 'CASE', 'END', 'ELSE', 'THEN',
]);

interface Token {
  kind: 'word' | 'ident' | 'string' | 'number' | 'symbol' | 'param';
  /** Raw text; for ident, the unquoted name; for string, discarded. */
  text: string;
  upper: string;
  start: number;
  end: number;
}

/**
 * Tokenize SQL. Comments (-- , #, /* *\/) and string literals are
 * consumed here so no later scan can mistake their contents for
 * keywords. Quoted identifiers ("…", `…`, […]) keep their name.
 * String contents are thrown away at this point: nothing downstream
 * can speak a literal even by accident.
 */
export function tokenizeSql(sql: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const push = (
    kind: Token['kind'],
    text: string,
    start: number,
    end: number,
  ): void => {
    tokens.push({ kind, text, upper: text.toUpperCase(), start, end });
  };
  while (i < sql.length) {
    const ch = sql[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    // Comments: -- needs a following space (MySQL rule, and it keeps
    // "x--1" arithmetic intact), # is MySQL, /* */ is standard.
    if (
      (ch === '-' && sql[i + 1] === '-' && /[\s]/.test(sql[i + 2] ?? ' ')) ||
      ch === '#'
    ) {
      while (i < sql.length && sql[i] !== '\n') {
        i += 1;
      }
      continue;
    }
    if (ch === '/' && sql[i + 1] === '*') {
      const close = sql.indexOf('*/', i + 2);
      i = close === -1 ? sql.length : close + 2;
      continue;
    }
    // String literal: '' and \' escapes. Contents discarded.
    if (ch === "'") {
      const start = i;
      i += 1;
      while (i < sql.length) {
        if (sql[i] === '\\') {
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      push('string', '', start, i);
      continue;
    }
    // Postgres dollar-quoted string: $$…$$ or $tag$…$tag$.
    if (ch === '$') {
      const tag = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(sql.slice(i));
      if (tag) {
        const close = sql.indexOf(tag[0], i + tag[0].length);
        const end = close === -1 ? sql.length : close + tag[0].length;
        push('string', '', i, end);
        i = end;
        continue;
      }
      const param = /^\$[0-9]+/.exec(sql.slice(i));
      if (param) {
        push('param', param[0], i, i + param[0].length);
        i += param[0].length;
        continue;
      }
    }
    // Quoted identifiers: "…", `…`, […]. Doubled quote escapes.
    if (ch === '"' || ch === '`') {
      const start = i;
      i += 1;
      let name = '';
      while (i < sql.length) {
        if (sql[i] === ch) {
          if (sql[i + 1] === ch) {
            name += ch;
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        name += sql[i];
        i += 1;
      }
      push('ident', name, start, i);
      continue;
    }
    if (ch === '[') {
      const close = sql.indexOf(']', i + 1);
      const end = close === -1 ? sql.length : close + 1;
      push('ident', sql.slice(i + 1, close === -1 ? sql.length : close), i, end);
      i = end;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(sql[i + 1] ?? ''))) {
      const num = /^[0-9]*\.?[0-9]+(?:[eE][+-]?[0-9]+)?/.exec(sql.slice(i));
      const text = num ? num[0] : ch;
      push('number', text, i, i + text.length);
      i += text.length;
      continue;
    }
    if (/[A-Za-z_]/.test(ch) || ch.charCodeAt(0) > 127) {
      const word = /^[^\s(),;.=<>!+\-*/%|&^~?:'\"`\[\]{}#]+/.exec(sql.slice(i));
      const text = word ? word[0] : ch;
      push('word', text, i, i + text.length);
      i += text.length;
      continue;
    }
    if (ch === '?') {
      push('param', '?', i, i + 1);
      i += 1;
      continue;
    }
    if ((ch === ':' || ch === '@') && /[A-Za-z_]/.test(sql[i + 1] ?? '')) {
      const param = /^[:@][A-Za-z_][A-Za-z0-9_]*/.exec(sql.slice(i));
      if (param) {
        push('param', param[0], i, i + param[0].length);
        i += param[0].length;
        continue;
      }
    }
    const two = sql.slice(i, i + 2);
    if (['<=', '>=', '<>', '!=', '||', '::', ':='].includes(two)) {
      push('symbol', two, i, i + 2);
      i += 2;
      continue;
    }
    push('symbol', ch, i, i + 1);
    i += 1;
  }
  return tokens;
}

/** Paren depth before each token. */
function depthsOf(tokens: Token[]): number[] {
  const depths: number[] = [];
  let depth = 0;
  for (const token of tokens) {
    if (token.text === ')') {
      depth = Math.max(0, depth - 1);
    }
    depths.push(depth);
    if (token.text === '(') {
      depth += 1;
    }
  }
  return depths;
}

const OPERATOR_WORDS: Record<string, string> = {
  '=': 'equals',
  '<>': 'is not',
  '!=': 'is not',
  '<': 'less than',
  '>': 'greater than',
  '<=': 'at most',
  '>=': 'at least',
  '||': 'joined with',
  '+': 'plus',
  '-': 'minus',
  '/': 'divided by',
  '%': 'modulo',
};

const SPOKEN_KEYWORDS = new Set([
  'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'LIKE', 'ILIKE', 'BETWEEN',
  'EXISTS', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'AS', 'ASC',
  'DESC', 'TRUE', 'FALSE', 'DISTINCT', 'ALL', 'ANY', 'SOME',
]);

/**
 * Render tokens as capped spoken text. Strings become "a text
 * value" (their contents were discarded by the tokenizer anyway),
 * parameters "a parameter", operators become words.
 */
export function renderSqlTokens(tokens: Token[], maxTokens = 16): string {
  const capped = tokens.slice(0, maxTokens);
  const parts: string[] = [];
  for (let i = 0; i < capped.length; i += 1) {
    const token = capped[i];
    if (
      token.upper === 'COUNT' &&
      capped[i + 1]?.text === '(' &&
      capped[i + 2]?.text === '*' &&
      capped[i + 3]?.text === ')'
    ) {
      parts.push('count of all rows');
      i += 3;
      continue;
    }
    if (token.kind === 'string') {
      parts.push('a text value');
    } else if (token.kind === 'param') {
      parts.push('a parameter');
    } else if (token.kind === 'word' && SPOKEN_KEYWORDS.has(token.upper)) {
      parts.push(token.upper.toLowerCase());
    } else if (token.text === '*') {
      parts.push('all columns');
    } else if (OPERATOR_WORDS[token.text]) {
      parts.push(OPERATOR_WORDS[token.text]);
    } else if (token.text === '.') {
      // Glue qualified names: users . id -> users.id
      if (parts.length > 0 && capped[i + 1]) {
        parts[parts.length - 1] += `.${capped[i + 1].text}`;
        i += 1;
      }
    } else if (token.text === ',') {
      if (parts.length > 0) {
        parts[parts.length - 1] += ',';
      }
    } else if (token.text === '(') {
      if (parts.length > 0) {
        parts[parts.length - 1] += '(';
      } else {
        parts.push('(');
      }
    } else if (token.text === ')') {
      if (parts.length > 0) {
        parts[parts.length - 1] += ')';
      }
    } else {
      parts.push(token.text);
    }
  }
  let rendered = parts.join(' ').replace(/\s+/g, ' ').trim();
  if (tokens.length > maxTokens) {
    rendered += ', and more';
  }
  return rendered;
}

/** Split token range by commas at the range's own depth. */
function splitTopLevel(
  tokens: Token[],
  depths: number[],
  from: number,
  to: number,
): Array<[number, number]> {
  const parts: Array<[number, number]> = [];
  if (from >= to) {
    return parts;
  }
  const base = depths[from];
  let start = from;
  for (let i = from; i < to; i += 1) {
    if (tokens[i].text === ',' && depths[i] === base) {
      parts.push([start, i]);
      start = i + 1;
    }
  }
  parts.push([start, to]);
  return parts.filter(([a, b]) => a < b);
}

function isKeyword(token: Token | undefined, word: string): boolean {
  return token?.kind === 'word' && token.upper === word;
}

function isNameToken(token: Token | undefined): boolean {
  if (!token) {
    return false;
  }
  if (token.kind === 'ident') {
    return token.text.length > 0;
  }
  return token.kind === 'word' && !CLAUSE_KEYWORDS.has(token.upper);
}

/**
 * Read a table reference at index i: a possibly schema-qualified
 * name, or a parenthesised subquery. Returns the spoken name
 * (undefined for a subquery) and the index just past it, before
 * any alias.
 */
function readTableRef(
  tokens: Token[],
  depths: number[],
  i: number,
): { name?: string; subquery: boolean; next: number } | undefined {
  const token = tokens[i];
  if (!token) {
    return undefined;
  }
  if (token.text === '(') {
    let j = i + 1;
    while (j < tokens.length && !(tokens[j].text === ')' && depths[j] === depths[i])) {
      j += 1;
    }
    return { subquery: true, next: Math.min(j + 1, tokens.length) };
  }
  if (!isNameToken(token)) {
    return undefined;
  }
  let name = token.text;
  let j = i + 1;
  // schema.table, catalog.schema.table
  while (
    tokens[j]?.text === '.' &&
    (isNameToken(tokens[j + 1]) || tokens[j + 1]?.text === '*')
  ) {
    name += `.${tokens[j + 1].text}`;
    j += 2;
  }
  return { name, subquery: false, next: j };
}

/** Skip an optional [AS] alias after a table reference. */
function skipAlias(tokens: Token[], i: number): number {
  if (tokens[i]?.upper === 'AS' && isNameToken(tokens[i + 1])) {
    return i + 2;
  }
  if (isNameToken(tokens[i]) && tokens[i].kind !== 'word') {
    return i + 1;
  }
  if (
    tokens[i]?.kind === 'word' &&
    !CLAUSE_KEYWORDS.has(tokens[i].upper) &&
    !STATEMENT_KEYWORDS.has(tokens[i].upper)
  ) {
    return i + 1;
  }
  return i;
}

const MAX_COLUMNS = 12;
const MAX_JOINS = 6;

/** Parse one SQL statement (the first, if several) into SqlInfo. */
export function parseSql(sql: string): SqlParse {
  const all = tokenizeSql(sql);
  if (all.length === 0) {
    return { ok: false, error: 'empty' };
  }
  const allDepths = depthsOf(all);
  // Split statements on top-level semicolons; explain the first,
  // but remember the rest so a destructive tail is still flagged.
  const segments: Array<[number, number]> = [];
  let segStart = 0;
  for (let i = 0; i < all.length; i += 1) {
    if (all[i].text === ';' && allDepths[i] === 0) {
      if (segStart < i) {
        segments.push([segStart, i]);
      }
      segStart = i + 1;
    }
  }
  if (segStart < all.length) {
    segments.push([segStart, all.length]);
  }
  if (segments.length === 0) {
    return { ok: false, error: 'empty' };
  }
  const [from, to] = segments[0];
  const tokens = all.slice(from, to);
  const depths = depthsOf(tokens);
  const extraStatements = segments.slice(1).map(([a]) => {
    const first = all[a];
    return first ? first.upper.toLowerCase() : 'statement';
  });

  // CTEs: WITH [RECURSIVE] name [(cols)] AS ( … ) [, …] <main>
  const ctes: string[] = [];
  const cteParens = new Set<number>();
  let mainStart = 0;
  if (tokens[0]?.upper === 'WITH') {
    let i = 1;
    if (tokens[i]?.upper === 'RECURSIVE') {
      i += 1;
    }
    for (;;) {
      if (!isNameToken(tokens[i])) {
        break;
      }
      ctes.push(tokens[i].text);
      i += 1;
      if (tokens[i]?.text === '(') {
        // Optional CTE column list.
        let j = i + 1;
        while (j < tokens.length && !(tokens[j].text === ')' && depths[j] === depths[i])) {
          j += 1;
        }
        i = j + 1;
      }
      if (tokens[i]?.upper === 'AS') {
        i += 1;
      }
      if (tokens[i]?.text === '(') {
        cteParens.add(i);
        let j = i + 1;
        while (j < tokens.length && !(tokens[j].text === ')' && depths[j] === depths[i])) {
          j += 1;
        }
        i = j + 1;
      }
      if (tokens[i]?.text === ',') {
        i += 1;
        continue;
      }
      break;
    }
    mainStart = i;
  }

  // "(SELECT …) UNION …" starts with a paren.
  let head = mainStart;
  while (tokens[head]?.text === '(') {
    head += 1;
  }
  const headWord = tokens[head]?.kind === 'word' ? tokens[head].upper : '';
  const typeMap: Record<string, SqlStatementType> = {
    SELECT: 'select',
    INSERT: 'insert',
    UPDATE: 'update',
    DELETE: 'delete',
    CREATE: 'create',
    DROP: 'drop',
    TRUNCATE: 'truncate',
    ALTER: 'alter',
    REPLACE: 'replace',
  };
  const type = typeMap[headWord];
  if (!type) {
    return {
      ok: false,
      error: `unsupported:${(tokens[head]?.text ?? '').slice(0, 24)}`,
    };
  }

  const cteNames = new Set(ctes.map((name) => name.toLowerCase()));
  const tables: string[] = [];
  const seenTables = new Set<string>();
  const addTable = (name: string | undefined): void => {
    if (!name) {
      return;
    }
    const bare = name.split('.').pop() ?? name;
    if (!name.includes('.') && cteNames.has(bare.toLowerCase())) {
      return;
    }
    const key = name.toLowerCase();
    if (!seenTables.has(key)) {
      seenTables.add(key);
      tables.push(name);
    }
  };

  // Object kind + target for create/drop/truncate/alter.
  let objectKind: string | undefined;
  if (['create', 'drop', 'truncate', 'alter'].includes(type)) {
    let i = head + 1;
    // CREATE OR REPLACE / TEMP / TEMPORARY / UNLOGGED / UNIQUE
    while (
      ['OR', 'REPLACE', 'TEMP', 'TEMPORARY', 'UNLOGGED', 'UNIQUE'].includes(
        tokens[i]?.upper ?? '',
      )
    ) {
      i += 1;
    }
    if (tokens[i]?.kind === 'word') {
      objectKind = tokens[i].upper.toLowerCase();
      i += 1;
    }
    if (tokens[i]?.upper === 'IF') {
      i += 1;
      if (tokens[i]?.upper === 'NOT') {
        i += 1;
      }
      if (tokens[i]?.upper === 'EXISTS') {
        i += 1;
      }
    }
    // Comma list for DROP TABLE a, b.
    for (;;) {
      const ref = readTableRef(tokens, depths, i);
      if (!ref) {
        break;
      }
      if (objectKind === 'table' || type === 'truncate' || !objectKind) {
        addTable(ref.name);
      } else if (ref.name && !tables.length) {
        // e.g. DROP VIEW v: name it as the object, via tables list
        // only for table-like objects; views speak through tables
        // too so "what tables" still answers something honest.
        addTable(ref.name);
      }
      i = skipAlias(tokens, ref.next);
      if (tokens[i]?.text === ',' && depths[i] === 0) {
        i += 1;
        continue;
      }
      break;
    }
    // CREATE INDEX name ON table (cols)
    if (objectKind === 'index') {
      for (let j = head; j < tokens.length; j += 1) {
        if (tokens[j].upper === 'ON' && depths[j] === 0) {
          addTable(readTableRef(tokens, depths, j + 1)?.name);
          break;
        }
      }
    }
  }

  // Tables from FROM / JOIN / INTO / REFERENCES, at any depth, so
  // subquery tables are included. FROM takes a comma list.
  for (let i = 0; i < tokens.length; i += 1) {
    const upper = tokens[i].upper;
    if (tokens[i].kind !== 'word') {
      continue;
    }
    if (upper === 'FROM' || upper === 'REFERENCES') {
      let j = i + 1;
      for (;;) {
        const ref = readTableRef(tokens, depths, j);
        if (!ref) {
          break;
        }
        addTable(ref.name);
        j = skipAlias(tokens, ref.next);
        if (tokens[j]?.text === ',' && depths[j] === depths[i]) {
          j += 1;
          continue;
        }
        break;
      }
    } else if (upper === 'JOIN' || upper === 'INTO') {
      const ref = readTableRef(tokens, depths, i + 1);
      if (ref) {
        addTable(ref.name);
      }
    }
  }
  // UPDATE target (also MySQL's comma list).
  if (type === 'update') {
    let j = head + 1;
    for (;;) {
      const ref = readTableRef(tokens, depths, j);
      if (!ref) {
        break;
      }
      addTable(ref.name);
      j = skipAlias(tokens, ref.next);
      if (tokens[j]?.text === ',' && depths[j] === 0) {
        j += 1;
        continue;
      }
      break;
    }
  }

  // Main SELECT (top level, after any CTE) drives columns/clauses.
  let selectAt = -1;
  for (let i = mainStart; i < tokens.length; i += 1) {
    if (isKeyword(tokens[i], 'SELECT') && depths[i] === 0) {
      selectAt = i;
      break;
    }
  }
  if (selectAt === -1 && type === 'select') {
    for (let i = 0; i < tokens.length; i += 1) {
      if (isKeyword(tokens[i], 'SELECT')) {
        selectAt = i;
        break;
      }
    }
  }

  const clauseEnd = (start: number, stops: Set<string>): number => {
    for (let i = start; i < tokens.length; i += 1) {
      if (depths[i] === 0 && tokens[i].kind === 'word' && stops.has(tokens[i].upper)) {
        return i;
      }
    }
    return tokens.length;
  };
  const CLAUSE_STOPS = new Set([
    'WHERE', 'GROUP', 'HAVING', 'ORDER', 'LIMIT', 'OFFSET', 'FETCH',
    'UNION', 'INTERSECT', 'EXCEPT', 'RETURNING', 'WINDOW', 'FOR',
  ]);
  const findClause = (keyword: string): number => {
    for (let i = mainStart; i < tokens.length; i += 1) {
      if (isKeyword(tokens[i], keyword) && depths[i] === 0) {
        return i;
      }
    }
    return -1;
  };

  let columns: string[] = [];
  let columnsTruncated = 0;
  let allColumns = false;
  let distinct = false;
  const capColumns = (rendered: string[]): void => {
    columns = rendered.slice(0, MAX_COLUMNS);
    columnsTruncated = Math.max(0, rendered.length - MAX_COLUMNS);
  };

  if (selectAt >= 0 && ['select', 'insert', 'replace', 'create'].includes(type)) {
    let listStart = selectAt + 1;
    if (tokens[listStart]?.upper === 'DISTINCT') {
      distinct = true;
      listStart += 1;
    } else if (tokens[listStart]?.upper === 'ALL') {
      listStart += 1;
    }
    const listEnd = clauseEnd(listStart, new Set([...CLAUSE_STOPS, 'FROM', 'INTO']));
    const items = splitTopLevel(tokens, depths, listStart, listEnd);
    const rendered = items.map(([a, b]) => {
      const item = tokens.slice(a, b);
      if (item.length === 1 && item[0].text === '*') {
        allColumns = true;
        return 'all columns';
      }
      if (
        item.length === 3 &&
        item[1].text === '.' &&
        item[2].text === '*'
      ) {
        allColumns = true;
        return `all columns of ${item[0].text}`;
      }
      return renderSqlTokens(item, 8);
    });
    capColumns(rendered);
  }

  // INSERT column list + VALUES row count (values never rendered).
  let valueRows: number | undefined;
  if (type === 'insert' || type === 'replace') {
    const intoAt = findClause('INTO');
    if (intoAt >= 0) {
      const ref = readTableRef(tokens, depths, intoAt + 1);
      if (ref && tokens[ref.next]?.text === '(') {
        const open = ref.next;
        let close = open + 1;
        while (
          close < tokens.length &&
          !(tokens[close].text === ')' && depths[close] === depths[open])
        ) {
          close += 1;
        }
        const items = splitTopLevel(tokens, depths, open + 1, close);
        capColumns(
          items.map(([a, b]) => renderSqlTokens(tokens.slice(a, b), 3)),
        );
      }
    }
    const valuesAt = findClause('VALUES');
    if (valuesAt >= 0) {
      valueRows = 0;
      for (let i = valuesAt + 1; i < tokens.length; i += 1) {
        if (tokens[i].text === '(' && depths[i] === 0) {
          valueRows += 1;
        }
        if (depths[i] === 0 && ['RETURNING', 'ON'].includes(tokens[i].upper)) {
          break;
        }
      }
    }
  }

  // UPDATE … SET col = …, col2 = …
  if (type === 'update') {
    const setAt = findClause('SET');
    if (setAt >= 0) {
      const setEnd = clauseEnd(setAt + 1, CLAUSE_STOPS);
      const items = splitTopLevel(tokens, depths, setAt + 1, setEnd);
      capColumns(
        items.map(([a, b]) => {
          let eq = b;
          for (let i = a; i < b; i += 1) {
            if (tokens[i].text === '=' && depths[i] === 0) {
              eq = i;
              break;
            }
          }
          return renderSqlTokens(tokens.slice(a, eq), 3);
        }),
      );
    }
  }

  // CREATE TABLE name (col type, col2 type, PRIMARY KEY …)
  if (type === 'create' && objectKind === 'table') {
    for (let i = head; i < tokens.length; i += 1) {
      if (tokens[i].text === '(' && depths[i] === 0) {
        let close = i + 1;
        while (
          close < tokens.length &&
          !(tokens[close].text === ')' && depths[close] === 0)
        ) {
          close += 1;
        }
        const items = splitTopLevel(tokens, depths, i + 1, close);
        const names: string[] = [];
        for (const [a] of items) {
          const first = tokens[a];
          if (
            isNameToken(first) &&
            !['PRIMARY', 'FOREIGN', 'UNIQUE', 'CHECK', 'CONSTRAINT', 'KEY', 'INDEX'].includes(
              first.upper,
            )
          ) {
            names.push(first.text);
          }
        }
        if (names.length > 0) {
          capColumns(names);
        }
        break;
      }
      if (tokens[i].upper === 'AS' && depths[i] === 0) {
        break; // CREATE TABLE … AS SELECT: columns come from select
      }
    }
  }

  // Joins, at any depth, with type and capped condition.
  const joins: SqlJoin[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    if (!isKeyword(tokens[i], 'JOIN')) {
      continue;
    }
    let kind = 'inner';
    const before = [tokens[i - 2]?.upper, tokens[i - 1]?.upper];
    if (before.includes('LEFT')) {
      kind = 'left';
    } else if (before.includes('RIGHT')) {
      kind = 'right';
    } else if (before.includes('FULL')) {
      kind = 'full outer';
    } else if (before.includes('CROSS')) {
      kind = 'cross';
    } else if (before.includes('NATURAL')) {
      kind = 'natural';
    }
    const ref = readTableRef(tokens, depths, i + 1);
    const table = ref?.name ?? 'a subquery';
    let condition: string | undefined;
    let j = ref ? skipAlias(tokens, ref.next) : i + 1;
    if (tokens[j]?.upper === 'ON') {
      const condStart = j + 1;
      let condEnd = condStart;
      while (condEnd < tokens.length) {
        const t = tokens[condEnd];
        if (depths[condEnd] < depths[i]) {
          break;
        }
        if (depths[condEnd] === depths[i]) {
          if (t.kind === 'word' && (CLAUSE_STOPS.has(t.upper) || t.upper === 'JOIN')) {
            break;
          }
          if (
            ['LEFT', 'RIGHT', 'FULL', 'INNER', 'CROSS', 'NATURAL'].includes(
              t.upper,
            ) &&
            tokens.slice(condEnd, condEnd + 3).some((x) => isKeyword(x, 'JOIN'))
          ) {
            break;
          }
          if (t.text === ',') {
            break;
          }
        }
        condEnd += 1;
      }
      condition = renderSqlTokens(tokens.slice(condStart, condEnd), 14);
    } else if (tokens[j]?.upper === 'USING' && tokens[j + 1]?.text === '(') {
      let close = j + 2;
      while (
        close < tokens.length &&
        !(tokens[close].text === ')' && depths[close] === depths[j + 1])
      ) {
        close += 1;
      }
      condition = `matching ${renderSqlTokens(tokens.slice(j + 2, close), 8)}`;
    }
    joins.push({ kind, table, condition });
  }

  const clauseText = (
    keyword: string,
    skipWords: string[] = [],
  ): string | undefined => {
    const at = findClause(keyword);
    if (at < 0) {
      return undefined;
    }
    let start = at + 1;
    while (skipWords.includes(tokens[start]?.upper ?? '')) {
      start += 1;
    }
    const end = clauseEnd(start, CLAUSE_STOPS);
    if (end <= start) {
      return undefined;
    }
    return renderSqlTokens(tokens.slice(start, end), 16);
  };

  const where = clauseText('WHERE');
  const having = clauseText('HAVING');
  const groupBy = clauseText('GROUP', ['BY']);
  const orderBy = clauseText('ORDER', ['BY']);
  let limit: string | undefined;
  const limitAt = findClause('LIMIT');
  if (limitAt >= 0) {
    const value = tokens[limitAt + 1];
    if (value?.kind === 'number') {
      limit = value.text;
    } else if (value?.upper === 'ALL') {
      limit = 'all';
    } else if (value?.kind === 'param') {
      limit = 'a parameter';
    }
  }

  // Subqueries: '(' SELECT/WITH, excluding CTE bodies.
  let subqueries = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    if (
      tokens[i].text === '(' &&
      !cteParens.has(i) &&
      ['SELECT', 'WITH'].includes(tokens[i + 1]?.upper ?? '')
    ) {
      subqueries += 1;
    }
  }
  let combined = 0;
  for (let i = mainStart; i < tokens.length; i += 1) {
    if (
      depths[i] === 0 &&
      ['UNION', 'INTERSECT', 'EXCEPT'].includes(tokens[i].upper)
    ) {
      combined += 1;
    }
  }

  // Destructive verdict. Delete/drop/truncate always; update only
  // when it has no WHERE to limit it. ALTER … DROP … destroys too.
  let destructive = false;
  let modifies = false;
  let warning: string | undefined;
  let warningHi: string | undefined;
  const firstTable = tables[0] ?? 'the table';
  if (type === 'drop') {
    destructive = true;
    warning = `it permanently removes the ${objectKind ?? 'object'} ${firstTable} and its data`;
    warningHi = `यह ${firstTable} ${objectKind ?? 'object'} को उसके data समेत हमेशा के लिए हटा देती है`;
  } else if (type === 'truncate') {
    destructive = true;
    warning = `it removes every row from ${firstTable} at once`;
    warningHi = `यह ${firstTable} की सारी rows एक साथ हटा देती है`;
  } else if (type === 'delete') {
    destructive = true;
    warning = where
      ? `it deletes the matching rows from ${firstTable}`
      : `it has no where clause, so it deletes every row in ${firstTable}`;
    warningHi = where
      ? `यह ${firstTable} से शर्त से मिलती rows हटाती है`
      : `इसमें where clause नहीं है, इसलिए यह ${firstTable} की हर row हटा देती है`;
  } else if (type === 'update' && !where) {
    destructive = true;
    modifies = true;
    warning = `it has no where clause, so it changes every row in ${firstTable}`;
    warningHi = `इसमें where clause नहीं है, इसलिए यह ${firstTable} की हर row बदल देती है`;
  } else if (type === 'alter') {
    modifies = true;
    const drops = tokens.some(
      (t, idx) => isKeyword(t, 'DROP') && idx > head && depths[idx] === 0,
    );
    if (drops) {
      destructive = true;
      warning = `it drops part of ${firstTable}, and that data is lost`;
      warningHi = `यह ${firstTable} का एक हिस्सा हटा देती है, और वह data खो जाता है`;
    } else {
      warning = `it changes the structure of ${firstTable}`;
      warningHi = `यह ${firstTable} की बनावट बदलती है`;
    }
  } else if (type === 'update' || type === 'replace') {
    modifies = true;
    warning =
      type === 'update'
        ? `it changes the matching rows in ${firstTable}`
        : `it inserts into ${firstTable}, replacing any row with the same key`;
    warningHi =
      type === 'update'
        ? `यह ${firstTable} में शर्त से मिलती rows बदलती है`
        : `यह ${firstTable} में row जोड़ती है, और उसी key वाली पुरानी row बदल देती है`;
  } else if (type === 'insert') {
    modifies = true;
  }
  // A destructive statement hiding after the first still counts.
  const extraDestructive = extraStatements.filter((s) =>
    ['delete', 'drop', 'truncate'].includes(s),
  );
  if (extraDestructive.length > 0 && !destructive) {
    destructive = true;
    warning = `a later statement in this text is a ${extraDestructive[0]}, which destroys data`;
    warningHi = `इस text में बाद का एक statement ${extraDestructive[0].toUpperCase()} है, जो data नष्ट करता है`;
  }

  return {
    ok: true,
    info: {
      type,
      tables,
      columns,
      columnsTruncated,
      allColumns,
      distinct,
      joins: joins.slice(0, MAX_JOINS),
      joinsTruncated: Math.max(0, joins.length - MAX_JOINS),
      where,
      groupBy,
      having,
      orderBy,
      limit,
      ctes,
      subqueries,
      combined,
      valueRows,
      objectKind,
      extraStatements,
      destructive,
      warning,
      warningHi,
      modifies,
    },
  };
}

/** Does this text start like a SQL statement we can describe? */
export function looksLikeSql(text: string): boolean {
  const tokens = tokenizeSql(text.slice(0, 400));
  let i = 0;
  while (tokens[i]?.text === '(') {
    i += 1;
  }
  return STATEMENT_KEYWORDS.has(tokens[i]?.upper ?? '');
}

interface StringSpan {
  start: number;
  end: number;
  content: string;
}

/**
 * Scan code text for string literals ('…', "…", `…` templates),
 * returning their unescaped contents. Template interpolations
 * become "?" so the SQL parser sees a parameter where code would
 * splice a value in. Comments are skipped so a quote inside one
 * cannot start a phantom string.
 */
export function scanCodeStrings(text: string): StringSpan[] {
  const spans: StringSpan[] = [];
  let i = 0;
  const unescape = (raw: string): string =>
    raw.replace(/\\(.)/g, (_m, c: string) =>
      c === 'n' ? '\n' : c === 't' ? '\t' : c === 'r' ? '\r' : c,
    );
  while (i < text.length) {
    const ch = text[i];
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') {
        i += 1;
      }
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      i = close === -1 ? text.length : close + 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      const start = i;
      i += 1;
      let raw = '';
      while (i < text.length) {
        const c = text[i];
        if (c === '\\') {
          raw += text.slice(i, i + 2);
          i += 2;
          continue;
        }
        if (quote === '`' && c === '$' && text[i + 1] === '{') {
          // Skip the interpolation, honouring nested braces/strings.
          let depth = 1;
          i += 2;
          while (i < text.length && depth > 0) {
            const d = text[i];
            if (d === '{') {
              depth += 1;
            } else if (d === '}') {
              depth -= 1;
            } else if (d === "'" || d === '"' || d === '`') {
              const inner = d;
              i += 1;
              while (i < text.length && text[i] !== inner) {
                if (text[i] === '\\') {
                  i += 1;
                }
                i += 1;
              }
            }
            i += 1;
          }
          raw += '?';
          continue;
        }
        if (c === quote) {
          i += 1;
          break;
        }
        if (c === '\n' && quote !== '`') {
          break; // unterminated on this line; stop, do not swallow code
        }
        raw += c;
        i += 1;
      }
      spans.push({ start, end: i, content: unescape(raw) });
      continue;
    }
    i += 1;
  }
  return spans;
}

/** SQL inside a selection: raw SQL, a quoted SQL string, or code holding one. */
export function findSqlInSelection(text: string): string | undefined {
  const trimmed = text.trim();
  if (!trimmed) {
    return undefined;
  }
  if (looksLikeSql(trimmed)) {
    return trimmed;
  }
  for (const span of scanCodeStrings(trimmed)) {
    if (looksLikeSql(span.content)) {
      return span.content.trim();
    }
  }
  return undefined;
}

/**
 * The SQL at a cursor offset in a document: inside a string literal
 * holding SQL (any file), the statement around the cursor in a
 * .sql file (nearest statement if the cursor sits between them),
 * or raw SQL starting on the cursor line. Undefined when there is
 * no SQL there — the caller says so rather than guessing.
 */
export function extractSqlAtCursor(
  text: string,
  offset: number,
  sqlFile: boolean,
): string | undefined {
  // Window huge documents around the cursor; offsets shift with it.
  let windowText = text;
  let windowOffset = offset;
  if (text.length > 300000) {
    const start = Math.max(0, offset - 100000);
    windowText = text.slice(start, offset + 100000);
    windowOffset = offset - start;
  }
  if (!sqlFile) {
    for (const span of scanCodeStrings(windowText)) {
      if (
        windowOffset >= span.start &&
        windowOffset <= span.end &&
        looksLikeSql(span.content)
      ) {
        return span.content.trim();
      }
    }
    // Raw SQL on the cursor line (markdown, notes, a .txt dump).
    const lineStart = windowText.lastIndexOf('\n', windowOffset - 1) + 1;
    let lineEnd = windowText.indexOf('\n', windowOffset);
    if (lineEnd === -1) {
      lineEnd = windowText.length;
    }
    const line = windowText.slice(lineStart, lineEnd);
    const match =
      /\b(SELECT|INSERT|UPDATE|DELETE|CREATE|DROP|TRUNCATE|ALTER|REPLACE|WITH)\b/i.exec(
        line,
      );
    if (match) {
      const candidate = line
        .slice(match.index)
        .replace(/["'`;,)\]]+\s*$/, '')
        .trim();
      if (looksLikeSql(candidate)) {
        return candidate;
      }
    }
    return undefined;
  }
  // .sql file: statement segments split on top-level semicolons,
  // using token offsets so semicolons in strings/comments don't split.
  const tokens = tokenizeSql(windowText);
  const depths = depthsOf(tokens);
  const segments: Array<{ start: number; end: number }> = [];
  let segStart = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i].text === ';' && depths[i] === 0) {
      segments.push({ start: segStart, end: tokens[i].start });
      segStart = tokens[i].end;
    }
  }
  segments.push({ start: segStart, end: windowText.length });
  const usable = segments
    .map((seg) => ({ ...seg, sql: windowText.slice(seg.start, seg.end).trim() }))
    .filter((seg) => looksLikeSql(seg.sql));
  if (usable.length === 0) {
    return undefined;
  }
  const containing = usable.find(
    (seg) => windowOffset >= seg.start && windowOffset <= seg.end,
  );
  if (containing) {
    return containing.sql;
  }
  // Nearest statement to the cursor, either side.
  let best = usable[0];
  let bestDistance = Infinity;
  for (const seg of usable) {
    const distance =
      windowOffset < seg.start
        ? seg.start - windowOffset
        : windowOffset - seg.end;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = seg;
    }
  }
  return best.sql;
}

function article(word: string): string {
  return /^[AEIOU]/i.test(word) ? 'an' : 'a';
}

function listSpoken(items: string[], language: SqlLanguage): string {
  if (items.length <= 1) {
    return items[0] ?? '';
  }
  const and = language === 'hi' ? 'और' : 'and';
  return `${items.slice(0, -1).join(', ')} ${and} ${items[items.length - 1]}`;
}

function columnsSpoken(info: SqlInfo, language: SqlLanguage): string {
  if (info.columns.length === 0) {
    return '';
  }
  let spoken = listSpoken(info.columns, language);
  if (info.columnsTruncated > 0) {
    spoken +=
      language === 'hi'
        ? `, और ${info.columnsTruncated} और columns`
        : `, and ${info.columnsTruncated} more columns`;
  }
  return spoken;
}

function tablesSpoken(info: SqlInfo, language: SqlLanguage): string {
  return listSpoken(info.tables, language);
}

/** Full spoken explanation of a parsed statement. */
export function explainSql(info: SqlInfo, language: SqlLanguage = 'en'): string {
  const type = info.type.toUpperCase();
  const parts: string[] = [];
  if (language === 'hi') {
    if (info.destructive) {
      parts.push(`चेतावनी: यह एक खतरनाक ${type} query है — ${info.warningHi ?? info.warning}।`);
    } else {
      parts.push(`यह एक ${type} query है।`);
    }
    if (info.ctes.length > 0) {
      parts.push(
        `इसमें ${info.ctes.length} common table expression हैं: ${listSpoken(info.ctes, language)}।`,
      );
    }
    if (info.type === 'select') {
      const cols = columnsSpoken(info, language);
      parts.push(
        info.tables.length === 0
          ? `यह ${info.distinct ? 'अलग-अलग ' : ''}${cols || 'data'} पढ़ती है, किसी table से नहीं।`
          : `यह ${tablesSpoken(info, language)} table से ${info.distinct ? 'अलग-अलग ' : ''}${cols || 'data'} पढ़ती है।`,
      );
    } else if (info.type === 'insert' || info.type === 'replace') {
      const cols = columnsSpoken(info, language);
      parts.push(
        `यह ${tablesSpoken(info, language)} table में rows जोड़ती है${cols ? `, columns: ${cols}` : ''}।`,
      );
      if (info.valueRows !== undefined) {
        parts.push(
          `इसमें ${info.valueRows} rows के values हैं; मैं values नहीं पढ़ूँगा।`,
        );
      }
    } else if (info.type === 'update') {
      const cols = columnsSpoken(info, language);
      parts.push(
        `यह ${tablesSpoken(info, language)} table में ${cols || 'rows'} बदलती है।`,
      );
    } else if (info.type === 'delete') {
      parts.push(`यह ${tablesSpoken(info, language)} table से rows हटाती है।`);
    } else if (info.type === 'create') {
      const cols = columnsSpoken(info, language);
      parts.push(
        `यह ${info.tables[0] ?? ''} नाम का ${info.objectKind ?? 'object'} बनाती है${cols ? `, columns: ${cols}` : ''}।`,
      );
      if (info.tables.length > 1) {
        parts.push(
          `यह ${listSpoken(info.tables.slice(1), language)} का हवाला देती है।`,
        );
      }
    } else if (info.type === 'drop' || info.type === 'truncate' || info.type === 'alter') {
      parts.push(`यह ${tablesSpoken(info, language)} पर काम करती है।`);
    }
    for (const join of info.joins) {
      parts.push(
        `यह ${join.table} को ${join.kind} join से जोड़ती है${join.condition ? `, शर्त: ${join.condition}` : ''}।`,
      );
    }
    if (info.joinsTruncated > 0) {
      parts.push(`और ${info.joinsTruncated} joins और हैं।`);
    }
    if (info.where) {
      parts.push(`शर्त (where): ${info.where}।`);
    }
    if (info.groupBy) {
      parts.push(`यह ${info.groupBy} के हिसाब से group करती है।`);
    }
    if (info.having) {
      parts.push(`Group के बाद की शर्त (having): ${info.having}।`);
    }
    if (info.orderBy) {
      parts.push(`यह ${info.orderBy} के क्रम में sort करती है।`);
    }
    if (info.limit) {
      parts.push(`यह ज़्यादा से ज़्यादा ${info.limit} rows लेती है।`);
    }
    if (info.subqueries > 0) {
      parts.push(`इसमें ${info.subqueries} subquery हैं।`);
    }
    if (info.combined > 0) {
      parts.push(`यह ${info.combined + 1} queries को जोड़कर चलती है।`);
    }
    if (info.extraStatements.length > 0) {
      parts.push(
        `इस text में इसके बाद ${info.extraStatements.length} statement और हैं; मैंने पहला समझाया है।`,
      );
    }
    if (!info.destructive && info.warning) {
      parts.push(`ध्यान दें: ${info.warningHi ?? info.warning}।`);
    }
    return parts.join(' ');
  }

  if (info.destructive) {
    parts.push(`Warning: this is a destructive ${type} query — ${info.warning}.`);
  } else {
    parts.push(`This is ${article(type)} ${type} query.`);
  }
  if (info.ctes.length > 0) {
    parts.push(
      `It defines ${info.ctes.length} common table expression${info.ctes.length === 1 ? '' : 's'}: ${listSpoken(info.ctes, language)}.`,
    );
  }
  if (info.type === 'select') {
    const cols = columnsSpoken(info, language);
    parts.push(
      info.tables.length === 0
        ? `It reads ${info.distinct ? 'distinct ' : ''}${cols || 'data'}, with no table.`
        : `It reads ${info.distinct ? 'distinct ' : ''}${cols || 'data'} from ${info.tables.length === 1 ? 'table ' : 'tables '}${tablesSpoken(info, language)}.`,
    );
  } else if (info.type === 'insert' || info.type === 'replace') {
    const cols = columnsSpoken(info, language);
    parts.push(
      `It adds rows to table ${tablesSpoken(info, language)}${cols ? `, columns ${cols}` : ''}.`,
    );
    if (info.valueRows !== undefined) {
      parts.push(
        `It inserts ${info.valueRows} row${info.valueRows === 1 ? '' : 's'} of values; I will not read the values aloud.`,
      );
    }
  } else if (info.type === 'update') {
    const cols = columnsSpoken(info, language);
    parts.push(
      `It updates ${cols || 'rows'} in table ${tablesSpoken(info, language)}.`,
    );
  } else if (info.type === 'delete') {
    parts.push(`It deletes rows from table ${tablesSpoken(info, language)}.`);
  } else if (info.type === 'create') {
    const cols = columnsSpoken(info, language);
    parts.push(
      `It creates ${article(info.objectKind ?? 'object')} ${info.objectKind ?? 'object'} named ${info.tables[0] ?? 'unnamed'}${cols ? `, with columns ${cols}` : ''}.`,
    );
    if (info.tables.length > 1) {
      parts.push(
        `It references ${listSpoken(info.tables.slice(1), language)}.`,
      );
    }
  } else if (info.type === 'drop' || info.type === 'truncate' || info.type === 'alter') {
    parts.push(`It acts on ${tablesSpoken(info, language)}.`);
  }
  for (const join of info.joins) {
    parts.push(
      `It joins ${join.table} with ${article(join.kind)} ${join.kind} join${join.condition ? ` on ${join.condition}` : ''}.`,
    );
  }
  if (info.joinsTruncated > 0) {
    parts.push(`And ${info.joinsTruncated} more joins.`);
  }
  if (info.where) {
    parts.push(`It filters where ${info.where}.`);
  }
  if (info.groupBy) {
    parts.push(`It groups by ${info.groupBy}.`);
  }
  if (info.having) {
    parts.push(`After grouping, it keeps groups having ${info.having}.`);
  }
  if (info.orderBy) {
    parts.push(`It sorts by ${info.orderBy}.`);
  }
  if (info.limit) {
    parts.push(
      info.limit === 'all'
        ? 'It has no row limit.'
        : `It limits the result to ${info.limit} rows.`,
    );
  }
  if (info.subqueries > 0) {
    parts.push(
      `It contains ${info.subqueries} subquer${info.subqueries === 1 ? 'y' : 'ies'}.`,
    );
  }
  if (info.combined > 0) {
    parts.push(`It combines ${info.combined + 1} queries into one result.`);
  }
  if (info.extraStatements.length > 0) {
    parts.push(
      `There ${info.extraStatements.length === 1 ? 'is 1 more statement' : `are ${info.extraStatements.length} more statements`} after it; I explained the first.`,
    );
  }
  if (!info.destructive && info.warning) {
    parts.push(`Note: ${info.warning}.`);
  }
  return parts.join(' ');
}

/** "What tables does this query use", answered on its own. */
export function formatSqlTables(
  info: SqlInfo,
  language: SqlLanguage = 'en',
): string {
  if (language === 'hi') {
    if (info.tables.length === 0) {
      return 'इस query में कोई table नहीं मिला।';
    }
    const cte =
      info.ctes.length > 0
        ? ` इसके अलावा ${listSpoken(info.ctes, language)} नाम के common table expression हैं, जो असली tables नहीं हैं।`
        : '';
    return `यह query ${info.tables.length} table इस्तेमाल करती है: ${tablesSpoken(info, language)}।${cte}`;
  }
  if (info.tables.length === 0) {
    return 'I found no tables in this query.';
  }
  const cte =
    info.ctes.length > 0
      ? ` It also defines ${listSpoken(info.ctes, language)} as common table expressions, which are not real tables.`
      : '';
  return `This query uses ${info.tables.length} table${info.tables.length === 1 ? '' : 's'}: ${tablesSpoken(info, language)}.${cte}`;
}

/** "Is this query destructive", answered on its own. */
export function formatSqlDestructive(
  info: SqlInfo,
  language: SqlLanguage = 'en',
): string {
  const type = info.type.toUpperCase();
  if (language === 'hi') {
    if (info.destructive) {
      return `हाँ। यह एक खतरनाक ${type} query है — ${info.warningHi ?? info.warning}। इसे चलाने से पहले सोच लें; मैंने इसे चलाया नहीं है।`;
    }
    if (info.type === 'select') {
      return 'नहीं। यह एक SELECT query है, यह सिर्फ़ data पढ़ती है, कुछ बदलती नहीं।';
    }
    if (info.type === 'create') {
      return `नहीं। यह एक CREATE query है, यह नया ${info.objectKind ?? 'object'} बनाती है, पुराना data नहीं मिटाती।`;
    }
    if (info.type === 'insert') {
      return 'नहीं, यह data मिटाती नहीं — यह INSERT query है और सिर्फ़ नई rows जोड़ती है।';
    }
    return `पूरी तरह खतरनाक नहीं, लेकिन सावधान रहें: यह ${type} query है और ${info.warningHi ?? info.warning ?? 'data बदलती है'}।`;
  }
  if (info.destructive) {
    return `Yes. This is a destructive ${type} query — ${info.warning}. Think before running it; I have not run it.`;
  }
  if (info.type === 'select') {
    return 'No. This is a SELECT query; it only reads data and changes nothing.';
  }
  if (info.type === 'create') {
    return `No. This is a CREATE query; it makes a new ${info.objectKind ?? 'object'} and does not erase existing data.`;
  }
  if (info.type === 'insert') {
    return 'No, it does not erase data — this is an INSERT query and only adds new rows.';
  }
  return `Not outright destructive, but be careful: this is ${article(type)} ${type} query and ${info.warning ?? 'it changes data'}.`;
}

export function formatSqlNotFound(language: SqlLanguage = 'en'): string {
  return language === 'hi'
    ? 'Cursor के पास कोई SQL query नहीं मिली। किसी .sql file में query पर cursor रखें, query select करें, या किसी string में रखी query पर cursor रखें।'
    : 'I found no SQL query near the cursor. Put the cursor on a query in a .sql file, select the query, or put the cursor inside a string holding one.';
}

export function formatSqlNoEditor(language: SqlLanguage = 'en'): string {
  return language === 'hi'
    ? 'कोई file खुली नहीं है, इसलिए समझाने के लिए कोई query नहीं है।'
    : 'No file is open, so there is no query to explain.';
}

export function formatSqlUnsupported(
  error: string,
  language: SqlLanguage = 'en',
): string {
  const word = error.startsWith('unsupported:')
    ? error.slice('unsupported:'.length)
    : '';
  if (language === 'hi') {
    return word
      ? `यह SQL ${word} से शुरू होता है, जिसे मैं अभी समझा नहीं सकता। मैंने कुछ चलाया नहीं है।`
      : 'यह SQL खाली लगता है, समझाने को कुछ नहीं है।';
  }
  return word
    ? `This SQL starts with ${word}, which I cannot explain yet. I have not run anything.`
    : 'This SQL looks empty; there is nothing to explain.';
}
