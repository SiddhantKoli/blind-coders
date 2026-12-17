/**
 * Conan + vcpkg manifest reader — pure TypeScript, no VS Code
 * dependency. Parses conanfile.txt (INI sections),
 * conanfile.py (recipe attributes scanned statically — the
 * Python is never evaluated and methods are not read),
 * vcpkg.json and vcpkg-configuration.json, and speaks their
 * shape: package name and version, requirements with
 * versions, build/tool requirements kept separate,
 * generators, options with defaults, settings axes, vcpkg
 * dependency features and platforms, overrides, and
 * registry hosts only.
 *
 * Read-only by construction: conan and vcpkg are never run
 * and nothing is downloaded. A builtin-baseline is named as
 * pinned, never read out in full. Secret-looking option
 * values (KEY / TOKEN / SECRET / PASSWORD and friends) are
 * never spoken, names only. Malformed files are named
 * unreadable rather than half-read silently.
 */

import { isSecretVariableName } from './makefilePure';

export type ConanLanguage = 'en' | 'hi';

export const CONAN_DEP_CAP = 12;
export const CONAN_OPTION_CAP = 12;

export interface ConanDep {
  /** Reference as written, e.g. "fmt/10.2.1". */
  raw: string;
  name: string;
  version?: string;
}

export interface ConanOption {
  /** e.g. "fmt:shared" (txt) or "shared" (recipe). */
  key: string;
  /** Default / set value, spoken only when not secret-looking. */
  value?: string;
  /** Allowed choices from a recipe options dict, when stated. */
  choices?: string[];
  hidden: boolean;
}

export interface ConanInfo {
  kind: 'txt' | 'py';
  /** Recipe package name/version (conanfile.py only). */
  packageName?: string;
  packageVersion?: string;
  requires: ConanDep[];
  buildRequires: ConanDep[];
  toolRequires: ConanDep[];
  generators: string[];
  options: ConanOption[];
  /** Settings axes (recipe), e.g. os, compiler, build_type, arch. */
  settings: string[];
  /** [layout] entries (txt). */
  layout: string[];
  /** Section names present but not deep-read (txt). */
  otherSections: string[];
  /** 1-based line numbers that did not parse cleanly. */
  malformed: number[];
  empty: boolean;
}

export interface VcpkgDep {
  name: string;
  features: string[];
  platform?: string;
  host: boolean;
  defaultFeaturesOff: boolean;
  versionAtLeast?: string;
}

export interface VcpkgInfo {
  packageName?: string;
  packageVersion?: string;
  dependencies: VcpkgDep[];
  overrides: { name: string; version?: string }[];
  /** Top-level default-features list, when stated. */
  defaultFeatures?: string[];
  /** Feature names this manifest defines. */
  definedFeatures: string[];
  /** A builtin-baseline is pinned (value never spoken). */
  baselinePinned: boolean;
  /** True when the JSON did not parse as an object at all. */
  unreadable: boolean;
  empty: boolean;
}

export interface VcpkgRegistry {
  kind: string;
  /** Host only — never credentials, path or query. */
  host?: string;
  isDefault: boolean;
  packages: string[];
}

export interface VcpkgConfigInfo {
  registries: VcpkgRegistry[];
  unreadable: boolean;
  empty: boolean;
}

export function isConanFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return lower === 'conanfile.txt' || lower === 'conanfile.py';
}

export function isVcpkgFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return lower === 'vcpkg.json' || lower === 'vcpkg-configuration.json';
}

/** "fmt/10.2.1@user/channel" -> name fmt, version 10.2.1. */
export function parseConanRef(raw: string): ConanDep {
  const trimmed = raw.trim();
  // A version range (boost/[>=1.80 <2.0]) contains a space;
  // keep it whole up to the closing bracket.
  const bracketEnd = trimmed.indexOf(']');
  const ref =
    trimmed.includes('/[') && bracketEnd > 0
      ? trimmed.slice(0, bracketEnd + 1)
      : (trimmed.split(/\s+/)[0] ?? '');
  const slash = ref.indexOf('/');
  if (slash <= 0) {
    return { raw: ref, name: ref };
  }
  const name = ref.slice(0, slash);
  let version = ref.slice(slash + 1);
  const at = version.indexOf('@');
  if (at >= 0) {
    version = version.slice(0, at);
  }
  const hash = version.indexOf('#');
  if (hash >= 0) {
    version = version.slice(0, hash);
  }
  return { raw: ref, name, version: version || undefined };
}

