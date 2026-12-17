/**
 * Kustomize reader — pure TypeScript, no VS Code dependency.
 *
 * A focused YAML scanner (read-only, offline, in the same
 * spirit as helmPure.ts / k8sPure.ts — no YAML dependency):
 * maps, lists, plain/quoted scalars, flow lists and flow
 * maps, block scalars. Anchors and tags on a value are
 * stepped over to the value they decorate; aliases become
 * unreadable values, never invented. A kustomization file
 * whose structure cannot be read is named unreadable instead
 * of guessed at.
 *
 * Safety is by construction: configMapGenerator and
 * secretGenerator keep only their name, their env file names
 * and counts — literal values are never copied into the
 * model, so they can never be spoken. Inline patch content
 * is likewise dropped while extracting (only that a patch is
 * inline, or its file path, plus its written target), image
 * digests keep only their presence, common label/annotation
 * values keep only their keys, and a remote resource, base
 * or component is reduced to its host, so any credentials
 * embedded in the URL are stripped and never spoken.
 * kustomize and kubectl are never run, nothing is rendered
 * (the rendered output is not produced here), no remote base
 * is fetched, and no cluster is contacted; the formats say
 * so.
 */

export type KustomizeLanguage = 'en' | 'hi';

/**
 * A resources / bases / components entry. Local paths are
 * named as written; remote entries keep the host only —
 * credentials, path and query (such as ?ref=) are dropped.
 */
export interface KustomizeRef {
  kind: 'local' | 'remote';
  /** Local path as written; only set for local entries. */
  path?: string;
  /** Remote host only; absent when no host could be read. */
  host?: string;
}

export interface KustomizeImage {
  name: string;
  newName?: string;
  newTag?: string;
  /** A digest is written; its value is never kept or spoken. */
  hasDigest: boolean;
}

export interface KustomizeReplica {
  name: string;
  count?: string;
}

export interface KustomizePatch {
  style: 'patch' | 'strategic-merge' | 'json6902';
  /** Inline content is never kept; only that it is inline. */
  source: 'inline' | 'file';
  /** Patch file path as written; only set for file patches. */
  path?: string;
  targetKind?: string;
  targetName?: string;
  targetNamespace?: string;
}

export interface KustomizeGenerator {
  name: string;
  /** Env file names as written. */
  envFiles: string[];
  /** Literals are counted only; their values are never read. */
  literalCount: number;
  /** Generator files are counted only, never opened. */
  fileCount: number;
  behavior?: string;
}

export interface Kustomization {
  apiVersion?: string;
  /** The kind as written, when present. */
  kind?: string;
  namespace?: string;
  namePrefix?: string;
  nameSuffix?: string;
  /** Keys only — label and annotation values are not kept. */
  commonLabelKeys: string[];
  commonAnnotationKeys: string[];
  /** Keys from labels[].pairs, values not kept. */
  labelPairKeys: string[];
  resources: KustomizeRef[];
  /** Legacy bases, read the same way as resources. */
  bases: KustomizeRef[];
  components: KustomizeRef[];
  images: KustomizeImage[];
  replicas: KustomizeReplica[];
  patches: KustomizePatch[];
  configMapGenerators: KustomizeGenerator[];
  secretGenerators: KustomizeGenerator[];
  /**
   * Other sections present but not read in detail (for
   * example replacements, helmCharts, crds), with a count
   * when the section is a list.
   */
  otherSections: { name: string; count?: number }[];
}

export interface KustomizeFileData {
  kustomization?: Kustomization;
  problem?: 'malformed' | 'too-large';
}

export const KUSTOMIZE_MAX_BYTES = 1024 * 1024;

/** The file names kustomize accepts, in discovery order. */
export const KUSTOMIZATION_FILE_NAMES = [
  'kustomization.yaml',
  'kustomization.yml',
  'Kustomization',
] as const;

const NAME_CAP = 120;

