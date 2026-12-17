/**
 * Maven pom.xml reader — pure TypeScript, no VS Code
 * dependency. A focused XML scanner (elements, attributes,
 * text, CDATA, comments, processing instructions, DOCTYPE
 * skipped without expanding entities) builds a small tree,
 * and the reader speaks the pom's shape: coordinates and
 * packaging, the parent (named, never fetched), notable
 * properties, modules, profiles with their activation,
 * repositories by host only, dependencies with
 * dependencyManagement kept separate, and build plugins
 * with pluginManagement kept separate.
 *
 * Read-only by construction: mvn is never run, nothing is
 * downloaded, the parent pom is not fetched, and
 * settings.xml is never read (it can hold credentials).
 * Secret-looking property values (KEY / TOKEN / SECRET /
 * PASSWORD and friends) are never spoken, names only, and
 * repository URLs are spoken as host only, so embedded
 * credentials cannot leak. ${...} placeholders resolve from
 * literal properties defined in this pom (and project.*
 * coordinates); anything else is named, not guessed.
 * Malformed XML is named unreadable with its line rather
 * than half-read silently.
 */

import { isSecretVariableName } from './makefilePure';

export type MavenLanguage = 'en' | 'hi';

export const MAVEN_DEP_CAP = 12;
export const MAVEN_PLUGIN_CAP = 10;
export const MAVEN_MODULE_CAP = 10;
export const MAVEN_PROFILE_CAP = 8;
export const MAVEN_REPO_CAP = 8;
export const MAVEN_PROPERTY_CAP = 10;
export const MAVEN_EXECUTION_CAP = 4;
export const MAVEN_GOAL_CAP = 4;

export interface MavenProperty {
  name: string;
  /** Spoken only when not secret-looking. */
  value?: string;
  hidden: boolean;
}

export interface MavenDependency {
  groupId?: string;
  artifactId?: string;
  /** Version as spoken: resolved, or the placeholder named. */
  version?: string;
  scope?: string;
  optional: boolean;
  type?: string;
}

export interface MavenExecution {
  id?: string;
  phase?: string;
  goals: string[];
}

export interface MavenPlugin {
  groupId?: string;
  artifactId?: string;
  version?: string;
  executions: MavenExecution[];
}

export interface MavenProfile {
  id?: string;
  /** Activation summary, e.g. "active by default", "jdk 17". */
  activation?: string;
}

export interface MavenRepository {
  id?: string;
  /** Host only — never credentials, path or query. */
  host?: string;
  pluginRepository: boolean;
}

export interface MavenInfo {
  groupId?: string;
  artifactId?: string;
  version?: string;
  packaging?: string;
  /** Coordinates inherited from the parent, when not stated. */
  groupIdInherited: boolean;
  versionInherited: boolean;
  parent?: { groupId?: string; artifactId?: string; version?: string };
  properties: MavenProperty[];
  modules: string[];
  profiles: MavenProfile[];
  repositories: MavenRepository[];
  dependencies: MavenDependency[];
  managedDependencies: MavenDependency[];
  plugins: MavenPlugin[];
  managedPlugins: MavenPlugin[];
  /** Dependencies/plugins declared inside profiles (counted). */
  profileDependencies: number;
  profilePlugins: number;
  /** True when the XML did not parse as a pom at all. */
  unreadable: boolean;
  /** 1-based line of the XML problem, when unreadable. */
  errorLine?: number;
  /** Root element when it is not <project>. */
  wrongRoot?: string;
  empty: boolean;
}

export function isPomFileName(name: string): boolean {
  return name.toLowerCase() === 'pom.xml';
}

// --- Focused XML scanner -------------------------------------------

interface XmlNode {
  /** Local name, namespace prefix stripped. */
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  /** Direct text content, entity-decoded, untrimmed. */
  text: string;
  line: number;
}

class XmlError extends Error {
  constructor(
    message: string,
    readonly line: number,
  ) {
    super(message);
  }
}

function decodeEntities(raw: string): string {
  return raw.replace(
    /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,
    (whole, body: string) => {
      switch (body) {
        case 'amp':
          return '&';
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'quot':
          return '"';
        case 'apos':
          return "'";
        default: {
          const code = body.startsWith('#x')
            ? parseInt(body.slice(2), 16)
            : parseInt(body.slice(1), 10);
          return Number.isFinite(code) && code > 0 && code <= 0x10ffff
            ? String.fromCodePoint(code)
            : whole;
        }
      }
    },
  );
  // Unknown entities are left as written; DOCTYPE entities
  // are never expanded (no external entity can be fetched).
}

