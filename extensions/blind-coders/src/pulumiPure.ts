/**
 * Pulumi project reader — pure TypeScript, no VS Code
 * dependency.
 *
 * A focused YAML scanner (read-only, offline, in the same
 * spirit as helmPure.ts — no YAML dependency): maps, lists,
 * plain/quoted scalars, flow lists and flow maps, block
 * scalars. Anchors and tags on a value are stepped over to
 * the value they decorate; aliases become unreadable values,
 * never invented. A Pulumi.yaml or Pulumi.<stack>.yaml whose
 * structure cannot be read is named unreadable instead of
 * guessed at.
 *
 * Safety is by construction: a stack file contributes config
 * key NAMES only — plain values are dropped while extracting,
 * and `secure:` ciphertext (and the encryption salt) is
 * scrubbed from the text before the scanner ever sees it, so
 * it never enters the model. A declared config default is
 * spoken only for a non-secret key; a key marked `secret:
 * true` or named like a secret keeps its name and type only.
 * A backend URL is reduced to its host, so any credentials
 * embedded in it are stripped and never spoken.
 *
 * pulumi is never run, no backend is contacted, and the
 * program code (index.ts, __main__.py, …) is never evaluated,
 * so the resources it would create are not inventoried; the
 * formats say so.
 */

export type PulumiLanguage = 'en' | 'hi';

export interface PulumiConfigKey {
  key: string;
  /** Declared type as written, e.g. "string", "integer". */
  type?: string;
  /** Declared `secret: true` in Pulumi.yaml. */
  secret: boolean;
  /** Named like a secret (password, token, key, …). */
  secretLooking: boolean;
  hasDefault: boolean;
  /**
   * Spoken default. Only set for a plain scalar (or short
   * scalar list) on a key that is neither secret-marked nor
   * secret-looking; anything else never carries a value here.
   */
  defaultValue?: string;
}

export interface PulumiProject {
  name?: string;
  /** Runtime name, e.g. "nodejs", "python", "go", "yaml". */
  runtime?: string;
  /** runtime.options.packagemanager, when declared. */
  packageManager?: string;
  description?: string;
  /** Entry point (`main:`), as written. */
  main?: string;
  /** Backend host only — credentials and path dropped. */
  backendHost?: string;
  /** Backend was a local file path; the path is not spoken. */
  backendLocal?: boolean;
  /** A backend is declared but no host could be read from it. */
  backendUnreadable?: boolean;
  config: PulumiConfigKey[];
}

export interface PulumiStack {
  /** Stack name from the file name: Pulumi.dev.yaml → "dev". */
  name: string;
  fileName: string;
  /** Config key names only; values never enter the model. */
  configKeys: string[];
  /** Keys whose value is a `secure:` entry, names only. */
  secretKeys: string[];
  problem?: 'malformed' | 'too-large';
}

export interface PulumiProjectData {
  project?: PulumiProject;
  projectProblem?: 'malformed' | 'too-large';
  stacks: PulumiStack[];
  /** Stack files beyond the read cap, counted not named. */
  stacksOverCap: number;
}

export const PULUMI_MAX_BYTES = 1024 * 1024;
export const PULUMI_STACK_READ_CAP = 50;
export const PULUMI_STACK_LIST_CAP = 20;

const DESCRIPTION_CAP = 200;
const DEFAULT_CAP = 60;
const CONFIG_LIST_CAP = 12;

/** Is this the project file itself? */
export function isPulumiProjectFileName(name: string): boolean {
  return name === 'Pulumi.yaml';
}

/**
 * Stack name from a stack file name, or undefined when the
 * name is not Pulumi.<stack>.yaml (the project file itself
 * included).
 */
export function pulumiStackNameFromFileName(
  name: string,
): string | undefined {
  const match = /^Pulumi\.(.+)\.yaml$/.exec(name);
  if (!match || !match[1].trim()) {
    return undefined;
  }
  return match[1];
}

export function isPulumiStackFileName(name: string): boolean {
  return pulumiStackNameFromFileName(name) !== undefined;
}

/** The project file or one of its stack files. */
export function isPulumiFileName(name: string): boolean {
  return isPulumiProjectFileName(name) || isPulumiStackFileName(name);
}

// --- Focused YAML reading ---------------------------------------------------
//
// Maps, lists, scalars, flow lists/maps, block scalars — the
// shapes Pulumi.yaml and Pulumi.<stack>.yaml actually use.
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
  // First document only: Pulumi.yaml and stack files are
  // single-document files.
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

/** Strip any userinfo from a URL-shaped scalar before speaking it. */
function stripUrlCredentials(text: string): string {
  return text.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/i, '$1');
}