function optionHidden(key: string): boolean {
  // "fmt:api_key" / "pkg/*:token" — judge the option name
  // itself, after the last ':' or '/'.
  const tail = key.split(/[:/]/).at(-1) ?? key;
  return isSecretVariableName(tail) || isSecretVariableName(key);
}

/** Parse a conanfile.txt: INI sections, one entry per line. */
export function parseConanTxt(text: string): ConanInfo {
  const info: ConanInfo = {
    kind: 'txt',
    requires: [],
    buildRequires: [],
    toolRequires: [],
    generators: [],
    options: [],
    settings: [],
    layout: [],
    otherSections: [],
    malformed: [],
    empty: text.trim() === '',
  };
  let section = '';
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const lineNo = index + 1;
    const line = (lines[index] ?? '').trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) {
      continue;
    }
    if (line.startsWith('[')) {
      const header = /^\[([a-zA-Z_][a-zA-Z0-9_-]*)\]\s*(?:#.*)?$/.exec(line);
      if (!header) {
        // A version range like [>=1.0] only appears inside a
        // requires entry, never at line start, so a bracket
        // line that is not a section header is malformed.
        info.malformed.push(lineNo);
        section = '';
        continue;
      }
      section = (header[1] ?? '').toLowerCase();
      if (
        ![
          'requires',
          'build_requires',
          'tool_requires',
          'generators',
          'options',
          'layout',
        ].includes(section) &&
        !info.otherSections.includes(section)
      ) {
        info.otherSections.push(section);
      }
      continue;
    }
    if (!section) {
      info.malformed.push(lineNo);
      continue;
    }
    // Trailing comment, unless it is part of a version range.
    const entry = line.replace(/\s+#.*$/, '').trim();
    switch (section) {
      case 'requires':
        info.requires.push(parseConanRef(entry));
        break;
      case 'build_requires':
        info.buildRequires.push(parseConanRef(entry));
        break;
      case 'tool_requires':
        info.toolRequires.push(parseConanRef(entry));
        break;
      case 'generators':
        info.generators.push(entry.split(/\s+/)[0] ?? entry);
        break;
      case 'options': {
        const eq = entry.indexOf('=');
        if (eq <= 0) {
          info.malformed.push(lineNo);
          break;
        }
        const key = entry.slice(0, eq).trim();
        info.options.push({
          key,
          value: entry.slice(eq + 1).trim(),
          hidden: optionHidden(key),
        });
        break;
      }
      case 'layout':
        info.layout.push(entry);
        break;
      default:
        break;
    }
  }
  return info;
}

/** Quoted strings in a Python value fragment, in order. */
function pythonStrings(fragment: string): string[] {
  const out: string[] = [];
  const pattern = /"([^"\n]*)"|'([^'\n]*)'/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(fragment)) !== null) {
    out.push(match[1] ?? match[2] ?? '');
  }
  return out;
}

/**
 * Collect a Python assignment value starting just after '=',
 * across lines while brackets are unbalanced. Strings are
 * respected so brackets inside them do not count.
 */
