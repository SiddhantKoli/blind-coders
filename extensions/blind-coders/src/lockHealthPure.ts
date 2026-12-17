/**
 * Dependency lockfile health reader — pure TypeScript, no
 * VS Code dependency, fully offline.
 *
 * A blind developer cannot scan a lockfile visually, so
 * this reads package-lock.json (lockfileVersion 1, 2 and
 * 3 shapes), yarn.lock (v1 text) and pnpm-lock.yaml (the
 * basic packages section) best-effort and speaks the
 * health signals already recorded in the file: total
 * packages, direct versus transitive when determinable,
 * duplicate packages at several versions, packages that
 * run install scripts (a supply-chain flag; names only),
 * deprecated fields when present, resolved-URL hosts
 * (host only — credentials in URLs are stripped and never
 * spoken, and non-registry hosts are flagged) and how
 * many entries lack an integrity hash when determinable.
 *
 * Honest limits, spoken every time: this is an offline
 * reading of one local file. No vulnerability database is
 * checked and it is not a security audit. Lockfiles over
 * the size cap are refused by name instead of being read
 * partially. Malformed or unknown shapes say so plainly.
 */

import { redactSecrets } from './redact';

export type LockLanguage = 'en' | 'hi';
export type LockKind = 'npm' | 'yarn' | 'pnpm';

export const MAX_LOCK_BYTES = 5 * 1024 * 1024;
export const DUPLICATE_CAP = 8;
export const VERSION_CAP = 6;
export const SCRIPT_CAP = 10;
export const DEPRECATED_CAP = 5;
export const HOST_CAP = 6;

export const LOCKFILE_NAMES = [
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
] as const;

const REGISTRY_HOSTS = new Set([
  'registry.npmjs.org',
  'registry.yarnpkg.com',
  'registry.npmmirror.com',
]);

export function isLockfileName(name: string): boolean {
  return (LOCKFILE_NAMES as readonly string[]).includes(name);
}

export interface DuplicatePackage {
  name: string;
  versions: string[];
}

export interface DeprecatedPackage {
  name: string;
  message?: string;
}

export interface HostSummary {
  host: string;
  count: number;
  registry: boolean;
}

export interface LockHealth {
  kind: LockKind;
  /** npm lockfileVersion when recorded. */
  lockfileVersion?: number;
  total: number;
  /** Undefined when the format does not record it. */
  directCount?: number;
  transitiveCount?: number;
  duplicates: DuplicatePackage[];
  /** Names only. Empty when none, or when not recorded. */
  installScripts: string[];
  /** False for yarn.lock v1, which records no such flag. */
  installScriptsKnown: boolean;
  deprecated: DeprecatedPackage[];
  hosts: HostSummary[];
  /** Entries with a resolved URL but no integrity hash. */
  integrityMissing?: number;
}

export type LockAnalysis =
  | { ok: true; health: LockHealth }
  | {
      ok: false;
      reason: 'empty' | 'malformed' | 'oversize' | 'unknown';
    };

interface Entry {
  name: string;
  version?: string;
  direct?: boolean;
  installScript?: boolean;
  deprecated?: string;
  resolved?: string;
  integrity?: boolean;
  /** Local link/workspace entry: no integrity expected. */
  local?: boolean;
}

/** Speakable name: no control characters, bounded length. */
function cleanName(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return cleaned ? cleaned.slice(0, 120) : undefined;
}

/**
 * Host only from a resolved URL. Credentials, paths,
 * queries and tokens are dropped here and can never reach
 * speech. Non-URL resolutions (file:, link:) return
 * undefined; git+https style prefixes are unwrapped.
 */
export function resolvedHost(resolved: unknown): string | undefined {
  if (typeof resolved !== 'string' || !resolved.trim()) {
    return undefined;
  }
  let value = resolved.trim();
  const plus = value.indexOf('+');
  if (plus > 0 && /^[a-z]+$/i.test(value.slice(0, plus))) {
    value = value.slice(plus + 1);
  }
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return undefined;
    }
    return url.hostname.toLowerCase() || undefined;
  } catch {
    return undefined;
  }
}

/** Deprecated text with any URL removed, bounded. */
function cleanDeprecated(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) {
    return undefined;
  }
  const cleaned = value
    .replace(/\S+:\/\/\S+/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned ? redactSecrets(cleaned, []).slice(0, 100) : undefined;
}

