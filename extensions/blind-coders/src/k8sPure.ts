/**
 * Kubernetes manifest reader — pure TypeScript, no VS Code
 * dependency.
 *
 * A focused YAML document scanner (read-only, offline, in the
 * same spirit as issueTemplatePure.ts — no YAML dependency):
 * maps, lists, plain/quoted scalars, flow lists and flow maps,
 * block scalars, multi-document `---` files. Anchors and tags
 * on a value are stepped over to the value they decorate;
 * aliases and merge keys become unreadable values, never
 * invented. A document whose structure cannot be read is named
 * unreadable while the other documents still read; a document
 * without `apiVersion` + `kind` is counted as not a manifest.
 *
 * Safety is by construction: values that must never be spoken
 * are dropped while extracting, before any spoken string is
 * built — Secret `data` / `stringData` values (only key names
 * are kept), ConfigMap values (only key names), container env
 * values (only env names and envFrom source names). kubectl is
 * never run and no cluster is contacted; the formats say so.
 * Unknown kinds are named with name/namespace only — no detail
 * is invented for them.
 */

export type K8sLanguage = 'en' | 'hi';

export interface K8sContainer {
  name: string;
  image?: string;
  /** Spoken container ports, e.g. "80", "53 (dns, UDP)". */
  ports: string[];
  /** Env var NAMES only; values are dropped at extraction. */
  envNames: string[];
  /** envFrom sources spoken, e.g. "ConfigMap settings". */
  envFrom: string[];
  /** Spoken resource quantities, e.g. "cpu 250m, memory 128Mi". */
  requests?: string;
  limits?: string;
  init: boolean;
}

export interface K8sIngressHost {
  host?: string;
  paths: string[];
}

export interface K8sResource {
  apiVersion: string;
  kind: string;
  name?: string;
  namespace?: string;
  file: string;
  /** Deployment/StatefulSet/ReplicaSet replicas as written. */
  replicas?: string;
  containers: K8sContainer[];
  /** Service type as written; absent means ClusterIP by default. */
  serviceType?: string;
  servicePorts: string[];
  selector: string[];
  ingressHosts: K8sIngressHost[];
  /** ConfigMap/Secret key NAMES only; values never kept. */
  dataKeys: string[];
  /** Secret type as written; absent means Opaque by default. */
  secretType?: string;
  /** CronJob schedule as written. */
  schedule?: string;
  completions?: string;
  parallelism?: string;
  storageRequest?: string;
  accessModes: string[];
  storageClass?: string;
  hpaMin?: string;
  hpaMax?: string;
  hpaTarget?: string;
  /** True when this kind gets kind-specific detail above. */
  known: boolean;
}

export interface K8sUnreadFile {
  name: string;
  reason: 'too-large' | 'over-cap' | 'unreadable';
}

export interface K8sManifestSet {
  files: string[];
  resources: K8sResource[];
  /** Documents that could not be read, by file and 1-based index. */
  unreadableDocs: { file: string; index: number }[];
  /** Documents read fine but without apiVersion + kind. */
  nonManifestDocs: number;
  unreadFiles: K8sUnreadFile[];
  /** Only the open file was read (it is itself a manifest). */
  singleFile: boolean;
}

export const K8S_FILE_CAP = 20;
export const K8S_MAX_BYTES = 1024 * 1024;

export function isK8sYamlFileName(name: string): boolean {
  return /\.ya?ml$/i.test(name);
}

/**
 * Does this text hold at least one document with top-level
 * `apiVersion:` and `kind:`? A cheap line scan for the handler's
 * "the open file is itself a manifest" decision; the real parse
 * still validates structure.
 */
export function looksLikeK8sManifest(text: string): boolean {
  let apiVersion = false;
  let kind = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^---(?:\s|$)/.test(line) || /^\.\.\.(?:\s|$)/.test(line)) {
      if (apiVersion && kind) {
        return true;
      }
      apiVersion = false;
      kind = false;
      continue;
    }
    if (/^apiVersion\s*:/.test(line)) {
      apiVersion = true;
    } else if (/^kind\s*:/.test(line)) {
      kind = true;
    }
  }
  return apiVersion && kind;
}

/** YAML files beside the active file, active first, capped. */
export function selectK8sFiles(
  names: string[],
  activeName?: string,
  cap: number = K8S_FILE_CAP,
): { read: string[]; overCap: string[] } {
  const yaml = names.filter(isK8sYamlFileName).sort();
  const ordered =
    activeName && yaml.includes(activeName)
      ? [activeName, ...yaml.filter((name) => name !== activeName)]
      : yaml;
  return { read: ordered.slice(0, cap), overCap: ordered.slice(cap) };
}

// --- Focused YAML reading ---------------------------------------------------
//
// Maps, lists, scalars, flow lists/maps, block scalars — the
// shapes manifests actually use. Aliases and merge keys become
// an UNREADABLE sentinel; structural nonsense (tab indentation,
// a line that fits no map or list, an unclosed quote) throws
// YamlMalformed so the document is named unreadable.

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
  raw: string;
}

function yamlLines(text: string): YamlLine[] {
  return text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((raw) => {
      const indentText = /^[ ]*/.exec(raw)?.[0] ?? '';
      if (/^\s*\t/.test(raw) && raw.trim()) {
        throw new YamlMalformed('tab indentation');
      }
      return {
        indent: indentText.length,
        text: raw.slice(indentText.length).replace(/\s+$/, ''),
        raw,
      };
    });
}

