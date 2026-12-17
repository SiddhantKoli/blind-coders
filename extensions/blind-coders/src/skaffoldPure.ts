/**
 * Skaffold config reader — pure TypeScript, no VS Code
 * dependency.
 *
 * A focused YAML scanner (read-only, offline, in the same
 * spirit as kustomizePure.ts / helmPure.ts — no YAML
 * dependency): maps, lists, plain/quoted scalars, flow lists
 * and flow maps, block scalars. A skaffold.yaml may hold
 * several configs as separate `---` documents; every
 * document is read. Anchors and tags on a value are stepped
 * over to the value they decorate; aliases become unreadable
 * values, never invented. A file whose structure cannot be
 * read is named unreadable instead of guessed at.
 *
 * Safety is by construction: docker/kaniko buildArgs, helm
 * setValues and similar value maps are counted only, never
 * copied into the model; a custom build command keeps only
 * its first program (leading VAR=value assignments are
 * dropped, so an inline secret in the command can never be
 * spoken); a profile activation env condition keeps its
 * value only when the variable name does not look secret —
 * secret-looking env values are hidden. Skaffold is never
 * run and no cluster is contacted; the formats say so.
 */

export type SkaffoldLanguage = 'en' | 'hi';

export interface SkaffoldArtifact {
  /** Image name as written. */
  image: string;
  context?: string;
  /**
   * Build type as written: docker, buildpacks, bazel,
   * kaniko, custom, jib or ko. Absent when none is written.
   */
  buildType?: string;
  /** Dockerfile path for docker/kaniko builds. */
  dockerfile?: string;
  /** Builder image for buildpacks builds. */
  builder?: string;
  /** Bazel target for bazel builds. */
  bazelTarget?: string;
  /**
   * First program of a custom build command only — the full
   * command is never kept or spoken.
   */
  customProgram?: string;
  /** buildArgs are counted only; values never enter the model. */
  buildArgCount: number;
}

export interface SkaffoldHelmRelease {
  name: string;
  /** Local chart path as written; remote charts keep host only. */
  chart?: string;
  namespace?: string;
  /** setValues are counted only; values never enter the model. */
  setValueCount: number;
}

export interface SkaffoldDeploy {
  /** Deploy types written, e.g. kubectl, kustomize, helm. */
  types: string[];
  /** kubectl manifest paths/globs as written. */
  kubectlManifests: string[];
  /** kustomize paths as written. */
  kustomizePaths: string[];
  helmReleases: SkaffoldHelmRelease[];
}

export interface SkaffoldPortForward {
  resourceType?: string;
  resourceName?: string;
  namespace?: string;
  port?: string;
  localPort?: string;
  address?: string;
}

export interface SkaffoldActivation {
  /**
   * One activation condition, already summarized: an env
   * condition keeps its value only when the variable name
   * does not look secret.
   */
  kind: 'env' | 'command' | 'kubeContext' | 'other';
  /** Env variable name, command, or kube context as written. */
  name: string;
  /** Env value; absent when secret-looking or not written. */
  value?: string;
  /** True when an env value was written but hidden. */
  valueHidden: boolean;
}

export interface SkaffoldProfile {
  name: string;
  activation: SkaffoldActivation[];
}

export interface SkaffoldConfig {
  apiVersion?: string;
  /** The kind as written, when present. */
  kind?: string;
  /** metadata.name as written, when present. */
  name?: string;
  artifacts: SkaffoldArtifact[];
  /**
   * Tag policy type as written (gitCommit, sha256,
   * envTemplate, dateTime, customTemplate, inputDigest).
   * The template itself is never kept.
   */
  tagPolicy?: string;
  deploy?: SkaffoldDeploy;
  portForward: SkaffoldPortForward[];
  profiles: SkaffoldProfile[];
}

export interface SkaffoldFileData {
  /** One entry per `---` document; empty file, empty list. */
  configs?: SkaffoldConfig[];
  problem?: 'malformed' | 'too-large';
}

export const SKAFFOLD_MAX_BYTES = 1024 * 1024;

/** The file names skaffold accepts, in discovery order. */
export const SKAFFOLD_FILE_NAMES = [
  'skaffold.yaml',
  'skaffold.yml',
] as const;

const NAME_CAP = 120;

// --- Focused YAML reading ---------------------------------------------------
//
// Maps, lists, scalars, flow lists/maps, block scalars — the
// shapes a skaffold config actually uses. Aliases become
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