function summarise(
  kind: LockKind,
  entries: Entry[],
  options: {
    lockfileVersion?: number;
    installScriptsKnown: boolean;
    directKnown: boolean;
  },
): LockHealth {
  const byName = new Map<string, Set<string>>();
  for (const entry of entries) {
    if (!entry.version) {
      continue;
    }
    const versions = byName.get(entry.name) ?? new Set<string>();
    versions.add(entry.version);
    byName.set(entry.name, versions);
  }
  const duplicates = [...byName.entries()]
    .filter(([, versions]) => versions.size > 1)
    .map(([name, versions]) => ({
      name: redactSecrets(name, []),
      versions: [...versions]
        .sort()
        .slice(0, VERSION_CAP)
        .map((v) => redactSecrets(v, [])),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const installScripts = [
    ...new Set(
      entries
        .filter((e) => e.installScript)
        .map((e) => redactSecrets(e.name, [])),
    ),
  ].sort();

  const deprecated: DeprecatedPackage[] = [];
  const seenDeprecated = new Set<string>();
  for (const entry of entries) {
    if (entry.deprecated !== undefined && !seenDeprecated.has(entry.name)) {
      seenDeprecated.add(entry.name);
      deprecated.push({
        name: redactSecrets(entry.name, []),
        message: entry.deprecated,
      });
    }
  }
  deprecated.sort((a, b) => a.name.localeCompare(b.name));

  const hostCounts = new Map<string, number>();
  let integrityMissing = 0;
  let integrityDeterminable = false;
  for (const entry of entries) {
    const host = resolvedHost(entry.resolved);
    if (host) {
      hostCounts.set(host, (hostCounts.get(host) ?? 0) + 1);
      if (!entry.local) {
        integrityDeterminable = true;
        if (!entry.integrity) {
          integrityMissing += 1;
        }
      }
    }
  }
  const hosts = [...hostCounts.entries()]
    .map(([host, count]) => ({
      host: redactSecrets(host, []),
      count,
      registry: REGISTRY_HOSTS.has(host),
    }))
    .sort((a, b) => b.count - a.count || a.host.localeCompare(b.host));

  const directCount = options.directKnown
    ? entries.filter((e) => e.direct).length
    : undefined;
  return {
    kind,
    lockfileVersion: options.lockfileVersion,
    total: entries.length,
    directCount,
    transitiveCount:
      directCount === undefined ? undefined : entries.length - directCount,
    duplicates,
    installScripts,
    installScriptsKnown: options.installScriptsKnown,
    deprecated,
    hosts,
    integrityMissing: integrityDeterminable ? integrityMissing : undefined,
  };
}

// --- npm: package-lock.json ---------------------------------

function npmEntry(
  name: string,
  raw: Record<string, unknown>,
  direct: boolean | undefined,
): Entry {
  const version = cleanName(raw.version);
  return {
    name,
    version,
    direct,
    installScript: raw.hasInstallScript === true,
    deprecated: cleanDeprecated(raw.deprecated),
    resolved: typeof raw.resolved === 'string' ? raw.resolved : undefined,
    integrity: typeof raw.integrity === 'string' && raw.integrity.length > 0,
    local:
      raw.link === true ||
      (version !== undefined && /^(?:file|link):/.test(version)),
  };
}

function analyseNpm(text: string): LockAnalysis {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'malformed' };
  }
  const root = parsed as Record<string, unknown>;
  const lockfileVersion =
    typeof root.lockfileVersion === 'number'
      ? root.lockfileVersion
      : undefined;
  const entries: Entry[] = [];
  let directKnown = false;

  const packages = root.packages;
  if (packages && typeof packages === 'object' && !Array.isArray(packages)) {
    // lockfileVersion 2/3: flat map keyed by install path.
    const map = packages as Record<string, unknown>;
    const rootEntry = map[''];
    let directNames: Set<string> | undefined;
    if (rootEntry && typeof rootEntry === 'object') {
      directNames = new Set<string>();
      for (const field of [
        'dependencies',
        'devDependencies',
        'peerDependencies',
        'optionalDependencies',
      ]) {
        const deps = (rootEntry as Record<string, unknown>)[field];
        if (deps && typeof deps === 'object' && !Array.isArray(deps)) {
          for (const name of Object.keys(deps)) {
            directNames.add(name);
          }
        }
      }
      directKnown = true;
    }
    for (const [path, raw] of Object.entries(map)) {
      if (!path || !raw || typeof raw !== 'object') {
        continue;
      }
      const marker = 'node_modules/';
      const index = path.lastIndexOf(marker);
      const name =
        index >= 0
          ? cleanName(path.slice(index + marker.length))
          : cleanName((raw as Record<string, unknown>).name);
      if (!name) {
        continue;
      }
      const depth = path.split(marker).length - 1;
      const direct =
        directNames === undefined
          ? undefined
          : depth <= 1 && directNames.has(name);
      entries.push(npmEntry(name, raw as Record<string, unknown>, direct));
    }
  } else if (
    root.dependencies &&
    typeof root.dependencies === 'object' &&
    !Array.isArray(root.dependencies)
  ) {
    // lockfileVersion 1: nested dependencies tree.
    directKnown = true;
    const walk = (
      deps: Record<string, unknown>,
      direct: boolean,
      depth: number,
    ): void => {
      if (depth > 64) {
        return;
      }
      for (const [rawName, raw] of Object.entries(deps)) {
        const name = cleanName(rawName);
        if (!name || !raw || typeof raw !== 'object') {
          continue;
        }
        const record = raw as Record<string, unknown>;
        entries.push(npmEntry(name, record, direct));
        const nested = record.dependencies;
        if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
          walk(nested as Record<string, unknown>, false, depth + 1);
        }
      }
    };
    walk(root.dependencies as Record<string, unknown>, true, 0);
  } else {
    return { ok: false, reason: 'unknown' };
  }

  return {
    ok: true,
    health: summarise('npm', entries, {
      lockfileVersion,
      installScriptsKnown: true,
      directKnown,
    }),
  };
}