function isBlankOrComment(line: YamlLine): boolean {
  return !line.text || line.text.startsWith('#');
}

/**
 * Split a multi-document file on `---` / `...` lines at column
 * zero. Block-scalar content is always indented past its key,
 * so a column-zero separator can never be scalar content.
 * `--- apiVersion: v1` keeps its trailing content as a line.
 */
function splitDocuments(text: string): string[] {
  const docs: string[][] = [[]];
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const start = /^---(?:[ \t]+(.*))?$/.exec(raw);
    if (start) {
      docs.push(start[1]?.trim() ? [start[1].trim()] : []);
      continue;
    }
    if (/^\.\.\.(?:[ \t]+#.*)?$/.test(raw)) {
      docs.push([]);
      continue;
    }
    docs[docs.length - 1].push(raw);
  }
  return docs
    .map((lines) => lines.join('\n'))
    .filter((doc) =>
      doc
        .split('\n')
        .some((line) => line.trim() && !line.trim().startsWith('#')),
    );
}

class YamlReader {
  private at = 0;

  constructor(private readonly lines: YamlLine[]) {}

  private peek(): YamlLine | undefined {
    let i = this.at;
    while (i < this.lines.length && isBlankOrComment(this.lines[i])) {
      i += 1;
    }
    return this.lines[i];
  }

  private take(): YamlLine {
    while (
      this.at < this.lines.length &&
      isBlankOrComment(this.lines[this.at])
    ) {
      this.at += 1;
    }
    const line = this.lines[this.at];
    this.at += 1;
    return line;
  }

  read(): YamlValue {
    const first = this.peek();
    if (!first) {
      return null;
    }
    const value = this.readNode(first.indent);
    const rest = this.peek();
    if (rest) {
      throw new YamlMalformed(`unexpected line: ${rest.text}`);
    }
    return value;
  }

  private readNode(indent: number): YamlValue {
    const line = this.peek();
    if (!line || line.indent < indent) {
      return null;
    }
    if (line.text === '-' || line.text.startsWith('- ')) {
      return this.readList(line.indent);
    }
    if (splitKey(line.text)) {
      return this.readMap(line.indent);
    }
    this.take();
    return parseScalar(line.text);
  }

  private readMap(indent: number): { [key: string]: YamlValue } {
    const map: { [key: string]: YamlValue } = {};
    for (;;) {
      const line = this.peek();
      if (!line || line.indent !== indent) {
        break;
      }
      const split = splitKey(line.text);
      if (!split) {
        break;
      }
      this.take();
      const [key, inline] = split;
      if (key in map) {
        throw new YamlMalformed(`duplicate key: ${key}`);
      }
      map[key] = this.readValue(indent, inline);
    }
    return map;
  }

  /** The value after `key:` — inline, block scalar, or nested. */
  private readValue(indent: number, inline: string): YamlValue {
    if (/^[|>][+-]?\d*\s*(?:#.*)?$/.test(inline)) {
      return this.readBlockScalar(indent, inline.startsWith('>'));
    }
    // A lone anchor/tag decorates the nested node below it.
    const bare = stripAnchorTag(inline);
    if (bare) {
      return this.readInlineScalar(indent, bare);
    }
    const next = this.peek();
    if (!next) {
      return null;
    }
    if (next.indent > indent) {
      return this.readNode(next.indent);
    }
    // YAML allows a sequence at the same indent as its key.
    if (
      next.indent === indent &&
      (next.text === '-' || next.text.startsWith('- '))
    ) {
      return this.readList(indent);
    }
    return null;
  }

  /**
   * An inline value, joining flow collections that wrap lines
   * and swallowing deeper-indented plain-scalar continuations
   * (wrapped annotation text) into the scalar.
   */
  private readInlineScalar(indent: number, inline: string): YamlValue {
    let text = inline;
    if (/^[[{]/.test(text)) {
      let guard = 0;
      while (!flowClosed(text) && guard < 20) {
        const next = this.peek();
        if (!next || next.indent <= indent) {
          break;
        }
        text += ` ${this.take().text}`;
        guard += 1;
      }
      return parseScalar(text);
    }
    const value = parseScalar(text);
    if (typeof value === 'string') {
      const parts = [value];
      for (;;) {
        const next = this.peek();
        if (!next || next.indent <= indent) {
          break;
        }
        parts.push(this.take().text);
      }
      return parts.join(' ');
    }
    return value;
  }

  private readBlockScalar(parentIndent: number, folded: boolean): string {
    const collected: string[] = [];
    let blockIndent: number | undefined;
    while (this.at < this.lines.length) {
      const line = this.lines[this.at];
      if (!line.text) {
        collected.push('');
        this.at += 1;
        continue;
      }
      if (line.indent <= parentIndent) {
        break;
      }
      blockIndent ??= line.indent;
      collected.push(line.raw.slice(Math.min(blockIndent, line.indent)));
      this.at += 1;
    }
    while (collected.length && collected[collected.length - 1] === '') {
      collected.pop();
    }
    return folded
      ? collected.join(' ').replace(/\s+/g, ' ').trim()
      : collected.join('\n').trim();
  }

  private readList(indent: number): YamlValue[] {
    const list: YamlValue[] = [];
    for (;;) {
      const line = this.peek();
      if (
        !line ||
        line.indent !== indent ||
        !(line.text === '-' || line.text.startsWith('- '))
      ) {
        break;
      }
      this.take();
      const rest = line.text === '-' ? '' : line.text.slice(2).trim();
      if (!rest) {
        const next = this.peek();
        list.push(
          next && next.indent > indent ? this.readNode(next.indent) : null,
        );
        continue;
      }
      if (splitKey(rest)) {
        // `- key: value` opens a map whose other keys sit at
        // indent + 2. Re-inject the first key at that indent.
        this.lines.splice(this.at, 0, {
          indent: indent + 2,
          text: rest,
          raw: `${' '.repeat(indent + 2)}${rest}`,
        });
        list.push(this.readMap(indent + 2));
        continue;
      }
      if (/^[|>][+-]?\d*\s*(?:#.*)?$/.test(rest)) {
        list.push(this.readBlockScalar(indent, rest.startsWith('>')));
        continue;
      }
      list.push(this.readInlineScalar(indent, stripAnchorTag(rest) || rest));
    }
    return list;
  }
}

/**
 * `key: rest` / `key:` — manifest keys are plain words plus the
 * dots and slashes of label/annotation/data keys
 * (`app.kubernetes.io/name`, `tls.crt`), quoted keys, and the
 * merge key `<<`. The colon must be followed by space or end of
 * line, so `image: nginx:1.25` and `- http://x` split right.
 */
function splitKey(text: string): [string, string] | undefined {
  const match =
    /^([A-Za-z0-9][A-Za-z0-9_.\-/]*|<<|"[^"]*"|'[^']*'):(?:\s+(.*))?$/.exec(
      text,
    );
  if (!match) {
    return undefined;
  }
  let key = match[1];
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1);
  }
  return [key, (match[2] ?? '').trim()];
}

/** Drop a leading `&anchor` / `!tag` decoration from a value. */
function stripAnchorTag(text: string): string {
  const trimmed = text.trim();
  const stripped = trimmed.replace(/^(?:&[^\s[\]{},]+|![^\s[\]{},]*)\s+/, '');
  if (stripped !== trimmed) {
    return stripped.trim();
  }
  return /^(?:&[^\s[\]{},]+|![^\s[\]{},]*)$/.test(trimmed) ? '' : trimmed;
}

/** Are all flow brackets closed (outside quotes)? */
function flowClosed(text: string): boolean {
  let depth = 0;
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
    } else if (ch === '[' || ch === '{') {
      depth += 1;
    } else if (ch === ']' || ch === '}') {
      depth -= 1;
    }
  }
  return depth <= 0 && !quote;
}

