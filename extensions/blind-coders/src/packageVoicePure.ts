/**
 * Packages by voice — pure TypeScript, no VS Code dependency,
 * unit-testable with plain node (see src/test/packageVoice.test.ts).
 * packageVoiceHandlers.ts owns the disk, terminal and process wiring.
 *
 * "List dependencies", "list scripts", "install package lodash" and
 * "check for outdated packages" all need decisions made without
 * touching the disk: what does package.json declare, which package
 * manager does this project use, what exact command installs one
 * spoken package name, and how is an outdated report spoken back?
 *
 * Safety model — installing runs arbitrary code from the registry
 * (install scripts), so voice install is deliberately narrow:
 * - One package at a time, registry name only. URLs, git/file/link/
 *   workspace specs, local paths and version ranges are on the
 *   denylist and refused outright; a spoken "yes" can never run
 *   them. The typed terminal remains the route for exotic specs.
 * - Flags are denylisted too: a spoken name may not smuggle
 *   `--global`, `--force` or any other flag past the read-back.
 *   Global installs are refused — voice installs are project-local.
 *   The one supported option, dev dependency, comes from the phrase
 *   itself ("install lodash as a dev dependency"), never from a
 *   flag inside the name.
 * - The package managers themselves (npm, yarn, pnpm, corepack) are
 *   denylisted by voice: replacing the tool that installs everything
 *   else is a typed-terminal job, not a mishearing away.
 * - Even an allowed install is only a proposal. The handler reads
 *   the exact command back and nothing is typed into the terminal
 *   until a spoken yes (see packageVoiceHandlers.ts), and the
 *   command is re-checked against the terminal denylist at confirm
 *   time as a second guard.
 * - "Check for outdated packages" only reports. It never updates
 *   anything; updating one package is the same confirmed install.
 *
 * This is a guardrail against mishearing, not a malware scanner: it
 * cannot tell a typosquatted name from the real one, which is why
 * the exact name and command are always read back before running.
 */

export type PackageManager = 'npm' | 'yarn' | 'pnpm';

export interface PackageEntry {
  name: string;
  version: string;
}

export interface PackageInfo {
  /** The project's own name from package.json, when declared. */
  name?: string;
  /** Raw `packageManager` field, e.g. "pnpm@9.1.0". */
  packageManagerField?: string;
  dependencies: PackageEntry[];
  devDependencies: PackageEntry[];
  scripts: PackageEntry[];
}

/** How long an install proposal stays answerable by a bare "yes". */
export const PACKAGE_INSTALL_CONFIRM_TTL_MS = 120_000;

export function isPackageInstallConfirmExpired(
  proposedAt: number,
  now: number,
): boolean {
  return now - proposedAt > PACKAGE_INSTALL_CONFIRM_TTL_MS;
}

/** Most entries one spoken list names before summarising the rest. */
export const MAX_SPOKEN_PACKAGE_ENTRIES = 10;

function sortedEntries(value: unknown): PackageEntry[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return [];
  }
  return Object.entries(value as Record<string, unknown>)
    .filter(([, version]) => typeof version === 'string')
    .map(([name, version]) => ({ name, version: version as string }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Parse package.json text into the parts voice commands speak.
 * Returns undefined for invalid JSON or a non-object document — the
 * handler says so honestly instead of inventing an empty project.
 * Non-string version values are dropped, never spoken as objects.
 */
export function parsePackageJson(text: string): PackageInfo | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return undefined;
  }
  const pkg = parsed as Record<string, unknown>;
  return {
    name: typeof pkg.name === 'string' && pkg.name ? pkg.name : undefined,
    packageManagerField:
      typeof pkg.packageManager === 'string' && pkg.packageManager
        ? pkg.packageManager
        : undefined,
    dependencies: sortedEntries(pkg.dependencies),
    devDependencies: sortedEntries(pkg.devDependencies),
    scripts: sortedEntries(pkg.scripts),
  };
}