function pythonValue(
  text: string,
  start: number,
): { value: string; balanced: boolean } {
  let depth = 0;
  let quote = '';
  for (let i = start; i < text.length; i++) {
    const ch = text[i] ?? '';
    if (quote) {
      if (ch === '\\') {
        i += 1;
      } else if (ch === quote || ch === '\n') {
        quote = '';
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(' || ch === '[' || ch === '{') {
      depth += 1;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      depth -= 1;
      if (depth < 0) {
        return { value: text.slice(start, i), balanced: false };
      }
    } else if (ch === '\n' && depth === 0) {
      return { value: text.slice(start, i), balanced: true };
    } else if (ch === '#' && depth === 0) {
      const eol = text.indexOf('\n', i);
      return {
        value: text.slice(start, eol === -1 ? text.length : eol),
        balanced: true,
      };
    }
  }
  return { value: text.slice(start), balanced: depth === 0 && !quote };
}

/** Dict entries "key": value from an options/default_options value. */
function pythonDictEntries(
  fragment: string,
): { key: string; value: string }[] {
  const entries: { key: string; value: string }[] = [];
  const pattern =
    /"([^"\n]+)"\s*:\s*(\[[^\]]*\]|\([^)]*\)|"[^"\n]*"|'[^'\n]*'|True|False|None|[\w.]+)|'([^'\n]+)'\s*:\s*(\[[^\]]*\]|\([^)]*\)|"[^"\n]*"|'[^'\n]*'|True|False|None|[\w.]+)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(fragment)) !== null) {
    entries.push({
      key: match[1] ?? match[3] ?? '',
      value: (match[2] ?? match[4] ?? '').trim(),
    });
  }
  return entries;
}

function cleanPythonScalar(value: string): string {
  const strings = pythonStrings(value);
  if (strings.length > 0 && /^[\s"']/.test(value)) {
    return strings[0] ?? '';
  }
  return value.trim().replace(/,$/, '');
}

/**
 * Parse a conanfile.py recipe statically: class attributes
 * name, version, settings, options, default_options,
 * requires, tool_requires, build_requires and generators.
 * Nothing is evaluated; requirements() and other methods are
 * not read.
 */
export function parseConanPy(text: string): ConanInfo {
  const info: ConanInfo = {
    kind: 'py',
    requires: [],
    buildRequires: [],
    toolRequires: [],
    generators: [],
    options: [],
    settings: [],
    layout: [],
    otherSections: [],
    malformed: [],
    empty: text.trim() === '',
  };
  const wanted = new Set([
    'name',
    'version',
    'settings',
    'options',
    'default_options',
    'requires',
    'tool_requires',
    'build_requires',
    'generators',
  ]);
  const values = new Map<string, string>();
  const assignment = /^([ \t]*)([a-zA-Z_][a-zA-Z0-9_]*)\s*=(?!=)/gm;
  let match: RegExpExecArray | null;
  while ((match = assignment.exec(text)) !== null) {
    const attr = match[2] ?? '';
    if (!wanted.has(attr) || values.has(attr)) {
      continue;
    }
    // Recipe attributes live on the class; a deeply indented
    // assignment is inside a method and is not an attribute.
    if ((match[1] ?? '').length > 8) {
      continue;
    }
    const valueStart = match.index + match[0].length;
    const { value, balanced } = pythonValue(text, valueStart);
    if (!balanced) {
      const lineNo = text.slice(0, match.index).split('\n').length;
      info.malformed.push(lineNo);
      continue;
    }
    values.set(attr, value);
  }

  if (values.has('name')) {
    info.packageName = cleanPythonScalar(values.get('name') ?? '') || undefined;
  }
  if (values.has('version')) {
    info.packageVersion =
      cleanPythonScalar(values.get('version') ?? '') || undefined;
  }
  info.settings = pythonStrings(values.get('settings') ?? '');
  info.requires = pythonStrings(values.get('requires') ?? '').map(
    parseConanRef,
  );
  info.toolRequires = pythonStrings(values.get('tool_requires') ?? '').map(
    parseConanRef,
  );
  info.buildRequires = pythonStrings(values.get('build_requires') ?? '').map(
    parseConanRef,
  );
  info.generators = pythonStrings(values.get('generators') ?? '');

  const defaults = new Map<string, string>();
  const defaultFragment = values.get('default_options') ?? '';
  for (const entry of pythonDictEntries(defaultFragment)) {
    defaults.set(entry.key, cleanPythonScalar(entry.value));
  }
  if (defaults.size === 0) {
    // default_options = "shared=True" or ("shared=True", ...)
    for (const item of pythonStrings(defaultFragment)) {
      const eq = item.indexOf('=');
      if (eq > 0) {
        defaults.set(item.slice(0, eq).trim(), item.slice(eq + 1).trim());
      }
    }
  }
  const seen = new Set<string>();
  for (const entry of pythonDictEntries(values.get('options') ?? '')) {
    seen.add(entry.key);
    const choices = pythonStrings(entry.value);
    const bareChoices =
      choices.length > 0
        ? choices
        : entry.value
            .replace(/[[\]()]/g, '')
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean);
    info.options.push({
      key: entry.key,
      value: defaults.get(entry.key),
      choices: bareChoices.length > 0 ? bareChoices : undefined,
      hidden: optionHidden(entry.key),
    });
  }
  for (const [key, value] of defaults) {
    if (!seen.has(key)) {
      info.options.push({ key, value, hidden: optionHidden(key) });
    }
  }
  return info;
}

export function parseConan(text: string, fileName: string): ConanInfo {
  return fileName.toLowerCase().endsWith('.py')
    ? parseConanPy(text)
    : parseConanTxt(text);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/** Parse vcpkg.json. Malformed JSON is unreadable, not guessed. */
export function parseVcpkg(text: string): VcpkgInfo {
  const info: VcpkgInfo = {
    dependencies: [],
    overrides: [],
    definedFeatures: [],
    baselinePinned: false,
    unreadable: false,
    empty: text.trim() === '',
  };
  if (info.empty) {
    return info;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    info.unreadable = true;
    return info;
  }
  const root = asRecord(parsed);
  if (!root) {
    info.unreadable = true;
    return info;
  }
  info.packageName = asString(root['name']);
  info.packageVersion =
    asString(root['version']) ??
    asString(root['version-string']) ??
    asString(root['version-semver']) ??
    asString(root['version-date']);
  info.baselinePinned = asString(root['builtin-baseline']) !== undefined;
  if (Array.isArray(root['default-features'])) {
    info.defaultFeatures = asStringList(root['default-features']);
  }
  const features = asRecord(root['features']);
  if (features) {
    info.definedFeatures = Object.keys(features);
  }
  if (Array.isArray(root['dependencies'])) {
    for (const item of root['dependencies']) {
      if (typeof item === 'string') {
        info.dependencies.push({
          name: item,
          features: [],
          host: false,
          defaultFeaturesOff: false,
        });
        continue;
      }
      const dep = asRecord(item);
      const name = dep ? asString(dep['name']) : undefined;
      if (!dep || !name) {
        continue;
      }
      info.dependencies.push({
        name,
        features: asStringList(dep['features']),
        platform: asString(dep['platform']),
        host: dep['host'] === true,
        defaultFeaturesOff: dep['default-features'] === false,
        versionAtLeast: asString(dep['version>=']),
      });
    }
  }
  if (Array.isArray(root['overrides'])) {
    for (const item of root['overrides']) {
      const override = asRecord(item);
      const name = override ? asString(override['name']) : undefined;
      if (override && name) {
        info.overrides.push({
          name,
          version:
            asString(override['version']) ??
            asString(override['version-string']),
        });
      }
    }
  }
  return info;
}

/** Host of a registry repository URL, credentials/path dropped. */
export function registryHost(repository: string): string | undefined {
  const withoutScheme = repository.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '');
  const authority = withoutScheme.split(/[/?#]/)[0] ?? '';
  const host = authority.split('@').at(-1)?.split(':')[0];
  return host || undefined;
}

/** Parse vcpkg-configuration.json registries, host only. */
export function parseVcpkgConfig(text: string): VcpkgConfigInfo {
  const info: VcpkgConfigInfo = {
    registries: [],
    unreadable: false,
    empty: text.trim() === '',
  };
  if (info.empty) {
    return info;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    info.unreadable = true;
    return info;
  }
  const root = asRecord(parsed);
  if (!root) {
    info.unreadable = true;
    return info;
  }
  const readRegistry = (value: unknown, isDefault: boolean): void => {
    const registry = asRecord(value);
    if (!registry) {
      return;
    }
    const repository = asString(registry['repository']);
    info.registries.push({
      kind: asString(registry['kind']) ?? 'registry',
      host: repository ? registryHost(repository) : undefined,
      isDefault,
      packages: asStringList(registry['packages']),
    });
  };
  readRegistry(root['default-registry'], true);
  if (Array.isArray(root['registries'])) {
    for (const registry of root['registries']) {
      readRegistry(registry, false);
    }
  }
  return info;
}

function capped(
  items: string[],
  cap: number,
  language: ConanLanguage,
): string {
  if (items.length <= cap) {
    return items.join(', ');
  }
  const more = items.length - cap;
  return language === 'hi'
    ? `${items.slice(0, cap).join(', ')}, और ${more} और`
    : `${items.slice(0, cap).join(', ')}, and ${more} more`;
}

function depSpoken(dep: ConanDep, language: ConanLanguage): string {
  if (!dep.version) {
    return dep.name;
  }
  const range = dep.version.startsWith('[');
  const version = range ? dep.version.replace(/[[\]]/g, '') : dep.version;
  if (language === 'hi') {
    return range
      ? `${dep.name} version range ${version}`
      : `${dep.name} version ${version}`;
  }
  return range
    ? `${dep.name} version range ${version}`
    : `${dep.name} version ${version}`;
}

function optionSpoken(option: ConanOption, language: ConanLanguage): string {
  if (option.hidden) {
    return language === 'hi'
      ? `${option.key} (value छिपा है)`
      : `${option.key} (value hidden)`;
  }
  const parts = [option.key];
  if (option.value !== undefined) {
    parts.push(
      language === 'hi' ? `default ${option.value}` : `= ${option.value}`,
    );
  }
  if (option.choices && option.choices.length > 0) {
    parts.push(
      language === 'hi'
        ? `choices ${option.choices.join(', ')}`
        : `choices ${option.choices.join(', ')}`,
    );
  }
  return parts.join(' ');
}

const READ_ONLY_EN =
  'I did not run conan or vcpkg or download anything; this is read-only.';
const READ_ONLY_HI =
  'मैंने conan या vcpkg नहीं चलाया और कुछ download नहीं किया; यह सिर्फ़ पढ़ना है।';

function conanDepsSentences(
  info: ConanInfo,
  language: ConanLanguage,
): string[] {
  const sentences: string[] = [];
  const groups: [ConanDep[], string, string][] = [
    [info.requires, 'requires', 'चाहिए'],
    [info.buildRequires, 'build requirements', 'build requirements'],
    [info.toolRequires, 'tool requirements', 'tool requirements'],
  ];
  for (const [deps, labelEn, labelHi] of groups) {
    if (deps.length === 0) {
      continue;
    }
    const list = capped(
      deps.map((dep) => depSpoken(dep, language)),
      CONAN_DEP_CAP,
      language,
    );
    if (language === 'hi') {
      sentences.push(
        labelEn === 'requires'
          ? `इसे ${deps.length} packages ${labelHi}: ${list}।`
          : `${labelHi} ${deps.length} हैं: ${list}।`,
      );
    } else {
      sentences.push(
        labelEn === 'requires'
          ? `It requires ${deps.length} ${deps.length === 1 ? 'package' : 'packages'}: ${list}.`
          : `Its ${labelEn} (${deps.length}) are separate: ${list}.`,
      );
    }
  }
  return sentences;
}

export function formatConanExplain(
  text: string,
  language: ConanLanguage = 'en',
  fileName = 'conanfile.txt',
): string {
  const info = parseConan(text, fileName);
  const sentences: string[] = [];
  if (language === 'hi') {
    sentences.push(
      info.kind === 'py'
        ? `यह ${fileName} है, एक Conan recipe${info.packageName ? ` package ${info.packageName}${info.packageVersion ? ` version ${info.packageVersion}` : ''} के लिए` : ''}।`
        : `यह ${fileName} है, एक Conan consumer file।`,
    );
    sentences.push(READ_ONLY_HI);
    if (info.kind === 'py') {
      sentences.push('Python evaluate नहीं किया; attributes statically पढ़े हैं।');
    }
  } else {
    sentences.push(
      info.kind === 'py'
        ? `This is ${fileName}, a Conan recipe${info.packageName ? ` for package ${info.packageName}${info.packageVersion ? `, version ${info.packageVersion}` : ''}` : ''}.`
        : `This is ${fileName}, a Conan consumer file.`,
    );
    sentences.push(READ_ONLY_EN);
    if (info.kind === 'py') {
      sentences.push(
        'The Python was not evaluated; recipe attributes were scanned statically.',
      );
    }
  }
  if (info.empty) {
    sentences.push(
      language === 'hi' ? 'फाइल खाली है।' : 'The file is empty.',
    );
    return sentences.join(' ');
  }
  if (
    info.kind === 'py' &&
    !info.packageName &&
    info.requires.length === 0 &&
    info.settings.length === 0 &&
    info.options.length === 0
  ) {
    sentences.push(
      language === 'hi'
        ? 'कोई recipe attributes नहीं मिले; methods नहीं पढ़े जाते, इसलिए यह unreadable हो सकता है।'
        : 'No recipe attributes were found; methods are not read, so this may be unreadable as a recipe.',
    );
  }
  sentences.push(...conanDepsSentences(info, language));
  if (
    info.requires.length === 0 &&
    info.buildRequires.length === 0 &&
    info.toolRequires.length === 0 &&
    !info.empty
  ) {
    sentences.push(
      language === 'hi'
        ? 'कोई requirements नहीं लिखी हैं।'
        : 'No requirements are declared.',
    );
  }
  if (info.settings.length > 0) {
    sentences.push(
      language === 'hi'
        ? `Settings axes हैं: ${info.settings.join(', ')}।`
        : `Its settings axes are: ${info.settings.join(', ')}.`,
    );
  }
  if (info.generators.length > 0) {
    sentences.push(
      language === 'hi'
        ? `Generators हैं: ${capped(info.generators, CONAN_OPTION_CAP, language)}।`
        : `Generators: ${capped(info.generators, CONAN_OPTION_CAP, language)}.`,
    );
  }
  if (info.options.length > 0) {
    sentences.push(
      language === 'hi'
        ? `Options ${info.options.length} हैं: ${capped(info.options.map((option) => optionSpoken(option, language)), CONAN_OPTION_CAP, language)}।`
        : `Options (${info.options.length}): ${capped(info.options.map((option) => optionSpoken(option, language)), CONAN_OPTION_CAP, language)}.`,
    );
  }
  if (info.layout.length > 0) {
    sentences.push(
      language === 'hi'
        ? `Layout है: ${capped(info.layout, CONAN_OPTION_CAP, language)}।`
        : `Layout: ${capped(info.layout, CONAN_OPTION_CAP, language)}.`,
    );
  }
  if (info.otherSections.length > 0) {
    sentences.push(
      language === 'hi'
        ? `दूसरे sections भी हैं, गहराई से नहीं पढ़े: ${info.otherSections.join(', ')}।`
        : `Other sections are present but not deep-read: ${info.otherSections.join(', ')}.`,
    );
  }
  if (info.malformed.length > 0) {
    sentences.push(
      language === 'hi'
        ? `चेतावनी: line ${info.malformed.join(', ')} ठीक से parse नहीं हुईं।`
        : `Warning: ${info.malformed.length === 1 ? 'line' : 'lines'} ${info.malformed.join(', ')} did not parse cleanly.`,
    );
  }
  return sentences.join(' ');
}

export function formatConanDependencies(
  text: string,
  language: ConanLanguage = 'en',
  fileName = 'conanfile.txt',
): string {
  const info = parseConan(text, fileName);
  const sentences: string[] = [
    language === 'hi'
      ? `${fileName} की Conan dependencies। ${READ_ONLY_HI}`
      : `Conan dependencies from ${fileName}. ${READ_ONLY_EN}`,
  ];
  const deps = conanDepsSentences(info, language);
  if (deps.length === 0) {
    sentences.push(
      language === 'hi'
        ? 'कोई requirements नहीं लिखी हैं।'
        : 'No requirements are declared.',
    );
  } else {
    sentences.push(...deps);
  }
  if (info.malformed.length > 0) {
    sentences.push(
      language === 'hi'
        ? `चेतावनी: line ${info.malformed.join(', ')} ठीक से parse नहीं हुईं।`
        : `Warning: lines ${info.malformed.join(', ')} did not parse cleanly.`,
    );
  }
  return sentences.join(' ');
}

function vcpkgDepSpoken(dep: VcpkgDep, language: ConanLanguage): string {
  const notes: string[] = [];
  if (dep.features.length > 0) {
    notes.push(
      language === 'hi'
        ? `features ${dep.features.join(', ')}`
        : `with features ${dep.features.join(', ')}`,
    );
  }
  if (dep.platform) {
    notes.push(
      language === 'hi' ? `platform ${dep.platform}` : `on platform ${dep.platform}`,
    );
  }
  if (dep.host) {
    notes.push(language === 'hi' ? 'host dependency' : 'host dependency');
  }
  if (dep.defaultFeaturesOff) {
    notes.push(
      language === 'hi'
        ? 'default features बंद हैं'
        : 'default features off',
    );
  }
  if (dep.versionAtLeast) {
    notes.push(
      language === 'hi'
        ? `version कम से कम ${dep.versionAtLeast}`
        : `version at least ${dep.versionAtLeast}`,
    );
  }
  return notes.length > 0 ? `${dep.name} (${notes.join('; ')})` : dep.name;
}

function registrySentences(
  config: VcpkgConfigInfo,
  language: ConanLanguage,
): string[] {
  if (config.unreadable) {
    return [
      language === 'hi'
        ? 'vcpkg-configuration.json unreadable है; उसका JSON parse नहीं हुआ।'
        : 'vcpkg-configuration.json is unreadable; its JSON did not parse.',
    ];
  }
  if (config.registries.length === 0) {
    return [];
  }
  const list = capped(
    config.registries.map((registry) => {
      const where = registry.host
        ? language === 'hi'
          ? `${registry.kind} registry host ${registry.host}`
          : `${registry.kind} registry at host ${registry.host}`
        : language === 'hi'
          ? `${registry.kind} registry`
          : `${registry.kind} registry`;
      const packages =
        registry.packages.length > 0
          ? language === 'hi'
            ? `, packages ${capped(registry.packages, CONAN_DEP_CAP, language)} के लिए`
            : `, for packages ${capped(registry.packages, CONAN_DEP_CAP, language)}`
          : '';
      const fallback = registry.isDefault
        ? language === 'hi'
          ? 'default '
          : 'default '
        : '';
      return `${fallback}${where}${packages}`;
    }),
    CONAN_OPTION_CAP,
    language,
  );
  return [
    language === 'hi'
      ? `Registries (सिर्फ़ host) हैं: ${list}।`
      : `Registries (host only): ${list}.`,
  ];
}

export function formatVcpkgExplain(
  text: string,
  language: ConanLanguage = 'en',
  fileName = 'vcpkg.json',
  configText?: string,
): string {
  if (fileName.toLowerCase() === 'vcpkg-configuration.json') {
    const config = parseVcpkgConfig(text);
    const sentences: string[] = [
      language === 'hi'
        ? `यह ${fileName} है, vcpkg registry configuration। ${READ_ONLY_HI}`
        : `This is ${fileName}, the vcpkg registry configuration. ${READ_ONLY_EN}`,
    ];
    if (config.empty) {
      sentences.push(language === 'hi' ? 'फाइल खाली है।' : 'The file is empty.');
    } else if (config.registries.length === 0 && !config.unreadable) {
      sentences.push(
        language === 'hi'
          ? 'कोई registries नहीं लिखी हैं।'
          : 'No registries are declared.',
      );
    } else {
      sentences.push(...registrySentences(config, language));
    }
    return sentences.join(' ');
  }

  const info = parseVcpkg(text);
  const sentences: string[] = [];
  if (language === 'hi') {
    sentences.push(
      `यह ${fileName} है, vcpkg manifest${info.packageName ? ` package ${info.packageName}${info.packageVersion ? ` version ${info.packageVersion}` : ''} के लिए` : ''}।`,
    );
    sentences.push(READ_ONLY_HI);
  } else {
    sentences.push(
      `This is ${fileName}, the vcpkg manifest${info.packageName ? ` for package ${info.packageName}${info.packageVersion ? `, version ${info.packageVersion}` : ''}` : ''}.`,
    );
    sentences.push(READ_ONLY_EN);
  }
  if (info.empty) {
    sentences.push(language === 'hi' ? 'फाइल खाली है।' : 'The file is empty.');
    return sentences.join(' ');
  }
  if (info.unreadable) {
    sentences.push(
      language === 'hi'
        ? 'यह unreadable है; JSON parse नहीं हुआ, इसलिए कुछ नहीं पढ़ा गया।'
        : 'It is unreadable; the JSON did not parse, so nothing was read from it.',
    );
    return sentences.join(' ');
  }
  if (info.dependencies.length > 0) {
    sentences.push(
      language === 'hi'
        ? `यह ${info.dependencies.length} packages पर निर्भर है: ${capped(info.dependencies.map((dep) => vcpkgDepSpoken(dep, language)), CONAN_DEP_CAP, language)}।`
        : `It depends on ${info.dependencies.length} ${info.dependencies.length === 1 ? 'package' : 'packages'}: ${capped(info.dependencies.map((dep) => vcpkgDepSpoken(dep, language)), CONAN_DEP_CAP, language)}.`,
    );
  } else {
    sentences.push(
      language === 'hi'
        ? 'कोई dependencies नहीं लिखी हैं।'
        : 'No dependencies are declared.',
    );
  }
  if (info.defaultFeatures !== undefined) {
    sentences.push(
      info.defaultFeatures.length > 0
        ? language === 'hi'
          ? `Default features हैं: ${info.defaultFeatures.join(', ')}।`
          : `Default features: ${info.defaultFeatures.join(', ')}.`
        : language === 'hi'
          ? 'Default features खाली list है, यानी कोई default feature चालू नहीं।'
          : 'Default features is an empty list, so no default features are on.',
    );
  }
  if (info.definedFeatures.length > 0) {
    sentences.push(
      language === 'hi'
        ? `यहाँ defined features हैं: ${capped(info.definedFeatures, CONAN_OPTION_CAP, language)}।`
        : `Features defined here: ${capped(info.definedFeatures, CONAN_OPTION_CAP, language)}.`,
    );
  }
  if (info.overrides.length > 0) {
    const list = capped(
      info.overrides.map((override) =>
        override.version
          ? language === 'hi'
            ? `${override.name} version ${override.version} पर pinned`
            : `${override.name} pinned to version ${override.version}`
          : override.name,
      ),
      CONAN_DEP_CAP,
      language,
    );
    sentences.push(
      language === 'hi' ? `Overrides हैं: ${list}।` : `Overrides: ${list}.`,
    );
  }
  if (info.baselinePinned) {
    sentences.push(
      language === 'hi'
        ? 'एक builtin-baseline pinned है; पूरा baseline hash नहीं पढ़ रहा।'
        : 'A builtin-baseline is pinned; I am not reading the full baseline hash aloud.',
    );
  }
  if (configText !== undefined) {
    sentences.push(
      ...registrySentences(parseVcpkgConfig(configText), language),
    );
  }
  return sentences.join(' ');
}

export function formatConanNoFile(
  openName: string | undefined,
  language: ConanLanguage = 'en',
  kind: 'conan' | 'vcpkg' = 'conan',
): string {
  const wanted =
    kind === 'conan'
      ? 'conanfile.txt or conanfile.py'
      : 'vcpkg.json or vcpkg-configuration.json';
  if (language === 'hi') {
    return openName
      ? `मुझे कोई ${wanted} नहीं मिला; खुली फाइल ${openName} है, और उसके पास से workspace root तक कोई नहीं था। मैंने conan या vcpkg नहीं चलाया।`
      : `मुझे workspace में कोई ${wanted} नहीं मिला। मैंने conan या vcpkg नहीं चलाया।`;
  }
  return openName
    ? `I found no ${wanted}; the open file is ${openName}, and there was none beside it up to the workspace root. I did not run conan or vcpkg.`
    : `I found no ${wanted} in the workspace. I did not run conan or vcpkg.`;
}

export function formatConanTooLarge(
  fileName: string,
  language: ConanLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा। मैंने conan या vcpkg नहीं चलाया।`
    : `${fileName} is over one megabyte, so I did not read it. I did not run conan or vcpkg.`;
}
