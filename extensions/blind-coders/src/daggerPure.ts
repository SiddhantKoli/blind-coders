/**
 * Dagger module reader — pure TypeScript, no VS Code
 * dependency.
 *
 * Reads dagger.json (name, sdk, engineVersion, source,
 * dependencies) and statically scans the module source folder
 * for function definitions: Python `def` under a `@function`
 * (or `@dagger.function`) decorator, TypeScript methods under
 * `@func`, and exported Go methods in files that import
 * dagger. Only file names and function names are kept — code
 * is never evaluated, imported or run.
 *
 * Safety is by construction: a dependency source keeps only
 * its host (and, for the dependencies answer, its path with
 * any version suffix dropped), so credentials embedded in a
 * source URL are stripped and never spoken; secret-looking
 * values in name/sdk/engineVersion/source are hidden rather
 * than read out; other top-level settings keep only their
 * key names. A dagger.json that is not a JSON object is
 * named unreadable instead of guessed at. Dagger is never
 * run, no engine is started, and no dependency is fetched;
 * the formats say so.
 */

export type DaggerLanguage = 'en' | 'hi';

/**
 * A dependency from dagger.json. Local sources are named as
 * written; remote sources keep the host and the path after
 * it (version suffix dropped) — credentials and query are
 * never kept.
 */
export interface DaggerDependency {
  name: string;
  kind: 'local' | 'remote';
  /** Local path as written; only set for local entries. */
  path?: string;
  /** Remote host only; absent when no host could be read. */
  host?: string;
  /** Remote path after the host, version suffix dropped. */
  remotePath?: string;
}

export interface DaggerModule {
  name?: string;
  /** SDK name as written (sdk.source, or a plain sdk string). */
  sdk?: string;
  engineVersion?: string;
  /** Source folder as written; absent means the module root. */
  source?: string;
  dependencies: DaggerDependency[];
  /** Other top-level keys present; values are never kept. */
  otherKeys: string[];
}

/** One function found by the static scan, with its file. */
export interface DaggerFunction {
  name: string;
  /** File name (with folder inside the source dir, if any). */
  file: string;
}

export interface DaggerFileData {
  module?: DaggerModule;
  /** Functions found statically; set when the source was scanned. */
  functions?: DaggerFunction[];
  /** The scan hit its cap, so more functions may exist. */
  functionsCapped?: boolean;
  /** The source folder could not be scanned (missing/outside). */
  sourceNotScanned?: boolean;
  problem?: 'malformed' | 'too-large';
}

export const DAGGER_MAX_BYTES = 1024 * 1024;

/** The file name a Dagger module is described by. */
export const DAGGER_FILE_NAME = 'dagger.json';

const NAME_CAP = 120;
const KNOWN_KEYS = new Set([
  'name',
  'sdk',
  'engineVersion',
  'source',
  'dependencies',
]);

function capText(text: string, cap: number): string {
  return text.length <= cap ? text : `${text.slice(0, cap)}…`;
}

/**
 * A value that looks like a secret — a password/token/key
 * assignment, embedded URL credentials, or a long opaque
 * blob — is hidden, never spoken.
 */
export function looksSecret(value: string): boolean {
  if (
    /(?:password|passwd|secret|token|api[-_]?key|access[-_]?key|private[-_]?key|credential)\s*[:=]/i.test(
      value,
    )
  ) {
    return true;
  }
  if (/:\/\/[^/\s@]+@/.test(value)) {
    return true;
  }
  if (/^[A-Za-z0-9+/=_-]{40,}$/.test(value)) {
    return true;
  }
  return false;
}

function cleanField(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed || looksSecret(trimmed)) {
    return undefined;
  }
  return capText(trimmed, NAME_CAP);
}

/**
 * Reduce a dependency source to what may be spoken: a local
 * path as written, or a remote host plus its path with any
 * `@version` suffix, credentials and query dropped.
 */