export interface PackageManagerDetection {
  /** The manager voice commands may drive, when it is a supported one. */
  manager?: PackageManager;
  /** What was actually detected, e.g. "bun", when unsupported. */
  detected?: string;
  source: 'packageManager' | 'lockfile' | 'default';
}

const LOCKFILE_MANAGERS: Record<string, string> = {
  'package-lock.json': 'npm',
  'npm-shrinkwrap.json': 'npm',
  'yarn.lock': 'yarn',
  'pnpm-lock.yaml': 'pnpm',
  'bun.lockb': 'bun',
  'bun.lock': 'bun',
};

function supportedManager(name: string): PackageManager | undefined {
  return name === 'npm' || name === 'yarn' || name === 'pnpm'
    ? name
    : undefined;
}

/**
 * Which package manager this project uses. The declared
 * `packageManager` field wins (it is the project's own statement),
 * then the lockfile present at the root, then npm as the stated
 * default. A detected but unsupported manager (bun) is reported as
 * such — silently driving it with npm would corrupt its lockfile.
 * When several lockfiles exist, the first in npm/yarn/pnpm order
 * wins; the spoken proposal always names the manager, so a wrong
 * guess is heard before anything runs.
 */
export function detectPackageManager(
  info: PackageInfo | undefined,
  lockfiles: string[],
): PackageManagerDetection {
  const field = info?.packageManagerField?.trim().toLowerCase();
  if (field) {
    const name = field.split('@')[0];
    return {
      manager: supportedManager(name),
      detected: name,
      source: 'packageManager',
    };
  }
  const present = new Set(lockfiles.map((file) => file.toLowerCase()));
  for (const lockfile of Object.keys(LOCKFILE_MANAGERS)) {
    if (present.has(lockfile)) {
      const name = LOCKFILE_MANAGERS[lockfile];
      return {
        manager: supportedManager(name),
        detected: name,
        source: 'lockfile',
      };
    }
  }
  return { manager: 'npm', detected: 'npm', source: 'default' };
}

function spokenEntries(entries: PackageEntry[], withVersion: boolean): string {
  const shown = entries.slice(0, MAX_SPOKEN_PACKAGE_ENTRIES);
  const parts = shown.map((entry) =>
    withVersion ? `${entry.name} ${entry.version}` : entry.name,
  );
  const rest = entries.length - shown.length;
  if (rest > 0) {
    parts.push(`and ${rest} more`);
  }
  return parts.join(', ');
}

export type DependencyKind = 'dependencies' | 'devDependencies' | 'all';

/** "List dependencies" — counts plus names and declared versions. */
export function formatDependencies(
  info: PackageInfo,
  kind: DependencyKind = 'all',
): string {
  const project = info.name ? ` in ${info.name}` : '';
  if (kind === 'dependencies' || kind === 'devDependencies') {
    const entries = info[kind];
    const label = kind === 'dependencies' ? 'dependencies' : 'dev dependencies';
    if (entries.length === 0) {
      return `No ${label} declared${project}. Say "install package" plus a name to add one.`;
    }
    const noun = entries.length === 1 ? label.replace(/ies$/, 'y') : label;
    return `${entries.length} ${noun}${project}: ${spokenEntries(entries, true)}.`;
  }
  if (info.dependencies.length === 0 && info.devDependencies.length === 0) {
    return `No dependencies declared${project}. Say "install package" plus a name to add one.`;
  }
  const parts = [
    `${info.dependencies.length} dependencies and ${info.devDependencies.length} dev dependencies${project}.`,
  ];
  if (info.dependencies.length > 0) {
    parts.push(`Dependencies: ${spokenEntries(info.dependencies, true)}.`);
  }
  if (info.devDependencies.length > 0) {
    parts.push(
      `Dev dependencies: ${spokenEntries(info.devDependencies, true)}.`,
    );
  }
  return parts.join(' ');
}