const SECRET_KEY =
  /pass(word|wd|phrase)?|secret|token|api[_-]?key|private[_-]?key|credential|auth(?!or)|cert|(?:^|[:_-])key$/i;

/** Does this config key look like it holds a secret? */
export function isSecretPulumiKey(key: string): boolean {
  // The local part after a namespace ("myproj:dbPassword"),
  // camel-case suffix too: tlsKey, signingKey — not "monkey".
  const local = key.split(':').pop() ?? key;
  return SECRET_KEY.test(local) || /[a-z0-9]Key$/.test(local);
}

/**
 * Reduce a backend URL to what may be spoken: the host only
 * for a URL (embedded credentials stripped, path and query
 * dropped), a local marker for file:// and plain paths, or
 * unreadable when neither shape fits.
 */
export function pulumiBackendSource(
  url: string,
): Pick<PulumiProject, 'backendHost' | 'backendLocal' | 'backendUnreadable'> {
  const value = url.trim();
  if (
    /^file:/i.test(value) ||
    value.startsWith('.') ||
    value.startsWith('/') ||
    value.startsWith('~')
  ) {
    return { backendLocal: true };
  }
  const match = /^[a-z][a-z0-9+.-]*:\/\/(?:[^/@]*@)?([^/:?#]+)/i.exec(
    value,
  );
  if (match) {
    return { backendHost: match[1].toLowerCase() };
  }
  return { backendUnreadable: true };
}

/** A default that may be spoken, or undefined to stay silent. */
function spokenDefault(value: YamlValue): string | undefined {
  if (typeof value === 'string') {
    const text = value.trim();
    return text
      ? capText(stripUrlCredentials(text.replace(/\s+/g, ' ')), DEFAULT_CAP)
      : undefined;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    const parts = value.map((item) => asString(item));
    if (parts.length && parts.every((part) => part !== undefined)) {
      return capText(
        stripUrlCredentials(parts.join(', ')),
        DEFAULT_CAP,
      );
    }
  }
  return undefined;
}

function parseDeclaredConfig(
  value: YamlValue | undefined,
): PulumiConfigKey[] {
  const map = asMap(value);
  if (!map) {
    return [];
  }
  const keys: PulumiConfigKey[] = [];
  for (const [key, entry] of Object.entries(map)) {
    const secretLooking = isSecretPulumiKey(key);
    const entryMap = asMap(entry);
    if (!entryMap) {
      // Shorthand: a plain scalar or list is the default; a
      // bare key with no value is required.
      const hasDefault = entry !== null && entry !== UNREADABLE;
      keys.push({
        key,
        secret: false,
        secretLooking,
        hasDefault,
        defaultValue:
          hasDefault && !secretLooking
            ? spokenDefault(entry)
            : undefined,
      });
      continue;
    }
    const declared =
      'type' in entryMap ||
      'default' in entryMap ||
      'secret' in entryMap ||
      'value' in entryMap;
    const secret = entryMap.secret === true;
    const rawDefault =
      'default' in entryMap ? entryMap.default : entryMap.value;
    const hasDefault = declared
      ? rawDefault !== undefined && rawDefault !== null
      : true;
    keys.push({
      key,
      type: asString(entryMap.type),
      secret,
      secretLooking,
      hasDefault,
      defaultValue:
        hasDefault && !secret && !secretLooking && rawDefault !== undefined
          ? spokenDefault(rawDefault)
          : undefined,
    });
  }
  return keys;
}

/** Parse Pulumi.yaml; undefined when it cannot be read as a map. */
export function parsePulumiProject(
  text: string,
): PulumiProject | undefined {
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
  const runtimeMap = asMap(map.runtime);
  const runtime = runtimeMap
    ? asString(runtimeMap.name)
    : asString(map.runtime);
  const options = runtimeMap ? asMap(runtimeMap.options) : undefined;
  const backendMap = asMap(map.backend);
  const backendUrl = backendMap
    ? asString(backendMap.url)
    : asString(map.backend);
  const description = asString(map.description);
  const name = asString(map.name);
  return {
    name: name ? capText(name.replace(/\s+/g, ' '), DEFAULT_CAP) : undefined,
    runtime: runtime
      ? capText(runtime.replace(/\s+/g, ' '), DEFAULT_CAP)
      : undefined,
    packageManager: options
      ? asString(options.packagemanager)
      : undefined,
    description: description
      ? capText(description.replace(/\s+/g, ' '), DESCRIPTION_CAP)
      : undefined,
    main: asString(map.main),
    ...(backendUrl ? pulumiBackendSource(backendUrl) : {}),
    config: parseDeclaredConfig(map.config),
  };
}

/**
 * Scrub `secure:` ciphertext and the encryption salt out of
 * a stack file before the scanner sees it, so secret values
 * never enter the model at all. The key name stays, so the
 * key can still be counted and marked secret.
 */
export function scrubPulumiStackSecrets(text: string): string {
  return text
    .replace(/^(\s*(?:secure|encryptionsalt)\s*:).*$/gim, '$1 redacted')
    .replace(
      /([{,]\s*(?:secure|encryptionsalt)\s*:)\s*[^,}\n]+/gi,
      '$1 redacted',
    );
}

/**
 * Parse a Pulumi.<stack>.yaml file into config key names
 * only. Undefined when it cannot be read as a map.
 */
export function parsePulumiStack(
  text: string,
  fileName: string,
): PulumiStack | undefined {
  const name = pulumiStackNameFromFileName(fileName);
  if (name === undefined) {
    return undefined;
  }
  let doc: YamlValue;
  try {
    doc = parseYamlDocument(scrubPulumiStackSecrets(text));
  } catch {
    return undefined;
  }
  if (doc === null) {
    return { name, fileName, configKeys: [], secretKeys: [] };
  }
  const map = asMap(doc);
  if (!map) {
    return undefined;
  }
  const config = asMap(map.config);
  const configKeys: string[] = [];
  const secretKeys: string[] = [];
  if (config) {
    for (const [key, entry] of Object.entries(config)) {
      configKeys.push(key);
      const entryMap = asMap(entry);
      if (entryMap && 'secure' in entryMap) {
        secretKeys.push(key);
      }
      // Plain values are dropped here, secret-looking or not:
      // a stack file contributes names only.
    }
  }
  return { name, fileName, configKeys, secretKeys };
}

// --- Spoken formats ---------------------------------------------------------

function cappedList(
  items: string[],
  cap: number,
  language: PulumiLanguage,
): string {
  if (items.length <= cap) {
    return items.join(', ');
  }
  const more = items.length - cap;
  return language === 'hi'
    ? `${items.slice(0, cap).join(', ')}, और ${more} और`
    : `${items.slice(0, cap).join(', ')}, and ${more} more`;
}

function readOnlyNote(language: PulumiLanguage): string {
  return language === 'hi'
    ? 'यह सिर्फ़ पढ़ा गया है: pulumi नहीं चलाया गया और किसी backend से संपर्क नहीं किया गया।'
    : 'Read-only: pulumi was not run and no backend was contacted.';
}

function programNote(language: PulumiLanguage): string {
  return language === 'hi'
    ? 'Program code (जैसे index.ts या __main__.py) evaluate नहीं किया गया, इसलिए उससे बनने वाले resources यहाँ नहीं गिने गए हैं।'
    : 'The program code (like index.ts or __main__.py) was not evaluated, so the resources it creates are not inventoried here.';
}

function projectProblemSentence(
  data: PulumiProjectData,
  label: string,
  language: PulumiLanguage,
): string | undefined {
  if (data.projectProblem === 'too-large') {
    return language === 'hi'
      ? `${label} में Pulumi.yaml एक megabyte से बड़ी है, इसलिए उसे पढ़ने से मना कर दिया।`
      : `Pulumi.yaml in ${label} is over one megabyte, so I refused to read it.`;
  }
  if (data.projectProblem === 'malformed') {
    return language === 'hi'
      ? `${label} में Pulumi.yaml पढ़ी नहीं जा सकी — वह malformed लगती है, इसलिए मैं अंदाज़ा नहीं लगाऊँगा कि यह project क्या है।`
      : `Pulumi.yaml in ${label} could not be read — it looks malformed, so I will not guess what this project is.`;
  }
  return undefined;
}

function configKeySpoken(
  entry: PulumiConfigKey,
  language: PulumiLanguage,
): string {
  const hi = language === 'hi';
  const notes: string[] = [];
  if (entry.type) {
    notes.push(hi ? `type ${entry.type}` : `type ${entry.type}`);
  }
  if (entry.secret) {
    notes.push(hi ? 'secret चिह्नित' : 'marked secret');
  } else if (entry.secretLooking) {
    notes.push(hi ? 'नाम secret जैसा' : 'named like a secret');
  }
  if (entry.defaultValue !== undefined) {
    notes.push(
      hi ? `default ${entry.defaultValue}` : `default ${entry.defaultValue}`,
    );
  } else if (entry.hasDefault) {
    notes.push(
      entry.secret || entry.secretLooking
        ? hi
          ? 'default छिपा है'
          : 'default hidden'
        : hi
          ? 'default है, पढ़कर नहीं सुनाया'
          : 'has a default, not read out',
    );
  } else {
    notes.push(hi ? 'ज़रूरी, कोई default नहीं' : 'required, no default');
  }
  return `${entry.key} (${notes.join(', ')})`;
}

function stackSpoken(
  stack: PulumiStack,
  language: PulumiLanguage,
): string {
  const hi = language === 'hi';
  if (stack.problem === 'too-large') {
    return hi
      ? `${stack.name} (${stack.fileName} एक megabyte से बड़ी है, नहीं पढ़ी गई)`
      : `${stack.name} (${stack.fileName} is over one megabyte, not read)`;
  }
  if (stack.problem === 'malformed') {
    return hi
      ? `${stack.name} (${stack.fileName} पढ़ी नहीं जा सकी — malformed लगती है, config keys मालूम नहीं)`
      : `${stack.name} (${stack.fileName} could not be read — it looks malformed, config keys unknown)`;
  }
  const count = stack.configKeys.length;
  const bits = [
    hi
      ? `${count} config keys`
      : `${count} config ${count === 1 ? 'key' : 'keys'}`,
  ];
  if (stack.secretKeys.length) {
    bits.push(
      hi
        ? `${stack.secretKeys.length} secret`
        : `${stack.secretKeys.length} secret`,
    );
  }
  return `${stack.name} (${bits.join(', ')})`;
}

function stacksSentence(
  data: PulumiProjectData,
  label: string,
  language: PulumiLanguage,
): string {
  const hi = language === 'hi';
  const total = data.stacks.length + data.stacksOverCap;
  if (total === 0) {
    return hi
      ? `${label} में Pulumi.yaml के पास कोई stack file (Pulumi.<stack>.yaml) नहीं मिली।`
      : `No stack files (Pulumi.<stack>.yaml) were found beside Pulumi.yaml in ${label}.`;
  }
  const spoken = data.stacks.map((stack) => stackSpoken(stack, language));
  const list = cappedList(spoken, PULUMI_STACK_LIST_CAP, language);
  const overCap =
    data.stacksOverCap > 0
      ? hi
        ? `, और ${data.stacksOverCap} stack files पढ़ने की सीमा से आगे थीं, इसलिए नहीं पढ़ी गईं`
        : `, and ${data.stacksOverCap} more stack files were beyond the read cap, so they were not read`
      : '';
  return hi
    ? `${label} में ${total} Pulumi stacks मिले: ${list}${overCap}। Stack config के सिर्फ़ key नाम पढ़े गए हैं, values नहीं।`
    : `${total} Pulumi ${total === 1 ? 'stack' : 'stacks'} in ${label}: ${list}${overCap}. Only stack config key names were read, never their values.`;
}

export function formatExplainPulumiProject(
  data: PulumiProjectData,
  label: string,
  language: PulumiLanguage = 'en',
): string {
  const hi = language === 'hi';
  const problem = projectProblemSentence(data, label, language);
  if (problem || !data.project) {
    return [problem, stacksSentence(data, label, language), readOnlyNote(language)]
      .filter(Boolean)
      .join(' ');
  }
  const project = data.project;
  const sentences: string[] = [];
  const facts: string[] = [];
  facts.push(
    project.runtime
      ? hi
        ? `runtime ${project.runtime}`
        : `runtime ${project.runtime}`
      : hi
        ? 'runtime नहीं दिया'
        : 'no runtime given',
  );
  if (project.packageManager) {
    facts.push(
      hi
        ? `package manager ${project.packageManager}`
        : `package manager ${project.packageManager}`,
    );
  }
  if (project.main) {
    facts.push(hi ? `entry point ${project.main}` : `entry point ${project.main}`);
  }
  sentences.push(
    hi
      ? `${label} में Pulumi project ${project.name ?? '(नाम नहीं दिया)'}: ${facts.join(', ')}।`
      : `Pulumi project ${project.name ?? 'with no name given'} in ${label}: ${facts.join(', ')}.`,
  );
  if (project.description) {
    const end = /[.!?…]$/.test(project.description) ? '' : hi ? '।' : '.';
    sentences.push(
      hi
        ? `विवरण: "${project.description}"${end}`
        : `Description: "${project.description}"${end}`,
    );
  }
  if (project.backendHost) {
    sentences.push(
      hi
        ? `Backend host ${project.backendHost} है; पूरा URL नहीं पढ़ा गया।`
        : `Backend host is ${project.backendHost}; the full URL was not read out.`,
    );
  } else if (project.backendLocal) {
    sentences.push(
      hi
        ? 'एक local file backend दिया है; उसका path नहीं पढ़ा गया।'
        : 'A local file backend is set; its path was not read out.',
    );
  } else if (project.backendUnreadable) {
    sentences.push(
      hi
        ? 'एक backend दिया है, लेकिन उससे host नहीं पढ़ा जा सका।'
        : 'A backend is set, but I could not read a host from it.',
    );
  } else {
    sentences.push(
      hi
        ? 'Pulumi.yaml में कोई backend घोषित नहीं है।'
        : 'No backend is declared in Pulumi.yaml.',
    );
  }
  if (project.config.length) {
    const spoken = project.config.map((entry) =>
      configKeySpoken(entry, language),
    );
    sentences.push(
      hi
        ? `यह ${project.config.length} config keys घोषित करता है: ${cappedList(spoken, CONFIG_LIST_CAP, language)}।`
        : `It declares ${project.config.length} config ${project.config.length === 1 ? 'key' : 'keys'}: ${cappedList(spoken, CONFIG_LIST_CAP, language)}.`,
    );
  } else {
    sentences.push(
      hi
        ? 'Pulumi.yaml में कोई config key घोषित नहीं है।'
        : 'No config keys are declared in Pulumi.yaml.',
    );
  }
  sentences.push(stacksSentence(data, label, language));
  sentences.push(programNote(language));
  sentences.push(readOnlyNote(language));
  return sentences.join(' ');
}

export function formatListPulumiStacks(
  data: PulumiProjectData,
  label: string,
  language: PulumiLanguage = 'en',
): string {
  const problem = projectProblemSentence(data, label, language);
  return [
    problem,
    stacksSentence(data, label, language),
    readOnlyNote(language),
  ]
    .filter(Boolean)
    .join(' ');
}

export function formatPulumiConfig(
  data: PulumiProjectData,
  label: string,
  language: PulumiLanguage = 'en',
): string {
  const hi = language === 'hi';
  const problem = projectProblemSentence(data, label, language);
  if (problem || !data.project) {
    return [problem, readOnlyNote(language)].filter(Boolean).join(' ');
  }
  const config = data.project.config;
  if (!config.length) {
    return hi
      ? `${label} में Pulumi.yaml कोई config key घोषित नहीं करती। Stack files फिर भी config दे सकती हैं; उनके सिर्फ़ key नाम पढ़े जाते हैं। ${readOnlyNote(language)}`
      : `Pulumi.yaml in ${label} declares no config keys. Stack files may still set config; only their key names are read. ${readOnlyNote(language)}`;
  }
  const required = config.filter((entry) => !entry.hasDefault);
  const withDefaults = config.filter((entry) => entry.hasDefault);
  const sentences: string[] = [
    hi
      ? `इस Pulumi project में ${config.length} config keys घोषित हैं।`
      : `This Pulumi project declares ${config.length} config ${config.length === 1 ? 'key' : 'keys'}.`,
  ];
  if (required.length) {
    const spoken = required.map((entry) => configKeySpoken(entry, language));
    sentences.push(
      hi
        ? `ज़रूरी, बिना default के: ${cappedList(spoken, CONFIG_LIST_CAP, language)}।`
        : `Required, with no default: ${cappedList(spoken, CONFIG_LIST_CAP, language)}.`,
    );
  }
  if (withDefaults.length) {
    const spoken = withDefaults.map((entry) =>
      configKeySpoken(entry, language),
    );
    sentences.push(
      hi
        ? `Default के साथ: ${cappedList(spoken, CONFIG_LIST_CAP, language)}।`
        : `With defaults: ${cappedList(spoken, CONFIG_LIST_CAP, language)}.`,
    );
  }
  sentences.push(
    hi
      ? 'Secret चिह्नित या secret जैसे नाम वाली keys के values कभी नहीं सुनाए जाते।'
      : 'Values of secret-marked or secret-looking keys are never read out.',
  );
  sentences.push(readOnlyNote(language));
  return sentences.join(' ');
}

export function formatNoPulumiProject(
  label: string,
  language: PulumiLanguage = 'en',
): string {
  return language === 'hi'
    ? `कोई Pulumi project नहीं मिला: ${label} से workspace root तक किसी folder में कोई Pulumi.yaml नहीं है। pulumi नहीं चलाया गया।`
    : `No Pulumi project found: no Pulumi.yaml in any folder from ${label} up to the workspace root. pulumi was not run.`;
}

export function formatPulumiNoWorkspace(
  language: PulumiLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई file या workspace खुला नहीं है, इसलिए Pulumi.yaml ढूँढने की कोई जगह नहीं है।'
    : 'No file or workspace is open, so there is nowhere to look for Pulumi.yaml.';
}