function localName(name: string): string {
  const colon = name.lastIndexOf(':');
  return colon >= 0 ? name.slice(colon + 1) : name;
}

/** Parse XML into a tree; throws XmlError with a 1-based line. */
function parseXml(text: string): XmlNode {
  let pos = 0;
  let line = 1;
  const stack: XmlNode[] = [];
  let root: XmlNode | undefined;

  const advance = (to: number): void => {
    for (let i = pos; i < to; i++) {
      if (text[i] === '\n') {
        line++;
      }
    }
    pos = to;
  };
  const fail = (message: string, atLine = line): never => {
    throw new XmlError(message, atLine);
  };

  while (pos < text.length) {
    const lt = text.indexOf('<', pos);
    if (lt === -1) {
      const tail = text.slice(pos);
      if (stack.length > 0) {
        stack[stack.length - 1].text += decodeEntities(tail);
      } else if (tail.trim()) {
        fail('text outside the root element');
      }
      advance(text.length);
      break;
    }
    if (lt > pos) {
      const chunk = text.slice(pos, lt);
      if (stack.length > 0) {
        stack[stack.length - 1].text += decodeEntities(chunk);
      } else if (chunk.trim()) {
        fail('text outside the root element');
      }
      advance(lt);
    }
    const tagLine = line;
    if (text.startsWith('<!--', pos)) {
      const end = text.indexOf('-->', pos + 4);
      if (end === -1) {
        fail('unterminated comment', tagLine);
      }
      advance(end + 3);
      continue;
    }
    if (text.startsWith('<![CDATA[', pos)) {
      const end = text.indexOf(']]>', pos + 9);
      if (end === -1) {
        fail('unterminated CDATA section', tagLine);
      }
      if (stack.length === 0) {
        fail('CDATA outside the root element', tagLine);
      }
      stack[stack.length - 1].text += text.slice(pos + 9, end);
      advance(end + 3);
      continue;
    }
    if (text.startsWith('<?', pos)) {
      const end = text.indexOf('?>', pos + 2);
      if (end === -1) {
        fail('unterminated processing instruction', tagLine);
      }
      advance(end + 2);
      continue;
    }
    if (text.startsWith('<!', pos)) {
      // DOCTYPE and friends: skip, honouring an internal
      // subset in brackets; entities are never expanded.
      let i = pos + 2;
      let depth = 0;
      while (i < text.length) {
        if (text[i] === '[') {
          depth++;
        } else if (text[i] === ']') {
          depth--;
        } else if (text[i] === '>' && depth <= 0) {
          break;
        }
        i++;
      }
      if (i >= text.length) {
        fail('unterminated declaration', tagLine);
      }
      advance(i + 1);
      continue;
    }
    if (text.startsWith('</', pos)) {
      const end = text.indexOf('>', pos + 2);
      if (end === -1) {
        fail('unterminated closing tag', tagLine);
      }
      const name = text.slice(pos + 2, end).trim();
      const open = stack.pop();
      if (!open) {
        throw new XmlError(
          `closing tag ${name} with nothing open`,
          tagLine,
        );
      }
      if (open.name !== localName(name)) {
        fail(
          `closing tag ${name} does not match open tag ${open.name}`,
          tagLine,
        );
      }
      advance(end + 1);
      continue;
    }
    // Opening or self-closing tag.
    let i = pos + 1;
    while (i < text.length && !/[\s/>]/.test(text[i])) {
      i++;
    }
    const rawName = text.slice(pos + 1, i);
    if (!rawName) {
      fail('tag with no name', tagLine);
    }
    const node: XmlNode = {
      name: localName(rawName),
      attrs: {},
      children: [],
      text: '',
      line: tagLine,
    };
    let selfClosing = false;
    for (;;) {
      while (i < text.length && /\s/.test(text[i])) {
        i++;
      }
      if (i >= text.length) {
        fail(`unterminated tag ${rawName}`, tagLine);
      }
      if (text.startsWith('/>', i)) {
        selfClosing = true;
        i += 2;
        break;
      }
      if (text[i] === '>') {
        i++;
        break;
      }
      const attrStart = i;
      while (i < text.length && !/[\s=/>]/.test(text[i])) {
        i++;
      }
      const attrName = text.slice(attrStart, i);
      while (i < text.length && /\s/.test(text[i])) {
        i++;
      }
      let attrValue = '';
      if (text[i] === '=') {
        i++;
        while (i < text.length && /\s/.test(text[i])) {
          i++;
        }
        const quote = text[i];
        if (quote !== '"' && quote !== "'") {
          fail(`attribute ${attrName} has no quoted value`, tagLine);
        }
        const valueEnd = text.indexOf(quote, i + 1);
        if (valueEnd === -1) {
          fail(`unterminated attribute ${attrName}`, tagLine);
        }
        attrValue = decodeEntities(text.slice(i + 1, valueEnd));
        i = valueEnd + 1;
      }
      if (attrName) {
        node.attrs[localName(attrName)] = attrValue;
      }
    }
    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    } else if (root) {
      fail('more than one root element', tagLine);
    } else {
      root = node;
    }
    if (!selfClosing) {
      stack.push(node);
    }
    advance(i);
  }
  if (stack.length > 0) {
    const open = stack[stack.length - 1];
    fail(`tag ${open.name} is never closed`, open.line);
  }
  if (!root) {
    throw new XmlError('no root element', 1);
  }
  return root;
}