// --- yarn.lock v1 -------------------------------------------

function yarnNameFromKey(key: string): string | undefined {
  // Keys look like foo@^1.0.0 or "@scope/foo@^1.0.0".
  const unquoted = key.trim().replace(/^"|"$/g, '');
  const at = unquoted.lastIndexOf('@');
  if (at <= 0) {
    return cleanName(unquoted);
  }
  return cleanName(unquoted.slice(0, at));
}

function analyseYarn(text: string): LockAnalysis {
  if (/^__metadata:/m.test(text)) {
    // Yarn Berry (v2+) YAML: not the v1 text format.
    return { ok: false, reason: 'unknown' };
  }
  const entries: Entry[] = [];
  let current: Entry | undefined;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) {
      continue;
    }
    if (!/^\s/.test(line)) {
      // Header: one or more keys ending with a colon.
      const header = line.replace(/:\s*$/, '');
      const firstKey = header.split(/,\s*(?="?[^",]*@)/)[0] ?? header;
      const name = yarnNameFromKey(firstKey);
      current = name ? { name, installScript: false } : undefined;
      if (current) {
        entries.push(current);
      }
      continue;
    }
    if (!current) {
      continue;
    }
    const field = line.trim().match(/^(\w+)\s+"?([^"]*)"?$/);
    if (!field) {
      continue;
    }
    const [, key, value] = field;
    if (key === 'version') {
      current.version = cleanName(value);
    } else if (key === 'resolved') {
      current.resolved = value;
    } else if (key === 'integrity') {
      current.integrity = value.length > 0;
    }
  }
  if (entries.length === 0) {
    return { ok: false, reason: 'malformed' };
  }
  return {
    ok: true,
    health: summarise('yarn', entries, {
      installScriptsKnown: false,
      directKnown: false,
    }),
  };
}

// --- pnpm-lock.yaml (basic packages section) ----------------

