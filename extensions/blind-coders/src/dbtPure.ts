/**
 * dbt project reader — pure TypeScript, no VS Code dependency.
 *
 * A dbt project is declared in dbt_project.yml: its name, the
 * profile it uses, where its models live, per-folder
 * materialization defaults, and vars. This module turns that
 * file (plus model file names and packages.yml, gathered by the
 * handler) into spoken answers: explain the project, list its
 * models, or say which packages it uses.
 *
 * Parsing reuses jsonNavPure's YAML scanner (parseDataDocument),
 * the same focused-YAML approach as the Ansible and GitLab CI
 * readers, so malformed-YAML line numbers behave exactly as
 * JSON/YAML key navigation does. No new dependency. YAML anchors
 * and merge keys are not resolved (same limit as the other
 * readers).
 *
 * Read-only and offline: dbt is never run, no warehouse is ever
 * connected to, and Jinja is never evaluated — a templated value
 * collapses to the word "template". The credentials file that
 * holds the named profile (profiles.yml, usually in the home
 * folder) is NEVER opened or read; only the profile name from
 * dbt_project.yml is spoken, and where its credentials live is
 * named, not read. Var values are never spoken — names only.
 * Model SQL is not parsed or spoken: only a literal
 * materialized='…' inside a config(…) block is looked at, and
 * nothing beyond that config segment. Asked in Hindi, answers
 * are spoken in Hindi (Devanagari), names and paths staying as
 * written in the files.
 */

import { parseDataDocument } from './jsonNavPure';
import type { DataNode } from './jsonNavPure';

export type DbtLanguage = 'en' | 'hi';

/** One .sql model the handler found, by file name only. */
export interface DbtModel {
  /** File name without the .sql extension. */
  name: string;
  /** Folder relative to the project root, e.g. models/staging. */
  folder: string;
  /** Literal config(materialized='…') value, when cheaply found. */
  materialized?: string;
}

/** File count for one resource directory kind. */
export interface DbtDirectoryCount {
  kind: 'seeds' | 'snapshots' | 'tests' | 'analyses';
  /** Configured path(s) as written, e.g. seeds. */
  paths: string[];
  /** Files counted; undefined when no such directory was found. */
  count?: number;
  /** The scan stopped at its cap, so the count is a floor. */
  truncated?: boolean;
}

/** What the handler gathered beside dbt_project.yml itself. */
export interface DbtContext {
  models?: DbtModel[];
  /** Total models found; may exceed models.length when capped. */
  modelsTotal?: number;
  /** The model scan stopped at its cap. */
  modelsTruncated?: boolean;
  counts?: DbtDirectoryCount[];
  /** Configured paths outside the workspace, named not scanned. */
  unscannedPaths?: string[];
  /** packages.yml text beside the project file, when read. */
  packagesText?: string;
  packagesName?: string;
  /** packages.yml exists but is over one megabyte. */
  packagesTooLarge?: boolean;
  /** No packages.yml beside the project file. */
  packagesMissing?: boolean;
}

export interface DbtMaterializationDefault {
  /** Config scope as written, e.g. analytics/staging. */
  scope: string;
  materialized: string;
}

export interface DbtProjectInfo {
  name?: string;
  version?: string;
  profile?: string;
  requireDbtVersion?: string;
  modelPaths: string[];
  modelPathsWritten: boolean;
  seedPaths: string[];
  snapshotPaths: string[];
  testPaths: string[];
  analysisPaths: string[];
  varNames: string[];
  materializations: DbtMaterializationDefault[];
}

export type DbtParse =
  | { ok: true; info: DbtProjectInfo }
  | { ok: false; error: string; line?: number };

export interface DbtPackage {
  /** Spoken label, e.g. dbt-labs/dbt_utils or a git host only. */
  label: string;
  version?: string;
  kind: 'hub' | 'git' | 'local' | 'tarball';
}

export const DBT_MODEL_CAP = 12;
export const DBT_NAME_CAP = 10;
export const DBT_PACKAGE_CAP = 12;
export const DBT_SCAN_CAP = 200;
export const DBT_MAX_BYTES = 1024 * 1024;