// --- Pom reading ----------------------------------------------------

function child(node: XmlNode | undefined, name: string): XmlNode | undefined {
  return node?.children.find((entry) => entry.name === name);
}

function children(node: XmlNode | undefined, name: string): XmlNode[] {
  return node?.children.filter((entry) => entry.name === name) ?? [];
}

/** Trimmed direct text of a child element, when present. */
function childText(
  node: XmlNode | undefined,
  name: string,
): string | undefined {
  const found = child(node, name);
  const value = found?.text.trim();
  return value ? value : undefined;
}

function propertyHidden(name: string): boolean {
  return isSecretVariableName(name);
}

/**
 * Host only from a URL: scheme, credentials, port, path and
 * query are all dropped, so a repository URL with embedded
 * credentials can never leak them.
 */
export function repositoryHost(url: string): string | undefined {
  const trimmed = url.trim();
  const scheme = trimmed.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//);
  const rest = scheme ? trimmed.slice(scheme[0].length) : trimmed;
  const authority = rest.split(/[/?#]/)[0] ?? '';
  const hostPort = authority.slice(authority.lastIndexOf('@') + 1);
  const host = hostPort.split(':')[0]?.trim().toLowerCase();
  return host && /^[a-z0-9.-]+$/.test(host) ? host : undefined;
}

/** A property value safe to speak: URLs reduce to host only. */
function spokenPropertyValue(value: string): string {
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value.trim())) {
    const host = repositoryHost(value);
    return host ? `a URL at host ${host}` : 'a URL';
  }
  return value;
}

interface Resolver {
  /** Resolve ${...} placeholders; name what cannot resolve. */
  resolve(raw: string | undefined): string | undefined;
}

function makeResolver(
  properties: Map<string, string>,
  coordinates: Record<string, string | undefined>,
): Resolver {
  const resolveOne = (name: string, depth: number): string | undefined => {
    if (depth > 5 || propertyHidden(name)) {
      return undefined;
    }
    if (name in coordinates) {
      const value = coordinates[name];
      return value ? resolveValue(value, depth + 1) : undefined;
    }
    const literal = properties.get(name);
    return literal !== undefined
      ? resolveValue(literal, depth + 1)
      : undefined;
  };
  const resolveValue = (raw: string, depth: number): string =>
    raw.replace(/\$\{([^}]+)\}/g, (whole, name: string) => {
      const resolved = resolveOne(name.trim(), depth);
      return resolved ?? whole;
    });
  return {
    resolve(raw) {
      if (raw === undefined) {
        return undefined;
      }
      return resolveValue(raw, 0);
    },
  };
}

/** True when a spoken value still carries a ${...} placeholder. */
function hasPlaceholder(value: string | undefined): boolean {
  return !!value && value.includes('${');
}

