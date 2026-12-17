/**
 * Pyproject reader — pure TypeScript, no VS Code dependency,
 * unit-testable with plain node (see src/test/pyproject.test.ts).
 * pyprojectHandlers.ts owns finding and reading the file.
 *
 * "Explain this pyproject", "what python version does this need"
 * and "list python dependencies" complement the npm package voice
 * (packageVoicePure.ts reads package.json only): this reads what a
 * Python project declares about itself in pyproject.toml, with a
 * requirements.txt / setup.cfg summary when that is what the
 * project has instead.
 *
 * The TOML reader is deliberately focused, not a general TOML
 * implementation: section headers (quoted keys included), dotted
 * keys, basic/literal/multiline strings, arrays of strings spanning
 * lines, inline tables (Poetry dependency specs, PEP 735
 * include-group), comments, and array-of-tables headers. Values it
 * does not need (numbers, booleans, dates) are kept as raw text
 * and never spoken. Anything it cannot parse becomes a spoken
 * warning, never a silent guess: a malformed line, a duplicate
 * key or section, an unterminated multiline string (refused, not
 * half-read), a description longer than the spoken cap (capped
 * and said so). Nothing here touches the network and nothing is
 * ever installed — dependency specs are read back exactly as
 * declared, capped, with counts for the rest.
 */

export type PyprojectLanguage = 'en' | 'hi';

export type PythonProjectSource =
  | 'pyproject.toml'
  | 'setup.cfg'
  | 'requirements.txt';

export interface PythonDependencyGroup {
  name: string;
  dependencies: string[];
}

export interface PythonEntryPointGroup {
  name: string;
  entries: string[];
}

export interface PyprojectInfo {
  source: PythonProjectSource;
  name?: string;
  version?: string;
  /** `dynamic = ["version"]`: the version is built, not written. */
  versionDynamic?: boolean;
  description?: string;
  /** The description was longer than the spoken cap and was cut. */
  descriptionTruncated?: boolean;
  requiresPython?: string;
  /** requires-python came from Poetry's python dependency. */
  requiresPythonFromPoetry?: boolean;
  dependencies: string[];
  /** [project.optional-dependencies] / extras / Poetry groups. */
  optionalGroups: PythonDependencyGroup[];
  /** PEP 735 [dependency-groups]. */
  dependencyGroups: PythonDependencyGroup[];
  /** [project.scripts] and gui-scripts names. */
  scripts: string[];
  entryPointGroups: PythonEntryPointGroup[];
  buildBackend?: string;
  buildRequires: string[];
  /** [tool.<name>...] section names only, e.g. pytest, ruff. */
  toolSections: string[];
  /** requirements.txt option lines (-r, -e, ...) never followed. */
  requirementOptions: number;
  /** Spoken-safe parse warnings, capped. */
  warnings: string[];
}

export type PyprojectParse =
  | { ok: true; info: PyprojectInfo }
  | { ok: false; error: string; errorHi: string };

/** Most dependencies one spoken list names before counting the rest. */
export const MAX_SPOKEN_PYTHON_DEPENDENCIES = 10;
/** Most names (scripts, tools, groups) one spoken list names. */
export const MAX_SPOKEN_PYTHON_NAMES = 10;
/** Spoken cap for the project description. */
export const MAX_SPOKEN_DESCRIPTION = 160;

const MAX_SPEC = 80;
const MAX_NAME = 80;

