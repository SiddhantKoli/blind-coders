/**
 * Helm chart reader — pure TypeScript, no VS Code dependency.
 *
 * A focused YAML scanner (read-only, offline, in the same
 * spirit as k8sPure.ts — no YAML dependency): maps, lists,
 * plain/quoted scalars, flow lists and flow maps, block
 * scalars. Anchors and tags on a value are stepped over to
 * the value they decorate; aliases become unreadable values,
 * never invented. A Chart.yaml / values.yaml / Chart.lock
 * whose structure cannot be read is named unreadable instead
 * of guessed at.
 *
 * Safety is by construction: secret-looking values keys keep
 * only their name and type — the value is dropped while
 * extracting, before any spoken string is built — and a
 * dependency repository URL is reduced to its host, so any
 * credentials embedded in it are stripped and never spoken.
 * helm is never run, templates are never rendered (Go
 * template expressions are not evaluated; only literal
 * `kind:` lines are noticed), and no cluster or chart
 * repository is contacted; the formats say so.
 */

export type HelmLanguage = 'en' | 'hi';

export interface HelmDependency {
  name: string;
  version?: string;
  alias?: string;
  /** Repository host only — credentials stripped, path dropped. */
  repositoryHost?: string;
  /** Repository was an "@alias" reference, spoken as the alias. */
  repositoryAlias?: string;
  /** Repository was a local file path. */
  repositoryLocal?: boolean;
  condition?: string;
  tags: string[];
}

export interface HelmChart {
  name?: string;
  version?: string;
  appVersion?: string;
  /** "application" / "library" as written; absent means application. */
  type?: string;
  description?: string;
  kubeVersion?: string;
  maintainers: string[];
  dependencies: HelmDependency[];
}

export type HelmValueType =
  | 'map'
  | 'list'
  | 'string'
  | 'number'
  | 'bool'
  | 'empty';

export interface HelmValueKey {
  key: string;
  type: HelmValueType;
  /**
   * Spoken scalar default. Only set for non-secret-looking
   * keys; secret-looking keys never carry a value here.
   */
  defaultValue?: string;
  secret: boolean;
}

export interface HelmValues {
  keys: HelmValueKey[];
  imageRepository?: string;
  imageTag?: string;
  replicaCount?: string;
  serviceType?: string;
}

export type HelmTemplateRole = 'template' | 'helpers' | 'notes' | 'test';

export interface HelmTemplate {
  /** Path relative to templates/, e.g. "tests/test-connection.yaml". */
  name: string;
  role: HelmTemplateRole;
  /** Literal `kind:` values noticed, never rendered. */
  kinds: string[];
  /** Over the size cap: listed by name, kind not read. */
  tooLarge?: boolean;
}

export interface HelmChartData {
  chart?: HelmChart;
  chartProblem?: 'malformed' | 'too-large';
  values?: HelmValues;
  valuesProblem?: 'missing' | 'malformed' | 'too-large';
  lockDependencies?: HelmDependency[];
  lockProblem?: 'malformed' | 'too-large';
  templates: HelmTemplate[];
  templatesDir: boolean;
  /** Template files beyond the listing cap, counted not named. */
  templatesOverCap: number;
}

export const HELM_MAX_BYTES = 1024 * 1024;
export const HELM_TEMPLATE_LIST_CAP = 200;

const DESCRIPTION_CAP = 200;
const DEFAULT_CAP = 60;

// --- Focused YAML reading ---------------------------------------------------
//
// Maps, lists, scalars, flow lists/maps, block scalars — the
// shapes Chart.yaml, values.yaml and Chart.lock actually use.
// Aliases become an UNREADABLE sentinel; structural nonsense
// (tab indentation, a line that fits no map or list, an
// unclosed quote or flow value) throws YamlMalformed so the
// file is named unreadable.

const UNREADABLE = Symbol('unreadable-yaml-value');

type YamlValue =
  | string
  | number
  | boolean
  | null
  | YamlValue[]
  | { [key: string]: YamlValue }
  | typeof UNREADABLE;

class YamlMalformed extends Error {}

interface YamlLine {
  indent: number;
  text: string;
}

