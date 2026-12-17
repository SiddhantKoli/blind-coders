/**
 * Airflow DAG reader — pure TypeScript, no VS Code
 * dependency. Scans a Python DAG file statically: DAG(...)
 * and `with DAG(...)` definitions, the @dag decorator,
 * operator instantiations with a task_id, @task-decorated
 * functions, TaskGroups, >> / << dependency chains,
 * chain() / cross_downstream() / cross_upstream(),
 * set_upstream / set_downstream, default_args keys, the
 * schedule (schedule / schedule_interval), catchup and
 * max_active_runs.
 *
 * Read-only by construction: Airflow and Python are never
 * run and the file is never imported or evaluated; strings
 * and comments are masked before scanning, so a "DAG(" in a
 * docstring or comment defines nothing. A BashOperator's
 * bash_command is summarized as its first program only —
 * the full command is never spoken. Connection ids are
 * named; secret-looking kwargs (PASSWORD, TOKEN, SECRET,
 * KEY and friends) are names only, values hidden.
 * Unbalanced brackets or an unterminated string get a
 * spoken warning rather than a silent half-read.
 */

import { isSecretVariableName } from './makefilePure';

export type AirflowLanguage = 'en' | 'hi';

export const AIRFLOW_TASK_CAP = 12;
export const AIRFLOW_TAG_CAP = 8;
export const AIRFLOW_NAME_CAP = 10;
export const AIRFLOW_MAX_BYTES = 1024 * 1024;

export interface AirflowSchedule {
  /** Spoken schedule, per language. */
  en: string;
  hi: string;
}

export interface AirflowDag {
  dagId?: string;
  /** How it was defined: DAG(...), with DAG(...), @dag. */
  form: string;
  schedule?: AirflowSchedule;
  /** Literal start_date, spoken as written. */
  startDate?: string;
  /** start_date is present but not a literal date. */
  startDateDynamic: boolean;
  catchup?: boolean;
  maxActiveRuns?: string;
  tags: string[];
  tagsDynamic: boolean;
  defaultArgsKeys: string[];
  owner?: string;
}

export interface AirflowTask {
  taskId?: string;
  /** Short operator class name, e.g. BashOperator. */
  operator: string;
  /** Variable it was assigned to, when written that way. */
  variable?: string;
  /** TaskGroup group_id it sits in, when known. */
  group?: string;
  /** First program of a literal bash_command, never the rest. */
  bashProgram?: string;
  /** bash_command is templated or set in code, not literal. */
  bashDynamic: boolean;
  /** python_callable name, when written as a name. */
  callable?: string;
  /** Connection ids named in kwargs: key and literal value. */
  connIds: { key: string; value?: string }[];
  /** Secret-looking kwarg names; values are never spoken. */
  hiddenKwargs: string[];
  /** 1-based line of the instantiation. */
  line: number;
}

export interface AirflowEdge {
  from: string;
  to: string;
}

export interface AirflowInfo {
  dags: AirflowDag[];
  tasks: AirflowTask[];
  /** TaskGroup group_ids, in file order. */
  groups: string[];
  edges: AirflowEdge[];
  unbalanced: boolean;
  unterminated: boolean;
  empty: boolean;
}

/** One top-level argument segment, masked and original. */
interface Segment {
  masked: string;
  original: string;
}

interface Call {
  /** Full dotted callee as written, e.g. operators.BashOperator. */
  callee: string;
  /** Last dotted segment, e.g. BashOperator. */
  short: string;
  start: number;
  close: number;
  args: Segment[];
  variable?: string;
  /** `as name` after the closing paren (with ... as name). */
  asName?: string;
  /** The call sits on a `with` line. */
  inWith: boolean;
  line: number;
}

/**
 * Blank comments and string contents (quotes included),
 * preserving length and newlines, so structure scanning
 * never sees inside them. An unterminated string is
 * reported, not silently swallowed.
 */
function maskPython(text: string): {
  masked: string;
  unterminated: boolean;
} {
  const chars = text.split('');
  let unterminated = false;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '#') {
      while (i < text.length && text[i] !== '\n') {
        chars[i] = ' ';
        i++;
      }
      continue;
    }
    if (c === "'" || c === '"') {
      const triple = text.startsWith(c.repeat(3), i);
      const quote = triple ? c.repeat(3) : c;
      let j = i + quote.length;
      let closed = false;
      while (j < text.length) {
        if (text[j] === '\\') {
          j += 2;
          continue;
        }
        if (!triple && text[j] === '\n') {
          break;
        }
        if (text.startsWith(quote, j)) {
          closed = true;
          j += quote.length;
          break;
        }
        j++;
      }
      if (!closed) {
        unterminated = true;
      }
      for (let k = i; k < Math.min(j, text.length); k++) {
        if (chars[k] !== '\n') {
          chars[k] = ' ';
        }
      }
      i = Math.max(j, i + 1);
      continue;
    }
    i++;
  }
  return { masked: chars.join(''), unterminated };
}

function bracketsBalanced(masked: string): boolean {
  const stack: string[] = [];
  const closeFor: Record<string, string> = {
    '(': ')',
    '[': ']',
    '{': '}',
  };
  for (const c of masked) {
    if (c in closeFor) {
      stack.push(closeFor[c]);
    } else if (c === ')' || c === ']' || c === '}') {
      if (stack.pop() !== c) {
        return false;
      }
    }
  }
  return stack.length === 0;
}

/** Index of the bracket closing the one at `open`, or -1. */
function matchingBracket(masked: string, open: number): number {
  const pairs: Record<string, string> = {
    '(': ')',
    '[': ']',
    '{': '}',
  };
  const stack: string[] = [pairs[masked[open]]];
  for (let i = open + 1; i < masked.length; i++) {
    const c = masked[i];
    if (c in pairs) {
      stack.push(pairs[c]);
    } else if (c === ')' || c === ']' || c === '}') {
      if (stack.pop() !== c) {
        return -1;
      }
      if (stack.length === 0) {
        return i;
      }
    }
  }
  return -1;
}