/** The project file names discovery looks for. */
export function isDbtProjectName(fileName: string): boolean {
  const base = fileName.split(/[\\/]/).pop()?.toLowerCase() ?? '';
  return base === 'dbt_project.yml' || base === 'dbt_project.yaml';
}

function child(
  node: DataNode | undefined,
  key: string,
): DataNode | undefined {
  return node?.children.find((entry) => entry.key === key);
}

function scalarOf(node: DataNode | undefined): string | undefined {
  if (!node || node.valueKind === 'object' || node.valueKind === 'array') {
    return undefined;
  }
  const value = node.scalar?.trim();
  return value && value !== 'null' && value !== '~' ? value : undefined;
}

function stringList(node: DataNode | undefined): string[] {
  if (!node) {
    return [];
  }
  if (node.valueKind === 'array') {
    return node.children
      .map((entry) => scalarOf(entry))
      .filter((value): value is string => Boolean(value));
  }
  const single = scalarOf(node);
  return single ? [single] : [];
}

/**
 * A value safe to speak: Jinja templates collapse to the word
 * "template" (their contents, env_var names included, are never
 * expanded or read out), URL query strings (which can carry
 * tokens) are dropped, length capped.
 */
function spokenSafe(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  const cleaned = value
    .replace(/\{\{[^}]*\}\}/g, 'template')
    .replace(/\{%[^%]*%\}/g, 'template')
    .replace(/([?&][^\s]*)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return undefined;
  }
  return cleaned.length > 80 ? `${cleaned.slice(0, 80)}…` : cleaned;
}

function spokenList(values: string[]): string[] {
  return values
    .map((value) => spokenSafe(value))
    .filter((value): value is string => Boolean(value));
}

function joinSpoken(items: string[], language: DbtLanguage): string {
  if (items.length <= 1) {
    return items[0] ?? '';
  }
  const and = language === 'hi' ? 'और' : 'and';
  return `${items.slice(0, -1).join(', ')} ${and} ${items[items.length - 1]}`;
}

function cappedList(
  items: string[],
  cap: number,
  language: DbtLanguage,
): string {
  if (items.length <= cap) {
    return joinSpoken(items, language);
  }
  const rest = items.length - cap;
  const tail = language === 'hi' ? `और बाकी ${rest}` : `and ${rest} more`;
  return `${items.slice(0, cap).join(', ')}, ${tail}`;
}

function parseRoot(
  text: string,
): DataNode | { error: string; line?: number } {
  const parsed = parseDataDocument(text, 'yaml');
  if (!parsed.ok) {
    return { error: parsed.error, line: parsed.line };
  }
  return parsed.root;
}

function pathsOf(
  root: DataNode,
  keys: string[],
  fallback: string,
): { paths: string[]; written: boolean } {
  for (const key of keys) {
    const paths = spokenList(stringList(child(root, key)));
    if (paths.length > 0) {
      return { paths, written: true };
    }
  }
  return { paths: [fallback], written: false };
}

/**
 * Per-folder materialization defaults under models:: every
 * mapping that sets +materialized (or the older bare
 * materialized) is recorded with its scope path, capped by the
 * caller when spoken. Templated values are not literal defaults
 * and are skipped rather than guessed at.
 */
function materializationsOf(
  node: DataNode | undefined,
  scope: string[],
  into: DbtMaterializationDefault[],
  depth: number,
): void {
  if (node?.valueKind !== 'object' || depth > 6 || into.length >= 40) {
    return;
  }
  for (const entry of node.children) {
    if (!entry.key) {
      continue;
    }
    if (entry.key === '+materialized' || entry.key === 'materialized') {
      const value = scalarOf(entry);
      if (value && /^[a-z][a-z_]*$/i.test(value)) {
        into.push({
          scope: scope.length > 0 ? scope.join('/') : 'models',
          materialized: value.toLowerCase(),
        });
      }
      continue;
    }
    if (entry.key.startsWith('+')) {
      continue;
    }
    materializationsOf(entry, [...scope, entry.key], into, depth + 1);
  }
}