function yamlLines(text: string): YamlLine[] {
  // First document only: Chart.yaml / values.yaml / Chart.lock
  // are single-document files.
  const rawLines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const doc: string[] = [];
  let started = false;
  for (const raw of rawLines) {
    if (/^---(?:[ \t]+(.*))?$/.test(raw)) {
      if (started) {
        break;
      }
      started = true;
      const rest = /^---[ \t]+(.*)$/.exec(raw)?.[1]?.trim();
      if (rest) {
        doc.push(rest);
      }
      continue;
    }
    if (/^\.\.\.(?:[ \t]+#.*)?$/.test(raw) && started) {
      break;
    }
    if (raw.trim() && !raw.trim().startsWith('#')) {
      started = true;
    }
    doc.push(raw);
  }
  return doc.map((raw) => {
    if (/^\s*\t/.test(raw) && raw.trim()) {
      throw new YamlMalformed('tab indentation');
    }
    const indent = /^[ ]*/.exec(raw)?.[0].length ?? 0;
    return { indent, text: raw.slice(indent).replace(/\s+$/, '') };
  });
}

function isBlankOrComment(line: YamlLine): boolean {
  return !line.text || line.text.startsWith('#');
}

function isListItem(text: string): boolean {
  return text === '-' || text.startsWith('- ');
}

/** Split "key: value" / "key:" at the first colon+space or colon+EOL. */
function splitKey(
  text: string,
): { key: string; rest: string } | undefined {
  let quote: string | undefined;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) {
        quote = undefined;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ':' && (i === text.length - 1 || text[i + 1] === ' ')) {
      const key = text.slice(0, i).trim();
      if (!key) {
        return undefined;
      }
      return { key, rest: text.slice(i + 1).trim() };
    }
    if (ch === '{' || ch === '[') {
      return undefined;
    }
  }
  return undefined;
}

/** Strip a trailing " # comment" outside quotes. */
function stripComment(text: string): string {
  let quote: string | undefined;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote && text[i - 1] !== '\\') {
        quote = undefined;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '#' && (i === 0 || text[i - 1] === ' ')) {
      return text.slice(0, i).replace(/\s+$/, '');
    }
  }
  return text;
}

function splitFlow(inner: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | undefined;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (quote) {
      if (ch === quote && inner[i - 1] !== '\\') {
        quote = undefined;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '[' || ch === '{') {
      depth++;
    } else if (ch === ']' || ch === '}') {
      depth--;
    } else if (ch === ',' && depth === 0) {
      parts.push(inner.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (quote || depth !== 0) {
    throw new YamlMalformed('unclosed flow value');
  }
  const tail = inner.slice(start).trim();
  if (tail) {
    parts.push(tail);
  }
  return parts;
}

function parseScalar(raw: string): YamlValue {
  let text = stripComment(raw).trim();
  // Step over anchors and tags to the value they decorate.
  for (;;) {
    const decorated = /^(?:&[^\s]+|!!?[^\s]+)\s+(.*)$/.exec(text);
    if (!decorated) {
      break;
    }
    text = decorated[1].trim();
  }
  if (!text || text === '~' || /^null$/i.test(text)) {
    return null;
  }
  if (text.startsWith('*')) {
    return UNREADABLE;
  }
  if (text.startsWith('"')) {
    const match = /^"((?:[^"\\]|\\.)*)"\s*$/.exec(text);
    if (!match) {
      throw new YamlMalformed('unclosed double quote');
    }
    try {
      return JSON.parse(`"${match[1]}"`) as string;
    } catch {
      return match[1].replace(/\\(.)/g, '$1');
    }
  }
  if (text.startsWith("'")) {
    const match = /^'((?:[^']|'')*)'\s*$/.exec(text);
    if (!match) {
      throw new YamlMalformed('unclosed single quote');
    }
    return match[1].replace(/''/g, "'");
  }
  if (text.startsWith('[')) {
    if (!text.endsWith(']')) {
      throw new YamlMalformed('unclosed flow list');
    }
    const inner = text.slice(1, -1).trim();
    return inner ? splitFlow(inner).map(parseScalar) : [];
  }
  if (text.startsWith('{')) {
    if (!text.endsWith('}')) {
      throw new YamlMalformed('unclosed flow map');
    }
    const inner = text.slice(1, -1).trim();
    const map: { [key: string]: YamlValue } = {};
    if (inner) {
      for (const part of splitFlow(inner)) {
        const entry = splitKey(part);
        if (!entry) {
          throw new YamlMalformed('flow map entry without a key');
        }
        map[unquoteKey(entry.key)] = entry.rest
          ? parseScalar(entry.rest)
          : null;
      }
    }
    return map;
  }
  if (/^(?:true|false)$/i.test(text)) {
    return text.toLowerCase() === 'true';
  }
  if (/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text)) {
    return Number(text);
  }
  return text;
}

function unquoteKey(key: string): string {
  const value = parseScalar(key);
  return typeof value === 'string' ? value : key;
}

interface Parser {
  lines: YamlLine[];
}