function readDependency(
  node: XmlNode,
  resolver: Resolver,
): MavenDependency {
  const type = childText(node, 'type');
  return {
    groupId: resolver.resolve(childText(node, 'groupId')),
    artifactId: resolver.resolve(childText(node, 'artifactId')),
    version: resolver.resolve(childText(node, 'version')),
    scope: childText(node, 'scope'),
    optional: childText(node, 'optional')?.toLowerCase() === 'true',
    type: type && type !== 'jar' ? type : undefined,
  };
}

function readPlugin(node: XmlNode, resolver: Resolver): MavenPlugin {
  const executions = children(child(node, 'executions'), 'execution').map(
    (execution) => ({
      id: childText(execution, 'id'),
      phase: childText(execution, 'phase'),
      goals: children(child(execution, 'goals'), 'goal')
        .map((goal) => goal.text.trim())
        .filter(Boolean),
    }),
  );
  return {
    groupId: resolver.resolve(childText(node, 'groupId')),
    artifactId: resolver.resolve(childText(node, 'artifactId')),
    version: resolver.resolve(childText(node, 'version')),
    executions,
  };
}

function readActivation(profile: XmlNode): string | undefined {
  const activation = child(profile, 'activation');
  if (!activation) {
    return undefined;
  }
  const parts: string[] = [];
  if (childText(activation, 'activeByDefault')?.toLowerCase() === 'true') {
    parts.push('active by default');
  }
  const jdk = childText(activation, 'jdk');
  if (jdk) {
    parts.push(`jdk ${jdk}`);
  }
  const os = child(activation, 'os');
  const osName = childText(os, 'family') ?? childText(os, 'name');
  if (osName) {
    parts.push(`os ${osName}`);
  }
  const property = child(activation, 'property');
  const propertyName = childText(property, 'name');
  if (propertyName && !propertyHidden(propertyName)) {
    const propertyValue = childText(property, 'value');
    parts.push(
      propertyValue
        ? `property ${propertyName} is ${propertyValue}`
        : `property ${propertyName} is set`,
    );
  } else if (propertyName) {
    parts.push('a property is set');
  }
  const file = child(activation, 'file');
  if (childText(file, 'exists')) {
    parts.push('a file exists');
  } else if (childText(file, 'missing')) {
    parts.push('a file is missing');
  }
  return parts.length > 0 ? parts.join(', ') : 'stated in the pom';
}