function parseScalar(raw: string): YamlValue {
  const text = stripAnchorTag(raw.trim());
  if (!text || text.startsWith('*') || text.startsWith('%')) {
    // Aliases and directives: said, not guessed.
    return UNREADABLE;
  }
  if (text.startsWith('[')) {
    if (!flowClosed(text) || !text.endsWith(']')) {
      // A trailing comment after a flow list is fine.
      const bare = text.replace(/\s+#.*$/, '');
      if (!bare.endsWith(']')) {
        throw new YamlMalformed('unclosed flow list');
      }
      return parseScalar(bare);
    }
    const inner = text.slice(1, -1).trim();
    if (!inner) {
      return [];
    }
    return splitFlow(inner).map((part) => parseScalar(part));
  }
  if (text.startsWith('{')) {
    const bare = text.replace(/\s+#.*$/, '');
    if (!bare.endsWith('}')) {
      throw new YamlMalformed('unclosed flow map');
    }
    const inner = bare.slice(1, -1).trim();
    const map: { [key: string]: YamlValue } = {};
    if (!inner) {
      return map;
    }
    for (const part of splitFlow(inner)) {
      const split = splitKey(part.trim());
      if (!split) {
        throw new YamlMalformed(`bad flow map entry: ${part}`);
      }
      map[split[0]] = split[1] ? parseScalar(split[1]) : null;
    }
    return map;
  }
  if (text.startsWith('"')) {
    const match = /^"((?:[^"\\]|\\.)*)"\s*(?:#.*)?$/.exec(text);
    if (!match) {
      throw new YamlMalformed('unclosed double quote');
    }
    return match[1].replace(/\\(.)/g, (_all, ch: string) =>
      ch === 'n' ? '\n' : ch === 't' ? '\t' : ch,
    );
  }
  if (text.startsWith("'")) {
    const match = /^'((?:[^']|'')*)'\s*(?:#.*)?$/.exec(text);
    if (!match) {
      throw new YamlMalformed('unclosed single quote');
    }
    return match[1].replace(/''/g, "'");
  }
  const plain = text.replace(/\s+#.*$/, '').trim();
  if (/^(?:true|false)$/i.test(plain)) {
    return plain.toLowerCase() === 'true';
  }
  if (/^(?:null|~)$/i.test(plain) || plain === '') {
    return null;
  }
  // Numbers stay strings: ports and replicas are spoken as
  // written, and a version-like value is never mangled.
  return plain;
}

function splitFlow(inner: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: string | undefined;
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (quote) {
      current += ch;
      if (ch === quote && inner[i - 1] !== '\\') {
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
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (quote) {
    throw new YamlMalformed('unclosed quote in flow value');
  }
  if (current.trim()) {
    parts.push(current.trim());
  }
  return parts;
}

function asMap(
  value: YamlValue | undefined,
): { [key: string]: YamlValue } | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as { [key: string]: YamlValue })
    : undefined;
}

function asList(value: YamlValue | undefined): YamlValue[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: YamlValue | undefined): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return undefined;
}

// --- Extraction ---------------------------------------------------------------