/** "List scripts" — script names with what each one runs, clipped. */
export function formatScripts(info: PackageInfo): string {
  const project = info.name ? ` in ${info.name}` : '';
  if (info.scripts.length === 0) {
    return `No scripts declared${project} in package.json.`;
  }
  const shown = info.scripts.slice(0, MAX_SPOKEN_PACKAGE_ENTRIES);
  const parts = shown.map((script) => {
    const command =
      script.version.length > 60
        ? `${script.version.slice(0, 60)}…`
        : script.version;
    return `${script.name}: ${command}`;
  });
  const rest = info.scripts.length - shown.length;
  if (rest > 0) {
    parts.push(`and ${rest} more`);
  }
  const noun = info.scripts.length === 1 ? 'script' : 'scripts';
  return (
    `${info.scripts.length} ${noun}${project}: ${parts.join('. ')}. ` +
    'Say "run command" plus the command to run one in the terminal.'
  );
}

/** Where a package is already declared, if it is. */
export function findDeclaredPackage(
  info: PackageInfo,
  name: string,
): { kind: 'dependencies' | 'devDependencies'; version: string } | undefined {
  const wanted = name.toLowerCase();
  const dep = info.dependencies.find(
    (entry) => entry.name.toLowerCase() === wanted,
  );
  if (dep) {
    return { kind: 'dependencies', version: dep.version };
  }
  const dev = info.devDependencies.find(
    (entry) => entry.name.toLowerCase() === wanted,
  );
  if (dev) {
    return { kind: 'devDependencies', version: dev.version };
  }
  return undefined;
}

/**
 * Turn a spoken package spec into its written form: "at types slash
 * node" is "@types/node", "react dash native" is "react-native",
 * "socket dot io" is "socket.io", "lodash at latest" and "lodash
 * version 4.17.21" are "lodash@latest" / "lodash@4.17.21". Anything
 * else is lowercased and left for validateInstallSpec to judge —
 * in particular leftover spaces mean more than one word was spoken,
 * which is refused there rather than guessed into a hyphen.
 */
export function normalizeSpokenPackageSpec(raw: string): string {
  let spec = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  spec = spec.replace(/^(?:the package|package)\s+/, '');
  // "lodash version 4.17.21" / "lodash at version 4.17.21".
  spec = spec.replace(/\s+(?:at\s+)?version\s+/, '@');
  // A leading spoken "at" is the scope marker; a later one is the
  // version separator ("lodash at latest"). Handle the scope first
  // so "@types node at 20" keeps both.
  const scoped = spec.startsWith('at ');
  if (scoped) {
    spec = `@${spec.slice(3)}`;
  }
  spec = spec.replace(/\s+at\s+/, '@');
  spec = spec
    .replace(/\s+slash\s+/g, '/')
    .replace(/\s+dash\s+/g, '-')
    .replace(/\s+dot\s+/g, '.')
    .replace(/\s+underscore\s+/g, '_');
  return spec.trim();
}

export type InstallSpecResult =
  | { ok: true; name: string; version?: string; spec: string }
  | { ok: false; reason: string };

/** Names voice install never touches, however clearly spoken. */
const DENYLISTED_PACKAGE_NAMES = new Set([
  'npm',
  'yarn',
  'pnpm',
  'corepack',
  'node_modules',
  'favicon.ico',
]);

const PACKAGE_NAME_PATTERN =
  /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const EXACT_VERSION_PATTERN =
  /^\d+(\.\d+){0,2}(-[0-9a-z]+(\.[0-9a-z]+)*)?(\+[0-9a-z]+(\.[0-9a-z]+)*)?$/;
const DIST_TAG_PATTERN = /^[a-z][a-z0-9._-]*$/;

/**
 * Judge one spoken install spec against the denylist. Only a plain
 * registry name, optionally scoped, with an optional exact version
 * or dist-tag, is allowed. Everything else — shell metacharacters,
 * flags, global installs, URLs, git/file/link/workspace specs,
 * local paths, version ranges, several packages at once — is
 * refused with a spoken reason. Refusal is final: no confirmation
 * flow exists for a denylisted spec.
 */