/**
 * Split a skaffold file into its `---` documents. A document
 * marker inside a block scalar is indented, so only markers
 * at column zero split. Empty documents are dropped by the
 * caller.
 */
function splitDocuments(text: string): string[] {
  const docs: string[][] = [[]];
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const start = /^---(?:[ \t]+(.*))?$/.exec(raw);
    if (start) {
      docs.push([]);
      const rest = start[1]?.trim();
      if (rest) {
        docs[docs.length - 1].push(rest);
      }
      continue;
    }
    if (/^\.\.\.(?:[ \t]+#.*)?$/.test(raw)) {
      docs.push([]);
      continue;
    }
    docs[docs.length - 1].push(raw);
  }
  return docs.map((doc) => doc.join('\n'));
}

function yamlLines(text: string): YamlLine[] {
  return text.split(/\r?\n/).map((raw) => {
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
      // Block scalar list item: consume the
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

const SECRET_ENV_NAME =
  /pass(word|wd|phrase)?|secret|token|api[_-]?key|private[_-]?key|credential|auth(?!or)|cert|(?:^|[_-])key$/i;

/** Does this env variable name look like it holds a secret? */
export function isSecretSkaffoldEnvName(name: string): boolean {
  return SECRET_ENV_NAME.test(name) || /[a-z0-9]Key$/.test(name);
}

/**
 * First program of a custom build command, summarized: leading
 * VAR=value assignments are dropped (their values may be
 * secrets) and everything after the program — flags, inline
 * secrets — is never kept.
 */
export function skaffoldCustomProgram(
  command: string,
): string | undefined {
  const tokens =
    command.match(/"([^"]*)"|'([^']*)'|\S+/g) ?? [];
  for (const token of tokens) {
    const bare = token.replace(/^["']|["']$/g, '');
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(bare)) {
      continue;
    }
    return capText(bare, NAME_CAP);
  }
  return undefined;
}

const BUILD_TYPES = [
  'docker',
  'buildpacks',
  'bazel',
  'kaniko',
  'custom',
  'jib',
  'ko',
];

function parseArtifacts(
  value: YamlValue | undefined,
): SkaffoldArtifact[] {
  const artifacts: SkaffoldArtifact[] = [];
  for (const item of asList(value)) {
    const map = asMap(item);
    const image = map ? asString(map.image) : undefined;
    if (!map || !image) {
      continue;
    }
    const buildType = BUILD_TYPES.find(
      (type) => type in map && map[type] !== null,
    );
    const typed = buildType ? asMap(map[buildType]) : undefined;
    const dockerfile = asString(typed?.dockerfile);
    const builder = asString(typed?.builder);
    const bazelTarget = asString(typed?.target);
    const buildCommand = asString(typed?.buildCommand);
    const context = asString(map.context);
    artifacts.push({
      image: capText(image, NAME_CAP),
      context: context ? capText(context, NAME_CAP) : undefined,
      buildType,
      dockerfile:
        buildType === 'docker' || buildType === 'kaniko'
          ? dockerfile
            ? capText(dockerfile, NAME_CAP)
            : undefined
          : undefined,
      builder:
        buildType === 'buildpacks' && builder
          ? capText(builder, NAME_CAP)
          : undefined,
      bazelTarget:
        buildType === 'bazel' && bazelTarget
          ? capText(bazelTarget, NAME_CAP)
          : undefined,
      customProgram:
        buildType === 'custom' && buildCommand
          ? skaffoldCustomProgram(buildCommand)
          : undefined,
      // Counted only: buildArg values never enter the model.
      buildArgCount: Object.keys(asMap(typed?.buildArgs) ?? {}).length,
    });
  }
  return artifacts;
}

const TAG_POLICIES = [
  'gitCommit',
  'sha256',
  'envTemplate',
  'dateTime',
  'customTemplate',
  'inputDigest',
];

/**
 * A chart path as spoken: local paths as written, a remote
 * chart URL reduced to its host so credentials in the URL
 * are stripped and never spoken.
 */
function chartSpoken(chart: string): string {
  const url = /^[a-z][a-z0-9+.-]*:\/\/(?:[^/@]*@)?([^/:?#]+)/i.exec(
    chart.trim(),
  );
  return url
    ? `remote chart from ${url[1].toLowerCase()}`
    : capText(chart.trim(), NAME_CAP);
}

function parseDeploy(
  value: YamlValue | undefined,
): SkaffoldDeploy | undefined {
  const map = asMap(value);
  if (!map) {
    return undefined;
  }
  const types = Object.keys(map).filter(
    (key) => map[key] !== null,
  );
  if (!types.length) {
    return undefined;
  }
  const kubectl = asMap(map.kubectl);
  const kustomize = asMap(map.kustomize);
  const helm = asMap(map.helm);
  const stringList = (list: YamlValue | undefined): string[] =>
    asList(list)
      .map((entry) => asString(entry))
      .filter((entry): entry is string => Boolean(entry))
      .map((entry) => capText(entry, NAME_CAP));
  const helmReleases: SkaffoldHelmRelease[] = [];
  for (const item of asList(helm?.releases)) {
    const release = asMap(item);
    const name = release ? asString(release.name) : undefined;
    if (!release || !name) {
      continue;
    }
    const chart =
      asString(release.chartPath) ?? asString(release.remoteChart);
    const namespace = asString(release.namespace);
    helmReleases.push({
      name: capText(name, NAME_CAP),
      chart: chart ? chartSpoken(chart) : undefined,
      namespace: namespace ? capText(namespace, NAME_CAP) : undefined,
      // Counted only: setValues values never enter the model.
      setValueCount: Object.keys(asMap(release.setValues) ?? {})
        .length,
    });
  }
  return {
    types,
    kubectlManifests: stringList(kubectl?.manifests),
    kustomizePaths: stringList(kustomize?.paths),
    helmReleases,
  };
}

function parsePortForward(
  value: YamlValue | undefined,
): SkaffoldPortForward[] {
  const entries: SkaffoldPortForward[] = [];
  for (const item of asList(value)) {
    const map = asMap(item);
    if (!map) {
      continue;
    }
    const field = (key: string): string | undefined => {
      const text = asString(map[key]);
      return text ? capText(text, NAME_CAP) : undefined;
    };
    entries.push({
      resourceType: field('resourceType'),
      resourceName: field('resourceName'),
      namespace: field('namespace'),
      port: field('port'),
      localPort: field('localPort'),
      address: field('address'),
    });
  }
  return entries;
}

function parseActivation(
  value: YamlValue | undefined,
): SkaffoldActivation[] {
  const conditions: SkaffoldActivation[] = [];
  for (const item of asList(value)) {
    const map = asMap(item);
    if (!map) {
      continue;
    }
    const env = asString(map.env);
    if (env) {
      const eq = env.indexOf('=');
      const name = (eq === -1 ? env : env.slice(0, eq)).trim();
      const written = eq === -1 ? undefined : env.slice(eq + 1);
      const hidden =
        written !== undefined && isSecretSkaffoldEnvName(name);
      conditions.push({
        kind: 'env',
        name: capText(name, NAME_CAP),
        // Secret-looking env values are hidden by construction.
        value:
          written !== undefined && !hidden
            ? capText(written, NAME_CAP)
            : undefined,
        valueHidden: hidden,
      });
      continue;
    }
    const command = asString(map.command);
    if (command) {
      conditions.push({
        kind: 'command',
        name: capText(command, NAME_CAP),
        valueHidden: false,
      });
      continue;
    }
    const kubeContext = asString(map.kubeContext);
    if (kubeContext) {
      conditions.push({
        kind: 'kubeContext',
        name: capText(kubeContext, NAME_CAP),
        valueHidden: false,
      });
      continue;
    }
    const other = Object.keys(map)[0];
    if (other) {
      conditions.push({
        kind: 'other',
        name: capText(other, NAME_CAP),
        valueHidden: false,
      });
    }
  }
  return conditions;
}

function parseProfiles(
  value: YamlValue | undefined,
): SkaffoldProfile[] {
  const profiles: SkaffoldProfile[] = [];
  for (const item of asList(value)) {
    const map = asMap(item);
    const name = map ? asString(map.name) : undefined;
    if (!map || !name) {
      continue;
    }
    profiles.push({
      name: capText(name, NAME_CAP),
      activation: parseActivation(map.activation),
    });
  }
  return profiles;
}

function extractConfig(map: {
  [key: string]: YamlValue;
}): SkaffoldConfig {
  const build = asMap(map.build);
  const tagPolicyMap = asMap(build?.tagPolicy);
  const metadata = asMap(map.metadata);
  const name = asString(metadata?.name);
  return {
    apiVersion: asString(map.apiVersion),
    kind: asString(map.kind),
    name: name ? capText(name, NAME_CAP) : undefined,
    artifacts: parseArtifacts(build?.artifacts),
    // Type only: an envTemplate/customTemplate body, which
    // could carry a literal secret, is never kept.
    tagPolicy: tagPolicyMap
      ? (TAG_POLICIES.find(
          (policy) =>
            policy in tagPolicyMap && tagPolicyMap[policy] !== null,
        ) ?? Object.keys(tagPolicyMap)[0])
      : undefined,
    deploy: parseDeploy(map.deploy),
    portForward: parsePortForward(map.portForward),
    profiles: parseProfiles(map.profiles),
  };
}

/**
 * Parse a skaffold file; undefined when it cannot be read.
 * Several `---` documents are several configs; empty
 * documents are skipped, so an empty file is an empty list.
 */
export function parseSkaffold(
  text: string,
): SkaffoldConfig[] | undefined {
  const configs: SkaffoldConfig[] = [];
  for (const docText of splitDocuments(text)) {
    let doc: YamlValue;
    try {
      doc = parseYamlDocument(docText);
    } catch {
      return undefined;
    }
    if (doc === null) {
      continue;
    }
    const map = asMap(doc);
    if (!map) {
      return undefined;
    }
    configs.push(extractConfig(map));
  }
  return configs;
}

// --- Spoken formats ---------------------------------------------------------

function cappedList(
  items: string[],
  cap: number,
  language: SkaffoldLanguage,
): string {
  if (items.length <= cap) {
    return items.join(', ');
  }
  const more = items.length - cap;
  return language === 'hi'
    ? `${items.slice(0, cap).join(', ')}, और ${more} और`
    : `${items.slice(0, cap).join(', ')}, and ${more} more`;
}

function readOnlyNote(language: SkaffoldLanguage): string {
  return language === 'hi'
    ? 'यह सिर्फ़ पढ़ा गया है: skaffold नहीं चलाया गया, कुछ build या deploy नहीं किया गया, और किसी cluster से संपर्क नहीं किया गया।'
    : 'Read-only: skaffold was not run, nothing was built or deployed, and no cluster was contacted.';
}

function problemSentence(
  data: SkaffoldFileData,
  label: string,
  language: SkaffoldLanguage,
): string | undefined {
  if (data.problem === 'too-large') {
    return language === 'hi'
      ? `${label} एक megabyte से बड़ी है, इसलिए उसे पढ़ने से मना कर दिया।`
      : `${label} is over one megabyte, so I refused to read it.`;
  }
  if (data.problem === 'malformed') {
    return language === 'hi'
      ? `${label} पढ़ी नहीं जा सकी — वह malformed लगती है, इसलिए मैं अंदाज़ा नहीं लगाऊँगा कि यह skaffold config क्या करती है।`
      : `${label} could not be read — it looks malformed, so I will not guess what this skaffold config does.`;
  }
  return undefined;
}

function artifactSpoken(
  artifact: SkaffoldArtifact,
  language: SkaffoldLanguage,
): string {
  const hi = language === 'hi';
  const notes: string[] = [];
  if (artifact.buildType) {
    notes.push(
      artifact.buildType === 'custom' && artifact.customProgram
        ? hi
          ? `custom build, ${artifact.customProgram} से शुरू होता है (पूरा command नहीं पढ़ा गया)`
          : `custom build starting with ${artifact.customProgram} (full command not read)`
        : `${artifact.buildType} build`,
    );
  } else {
    notes.push(hi ? 'कोई build type नहीं लिखा' : 'no build type written');
  }
  if (artifact.context) {
    notes.push(`context ${artifact.context}`);
  }
  if (artifact.dockerfile) {
    notes.push(`dockerfile ${artifact.dockerfile}`);
  }
  if (artifact.builder) {
    notes.push(`builder ${artifact.builder}`);
  }
  if (artifact.bazelTarget) {
    notes.push(`target ${artifact.bazelTarget}`);
  }
  if (artifact.buildArgCount > 0) {
    notes.push(
      hi
        ? `${artifact.buildArgCount} build args, values नहीं पढ़ी गईं`
        : `${artifact.buildArgCount} build arg${artifact.buildArgCount === 1 ? '' : 's'}, values not read`,
    );
  }
  return `${artifact.image} (${notes.join('; ')})`;
}

function activationSpoken(
  condition: SkaffoldActivation,
  language: SkaffoldLanguage,
): string {
  const hi = language === 'hi';
  if (condition.kind === 'env') {
    if (condition.valueHidden) {
      return hi
        ? `env ${condition.name} set हो (value छिपाई गई है)`
        : `env ${condition.name} is set (value hidden)`;
    }
    if (condition.value !== undefined) {
      return `env ${condition.name}=${condition.value}`;
    }
    return hi
      ? `env ${condition.name} set हो`
      : `env ${condition.name} is set`;
  }
  if (condition.kind === 'command') {
    return hi
      ? `command ${condition.name} हो`
      : `the command is ${condition.name}`;
  }
  if (condition.kind === 'kubeContext') {
    return `kube context ${condition.name}`;
  }
  return condition.name;
}

function profileSpoken(
  profile: SkaffoldProfile,
  language: SkaffoldLanguage,
): string {
  const hi = language === 'hi';
  if (!profile.activation.length) {
    return hi
      ? `${profile.name} (कोई activation नहीं लिखा, हाथ से चुना जाता है)`
      : `${profile.name} (no activation written, chosen manually)`;
  }
  const conditions = profile.activation.map((condition) =>
    activationSpoken(condition, language),
  );
  return hi
    ? `${profile.name}, जब ${cappedList(conditions, 5, language)}`
    : `${profile.name}, when ${cappedList(conditions, 5, language)}`;
}

function deploySentences(
  config: SkaffoldConfig,
  language: SkaffoldLanguage,
): string[] {
  const hi = language === 'hi';
  const deploy = config.deploy;
  if (!deploy) {
    return [
      hi
        ? 'कोई deploy तरीका घोषित नहीं है।'
        : 'It declares no deploy type.',
    ];
  }
  const sentences: string[] = [
    hi
      ? `Deploy तरीका: ${deploy.types.join(', ')}।`
      : `Deploy type: ${deploy.types.join(', ')}.`,
  ];
  if (deploy.kubectlManifests.length) {
    sentences.push(
      hi
        ? `kubectl ${deploy.kubectlManifests.length} manifests लगाता है: ${cappedList(deploy.kubectlManifests, 10, language)}।`
        : `kubectl applies ${deploy.kubectlManifests.length} manifest${deploy.kubectlManifests.length === 1 ? '' : 's'}: ${cappedList(deploy.kubectlManifests, 10, language)}.`,
    );
  }
  if (deploy.kustomizePaths.length) {
    sentences.push(
      hi
        ? `kustomize paths: ${cappedList(deploy.kustomizePaths, 10, language)}।`
        : `kustomize paths: ${cappedList(deploy.kustomizePaths, 10, language)}.`,
    );
  }
  if (deploy.helmReleases.length) {
    const spoken = deploy.helmReleases.map((release) => {
      const notes: string[] = [];
      if (release.chart) {
        notes.push(`chart ${release.chart}`);
      }
      if (release.namespace) {
        notes.push(`namespace ${release.namespace}`);
      }
      if (release.setValueCount > 0) {
        notes.push(
          hi
            ? `${release.setValueCount} set values, values नहीं पढ़ी गईं`
            : `${release.setValueCount} set value${release.setValueCount === 1 ? '' : 's'}, values not read`,
        );
      }
      return notes.length
        ? `${release.name} (${notes.join('; ')})`
        : release.name;
    });
    sentences.push(
      hi
        ? `helm ${deploy.helmReleases.length} releases लगाता है: ${cappedList(spoken, 10, language)}।`
        : `helm installs ${deploy.helmReleases.length} release${deploy.helmReleases.length === 1 ? '' : 's'}: ${cappedList(spoken, 10, language)}.`,
    );
  }
  return sentences;
}

function portForwardSpoken(
  entry: SkaffoldPortForward,
  language: SkaffoldLanguage,
): string {
  const hi = language === 'hi';
  const target = [entry.resourceType, entry.resourceName]
    .filter(Boolean)
    .join(' ');
  const parts: string[] = [target || (hi ? 'एक resource' : 'a resource')];
  if (entry.namespace) {
    parts.push(`namespace ${entry.namespace}`);
  }
  if (entry.port) {
    parts.push(
      entry.localPort
        ? hi
          ? `port ${entry.port} local port ${entry.localPort} पर`
          : `port ${entry.port} to local port ${entry.localPort}`
        : `port ${entry.port}`,
    );
  } else if (entry.localPort) {
    parts.push(`local port ${entry.localPort}`);
  }
  if (entry.address) {
    parts.push(`address ${entry.address}`);
  }
  return parts.join(', ');
}

function explainConfig(
  config: SkaffoldConfig,
  language: SkaffoldLanguage,
): string[] {
  const hi = language === 'hi';
  const sentences: string[] = [];
  const facts: string[] = [];
  if (config.apiVersion) {
    facts.push(`apiVersion ${config.apiVersion}`);
  }
  if (config.name) {
    facts.push(hi ? `नाम ${config.name}` : `named ${config.name}`);
  }
  sentences.push(
    facts.length
      ? hi
        ? `Skaffold config: ${facts.join(', ')}।`
        : `Skaffold config: ${facts.join(', ')}.`
      : hi
        ? 'Skaffold config: कोई apiVersion या नाम नहीं लिखा।'
        : 'Skaffold config: no apiVersion or name is written.',
  );
  if (config.kind && config.kind !== 'Config') {
    sentences.push(
      hi
        ? `ध्यान दें: kind ${config.kind} लिखा है, Config नहीं।`
        : `Note: the kind is written as ${config.kind}, not Config.`,
    );
  }
  if (config.artifacts.length) {
    const spoken = config.artifacts.map((artifact) =>
      artifactSpoken(artifact, language),
    );
    sentences.push(
      hi
        ? `यह ${config.artifacts.length} artifacts build करता है: ${cappedList(spoken, 8, language)}।`
        : `It builds ${config.artifacts.length} artifact${config.artifacts.length === 1 ? '' : 's'}: ${cappedList(spoken, 8, language)}.`,
    );
  } else {
    sentences.push(
      hi
        ? 'कोई build artifacts घोषित नहीं हैं।'
        : 'It declares no build artifacts.',
    );
  }
  sentences.push(
    config.tagPolicy
      ? hi
        ? `Tag policy: ${config.tagPolicy}।`
        : `Tag policy: ${config.tagPolicy}.`
      : hi
        ? 'कोई tag policy नहीं लिखी।'
        : 'No tag policy is written.',
  );
  sentences.push(...deploySentences(config, language));
  if (config.portForward.length) {
    const spoken = config.portForward.map((entry) =>
      portForwardSpoken(entry, language),
    );
    sentences.push(
      hi
        ? `${config.portForward.length} port-forward entries: ${cappedList(spoken, 10, language)}।`
        : `${config.portForward.length} port-forward entr${config.portForward.length === 1 ? 'y' : 'ies'}: ${cappedList(spoken, 10, language)}.`,
    );
  }
  if (config.profiles.length) {
    const spoken = config.profiles.map((profile) =>
      profileSpoken(profile, language),
    );
    sentences.push(
      hi
        ? `${config.profiles.length} profiles: ${cappedList(spoken, 10, language)}।`
        : `${config.profiles.length} profile${config.profiles.length === 1 ? '' : 's'}: ${cappedList(spoken, 10, language)}.`,
    );
  } else {
    sentences.push(hi ? 'कोई profiles नहीं हैं।' : 'No profiles.');
  }
  return sentences;
}

export function formatExplainSkaffold(
  data: SkaffoldFileData,
  label: string,
  language: SkaffoldLanguage = 'en',
): string {
  const hi = language === 'hi';
  const problem = problemSentence(data, label, language);
  if (problem || !data.configs) {
    return [problem, readOnlyNote(language)]
      .filter(Boolean)
      .join(' ');
  }
  const sentences: string[] = [];
  if (!data.configs.length) {
    sentences.push(
      hi
        ? `${label} खाली है, इसलिए पढ़ने के लिए कोई skaffold config नहीं है।`
        : `${label} is empty, so there is no skaffold config to read.`,
    );
  } else if (data.configs.length === 1) {
    sentences.push(
      hi
        ? `${label} में skaffold config है।`
        : `Skaffold config at ${label}.`,
    );
    sentences.push(...explainConfig(data.configs[0], language));
  } else {
    sentences.push(
      hi
        ? `${label} में ${data.configs.length} skaffold configs हैं।`
        : `${label} holds ${data.configs.length} skaffold configs.`,
    );
    const shown = data.configs.slice(0, 5);
    shown.forEach((config, index) => {
      sentences.push(
        hi ? `Config ${index + 1}:` : `Config ${index + 1}:`,
      );
      sentences.push(...explainConfig(config, language));
    });
    if (data.configs.length > shown.length) {
      sentences.push(
        hi
          ? `और ${data.configs.length - shown.length} configs और, जो विस्तार से नहीं पढ़े गए।`
          : `And ${data.configs.length - shown.length} more configs, not read in detail.`,
      );
    }
  }
  sentences.push(readOnlyNote(language));
  return sentences.join(' ');
}

export function formatSkaffoldArtifacts(
  data: SkaffoldFileData,
  label: string,
  language: SkaffoldLanguage = 'en',
): string {
  const hi = language === 'hi';
  const problem = problemSentence(data, label, language);
  if (problem || !data.configs) {
    return [problem, readOnlyNote(language)]
      .filter(Boolean)
      .join(' ');
  }
  const artifacts = data.configs.flatMap((config) => config.artifacts);
  const sentences: string[] = [];
  if (!artifacts.length) {
    sentences.push(
      hi
        ? `${label} में skaffold config कोई build artifacts घोषित नहीं करती।`
        : `The skaffold config at ${label} declares no build artifacts.`,
    );
  } else {
    const spoken = artifacts.map((artifact) =>
      artifactSpoken(artifact, language),
    );
    sentences.push(
      hi
        ? `${label} में skaffold ${artifacts.length} artifacts build करता है: ${cappedList(spoken, 20, language)}।`
        : `Skaffold at ${label} builds ${artifacts.length} artifact${artifacts.length === 1 ? '' : 's'}: ${cappedList(spoken, 20, language)}.`,
    );
    if (artifacts.some((artifact) => artifact.buildType === 'custom')) {
      sentences.push(
        hi
          ? 'Custom build command सिर्फ़ उसके पहले program से बताया गया है; पूरा command कभी नहीं पढ़ा जाता।'
          : 'A custom build command is summarized as its first program only; the full command is never read out.',
      );
    }
  }
  sentences.push(readOnlyNote(language));
  return sentences.join(' ');
}

export function formatSkaffoldProfiles(
  data: SkaffoldFileData,
  label: string,
  language: SkaffoldLanguage = 'en',
): string {
  const hi = language === 'hi';
  const problem = problemSentence(data, label, language);
  if (problem || !data.configs) {
    return [problem, readOnlyNote(language)]
      .filter(Boolean)
      .join(' ');
  }
  const profiles = data.configs.flatMap((config) => config.profiles);
  const sentences: string[] = [];
  if (!profiles.length) {
    sentences.push(
      hi
        ? `${label} में skaffold config में कोई profiles नहीं हैं।`
        : `The skaffold config at ${label} has no profiles.`,
    );
  } else {
    const spoken = profiles.map((profile) =>
      profileSpoken(profile, language),
    );
    sentences.push(
      hi
        ? `${label} में skaffold config में ${profiles.length} profiles हैं: ${cappedList(spoken, 20, language)}।`
        : `The skaffold config at ${label} has ${profiles.length} profile${profiles.length === 1 ? '' : 's'}: ${cappedList(spoken, 20, language)}.`,
    );
    if (
      profiles.some((profile) =>
        profile.activation.some((condition) => condition.valueHidden),
      )
    ) {
      sentences.push(
        hi
          ? 'Secret जैसी env values छिपाई गई हैं; सिर्फ़ variable के नाम बोले गए हैं।'
          : 'Secret-looking env values are hidden; only the variable names are spoken.',
      );
    }
  }
  sentences.push(readOnlyNote(language));
  return sentences.join(' ');
}

export function formatNoSkaffold(
  label: string,
  language: SkaffoldLanguage = 'en',
): string {
  return language === 'hi'
    ? `${label} के पास या workspace root तक किसी folder में कोई skaffold.yaml या skaffold.yml file नहीं मिली, इसलिए पढ़ने के लिए कोई skaffold config नहीं है। Skaffold project के अंदर कोई file खोलकर फिर पूछिए।`
    : `No skaffold.yaml or skaffold.yml file found beside the open file or in any folder up to the workspace root from ${label}, so there is no skaffold config to read. Open a file inside a skaffold project and ask again.`;
}

export function formatSkaffoldNoWorkspace(
  language: SkaffoldLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई workspace या file खुली नहीं है, इसलिए skaffold config नहीं ढूँढ सकता।'
    : 'No workspace or file is open, so I cannot look for a skaffold config.';
}