export function parseDbtProject(text: string): DbtParse {
  const root = parseRoot(text);
  if ('error' in root) {
    return { ok: false, error: root.error, line: root.line };
  }
  if (root.valueKind !== 'object') {
    return {
      ok: false,
      error: 'the top level is not a mapping of project settings',
      line: root.line,
    };
  }
  const modelPaths = pathsOf(root, ['model-paths', 'source-paths'], 'models');
  const vars = child(root, 'vars');
  const materializations: DbtMaterializationDefault[] = [];
  materializationsOf(child(root, 'models'), [], materializations, 0);
  const requireList = spokenList(
    stringList(child(root, 'require-dbt-version')),
  );
  return {
    ok: true,
    info: {
      name: spokenSafe(scalarOf(child(root, 'name'))),
      version: spokenSafe(scalarOf(child(root, 'version'))),
      profile: spokenSafe(scalarOf(child(root, 'profile'))),
      requireDbtVersion:
        requireList.length > 0 ? requireList.join(', ') : undefined,
      modelPaths: modelPaths.paths,
      modelPathsWritten: modelPaths.written,
      seedPaths: pathsOf(root, ['seed-paths', 'data-paths'], 'seeds').paths,
      snapshotPaths: pathsOf(root, ['snapshot-paths'], 'snapshots').paths,
      testPaths: pathsOf(root, ['test-paths'], 'tests').paths,
      analysisPaths: pathsOf(root, ['analysis-paths'], 'analyses').paths,
      // Var NAMES only; values are never read into the info.
      varNames:
        vars?.valueKind === 'object'
          ? vars.children
              .map((entry) => entry.key)
              .filter((key): key is string => Boolean(key))
          : [],
      materializations,
    },
  };
}

/**
 * The literal materialization from a model's config(…) block,
 * or undefined. Only the config segment near the top of the
 * file is inspected — nothing beyond it is read, the SQL is
 * never parsed or spoken, and a templated or computed value
 * (materialized=var(…)) is not guessed at.
 */