// --- Focused YAML reading ---------------------------------------------------
//
// Maps, lists, scalars, flow lists/maps, block scalars — the
// shapes a kustomization file actually uses. Aliases become
// an UNREADABLE sentinel; structural nonsense (tab
// indentation, a line that fits no map or list, an unclosed
// quote or flow value) throws YamlMalformed so the file is
// named unreadable.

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
  // First document only: a kustomization file is a
  // single-document file.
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
    if (/^[|>][+-]?\d?\s*(?:#.*)?$/.test(content)) {
      // Block scalar list item, e.g. an inline
      // patchesStrategicMerge entry: consume the
      // deeper-indented lines as one string.
      const folded = content.startsWith('>');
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
      items.push(parts.join(folded ? ' ' : '\n').trim());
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
 * Classify a resources / bases / components entry. Remote
 * entries (a URL, a git:: URL, scp-like git@host:path, a
 * github.com-style shorthand, or anything carrying ?ref=)
 * keep the host only — credentials, path and query are
 * dropped, and the entry is never fetched. Anything else is
 * a local path, named as written.
 */
export function kustomizeRef(entry: string): KustomizeRef {
  const value = entry.trim();
  const url =
    /^(?:git::)?[a-z][a-z0-9+.-]*:\/\/(?:[^/@]*@)?([^/:?#]+)/i.exec(
      value,
    );
  if (url) {
    return { kind: 'remote', host: url[1].toLowerCase() };
  }
  const scp = /^[^/@\s]+@([^/:\s]+):/.exec(value);
  if (scp && scp[1].includes('.')) {
    return { kind: 'remote', host: scp[1].toLowerCase() };
  }
  const shorthand = /^(github|gitlab|bitbucket)\.com\//i.exec(value);
  if (shorthand) {
    return { kind: 'remote', host: `${shorthand[1].toLowerCase()}.com` };
  }
  if (value.includes('?ref=')) {
    const first = value.split('/')[0];
    return first.includes('.')
      ? { kind: 'remote', host: first.toLowerCase() }
      : { kind: 'remote' };
  }
  return { kind: 'local', path: capText(value, NAME_CAP) };
}

function parseRefs(value: YamlValue | undefined): KustomizeRef[] {
  const single = asString(value);
  const items = single !== undefined ? [single] : asList(value);
  const refs: KustomizeRef[] = [];
  for (const item of items) {
    const entry = asString(item);
    if (entry) {
      refs.push(kustomizeRef(entry));
    }
  }
  return refs;
}

function parseImages(value: YamlValue | undefined): KustomizeImage[] {
  const images: KustomizeImage[] = [];
  for (const item of asList(value)) {
    const map = asMap(item);
    const name = map ? asString(map.name) : undefined;
    if (!map || !name) {
      continue;
    }
    const newName = asString(map.newName);
    const newTag = asString(map.newTag);
    images.push({
      name: capText(name, NAME_CAP),
      newName: newName ? capText(newName, NAME_CAP) : undefined,
      newTag: newTag ? capText(newTag, NAME_CAP) : undefined,
      // Presence only: the digest value never enters the model.
      hasDigest: asString(map.digest) !== undefined,
    });
  }
  return images;
}

function parseReplicas(value: YamlValue | undefined): KustomizeReplica[] {
  const replicas: KustomizeReplica[] = [];
  for (const item of asList(value)) {
    const map = asMap(item);
    const name = map ? asString(map.name) : undefined;
    if (!map || !name) {
      continue;
    }
    replicas.push({
      name: capText(name, NAME_CAP),
      count: asString(map.count),
    });
  }
  return replicas;
}

function patchTarget(map: { [key: string]: YamlValue }): {
  targetKind?: string;
  targetName?: string;
  targetNamespace?: string;
} {
  const target = asMap(map.target);
  if (!target) {
    return {};
  }
  return {
    targetKind: asString(target.kind),
    targetName: asString(target.name),
    targetNamespace: asString(target.namespace),
  };
}

function parsePatches(map: { [key: string]: YamlValue }): KustomizePatch[] {
  const patches: KustomizePatch[] = [];
  for (const item of asList(map.patches)) {
    const entry = asMap(item);
    if (!entry) {
      continue;
    }
    const path = asString(entry.path);
    patches.push({
      style: 'patch',
      // The inline patch text is never copied into the model.
      source: path ? 'file' : 'inline',
      path: path ? capText(path, NAME_CAP) : undefined,
      ...patchTarget(entry),
    });
  }
  for (const item of asList(map.patchesStrategicMerge)) {
    const entryMap = asMap(item);
    if (entryMap) {
      const path = asString(entryMap.path);
      patches.push({
        style: 'strategic-merge',
        source: path ? 'file' : 'inline',
        path: path ? capText(path, NAME_CAP) : undefined,
        ...patchTarget(entryMap),
      });
      continue;
    }
    const entry = asString(item);
    if (!entry) {
      continue;
    }
    // A multi-line entry is inline patch content: counted as
    // inline, its text never kept. A single line is a path.
    const inline = entry.includes('\n');
    patches.push({
      style: 'strategic-merge',
      source: inline ? 'inline' : 'file',
      path: inline ? undefined : capText(entry, NAME_CAP),
    });
  }
  for (const item of asList(map.patchesJson6902)) {
    const entry = asMap(item);
    if (!entry) {
      continue;
    }
    const path = asString(entry.path);
    patches.push({
      style: 'json6902',
      source: path ? 'file' : 'inline',
      path: path ? capText(path, NAME_CAP) : undefined,
      ...patchTarget(entry),
    });
  }
  return patches;
}

function parseGenerators(
  value: YamlValue | undefined,
): KustomizeGenerator[] {
  const generators: KustomizeGenerator[] = [];
  for (const item of asList(value)) {
    const map = asMap(item);
    const name = map ? asString(map.name) : undefined;
    if (!map || !name) {
      continue;
    }
    const envFiles = asList(map.envs)
      .map((env) => asString(env))
      .filter((env): env is string => Boolean(env))
      .map((env) => capText(env, NAME_CAP));
    generators.push({
      name: capText(name, NAME_CAP),
      envFiles,
      // Counted only: literal strings (key=value, the value
      // often a secret) are never copied into the model.
      literalCount: asList(map.literals).length,
      fileCount: asList(map.files).length,
      behavior: asString(map.behavior),
    });
  }
  return generators;
}

const OTHER_SECTIONS = [
  'replacements',
  'helmCharts',
  'helmGlobals',
  'crds',
  'configurations',
  'vars',
  'generatorOptions',
  'openapi',
  'sortOptions',
  'nameReference',
  'buildMetadata',
];

/**
 * Parse a kustomization file; undefined when it cannot be
 * read as a map. An empty file is an empty kustomization.
 */
export function parseKustomization(
  text: string,
): Kustomization | undefined {
  let doc: YamlValue;
  try {
    doc = parseYamlDocument(text);
  } catch {
    return undefined;
  }
  if (doc === null) {
    doc = {};
  }
  const map = asMap(doc);
  if (!map) {
    return undefined;
  }
  const labelPairKeys: string[] = [];
  for (const item of asList(map.labels)) {
    const pairs = asMap(asMap(item)?.pairs);
    if (pairs) {
      for (const key of Object.keys(pairs)) {
        if (!labelPairKeys.includes(key)) {
          labelPairKeys.push(key);
        }
      }
    }
  }
  const otherSections: { name: string; count?: number }[] = [];
  for (const name of OTHER_SECTIONS) {
    if (name in map && map[name] !== null) {
      otherSections.push({
        name,
        count: Array.isArray(map[name])
          ? (map[name] as YamlValue[]).length
          : undefined,
      });
    }
  }
  return {
    apiVersion: asString(map.apiVersion),
    kind: asString(map.kind),
    namespace: asString(map.namespace),
    namePrefix: asString(map.namePrefix),
    nameSuffix: asString(map.nameSuffix),
    // Keys only: label and annotation values are not kept.
    commonLabelKeys: Object.keys(asMap(map.commonLabels) ?? {}),
    commonAnnotationKeys: Object.keys(
      asMap(map.commonAnnotations) ?? {},
    ),
    labelPairKeys,
    resources: parseRefs(map.resources),
    bases: parseRefs(map.bases),
    components: parseRefs(map.components),
    images: parseImages(map.images),
    replicas: parseReplicas(map.replicas),
    patches: parsePatches(map),
    configMapGenerators: parseGenerators(map.configMapGenerator),
    secretGenerators: parseGenerators(map.secretGenerator),
    otherSections,
  };
}

// --- Spoken formats ---------------------------------------------------------

function cappedList(
  items: string[],
  cap: number,
  language: KustomizeLanguage,
): string {
  if (items.length <= cap) {
    return items.join(', ');
  }
  const more = items.length - cap;
  return language === 'hi'
    ? `${items.slice(0, cap).join(', ')}, और ${more} और`
    : `${items.slice(0, cap).join(', ')}, and ${more} more`;
}

function readOnlyNote(language: KustomizeLanguage): string {
  return language === 'hi'
    ? 'यह सिर्फ़ पढ़ा गया है: kustomize या kubectl नहीं चलाया गया, कुछ render नहीं किया गया — rendered output यहाँ नहीं बनाया जाता — कोई remote base fetch नहीं किया गया, और किसी cluster से संपर्क नहीं किया गया।'
    : 'Read-only: kustomize and kubectl were not run, nothing was rendered — the rendered output is not produced here — no remote base was fetched, and no cluster was contacted.';
}

function problemSentence(
  data: KustomizeFileData,
  label: string,
  language: KustomizeLanguage,
): string | undefined {
  if (data.problem === 'too-large') {
    return language === 'hi'
      ? `${label} एक megabyte से बड़ी है, इसलिए उसे पढ़ने से मना कर दिया।`
      : `${label} is over one megabyte, so I refused to read it.`;
  }
  if (data.problem === 'malformed') {
    return language === 'hi'
      ? `${label} पढ़ी नहीं जा सकी — वह malformed लगती है, इसलिए मैं अंदाज़ा नहीं लगाऊँगा कि यह kustomization क्या करती है।`
      : `${label} could not be read — it looks malformed, so I will not guess what this kustomization does.`;
  }
  return undefined;
}

function refSpoken(ref: KustomizeRef, language: KustomizeLanguage): string {
  const hi = language === 'hi';
  if (ref.kind === 'local') {
    return `${ref.path} (local)`;
  }
  if (ref.host) {
    return hi
      ? `remote, ${ref.host} से (fetch नहीं किया गया)`
      : `remote from ${ref.host} (never fetched)`;
  }
  return hi
    ? 'remote (host नहीं पढ़ा गया, fetch नहीं किया गया)'
    : 'remote (host not read, never fetched)';
}

function refsSentence(
  refs: KustomizeRef[],
  nounEn: string,
  nounHi: string,
  language: KustomizeLanguage,
): string {
  const hi = language === 'hi';
  const local = refs.filter((ref) => ref.kind === 'local').length;
  const remote = refs.length - local;
  const spoken = refs.map((ref) => refSpoken(ref, language));
  if (hi) {
    const split =
      remote > 0 ? ` (${local} local, ${remote} remote)` : '';
    return `${refs.length} ${nounHi}${split}: ${cappedList(spoken, 10, language)}।`;
  }
  const split =
    remote > 0 ? ` (${local} local, ${remote} remote)` : '';
  return `${refs.length} ${nounEn}${refs.length === 1 ? '' : 's'}${split}: ${cappedList(spoken, 10, language)}.`;
}

function imageSpoken(
  image: KustomizeImage,
  language: KustomizeLanguage,
): string {
  const hi = language === 'hi';
  const parts: string[] = [];
  if (image.newName && image.newName !== image.name) {
    parts.push(
      hi
        ? `${image.name} बदलकर ${image.newName}`
        : `${image.name} becomes ${image.newName}`,
    );
  } else {
    parts.push(image.name);
  }
  if (image.newTag) {
    parts.push(`tag ${image.newTag}`);
  }
  if (image.hasDigest) {
    parts.push(
      hi ? 'digest set है (पढ़ा नहीं गया)' : 'with a digest set (not read out)',
    );
  }
  if (
    parts.length === 1 &&
    (!image.newName || image.newName === image.name)
  ) {
    parts.push(
      hi ? 'कोई बदलाव नहीं लिखा' : 'listed with no change written',
    );
  }
  return parts.join(', ');
}

function patchSpoken(
  patch: KustomizePatch,
  language: KustomizeLanguage,
): string {
  const hi = language === 'hi';
  const style =
    patch.style === 'strategic-merge'
      ? 'strategic-merge patch'
      : patch.style === 'json6902'
        ? 'JSON 6902 patch'
        : 'patch';
  const source =
    patch.source === 'file'
      ? `${style} file ${patch.path}`
      : `inline ${style}`;
  const target = [patch.targetKind, patch.targetName]
    .filter(Boolean)
    .join(' ');
  if (!target) {
    return hi
      ? `${source}, साथ में कोई target नहीं लिखा (target patch के अंदर है, जो पढ़ा नहीं गया)`
      : `${source} with no target written beside it (the target is inside the patch, which is not read)`;
  }
  const namespace = patch.targetNamespace
    ? hi
      ? `, namespace ${patch.targetNamespace} में`
      : ` in namespace ${patch.targetNamespace}`
    : '';
  return hi
    ? `${source}, target ${target}${namespace}`
    : `${source} targeting ${target}${namespace}`;
}

function generatorSpoken(
  generator: KustomizeGenerator,
  language: KustomizeLanguage,
): string {
  const hi = language === 'hi';
  const notes: string[] = [];
  if (generator.envFiles.length) {
    notes.push(
      hi
        ? `env file ${cappedList(generator.envFiles, 5, language)}`
        : `env file${generator.envFiles.length === 1 ? '' : 's'} ${cappedList(generator.envFiles, 5, language)}`,
    );
  }
  if (generator.literalCount > 0) {
    notes.push(
      hi
        ? `${generator.literalCount} literals, values नहीं पढ़ी गईं`
        : `${generator.literalCount} literal${generator.literalCount === 1 ? '' : 's'}, values not read`,
    );
  }
  if (generator.fileCount > 0) {
    notes.push(
      hi
        ? `${generator.fileCount} files, खोली नहीं गईं`
        : `${generator.fileCount} file${generator.fileCount === 1 ? '' : 's'}, not opened`,
    );
  }
  if (generator.behavior) {
    notes.push(`behavior ${generator.behavior}`);
  }
  return notes.length
    ? `${generator.name} (${notes.join('; ')})`
    : generator.name;
}

export function formatExplainKustomization(
  data: KustomizeFileData,
  label: string,
  language: KustomizeLanguage = 'en',
): string {
  const hi = language === 'hi';
  const problem = problemSentence(data, label, language);
  if (problem || !data.kustomization) {
    return [problem, readOnlyNote(language)]
      .filter(Boolean)
      .join(' ');
  }
  const k = data.kustomization;
  const sentences: string[] = [];
  const facts: string[] = [];
  if (k.namespace) {
    facts.push(`namespace ${k.namespace}`);
  }
  if (k.namePrefix) {
    facts.push(`name prefix ${k.namePrefix}`);
  }
  if (k.nameSuffix) {
    facts.push(`name suffix ${k.nameSuffix}`);
  }
  sentences.push(
    facts.length
      ? hi
        ? `${label} में kustomization: ${facts.join(', ')}।`
        : `Kustomization at ${label}: ${facts.join(', ')}.`
      : hi
        ? `${label} में kustomization: कोई namespace, name prefix या name suffix set नहीं है।`
        : `Kustomization at ${label}: no namespace, name prefix or name suffix is set.`,
  );
  if (k.kind && k.kind !== 'Kustomization') {
    sentences.push(
      hi
        ? `ध्यान दें: kind ${k.kind} लिखा है, Kustomization नहीं।`
        : `Note: the kind is written as ${k.kind}, not Kustomization.`,
    );
  }
  const labelKeys = [...k.commonLabelKeys, ...k.labelPairKeys];
  if (labelKeys.length) {
    sentences.push(
      hi
        ? `Common label keys (values नहीं पढ़ी गईं): ${cappedList(labelKeys, 10, language)}।`
        : `Common label keys (values not read): ${cappedList(labelKeys, 10, language)}.`,
    );
  }
  if (k.commonAnnotationKeys.length) {
    sentences.push(
      hi
        ? `Common annotation keys (values नहीं पढ़ी गईं): ${cappedList(k.commonAnnotationKeys, 10, language)}।`
        : `Common annotation keys (values not read): ${cappedList(k.commonAnnotationKeys, 10, language)}.`,
    );
  }
  if (k.resources.length) {
    sentences.push(refsSentence(k.resources, 'resource', 'resources', language));
  }
  if (k.bases.length) {
    sentences.push(
      `Legacy ${refsSentence(k.bases, 'base', 'bases', language)}`,
    );
  }
  if (k.components.length) {
    sentences.push(
      refsSentence(k.components, 'component', 'components', language),
    );
  }
  if (!k.resources.length && !k.bases.length && !k.components.length) {
    sentences.push(
      hi
        ? 'कोई resources, bases या components घोषित नहीं हैं।'
        : 'It declares no resources, bases or components.',
    );
  }
  if (k.images.length) {
    const spoken = k.images.map((image) => imageSpoken(image, language));
    sentences.push(
      hi
        ? `${k.images.length} image overrides: ${cappedList(spoken, 8, language)}।`
        : `${k.images.length} image override${k.images.length === 1 ? '' : 's'}: ${cappedList(spoken, 8, language)}.`,
    );
  } else {
    sentences.push(
      hi ? 'कोई image override नहीं है।' : 'No image overrides.',
    );
  }
  if (k.replicas.length) {
    const spoken = k.replicas.map((replica) =>
      replica.count !== undefined
        ? hi
          ? `${replica.name} के ${replica.count} replicas`
          : `${replica.name} to ${replica.count} replicas`
        : replica.name,
    );
    sentences.push(
      hi
        ? `Replica overrides: ${cappedList(spoken, 10, language)}।`
        : `Replica overrides: ${cappedList(spoken, 10, language)}.`,
    );
  }
  if (k.patches.length) {
    const spoken = k.patches.map((patch) => patchSpoken(patch, language));
    sentences.push(
      hi
        ? `${k.patches.length} patches: ${cappedList(spoken, 8, language)}। Patch content कभी नहीं पढ़ा जाता।`
        : `${k.patches.length} patch${k.patches.length === 1 ? '' : 'es'}: ${cappedList(spoken, 8, language)}. Patch content is never read out.`,
    );
  } else {
    sentences.push(hi ? 'कोई patch नहीं है।' : 'No patches.');
  }
  if (k.configMapGenerators.length) {
    const spoken = k.configMapGenerators.map((generator) =>
      generatorSpoken(generator, language),
    );
    sentences.push(
      hi
        ? `यह ${k.configMapGenerators.length} ConfigMaps generate करता है: ${cappedList(spoken, 10, language)}।`
        : `It generates ${k.configMapGenerators.length} ConfigMap${k.configMapGenerators.length === 1 ? '' : 's'}: ${cappedList(spoken, 10, language)}.`,
    );
  }
  if (k.secretGenerators.length) {
    const spoken = k.secretGenerators.map((generator) =>
      generatorSpoken(generator, language),
    );
    sentences.push(
      hi
        ? `यह ${k.secretGenerators.length} Secrets generate करता है: ${cappedList(spoken, 10, language)}।`
        : `It generates ${k.secretGenerators.length} Secret${k.secretGenerators.length === 1 ? '' : 's'}: ${cappedList(spoken, 10, language)}.`,
    );
  }
  if (k.configMapGenerators.length || k.secretGenerators.length) {
    sentences.push(
      hi
        ? 'Generator literal values नहीं पढ़ी गईं; सिर्फ़ नाम, env files और counts बोले गए हैं।'
        : 'Generator literal values were not read; only names, env files and counts are spoken.',
    );
  }
  if (k.otherSections.length) {
    const spoken = k.otherSections.map((section) =>
      section.count !== undefined
        ? `${section.name} (${section.count})`
        : section.name,
    );
    sentences.push(
      hi
        ? `यह ${cappedList(spoken, 10, language)} भी घोषित करता है, जो विस्तार से नहीं पढ़े गए।`
        : `It also declares ${cappedList(spoken, 10, language)}, not read in detail.`,
    );
  }
  sentences.push(readOnlyNote(language));
  return sentences.join(' ');
}

export function formatKustomizeImages(
  data: KustomizeFileData,
  label: string,
  language: KustomizeLanguage = 'en',
): string {
  const hi = language === 'hi';
  const problem = problemSentence(data, label, language);
  if (problem || !data.kustomization) {
    return [problem, readOnlyNote(language)]
      .filter(Boolean)
      .join(' ');
  }
  const images = data.kustomization.images;
  const sentences: string[] = [];
  if (!images.length) {
    sentences.push(
      hi
        ? `${label} में kustomization कोई image override घोषित नहीं करती।`
        : `The kustomization at ${label} declares no image overrides.`,
    );
  } else {
    const spoken = images.map((image) => imageSpoken(image, language));
    sentences.push(
      hi
        ? `${label} में kustomization ${images.length} images override करती है: ${cappedList(spoken, 20, language)}।`
        : `The kustomization at ${label} overrides ${images.length} image${images.length === 1 ? '' : 's'}: ${cappedList(spoken, 20, language)}.`,
    );
    if (images.some((image) => image.hasDigest)) {
      sentences.push(
        hi
          ? 'Digest सिर्फ़ set होना बताया गया है; digest values नहीं पढ़ी जातीं।'
          : 'Digests are noted as set only; digest values are not read out.',
      );
    }
  }
  sentences.push(readOnlyNote(language));
  return sentences.join(' ');
}

export function formatKustomizePatches(
  data: KustomizeFileData,
  label: string,
  language: KustomizeLanguage = 'en',
): string {
  const hi = language === 'hi';
  const problem = problemSentence(data, label, language);
  if (problem || !data.kustomization) {
    return [problem, readOnlyNote(language)]
      .filter(Boolean)
      .join(' ');
  }
  const patches = data.kustomization.patches;
  const sentences: string[] = [];
  if (!patches.length) {
    sentences.push(
      hi
        ? `${label} में kustomization कोई patch घोषित नहीं करती।`
        : `The kustomization at ${label} declares no patches.`,
    );
  } else {
    const spoken = patches.map((patch) => patchSpoken(patch, language));
    sentences.push(
      hi
        ? `${label} में kustomization ${patches.length} patches लगाती है: ${cappedList(spoken, 20, language)}।`
        : `The kustomization at ${label} applies ${patches.length} patch${patches.length === 1 ? '' : 'es'}: ${cappedList(spoken, 20, language)}.`,
    );
    sentences.push(
      hi
        ? 'Patch content कभी नहीं पढ़ा जाता; सिर्फ़ inline या file होना और लिखा target बोला गया है।'
        : 'Patch content is never read out; only whether a patch is inline or a file, and its written target, are spoken.',
    );
  }
  sentences.push(readOnlyNote(language));
  return sentences.join(' ');
}

export function formatNoKustomization(
  label: string,
  language: KustomizeLanguage = 'en',
): string {
  return language === 'hi'
    ? `${label} के पास या workspace root तक किसी folder में कोई kustomization.yaml, kustomization.yml या Kustomization file नहीं मिली, इसलिए पढ़ने के लिए कोई kustomization नहीं है। Overlay या base folder के अंदर कोई file खोलकर फिर पूछिए।`
    : `No kustomization.yaml, kustomization.yml or Kustomization file found beside the open file or in any folder up to the workspace root from ${label}, so there is no kustomization to read. Open a file inside an overlay or base folder and ask again.`;
}

export function formatKustomizeNoWorkspace(
  language: KustomizeLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई workspace या file खुली नहीं है, इसलिए kustomization नहीं ढूँढ सकता।'
    : 'No workspace or file is open, so I cannot look for a kustomization.';
}