const WORKLOAD_KINDS = new Set([
  'Deployment',
  'StatefulSet',
  'DaemonSet',
  'ReplicaSet',
]);

const KNOWN_KINDS = new Set([
  ...WORKLOAD_KINDS,
  'Pod',
  'Service',
  'Ingress',
  'ConfigMap',
  'Secret',
  'Job',
  'CronJob',
  'PersistentVolumeClaim',
  'HorizontalPodAutoscaler',
  'Namespace',
]);

function spokenQuantities(
  value: YamlValue | undefined,
): string | undefined {
  const map = asMap(value);
  if (!map) {
    return undefined;
  }
  const parts: string[] = [];
  for (const key of Object.keys(map)) {
    if (key === '<<') {
      continue;
    }
    const amount = asString(map[key]);
    if (amount !== undefined) {
      parts.push(`${key} ${amount}`);
    }
  }
  return parts.length ? parts.slice(0, 4).join(', ') : undefined;
}

function extractContainer(
  value: YamlValue,
  init: boolean,
): K8sContainer | undefined {
  const map = asMap(value);
  const name = map ? asString(map.name) : undefined;
  if (!map || !name) {
    return undefined;
  }
  const ports: string[] = [];
  for (const item of asList(map.ports)) {
    const port = asMap(item);
    const number = port ? asString(port.containerPort) : undefined;
    if (!port || !number) {
      continue;
    }
    const notes: string[] = [];
    const portName = asString(port.name);
    if (portName) {
      notes.push(portName);
    }
    const protocol = asString(port.protocol);
    if (protocol && protocol.toUpperCase() !== 'TCP') {
      notes.push(protocol.toUpperCase());
    }
    ports.push(notes.length ? `${number} (${notes.join(', ')})` : number);
  }
  // Env NAMES only — value / valueFrom are dropped here and
  // never reach the model, so they cannot be spoken.
  const envNames: string[] = [];
  for (const item of asList(map.env)) {
    const env = asMap(item);
    const envName = env ? asString(env.name) : undefined;
    if (envName) {
      envNames.push(envName);
    }
  }
  const envFrom: string[] = [];
  for (const item of asList(map.envFrom)) {
    const from = asMap(item);
    if (!from) {
      continue;
    }
    const configMap = asMap(from.configMapRef);
    const secret = asMap(from.secretRef);
    const prefix = asString(from.prefix);
    const label = configMap
      ? `ConfigMap ${asString(configMap.name) ?? '(unnamed)'}`
      : secret
        ? `Secret ${asString(secret.name) ?? '(unnamed)'}`
        : undefined;
    if (label) {
      envFrom.push(prefix ? `${label} with prefix ${prefix}` : label);
    }
  }
  const resources = asMap(map.resources);
  return {
    name,
    image: asString(map.image),
    ports,
    envNames,
    envFrom,
    requests: resources ? spokenQuantities(resources.requests) : undefined,
    limits: resources ? spokenQuantities(resources.limits) : undefined,
    init,
  };
}

function extractContainers(
  podSpec: { [key: string]: YamlValue } | undefined,
): K8sContainer[] {
  if (!podSpec) {
    return [];
  }
  const out: K8sContainer[] = [];
  for (const item of asList(podSpec.initContainers)) {
    const container = extractContainer(item, true);
    if (container) {
      out.push(container);
    }
  }
  for (const item of asList(podSpec.containers)) {
    const container = extractContainer(item, false);
    if (container) {
      out.push(container);
    }
  }
  return out;
}

function podSpecOf(
  spec: { [key: string]: YamlValue } | undefined,
  kind: string,
): { [key: string]: YamlValue } | undefined {
  if (!spec) {
    return undefined;
  }
  if (kind === 'Pod') {
    return spec;
  }
  if (kind === 'CronJob') {
    const jobTemplate = asMap(spec.jobTemplate);
    const jobSpec = jobTemplate ? asMap(jobTemplate.spec) : undefined;
    const template = jobSpec ? asMap(jobSpec.template) : undefined;
    return template ? asMap(template.spec) : undefined;
  }
  const template = asMap(spec.template);
  return template ? asMap(template.spec) : undefined;
}

/** Key names of a data map; the values are never touched. */
function dataKeyNames(
  doc: { [key: string]: YamlValue },
  fields: string[],
): string[] {
  const keys: string[] = [];
  for (const field of fields) {
    const map = asMap(doc[field]);
    if (map) {
      for (const key of Object.keys(map)) {
        if (key !== '<<' && !keys.includes(key)) {
          keys.push(key);
        }
      }
    }
  }
  return keys;
}