export function validateInstallSpec(raw: string): InstallSpecResult {
  const spoken = raw.trim().toLowerCase();
  if (!spoken) {
    return { ok: false, reason: 'no package name was given' };
  }
  if (/[\u0000-\u001f\u007f]/.test(spoken)) {
    return { ok: false, reason: 'the name contains control characters' };
  }
  if (/\b(globally|global)\b/.test(spoken)) {
    return {
      ok: false,
      reason:
        'voice installs are project-local only, never global; use the typed terminal for a global install',
    };
  }
  if (/(^|\s)-/.test(spoken)) {
    return {
      ok: false,
      reason:
        'flags are not allowed in a spoken package name; say "as a dev dependency" for a dev install',
    };
  }
  if (
    spoken.includes('://') ||
    /^(git\+|git:|github:|gitlab:|bitbucket:|file:|link:|workspace:|portal:|npm:|http:|https:|ftp:)/.test(
      spoken,
    )
  ) {
    return {
      ok: false,
      reason:
        'only registry package names can be installed by voice, not URLs or git, file or workspace specs; use the typed terminal for those',
    };
  }
  if (
    spoken.startsWith('./') ||
    spoken.startsWith('../') ||
    spoken.startsWith('/') ||
    spoken.startsWith('~') ||
    /^[a-z]:[\\/]/.test(spoken) ||
    spoken.includes('..')
  ) {
    return {
      ok: false,
      reason:
        'only registry package names can be installed by voice, not local paths; use the typed terminal for those',
    };
  }
  if (/[;&|><`$\\"'(){}[\]!#*]/.test(spoken)) {
    return {
      ok: false,
      reason: 'the name contains shell characters I will not type by voice',
    };
  }
  const spec = normalizeSpokenPackageSpec(spoken);
  if (spec.includes(' ')) {
    return {
      ok: false,
      reason:
        'that sounded like more than one package; install one package at a time, and say "dash" inside a name, like "react dash native"',
    };
  }
  const at = spec.lastIndexOf('@');
  const name = at > 0 ? spec.slice(0, at) : spec;
  const version = at > 0 ? spec.slice(at + 1) : undefined;
  if (DENYLISTED_PACKAGE_NAMES.has(name)) {
    return {
      ok: false,
      reason: `"${name}" is on the voice denylist; use the typed terminal if you really mean to install it`,
    };
  }
  if (
    name.length > 214 ||
    !PACKAGE_NAME_PATTERN.test(name) ||
    name.endsWith('.') ||
    name.includes('..')
  ) {
    return {
      ok: false,
      reason: `"${name}" does not look like a package name`,
    };
  }
  if (
    version !== undefined &&
    !EXACT_VERSION_PATTERN.test(version) &&
    !DIST_TAG_PATTERN.test(version)
  ) {
    return {
      ok: false,
      reason:
        'only an exact version or a tag like "latest" can be spoken; version ranges need the typed terminal',
    };
  }
  return { ok: true, name, version, spec };
}

/** The exact install command for the detected manager. */
export function buildInstallCommand(
  manager: PackageManager,
  spec: string,
  dev: boolean,
): string {
  switch (manager) {
    case 'yarn':
      return `yarn add ${spec}${dev ? ' --dev' : ''}`;
    case 'pnpm':
      return `pnpm add ${spec}${dev ? ' -D' : ''}`;
    case 'npm':
      return `npm install ${spec}${dev ? ' --save-dev' : ''}`;
  }
}

/** Fixed argument list for the outdated check — never user input. */
export function outdatedArgs(manager: PackageManager): string[] {
  return manager === 'pnpm'
    ? ['outdated', '--format', 'json']
    : ['outdated', '--json'];
}

/** The outdated command as spoken, e.g. "npm outdated --json". */
export function outdatedCommand(manager: PackageManager): string {
  return `${manager} ${outdatedArgs(manager).join(' ')}`;
}

export interface OutdatedEntry {
  name: string;
  current?: string;
  wanted?: string;
  latest?: string;
  /** "dependencies" / "devDependencies" when the manager reports it. */
  type?: string;
}

function outdatedEntry(
  name: string,
  value: Record<string, unknown>,
): OutdatedEntry {
  const pick = (key: string): string | undefined =>
    typeof value[key] === 'string' && value[key]
      ? (value[key] as string)
      : undefined;
  return {
    name,
    current: pick('current'),
    wanted: pick('wanted'),
    latest: pick('latest'),
    type: pick('type'),
  };
}

/**
 * Parse an outdated report. npm and pnpm print one JSON object keyed
 * by package name; yarn (classic) prints newline-delimited JSON
 * whose table rows are [name, current, wanted, latest, type, url].
 * Unparseable output yields no entries — the handler distinguishes
 * "nothing outdated" from "could not read the report" by exit code
 * and emptiness, and says which happened.
 */
export function parseOutdatedOutput(
  manager: PackageManager,
  stdout: string,
): OutdatedEntry[] {
  const text = stdout.trim();
  if (!text) {
    return [];
  }
  if (manager === 'yarn') {
    const entries: OutdatedEntry[] = [];
    for (const line of text.split(/\r?\n/)) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      const record = parsed as {
        type?: string;
        data?: { body?: unknown[] };
      };
      if (record?.type !== 'table' || !Array.isArray(record.data?.body)) {
        continue;
      }
      for (const row of record.data.body) {
        if (!Array.isArray(row) || typeof row[0] !== 'string') {
          continue;
        }
        const cell = (index: number): string | undefined =>
          typeof row[index] === 'string' && row[index]
            ? (row[index] as string)
            : undefined;
        entries.push({
          name: row[0],
          current: cell(1),
          wanted: cell(2),
          latest: cell(3),
          type: cell(4),
        });
      }
    }
    return entries.sort((a, b) => a.name.localeCompare(b.name));
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return [];
  }
  return Object.entries(parsed as Record<string, unknown>)
    .filter(
      (entry): entry is [string, Record<string, unknown>] =>
        Boolean(entry[1]) &&
        typeof entry[1] === 'object' &&
        !Array.isArray(entry[1]),
    )
    .map(([name, value]) => outdatedEntry(name, value))
    // An npm error report ({"error": {...}}) is not a package: an
    // entry with no version information at all is dropped, so the
    // handler reports the failed check instead of a phantom package.
    .filter((entry) => entry.current || entry.wanted || entry.latest)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** True when latest is a different major version than current. */
export function isMajorJump(
  current: string | undefined,
  latest: string | undefined,
): boolean {
  const major = (version: string | undefined): number | undefined => {
    const match = version?.match(/^(\d+)\./);
    return match ? Number(match[1]) : undefined;
  };
  const from = major(current);
  const to = major(latest);
  return from !== undefined && to !== undefined && to > from;
}

/** The outdated report, spoken. Reporting only — nothing updates. */
export function formatOutdated(
  entries: OutdatedEntry[],
  manager: PackageManager,
): string {
  if (entries.length === 0) {
    return `All packages are up to date, according to ${manager}.`;
  }
  const shown = entries.slice(0, MAX_SPOKEN_PACKAGE_ENTRIES);
  const parts = shown.map((entry) => {
    const from = entry.current ?? 'not installed';
    const to = entry.latest ?? entry.wanted ?? 'a newer version';
    const wanted =
      entry.wanted && entry.latest && entry.wanted !== entry.latest
        ? `, wanted ${entry.wanted}`
        : '';
    const dev = entry.type === 'devDependencies' ? ', dev' : '';
    return `${entry.name} ${from} to ${to}${wanted}${dev}`;
  });
  const rest = entries.length - shown.length;
  if (rest > 0) {
    parts.push(`and ${rest} more`);
  }
  const majors = entries.filter((entry) =>
    isMajorJump(entry.current, entry.latest),
  ).length;
  const noun = entries.length === 1 ? 'package is' : 'packages are';
  const majorNote =
    majors > 0
      ? ` ${majors} ${majors === 1 ? 'is a' : 'are'} major version ${majors === 1 ? 'jump' : 'jumps'}, which can break things.`
      : '';
  return (
    `${entries.length} ${noun} outdated: ${parts.join('. ')}.${majorNote} ` +
    'Nothing was updated. Say "install package" plus a name to update one, with confirmation.'
  );
}