function cap(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function spokenList(items: string[], max: number, hi: boolean): string {
  const shown = items.slice(0, max);
  const rest = items.length - shown.length;
  if (rest > 0) {
    shown.push(hi ? `और ${rest} और` : `and ${rest} more`);
  }
  return shown.join(', ');
}

// --- Focused TOML reader ---------------------------------------------------

type TomlValue =
  | { kind: 'string'; value: string; truncated?: boolean }
  | { kind: 'array'; items: TomlValue[] }
  | { kind: 'table'; entries: Map<string, TomlValue> }
  | { kind: 'other'; raw: string };

interface TomlDocument {
  /** Full key path (joined with \0) to value, first definition wins. */
  values: Map<string, TomlValue>;
  /** Section paths in order of appearance. */
  sections: string[][];
  warnings: string[];
}

const KEY_SEP = '\0';

function unquoteKey(raw: string): string | undefined {
  const key = raw.trim();
  if (!key) {
    return undefined;
  }
  if (/^[A-Za-z0-9_-]+$/.test(key)) {
    return key;
  }
  const parsed = parseTomlString(key);
  return parsed && parsed.rest.trim() === '' ? parsed.value : undefined;
}

/** Split a dotted key path on dots outside quotes: a."b.c".d */
function parseKeyPath(raw: string): string[] | undefined {
  const parts: string[] = [];
  let current = '';
  let quote: string | undefined;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (quote) {
      current += ch;
      if (quote === '"' && ch === '\\' && i + 1 < raw.length) {
        current += raw[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = undefined;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '.') {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (quote) {
    return undefined;
  }
  parts.push(current);
  const keys = parts.map(unquoteKey);
  return keys.every((key) => key !== undefined)
    ? (keys as string[])
    : undefined;
}

interface ParsedString {
  value: string;
  rest: string;
  multiline: boolean;
  truncated?: boolean;
}

function decodeBasicEscapes(body: string): string {
  return body.replace(
    /\\(u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/g,
    (_all, esc: string) => {
      switch (esc) {
        case 'n':
          return '\n';
        case 't':
          return '\t';
        case 'r':
          return '\r';
        case 'b':
          return '\b';
        case 'f':
          return '\f';
        case '"':
          return '"';
        case '\\':
          return '\\';
        default:
          if (esc.startsWith('u') || esc.startsWith('U')) {
            const code = Number.parseInt(esc.slice(1), 16);
            return Number.isFinite(code) && code <= 0x10ffff
              ? String.fromCodePoint(code)
              : '';
          }
          // An invalid escape is kept as the character itself; the
          // spoken value stays close to the file, never invented.
          return esc;
      }
    },
  );
}

/**
 * Parse a TOML string at the start of `text`. Multiline strings
 * are whitespace-collapsed and capped: a long readme-style
 * description is spoken up to the cap and flagged truncated,
 * never read out whole. An unterminated string is undefined —
 * refused honestly by the caller, not half-read.
 */
function parseTomlString(text: string): ParsedString | undefined {
  const trimmed = text.trimStart();
  for (const marker of ['"""', "'''"] as const) {
    if (trimmed.startsWith(marker)) {
      const end = trimmed.indexOf(marker, marker.length);
      if (end === -1) {
        return undefined;
      }
      let body = trimmed.slice(marker.length, end);
      if (body.startsWith('\n')) {
        body = body.slice(1);
      }
      const decoded =
        marker === '"""' ? decodeBasicEscapes(body) : body;
      const flat = decoded.replace(/\s+/g, ' ').trim();
      return {
        value:
          flat.length > MAX_SPOKEN_DESCRIPTION
            ? flat.slice(0, MAX_SPOKEN_DESCRIPTION)
            : flat,
        rest: trimmed.slice(end + marker.length),
        multiline: true,
        truncated: flat.length > MAX_SPOKEN_DESCRIPTION,
      };
    }
  }
  const quote = trimmed[0];
  if (quote !== '"' && quote !== "'") {
    return undefined;
  }
  let i = 1;
  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (quote === '"' && ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === quote) {
      const body = trimmed.slice(1, i);
      return {
        value: quote === '"' ? decodeBasicEscapes(body) : body,
        rest: trimmed.slice(i + 1),
        multiline: false,
      };
    }
    if (ch === '\n') {
      return undefined;
    }
    i += 1;
  }
  return undefined;
}

/** Strip # comments that sit outside any string, line by line. */
function stripComment(text: string): string {
  let quote: string | undefined;
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (!quote && (text.startsWith('"""', i) || text.startsWith("'''", i))) {
      const marker = text.slice(i, i + 3);
      const end = text.indexOf(marker, i + 3);
      if (end === -1) {
        return out + text.slice(i);
      }
      out += text.slice(i, end + 3);
      i = end + 2;
      continue;
    }
    if (quote) {
      out += ch;
      if (quote === '"' && ch === '\\' && i + 1 < text.length) {
        out += text[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = undefined;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
    } else if (ch === '#') {
      // Drop to the end of this line only: a comment inside a
      // multiline array must not truncate the rest of the array.
      const newline = text.indexOf('\n', i);
      if (newline === -1) {
        break;
      }
      i = newline - 1;
    } else {
      out += ch;
    }
  }
  return out;
}

/** Split on commas that sit at bracket depth zero, outside strings. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | undefined;
  let current = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (!quote && (text.startsWith('"""', i) || text.startsWith("'''", i))) {
      const marker = text.slice(i, i + 3);
      const end = text.indexOf(marker, i + 3);
      const stop = end === -1 ? text.length : end + 3;
      current += text.slice(i, stop);
      i = stop - 1;
      continue;
    }
    if (quote) {
      current += ch;
      if (quote === '"' && ch === '\\' && i + 1 < text.length) {
        current += text[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = undefined;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '[' || ch === '{') {
      depth += 1;
      current += ch;
    } else if (ch === ']' || ch === '}') {
      depth -= 1;
      current += ch;
    } else if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

function parseTomlValue(raw: string): TomlValue | undefined {
  const text = stripComment(raw).trim();
  if (!text) {
    return undefined;
  }
  const str = parseTomlString(text);
  if (str) {
    return stripComment(str.rest).trim() === ''
      ? { kind: 'string', value: str.value, truncated: str.truncated }
      : undefined;
  }
  if (text.startsWith('[') && text.endsWith(']')) {
    const inner = text.slice(1, -1).trim();
    if (!inner) {
      return { kind: 'array', items: [] };
    }
    const items: TomlValue[] = [];
    for (const part of splitTopLevel(inner)) {
      if (!part.trim()) {
        continue; // trailing comma
      }
      const item = parseTomlValue(part);
      if (!item) {
        return undefined;
      }
      items.push(item);
    }
    return { kind: 'array', items };
  }
  if (text.startsWith('{') && text.endsWith('}')) {
    const inner = text.slice(1, -1).trim();
    const entries = new Map<string, TomlValue>();
    if (inner) {
      for (const part of splitTopLevel(inner)) {
        if (!part.trim()) {
          continue;
        }
        const eq = assignmentIndex(part);
        if (eq === -1) {
          return undefined;
        }
        const keys = parseKeyPath(part.slice(0, eq));
        const value = parseTomlValue(part.slice(eq + 1));
        if (!keys || !value) {
          return undefined;
        }
        // Dotted keys inside an inline table nest one level at a
        // time; only the last segment is ever read back here.
        entries.set(keys.join(KEY_SEP), value);
      }
    }
    return { kind: 'table', entries };
  }
  // Numbers, booleans, dates: kept raw, never spoken as prose.
  if (/^[^\s[\]{}#,]+$/.test(text)) {
    return { kind: 'other', raw: text };
  }
  return undefined;
}

/**
 * Is this chunk a complete logical statement? Bracket depth must
 * return to zero outside strings and comments, and no multiline
 * string may still be open. Single-line strings never span lines,
 * so an unterminated one ends the chunk and fails parsing there.
 */
function chunkComplete(text: string): boolean {
  let depth = 0;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (text.startsWith('"""', i) || text.startsWith("'''", i)) {
      const marker = text.slice(i, i + 3);
      const end = text.indexOf(marker, i + 3);
      if (end === -1) {
        return false;
      }
      i = end + 3;
      continue;
    }
    if (ch === '"' || ch === "'") {
      i += 1;
      while (i < text.length && text[i] !== ch && text[i] !== '\n') {
        if (ch === '"' && text[i] === '\\') {
          i += 1;
        }
        i += 1;
      }
      i += 1;
      continue;
    }
    if (ch === '#') {
      const newline = text.indexOf('\n', i);
      if (newline === -1) {
        break;
      }
      i = newline;
      continue;
    }
    if (ch === '[' || ch === '{') {
      depth += 1;
    } else if (ch === ']' || ch === '}') {
      depth -= 1;
    }
    i += 1;
  }
  return depth <= 0;
}

/** Index of the key/value '=' outside quotes, or -1. */
function assignmentIndex(text: string): number {
  let quote: string | undefined;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (quote === '"' && ch === '\\') {
        i += 1;
      } else if (ch === quote) {
        quote = undefined;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '=') {
      return i;
    }
  }
  return -1;
}

function parseTomlDocument(text: string): TomlDocument {
  const values = new Map<string, TomlValue>();
  const sections: string[][] = [];
  const seenSections = new Set<string>();
  const warnings: string[] = [];
  let malformed = 0;
  let section: string[] = [];

  const warn = (message: string): void => {
    if (warnings.length < 3 && !warnings.includes(message)) {
      warnings.push(message);
    }
  };

  const process = (chunk: string, startLine: number): void => {
    const body = chunk.trim();
    if (!body || body.startsWith('#')) {
      return;
    }
    const arrayHeader = /^\[\[(.+)\]\]\s*(?:#.*)?$/s.exec(body);
    const header = arrayHeader ?? /^\[(.+)\]\s*(?:#.*)?$/s.exec(body);
    if (header) {
      const path = parseKeyPath(header[1]);
      if (!path) {
        malformed += 1;
        return;
      }
      section = path;
      sections.push(path);
      const joined = path.join(KEY_SEP);
      if (!arrayHeader && seenSections.has(joined)) {
        warn(`section [${path.join('.')}] is defined twice`);
      }
      seenSections.add(joined);
      return;
    }
    const eq = assignmentIndex(body);
    if (eq === -1) {
      malformed += 1;
      return;
    }
    const keys = parseKeyPath(body.slice(0, eq));
    const value = parseTomlValue(body.slice(eq + 1));
    if (!keys || !value) {
      malformed += 1;
      return;
    }
    const full = [...section, ...keys];
    const joined = full.join(KEY_SEP);
    if (values.has(joined)) {
      warn(`key ${full.join('.')} is defined twice; the first value wins`);
      return;
    }
    values.set(joined, value);
    void startLine;
  };

  const lines = text.split(/\r?\n/);
  let pending = '';
  let pendingLine = 1;
  lines.forEach((line, index) => {
    if (!pending) {
      pendingLine = index + 1;
    }
    pending = pending ? `${pending}\n${line}` : line;
    if (chunkComplete(pending)) {
      process(pending, pendingLine);
      pending = '';
    }
  });
  if (pending.trim()) {
    // Unterminated array or multiline string at end of file:
    // refused by name, never half-read into the summary.
    warn(
      /"""|'''/.test(pending)
        ? 'a multiline string is never closed, so its value was not read'
        : 'the last value is never closed, so it was not read',
    );
  }
  if (malformed > 0) {
    warnings.unshift(
      malformed === 1
        ? '1 line could not be parsed'
        : `${malformed} lines could not be parsed`,
    );
  }
  return { values, sections, warnings: warnings.slice(0, 3) };
}

// --- Reading the parts voice speaks ----------------------------------------

function getString(
  doc: TomlDocument,
  path: string[],
): { value: string; truncated?: boolean } | undefined {
  const value = doc.values.get(path.join(KEY_SEP));
  return value?.kind === 'string'
    ? { value: value.value, truncated: value.truncated }
    : undefined;
}

/** One dependency entry as spoken: a spec string, or include-group. */
function dependencyEntry(value: TomlValue): string | undefined {
  if (value.kind === 'string') {
    return cap(value.value, MAX_SPEC);
  }
  if (value.kind === 'table') {
    const include = value.entries.get('include-group');
    if (include?.kind === 'string') {
      return `include group ${cap(include.value, MAX_NAME)}`;
    }
  }
  return undefined;
}

function getDependencies(
  doc: TomlDocument,
  path: string[],
): string[] | undefined {
  const value = doc.values.get(path.join(KEY_SEP));
  if (!value) {
    return undefined;
  }
  if (value.kind !== 'array') {
    return [];
  }
  return value.items
    .map(dependencyEntry)
    .filter((entry): entry is string => entry !== undefined);
}

/** Groups under a table: [prefix.<group>] arrays, or one inline table. */
function getGroups(
  doc: TomlDocument,
  prefix: string[],
): PythonDependencyGroup[] {
  const groups = new Map<string, string[]>();
  const inline = doc.values.get(prefix.join(KEY_SEP));
  if (inline?.kind === 'table') {
    for (const [name, value] of inline.entries) {
      if (value.kind === 'array') {
        groups.set(
          name.split(KEY_SEP).at(-1) ?? name,
          value.items
            .map(dependencyEntry)
            .filter((entry): entry is string => entry !== undefined),
        );
      }
    }
  }
  for (const [joined, value] of doc.values) {
    const path = joined.split(KEY_SEP);
    if (
      path.length === prefix.length + 1 &&
      prefix.every((part, i) => path[i] === part) &&
      value.kind === 'array'
    ) {
      groups.set(
        path[prefix.length],
        value.items
          .map(dependencyEntry)
          .filter((entry): entry is string => entry !== undefined),
      );
    }
  }
  return [...groups.entries()]
    .map(([name, dependencies]) => ({ name: cap(name, MAX_NAME), dependencies }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Names under a table of strings: [project.scripts] and friends. */
function getNames(doc: TomlDocument, prefix: string[]): string[] {
  const names = new Set<string>();
  const inline = doc.values.get(prefix.join(KEY_SEP));
  if (inline?.kind === 'table') {
    for (const name of inline.entries.keys()) {
      names.add(name.split(KEY_SEP).at(-1) ?? name);
    }
  }
  for (const joined of doc.values.keys()) {
    const path = joined.split(KEY_SEP);
    if (
      path.length === prefix.length + 1 &&
      prefix.every((part, i) => path[i] === part)
    ) {
      names.add(path[prefix.length]);
    }
  }
  return [...names].map((name) => cap(name, MAX_NAME)).sort();
}

/** A Poetry dependency value: "^2.31" or {version, extras, ...}. */
function poetryDependency(name: string, value: TomlValue): string {
  if (value.kind === 'string') {
    return cap(`${name} ${value.value}`, MAX_SPEC);
  }
  if (value.kind === 'table') {
    const version = value.entries.get('version');
    const extras = value.entries.get('extras');
    const extraNames =
      extras?.kind === 'array'
        ? extras.items
            .filter(
              (item): item is Extract<TomlValue, { kind: 'string' }> =>
                item.kind === 'string',
            )
            .map((item) => item.value)
        : [];
    const parts = [name];
    if (version?.kind === 'string') {
      parts.push(version.value);
    }
    if (extraNames.length > 0) {
      parts.push(`(extras: ${extraNames.join(', ')})`);
    }
    return cap(parts.join(' '), MAX_SPEC);
  }
  return cap(name, MAX_NAME);
}

/** Poetry dependency table entries under a prefix, python excluded. */
function poetryDependencies(
  doc: TomlDocument,
  prefix: string[],
): { dependencies: string[]; python?: string } {
  const dependencies: string[] = [];
  let python: string | undefined;
  const inline = doc.values.get(prefix.join(KEY_SEP));
  const entries: [string, TomlValue][] =
    inline?.kind === 'table' ? [...inline.entries] : [];
  for (const [joined, value] of doc.values) {
    const path = joined.split(KEY_SEP);
    if (
      path.length === prefix.length + 1 &&
      prefix.every((part, i) => path[i] === part)
    ) {
      entries.push([path[prefix.length], value]);
    }
  }
  for (const [name, value] of entries) {
    const bare = name.split(KEY_SEP).at(-1) ?? name;
    if (bare === 'python') {
      if (value.kind === 'string') {
        python = cap(value.value, MAX_SPEC);
      } else if (value.kind === 'table') {
        const version = value.entries.get('version');
        if (version?.kind === 'string') {
          python = cap(version.value, MAX_SPEC);
        }
      }
      continue;
    }
    dependencies.push(poetryDependency(bare, value));
  }
  return { dependencies, python };
}

function emptyInfo(source: PythonProjectSource): PyprojectInfo {
  return {
    source,
    dependencies: [],
    optionalGroups: [],
    dependencyGroups: [],
    scripts: [],
    entryPointGroups: [],
    buildRequires: [],
    toolSections: [],
    requirementOptions: 0,
    warnings: [],
  };
}

export function parsePyproject(text: string): PyprojectParse {
  if (!text.trim()) {
    return {
      ok: false,
      error: 'pyproject.toml is empty, so there is nothing to explain.',
      errorHi: 'pyproject.toml खाली है, इसलिए समझाने के लिए कुछ नहीं है।',
    };
  }
  const doc = parseTomlDocument(text);
  const knownTop = new Set([
    'project',
    'build-system',
    'tool',
    'dependency-groups',
  ]);
  const recognised =
    doc.sections.some((path) => knownTop.has(path[0])) ||
    [...doc.values.keys()].some((joined) =>
      knownTop.has(joined.split(KEY_SEP)[0]),
    );
  if (!recognised) {
    return {
      ok: false,
      error:
        'This does not look like a pyproject.toml: no project, build-system, dependency-groups or tool sections were found.',
      errorHi:
        'यह pyproject.toml जैसा नहीं लगता: project, build-system, dependency-groups या tool section नहीं मिला।',
    };
  }

  const info = emptyInfo('pyproject.toml');
  info.warnings = doc.warnings;

  const name = getString(doc, ['project', 'name']);
  const version = getString(doc, ['project', 'version']);
  const description = getString(doc, ['project', 'description']);
  const requiresPython = getString(doc, ['project', 'requires-python']);
  info.name = name ? cap(name.value, MAX_NAME) : undefined;
  info.version = version ? cap(version.value, MAX_NAME) : undefined;
  info.description = description
    ? cap(description.value, MAX_SPOKEN_DESCRIPTION)
    : undefined;
  info.descriptionTruncated =
    description?.truncated ||
    (description !== undefined &&
      description.value.replace(/\s+/g, ' ').trim().length >
        MAX_SPOKEN_DESCRIPTION);
  info.requiresPython = requiresPython
    ? cap(requiresPython.value, MAX_SPEC)
    : undefined;
  const dynamic = getDependencies(doc, ['project', 'dynamic']) ?? [];
  info.versionDynamic = !info.version && dynamic.includes('version');
  info.dependencies =
    getDependencies(doc, ['project', 'dependencies']) ?? [];
  info.optionalGroups = getGroups(doc, [
    'project',
    'optional-dependencies',
  ]);
  info.dependencyGroups = getGroups(doc, ['dependency-groups']);
  info.scripts = [
    ...new Set([
      ...getNames(doc, ['project', 'scripts']),
      ...getNames(doc, ['project', 'gui-scripts']),
    ]),
  ].sort();

  const entryGroups = new Map<string, string[]>();
  for (const joined of doc.values.keys()) {
    const path = joined.split(KEY_SEP);
    if (
      path.length === 4 &&
      path[0] === 'project' &&
      path[1] === 'entry-points'
    ) {
      const entries = entryGroups.get(path[2]) ?? [];
      entries.push(cap(path[3], MAX_NAME));
      entryGroups.set(path[2], entries);
    }
  }
  info.entryPointGroups = [...entryGroups.entries()]
    .map(([group, entries]) => ({
      name: cap(group, MAX_NAME),
      entries: entries.sort(),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const backend = getString(doc, ['build-system', 'build-backend']);
  info.buildBackend = backend ? cap(backend.value, MAX_SPEC) : undefined;
  info.buildRequires =
    getDependencies(doc, ['build-system', 'requires']) ?? [];

  // Poetry projects may declare everything under [tool.poetry]
  // with no [project] table at all; fill only what is missing.
  const poetryName = getString(doc, ['tool', 'poetry', 'name']);
  const poetryVersion = getString(doc, ['tool', 'poetry', 'version']);
  const poetryDescription = getString(doc, [
    'tool',
    'poetry',
    'description',
  ]);
  info.name ??= poetryName ? cap(poetryName.value, MAX_NAME) : undefined;
  info.version ??= poetryVersion
    ? cap(poetryVersion.value, MAX_NAME)
    : undefined;
  if (!info.description && poetryDescription) {
    info.description = cap(
      poetryDescription.value,
      MAX_SPOKEN_DESCRIPTION,
    );
    info.descriptionTruncated = poetryDescription.truncated;
  }
  const poetry = poetryDependencies(doc, [
    'tool',
    'poetry',
    'dependencies',
  ]);
  if (info.dependencies.length === 0) {
    info.dependencies = poetry.dependencies;
  }
  if (!info.requiresPython && poetry.python) {
    info.requiresPython = poetry.python;
    info.requiresPythonFromPoetry = true;
  }
  const poetryDev = poetryDependencies(doc, [
    'tool',
    'poetry',
    'dev-dependencies',
  ]);
  if (poetryDev.dependencies.length > 0) {
    info.optionalGroups.push({
      name: 'dev (poetry)',
      dependencies: poetryDev.dependencies,
    });
  }
  const poetryGroupNames = new Set<string>();
  for (const path of doc.sections) {
    if (
      path.length >= 4 &&
      path[0] === 'tool' &&
      path[1] === 'poetry' &&
      path[2] === 'group'
    ) {
      poetryGroupNames.add(path[3]);
    }
  }
  for (const group of [...poetryGroupNames].sort()) {
    const grouped = poetryDependencies(doc, [
      'tool',
      'poetry',
      'group',
      group,
      'dependencies',
    ]);
    if (grouped.dependencies.length > 0) {
      info.optionalGroups.push({
        name: `${cap(group, MAX_NAME)} (poetry)`,
        dependencies: grouped.dependencies,
      });
    }
  }
  info.optionalGroups.sort((a, b) => a.name.localeCompare(b.name));

  const tools = new Set<string>();
  for (const path of doc.sections) {
    if (path[0] === 'tool' && path[1]) {
      tools.add(cap(path[1], MAX_NAME));
    }
  }
  for (const joined of doc.values.keys()) {
    const path = joined.split(KEY_SEP);
    if (path[0] === 'tool' && path[1] && path.length > 2) {
      tools.add(cap(path[1], MAX_NAME));
    }
  }
  info.toolSections = [...tools].sort();
  return { ok: true, info };
}

// --- requirements.txt and setup.cfg summaries -------------------------------

export function parseRequirementsTxt(text: string): PyprojectParse {
  const info = emptyInfo('requirements.txt');
  let malformed = 0;
  const logical = text.replace(/\\\r?\n/g, ' ');
  for (const rawLine of logical.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    // Inline comments need whitespace before the #; a URL fragment
    // like #egg=name is part of the spec and stays.
    line = line.replace(/\s+#.*$/, '').trim();
    if (!line) {
      continue;
    }
    if (line.startsWith('-')) {
      // -r/-c includes, -e editable installs, index options: counted
      // and named as not followed, never opened or run.
      info.requirementOptions += 1;
      continue;
    }
    const [spec, ...markerParts] = line.split(';');
    const marker = markerParts.join(';').trim();
    const cleaned = spec.trim();
    if (!/^[A-Za-z0-9]/.test(cleaned)) {
      malformed += 1;
      continue;
    }
    info.dependencies.push(
      cap(marker ? `${cleaned} (${marker})` : cleaned, MAX_SPEC),
    );
  }
  if (malformed > 0) {
    info.warnings.push(
      malformed === 1
        ? '1 line could not be parsed'
        : `${malformed} lines could not be parsed`,
    );
  }
  if (info.dependencies.length === 0 && info.requirementOptions === 0) {
    return {
      ok: false,
      error:
        'requirements.txt declares no packages, so there is nothing to list.',
      errorHi:
        'requirements.txt में कोई package नहीं है, इसलिए बताने के लिए कुछ नहीं है।',
    };
  }
  return { ok: true, info };
}

const SETUP_CFG_TOOLS = new Set([
  'flake8',
  'mypy',
  'pytest',
  'pycodestyle',
  'coverage',
  'isort',
  'yapf',
]);

export function parseSetupCfg(text: string): PyprojectParse {
  const info = emptyInfo('setup.cfg');
  const sections = new Map<string, Map<string, string[]>>();
  let section: string | undefined;
  let key: string | undefined;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+#.*$/, '');
    if (!line.trim() || line.trim().startsWith('#') || line.trim().startsWith(';')) {
      continue;
    }
    const header = /^\s*\[([^\]]+)\]\s*$/.exec(line);
    if (header) {
      section = header[1].trim().toLowerCase();
      key = undefined;
      if (!sections.has(section)) {
        sections.set(section, new Map());
      }
      continue;
    }
    if (!section) {
      continue;
    }
    const indented = /^\s/.test(rawLine);
    const assignment = /^([^=:]+)[=:](.*)$/.exec(line.trim());
    if (!indented && assignment) {
      key = assignment[1].trim().toLowerCase();
      const entries = sections.get(section)!;
      entries.set(key, [assignment[2].trim()].filter(Boolean));
    } else if (key) {
      // Continuation lines are how install_requires lists packages.
      sections.get(section)!.get(key)!.push(line.trim());
    }
  }
  if (sections.size === 0) {
    return {
      ok: false,
      error: 'This does not look like a setup.cfg: no sections were found.',
      errorHi: 'यह setup.cfg जैसा नहीं लगता: कोई section नहीं मिला।',
    };
  }
  const first = (sec: string, k: string): string | undefined =>
    sections.get(sec)?.get(k)?.find((value) => value.length > 0);
  const list = (sec: string, k: string): string[] =>
    (sections.get(sec)?.get(k) ?? [])
      .flatMap((value) => value.split(','))
      .map((value) => cap(value.trim(), MAX_SPEC))
      .filter(Boolean);

  const name = first('metadata', 'name');
  const version = first('metadata', 'version');
  const description =
    first('metadata', 'description') ?? first('metadata', 'summary');
  info.name = name ? cap(name, MAX_NAME) : undefined;
  info.version = version ? cap(version, MAX_NAME) : undefined;
  info.description = description
    ? cap(description, MAX_SPOKEN_DESCRIPTION)
    : undefined;
  info.descriptionTruncated =
    description !== undefined &&
    description.replace(/\s+/g, ' ').trim().length >
      MAX_SPOKEN_DESCRIPTION;
  const pythonRequires = first('options', 'python_requires');
  info.requiresPython = pythonRequires
    ? cap(pythonRequires, MAX_SPEC)
    : undefined;
  info.dependencies = list('options', 'install_requires');
  const extras = sections.get('options.extras_require');
  if (extras) {
    info.optionalGroups = [...extras.keys()]
      .sort()
      .map((group) => ({
        name: cap(group, MAX_NAME),
        dependencies: list('options.extras_require', group),
      }))
      .filter((group) => group.dependencies.length > 0);
  }
  const entryPoints = sections.get('options.entry_points');
  if (entryPoints) {
    for (const group of [...entryPoints.keys()].sort()) {
      const entries = (entryPoints.get(group) ?? [])
        .map((line) => cap(line.split('=')[0].trim(), MAX_NAME))
        .filter(Boolean)
        .sort();
      if (group === 'console_scripts' || group === 'gui_scripts') {
        info.scripts.push(...entries);
      } else if (entries.length > 0) {
        info.entryPointGroups.push({
          name: cap(group, MAX_NAME),
          entries,
        });
      }
    }
    info.scripts = [...new Set(info.scripts)].sort();
  }
  info.toolSections = [...sections.keys()]
    .filter((sec) => SETUP_CFG_TOOLS.has(sec.split(':')[0]))
    .map((sec) => cap(sec, MAX_NAME))
    .sort();
  return { ok: true, info };
}

/** True for a file name this reader understands. */
export function isPythonProjectFileName(fileName: string): boolean {
  const base = fileName.split(/[\\/]/).at(-1)?.toLowerCase() ?? '';
  return (
    base === 'pyproject.toml' ||
    base === 'setup.cfg' ||
    base === 'requirements.txt' ||
    /^requirements[-_.].+\.txt$/.test(base) ||
    /^.+-requirements\.txt$/.test(base)
  );
}

export function parsePythonProjectFile(
  fileName: string,
  text: string,
): PyprojectParse {
  const base = fileName.split(/[\\/]/).at(-1)?.toLowerCase() ?? '';
  if (base === 'setup.cfg') {
    return parseSetupCfg(text);
  }
  if (base.endsWith('.txt')) {
    return parseRequirementsTxt(text);
  }
  return parsePyproject(text);
}

// --- Spoken formats ----------------------------------------------------------

function warningsNote(info: PyprojectInfo, hi: boolean): string {
  if (info.warnings.length === 0) {
    return '';
  }
  return hi
    ? ` चेतावनी: ${info.warnings.join('; ')}, इसलिए यह जानकारी अधूरी हो सकती है।`
    : ` Warning: ${info.warnings.join('; ')}, so this may be incomplete.`;
}

function groupSummary(
  groups: PythonDependencyGroup[],
  hi: boolean,
): string {
  const shown = groups.slice(0, 4).map((group) => {
    const deps = spokenList(group.dependencies, 5, hi);
    return deps
      ? `${group.name} (${group.dependencies.length}: ${deps})`
      : `${group.name} (0)`;
  });
  const rest = groups.length - shown.length;
  if (rest > 0) {
    shown.push(hi ? `और ${rest} group और` : `and ${rest} more groups`);
  }
  return shown.join('; ');
}

export function formatPyprojectSummary(
  info: PyprojectInfo,
  language: PyprojectLanguage = 'en',
): string {
  const hi = language === 'hi';
  const parts: string[] = [];
  if (hi) {
    const identity = info.name
      ? `${info.source} में project ${info.name} है${info.version ? `, version ${info.version}` : info.versionDynamic ? ', version build के समय तय होता है (dynamic)' : ''}।`
      : `${info.source} में project का नाम नहीं दिया है।`;
    parts.push(identity);
    if (info.description) {
      parts.push(
        `विवरण: ${info.description}${info.descriptionTruncated ? ' (विवरण लंबा था, छोटा करके बताया)' : ''}।`,
      );
    }
    parts.push(
      info.requiresPython
        ? `Python ${info.requiresPython} चाहिए${info.requiresPythonFromPoetry ? ' (Poetry से)' : ''}।`
        : 'Python का version नहीं दिया है।',
    );
    parts.push(
      info.dependencies.length > 0
        ? `${info.dependencies.length} dependencies हैं: ${spokenList(info.dependencies, MAX_SPOKEN_PYTHON_DEPENDENCIES, true)}।`
        : 'कोई dependency नहीं दी है।',
    );
    if (info.optionalGroups.length > 0) {
      parts.push(
        `${info.optionalGroups.length} optional group हैं: ${groupSummary(info.optionalGroups, true)}।`,
      );
    }
    if (info.dependencyGroups.length > 0) {
      parts.push(
        `${info.dependencyGroups.length} dependency group हैं: ${groupSummary(info.dependencyGroups, true)}।`,
      );
    }
    if (info.scripts.length > 0) {
      parts.push(
        `Scripts: ${spokenList(info.scripts, MAX_SPOKEN_PYTHON_NAMES, true)}।`,
      );
    }
    if (info.entryPointGroups.length > 0) {
      parts.push(
        `Entry points: ${info.entryPointGroups
          .slice(0, 4)
          .map(
            (group) =>
              `${group.name} (${spokenList(group.entries, 5, true)})`,
          )
          .join('; ')}।`,
      );
    }
    if (info.source === 'pyproject.toml') {
      parts.push(
        info.buildBackend
          ? `Build backend ${info.buildBackend} है${info.buildRequires.length > 0 ? `, build के लिए ${spokenList(info.buildRequires, 5, true)} चाहिए` : ''}।`
          : 'Build backend नहीं दिया है।',
      );
    }
    if (info.toolSections.length > 0) {
      parts.push(
        `Tool sections: ${spokenList(info.toolSections, MAX_SPOKEN_PYTHON_NAMES, true)}।`,
      );
    }
    if (info.requirementOptions > 0) {
      parts.push(
        `${info.requirementOptions} option line हैं जिन्हें मैंने follow नहीं किया।`,
      );
    }
    parts.push('कुछ install नहीं किया गया और online कुछ check नहीं किया।');
    return parts.join(' ') + warningsNote(info, true);
  }

  const identity = info.name
    ? `${info.source} declares the project ${info.name}${info.version ? `, version ${info.version}` : info.versionDynamic ? ', with a dynamic version set at build time' : ''}.`
    : `${info.source} declares no project name.`;
  parts.push(identity);
  if (info.description) {
    parts.push(
      `Description: ${info.description}${info.descriptionTruncated ? ' (description capped)' : ''}.`,
    );
  }
  parts.push(
    info.requiresPython
      ? `Requires Python ${info.requiresPython}${info.requiresPythonFromPoetry ? ' (from Poetry)' : ''}.`
      : 'No Python version is declared.',
  );
  parts.push(
    info.dependencies.length > 0
      ? `${info.dependencies.length} ${info.dependencies.length === 1 ? 'dependency' : 'dependencies'}: ${spokenList(info.dependencies, MAX_SPOKEN_PYTHON_DEPENDENCIES, false)}.`
      : 'No dependencies are declared.',
  );
  if (info.optionalGroups.length > 0) {
    parts.push(
      `${info.optionalGroups.length} optional ${info.optionalGroups.length === 1 ? 'group' : 'groups'}: ${groupSummary(info.optionalGroups, false)}.`,
    );
  }
  if (info.dependencyGroups.length > 0) {
    parts.push(
      `${info.dependencyGroups.length} dependency ${info.dependencyGroups.length === 1 ? 'group' : 'groups'}: ${groupSummary(info.dependencyGroups, false)}.`,
    );
  }
  if (info.scripts.length > 0) {
    parts.push(
      `Scripts: ${spokenList(info.scripts, MAX_SPOKEN_PYTHON_NAMES, false)}.`,
    );
  }
  if (info.entryPointGroups.length > 0) {
    parts.push(
      `Entry points: ${info.entryPointGroups
        .slice(0, 4)
        .map(
          (group) =>
            `${group.name} (${spokenList(group.entries, 5, false)})`,
        )
        .join('; ')}.`,
    );
  }
  if (info.source === 'pyproject.toml') {
    parts.push(
      info.buildBackend
        ? `Build backend ${info.buildBackend}${info.buildRequires.length > 0 ? `, build requires ${spokenList(info.buildRequires, 5, false)}` : ''}.`
        : 'No build backend is declared.',
    );
  }
  if (info.toolSections.length > 0) {
    parts.push(
      `Tool sections: ${spokenList(info.toolSections, MAX_SPOKEN_PYTHON_NAMES, false)}.`,
    );
  }
  if (info.requirementOptions > 0) {
    parts.push(
      `${info.requirementOptions} option ${info.requirementOptions === 1 ? 'line was' : 'lines were'} not followed.`,
    );
  }
  parts.push('Nothing was installed and nothing was checked online.');
  return parts.join(' ') + warningsNote(info, false);
}

export function formatPythonVersion(
  info: PyprojectInfo,
  language: PyprojectLanguage = 'en',
): string {
  const hi = language === 'hi';
  if (info.requiresPython) {
    return hi
      ? `इस project को Python ${info.requiresPython} चाहिए, जैसा ${info.source} में दिया है${info.requiresPythonFromPoetry ? ' (Poetry से)' : ''}। कौनसा Python install है, यह मैंने check नहीं किया।`
      : `This project requires Python ${info.requiresPython}, as declared in ${info.source}${info.requiresPythonFromPoetry ? ' (from Poetry)' : ''}. I did not check which Python is installed.`;
  }
  if (info.source === 'requirements.txt') {
    return hi
      ? 'requirements.txt में Python का version नहीं होता, इसलिए मैं नहीं बता सकता। pyproject.toml या setup.cfg में requires-python देखो।'
      : 'requirements.txt does not declare a Python version, so I cannot tell from it. Look for requires-python in pyproject.toml or python_requires in setup.cfg.';
  }
  return hi
    ? `${info.source} में Python का version नहीं दिया है, इसलिए मैं अंदाज़ा नहीं लगाऊँगा।`
    : `No Python version is declared in ${info.source}, so I will not guess one.`;
}

export function formatPythonDependencies(
  info: PyprojectInfo,
  language: PyprojectLanguage = 'en',
): string {
  const hi = language === 'hi';
  const parts: string[] = [];
  const project = info.name ? ` ${info.name}` : '';
  if (hi) {
    parts.push(
      info.dependencies.length > 0
        ? `${info.source} में${project ? ` project${project} की` : ''} ${info.dependencies.length} Python dependencies हैं: ${spokenList(info.dependencies, MAX_SPOKEN_PYTHON_DEPENDENCIES, true)}।`
        : `${info.source} में कोई Python dependency नहीं दी है।`,
    );
    if (info.optionalGroups.length > 0) {
      parts.push(
        `Optional groups: ${groupSummary(info.optionalGroups, true)}।`,
      );
    }
    if (info.dependencyGroups.length > 0) {
      parts.push(
        `Dependency groups: ${groupSummary(info.dependencyGroups, true)}।`,
      );
    }
    if (info.requirementOptions > 0) {
      parts.push(
        `${info.requirementOptions} option line हैं जिन्हें मैंने follow नहीं किया।`,
      );
    }
    parts.push('कुछ install नहीं किया गया।');
    return parts.join(' ') + warningsNote(info, true);
  }
  parts.push(
    info.dependencies.length > 0
      ? `${info.dependencies.length} Python ${info.dependencies.length === 1 ? 'dependency' : 'dependencies'}${project ? ` for ${info.name}` : ''} in ${info.source}: ${spokenList(info.dependencies, MAX_SPOKEN_PYTHON_DEPENDENCIES, false)}.`
      : `No Python dependencies are declared in ${info.source}.`,
  );
  if (info.optionalGroups.length > 0) {
    parts.push(
      `Optional groups: ${groupSummary(info.optionalGroups, false)}.`,
    );
  }
  if (info.dependencyGroups.length > 0) {
    parts.push(
      `Dependency groups: ${groupSummary(info.dependencyGroups, false)}.`,
    );
  }
  if (info.requirementOptions > 0) {
    parts.push(
      `${info.requirementOptions} option ${info.requirementOptions === 1 ? 'line was' : 'lines were'} not followed.`,
    );
  }
  parts.push('Nothing was installed.');
  return parts.join(' ') + warningsNote(info, false);
}

export function formatPyprojectNotFound(
  language: PyprojectLanguage = 'en',
): string {
  return language === 'hi'
    ? 'इस project में pyproject.toml, setup.cfg या requirements.txt नहीं मिला, इसलिए Python project की जानकारी नहीं बता सकता।'
    : 'No pyproject.toml, setup.cfg or requirements.txt was found in this project, so there is no Python project to read.';
}

export function formatPyprojectNoWorkspace(
  language: PyprojectLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई project folder खुला नहीं है। पहले folder खोलो, फिर pyproject के बारे में पूछो।'
    : 'No project folder is open. Open a folder first, then ask about its pyproject.';
}