export function dbtModelMaterialization(
  sqlText: string,
): string | undefined {
  const head = sqlText.slice(0, 4000);
  const configAt = head.search(/\bconfig\s*\(/);
  if (configAt < 0) {
    return undefined;
  }
  let segment = head.slice(configAt, configAt + 1000);
  const close = segment.indexOf('}}');
  if (close >= 0) {
    segment = segment.slice(0, close);
  }
  const match =
    /\bmaterialized\s*=\s*(['"])([a-z][a-z_]*)\1/i.exec(segment);
  return match ? match[2].toLowerCase() : undefined;
}

/**
 * Host only from a git/tarball URL: scheme, userinfo, path,
 * port and query (any of which can carry a token) are dropped.
 * Handles https://…, ssh://git@…, and git@host:org/repo forms.
 */
export function dbtUrlHost(url: string): string | undefined {
  const trimmed = url.trim();
  const scp = /^[^/@\s]+@([^/:\s]+):/.exec(trimmed);
  if (scp && !trimmed.includes('://')) {
    return spokenSafe(scp[1]);
  }
  const withoutScheme = trimmed.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  const authority = withoutScheme.split(/[/?#]/)[0];
  const host = authority.split('@').at(-1)?.split(':')[0];
  return host ? spokenSafe(host) : undefined;
}

/**
 * Package entries from packages.yml: hub packages by name and
 * version, git/tarball packages by host only, local packages by
 * their relative path. Undefined when the YAML is malformed or
 * the shape is not a packages list at all.
 */
export function parseDbtPackages(
  text: string,
): DbtPackage[] | undefined {
  const root = parseRoot(text);
  if ('error' in root) {
    return undefined;
  }
  const list =
    root.valueKind === 'array' ? root : child(root, 'packages');
  if (list?.valueKind !== 'array') {
    return undefined;
  }
  const packages: DbtPackage[] = [];
  for (const item of list.children) {
    if (item.valueKind !== 'object') {
      continue;
    }
    const versions = spokenList(stringList(child(item, 'version')));
    const version =
      versions.length > 0 ? versions.join(', ') : undefined;
    const hub = spokenSafe(scalarOf(child(item, 'package')));
    const git = scalarOf(child(item, 'git'));
    const tarball = scalarOf(child(item, 'tarball'));
    const local = spokenSafe(scalarOf(child(item, 'local')));
    if (hub) {
      packages.push({ label: hub, version, kind: 'hub' });
    } else if (git) {
      const host = dbtUrlHost(git);
      packages.push({
        label: host ?? 'unknown host',
        version:
          version ??
          spokenSafe(scalarOf(child(item, 'revision'))),
        kind: 'git',
      });
    } else if (tarball) {
      const host = dbtUrlHost(tarball);
      packages.push({
        label: host ?? 'unknown host',
        version,
        kind: 'tarball',
      });
    } else if (local) {
      packages.push({ label: local, version, kind: 'local' });
    }
  }
  return packages;
}

function readOnlyTail(language: DbtLanguage): string {
  return language === 'hi'
    ? 'मैंने dbt नहीं चलाया और किसी warehouse से connect नहीं किया; Jinja कभी evaluate नहीं होता। यह सिर्फ़ पढ़ना है, offline।'
    : 'I did not run dbt or connect to a warehouse; Jinja is never evaluated. This is read-only and offline.';
}

function unreadableSentence(
  fileName: string,
  error: string,
  line: number | undefined,
  language: DbtLanguage,
): string {
  return language === 'hi'
    ? `${fileName} पढ़ा नहीं जा सका: malformed YAML${line !== undefined ? `, line ${line + 1} पर` : ''} (${error})। ${readOnlyTail(language)}`
    : `${fileName} is unreadable: malformed YAML${line !== undefined ? ` at line ${line + 1}` : ''}: ${error}. ${readOnlyTail(language)}`;
}

function unscannedSentence(
  context: DbtContext,
  language: DbtLanguage,
): string | undefined {
  if (!context.unscannedPaths || context.unscannedPaths.length === 0) {
    return undefined;
  }
  const paths = cappedList(
    context.unscannedPaths,
    DBT_NAME_CAP,
    language,
  );
  return language === 'hi'
    ? `Workspace के बाहर के paths scan नहीं किए: ${paths}।`
    : `Paths outside the workspace were not scanned: ${paths}.`;
}

export function formatDbtExplain(
  text: string,
  language: DbtLanguage,
  fileName: string,
  context: DbtContext = {},
): string {
  const hi = language === 'hi';
  const parsed = parseDbtProject(text);
  if (!parsed.ok) {
    return unreadableSentence(
      fileName,
      parsed.error,
      parsed.line,
      language,
    );
  }
  const { info } = parsed;
  const parts: string[] = [];
  const named = info.name
    ? hi
      ? `${fileName} एक dbt project है, नाम ${info.name}`
      : `${fileName} is a dbt project named ${info.name}`
    : hi
      ? `${fileName} एक dbt project है, जिसका नाम नहीं लिखा`
      : `${fileName} is a dbt project with no name written`;
  const versionBit = info.version
    ? hi
      ? `, version ${info.version}`
      : `, version ${info.version}`
    : '';
  parts.push(`${named}${versionBit}${hi ? '।' : '.'}`);
  if (info.profile) {
    parts.push(
      hi
        ? `Profile ${info.profile} है; उस profile के credentials profiles.yml में रहते हैं, जिसे मैं कभी खोलता या पढ़ता नहीं।`
        : `It uses profile ${info.profile}; that profile's credentials live in profiles.yml, which I never open or read.`,
    );
  } else {
    parts.push(
      hi
        ? 'इसमें कोई profile नहीं लिखा है।'
        : 'No profile is named in it.',
    );
  }
  parts.push(
    hi
      ? `Model paths: ${cappedList(info.modelPaths, DBT_NAME_CAP, language)}${info.modelPathsWritten ? '' : ' (default, लिखा नहीं है)'}।`
      : `Model paths: ${cappedList(info.modelPaths, DBT_NAME_CAP, language)}${info.modelPathsWritten ? '' : ' (the default, not written)'}.`,
  );
  if (info.materializations.length > 0) {
    const defaults = info.materializations.map((entry) =>
      hi
        ? `${entry.scope}: ${entry.materialized}`
        : `${entry.scope} is ${entry.materialized}`,
    );
    parts.push(
      hi
        ? `Materialization defaults: ${cappedList(defaults, DBT_NAME_CAP, language)}।`
        : `Materialization defaults: ${cappedList(defaults, DBT_NAME_CAP, language)}.`,
    );
  } else {
    parts.push(
      hi
        ? 'कोई materialization default नहीं लिखा है।'
        : 'No materialization defaults are set.',
    );
  }
  if (info.varNames.length > 0) {
    parts.push(
      hi
        ? `Vars के नाम: ${cappedList(info.varNames, DBT_NAME_CAP, language)} (values नहीं पढ़ीं)।`
        : `Var names: ${cappedList(info.varNames, DBT_NAME_CAP, language)} (values not read).`,
    );
  } else {
    parts.push(hi ? 'कोई vars नहीं लिखे हैं।' : 'No vars are declared.');
  }
  if (context.modelsTotal !== undefined) {
    parts.push(
      hi
        ? `Models मिले: ${context.modelsTruncated ? 'कम से कम ' : ''}${context.modelsTotal}।`
        : `Models found: ${context.modelsTruncated ? 'at least ' : ''}${context.modelsTotal}.`,
    );
  }
  if (context.counts && context.counts.length > 0) {
    const bits = context.counts.map((entry) => {
      const label = entry.paths.join(', ');
      if (entry.count === undefined) {
        return hi
          ? `${entry.kind} (${label}): directory नहीं मिली`
          : `${entry.kind} (${label}): no directory found`;
      }
      return hi
        ? `${entry.kind} (${label}): ${entry.truncated ? 'कम से कम ' : ''}${entry.count}`
        : `${entry.kind} (${label}): ${entry.truncated ? 'at least ' : ''}${entry.count}`;
    });
    parts.push(
      hi
        ? `Directory के हिसाब से गिनती: ${bits.join('; ')}।`
        : `Counts by directory: ${bits.join('; ')}.`,
    );
  }
  if (info.requireDbtVersion) {
    parts.push(
      hi
        ? `इसके लिए dbt version चाहिए: ${info.requireDbtVersion}।`
        : `It requires dbt version ${info.requireDbtVersion}.`,
    );
  }
  const unscanned = unscannedSentence(context, language);
  if (unscanned) {
    parts.push(unscanned);
  }
  parts.push(readOnlyTail(language));
  return parts.join(' ');
}

export function formatDbtModels(
  text: string,
  language: DbtLanguage,
  fileName: string,
  context: DbtContext = {},
): string {
  const hi = language === 'hi';
  const parsed = parseDbtProject(text);
  if (!parsed.ok) {
    return unreadableSentence(
      fileName,
      parsed.error,
      parsed.line,
      language,
    );
  }
  const models = [...(context.models ?? [])].sort(
    (a, b) =>
      a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name),
  );
  const total = context.modelsTotal ?? models.length;
  const parts: string[] = [];
  if (total === 0) {
    parts.push(
      hi
        ? `${cappedList(parsed.info.modelPaths, DBT_NAME_CAP, language)} के नीचे कोई .sql model नहीं मिला।`
        : `No .sql models were found under ${cappedList(parsed.info.modelPaths, DBT_NAME_CAP, language)}.`,
    );
  } else {
    const shown = models.slice(0, DBT_MODEL_CAP);
    const groups = new Map<string, string[]>();
    for (const model of shown) {
      const label = model.materialized
        ? `${model.name} (${model.materialized})`
        : model.name;
      const group = groups.get(model.folder) ?? [];
      group.push(label);
      groups.set(model.folder, group);
    }
    const groupText = [...groups.entries()]
      .map(
        ([folder, names]) =>
          `${folder}: ${joinSpoken(names, language)}`,
      )
      .join('; ');
    parts.push(
      hi
        ? `${context.modelsTruncated ? 'कम से कम ' : ''}${total} dbt models हैं, folder के हिसाब से: ${groupText}।`
        : `${context.modelsTruncated ? 'At least ' : ''}${total} dbt ${total === 1 ? 'model' : 'models'}, grouped by folder: ${groupText}.`,
    );
    if (total > shown.length) {
      const rest = total - shown.length;
      parts.push(
        hi
          ? `और बाकी ${rest} models।`
          : `And ${rest} more ${rest === 1 ? 'model' : 'models'}.`,
      );
    }
    parts.push(
      hi
        ? 'Materialization तभी बताया है जब literal config में लिखा हो; SQL उस config से आगे नहीं पढ़ा जाता।'
        : 'Materialization is shown only when a literal config sets it; SQL beyond that config is not read.',
    );
  }
  const unscanned = unscannedSentence(context, language);
  if (unscanned) {
    parts.push(unscanned);
  }
  parts.push(readOnlyTail(language));
  return parts.join(' ');
}

function packageLabel(pkg: DbtPackage, language: DbtLanguage): string {
  const hi = language === 'hi';
  const base =
    pkg.kind === 'git'
      ? hi
        ? `git package, host ${pkg.label}`
        : `git package from ${pkg.label}`
      : pkg.kind === 'tarball'
        ? hi
          ? `tarball package, host ${pkg.label}`
          : `tarball package from ${pkg.label}`
        : pkg.kind === 'local'
          ? hi
            ? `local package ${pkg.label}`
            : `local package ${pkg.label}`
          : pkg.label;
  return pkg.version
    ? hi
      ? `${base}, version ${pkg.version}`
      : `${base} version ${pkg.version}`
    : base;
}

export function formatDbtPackages(
  text: string,
  language: DbtLanguage,
  fileName: string,
  context: DbtContext = {},
): string {
  const hi = language === 'hi';
  const parsed = parseDbtProject(text);
  if (!parsed.ok) {
    return unreadableSentence(
      fileName,
      parsed.error,
      parsed.line,
      language,
    );
  }
  const packagesName = context.packagesName ?? 'packages.yml';
  const parts: string[] = [];
  if (context.packagesTooLarge) {
    parts.push(
      hi
        ? `${packagesName} एक megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा।`
        : `${packagesName} is over one megabyte, so I did not read it.`,
    );
  } else if (context.packagesMissing || context.packagesText === undefined) {
    parts.push(
      hi
        ? `${fileName} के पास कोई packages.yml नहीं है, इसलिए कोई package घोषित नहीं है।`
        : `No packages.yml sits beside ${fileName}, so no packages are declared there.`,
    );
  } else {
    const packages = parseDbtPackages(context.packagesText);
    if (!packages) {
      parts.push(
        hi
          ? `${packagesName} पढ़ा नहीं जा सका: malformed YAML या packages की list नहीं है।`
          : `${packagesName} is unreadable: malformed YAML, or not a packages list.`,
      );
    } else if (packages.length === 0) {
      parts.push(
        hi
          ? `${packagesName} में कोई package नहीं है।`
          : `${packagesName} declares no packages.`,
      );
    } else {
      const labels = packages.map((pkg) => packageLabel(pkg, language));
      parts.push(
        hi
          ? `${packagesName} में ${packages.length} dbt packages हैं: ${cappedList(labels, DBT_PACKAGE_CAP, language)}।`
          : `${packagesName} declares ${packages.length} dbt ${packages.length === 1 ? 'package' : 'packages'}: ${cappedList(labels, DBT_PACKAGE_CAP, language)}.`,
      );
      parts.push(
        hi
          ? 'Git और tarball packages सिर्फ़ host के नाम से बताए हैं, पूरा URL कभी नहीं।'
          : 'Git and tarball packages are named by host only, never by full URL.',
      );
    }
  }
  parts.push(readOnlyTail(language));
  return parts.join(' ');
}

export function formatDbtNoFile(
  openName: string | undefined,
  language: DbtLanguage,
): string {
  const hi = language === 'hi';
  if (hi) {
    return openName
      ? `कोई dbt project नहीं मिला: ${openName} के पास या workspace root तक dbt_project.yml नहीं मिली। ${readOnlyTail(language)}`
      : `कोई dbt project नहीं मिला: workspace में dbt_project.yml नहीं मिली। ${readOnlyTail(language)}`;
  }
  return openName
    ? `No dbt project found: no dbt_project.yml beside ${openName} or up to the workspace root. ${readOnlyTail(language)}`
    : `No dbt project found: no dbt_project.yml in the workspace. ${readOnlyTail(language)}`;
}

export function formatDbtTooLarge(
  fileName: string,
  language: DbtLanguage,
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा। ${readOnlyTail(language)}`
    : `${fileName} is over one megabyte, so I did not read it. ${readOnlyTail(language)}`;
}