function extractResource(
  doc: { [key: string]: YamlValue },
  file: string,
): K8sResource | undefined {
  const apiVersion = asString(doc.apiVersion);
  const kind = asString(doc.kind);
  if (!apiVersion || !kind) {
    return undefined;
  }
  const metadata = asMap(doc.metadata);
  const spec = asMap(doc.spec);
  const resource: K8sResource = {
    apiVersion,
    kind,
    name: metadata ? asString(metadata.name) : undefined,
    namespace: metadata ? asString(metadata.namespace) : undefined,
    file,
    containers: [],
    servicePorts: [],
    selector: [],
    ingressHosts: [],
    dataKeys: [],
    accessModes: [],
    known: KNOWN_KINDS.has(kind),
  };
  if (!resource.known) {
    return resource;
  }
  if (WORKLOAD_KINDS.has(kind) || kind === 'Pod' || kind === 'Job' || kind === 'CronJob') {
    resource.containers = extractContainers(podSpecOf(spec, kind));
  }
  if (kind === 'Deployment' || kind === 'StatefulSet' || kind === 'ReplicaSet') {
    resource.replicas = spec ? asString(spec.replicas) : undefined;
  }
  if (kind === 'Job' && spec) {
    resource.completions = asString(spec.completions);
    resource.parallelism = asString(spec.parallelism);
  }
  if (kind === 'CronJob' && spec) {
    resource.schedule = asString(spec.schedule);
  }
  if (kind === 'Service' && spec) {
    resource.serviceType = asString(spec.type);
    for (const item of asList(spec.ports)) {
      const port = asMap(item);
      const number = port ? asString(port.port) : undefined;
      if (!port || !number) {
        continue;
      }
      const target = asString(port.targetPort);
      const nodePort = asString(port.nodePort);
      const portName = asString(port.name);
      let spoken = target && target !== number ? `${number} to ${target}` : number;
      const notes: string[] = [];
      if (portName) {
        notes.push(portName);
      }
      if (nodePort) {
        notes.push(`node port ${nodePort}`);
      }
      if (notes.length) {
        spoken += ` (${notes.join(', ')})`;
      }
      resource.servicePorts.push(spoken);
    }
    const selector = asMap(spec.selector);
    if (selector) {
      for (const key of Object.keys(selector)) {
        const value = asString(selector[key]);
        if (key !== '<<' && value !== undefined) {
          resource.selector.push(`${key}=${value}`);
        }
      }
    }
  }
  if (kind === 'Ingress' && spec) {
    for (const item of asList(spec.rules)) {
      const rule = asMap(item);
      if (!rule) {
        continue;
      }
      const http = asMap(rule.http);
      const paths: string[] = [];
      for (const pathItem of http ? asList(http.paths) : []) {
        const path = asMap(pathItem);
        const spoken = path ? asString(path.path) : undefined;
        if (spoken) {
          paths.push(spoken);
        }
      }
      resource.ingressHosts.push({ host: asString(rule.host), paths });
    }
  }
  if (kind === 'ConfigMap') {
    resource.dataKeys = dataKeyNames(doc, ['data', 'binaryData']);
  }
  if (kind === 'Secret') {
    resource.secretType = asString(doc.type);
    // Key NAMES only — data/stringData values are never read
    // into the model, so they cannot be spoken.
    resource.dataKeys = dataKeyNames(doc, ['data', 'stringData']);
  }
  if (kind === 'PersistentVolumeClaim' && spec) {
    const resources = asMap(spec.resources);
    const requests = resources ? asMap(resources.requests) : undefined;
    resource.storageRequest = requests
      ? asString(requests.storage)
      : undefined;
    resource.accessModes = asList(spec.accessModes)
      .map((mode) => asString(mode))
      .filter((mode): mode is string => mode !== undefined);
    resource.storageClass = asString(spec.storageClassName);
  }
  if (kind === 'HorizontalPodAutoscaler' && spec) {
    resource.hpaMin = asString(spec.minReplicas);
    resource.hpaMax = asString(spec.maxReplicas);
    const target = asMap(spec.scaleTargetRef);
    if (target) {
      const targetKind = asString(target.kind);
      const targetName = asString(target.name);
      if (targetKind && targetName) {
        resource.hpaTarget = `${targetKind} ${targetName}`;
      } else if (targetKind) {
        resource.hpaTarget = targetKind;
      }
    }
  }
  return resource;
}

/**
 * Parse the given YAML files into one manifest set. Each file
 * may hold several `---` documents; a `kind: List` document's
 * items count as resources. Malformed documents and documents
 * without apiVersion + kind are counted, never silently dropped.
 */
export function parseK8sManifests(
  files: { name: string; text: string }[],
  options: { unreadFiles?: K8sUnreadFile[]; singleFile?: boolean } = {},
): K8sManifestSet {
  const set: K8sManifestSet = {
    files: files.map((file) => file.name),
    resources: [],
    unreadableDocs: [],
    nonManifestDocs: 0,
    unreadFiles: options.unreadFiles ?? [],
    singleFile: options.singleFile ?? false,
  };
  for (const file of files) {
    const docs = splitDocuments(file.text);
    docs.forEach((docText, index) => {
      let value: YamlValue;
      try {
        value = new YamlReader(yamlLines(docText)).read();
      } catch {
        set.unreadableDocs.push({ file: file.name, index: index + 1 });
        return;
      }
      const doc = asMap(value);
      if (!doc) {
        set.nonManifestDocs += 1;
        return;
      }
      if (asString(doc.kind) === 'List' && Array.isArray(doc.items)) {
        let any = false;
        for (const item of doc.items) {
          const itemDoc = asMap(item);
          const resource = itemDoc
            ? extractResource(itemDoc, file.name)
            : undefined;
          if (resource) {
            set.resources.push(resource);
            any = true;
          }
        }
        if (!any) {
          set.nonManifestDocs += 1;
        }
        return;
      }
      const resource = extractResource(doc, file.name);
      if (resource) {
        set.resources.push(resource);
      } else {
        set.nonManifestDocs += 1;
      }
    });
  }
  return set;
}

// --- Spoken formats -----------------------------------------------------------