/** Parse a pom.xml into the spoken shape. Never throws. */
export function parsePom(text: string): MavenInfo {
  const info: MavenInfo = {
    groupIdInherited: false,
    versionInherited: false,
    properties: [],
    modules: [],
    profiles: [],
    repositories: [],
    dependencies: [],
    managedDependencies: [],
    plugins: [],
    managedPlugins: [],
    profileDependencies: 0,
    profilePlugins: 0,
    unreadable: false,
    empty: !text.trim(),
  };
  if (info.empty) {
    info.unreadable = true;
    return info;
  }
  let root: XmlNode;
  try {
    root = parseXml(text);
  } catch (error) {
    info.unreadable = true;
    info.errorLine = error instanceof XmlError ? error.line : undefined;
    return info;
  }
  if (root.name !== 'project') {
    info.unreadable = true;
    info.wrongRoot = root.name;
    return info;
  }

  const parentNode = child(root, 'parent');
  if (parentNode) {
    info.parent = {
      groupId: childText(parentNode, 'groupId'),
      artifactId: childText(parentNode, 'artifactId'),
      version: childText(parentNode, 'version'),
    };
  }

  const propertyValues = new Map<string, string>();
  for (const entry of child(root, 'properties')?.children ?? []) {
    const value = entry.text.trim();
    propertyValues.set(entry.name, value);
    const hidden = propertyHidden(entry.name);
    info.properties.push({
      name: entry.name,
      value: hidden ? undefined : spokenPropertyValue(value),
      hidden,
    });
  }

  const rawGroupId = childText(root, 'groupId');
  const rawVersion = childText(root, 'version');
  info.groupIdInherited = !rawGroupId && !!info.parent?.groupId;
  info.versionInherited = !rawVersion && !!info.parent?.version;
  const resolver = makeResolver(propertyValues, {
    'project.groupId': rawGroupId ?? info.parent?.groupId,
    'pom.groupId': rawGroupId ?? info.parent?.groupId,
    'project.artifactId': childText(root, 'artifactId'),
    'pom.artifactId': childText(root, 'artifactId'),
    'project.version': rawVersion ?? info.parent?.version,
    'pom.version': rawVersion ?? info.parent?.version,
    'project.parent.groupId': info.parent?.groupId,
    'project.parent.artifactId': info.parent?.artifactId,
    'project.parent.version': info.parent?.version,
  });
  info.groupId = resolver.resolve(rawGroupId ?? info.parent?.groupId);
  info.artifactId = resolver.resolve(childText(root, 'artifactId'));
  info.version = resolver.resolve(rawVersion ?? info.parent?.version);
  info.packaging = childText(root, 'packaging') ?? 'jar';

  info.modules = children(child(root, 'modules'), 'module')
    .map((module) => module.text.trim())
    .filter(Boolean);

  for (const profile of children(child(root, 'profiles'), 'profile')) {
    info.profiles.push({
      id: childText(profile, 'id'),
      activation: readActivation(profile),
    });
    info.profileDependencies += children(
      child(profile, 'dependencies'),
      'dependency',
    ).length;
    info.profilePlugins += children(
      child(child(profile, 'build'), 'plugins'),
      'plugin',
    ).length;
  }

  const readRepositories = (
    container: XmlNode | undefined,
    pluginRepository: boolean,
  ): void => {
    for (const repo of children(container, 'repository')) {
      const url = resolver.resolve(childText(repo, 'url'));
      info.repositories.push({
        id: childText(repo, 'id'),
        host: url && !hasPlaceholder(url) ? repositoryHost(url) : undefined,
        pluginRepository,
      });
    }
    for (const repo of children(container, 'pluginRepository')) {
      const url = resolver.resolve(childText(repo, 'url'));
      info.repositories.push({
        id: childText(repo, 'id'),
        host: url && !hasPlaceholder(url) ? repositoryHost(url) : undefined,
        pluginRepository: true,
      });
    }
  };
  readRepositories(child(root, 'repositories'), false);
  readRepositories(child(root, 'pluginRepositories'), true);

  info.dependencies = children(child(root, 'dependencies'), 'dependency').map(
    (node) => readDependency(node, resolver),
  );
  info.managedDependencies = children(
    child(child(root, 'dependencyManagement'), 'dependencies'),
    'dependency',
  ).map((node) => readDependency(node, resolver));

  const build = child(root, 'build');
  info.plugins = children(child(build, 'plugins'), 'plugin').map((node) =>
    readPlugin(node, resolver),
  );
  info.managedPlugins = children(
    child(child(build, 'pluginManagement'), 'plugins'),
    'plugin',
  ).map((node) => readPlugin(node, resolver));

  return info;
}

// --- Speaking -------------------------------------------------------