function pnpmNameVersion(
  key: string,
): { name: string; version?: string } | undefined {
  // Keys: /foo@1.0.0, /@scope/foo@1.0.0(peer@1), foo@1.0.0.
  const cleaned = key.trim().replace(/^['"]|['"]$/g, '').replace(/^\//, '');
  const withoutPeer = cleaned.replace(/\(.*\)$/, '');
  const at = withoutPeer.lastIndexOf('@');
  if (at <= 0) {
    const name = cleanName(withoutPeer);
    return name ? { name } : undefined;
  }
  const name = cleanName(withoutPeer.slice(0, at));
  if (!name) {
    return undefined;
  }
  return { name, version: cleanName(withoutPeer.slice(at + 1)) };
}

function analysePnpm(text: string): LockAnalysis {
  const entries: Entry[] = [];
  const directNames = new Set<string>();
  let section: 'importers' | 'packages' | 'other' = 'other';
  let inImporterDeps = false;
  let current: Entry | undefined;

  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) {
      continue;
    }
    const indent = line.length - line.trimStart().length;
    const trimmed = line.trim();
    if (indent === 0) {
      section =
        trimmed === 'importers:'
          ? 'importers'
          : trimmed === 'packages:' || trimmed === 'snapshots:'
            ? 'packages'
            : 'other';
      inImporterDeps = false;
      current = undefined;
      continue;
    }
    if (section === 'importers') {
      if (
        /^(?:dependencies|devDependencies|optionalDependencies):$/.test(
          trimmed,
        )
      ) {
        inImporterDeps = true;
        continue;
      }
      if (inImporterDeps) {
        // Direct dependency names sit two levels below the
        // dependencies key; deeper lines are specifier/version.
        const match = trimmed.match(/^['"]?(@?[\w][\w./-]*)['"]?:/);
        if (match && indent <= 6 && !/^(?:specifier|version)$/.test(match[1])) {
          directNames.add(match[1]);
        }
      }
      continue;
    }
    if (section !== 'packages') {
      continue;
    }
    if (indent === 2 && trimmed.endsWith(':')) {
      const parsed = pnpmNameVersion(trimmed.slice(0, -1));
      current = parsed
        ? { name: parsed.name, version: parsed.version, installScript: false }
        : undefined;
      if (current) {
        entries.push(current);
      }
      continue;
    }
    if (!current) {
      continue;
    }
    if (/^requiresBuild:\s*true/.test(trimmed)) {
      current.installScript = true;
    } else if (/^deprecated:/.test(trimmed)) {
      current.deprecated = cleanDeprecated(
        trimmed.replace(/^deprecated:\s*/, '').replace(/^['"]|['"]$/g, ''),
      );
    } else if (/integrity:/.test(trimmed)) {
      current.integrity = true;
    } else {
      const tarball = trimmed.match(/tarball:\s*(\S+)/);
      if (tarball) {
        current.resolved = tarball[1].replace(/^['"]|['"]$/g, '');
      }
    }
  }
  if (entries.length === 0) {
    return { ok: false, reason: 'malformed' };
  }
  const directKnown = directNames.size > 0;
  if (directKnown) {
    for (const entry of entries) {
      entry.direct = directNames.has(entry.name);
    }
  }
  return {
    ok: true,
    health: summarise('pnpm', entries, {
      installScriptsKnown: true,
      directKnown,
    }),
  };
}

/**
 * Analyse one lockfile's text. The file name picks the
 * parser; an unknown name is sniffed only between the
 * three known shapes, never guessed beyond that.
 */
export function analyseLockfile(
  text: string,
  fileName: string,
): LockAnalysis {
  if (text.length > MAX_LOCK_BYTES) {
    return { ok: false, reason: 'oversize' };
  }
  if (!text.trim()) {
    return { ok: false, reason: 'empty' };
  }
  if (fileName === 'package-lock.json') {
    return analyseNpm(text);
  }
  if (fileName === 'yarn.lock') {
    return analyseYarn(text);
  }
  if (fileName === 'pnpm-lock.yaml') {
    return analysePnpm(text);
  }
  return { ok: false, reason: 'unknown' };
}

// --- spoken formatting --------------------------------------

function disclaimer(language: LockLanguage): string {
  return language === 'hi'
    ? 'यह सिर्फ़ local file की offline reading है: कोई vulnerability database check नहीं हुआ, और यह security audit नहीं है।'
    : 'This is an offline reading of the local file only: no vulnerability database was checked, and it is not a security audit.';
}

export function formatNoLockfile(language: LockLanguage = 'en'): string {
  return language === 'hi'
    ? 'Workspace root में कोई lockfile नहीं मिली: package-lock.json, yarn.lock या pnpm-lock.yaml में से कोई नहीं है, इसलिए मैं अंदाज़ा नहीं लगाऊँगा।'
    : 'No lockfile was found in the workspace root: no package-lock.json, yarn.lock or pnpm-lock.yaml, so I will not guess.';
}

export function formatLockFailure(
  reason: 'empty' | 'malformed' | 'oversize' | 'unknown',
  fileName: string,
  language: LockLanguage = 'en',
): string {
  if (language === 'hi') {
    switch (reason) {
      case 'oversize':
        return `${fileName} 5 MB से बड़ी है, इसलिए मैं उसे आधा पढ़कर अंदाज़ा नहीं लगाऊँगा।`;
      case 'empty':
        return `${fileName} खाली है, इसलिए उसमें पढ़ने को कुछ नहीं है।`;
      case 'malformed':
        return `${fileName} ठीक से parse नहीं हुई, इसलिए मैं उसकी dependency health का अंदाज़ा नहीं लगाऊँगा।`;
      default:
        return `${fileName} का format मैं नहीं पहचानता, इसलिए मैं अंदाज़ा नहीं लगाऊँगा।`;
    }
  }
  switch (reason) {
    case 'oversize':
      return `${fileName} is larger than 5 MB, so I will not read part of it and guess.`;
    case 'empty':
      return `${fileName} is empty, so there is nothing to read in it.`;
    case 'malformed':
      return `${fileName} could not be parsed cleanly, so I will not guess at its dependency health.`;
    default:
      return `I do not recognise the format of ${fileName}, so I will not guess.`;
  }
}

function kindLabel(health: LockHealth): string {
  if (health.kind === 'npm') {
    return health.lockfileVersion === undefined
      ? 'npm lockfile'
      : `npm lockfile, lockfileVersion ${health.lockfileVersion}`;
  }
  return health.kind === 'yarn' ? 'yarn.lock version 1' : 'pnpm lockfile';
}

function cappedList(items: string[], cap: number, language: LockLanguage): string {
  const shown = items.slice(0, cap).join(', ');
  const extra = items.length - cap;
  if (extra <= 0) {
    return shown;
  }
  return language === 'hi'
    ? `${shown}, और ${extra} और`
    : `${shown}, and ${extra} more`;
}

export function formatLockHealth(
  health: LockHealth,
  fileName: string,
  language: LockLanguage = 'en',
): string {
  const nonRegistry = health.hosts.filter((h) => !h.registry);
  if (language === 'hi') {
    const parts = [
      `${fileName} (${kindLabel(health)}): कुल ${health.total} packages।`,
    ];
    if (health.directCount !== undefined) {
      parts.push(
        `${health.directCount} direct और ${health.transitiveCount} transitive हैं।`,
      );
    } else {
      parts.push('इस format में direct और transitive का फ़र्क दर्ज नहीं है।');
    }
    parts.push(
      health.duplicates.length === 0
        ? 'कोई package कई versions पर नहीं है।'
        : `${health.duplicates.length} packages कई versions पर हैं।`,
    );
    if (!health.installScriptsKnown) {
      parts.push('yarn.lock में install script की जानकारी दर्ज नहीं होती।');
    } else {
      parts.push(
        health.installScripts.length === 0
          ? 'कोई package install script नहीं चलाता।'
          : `${health.installScripts.length} packages install script चलाते हैं।`,
      );
    }
    if (health.deprecated.length > 0) {
      parts.push(`${health.deprecated.length} packages deprecated दर्ज हैं।`);
    }
    if (health.hosts.length > 0) {
      const hosts = cappedList(
        health.hosts.map((h) => `${h.host} (${h.count})`),
        HOST_CAP,
        language,
      );
      parts.push(`Download hosts: ${hosts}।`);
      if (nonRegistry.length > 0) {
        parts.push(
          `ध्यान दें: ${cappedList(nonRegistry.map((h) => h.host), HOST_CAP, language)} आम registry नहीं है।`,
        );
      }
    }
    if (health.integrityMissing !== undefined && health.integrityMissing > 0) {
      parts.push(
        `${health.integrityMissing} entries में integrity hash दर्ज नहीं है।`,
      );
    }
    parts.push(disclaimer(language));
    return parts.join(' ');
  }
  const parts = [
    `${fileName} (${kindLabel(health)}): ${health.total} packages in total.`,
  ];
  if (health.directCount !== undefined) {
    parts.push(
      `${health.directCount} direct and ${health.transitiveCount} transitive.`,
    );
  } else {
    parts.push('This format does not record direct versus transitive.');
  }
  parts.push(
    health.duplicates.length === 0
      ? 'No package appears at more than one version.'
      : `${health.duplicates.length} ${health.duplicates.length === 1 ? 'package appears' : 'packages appear'} at more than one version.`,
  );
  if (!health.installScriptsKnown) {
    parts.push('yarn.lock does not record install script information.');
  } else {
    parts.push(
      health.installScripts.length === 0
        ? 'No package runs an install script.'
        : `${health.installScripts.length} ${health.installScripts.length === 1 ? 'package runs' : 'packages run'} install scripts.`,
    );
  }
  if (health.deprecated.length > 0) {
    const names = cappedList(
      health.deprecated.map((d) => d.name),
      DEPRECATED_CAP,
      language,
    );
    parts.push(
      `${health.deprecated.length} deprecated ${health.deprecated.length === 1 ? 'package' : 'packages'} recorded: ${names}.`,
    );
  }
  if (health.hosts.length > 0) {
    const hosts = cappedList(
      health.hosts.map((h) => `${h.host} (${h.count})`),
      HOST_CAP,
      language,
    );
    parts.push(`Download hosts: ${hosts}.`);
    if (nonRegistry.length > 0) {
      parts.push(
        `Note: ${cappedList(nonRegistry.map((h) => h.host), HOST_CAP, language)} ${nonRegistry.length === 1 ? 'is' : 'are'} not a usual registry host.`,
      );
    }
  }
  if (health.integrityMissing !== undefined && health.integrityMissing > 0) {
    parts.push(
      `${health.integrityMissing} ${health.integrityMissing === 1 ? 'entry has' : 'entries have'} no integrity hash recorded.`,
    );
  }
  parts.push(disclaimer(language));
  return parts.join(' ');
}

export function formatDuplicatePackages(
  health: LockHealth,
  fileName: string,
  language: LockLanguage = 'en',
): string {
  if (health.duplicates.length === 0) {
    return language === 'hi'
      ? `${fileName} में कोई package कई versions पर नहीं है; कुल ${health.total} packages हैं। ${disclaimer(language)}`
      : `No package in ${fileName} appears at more than one version, out of ${health.total} packages. ${disclaimer(language)}`;
  }
  const items = health.duplicates.map(
    (d) => `${d.name} (${d.versions.join(', ')})`,
  );
  if (language === 'hi') {
    return `${fileName} में ${health.duplicates.length} packages कई versions पर हैं: ${cappedList(items, DUPLICATE_CAP, language)}। ${disclaimer(language)}`;
  }
  return `${health.duplicates.length} ${health.duplicates.length === 1 ? 'package appears' : 'packages appear'} at more than one version in ${fileName}: ${cappedList(items, DUPLICATE_CAP, language)}. ${disclaimer(language)}`;
}

export function formatInstallScripts(
  health: LockHealth,
  fileName: string,
  language: LockLanguage = 'en',
): string {
  if (!health.installScriptsKnown) {
    return language === 'hi'
      ? `yarn.lock में install script की जानकारी दर्ज नहीं होती, इसलिए ${fileName} से मैं यह नहीं बता सकता। ${disclaimer(language)}`
      : `yarn.lock does not record install script information, so I cannot tell from ${fileName}. ${disclaimer(language)}`;
  }
  if (health.installScripts.length === 0) {
    return language === 'hi'
      ? `${fileName} के अनुसार कोई package install script नहीं चलाता। ${disclaimer(language)}`
      : `According to ${fileName}, no package runs an install script. ${disclaimer(language)}`;
  }
  if (language === 'hi') {
    return `${fileName} के अनुसार ${health.installScripts.length} packages install script चलाते हैं: ${cappedList(health.installScripts, SCRIPT_CAP, language)}। Install script install के समय code चलाती है, इसलिए ये नाम जानना ज़रूरी है। ${disclaimer(language)}`;
  }
  return `According to ${fileName}, ${health.installScripts.length} ${health.installScripts.length === 1 ? 'package runs' : 'packages run'} install scripts: ${cappedList(health.installScripts, SCRIPT_CAP, language)}. An install script runs code at install time, which is why these names matter. ${disclaimer(language)}`;
}