function cappedList(
  items: string[],
  cap: number,
  language: K8sLanguage,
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

function resourceLabel(resource: K8sResource, language: K8sLanguage): string {
  const hi = language === 'hi';
  let label = resource.name
    ? `${resource.kind} ${resource.name}`
    : hi
      ? `${resource.kind} (नाम नहीं दिया)`
      : `${resource.kind} (no name set)`;
  if (resource.namespace) {
    label += hi
      ? `, namespace ${resource.namespace} में`
      : ` in namespace ${resource.namespace}`;
  }
  return label;
}

function containerShort(
  container: K8sContainer,
  language: K8sLanguage,
): string {
  const hi = language === 'hi';
  const notes: string[] = [];
  if (container.init) {
    notes.push(hi ? 'init container' : 'init container');
  }
  notes.push(
    container.image
      ? hi
        ? `image ${container.image}`
        : `image ${container.image}`
      : hi
        ? 'image नहीं दी'
        : 'no image set',
  );
  if (container.ports.length) {
    notes.push(
      hi
        ? `ports ${cappedList(container.ports, 4, language)}`
        : `ports ${cappedList(container.ports, 4, language)}`,
    );
  }
  return `${container.name} (${notes.join(', ')})`;
}

function containersClause(
  resource: K8sResource,
  language: K8sLanguage,
): string | undefined {
  if (!resource.containers.length) {
    return undefined;
  }
  const list = resource.containers.map((container) =>
    containerShort(container, language),
  );
  return language === 'hi'
    ? `containers: ${cappedList(list, 5, language)}`
    : `containers: ${cappedList(list, 5, language)}`;
}

/** One spoken sentence per resource, kind-specific essentials. */
function describeResource(
  resource: K8sResource,
  language: K8sLanguage,
): string {
  const hi = language === 'hi';
  const label = resourceLabel(resource, language);
  const parts: string[] = [];
  switch (resource.kind) {
    case 'Deployment':
    case 'StatefulSet':
    case 'ReplicaSet':
      parts.push(
        resource.replicas !== undefined
          ? hi
            ? `${resource.replicas} replicas`
            : `${resource.replicas} ${resource.replicas === '1' ? 'replica' : 'replicas'}`
          : hi
            ? 'replicas नहीं दिए, इसलिए default 1'
            : 'replicas not set, so 1 by default',
      );
      break;
    case 'Service':
      parts.push(
        resource.serviceType
          ? hi
            ? `type ${resource.serviceType}`
            : `type ${resource.serviceType}`
          : hi
            ? 'type नहीं दिया, इसलिए default ClusterIP'
            : 'type not set, so ClusterIP by default',
      );
      if (resource.servicePorts.length) {
        parts.push(
          hi
            ? `ports ${cappedList(resource.servicePorts, 6, language)}`
            : `ports ${cappedList(resource.servicePorts, 6, language)}`,
        );
      }
      if (resource.selector.length) {
        parts.push(
          hi
            ? `selector ${cappedList(resource.selector, 6, language)}`
            : `selector ${cappedList(resource.selector, 6, language)}`,
        );
      }
      break;
    case 'Ingress': {
      if (resource.ingressHosts.length) {
        let pathBudget = 6;
        const hosts = resource.ingressHosts.slice(0, 4).map((entry) => {
          const shown = entry.paths.slice(0, Math.max(pathBudget, 0));
          pathBudget -= shown.length;
          const host = entry.host ?? (hi ? 'सभी hosts' : 'all hosts');
          return shown.length
            ? hi
              ? `${host} (paths ${shown.join(', ')})`
              : `${host} (paths ${shown.join(', ')})`
            : host;
        });
        const totalPaths = resource.ingressHosts.reduce(
          (sum, entry) => sum + entry.paths.length,
          0,
        );
        const shownPaths = Math.min(totalPaths, 6);
        let clause = hi
          ? `hosts: ${hosts.join('; ')}`
          : `hosts: ${hosts.join('; ')}`;
        if (resource.ingressHosts.length > 4) {
          clause += hi
            ? `, और ${resource.ingressHosts.length - 4} और hosts`
            : `, and ${resource.ingressHosts.length - 4} more hosts`;
        }
        if (totalPaths > shownPaths) {
          clause += hi
            ? `, और ${totalPaths - shownPaths} और paths`
            : `, and ${totalPaths - shownPaths} more paths`;
        }
        parts.push(clause);
      }
      break;
    }
    case 'ConfigMap':
      parts.push(
        hi
          ? `${resource.dataKeys.length} keys (${cappedList(resource.dataKeys, 12, language)}); values नहीं पढ़ी जातीं`
          : `${resource.dataKeys.length} ${resource.dataKeys.length === 1 ? 'key' : 'keys'} (${cappedList(resource.dataKeys, 12, language)}); values are not read out`,
      );
      break;
    case 'Secret':
      parts.push(
        hi
          ? `type ${resource.secretType ?? 'Opaque (default)'}; ${resource.dataKeys.length} keys (${cappedList(resource.dataKeys, 12, language)}); values कभी नहीं पढ़ी जातीं`
          : `type ${resource.secretType ?? 'Opaque by default'}; ${resource.dataKeys.length} ${resource.dataKeys.length === 1 ? 'key' : 'keys'} (${cappedList(resource.dataKeys, 12, language)}); values are never read out`,
      );
      break;
    case 'Job':
      if (resource.completions !== undefined) {
        parts.push(
          hi
            ? `completions ${resource.completions}`
            : `completions ${resource.completions}`,
        );
      }
      if (resource.parallelism !== undefined) {
        parts.push(
          hi
            ? `parallelism ${resource.parallelism}`
            : `parallelism ${resource.parallelism}`,
        );
      }
      break;
    case 'CronJob':
      if (resource.schedule) {
        parts.push(
          hi
            ? `schedule "${resource.schedule}"`
            : `schedule "${resource.schedule}"`,
        );
      }
      break;
    case 'PersistentVolumeClaim':
      if (resource.storageRequest) {
        parts.push(
          hi
            ? `${resource.storageRequest} storage माँगा है`
            : `requests ${resource.storageRequest} of storage`,
        );
      }
      if (resource.accessModes.length) {
        parts.push(
          hi
            ? `access modes ${resource.accessModes.join(', ')}`
            : `access modes ${resource.accessModes.join(', ')}`,
        );
      }
      if (resource.storageClass) {
        parts.push(
          hi
            ? `storage class ${resource.storageClass}`
            : `storage class ${resource.storageClass}`,
        );
      }
      break;
    case 'HorizontalPodAutoscaler': {
      const range =
        resource.hpaMin !== undefined || resource.hpaMax !== undefined
          ? hi
            ? `${resource.hpaMin ?? '1 (default)'} से ${resource.hpaMax ?? '?'} replicas तक`
            : `between ${resource.hpaMin ?? '1 by default'} and ${resource.hpaMax ?? '?'} replicas`
          : undefined;
      if (resource.hpaTarget && range) {
        parts.push(
          hi
            ? `${resource.hpaTarget} को ${range} scale करता है`
            : `scales ${resource.hpaTarget} ${range}`,
        );
      } else if (range) {
        parts.push(hi ? `${range} scale करता है` : `scales ${range}`);
      } else if (resource.hpaTarget) {
        parts.push(
          hi
            ? `${resource.hpaTarget} को scale करता है`
            : `scales ${resource.hpaTarget}`,
        );
      }
      break;
    }
    default:
      break;
  }
  const containers = containersClause(resource, language);
  if (containers) {
    parts.push(containers);
  }
  if (!resource.known) {
    parts.push(
      hi
        ? `apiVersion ${resource.apiVersion}; इस kind की detail नहीं पढ़ी जाती`
        : `apiVersion ${resource.apiVersion}; no detail is read for this kind`,
    );
  }
  return parts.length ? `${label}: ${parts.join('; ')}.` : `${label}.`;
}

function setNotes(set: K8sManifestSet, language: K8sLanguage): string[] {
  const hi = language === 'hi';
  const notes: string[] = [];
  if (set.unreadableDocs.length) {
    const named = set.unreadableDocs.map((doc) =>
      hi
        ? `${doc.file} का document ${doc.index}`
        : `document ${doc.index} in ${doc.file}`,
    );
    notes.push(
      hi
        ? `${cappedList(named, 4, language)} पढ़ा नहीं जा सका — YAML ठीक नहीं लगती, बाकी documents पढ़ लिए हैं।`
        : `${cappedList(named, 4, language)} could not be read — the YAML looks malformed; the other documents were still read.`,
    );
  }
  if (set.nonManifestDocs > 0) {
    notes.push(
      hi
        ? `${set.nonManifestDocs} document Kubernetes manifest नहीं हैं (apiVersion और kind नहीं हैं), छोड़ दिए।`
        : `${set.nonManifestDocs} ${set.nonManifestDocs === 1 ? 'document is' : 'documents are'} not a Kubernetes manifest (no apiVersion and kind), skipped.`,
    );
  }
  for (const unread of set.unreadFiles.slice(0, 4)) {
    notes.push(
      unread.reason === 'too-large'
        ? hi
          ? `${unread.name} 1 MB से बड़ी है, नहीं पढ़ी।`
          : `${unread.name} is over 1 MB and was not read.`
        : unread.reason === 'over-cap'
          ? hi
            ? `${unread.name} 20 files की सीमा से बाहर है, नहीं पढ़ी।`
            : `${unread.name} is beyond the 20-file cap and was not read.`
          : hi
            ? `${unread.name} पढ़ी नहीं जा सकी।`
            : `${unread.name} could not be read.`,
    );
  }
  if (set.unreadFiles.length > 4) {
    notes.push(
      hi
        ? `और ${set.unreadFiles.length - 4} files नहीं पढ़ी गईं।`
        : `And ${set.unreadFiles.length - 4} more files were not read.`,
    );
  }
  return notes;
}

function readOnlyNote(language: K8sLanguage): string {
  return language === 'hi'
    ? 'यह सिर्फ़ पढ़ना है: kubectl नहीं चलाया गया और किसी cluster से संपर्क नहीं हुआ।'
    : 'Read-only: kubectl was not run and no cluster was contacted.';
}

function header(set: K8sManifestSet, label: string, language: K8sLanguage): string {
  const hi = language === 'hi';
  if (set.files.length === 0) {
    return hi
      ? `${label} में कोई YAML file पढ़ी नहीं जा सकी।`
      : `No YAML files could be read in ${label}.`;
  }
  if (set.singleFile && set.files.length === 1) {
    return hi
      ? `खुली file ${set.files[0]} एक Kubernetes manifest है: ${set.resources.length} resources। सिर्फ़ खुली file पढ़ी है।`
      : `The open file ${set.files[0]} is a Kubernetes manifest with ${set.resources.length} ${set.resources.length === 1 ? 'resource' : 'resources'}. Only the open file was read.`;
  }
  return hi
    ? `${label} में Kubernetes manifests: ${set.files.length} YAML files पढ़ीं (${cappedList(set.files, 6, language)}), ${set.resources.length} resources मिले।`
    : `Kubernetes manifests in ${label}: ${set.files.length} YAML ${set.files.length === 1 ? 'file' : 'files'} read (${cappedList(set.files, 6, language)}), ${set.resources.length} ${set.resources.length === 1 ? 'resource' : 'resources'} found.`;
}

export function formatExplainK8s(
  set: K8sManifestSet,
  label: string,
  language: K8sLanguage = 'en',
): string {
  const hi = language === 'hi';
  const sentences: string[] = [header(set, label, language)];
  if (set.resources.length === 0) {
    sentences.push(
      hi
        ? 'कोई Kubernetes resource नहीं मिला।'
        : 'No Kubernetes resources were found.',
    );
  }
  const shown = set.resources.slice(0, 10);
  for (const resource of shown) {
    sentences.push(describeResource(resource, language));
  }
  if (set.resources.length > shown.length) {
    sentences.push(
      hi
        ? `और ${set.resources.length - shown.length} resources हैं — "list kubernetes resources" कहकर सबके नाम सुनिए।`
        : `And ${set.resources.length - shown.length} more resources — say "list kubernetes resources" to hear every name.`,
    );
  }
  sentences.push(...setNotes(set, language));
  sentences.push(readOnlyNote(language));
  return sentences.join(' ');
}

export function formatK8sContainers(
  set: K8sManifestSet,
  label: string,
  language: K8sLanguage = 'en',
): string {
  const hi = language === 'hi';
  const withContainers = set.resources.filter(
    (resource) => resource.containers.length > 0,
  );
  const total = withContainers.reduce(
    (sum, resource) => sum + resource.containers.length,
    0,
  );
  if (total === 0) {
    const sentences = [
      hi
        ? `${label} के manifests में कोई container नहीं मिला।`
        : `No containers found in the manifests in ${label}.`,
      ...setNotes(set, language),
      readOnlyNote(language),
    ];
    return sentences.join(' ');
  }
  const sentences: string[] = [
    hi
      ? `${label} के manifests ${total} containers चलाते हैं।`
      : `The manifests in ${label} run ${total} ${total === 1 ? 'container' : 'containers'}.`,
  ];
  let spoken = 0;
  for (const resource of withContainers) {
    if (spoken >= 10) {
      break;
    }
    const details = resource.containers
      .slice(0, Math.min(5, 10 - spoken))
      .map((container) => {
        const parts: string[] = [
          container.image
            ? hi
              ? `image ${container.image}`
              : `image ${container.image}`
            : hi
              ? 'image नहीं दी'
              : 'no image set',
        ];
        if (container.init) {
          parts.push(hi ? 'init container' : 'init container');
        }
        if (container.requests) {
          parts.push(
            hi
              ? `requests ${container.requests}`
              : `requests ${container.requests}`,
          );
        }
        if (container.limits) {
          parts.push(
            hi ? `limits ${container.limits}` : `limits ${container.limits}`,
          );
        }
        if (container.envNames.length) {
          parts.push(
            hi
              ? `env के नाम: ${cappedList(container.envNames, 8, language)} (values नहीं पढ़ी जातीं)`
              : `env names: ${cappedList(container.envNames, 8, language)} (values are not read out)`,
          );
        }
        if (container.envFrom.length) {
          parts.push(
            hi
              ? `env इनसे आता है: ${cappedList(container.envFrom, 4, language)}`
              : `env from ${cappedList(container.envFrom, 4, language)}`,
          );
        }
        return `${container.name} (${parts.join('; ')})`;
      });
    spoken += details.length;
    sentences.push(`${resourceLabel(resource, language)}: ${details.join(', ')}.`);
  }
  if (total > spoken) {
    sentences.push(
      hi ? `और ${total - spoken} containers हैं।` : `And ${total - spoken} more containers.`,
    );
  }
  sentences.push(...setNotes(set, language));
  sentences.push(readOnlyNote(language));
  return sentences.join(' ');
}

export function formatListK8sResources(
  set: K8sManifestSet,
  label: string,
  language: K8sLanguage = 'en',
): string {
  const hi = language === 'hi';
  const sentences: string[] = [];
  if (set.resources.length === 0) {
    sentences.push(
      hi
        ? `${label} में कोई Kubernetes resource नहीं मिला।`
        : `No Kubernetes resources found in ${label}.`,
    );
  } else {
    const names = set.resources.map((resource) =>
      resourceLabel(resource, language),
    );
    sentences.push(
      hi
        ? `${label} में ${set.resources.length} Kubernetes resources हैं: ${cappedList(names, 20, language)}।`
        : `${set.resources.length} Kubernetes ${set.resources.length === 1 ? 'resource' : 'resources'} in ${label}: ${cappedList(names, 20, language)}.`,
    );
  }
  sentences.push(...setNotes(set, language));
  sentences.push(readOnlyNote(language));
  return sentences.join(' ');
}

export function formatNoK8sFiles(
  label: string,
  language: K8sLanguage = 'en',
): string {
  return language === 'hi'
    ? `${label} में कोई .yaml या .yml file नहीं मिली। Manifest के folder की कोई file खोलकर फिर पूछिए।`
    : `No .yaml or .yml files found in ${label}. Open a file in the manifest folder and ask again.`;
}

export function formatK8sNoWorkspace(
  language: K8sLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई workspace या file खुली नहीं है, इसलिए Kubernetes manifests नहीं ढूँढ सकता।'
    : 'No workspace or file is open, so I cannot look for Kubernetes manifests.';
}