export function daggerDependencySource(source: string): {
  kind: 'local' | 'remote';
  path?: string;
  host?: string;
  remotePath?: string;
} {
  const trimmed = source.trim();
  if (
    trimmed.startsWith('./') ||
    trimmed.startsWith('../') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('~') ||
    /^[A-Za-z]:[\\/]/.test(trimmed) ||
    trimmed === '.' ||
    trimmed === '..'
  ) {
    return { kind: 'local', path: capText(trimmed, NAME_CAP) };
  }
  // scheme://[user:pass@]host[:port]/path?query — host and
  // path only; credentials and query are dropped.
  const url = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/(?:[^/@\s]+@)?([^/\s:?#]+)(?::\d+)?(\/[^\s?#]*)?/.exec(
    trimmed,
  );
  if (url) {
    const remotePath = (url[2] ?? '')
      .replace(/^\//, '')
      .replace(/@[^/]*$/, '');
    return {
      kind: 'remote',
      host: capText(url[1], NAME_CAP),
      remotePath: remotePath
        ? capText(remotePath, NAME_CAP)
        : undefined,
    };
  }
  // scp-style git@host:path — host and path only.
  const scp = /^[^/@\s]+@([^/:\s]+):([^\s?#]+)$/.exec(trimmed);
  if (scp) {
    return {
      kind: 'remote',
      host: capText(scp[1], NAME_CAP),
      remotePath: capText(scp[2].replace(/@[^/]*$/, ''), NAME_CAP),
    };
  }
  // Bare host/path, e.g. github.com/org/mod@v1.2.3 — the
  // first segment is a host when it contains a dot.
  const first = trimmed.split('/')[0];
  if (first.includes('.')) {
    const rest = trimmed
      .slice(first.length)
      .replace(/^\//, '')
      .split(/[?#]/)[0]
      .replace(/@[^/]*$/, '');
    return {
      kind: 'remote',
      host: capText(first.split('@').pop() ?? first, NAME_CAP),
      remotePath: rest ? capText(rest, NAME_CAP) : undefined,
    };
  }
  // No host could be read: treat it as a local path as
  // written, unless it looks secret, in which case name
  // nothing.
  if (looksSecret(trimmed)) {
    return { kind: 'remote' };
  }
  return { kind: 'local', path: capText(trimmed, NAME_CAP) };
}

function parseDependencies(value: unknown): DaggerDependency[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const dependencies: DaggerDependency[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const record = entry as { [key: string]: unknown };
    const name = cleanField(record.name);
    const source =
      typeof record.source === 'string' ? record.source.trim() : '';
    if (!name && !source) {
      continue;
    }
    const reduced = source
      ? daggerDependencySource(source)
      : { kind: 'local' as const };
    dependencies.push({
      name: name ?? '(unnamed dependency)',
      ...reduced,
    });
  }
  return dependencies;
}

/**
 * Parse dagger.json text. Undefined when it is not a JSON
 * object — the caller names it unreadable rather than
 * guessing. Secret-looking field values are dropped here,
 * so they can never be spoken.
 */
export function parseDaggerModule(text: string): DaggerModule | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return undefined;
  }
  const record = parsed as { [key: string]: unknown };
  let sdk: string | undefined;
  if (typeof record.sdk === 'string') {
    sdk = cleanField(record.sdk);
  } else if (
    record.sdk &&
    typeof record.sdk === 'object' &&
    !Array.isArray(record.sdk)
  ) {
    sdk = cleanField(
      (record.sdk as { [key: string]: unknown }).source,
    );
  }
  return {
    name: cleanField(record.name),
    sdk,
    engineVersion: cleanField(record.engineVersion),
    source: cleanField(record.source),
    dependencies: parseDependencies(record.dependencies),
    otherKeys: Object.keys(record)
      .filter((key) => !KNOWN_KEYS.has(key))
      .map((key) => capText(key, NAME_CAP)),
  };
}

// --- Static function scanning ----------------------------------------------
//
// File names and function names only; code is never
// evaluated. Python: a def under @function/@dagger.function.
// TypeScript/JavaScript: a method under @func. Go: exported
// methods in a file that imports dagger (the Go SDK exposes
// a module's functions as exported methods on its struct).

const SCAN_NAME_CAP = 200;

function scanPython(text: string): string[] {
  const names: string[] = [];
  let pending = false;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (/^@(?:dagger\.)?function\b/.test(trimmed)) {
      pending = true;
      continue;
    }
    if (trimmed.startsWith('@')) {
      continue;
    }
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const def = /^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(
      trimmed,
    );
    if (def && pending) {
      names.push(def[1]);
    }
    pending = false;
    if (names.length >= SCAN_NAME_CAP) {
      break;
    }
  }
  return names;
}

const TS_KEYWORDS = new Set([
  'if',
  'for',
  'while',
  'switch',
  'catch',
  'constructor',
  'return',
  'function',
]);

function scanTypeScript(text: string): string[] {
  const names: string[] = [];
  let pending = false;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (/^@func\b/.test(trimmed)) {
      pending = true;
      continue;
    }
    if (trimmed.startsWith('@')) {
      continue;
    }
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*')) {
      continue;
    }
    const method =
      /^(?:public\s+|private\s+|protected\s+|static\s+|async\s+|override\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/.exec(
        trimmed,
      );
    if (method && pending && !TS_KEYWORDS.has(method[1])) {
      names.push(method[1]);
    }
    pending = false;
    if (names.length >= SCAN_NAME_CAP) {
      break;
    }
  }
  return names;
}

function scanGo(text: string): string[] {
  // Only files that import dagger: its Go SDK exposes a
  // module's functions as exported methods on the module
  // struct, so exported methods are the static signal.
  if (!/["`]dagger(?:\.io)?\//.test(text) && !/internal\/dagger/.test(text)) {
    return [];
  }
  const names: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const method =
      /^func\s+\([^)]*\)\s+([A-Z][A-Za-z0-9_]*)\s*(?:\[[^\]]*\])?\s*\(/.exec(
        line.trim(),
      );
    if (method) {
      names.push(method[1]);
      if (names.length >= SCAN_NAME_CAP) {
        break;
      }
    }
  }
  return names;
}

/**
 * Function names found statically in one source file, by
 * extension. Unknown extensions find nothing. Names only —
 * the code is never evaluated or run.
 */
export function scanDaggerFunctions(
  fileName: string,
  text: string,
): string[] {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.py')) {
    return scanPython(text);
  }
  if (
    lower.endsWith('.ts') ||
    lower.endsWith('.mts') ||
    lower.endsWith('.cts') ||
    lower.endsWith('.js') ||
    lower.endsWith('.mjs') ||
    lower.endsWith('.cjs')
  ) {
    return scanTypeScript(text);
  }
  if (lower.endsWith('.go')) {
    return scanGo(text);
  }
  return [];
}

/** Extensions the source scan opens; everything else is skipped. */
export const DAGGER_SOURCE_EXTENSIONS = [
  '.py',
  '.go',
  '.ts',
  '.mts',
  '.cts',
  '.js',
  '.mjs',
  '.cjs',
] as const;

// --- Spoken formats --------------------------------------------------------

function cappedList(
  items: string[],
  cap: number,
  language: DaggerLanguage,
  separator = ', ',
): string {
  if (items.length <= cap) {
    return items.join(separator);
  }
  const more = items.length - cap;
  return language === 'hi'
    ? `${items.slice(0, cap).join(separator)}, और ${more} और`
    : `${items.slice(0, cap).join(separator)}, and ${more} more`;
}

function readOnlyNote(language: DaggerLanguage): string {
  return language === 'hi'
    ? 'यह सिर्फ़ पढ़ा गया है: dagger नहीं चलाया गया, कोई engine शुरू नहीं किया गया, और कोई dependency fetch नहीं की गई।'
    : 'Read-only: dagger was not run, no engine was started, and no dependency was fetched.';
}

function problemSentence(
  data: DaggerFileData,
  label: string,
  language: DaggerLanguage,
): string | undefined {
  if (data.problem === 'too-large') {
    return language === 'hi'
      ? `${label} एक megabyte से बड़ी है, इसलिए उसे पढ़ने से मना कर दिया।`
      : `${label} is over one megabyte, so I refused to read it.`;
  }
  if (data.problem === 'malformed') {
    return language === 'hi'
      ? `${label} पढ़ी नहीं जा सकी — वह malformed JSON लगती है, इसलिए मैं अंदाज़ा नहीं लगाऊँगा कि यह dagger module क्या करता है।`
      : `${label} could not be read — it looks like malformed JSON, so I will not guess what this dagger module does.`;
  }
  return undefined;
}

function dependencySpoken(
  dependency: DaggerDependency,
  language: DaggerLanguage,
  withPath: boolean,
): string {
  const hi = language === 'hi';
  if (dependency.kind === 'local') {
    return dependency.path
      ? `${dependency.name} (local ${dependency.path})`
      : dependency.name;
  }
  if (!dependency.host) {
    return hi
      ? `${dependency.name} (remote, host नहीं पढ़ा गया, fetch नहीं किया गया)`
      : `${dependency.name} (remote, host not read, never fetched)`;
  }
  const path =
    withPath && dependency.remotePath
      ? hi
        ? `, path ${dependency.remotePath}`
        : `, path ${dependency.remotePath}`
      : '';
  return hi
    ? `${dependency.name} (remote, ${dependency.host} से${path}, fetch नहीं किया गया)`
    : `${dependency.name} (remote from ${dependency.host}${path}, never fetched)`;
}

function moduleHeadline(
  module: DaggerModule,
  label: string,
  language: DaggerLanguage,
): string {
  const hi = language === 'hi';
  const parts: string[] = [];
  if (module.sdk) {
    parts.push(hi ? `${module.sdk} SDK` : `${module.sdk} SDK`);
  }
  if (module.engineVersion) {
    parts.push(
      hi
        ? `engine version ${module.engineVersion}`
        : `engine version ${module.engineVersion}`,
    );
  }
  if (module.source) {
    parts.push(
      hi
        ? `source folder ${module.source}`
        : `source folder ${module.source}`,
    );
  }
  const name = module.name
    ? hi
      ? `${label} में dagger module ${module.name}`
      : `Dagger module ${module.name} at ${label}`
    : hi
      ? `${label} में dagger module (कोई नाम नहीं लिखा)`
      : `Dagger module at ${label} (no name written)`;
  return parts.length ? `${name}: ${parts.join(', ')}.` : `${name}.`;
}

function functionsSentence(
  data: DaggerFileData,
  language: DaggerLanguage,
): string {
  const hi = language === 'hi';
  if (data.sourceNotScanned || data.functions === undefined) {
    return hi
      ? 'Source folder scan नहीं किया जा सका, इसलिए functions नहीं गिने गए।'
      : 'The source folder could not be scanned, so its functions were not counted.';
  }
  const functions = data.functions;
  if (!functions.length) {
    return hi
      ? 'Source folder को statically scan करने पर कोई function नहीं मिला — code चलाया नहीं गया, और functions किसी और तरीके से लिखे हो सकते हैं।'
      : 'Scanning the source folder statically found no functions — the code was not run, and functions may be written another way.';
  }
  const spoken = functions.map((fn) =>
    hi ? `${fn.name} (${fn.file} में)` : `${fn.name} in ${fn.file}`,
  );
  const capped = data.functionsCapped
    ? hi
      ? ' (scan अपनी सीमा पर रुक गया, और भी हो सकते हैं)'
      : ' (the scan stopped at its cap, there may be more)'
    : '';
  return hi
    ? `Source folder को statically scan करने पर ${functions.length} functions मिले${capped} — code चलाया नहीं गया: ${cappedList(spoken, 10, language)}।`
    : `${functions.length} function${functions.length === 1 ? '' : 's'} found by scanning the source folder statically${capped} — the code was not run: ${cappedList(spoken, 10, language)}.`;
}

export function formatExplainDaggerModule(
  data: DaggerFileData,
  label: string,
  language: DaggerLanguage = 'en',
): string {
  const problem = problemSentence(data, label, language);
  if (problem || !data.module) {
    return problem ?? problemSentence({ problem: 'malformed' }, label, language)!;
  }
  const hi = language === 'hi';
  const module = data.module;
  const sentences: string[] = [moduleHeadline(module, label, language)];
  if (module.dependencies.length) {
    const spoken = module.dependencies.map((dependency) =>
      dependencySpoken(dependency, language, false),
    );
    sentences.push(
      hi
        ? `${module.dependencies.length} dependencies: ${cappedList(spoken, 10, language)}।`
        : `${module.dependencies.length} ${module.dependencies.length === 1 ? 'dependency' : 'dependencies'}: ${cappedList(spoken, 10, language)}.`,
    );
  } else {
    sentences.push(
      hi ? 'कोई dependency नहीं लिखी।' : 'No dependencies written.',
    );
  }
  sentences.push(functionsSentence(data, language));
  if (module.otherKeys.length) {
    sentences.push(
      hi
        ? `और settings लिखी हैं: ${cappedList(module.otherKeys, 10, language)} (values नहीं पढ़ी गईं)।`
        : `Other settings written: ${cappedList(module.otherKeys, 10, language)} (values not read).`,
    );
  }
  sentences.push(readOnlyNote(language));
  return sentences.join(' ');
}

export function formatDaggerFunctions(
  data: DaggerFileData,
  label: string,
  language: DaggerLanguage = 'en',
): string {
  const problem = problemSentence(data, label, language);
  if (problem || !data.module) {
    return problem ?? problemSentence({ problem: 'malformed' }, label, language)!;
  }
  const hi = language === 'hi';
  const name = data.module.name ?? label;
  if (data.sourceNotScanned || data.functions === undefined) {
    return hi
      ? `${name} का source folder scan नहीं किया जा सका, इसलिए functions नहीं बताए जा सकते। ${readOnlyNote(language)}`
      : `The source folder of ${name} could not be scanned, so its functions cannot be listed. ${readOnlyNote(language)}`;
  }
  const functions = data.functions;
  if (!functions.length) {
    return hi
      ? `${name} के source folder को statically scan करने पर कोई function नहीं मिला — code चलाया नहीं गया, और functions किसी और तरीके से लिखे हो सकते हैं। ${readOnlyNote(language)}`
      : `Scanning the source folder of ${name} statically found no functions — the code was not run, and functions may be written another way. ${readOnlyNote(language)}`;
  }
  // Group by file, keeping first-seen order.
  const byFile = new Map<string, string[]>();
  for (const fn of functions) {
    const group = byFile.get(fn.file) ?? [];
    group.push(fn.name);
    byFile.set(fn.file, group);
  }
  const groups = [...byFile.entries()].map(
    ([file, names]) => `${file}: ${cappedList(names, 10, language)}`,
  );
  const capped = data.functionsCapped
    ? hi
      ? ' (scan अपनी सीमा पर रुक गया, और भी हो सकते हैं)'
      : ' (the scan stopped at its cap, there may be more)'
    : '';
  return hi
    ? `${name} में ${functions.length} dagger functions, file के हिसाब से${capped} — statically scan करके मिले, code चलाया नहीं गया: ${cappedList(groups, 10, language, '; ')}। ${readOnlyNote(language)}`
    : `${functions.length} dagger function${functions.length === 1 ? '' : 's'} in ${name}, grouped by file${capped} — found by scanning statically, the code was not run: ${cappedList(groups, 10, language, '; ')}. ${readOnlyNote(language)}`;
}

export function formatDaggerDependencies(
  data: DaggerFileData,
  label: string,
  language: DaggerLanguage = 'en',
): string {
  const problem = problemSentence(data, label, language);
  if (problem || !data.module) {
    return problem ?? problemSentence({ problem: 'malformed' }, label, language)!;
  }
  const hi = language === 'hi';
  const name = data.module.name ?? label;
  const dependencies = data.module.dependencies;
  if (!dependencies.length) {
    return hi
      ? `${name} में कोई dependency नहीं लिखी। ${readOnlyNote(language)}`
      : `${name} has no dependencies written. ${readOnlyNote(language)}`;
  }
  const spoken = dependencies.map((dependency) =>
    dependencySpoken(dependency, language, true),
  );
  return hi
    ? `${name} ${dependencies.length} dependencies इस्तेमाल करता है: ${cappedList(spoken, 10, language)}। ${readOnlyNote(language)}`
    : `${name} uses ${dependencies.length} ${dependencies.length === 1 ? 'dependency' : 'dependencies'}: ${cappedList(spoken, 10, language)}. ${readOnlyNote(language)}`;
}

export function formatNoDaggerModule(
  dirLabel: string,
  language: DaggerLanguage = 'en',
): string {
  return language === 'hi'
    ? `खुली file के पास या ${dirLabel} से ऊपर workspace root तक कोई dagger.json नहीं मिली।`
    : `No dagger.json found beside the open file or walking up from ${dirLabel} to the workspace root.`;
}

export function formatDaggerNoWorkspace(
  language: DaggerLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई file या workspace खुला नहीं है, इसलिए dagger module ढूँढने की जगह नहीं है।'
    : 'No file or workspace is open, so there is nowhere to look for a dagger module.';
}