function capped(
  items: string[],
  cap: number,
  language: MavenLanguage,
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
  'I did not run mvn or download anything; this is read-only, ' +
  'and settings.xml was not read.';
const READ_ONLY_HI =
  'मैंने mvn नहीं चलाया और कुछ download नहीं किया; यह सिर्फ़ ' +
  'पढ़ना है, और settings.xml नहीं पढ़ा गया।';

function unreadableSentence(
  info: MavenInfo,
  language: MavenLanguage,
  fileName: string,
): string {
  if (info.wrongRoot) {
    return language === 'hi'
      ? `${fileName} Maven pom नहीं है; उसका root element ${info.wrongRoot} है, project नहीं। ${READ_ONLY_HI}`
      : `${fileName} is not a Maven pom; its root element is ${info.wrongRoot}, not project. ${READ_ONLY_EN}`;
  }
  if (info.empty) {
    return language === 'hi'
      ? `${fileName} खाली है, इसलिए पढ़ा नहीं जा सका। ${READ_ONLY_HI}`
      : `${fileName} is empty, so it is unreadable. ${READ_ONLY_EN}`;
  }
  const where = info.errorLine
    ? language === 'hi'
      ? ` line ${info.errorLine} के पास`
      : ` near line ${info.errorLine}`
    : '';
  return language === 'hi'
    ? `${fileName} पढ़ा नहीं जा सका; XML malformed है${where}। ${READ_ONLY_HI}`
    : `${fileName} is unreadable; the XML is malformed${where}. ${READ_ONLY_EN}`;
}

const NOTABLE_PROPERTIES = [
  'java.version',
  'maven.compiler.source',
  'maven.compiler.target',
  'maven.compiler.release',
  'kotlin.version',
  'project.build.sourceEncoding',
  'spring-boot.version',
];

function propertySentences(
  info: MavenInfo,
  language: MavenLanguage,
): string[] {
  if (info.properties.length === 0) {
    return [];
  }
  const sentences: string[] = [];
  const notable = info.properties.filter((property) =>
    NOTABLE_PROPERTIES.includes(property.name),
  );
  const rest = info.properties.filter(
    (property) => !NOTABLE_PROPERTIES.includes(property.name),
  );
  if (notable.length > 0) {
    const list = notable
      .map((property) =>
        property.hidden
          ? language === 'hi'
            ? `${property.name} (value छिपा है)`
            : `${property.name} (value hidden)`
          : `${property.name} = ${property.value}`,
      )
      .join(', ');
    sentences.push(
      language === 'hi'
        ? `ख़ास properties: ${list}।`
        : `Notable properties: ${list}.`,
    );
  }
  if (rest.length > 0) {
    const list = capped(
      rest.map((property) =>
        property.hidden
          ? language === 'hi'
            ? `${property.name} (value छिपा है)`
            : `${property.name} (value hidden)`
          : property.name,
      ),
      MAVEN_PROPERTY_CAP,
      language,
    );
    sentences.push(
      language === 'hi'
        ? `इसके अलावा ${rest.length} properties हैं: ${list}।`
        : `It also defines ${rest.length} other ${rest.length === 1 ? 'property' : 'properties'}: ${list}.`,
    );
  }
  return sentences;
}

function coordinateSpoken(
  info: MavenInfo,
  language: MavenLanguage,
): string {
  const parts: string[] = [];
  if (info.groupId) {
    parts.push(
      language === 'hi'
        ? `groupId ${info.groupId}${info.groupIdInherited ? ' (parent से inherited)' : ''}`
        : `groupId ${info.groupId}${info.groupIdInherited ? ' (inherited from the parent)' : ''}`,
    );
  }
  if (info.artifactId) {
    parts.push(`artifactId ${info.artifactId}`);
  }
  if (info.version) {
    parts.push(
      language === 'hi'
        ? `version ${info.version}${info.versionInherited ? ' (parent से inherited)' : ''}`
        : `version ${info.version}${info.versionInherited ? ' (inherited from the parent)' : ''}`,
    );
  }
  if (info.packaging) {
    parts.push(`packaging ${info.packaging}`);
  }
  return parts.join(', ');
}

export function formatMavenExplain(
  text: string,
  language: MavenLanguage = 'en',
  fileName = 'pom.xml',
): string {
  const info = parsePom(text);
  if (info.unreadable) {
    return unreadableSentence(info, language, fileName);
  }
  const sentences: string[] = [];
  const coordinates = coordinateSpoken(info, language);
  sentences.push(
    language === 'hi'
      ? `यह ${fileName} है, एक Maven project${coordinates ? `: ${coordinates}` : ''}।`
      : `This is ${fileName}, a Maven project${coordinates ? `: ${coordinates}` : ''}.`,
  );
  sentences.push(language === 'hi' ? READ_ONLY_HI : READ_ONLY_EN);
  if (info.parent) {
    const parent = [
      info.parent.groupId,
      info.parent.artifactId,
      info.parent.version,
    ]
      .filter(Boolean)
      .join(':');
    sentences.push(
      language === 'hi'
        ? `इसका parent ${parent} है; parent pom fetch नहीं किया गया।`
        : `Its parent is ${parent}; the parent pom was not fetched.`,
    );
  }
  sentences.push(...propertySentences(info, language));
  if (info.modules.length > 0) {
    sentences.push(
      language === 'hi'
        ? `इसमें ${info.modules.length} modules हैं: ${capped(info.modules, MAVEN_MODULE_CAP, language)}।`
        : `It has ${info.modules.length} ${info.modules.length === 1 ? 'module' : 'modules'}: ${capped(info.modules, MAVEN_MODULE_CAP, language)}.`,
    );
  }
  if (info.profiles.length > 0) {
    const list = capped(
      info.profiles.map((profile) => {
        const name = profile.id ?? 'unnamed profile';
        return profile.activation
          ? `${name} (${profile.activation})`
          : name;
      }),
      MAVEN_PROFILE_CAP,
      language,
    );
    sentences.push(
      language === 'hi'
        ? `${info.profiles.length} profiles हैं: ${list}।`
        : `It defines ${info.profiles.length} ${info.profiles.length === 1 ? 'profile' : 'profiles'}: ${list}.`,
    );
  }
  if (info.repositories.length > 0) {
    const list = capped(
      info.repositories.map((repo) => {
        const name = repo.id ?? 'unnamed repository';
        const kind = repo.pluginRepository ? 'plugin repository ' : '';
        return repo.host
          ? `${kind}${name} at host ${repo.host}`
          : `${kind}${name} (host not stated plainly)`;
      }),
      MAVEN_REPO_CAP,
      language,
    );
    sentences.push(
      language === 'hi'
        ? `Repositories (सिर्फ़ host): ${list}।`
        : `Repositories (host only): ${list}.`,
    );
  }
  sentences.push(
    language === 'hi'
      ? `${info.dependencies.length} dependencies और ${info.plugins.length} build plugins हैं; अलग से पूछने पर सूची मिलेगी।`
      : `It declares ${info.dependencies.length} ${info.dependencies.length === 1 ? 'dependency' : 'dependencies'} and ${info.plugins.length} build ${info.plugins.length === 1 ? 'plugin' : 'plugins'}; ask separately for either list.`,
  );
  return sentences.join(' ');
}

function dependencySpoken(
  dep: MavenDependency,
  language: MavenLanguage,
): string {
  const coordinate = [dep.groupId, dep.artifactId].filter(Boolean).join(':');
  const parts = [coordinate || 'unnamed dependency'];
  if (dep.version) {
    parts.push(
      hasPlaceholder(dep.version)
        ? language === 'hi'
          ? `version ${dep.version} (यहाँ resolve नहीं हुआ)`
          : `version ${dep.version} (not resolved here)`
        : `version ${dep.version}`,
    );
  } else {
    parts.push(
      language === 'hi'
        ? 'version यहाँ नहीं दिया (parent या dependencyManagement से आ सकता है)'
        : 'no version here (it may come from the parent or dependencyManagement)',
    );
  }
  if (dep.scope && dep.scope !== 'compile') {
    parts.push(`scope ${dep.scope}`);
  }
  if (dep.type) {
    parts.push(`type ${dep.type}`);
  }
  if (dep.optional) {
    parts.push('optional');
  }
  return parts.join(', ');
}

export function formatMavenDependencies(
  text: string,
  language: MavenLanguage = 'en',
  fileName = 'pom.xml',
): string {
  const info = parsePom(text);
  if (info.unreadable) {
    return unreadableSentence(info, language, fileName);
  }
  const sentences: string[] = [];
  if (info.dependencies.length === 0) {
    sentences.push(
      language === 'hi'
        ? `${fileName} में कोई dependency नहीं दी गई।`
        : `${fileName} declares no dependencies.`,
    );
  } else {
    const list = capped(
      info.dependencies.map((dep) => dependencySpoken(dep, language)),
      MAVEN_DEP_CAP,
      language,
    );
    sentences.push(
      language === 'hi'
        ? `${fileName} से Maven dependencies (${info.dependencies.length}): ${list}।`
        : `Maven dependencies from ${fileName} (${info.dependencies.length}): ${list}.`,
    );
  }
  if (info.managedDependencies.length > 0) {
    const list = capped(
      info.managedDependencies.map((dep) => dependencySpoken(dep, language)),
      MAVEN_DEP_CAP,
      language,
    );
    sentences.push(
      language === 'hi'
        ? `dependencyManagement में अलग से ${info.managedDependencies.length} versions pinned हैं (ये अपने आप dependency नहीं जोड़ते): ${list}।`
        : `Separately, dependencyManagement pins ${info.managedDependencies.length} ${info.managedDependencies.length === 1 ? 'version' : 'versions'} (these do not add dependencies by themselves): ${list}.`,
    );
  }
  if (info.profileDependencies > 0) {
    sentences.push(
      language === 'hi'
        ? `Profiles के अंदर ${info.profileDependencies} और dependencies हैं, जो यहाँ नहीं गिनाई गईं।`
        : `Profiles declare ${info.profileDependencies} more ${info.profileDependencies === 1 ? 'dependency' : 'dependencies'}, not listed here.`,
    );
  }
  sentences.push(language === 'hi' ? READ_ONLY_HI : READ_ONLY_EN);
  return sentences.join(' ');
}

function pluginSpoken(plugin: MavenPlugin, language: MavenLanguage): string {
  const coordinate = [plugin.groupId, plugin.artifactId]
    .filter(Boolean)
    .join(':');
  const parts = [coordinate || 'unnamed plugin'];
  if (plugin.version) {
    parts.push(
      hasPlaceholder(plugin.version)
        ? language === 'hi'
          ? `version ${plugin.version} (यहाँ resolve नहीं हुआ)`
          : `version ${plugin.version} (not resolved here)`
        : `version ${plugin.version}`,
    );
  }
  if (plugin.executions.length > 0) {
    const list = capped(
      plugin.executions.map((execution) => {
        const goals = capped(execution.goals, MAVEN_GOAL_CAP, language);
        const phase = execution.phase
          ? language === 'hi'
            ? `phase ${execution.phase} पर`
            : `at phase ${execution.phase}`
          : language === 'hi'
            ? 'default phase पर'
            : 'at its default phase';
        return goals ? `${goals} ${phase}` : phase;
      }),
      MAVEN_EXECUTION_CAP,
      language,
    );
    parts.push(
      language === 'hi' ? `executions: ${list}` : `executions: ${list}`,
    );
  }
  return parts.join(', ');
}

export function formatMavenPlugins(
  text: string,
  language: MavenLanguage = 'en',
  fileName = 'pom.xml',
): string {
  const info = parsePom(text);
  if (info.unreadable) {
    return unreadableSentence(info, language, fileName);
  }
  const sentences: string[] = [];
  if (info.plugins.length === 0) {
    sentences.push(
      language === 'hi'
        ? `${fileName} में कोई build plugin नहीं दिया गया; Maven के default lifecycle plugins यहाँ नहीं गिनाए गए।`
        : `${fileName} declares no build plugins; Maven's default lifecycle plugins are not listed here.`,
    );
  } else {
    const list = capped(
      info.plugins.map((plugin) => pluginSpoken(plugin, language)),
      MAVEN_PLUGIN_CAP,
      language,
    );
    sentences.push(
      language === 'hi'
        ? `${fileName} के build plugins (${info.plugins.length}): ${list}।`
        : `Build plugins from ${fileName} (${info.plugins.length}): ${list}.`,
    );
  }
  if (info.managedPlugins.length > 0) {
    const list = capped(
      info.managedPlugins.map((plugin) => pluginSpoken(plugin, language)),
      MAVEN_PLUGIN_CAP,
      language,
    );
    sentences.push(
      language === 'hi'
        ? `pluginManagement में अलग से ${info.managedPlugins.length} plugins के versions pinned हैं: ${list}।`
        : `Separately, pluginManagement pins versions for ${info.managedPlugins.length} ${info.managedPlugins.length === 1 ? 'plugin' : 'plugins'}: ${list}.`,
    );
  }
  if (info.profilePlugins > 0) {
    sentences.push(
      language === 'hi'
        ? `Profiles के अंदर ${info.profilePlugins} और plugins हैं, जो यहाँ नहीं गिनाए गए।`
        : `Profiles declare ${info.profilePlugins} more ${info.profilePlugins === 1 ? 'plugin' : 'plugins'}, not listed here.`,
    );
  }
  sentences.push(language === 'hi' ? READ_ONLY_HI : READ_ONLY_EN);
  return sentences.join(' ');
}

export function formatMavenNoFile(
  openName: string | undefined,
  language: MavenLanguage = 'en',
): string {
  if (language === 'hi') {
    return openName
      ? `मुझे कोई pom.xml नहीं मिला; खुली फाइल ${openName} है, और उसके पास से workspace root तक कोई नहीं था। मैंने mvn नहीं चलाया और settings.xml नहीं पढ़ा।`
      : 'मुझे workspace में कोई pom.xml नहीं मिला। मैंने mvn नहीं चलाया और settings.xml नहीं पढ़ा।';
  }
  return openName
    ? `I found no pom.xml; the open file is ${openName}, and there was none beside it up to the workspace root. I did not run mvn, and settings.xml was not read.`
    : 'I found no pom.xml in the workspace. I did not run mvn, and settings.xml was not read.';
}

export function formatMavenTooLarge(
  fileName: string,
  language: MavenLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा। मैंने mvn नहीं चलाया।`
    : `${fileName} is over one megabyte, so I did not read it. I did not run mvn.`;
}