function nextSignificant(parser: Parser, from: number): number {
  let i = from;
  while (i < parser.lines.length && isBlankOrComment(parser.lines[i])) {
    i++;
  }
  return i;
}

function parseBlock(
  parser: Parser,
  from: number,
  minIndent: number,
): [YamlValue, number] {
  const i = nextSignificant(parser, from);
  if (i >= parser.lines.length) {
    return [null, i];
  }
  const line = parser.lines[i];
  if (line.indent < minIndent) {
    return [null, i];
  }
  if (isListItem(line.text)) {
    return parseList(parser, i, line.indent);
  }
  if (splitKey(line.text)) {
    return parseMap(parser, i, line.indent);
  }
  return [parseScalar(line.text), i + 1];
}

function parseMap(
  parser: Parser,
  from: number,
  indent: number,
): [{ [key: string]: YamlValue }, number] {
  const map: { [key: string]: YamlValue } = {};
  let i = from;
  for (;;) {
    i = nextSignificant(parser, i);
    if (i >= parser.lines.length) {
      break;
    }
    const line = parser.lines[i];
    if (line.indent !== indent || isListItem(line.text)) {
      break;
    }
    const entry = splitKey(line.text);
    if (!entry) {
      throw new YamlMalformed('line without a key in a map');
    }
    const key = unquoteKey(entry.key);
    if (entry.rest && /^[|>][+-]?\d?\s*(?:#.*)?$/.test(entry.rest)) {
      // Block scalar: consume the deeper-indented lines.
      const folded = entry.rest.startsWith('>');
      const parts: string[] = [];
      i++;
      while (i < parser.lines.length) {
        const part = parser.lines[i];
        if (part.text && part.indent <= indent) {
          break;
        }
        parts.push(part.text);
        i++;
      }
      map[key] = parts.join(folded ? ' ' : '\n').trim();
      continue;
    }
    if (entry.rest) {
      let value = parseScalar(entry.rest);
      i++;
      if (typeof value === 'string' && !/^["'[{]/.test(entry.rest.trim())) {
        // Plain scalars may wrap onto deeper-indented lines.
        for (;;) {
          const j = nextSignificant(parser, i);
          if (
            j >= parser.lines.length ||
            parser.lines[j].indent <= indent
          ) {
            break;
          }
          value = `${value} ${stripComment(parser.lines[j].text).trim()}`;
          i = j + 1;
        }
      }
      map[key] = value;
      continue;
    }
    const j = nextSignificant(parser, i + 1);
    if (j >= parser.lines.length || parser.lines[j].indent < indent) {
      map[key] = null;
      i++;
    } else if (parser.lines[j].indent > indent) {
      const [value, next] = parseBlock(parser, j, indent + 1);
      map[key] = value;
      i = next;
    } else if (isListItem(parser.lines[j].text)) {
      // Indentless sequence: list items level with their key.
      const [value, next] = parseList(parser, j, indent);
      map[key] = value;
      i = next;
    } else {
      map[key] = null;
      i++;
    }
  }
  return [map, i];
}

function parseList(
  parser: Parser,
  from: number,
  indent: number,
): [YamlValue[], number] {
  const items: YamlValue[] = [];
  let i = from;
  for (;;) {
    i = nextSignificant(parser, i);
    if (i >= parser.lines.length) {
      break;
    }
    const line = parser.lines[i];
    if (line.indent !== indent || !isListItem(line.text)) {
      break;
    }
    const content = line.text.slice(1).trimStart();
    if (!content) {
      const j = nextSignificant(parser, i + 1);
      if (j < parser.lines.length && parser.lines[j].indent > indent) {
        const [value, next] = parseBlock(parser, j, indent + 1);
        items.push(value);
        i = next;
      } else {
        items.push(null);
        i++;
      }
      continue;
    }
    // Rewrite "- name: redis" as a virtual line aligned with
    // its continuation lines, then parse the item as a block.
    const contentIndent = indent + (line.text.length - content.length);
    parser.lines[i] = { indent: contentIndent, text: content };
    const [value, next] = parseBlock(parser, i, contentIndent);
    items.push(value);
    i = next;
  }
  return [items, i];
}

function parseYamlDocument(text: string): YamlValue {
  const parser: Parser = { lines: yamlLines(text) };
  const first = nextSignificant(parser, 0);
  if (first >= parser.lines.length) {
    return null;
  }
  const [value, next] = parseBlock(parser, first, parser.lines[first].indent);
  const leftover = nextSignificant(parser, next);
  if (leftover < parser.lines.length) {
    throw new YamlMalformed('structure left over after the document');
  }
  return value;
}

// --- Extraction -------------------------------------------------------------

function asMap(
  value: YamlValue | undefined,
): { [key: string]: YamlValue } | undefined {
  return value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
    ? value
    : undefined;
}

function asList(value: YamlValue | undefined): YamlValue[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: YamlValue | undefined): string | undefined {
  if (typeof value === 'string') {
    return value.trim() ? value.trim() : undefined;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return undefined;
}

function capText(text: string, cap: number): string {
  return text.length > cap ? `${text.slice(0, cap - 1).trimEnd()}…` : text;
}

/**
 * Reduce a dependency repository to what may be spoken: the
 * host only for a URL (any embedded credentials stripped,
 * path dropped), the alias for "@stable", or a local-path
 * marker for file:// and relative paths.
 */
export function helmRepositorySource(
  repository: string,
): Pick<
  HelmDependency,
  'repositoryHost' | 'repositoryAlias' | 'repositoryLocal'
> {
  const value = repository.trim();
  if (value.startsWith('@')) {
    return { repositoryAlias: value.slice(1) };
  }
  if (
    /^file:/i.test(value) ||
    value.startsWith('.') ||
    value.startsWith('/') ||
    value.startsWith('~')
  ) {
    return { repositoryLocal: true };
  }
  const url = /^[a-z][a-z0-9+.-]*:\/\/(?:[^/@]*@)?([^/:?#]+)/i.exec(value);
  if (url) {
    return { repositoryHost: url[1].toLowerCase() };
  }
  const bare = /^(?:[^/@]*@)?([^/:?#]+)(?:\/|$)/.exec(value);
  if (bare && bare[1].includes('.')) {
    return { repositoryHost: bare[1].toLowerCase() };
  }
  return {};
}

/** Strip any userinfo from a URL-shaped scalar before speaking it. */
function stripUrlCredentials(text: string): string {
  return text.replace(
    /^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/i,
    '$1',
  );
}

function parseDependencies(value: YamlValue | undefined): HelmDependency[] {
  const dependencies: HelmDependency[] = [];
  for (const item of asList(value)) {
    const map = asMap(item);
    const name = map ? asString(map.name) : undefined;
    if (!map || !name) {
      continue;
    }
    const repository = asString(map.repository);
    const tags = asList(map.tags)
      .map((tag) => asString(tag))
      .filter((tag): tag is string => Boolean(tag));
    const singleTag = asString(map.tags);
    dependencies.push({
      name,
      version: asString(map.version),
      alias: asString(map.alias),
      ...(repository ? helmRepositorySource(repository) : {}),
      condition: asString(map.condition),
      tags: tags.length ? tags : singleTag ? [singleTag] : [],
    });
  }
  return dependencies;
}

/** Parse Chart.yaml; undefined when it cannot be read as a map. */
export function parseHelmChart(text: string): HelmChart | undefined {
  let doc: YamlValue;
  try {
    doc = parseYamlDocument(text);
  } catch {
    return undefined;
  }
  const map = asMap(doc);
  if (!map) {
    return undefined;
  }
  const maintainers: string[] = [];
  for (const item of asList(map.maintainers)) {
    const name = asString(asMap(item)?.name) ?? asString(item);
    if (name) {
      maintainers.push(name);
    }
  }
  const description = asString(map.description);
  return {
    name: asString(map.name),
    version: asString(map.version),
    appVersion: asString(map.appVersion),
    type: asString(map.type),
    description: description
      ? capText(description.replace(/\s+/g, ' '), DESCRIPTION_CAP)
      : undefined,
    kubeVersion: asString(map.kubeVersion),
    maintainers,
    dependencies: parseDependencies(map.dependencies),
  };
}

/** Parse Chart.lock dependencies; undefined when unreadable. */
export function parseHelmLock(
  text: string,
): HelmDependency[] | undefined {
  let doc: YamlValue;
  try {
    doc = parseYamlDocument(text);
  } catch {
    return undefined;
  }
  const map = asMap(doc);
  if (!map) {
    return undefined;
  }
  return parseDependencies(map.dependencies);
}

const SECRET_KEY =
  /pass(word|wd|phrase)?|secret|token|api[_-]?key|private[_-]?key|credential|auth(?!or)|cert|(?:^|[_-])key$/i;

/** Does this values key look like it holds a secret? */
export function isSecretHelmKey(key: string): boolean {
  // Camel-case suffix too: tlsKey, signingKey — but not "monkey".
  return SECRET_KEY.test(key) || /[a-z0-9]Key$/.test(key);
}

function valueTypeOf(value: YamlValue): HelmValueType {
  if (value === null || value === UNREADABLE) {
    return 'empty';
  }
  if (Array.isArray(value)) {
    return 'list';
  }
  if (typeof value === 'object') {
    return 'map';
  }
  if (typeof value === 'number') {
    return 'number';
  }
  if (typeof value === 'boolean') {
    return 'bool';
  }
  return 'string';
}

/**
 * Parse values.yaml top-level keys. Secret-looking keys keep
 * name and type only; their value never enters the model.
 * Undefined when the file cannot be read as a map.
 */
export function parseHelmValues(text: string): HelmValues | undefined {
  let doc: YamlValue;
  try {
    doc = parseYamlDocument(text);
  } catch {
    return undefined;
  }
  if (doc === null) {
    return { keys: [] };
  }
  const map = asMap(doc);
  if (!map) {
    return undefined;
  }
  const keys: HelmValueKey[] = [];
  for (const [key, value] of Object.entries(map)) {
    const secret = isSecretHelmKey(key);
    const type = valueTypeOf(value);
    const scalar =
      !secret &&
      (type === 'string' || type === 'number' || type === 'bool')
        ? asString(value)
        : undefined;
    keys.push({
      key,
      type,
      secret,
      defaultValue: scalar
        ? capText(stripUrlCredentials(scalar), DEFAULT_CAP)
        : undefined,
    });
  }
  const image = asMap(map.image);
  const service = asMap(map.service);
  const imageRepository = image ? asString(image.repository) : undefined;
  return {
    keys,
    imageRepository: imageRepository
      ? capText(stripUrlCredentials(imageRepository), DEFAULT_CAP)
      : undefined,
    imageTag: image ? asString(image.tag) : undefined,
    replicaCount: asString(map.replicaCount),
    serviceType: service ? asString(service.type) : undefined,
  };
}

/**
 * Classify templates/ entries. Kinds come only from literal
 * `kind:` lines — a kind written by a Go template expression
 * is not guessed, and nothing is rendered.
 */
export function classifyHelmTemplates(
  entries: { name: string; text?: string; tooLarge?: boolean }[],
): HelmTemplate[] {
  const templates = entries.map((entry) => {
    const base = entry.name.split('/').pop() ?? entry.name;
    const role: HelmTemplateRole =
      base === 'NOTES.txt'
        ? 'notes'
        : base.endsWith('.tpl')
          ? 'helpers'
          : entry.name.split('/').includes('tests') ||
              /^test[-_.]/i.test(base)
            ? 'test'
            : 'template';
    const kinds: string[] = [];
    if (entry.text && role !== 'helpers' && role !== 'notes') {
      for (const line of entry.text.split(/\r?\n/)) {
        const kind = /^kind:\s*"?([A-Za-z][\w.-]*)"?\s*(?:#.*)?$/.exec(
          line,
        );
        if (kind && !kinds.includes(kind[1]) && kinds.length < 3) {
          kinds.push(kind[1]);
        }
      }
    }
    return {
      name: entry.name,
      role,
      kinds,
      ...(entry.tooLarge ? { tooLarge: true } : {}),
    };
  });
  const order: Record<HelmTemplateRole, number> = {
    template: 0,
    test: 1,
    helpers: 2,
    notes: 3,
  };
  return templates.sort(
    (a, b) =>
      order[a.role] - order[b.role] || a.name.localeCompare(b.name),
  );
}

// --- Spoken formats ---------------------------------------------------------

function cappedList(
  items: string[],
  cap: number,
  language: HelmLanguage,
): string {
  if (items.length <= cap) {
    return items.join(', ');
  }
  const more = items.length - cap;
  return language === 'hi'
    ? `${items.slice(0, cap).join(', ')}, और ${more} और`
    : `${items.slice(0, cap).join(', ')}, and ${more} more`;
}

function readOnlyNote(language: HelmLanguage): string {
  return language === 'hi'
    ? 'यह सिर्फ़ पढ़ा गया है: helm नहीं चलाया गया, templates render नहीं किए गए, और किसी cluster या chart repository से संपर्क नहीं किया गया।'
    : 'Read-only: helm was not run, templates were not rendered, and no cluster or chart repository was contacted.';
}

function chartLabel(data: HelmChartData, language: HelmLanguage): string {
  return (
    data.chart?.name ??
    (language === 'hi' ? 'यह chart' : 'this chart')
  );
}

function dependencySpoken(
  dependency: HelmDependency,
  language: HelmLanguage,
): string {
  const hi = language === 'hi';
  const parts: string[] = [dependency.name];
  if (dependency.alias) {
    parts.push(hi ? `alias ${dependency.alias}` : `as alias ${dependency.alias}`);
  }
  if (dependency.version) {
    parts.push(hi ? `version ${dependency.version}` : `version ${dependency.version}`);
  }
  if (dependency.repositoryHost) {
    parts.push(
      hi
        ? `${dependency.repositoryHost} से`
        : `from ${dependency.repositoryHost}`,
    );
  } else if (dependency.repositoryAlias) {
    parts.push(
      hi
        ? `repository alias ${dependency.repositoryAlias} से`
        : `from repository alias ${dependency.repositoryAlias}`,
    );
  } else if (dependency.repositoryLocal) {
    parts.push(hi ? 'local path से' : 'from a local path');
  }
  const notes: string[] = [];
  if (dependency.condition) {
    notes.push(`condition ${dependency.condition}`);
  }
  if (dependency.tags.length) {
    notes.push(`tags ${cappedList(dependency.tags, 4, language)}`);
  }
  const spoken = parts.join(' ');
  return notes.length ? `${spoken} (${notes.join('; ')})` : spoken;
}

function chartProblemSentence(
  data: HelmChartData,
  label: string,
  language: HelmLanguage,
): string | undefined {
  if (data.chartProblem === 'too-large') {
    return language === 'hi'
      ? `${label} में Chart.yaml एक megabyte से बड़ी है, इसलिए उसे पढ़ने से मना कर दिया।`
      : `Chart.yaml in ${label} is over one megabyte, so I refused to read it.`;
  }
  if (data.chartProblem === 'malformed') {
    return language === 'hi'
      ? `${label} में Chart.yaml पढ़ी नहीं जा सकी — वह malformed लगती है, इसलिए मैं अंदाज़ा नहीं लगाऊँगा कि यह chart क्या है।`
      : `Chart.yaml in ${label} could not be read — it looks malformed, so I will not guess what this chart is.`;
  }
  return undefined;
}

export function formatExplainHelmChart(
  data: HelmChartData,
  label: string,
  language: HelmLanguage = 'en',
): string {
  const hi = language === 'hi';
  const problem = chartProblemSentence(data, label, language);
  if (problem || !data.chart) {
    return [problem, readOnlyNote(language)]
      .filter(Boolean)
      .join(' ');
  }
  const chart = data.chart;
  const sentences: string[] = [];
  const facts: string[] = [];
  facts.push(
    chart.version
      ? hi
        ? `version ${chart.version}`
        : `version ${chart.version}`
      : hi
        ? 'chart version नहीं दिया'
        : 'no chart version given',
  );
  if (chart.appVersion) {
    facts.push(
      hi ? `app version ${chart.appVersion}` : `app version ${chart.appVersion}`,
    );
  }
  facts.push(
    chart.type
      ? hi
        ? `type ${chart.type}`
        : `type ${chart.type}`
      : hi
        ? 'type नहीं दिया, इसलिए default application'
        : 'type not given, so application by default',
  );
  sentences.push(
    hi
      ? `${label} में Helm chart ${chart.name ?? '(नाम नहीं दिया)'}: ${facts.join(', ')}।`
      : `Helm chart ${chart.name ?? 'with no name given'} in ${label}: ${facts.join(', ')}.`,
  );
  if (chart.description) {
    const end = /[.!?…]$/.test(chart.description) ? '' : hi ? '।' : '.';
    sentences.push(
      hi
        ? `विवरण: "${chart.description}"${end}`
        : `Description: "${chart.description}"${end}`,
    );
  }
  if (chart.kubeVersion) {
    sentences.push(
      hi
        ? `इसे Kubernetes ${chart.kubeVersion} चाहिए।`
        : `It needs Kubernetes ${chart.kubeVersion}.`,
    );
  }
  if (chart.maintainers.length) {
    sentences.push(
      hi
        ? `Maintainers: ${cappedList(chart.maintainers, 5, language)}।`
        : `Maintainers: ${cappedList(chart.maintainers, 5, language)}.`,
    );
  }
  if (chart.dependencies.length) {
    const spoken = chart.dependencies.map((dependency) =>
      dependencySpoken(dependency, language),
    );
    sentences.push(
      hi
        ? `यह ${chart.dependencies.length} charts पर निर्भर है: ${cappedList(spoken, 8, language)}।`
        : `It depends on ${chart.dependencies.length} ${chart.dependencies.length === 1 ? 'chart' : 'charts'}: ${cappedList(spoken, 8, language)}.`,
    );
  } else {
    sentences.push(
      hi ? 'कोई dependency घोषित नहीं है।' : 'No dependencies are declared.',
    );
  }
  if (data.lockDependencies) {
    const spoken = data.lockDependencies.map((dependency) =>
      dependency.version
        ? `${dependency.name} ${dependency.version}`
        : dependency.name,
    );
    sentences.push(
      hi
        ? `Chart.lock ${data.lockDependencies.length} dependencies pin करती है: ${cappedList(spoken, 8, language)}।`
        : `Chart.lock pins ${data.lockDependencies.length} ${data.lockDependencies.length === 1 ? 'dependency' : 'dependencies'}: ${cappedList(spoken, 8, language)}.`,
    );
  } else if (data.lockProblem === 'malformed') {
    sentences.push(
      hi
        ? 'Chart.lock मौजूद है लेकिन पढ़ी नहीं जा सकी।'
        : 'Chart.lock is present but could not be read.',
    );
  } else if (data.lockProblem === 'too-large') {
    sentences.push(
      hi
        ? 'Chart.lock एक megabyte से बड़ी है, इसलिए नहीं पढ़ी गई।'
        : 'Chart.lock is over one megabyte, so it was not read.',
    );
  }
  const templateTotal = data.templates.length + data.templatesOverCap;
  if (data.templatesDir || data.values) {
    const bits: string[] = [];
    if (data.templatesDir) {
      bits.push(
        hi
          ? `${templateTotal} templates`
          : `${templateTotal} ${templateTotal === 1 ? 'template' : 'templates'}`,
      );
    }
    if (data.values) {
      bits.push(
        hi
          ? `${data.values.keys.length} top-level values keys`
          : `${data.values.keys.length} top-level values ${data.values.keys.length === 1 ? 'key' : 'keys'}`,
      );
    }
    sentences.push(
      hi ? `इसमें ${bits.join(' और ')} हैं।` : `It has ${bits.join(' and ')}.`,
    );
  }
  sentences.push(readOnlyNote(language));
  return sentences.join(' ');
}

export function formatHelmValues(
  data: HelmChartData,
  label: string,
  language: HelmLanguage = 'en',
): string {
  const hi = language === 'hi';
  const name = chartLabel(data, language);
  const sentences: string[] = [];
  const problem = chartProblemSentence(data, label, language);
  if (problem) {
    sentences.push(problem);
  }
  if (data.valuesProblem === 'missing' || !data.values) {
    if (data.valuesProblem === 'malformed') {
      sentences.push(
        hi
          ? `${label} में values.yaml पढ़ी नहीं जा सकी — वह malformed लगती है।`
          : `values.yaml in ${label} could not be read — it looks malformed.`,
      );
    } else if (data.valuesProblem === 'too-large') {
      sentences.push(
        hi
          ? `${label} में values.yaml एक megabyte से बड़ी है, इसलिए उसे पढ़ने से मना कर दिया।`
          : `values.yaml in ${label} is over one megabyte, so I refused to read it.`,
      );
    } else {
      sentences.push(
        hi
          ? `Chart ${name} के पास Chart.yaml के साथ कोई values.yaml नहीं है, इसलिए default values file नहीं है।`
          : `Chart ${name} has no values.yaml beside Chart.yaml, so it has no default values file.`,
      );
    }
    sentences.push(readOnlyNote(language));
    return sentences.join(' ');
  }
  const values = data.values;
  if (values.keys.length === 0) {
    sentences.push(
      hi
        ? `Chart ${name} की values.yaml खाली है — कोई top-level values key नहीं है।`
        : `Chart ${name} has an empty values.yaml — no top-level values keys.`,
    );
    sentences.push(readOnlyNote(language));
    return sentences.join(' ');
  }
  const spoken = values.keys.map((entry) => {
    const notes: string[] = [entry.type];
    if (entry.secret && entry.type !== 'map' && entry.type !== 'list') {
      notes.push(hi ? 'value छिपी है' : 'value hidden');
    } else if (entry.defaultValue !== undefined) {
      notes.push(
        hi ? `default ${entry.defaultValue}` : `default ${entry.defaultValue}`,
      );
    }
    return `${entry.key} (${notes.join(', ')})`;
  });
  sentences.push(
    hi
      ? `Chart ${name} ${values.keys.length} top-level values keys लेता है: ${cappedList(spoken, 20, language)}।`
      : `Chart ${name} takes ${values.keys.length} top-level values ${values.keys.length === 1 ? 'key' : 'keys'}: ${cappedList(spoken, 20, language)}.`,
  );
  const callouts: string[] = [];
  if (values.imageRepository || values.imageTag) {
    const image = [
      values.imageRepository
        ? hi
          ? `image repository ${values.imageRepository}`
          : `image repository ${values.imageRepository}`
        : undefined,
      values.imageTag
        ? hi
          ? `tag ${values.imageTag}`
          : `tag ${values.imageTag}`
        : undefined,
    ].filter(Boolean);
    callouts.push(image.join(', '));
  }
  if (values.replicaCount !== undefined) {
    callouts.push(
      hi
        ? `replica count ${values.replicaCount}`
        : `replica count ${values.replicaCount}`,
    );
  }
  if (values.serviceType) {
    callouts.push(
      hi ? `service type ${values.serviceType}` : `service type ${values.serviceType}`,
    );
  }
  if (callouts.length) {
    const joined = callouts.join('; ');
    sentences.push(
      `${joined.charAt(0).toUpperCase()}${joined.slice(1)}.`,
    );
  }
  if (values.keys.some((entry) => entry.secret)) {
    sentences.push(
      hi
        ? 'Secret जैसी keys की values छिपी रखी हैं; सिर्फ़ उनके नाम बोले गए हैं।'
        : 'Values of secret-looking keys are hidden; only their names are spoken.',
    );
  }
  sentences.push(readOnlyNote(language));
  return sentences.join(' ');
}

export function formatHelmTemplates(
  data: HelmChartData,
  label: string,
  language: HelmLanguage = 'en',
): string {
  const hi = language === 'hi';
  const name = chartLabel(data, language);
  const sentences: string[] = [];
  const problem = chartProblemSentence(data, label, language);
  if (problem) {
    sentences.push(problem);
  }
  if (!data.templatesDir) {
    sentences.push(
      hi
        ? `Chart ${name} के पास ${label} में कोई templates folder नहीं है।`
        : `Chart ${name} has no templates folder in ${label}.`,
    );
    if (data.chart?.type === 'library') {
      sentences.push(
        hi
          ? 'यह library chart के लिए सामान्य है।'
          : 'That is normal for a library chart.',
      );
    }
    sentences.push(readOnlyNote(language));
    return sentences.join(' ');
  }
  const total = data.templates.length + data.templatesOverCap;
  if (total === 0) {
    sentences.push(
      hi
        ? `Chart ${name} का templates folder खाली है।`
        : `Chart ${name} has an empty templates folder.`,
    );
    sentences.push(readOnlyNote(language));
    return sentences.join(' ');
  }
  const spoken = data.templates.map((template) => {
    const notes: string[] = [];
    if (template.role === 'helpers') {
      notes.push(hi ? 'helpers' : 'helpers');
    } else if (template.role === 'notes') {
      notes.push(hi ? 'notes' : 'notes');
    } else if (template.role === 'test') {
      notes.push(hi ? 'test template' : 'test template');
    }
    if (template.kinds.length) {
      notes.push(template.kinds.join('/'));
    }
    if (template.tooLarge) {
      notes.push(
        hi
          ? 'kind पढ़ने के लिए बहुत बड़ी'
          : 'too large to read for its kind',
      );
    }
    return notes.length
      ? `${template.name} (${notes.join(', ')})`
      : template.name;
  });
  const listed = cappedList(spoken, 20, language);
  const overCap =
    data.templatesOverCap > 0
      ? hi
        ? `, और ${data.templatesOverCap} और files सूची में नहीं हैं`
        : `, and ${data.templatesOverCap} more files not listed`
      : '';
  sentences.push(
    hi
      ? `Chart ${name} में ${total} templates हैं: ${listed}${overCap}।`
      : `Chart ${name} has ${total} ${total === 1 ? 'template' : 'templates'}: ${listed}${overCap}.`,
  );
  sentences.push(
    hi
      ? 'Template files जैसी लिखी हैं वैसी सूचीबद्ध हैं; Go template expressions का मूल्यांकन नहीं किया गया।'
      : 'Template files are listed as written; Go template expressions were not evaluated.',
  );
  sentences.push(readOnlyNote(language));
  return sentences.join(' ');
}

export function formatNoHelmChart(
  label: string,
  language: HelmLanguage = 'en',
): string {
  return language === 'hi'
    ? `${label} के पास या workspace root तक किसी folder में कोई Chart.yaml नहीं मिली, इसलिए पढ़ने के लिए कोई Helm chart नहीं है। Chart folder के अंदर कोई file खोलकर फिर पूछिए।`
    : `No Chart.yaml found beside the open file or in any folder up to the workspace root from ${label}, so there is no Helm chart to read. Open a file inside a chart folder and ask again.`;
}

export function formatHelmNoWorkspace(
  language: HelmLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई workspace या file खुली नहीं है, इसलिए Helm chart नहीं ढूँढ सकता।'
    : 'No workspace or file is open, so I cannot look for a Helm chart.';
}