/** Split an argument span on top-level commas. */
function splitTopLevel(masked: string, original: string): Segment[] {
  const segments: Segment[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < masked.length; i++) {
    const c = masked[i];
    if (c === '(' || c === '[' || c === '{') {
      depth++;
    } else if (c === ')' || c === ']' || c === '}') {
      depth--;
    } else if (c === ',' && depth === 0) {
      segments.push({
        masked: masked.slice(start, i),
        original: original.slice(start, i),
      });
      start = i + 1;
    }
  }
  segments.push({
    masked: masked.slice(start),
    original: original.slice(start),
  });
  return segments.filter((segment) => segment.masked.trim() !== '' ||
    segment.original.trim() !== '');
}

interface Kwarg {
  key: string;
  value: Segment;
}

/** Keyword arguments of a call, in written order. */
function kwargsOf(args: Segment[]): Kwarg[] {
  const kwargs: Kwarg[] = [];
  for (const arg of args) {
    const match = /^\s*([A-Za-z_]\w*)\s*=(?!=)/.exec(arg.masked);
    if (match) {
      const cut = match[0].length;
      kwargs.push({
        key: match[1],
        value: {
          masked: arg.masked.slice(cut),
          original: arg.original.slice(cut),
        },
      });
    }
  }
  return kwargs;
}

/** Positional arguments of a call. */
function positionalsOf(args: Segment[]): Segment[] {
  return args.filter(
    (arg) => !/^\s*[A-Za-z_]\w*\s*=(?!=)/.test(arg.masked),
  );
}

function kwarg(kwargs: Kwarg[], key: string): Segment | undefined {
  return kwargs.find((entry) => entry.key === key)?.value;
}

/**
 * The literal string a segment holds, when it is one plain
 * string (or a concatenation of plain strings). F-strings
 * and anything computed return undefined — never evaluated.
 */
export function literalString(segment: Segment): string | undefined {
  let rest = segment.original.trim();
  if (rest === '') {
    return undefined;
  }
  let value = '';
  let parts = 0;
  while (rest !== '') {
    const match =
      /^([rRbBuUfF]{0,2})('''|"""|'|")/.exec(rest);
    if (!match) {
      return undefined;
    }
    if (/[fF]/.test(match[1])) {
      return undefined;
    }
    const quote = match[2];
    const body = rest.slice(match[0].length);
    let end = -1;
    for (let i = 0; i < body.length; i++) {
      if (body[i] === '\\') {
        i++;
        continue;
      }
      if (body.startsWith(quote, i)) {
        end = i;
        break;
      }
      if (quote.length === 1 && body[i] === '\n') {
        return undefined;
      }
    }
    if (end < 0) {
      return undefined;
    }
    value += body
      .slice(0, end)
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\(.)/g, '$1');
    parts++;
    rest = body.slice(end + quote.length).trim();
  }
  return parts > 0 ? value : undefined;
}

function literalBool(segment: Segment): boolean | undefined {
  const trimmed = segment.masked.trim();
  if (trimmed === 'True') {
    return true;
  }
  if (trimmed === 'False') {
    return false;
  }
  return undefined;
}

function literalNumber(segment: Segment): string | undefined {
  const trimmed = segment.masked.trim();
  return /^-?\d+(?:\.\d+)?$/.test(trimmed) ? trimmed : undefined;
}

/** Literal strings inside a list/tuple segment. */
function literalStringList(
  segment: Segment,
): { values: string[]; dynamic: boolean } {
  const masked = segment.masked.trim();
  if (!masked.startsWith('[') && !masked.startsWith('(')) {
    return { values: [], dynamic: true };
  }
  const open = segment.masked.indexOf(masked[0]);
  const close = matchingBracket(segment.masked, open);
  if (close < 0) {
    return { values: [], dynamic: true };
  }
  const inner = splitTopLevel(
    segment.masked.slice(open + 1, close),
    segment.original.slice(open + 1, close),
  );
  const values: string[] = [];
  let dynamic = false;
  for (const item of inner) {
    const value = literalString(item);
    if (value === undefined) {
      dynamic = true;
    } else {
      values.push(value);
    }
  }
  return { values, dynamic };
}

interface DictEntry {
  key: string;
  value: Segment;
}

/** Entries of a dict-literal segment, keys as written. */
function dictEntries(segment: Segment): DictEntry[] | undefined {
  const open = segment.masked.indexOf('{');
  if (open < 0 || segment.masked.slice(0, open).trim() !== '') {
    return undefined;
  }
  const close = matchingBracket(segment.masked, open);
  if (close < 0) {
    return undefined;
  }
  const inner = splitTopLevel(
    segment.masked.slice(open + 1, close),
    segment.original.slice(open + 1, close),
  );
  const entries: DictEntry[] = [];
  for (const item of inner) {
    // The key/value colon sits at top level; strings are
    // masked, so a colon inside a string cannot split here.
    let depth = 0;
    let colon = -1;
    for (let i = 0; i < item.masked.length; i++) {
      const c = item.masked[i];
      if (c === '(' || c === '[' || c === '{') {
        depth++;
      } else if (c === ')' || c === ']' || c === '}') {
        depth--;
      } else if (c === ':' && depth === 0) {
        colon = i;
        break;
      }
    }
    if (colon < 0) {
      continue;
    }
    const keySegment: Segment = {
      masked: item.masked.slice(0, colon),
      original: item.original.slice(0, colon),
    };
    const key =
      literalString(keySegment) ?? keySegment.masked.trim();
    if (!key) {
      continue;
    }
    entries.push({
      key,
      value: {
        masked: item.masked.slice(colon + 1),
        original: item.original.slice(colon + 1),
      },
    });
  }
  return entries;
}

const TIMEDELTA_UNITS: [string, string, string][] = [
  ['weeks', 'week', 'हफ़्ता'],
  ['days', 'day', 'दिन'],
  ['hours', 'hour', 'घंटा'],
  ['minutes', 'minute', 'मिनट'],
  ['seconds', 'second', 'सेकंड'],
];

/** "2 days, 3 hours" from a timedelta(...) segment. */
function timedeltaSpoken(
  segment: Segment,
): { en: string; hi: string } | undefined {
  const match = /\btimedelta\s*\(/.exec(segment.masked);
  if (!match) {
    return undefined;
  }
  const open = match.index + match[0].length - 1;
  const close = matchingBracket(segment.masked, open);
  if (close < 0) {
    return undefined;
  }
  const args = splitTopLevel(
    segment.masked.slice(open + 1, close),
    segment.original.slice(open + 1, close),
  );
  const kwargs = kwargsOf(args);
  const partsEn: string[] = [];
  const partsHi: string[] = [];
  const positional = positionalsOf(args);
  TIMEDELTA_UNITS.forEach(([key, singular, hindi], index) => {
    let raw: string | undefined;
    const named = kwarg(kwargs, key);
    if (named) {
      raw = literalNumber(named);
    } else if (index === 1 && positional.length > 0) {
      // timedelta(2) means two days.
      raw = literalNumber(positional[0]);
    }
    if (raw !== undefined && Number(raw) !== 0) {
      partsEn.push(`${raw} ${singular}${raw === '1' ? '' : 's'}`);
      partsHi.push(`${raw} ${hindi}`);
    }
  });
  if (partsEn.length === 0) {
    return undefined;
  }
  return { en: partsEn.join(', '), hi: partsHi.join(', ') };
}

const PRESET_SCHEDULES: Record<string, { en: string; hi: string }> = {
  '@once': { en: 'once only (@once)', hi: 'सिर्फ़ एक बार (@once)' },
  '@hourly': {
    en: 'hourly, at the start of every hour (@hourly)',
    hi: 'हर घंटे की शुरुआत में (@hourly)',
  },
  '@daily': {
    en: 'daily, at midnight (@daily)',
    hi: 'रोज़ आधी रात को (@daily)',
  },
  '@midnight': {
    en: 'daily, at midnight (@midnight)',
    hi: 'रोज़ आधी रात को (@midnight)',
  },
  '@weekly': {
    en: 'weekly, at midnight on Sunday (@weekly)',
    hi: 'हर हफ़्ते रविवार आधी रात को (@weekly)',
  },
  '@monthly': {
    en: 'monthly, at midnight on the first of the month (@monthly)',
    hi: 'हर महीने की पहली तारीख़ आधी रात को (@monthly)',
  },
  '@yearly': {
    en: 'yearly, at midnight on January 1 (@yearly)',
    hi: 'हर साल 1 जनवरी आधी रात को (@yearly)',
  },
  '@annually': {
    en: 'yearly, at midnight on January 1 (@annually)',
    hi: 'हर साल 1 जनवरी आधी रात को (@annually)',
  },
  '@continuous': {
    en: 'continuously, as soon as the previous run finishes (@continuous)',
    hi: 'लगातार, पिछला run ख़त्म होते ही (@continuous)',
  },
};

/** A schedule value spoken readably, never evaluated. */
export function describeSchedule(segment: Segment): AirflowSchedule {
  const masked = segment.masked.trim();
  if (masked === 'None') {
    return {
      en: 'no schedule; it runs only when triggered manually',
      hi: 'कोई schedule नहीं; सिर्फ़ manually trigger करने पर चलता है',
    };
  }
  const delta = timedeltaSpoken(segment);
  if (delta) {
    return {
      en: `every ${delta.en} (a timedelta)`,
      hi: `हर ${delta.hi} (timedelta)`,
    };
  }
  const literal = literalString(segment);
  if (literal !== undefined) {
    const preset = PRESET_SCHEDULES[literal.trim().toLowerCase()];
    if (preset) {
      return preset;
    }
    const fields = literal.trim().split(/\s+/);
    if (
      (fields.length === 5 || fields.length === 6) &&
      fields.every((field) => /^[\d*\/,\-A-Za-z]+$/.test(field))
    ) {
      return {
        en: `the cron schedule "${literal.trim()}"`,
        hi: `cron schedule "${literal.trim()}"`,
      };
    }
    return {
      en: `the schedule "${literal}"`,
      hi: `schedule "${literal}"`,
    };
  }
  if (/\bDataset\b/.test(masked)) {
    return {
      en: 'dataset-triggered, set in code',
      hi: 'dataset से trigger होता है, code में set है',
    };
  }
  return {
    en: 'set in code, not a literal I can read',
    hi: 'code में set है, literal नहीं है जो मैं पढ़ सकूँ',
  };
}

/** Literal datetime/date/string start_date, spoken as written. */
function startDateSpoken(segment: Segment): string | undefined {
  const literal = literalString(segment);
  if (literal !== undefined) {
    return literal;
  }
  const match =
    /\b(?:datetime|date)\s*\(([^)]*)\)/.exec(segment.masked);
  if (!match) {
    return undefined;
  }
  const numbers = match[1]
    .split(',')
    .map((part) => part.trim())
    .filter((part) => /^\d+$/.test(part));
  if (numbers.length < 3) {
    return undefined;
  }
  const [year, month, day, hour, minute] = numbers;
  const date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  if (hour !== undefined && minute !== undefined) {
    return `${date} ${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`;
  }
  return date;
}

/**
 * First program of a literal bash command: leading
 * environment assignments and sudo are skipped, and
 * nothing after the program name is ever returned.
 */
export function bashFirstProgram(command: string): string | undefined {
  let rest = command.trim();
  // A leading `set -e;` / `cd /x &&` style prelude names no
  // program of its own; the real command follows it.
  for (;;) {
    const prelude = /^(?:set\s+[-+][a-zA-Z]+\s*|cd\s+\S+\s*)(?:;|&&|\|\|)\s*/.exec(
      rest,
    );
    if (!prelude) {
      break;
    }
    rest = rest.slice(prelude[0].length).trim();
  }
  for (;;) {
    const env = /^[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*)\s+/.exec(rest);
    if (env) {
      rest = rest.slice(env[0].length).trim();
      continue;
    }
    const sudo = /^sudo\s+(?:-\w+\s+)*/.exec(rest);
    if (sudo) {
      rest = rest.slice(sudo[0].length).trim();
      continue;
    }
    break;
  }
  const token = /^"?([^\s;|&<>()]+)"?/.exec(rest)?.[1];
  if (!token || token.startsWith('{{') || token.startsWith('$')) {
    return undefined;
  }
  const base = token.split('/').at(-1) ?? token;
  return base || undefined;
}

function lineOf(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (text[i] === '\n') {
      line++;
    }
  }
  return line;
}

/** Every call in the masked text, nested ones included. */
function findCalls(masked: string, original: string): Call[] {
  const calls: Call[] = [];
  const pattern =
    /([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(masked)) !== null) {
    const callee = match[1];
    const short = callee.split('.').at(-1) ?? callee;
    if (
      ['if', 'elif', 'while', 'for', 'with', 'return', 'def', 'class'].includes(
        short,
      )
    ) {
      continue;
    }
    const open = match.index + match[0].length - 1;
    const close = matchingBracket(masked, open);
    const argsEnd = close < 0 ? masked.length : close;
    const lineStart = masked.lastIndexOf('\n', match.index - 1) + 1;
    const before = masked.slice(lineStart, match.index);
    const variable =
      /^\s*(?:with\s+)?.*?([A-Za-z_]\w*)\s*(?::[^=;]+)?=\s*$/.exec(
        before,
      )?.[1];
    const after =
      close < 0 ? '' : masked.slice(close + 1, close + 60);
    calls.push({
      callee,
      short,
      start: match.index,
      close: argsEnd,
      args: splitTopLevel(
        masked.slice(open + 1, argsEnd),
        original.slice(open + 1, argsEnd),
      ),
      variable,
      asName: /^\s*as\s+([A-Za-z_]\w*)/.exec(after)?.[1],
      inWith: /^\s*with\b/.test(before),
      line: lineOf(masked, match.index),
    });
  }
  return calls;
}

/** Dict-literal assignments by variable name (default_args). */
function dictAssignments(
  masked: string,
  original: string,
): Map<string, DictEntry[]> {
  const found = new Map<string, DictEntry[]>();
  const pattern = /(?:^|\n)\s*([A-Za-z_]\w*)\s*(?::[^=\n]+)?=\s*\{/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(masked)) !== null) {
    const open = match.index + match[0].length - 1;
    const close = matchingBracket(masked, open);
    if (close < 0) {
      continue;
    }
    const entries = dictEntries({
      masked: masked.slice(open, close + 1),
      original: original.slice(open, close + 1),
    });
    if (entries) {
      found.set(match[1], entries);
    }
  }
  return found;
}

/** default_args entries from a DAG kwarg, literal or named. */
function defaultArgsEntries(
  segment: Segment | undefined,
  assignments: Map<string, DictEntry[]>,
): DictEntry[] {
  if (!segment) {
    return assignments.get('default_args') ?? [];
  }
  const literal = dictEntries(segment);
  if (literal) {
    return literal;
  }
  const name = segment.masked.trim();
  if (/^[A-Za-z_]\w*$/.test(name)) {
    return assignments.get(name) ?? [];
  }
  return [];
}

function buildDag(
  form: string,
  args: Segment[],
  assignments: Map<string, DictEntry[]>,
  fallbackId?: string,
): AirflowDag {
  const kwargs = kwargsOf(args);
  const positional = positionalsOf(args);
  const dagIdSegment = kwarg(kwargs, 'dag_id') ?? positional[0];
  const dagId = dagIdSegment
    ? literalString(dagIdSegment) ?? fallbackId
    : fallbackId;
  const scheduleSegment =
    kwarg(kwargs, 'schedule') ??
    kwarg(kwargs, 'schedule_interval') ??
    (positional.length > 1 ? positional[1] : undefined);
  const entries = defaultArgsEntries(
    kwarg(kwargs, 'default_args'),
    assignments,
  );
  const entryValue = (key: string): Segment | undefined =>
    entries.find((entry) => entry.key === key)?.value;
  const startSegment =
    kwarg(kwargs, 'start_date') ?? entryValue('start_date');
  const tagsSegment = kwarg(kwargs, 'tags');
  const tags = tagsSegment
    ? literalStringList(tagsSegment)
    : { values: [], dynamic: false };
  const ownerSegment = entryValue('owner');
  const maxSegment = kwarg(kwargs, 'max_active_runs');
  return {
    dagId,
    form,
    schedule: scheduleSegment
      ? describeSchedule(scheduleSegment)
      : undefined,
    startDate: startSegment
      ? startDateSpoken(startSegment)
      : undefined,
    startDateDynamic:
      startSegment !== undefined &&
      startDateSpoken(startSegment) === undefined,
    catchup: (() => {
      const segment = kwarg(kwargs, 'catchup');
      return segment ? literalBool(segment) : undefined;
    })(),
    maxActiveRuns: maxSegment
      ? literalNumber(maxSegment) ?? 'set in code'
      : undefined,
    tags: tags.values,
    tagsDynamic: tags.dynamic,
    defaultArgsKeys: entries.map((entry) => entry.key),
    owner: ownerSegment ? literalString(ownerSegment) : undefined,
  };
}

/** TaskGroup block ranges: group_id -> [firstLine, lastLine]. */
function groupBlocks(
  masked: string,
  groupCalls: { groupId: string; line: number }[],
): Map<string, [number, number]> {
  const lines = masked.split('\n');
  const blocks = new Map<string, [number, number]>();
  for (const group of groupCalls) {
    const startLine = group.line;
    const indent =
      /^(\s*)/.exec(lines[startLine - 1] ?? '')?.[1].length ?? 0;
    let end = startLine;
    for (let i = startLine; i < lines.length; i++) {
      const line = lines[i];
      if (line.trim() === '') {
        continue;
      }
      const lineIndent = /^(\s*)/.exec(line)?.[1].length ?? 0;
      if (lineIndent <= indent) {
        break;
      }
      end = i + 1;
    }
    blocks.set(group.groupId, [startLine, end]);
  }
  return blocks;
}

const DEPENDENCY_HELPERS = new Set([
  'chain',
  'cross_downstream',
  'cross_upstream',
]);

/** Identifiers named in an operand: one name, or a list. */
function operandNames(operand: string): string[] {
  const trimmed = operand.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('(')) {
    return trimmed
      .slice(1, -1)
      .split(',')
      .map((part) => part.trim())
      .filter((part) => /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?$/.test(part));
  }
  const bare = trimmed.replace(/\(\s*\)$/, '');
  return /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?$/.test(bare)
    ? [bare]
    : [];
}

function collectEdges(
  masked: string,
  calls: Call[],
  resolve: (name: string) => string,
): AirflowEdge[] {
  const edges: AirflowEdge[] = [];
  const seen = new Set<string>();
  const add = (fromName: string, toName: string): void => {
    const from = resolve(fromName);
    const to = resolve(toName);
    const key = `${from}\u0000${to}`;
    if (from !== to && !seen.has(key)) {
      seen.add(key);
      edges.push({ from, to });
    }
  };
  const linkGroups = (groups: string[][]): void => {
    for (let i = 0; i + 1 < groups.length; i++) {
      for (const from of groups[i]) {
        for (const to of groups[i + 1]) {
          add(from, to);
        }
      }
    }
  };

  // a >> b >> [c, d] and a << b chains.
  const operand =
    '(?:\\[[^\\[\\]]*\\]|\\([^()]*\\)|[A-Za-z_]\\w*(?:\\.[A-Za-z_]\\w*)*(?:\\(\\s*\\))?)';
  const chainPattern = new RegExp(
    `${operand}(?:\\s*(?:>>|<<)\\s*${operand})+`,
    'g',
  );
  let match: RegExpExecArray | null;
  while ((match = chainPattern.exec(masked)) !== null) {
    const parts = match[0].split(/\s*(>>|<<)\s*/);
    // parts: operand, operator, operand, operator, ...
    let previous = operandNames(parts[0]);
    for (let i = 1; i + 1 < parts.length; i += 2) {
      const next = operandNames(parts[i + 1]);
      if (parts[i] === '>>') {
        linkGroups([previous, next]);
      } else {
        linkGroups([next, previous]);
      }
      previous = next;
    }
  }

  for (const call of calls) {
    if (DEPENDENCY_HELPERS.has(call.short)) {
      const groups = positionalsOf(call.args).map((arg) =>
        operandNames(arg.masked),
      );
      if (call.short === 'cross_upstream' && groups.length >= 2) {
        // cross_upstream(up, down): everything in the second
        // list runs after everything in the first.
        linkGroups([groups[0], groups[1]]);
      } else if (groups.length >= 2) {
        linkGroups(groups);
      }
    }
  }

  // a.set_downstream(b) / a.set_upstream([b, c]).
  const setterPattern =
    /([A-Za-z_]\w*)\.(set_upstream|set_downstream)\s*\(/g;
  while ((match = setterPattern.exec(masked)) !== null) {
    const open = match.index + match[0].length - 1;
    const close = matchingBracket(masked, open);
    if (close < 0) {
      continue;
    }
    const names = operandNames(masked.slice(open + 1, close));
    for (const name of names) {
      if (match[2] === 'set_downstream') {
        add(match[1], name);
      } else {
        add(name, match[1]);
      }
    }
  }
  return edges;
}

/** True when the text defines a DAG outside strings/comments. */
export function looksLikeAirflowDag(text: string): boolean {
  const { masked } = maskPython(text);
  return (
    /\bDAG\s*\(/.test(masked) || /@\s*dag\b/.test(masked)
  );
}

export function parseAirflow(text: string): AirflowInfo {
  const { masked, unterminated } = maskPython(text);
  const calls = findCalls(masked, text);
  const assignments = dictAssignments(masked, text);

  const dags: AirflowDag[] = [];
  for (const call of calls) {
    if (call.short === 'DAG') {
      dags.push(
        buildDag(
          call.inWith ? 'with DAG' : 'DAG',
          call.args,
          assignments,
        ),
      );
    }
  }

  // @dag / @task / @task_group decorators.
  interface Decorated {
    kind: string;
    args: Segment[];
    defName?: string;
    line: number;
  }
  const decorated: Decorated[] = [];
  const decoratorPattern =
    /@\s*(dag|task|task_group)((?:\.[A-Za-z_]\w*)*)\s*(\()?/g;
  let match: RegExpExecArray | null;
  while ((match = decoratorPattern.exec(masked)) !== null) {
    let args: Segment[] = [];
    let end = match.index + match[0].length;
    if (match[3]) {
      const open = end - 1;
      const close = matchingBracket(masked, open);
      const argsEnd = close < 0 ? masked.length : close;
      args = splitTopLevel(
        masked.slice(open + 1, argsEnd),
        text.slice(open + 1, argsEnd),
      );
      end = argsEnd + 1;
    }
    const defMatch = /\bdef\s+([A-Za-z_]\w*)\s*\(/.exec(
      masked.slice(end, end + 2000),
    );
    decorated.push({
      kind: match[1] + (match[2] ?? ''),
      args,
      defName: defMatch?.[1],
      line: lineOf(masked, match.index),
    });
  }
  for (const entry of decorated) {
    if (entry.kind === 'dag') {
      dags.push(
        buildDag('@dag', entry.args, assignments, entry.defName),
      );
    }
  }

  // TaskGroups first, so tasks can be placed inside them.
  const groups: string[] = [];
  const groupVar = new Map<string, string>();
  const groupCalls: { groupId: string; line: number }[] = [];
  for (const call of calls) {
    if (call.short !== 'TaskGroup') {
      continue;
    }
    const kwargs = kwargsOf(call.args);
    const idSegment =
      kwarg(kwargs, 'group_id') ?? positionalsOf(call.args)[0];
    const groupId = idSegment ? literalString(idSegment) : undefined;
    if (!groupId) {
      continue;
    }
    if (!groups.includes(groupId)) {
      groups.push(groupId);
    }
    groupCalls.push({ groupId, line: call.line });
    const name = call.asName ?? call.variable;
    if (name) {
      groupVar.set(name, groupId);
    }
  }
  for (const entry of decorated) {
    if (entry.kind.startsWith('task_group') && entry.defName) {
      if (!groups.includes(entry.defName)) {
        groups.push(entry.defName);
      }
    }
  }
  const blocks = groupBlocks(masked, groupCalls);

  const tasks: AirflowTask[] = [];
  for (const call of calls) {
    if (
      call.short === 'DAG' ||
      call.short === 'TaskGroup' ||
      DEPENDENCY_HELPERS.has(call.short)
    ) {
      continue;
    }
    const kwargs = kwargsOf(call.args);
    const taskIdSegment = kwarg(kwargs, 'task_id');
    if (!taskIdSegment) {
      continue;
    }
    const bashSegment = kwarg(kwargs, 'bash_command');
    let bashProgram: string | undefined;
    let bashDynamic = false;
    if (bashSegment) {
      const literal = literalString(bashSegment);
      if (literal !== undefined) {
        bashProgram = bashFirstProgram(literal);
        bashDynamic = bashProgram === undefined;
      } else {
        const list = literalStringList(bashSegment);
        if (list.values.length > 0) {
          bashProgram = bashFirstProgram(list.values[0]);
          bashDynamic = bashProgram === undefined;
        } else {
          bashDynamic = true;
        }
      }
    }
    const callableSegment = kwarg(kwargs, 'python_callable');
    let callable: string | undefined;
    if (callableSegment) {
      const name = callableSegment.masked.trim();
      callable = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?$/.test(name)
        ? name
        : name.startsWith('lambda')
          ? 'a lambda'
          : undefined;
    }
    const connIds: { key: string; value?: string }[] = [];
    const hiddenKwargs: string[] = [];
    for (const entry of kwargs) {
      if (/(?:^|_)conn_id$|connection_id$/.test(entry.key)) {
        connIds.push({
          key: entry.key,
          value: literalString(entry.value),
        });
      }
      if (isSecretVariableName(entry.key)) {
        hiddenKwargs.push(entry.key);
      }
      if (entry.key === 'op_kwargs') {
        for (const inner of dictEntries(entry.value) ?? []) {
          if (isSecretVariableName(inner.key)) {
            hiddenKwargs.push(`op_kwargs.${inner.key}`);
          }
        }
      }
    }
    let group: string | undefined;
    const groupSegment = kwarg(kwargs, 'task_group');
    if (groupSegment) {
      group = groupVar.get(groupSegment.masked.trim());
    }
    if (!group) {
      for (const [groupId, [first, last]] of blocks) {
        if (call.line > first && call.line <= last) {
          group = groupId;
          break;
        }
      }
    }
    tasks.push({
      taskId: literalString(taskIdSegment),
      operator: call.short,
      variable: call.variable,
      group,
      bashProgram,
      bashDynamic,
      callable,
      connIds,
      hiddenKwargs,
      line: call.line,
    });
  }
  for (const entry of decorated) {
    if (entry.kind === 'task' || entry.kind.startsWith('task.')) {
      const kwargs = kwargsOf(entry.args);
      const taskIdSegment = kwarg(kwargs, 'task_id');
      tasks.push({
        taskId:
          (taskIdSegment
            ? literalString(taskIdSegment)
            : undefined) ?? entry.defName,
        operator: '@task',
        variable: entry.defName,
        bashDynamic: false,
        connIds: [],
        hiddenKwargs: kwargs
          .filter((kw) => isSecretVariableName(kw.key))
          .map((kw) => kw.key),
        line: entry.line,
      });
    }
  }
  tasks.sort((a, b) => a.line - b.line);

  const varToTask = new Map<string, string>();
  for (const task of tasks) {
    const display = task.taskId ?? task.variable;
    if (task.variable && display) {
      varToTask.set(task.variable, display);
    }
  }
  const resolve = (name: string): string =>
    varToTask.get(name) ??
    varToTask.get(name.split('.').at(-1) ?? name) ??
    name;
  const edges = collectEdges(masked, calls, resolve);

  return {
    dags,
    tasks,
    groups,
    edges,
    unbalanced: !bracketsBalanced(masked),
    unterminated,
    empty: text.trim() === '',
  };
}

function capped(
  items: string[],
  cap: number,
  language: AirflowLanguage,
): string {
  if (items.length <= cap) {
    return items.join(', ');
  }
  const more = items.length - cap;
  return language === 'hi'
    ? `${items.slice(0, cap).join(', ')}, और ${more} और`
    : `${items.slice(0, cap).join(', ')}, and ${more} more`;
}

const READ_ONLY_EN =
  'I did not run Airflow or Python or import this file; this is read-only.';
const READ_ONLY_HI =
  'मैंने Airflow या Python नहीं चलाया और यह फाइल import नहीं की; यह सिर्फ़ पढ़ना है।';

function warningSentences(
  info: AirflowInfo,
  language: AirflowLanguage,
): string[] {
  if (!info.unbalanced && !info.unterminated) {
    return [];
  }
  const problems: string[] = [];
  if (info.unbalanced) {
    problems.push(
      language === 'hi' ? 'brackets संतुलित नहीं हैं' : 'unbalanced brackets',
    );
  }
  if (info.unterminated) {
    problems.push(
      language === 'hi'
        ? 'एक string बंद नहीं हुई है'
        : 'an unterminated string',
    );
  }
  return [
    language === 'hi'
      ? `चेतावनी: इस फाइल में ${problems.join(' और ')} है, इसलिए कुछ हिस्सा छूट सकता है।`
      : `Warning: this file has ${problems.join(' and ')}, so part of it may be missed.`,
  ];
}

function taskDisplay(task: AirflowTask): string {
  return task.taskId ?? task.variable ?? `an unnamed ${task.operator}`;
}

function taskSpoken(task: AirflowTask, language: AirflowLanguage): string {
  const notes: string[] = [task.operator];
  if (task.group) {
    notes.push(
      language === 'hi'
        ? `task group ${task.group} में`
        : `in task group ${task.group}`,
    );
  }
  if (task.bashProgram) {
    notes.push(
      language === 'hi'
        ? `bash program ${task.bashProgram} चलाता है, पूरा command नहीं पढ़ रहा`
        : `runs the bash program ${task.bashProgram}; I am not reading the full command`,
    );
  } else if (task.bashDynamic) {
    notes.push(
      language === 'hi'
        ? 'bash command code में set है, नहीं पढ़ रहा'
        : 'bash command set in code, not read aloud',
    );
  }
  if (task.callable) {
    notes.push(
      language === 'hi'
        ? `callable ${task.callable}`
        : `calls ${task.callable}`,
    );
  }
  for (const conn of task.connIds) {
    notes.push(
      conn.value
        ? language === 'hi'
          ? `connection ${conn.value}`
          : `connection ${conn.value}`
        : language === 'hi'
          ? `${conn.key} code में set है`
          : `${conn.key} set in code`,
    );
  }
  for (const hidden of task.hiddenKwargs) {
    notes.push(
      language === 'hi'
        ? `${hidden} का value छिपा है`
        : `${hidden} value hidden`,
    );
  }
  return `${taskDisplay(task)} (${notes.join('; ')})`;
}

export function formatAirflowExplain(
  text: string,
  language: AirflowLanguage = 'en',
  fileName = 'dag.py',
): string {
  const info = parseAirflow(text);
  const sentences: string[] = [];
  if (info.empty) {
    sentences.push(
      language === 'hi'
        ? `${fileName} खाली है। ${READ_ONLY_HI}`
        : `${fileName} is empty. ${READ_ONLY_EN}`,
    );
    return sentences.join(' ');
  }
  const dag = info.dags[0];
  if (!dag) {
    sentences.push(
      language === 'hi'
        ? `${fileName} में कोई DAG definition नहीं मिली — न DAG(...), न @dag। ${READ_ONLY_HI}`
        : `I found no DAG definition in ${fileName} — no DAG(...) and no @dag decorator. ${READ_ONLY_EN}`,
    );
    if (info.tasks.length > 0) {
      sentences.push(
        language === 'hi'
          ? `फिर भी ${info.tasks.length} operator tasks मिले।`
          : `It does define ${info.tasks.length} operator ${info.tasks.length === 1 ? 'task' : 'tasks'}.`,
      );
    }
    sentences.push(...warningSentences(info, language));
    return sentences.join(' ');
  }
  if (language === 'hi') {
    sentences.push(
      `यह ${fileName} है, Airflow DAG${dag.dagId ? ` ${dag.dagId}` : ''}, ${dag.form} से defined।`,
    );
    sentences.push(READ_ONLY_HI);
    sentences.push(
      dag.schedule
        ? `Schedule है: ${dag.schedule.hi}।`
        : 'Code में कोई schedule नहीं लिखा है।',
    );
    if (dag.startDate) {
      sentences.push(`Start date ${dag.startDate} है।`);
    } else if (dag.startDateDynamic) {
      sentences.push('Start date code में set है, literal date नहीं है।');
    }
    if (dag.catchup !== undefined) {
      sentences.push(
        dag.catchup
          ? 'Catchup चालू है, यानी छूटे हुए runs भी चलेंगे।'
          : 'Catchup बंद है, यानी छूटे हुए runs नहीं चलेंगे।',
      );
    }
    if (dag.maxActiveRuns) {
      sentences.push(`Max active runs ${dag.maxActiveRuns} है।`);
    }
    if (dag.tags.length > 0) {
      sentences.push(
        `Tags हैं: ${capped(dag.tags, AIRFLOW_TAG_CAP, language)}।`,
      );
    } else if (dag.tagsDynamic) {
      sentences.push('Tags code में set हैं, literal list नहीं है।');
    }
    if (dag.owner) {
      sentences.push(`Owner ${dag.owner} है।`);
    }
    if (dag.defaultArgsKeys.length > 0) {
      sentences.push(
        `Default args में ये keys हैं: ${capped(dag.defaultArgsKeys, AIRFLOW_NAME_CAP, language)}।`,
      );
    }
    sentences.push(
      `इसमें ${info.tasks.length} tasks हैं${info.groups.length > 0 ? `, और ${info.groups.length} task groups: ${capped(info.groups, AIRFLOW_NAME_CAP, language)}` : ''}।`,
    );
    if (info.dags.length > 1) {
      const others = info.dags
        .slice(1)
        .map((other) => other.dagId ?? 'बिना नाम का DAG');
      sentences.push(
        `इस फाइल में कुल ${info.dags.length} DAGs हैं; बाकी हैं: ${capped(others, AIRFLOW_NAME_CAP, language)}।`,
      );
    }
  } else {
    sentences.push(
      `This is ${fileName}, the Airflow DAG${dag.dagId ? ` ${dag.dagId}` : ''}, defined with ${dag.form}.`,
    );
    sentences.push(READ_ONLY_EN);
    sentences.push(
      dag.schedule
        ? `It is scheduled ${dag.schedule.en}.`
        : 'No schedule is stated in the code I scanned.',
    );
    if (dag.startDate) {
      sentences.push(`Its start date is ${dag.startDate}.`);
    } else if (dag.startDateDynamic) {
      sentences.push(
        'Its start date is set in code, not a literal date I can read.',
      );
    }
    if (dag.catchup !== undefined) {
      sentences.push(
        dag.catchup
          ? 'Catchup is on, so missed runs will also run.'
          : 'Catchup is off, so missed runs are skipped.',
      );
    }
    if (dag.maxActiveRuns) {
      sentences.push(`Max active runs is ${dag.maxActiveRuns}.`);
    }
    if (dag.tags.length > 0) {
      sentences.push(
        `Its tags are: ${capped(dag.tags, AIRFLOW_TAG_CAP, language)}.`,
      );
    } else if (dag.tagsDynamic) {
      sentences.push('Its tags are set in code, not a literal list.');
    }
    if (dag.owner) {
      sentences.push(`The owner is ${dag.owner}.`);
    }
    if (dag.defaultArgsKeys.length > 0) {
      sentences.push(
        `Its default_args keys are: ${capped(dag.defaultArgsKeys, AIRFLOW_NAME_CAP, language)}.`,
      );
    }
    sentences.push(
      `It has ${info.tasks.length} ${info.tasks.length === 1 ? 'task' : 'tasks'}${info.groups.length > 0 ? `, and ${info.groups.length} task ${info.groups.length === 1 ? 'group' : 'groups'}: ${capped(info.groups, AIRFLOW_NAME_CAP, language)}` : ''}.`,
    );
    if (info.dags.length > 1) {
      const others = info.dags
        .slice(1)
        .map((other) => other.dagId ?? 'an unnamed DAG');
      sentences.push(
        `This file defines ${info.dags.length} DAGs in all; the others are: ${capped(others, AIRFLOW_NAME_CAP, language)}.`,
      );
    }
  }
  sentences.push(...warningSentences(info, language));
  return sentences.join(' ');
}

export function formatAirflowTasks(
  text: string,
  language: AirflowLanguage = 'en',
  fileName = 'dag.py',
): string {
  const info = parseAirflow(text);
  const dag = info.dags[0];
  const sentences: string[] = [
    language === 'hi'
      ? `${fileName}${dag?.dagId ? `, DAG ${dag.dagId}` : ''} के tasks। ${READ_ONLY_HI}`
      : `Tasks in ${fileName}${dag?.dagId ? `, DAG ${dag.dagId}` : ''}. ${READ_ONLY_EN}`,
  ];
  if (info.tasks.length === 0) {
    sentences.push(
      language === 'hi'
        ? 'कोई tasks नहीं मिले — न task_id वाले operators, न @task functions।'
        : 'I found no tasks — no operators with a task_id and no @task functions.',
    );
  } else {
    sentences.push(
      language === 'hi'
        ? `${info.tasks.length} tasks हैं, file के क्रम में: ${capped(info.tasks.map((task) => taskSpoken(task, language)), AIRFLOW_TASK_CAP, language)}।`
        : `There are ${info.tasks.length} ${info.tasks.length === 1 ? 'task' : 'tasks'}, in file order: ${capped(info.tasks.map((task) => taskSpoken(task, language)), AIRFLOW_TASK_CAP, language)}.`,
    );
  }
  if (info.groups.length > 0) {
    sentences.push(
      language === 'hi'
        ? `Task groups हैं: ${capped(info.groups, AIRFLOW_NAME_CAP, language)}।`
        : `Task groups: ${capped(info.groups, AIRFLOW_NAME_CAP, language)}.`,
    );
  }
  sentences.push(...warningSentences(info, language));
  return sentences.join(' ');
}

/** Spoken task name -> normalized comparison form. */
function normalizeTaskName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/^the_/, '')
    .replace(/_task$/, '');
}

export type AirflowDirection = 'after' | 'before' | 'both';

export function formatAirflowTaskDependencies(
  text: string,
  taskName: string | undefined,
  language: AirflowLanguage = 'en',
  fileName = 'dag.py',
  direction: AirflowDirection = 'both',
): string {
  const info = parseAirflow(text);
  if (!taskName || taskName.trim() === '') {
    return language === 'hi'
      ? `किस task की dependencies बताऊँ? जैसे extract। मैंने Airflow नहीं चलाया।`
      : `Which task should I read dependencies for? For example, extract. I did not run Airflow.`;
  }
  const wanted = normalizeTaskName(taskName);
  const displays = info.tasks.map(taskDisplay);
  let matches = displays.filter(
    (display) => normalizeTaskName(display) === wanted,
  );
  if (matches.length === 0) {
    // "the extract task" for extract_data: a unique task
    // whose id starts with the spoken name still answers.
    matches = displays.filter((display) =>
      normalizeTaskName(display).startsWith(`${wanted}_`),
    );
  }
  if (matches.length === 0) {
    const known = capped(displays, AIRFLOW_TASK_CAP, language);
    return language === 'hi'
      ? `${fileName} में ${taskName} नाम का कोई task नहीं मिला।${displays.length > 0 ? ` Tasks हैं: ${known}।` : ''} ${READ_ONLY_HI}`
      : `I found no task called ${taskName} in ${fileName}.${displays.length > 0 ? ` The tasks are: ${known}.` : ''} ${READ_ONLY_EN}`;
  }
  if (matches.length > 1) {
    return language === 'hi'
      ? `${taskName} से कई tasks मिलते हैं: ${capped(matches, AIRFLOW_TASK_CAP, language)}। पूरा नाम बताइए। मैंने Airflow नहीं चलाया।`
      : `${taskName} matches more than one task: ${capped(matches, AIRFLOW_TASK_CAP, language)}. Say the full task name. I did not run Airflow.`;
  }
  const task = matches[0];
  const downstream = info.edges
    .filter((edge) => edge.from === task)
    .map((edge) => edge.to);
  const upstream = info.edges
    .filter((edge) => edge.to === task)
    .map((edge) => edge.from);
  const sentences: string[] = [];
  const afterSentence =
    downstream.length > 0
      ? language === 'hi'
        ? `${task} के बाद चलता है: ${capped(downstream, AIRFLOW_TASK_CAP, language)}।`
        : `After ${task} runs: ${capped(downstream, AIRFLOW_TASK_CAP, language)}.`
      : language === 'hi'
        ? `${task} के बाद कोई task नहीं चलता, जितना code में लिखा है।`
        : `Nothing runs after ${task} in the dependencies written in code.`;
  const beforeSentence =
    upstream.length > 0
      ? language === 'hi'
        ? `${task} से पहले चलता है: ${capped(upstream, AIRFLOW_TASK_CAP, language)}।`
        : `Before ${task} runs: ${capped(upstream, AIRFLOW_TASK_CAP, language)}.`
      : language === 'hi'
        ? `${task} से पहले कोई task नहीं चलता, जितना code में लिखा है।`
        : `Nothing runs before ${task} in the dependencies written in code.`;
  if (direction === 'before') {
    sentences.push(beforeSentence, afterSentence);
  } else {
    sentences.push(afterSentence, beforeSentence);
  }
  sentences.push(language === 'hi' ? READ_ONLY_HI : READ_ONLY_EN);
  sentences.push(...warningSentences(info, language));
  return sentences.join(' ');
}

export function formatAirflowNoFile(
  openName: string | undefined,
  language: AirflowLanguage = 'en',
): string {
  if (language === 'hi') {
    return openName
      ? `मुझे कोई Airflow DAG फाइल नहीं मिली; खुली फाइल ${openName} DAG नहीं लगती, और उसके पास कोई dags folder में DAG फाइल नहीं थी। मैंने Airflow या Python नहीं चलाया।`
      : 'मुझे कोई Airflow DAG फाइल नहीं मिली; workspace के dags folder में कोई DAG फाइल नहीं थी। मैंने Airflow या Python नहीं चलाया।';
  }
  return openName
    ? `I found no Airflow DAG file; the open file ${openName} does not look like a DAG, and there was no DAG file in a dags folder beside it. I did not run Airflow or Python.`
    : 'I found no Airflow DAG file in a dags folder in the workspace. I did not run Airflow or Python.';
}

/** Several DAG files in dags/: list them, read none. */
export function formatAirflowDagFiles(
  names: string[],
  language: AirflowLanguage = 'en',
): string {
  const list = capped(names, AIRFLOW_TASK_CAP, language);
  return language === 'hi'
    ? `dags folder में ${names.length} DAG फाइलें हैं: ${list}। जिस DAG को सुनना है, वह फाइल खोलिए। मैंने Airflow या Python नहीं चलाया।`
    : `There are ${names.length} DAG files in the dags folder: ${list}. Open the DAG file you want to hear. I did not run Airflow or Python.`;
}

export function formatAirflowTooLarge(
  fileName: string,
  language: AirflowLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा। मैंने Airflow या Python नहीं चलाया।`
    : `${fileName} is over one megabyte, so I did not read it. I did not run Airflow or Python.`;
}
