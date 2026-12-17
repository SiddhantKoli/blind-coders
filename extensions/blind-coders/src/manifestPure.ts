/**
 * Go / Rust manifest reader — pure TypeScript, no VS Code
 * dependency. Parses go.mod and Cargo.toml statically and speaks
 * their shape: module/package name, Go version + toolchain or
 * Rust edition + version, direct dependencies capped with their
 * versions, replace directives (Go) or features + workspace
 * members (Cargo), and dev/build dependencies counted.
 *
 * Focused parsers, not full grammars: go.mod require/replace/
 * exclude/retract in single and block form (with // indirect
 * marking), and for Cargo the [package], [workspace],
 * [features] and dependency tables — string, inline-table and
 * [dependencies.name] forms, dotted keys, target-specific
 * tables, and workspace inheritance (version.workspace = true,
 * serde = { workspace = true }) noted as inherited, resolved
 * only when this same file declares the workspace value.
 * Nothing here builds, downloads or touches the network.
 */

export type ManifestLanguage = 'en' | 'hi';

export const MANIFEST_DEP_CAP = 8;
export const MANIFEST_LIST_CAP = 12;

// ---------------------------------------------------------------- Go

export interface GoRequire {
  path: string;
  version: string;
  indirect: boolean;
  line: number;
}

export interface GoReplace {
  from: string;
  fromVersion?: string;
  to: string;
  toVersion?: string;
  line: number;
}

export interface GoMod {
  modulePath?: string;
  goVersion?: string;
  toolchain?: string;
  requires: GoRequire[];
  replaces: GoReplace[];
  excludes: { path: string; version: string; line: number }[];
  retracts: number;
  /** Lines that looked like directives but did not parse. */
  malformed: number[];
}

const GO_VERSION = /^v\d+\.\d+(?:\.\d+)?(?:[-+][0-9A-Za-z.-]+)?$/;

/** Split a go.mod line into code and its // comment, if any. */
function splitGoComment(line: string): { code: string; comment: string } {
  const at = line.indexOf('//');
  if (at === -1) {
    return { code: line, comment: '' };
  }
  return { code: line.slice(0, at), comment: line.slice(at + 2).trim() };
}

function parseRequireEntry(
  tokens: string[],
  comment: string,
  line: number,
): GoRequire | undefined {
  if (tokens.length !== 2 || !GO_VERSION.test(tokens[1])) {
    return undefined;
  }
  return {
    path: tokens[0],
    version: tokens[1],
    indirect: /\bindirect\b/.test(comment),
    line,
  };
}

function parseReplaceEntry(
  tokens: string[],
  line: number,
): GoReplace | undefined {
  const arrow = tokens.indexOf('=>');
  if (arrow < 1 || arrow > 2 || arrow === tokens.length - 1) {
    return undefined;
  }
  const left = tokens.slice(0, arrow);
  const right = tokens.slice(arrow + 1);
  if (right.length > 2) {
    return undefined;
  }
  if (left.length === 2 && !GO_VERSION.test(left[1])) {
    return undefined;
  }
  // The replacement is a module version or a local path.
  if (right.length === 2 && !GO_VERSION.test(right[1])) {
    return undefined;
  }
  return {
    from: left[0],
    fromVersion: left[1],
    to: right[0],
    toVersion: right[1],
    line,
  };
}

export function parseGoMod(text: string): GoMod {
  const out: GoMod = {
    requires: [],
    replaces: [],
    excludes: [],
    retracts: 0,
    malformed: [],
  };
  let block: string | undefined;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const { code, comment } = splitGoComment(lines[i]);
    const trimmed = code.trim();
    if (!trimmed) {
      continue;
    }
    if (block) {
      if (trimmed === ')') {
        block = undefined;
        continue;
      }
      const tokens = trimmed.split(/\s+/);
      if (block === 'require') {
        const entry = parseRequireEntry(tokens, comment, lineNo);
        if (entry) {
          out.requires.push(entry);
        } else {
          out.malformed.push(lineNo);
        }
      } else if (block === 'replace') {
        const entry = parseReplaceEntry(tokens, lineNo);
        if (entry) {
          out.replaces.push(entry);
        } else {
          out.malformed.push(lineNo);
        }
      } else if (block === 'exclude') {
        if (tokens.length === 2 && GO_VERSION.test(tokens[1])) {
          out.excludes.push({
            path: tokens[0],
            version: tokens[1],
            line: lineNo,
          });
        } else {
          out.malformed.push(lineNo);
        }
      } else if (block === 'retract') {
        out.retracts += 1;
      }
      continue;
    }
    const tokens = trimmed.split(/\s+/);
    const [head, ...rest] = tokens;
    if (
      (head === 'require' ||
        head === 'replace' ||
        head === 'exclude' ||
        head === 'retract') &&
      rest.length === 1 &&
      rest[0] === '('
    ) {
      block = head;
      continue;
    }
    switch (head) {
      case 'module':
        if (rest.length === 1) {
          out.modulePath = rest[0];
        } else {
          out.malformed.push(lineNo);
        }
        break;
      case 'go':
        if (rest.length === 1 && /^\d+\.\d+(?:\.\d+)?$/.test(rest[0])) {
          out.goVersion = rest[0];
        } else {
          out.malformed.push(lineNo);
        }
        break;
      case 'toolchain':
        if (rest.length === 1) {
          out.toolchain = rest[0];
        } else {
          out.malformed.push(lineNo);
        }
        break;
      case 'require': {
        const entry = parseRequireEntry(rest, comment, lineNo);
        if (entry) {
          out.requires.push(entry);
        } else {
          out.malformed.push(lineNo);
        }
        break;
      }
      case 'replace': {
        const entry = parseReplaceEntry(rest, lineNo);
        if (entry) {
          out.replaces.push(entry);
        } else {
          out.malformed.push(lineNo);
        }
        break;
      }
      case 'exclude':
        if (rest.length === 2 && GO_VERSION.test(rest[1])) {
          out.excludes.push({ path: rest[0], version: rest[1], line: lineNo });
        } else {
          out.malformed.push(lineNo);
        }
        break;
      case 'retract':
        out.retracts += 1;
        break;
      default:
        out.malformed.push(lineNo);
    }
  }
  return out;
}

export function isGoModName(name: string): boolean {
  return name === 'go.mod';
}

// ------------------------------------------------------------- Cargo

export type CargoDepKind = 'dependencies' | 'dev' | 'build' | 'target';

export interface CargoDep {
  name: string;
  /** Version requirement as written; absent for path/git/inherited. */
  version?: string;
  kind: CargoDepKind;
  /** [target.'cfg(...)'.dependencies] selector, for target deps. */
  target?: string;
  features: string[];
  optional: boolean;
  path?: string;
  git?: string;
  /** Renamed dependency: the real crate name (package = "…"). */
  packageName?: string;
  /** Declared with workspace = true: version lives in the root. */
  inherited: boolean;
  line: number;
}

export interface CargoToml {
  packageName?: string;
  /** Package version, or the workspace value when declared here. */
  version?: string;
  versionInherited: boolean;
  edition?: string;
  editionInherited: boolean;
  rustVersion?: string;
  rustVersionInherited: boolean;
  description?: string;
  dependencies: CargoDep[];
  /** Feature names from [features], default first when present. */
  features: string[];
  defaultFeatures: string[];
  workspaceMembers: string[];
  workspaceExclude: string[];
  workspaceResolver?: string;
  hasWorkspace: boolean;
  /** [workspace.dependencies] entries, for resolving inheritance. */
  workspaceDependencies: CargoDep[];
  malformed: number[];
}

export function isCargoTomlName(name: string): boolean {
  return name === 'Cargo.toml';
}

/** Strip a TOML # comment that is outside any string. */
function stripTomlComment(line: string): string {
  let quote: string | undefined;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (quote === '"' && ch === '\\') {
        i++;
      } else if (ch === quote) {
        quote = undefined;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '#') {
      return line.slice(0, i);
    }
  }
  return line;
}

/** Net [ { ( depth of a fragment, ignoring brackets in strings. */
function bracketDepth(text: string): number {
  let depth = 0;
  let quote: string | undefined;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (quote === '"' && ch === '\\') {
        i++;
      } else if (ch === quote) {
        quote = undefined;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '[' || ch === '{' || ch === '(') {
      depth++;
    } else if (ch === ']' || ch === '}' || ch === ')') {
      depth--;
    }
  }
  return depth;
}

/** Split on commas that are not nested in brackets or strings. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | undefined;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (quote === '"' && ch === '\\') {
        i++;
      } else if (ch === quote) {
        quote = undefined;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '[' || ch === '{' || ch === '(') {
      depth++;
    } else if (ch === ']' || ch === '}' || ch === ')') {
      depth--;
    } else if (ch === ',' && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim()).filter((part) => part !== '');
}

/** A TOML string value, basic or literal; undefined otherwise. */
function tomlString(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed) as string;
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1);
  }
  return undefined;
}

/** An array of strings (non-string entries are dropped). */
function tomlStringArray(raw: string): string[] | undefined {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) {
    return undefined;
  }
  return splitTopLevel(trimmed.slice(1, -1))
    .map((item) => tomlString(item))
    .filter((item): item is string => item !== undefined);
}

/** Inline table { k = v, … } as raw value strings by key. */
function tomlInlineTable(raw: string): Map<string, string> | undefined {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    return undefined;
  }
  const out = new Map<string, string>();
  for (const part of splitTopLevel(trimmed.slice(1, -1))) {
    const eq = part.indexOf('=');
    if (eq === -1) {
      continue;
    }
    out.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
  }
  return out;
}

/** Split a dotted key: a."b.c".d -> ['a', 'b.c', 'd']. */
function splitDottedKey(key: string): string[] {
  const parts: string[] = [];
  let quote: string | undefined;
  let start = 0;
  for (let i = 0; i < key.length; i++) {
    const ch = key[i];
    if (quote) {
      if (ch === quote) {
        quote = undefined;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '.') {
      parts.push(key.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(key.slice(start));
  return parts.map((part) => {
    const trimmed = part.trim();
    return tomlString(trimmed) ?? trimmed;
  });
}

function depFromValue(
  name: string,
  rawValue: string,
  kind: CargoDepKind,
  line: number,
  target?: string,
): CargoDep | undefined {
  const dep: CargoDep = {
    name,
    kind,
    target,
    features: [],
    optional: false,
    inherited: false,
    line,
  };
  const asString = tomlString(rawValue);
  if (asString !== undefined) {
    dep.version = asString;
    return dep;
  }
  const table = tomlInlineTable(rawValue);
  if (!table) {
    return undefined;
  }
  applyDepFields(dep, table);
  return dep;
}

function applyDepFields(dep: CargoDep, fields: Map<string, string>): void {
  for (const [key, raw] of fields) {
    const value = tomlString(raw);
    switch (key) {
      case 'version':
        if (value !== undefined) {
          dep.version = value;
        }
        break;
      case 'features':
        dep.features = tomlStringArray(raw) ?? [];
        break;
      case 'optional':
        dep.optional = raw.trim() === 'true';
        break;
      case 'path':
        dep.path = value;
        break;
      case 'git':
        dep.git = value;
        break;
      case 'package':
        dep.packageName = value;
        break;
      case 'workspace':
        dep.inherited = raw.trim() === 'true';
        break;
      default:
        break;
    }
  }
}

const DEP_SECTIONS: Record<string, CargoDepKind> = {
  dependencies: 'dependencies',
  'dev-dependencies': 'dev',
  'build-dependencies': 'build',
};

export function parseCargoToml(text: string): CargoToml {
  const out: CargoToml = {
    versionInherited: false,
    editionInherited: false,
    rustVersionInherited: false,
    dependencies: [],
    features: [],
    defaultFeatures: [],
    workspaceMembers: [],
    workspaceExclude: [],
    hasWorkspace: false,
    workspaceDependencies: [],
    malformed: [],
  };
  // [dependencies.serde] style: fields collect into this dep.
  let tableDep: CargoDep | undefined;
  let section: string[] = [];

  const rawLines = text.split(/\r?\n/);
  // Join logical lines: a value whose brackets stay open (a
  // multiline members array or inline table) continues below.
  const logical: { text: string; line: number }[] = [];
  let pending = '';
  let pendingLine = 1;
  for (let i = 0; i < rawLines.length; i++) {
    const stripped = stripTomlComment(rawLines[i]);
    if (!pending) {
      pendingLine = i + 1;
    }
    pending = pending ? `${pending} ${stripped.trim()}` : stripped;
    if (bracketDepth(pending) <= 0) {
      logical.push({ text: pending, line: pendingLine });
      pending = '';
    }
  }
  if (pending.trim()) {
    logical.push({ text: pending, line: pendingLine });
  }

  for (const { text: rawText, line } of logical) {
    const trimmed = rawText.trim();
    if (!trimmed) {
      continue;
    }
    if (trimmed.startsWith('[')) {
      // [[bin]] and friends are array-of-tables; keep the name.
      const inner = trimmed.replace(/^\[\[?/, '').replace(/\]\]?$/, '');
      section = splitDottedKey(inner);
      tableDep = undefined;
      if (section[0] === 'workspace') {
        out.hasWorkspace = true;
      }
      // [dependencies.serde] / [target.'cfg(…)'.dependencies.serde]
      const depAt = section.findIndex((part) => part in DEP_SECTIONS);
      if (
        depAt !== -1 &&
        section.length === depAt + 2 &&
        section[0] !== 'workspace'
      ) {
        const target =
          section[0] === 'target' ? section[1] : undefined;
        tableDep = {
          name: section[depAt + 1],
          kind: target ? 'target' : DEP_SECTIONS[section[depAt]],
          target,
          features: [],
          optional: false,
          inherited: false,
          line,
        };
        out.dependencies.push(tableDep);
      } else if (
        section[0] === 'workspace' &&
        section[1] === 'dependencies' &&
        section.length === 3
      ) {
        tableDep = {
          name: section[2],
          kind: 'dependencies',
          features: [],
          optional: false,
          inherited: false,
          line,
        };
        out.workspaceDependencies.push(tableDep);
      }
      continue;
    }
    const eq = trimmed.indexOf('=');
    if (eq === -1) {
      out.malformed.push(line);
      continue;
    }
    const keyParts = splitDottedKey(trimmed.slice(0, eq));
    const rawValue = trimmed.slice(eq + 1).trim();
    const key = keyParts[keyParts.length - 1];

    if (tableDep) {
      applyDepFields(tableDep, new Map([[key, rawValue]]));
      continue;
    }

    const head = section[0];
    if (head === 'package' && section.length === 1) {
      // version.workspace = true is a dotted key in [package].
      if (keyParts.length === 2 && keyParts[1] === 'workspace') {
        const inherited = rawValue === 'true';
        if (keyParts[0] === 'version') {
          out.versionInherited = inherited;
        } else if (keyParts[0] === 'edition') {
          out.editionInherited = inherited;
        } else if (keyParts[0] === 'rust-version') {
          out.rustVersionInherited = inherited;
        }
        continue;
      }
      const value = tomlString(rawValue);
      const table = tomlInlineTable(rawValue);
      const inherited =
        table?.get('workspace')?.trim() === 'true';
      switch (key) {
        case 'name':
          out.packageName = value;
          break;
        case 'version':
          out.version = value;
          out.versionInherited = inherited;
          break;
        case 'edition':
          out.edition = value;
          out.editionInherited = inherited;
          break;
        case 'rust-version':
          out.rustVersion = value;
          out.rustVersionInherited = inherited;
          break;
        case 'description':
          out.description = value;
          break;
        default:
          break;
      }
      continue;
    }
    if (head === 'workspace' && section.length === 1) {
      if (key === 'members') {
        out.workspaceMembers = tomlStringArray(rawValue) ?? [];
      } else if (key === 'exclude') {
        out.workspaceExclude = tomlStringArray(rawValue) ?? [];
      } else if (key === 'resolver') {
        out.workspaceResolver = tomlString(rawValue);
      }
      continue;
    }
    if (head === 'workspace' && section[1] === 'package') {
      // The values members inherit, declared in this same file.
      const value = tomlString(rawValue);
      if (key === 'version' && value) {
        out.version = out.version ?? value;
      } else if (key === 'edition' && value) {
        out.edition = out.edition ?? value;
      } else if (key === 'rust-version' && value) {
        out.rustVersion = out.rustVersion ?? value;
      }
      continue;
    }
    if (head === 'features' && section.length === 1) {
      out.features.push(keyParts[0]);
      if (keyParts[0] === 'default') {
        out.defaultFeatures = tomlStringArray(rawValue) ?? [];
      }
      continue;
    }
    // Dependency entries: [dependencies], [dev-dependencies],
    // [build-dependencies], [workspace.dependencies] and
    // [target.'cfg(…)'.dependencies] (plus dev/build variants).
    let kind: CargoDepKind | undefined;
    let target: string | undefined;
    let intoWorkspace = false;
    if (section.length === 1 && head in DEP_SECTIONS) {
      kind = DEP_SECTIONS[head];
    } else if (
      section.length === 2 &&
      head === 'workspace' &&
      section[1] === 'dependencies'
    ) {
      kind = 'dependencies';
      intoWorkspace = true;
    } else if (
      section.length === 3 &&
      head === 'target' &&
      section[2] in DEP_SECTIONS
    ) {
      kind = 'target';
      target = section[1];
    }
    if (kind) {
      // serde.workspace = true (dotted) inside a dep table.
      if (keyParts.length === 2 && keyParts[1] === 'workspace') {
        const dep: CargoDep = {
          name: keyParts[0],
          kind,
          target,
          features: [],
          optional: false,
          inherited: rawValue === 'true',
          line,
        };
        (intoWorkspace ? out.workspaceDependencies : out.dependencies).push(
          dep,
        );
        continue;
      }
      const dep = depFromValue(keyParts[0], rawValue, kind, line, target);
      if (dep) {
        (intoWorkspace ? out.workspaceDependencies : out.dependencies).push(
          dep,
        );
      } else {
        out.malformed.push(line);
      }
      continue;
    }
    // Any other section ([profile.release], [patch.…], …) is
    // counted nowhere and spoken nowhere: not this reader's job.
  }

  // Resolve inheritance from this file's own workspace tables:
  // a member that inherits serde gets the version the root
  // declares here; otherwise it stays honestly "inherited".
  for (const dep of out.dependencies) {
    if (dep.inherited && !dep.version) {
      const declared = out.workspaceDependencies.find(
        (entry) => entry.name === dep.name,
      );
      if (declared?.version) {
        dep.version = declared.version;
      }
    }
  }
  out.features.sort((a, b) =>
    a === 'default' ? -1 : b === 'default' ? 1 : a.localeCompare(b),
  );
  return out;
}

// ---------------------------------------------------------- speaking

function capped(items: string[], cap: number, language: ManifestLanguage): string {
  const shown = items.slice(0, cap);
  const rest = items.length - shown.length;
  if (rest <= 0) {
    return shown.join(', ');
  }
  return language === 'hi'
    ? `${shown.join(', ')}, और ${rest} और`
    : `${shown.join(', ')}, and ${rest} more`;
}

function goDepLabel(dep: GoRequire): string {
  return `${dep.path} ${dep.version}`;
}

function cargoDepLabel(dep: CargoDep, language: ManifestLanguage): string {
  const name = dep.packageName
    ? `${dep.name} (${dep.packageName})`
    : dep.name;
  if (dep.version) {
    return dep.inherited
      ? language === 'hi'
        ? `${name} ${dep.version} (workspace से inherited)`
        : `${name} ${dep.version} (inherited from the workspace)`
      : `${name} ${dep.version}`;
  }
  if (dep.inherited) {
    return language === 'hi'
      ? `${name} (version workspace root से inherited)`
      : `${name} (version inherited from the workspace root)`;
  }
  if (dep.path) {
    return language === 'hi'
      ? `${name} (local path ${dep.path})`
      : `${name} (local path ${dep.path})`;
  }
  if (dep.git) {
    return `${name} (git)`;
  }
  return name;
}

export function formatGoExplain(
  text: string,
  language: ManifestLanguage = 'en',
): string {
  const mod = parseGoMod(text);
  if (!mod.modulePath && mod.requires.length === 0 && !mod.goVersion) {
    return language === 'hi'
      ? 'इस go.mod में module, go version या require कुछ नहीं मिला — यह खाली या अधूरी लगती है।'
      : 'This go.mod has no module path, go version or requires — it looks empty or incomplete.';
  }
  const direct = mod.requires.filter((dep) => !dep.indirect);
  const indirect = mod.requires.length - direct.length;
  const parts: string[] = [];
  parts.push(
    language === 'hi'
      ? `यह Go module ${mod.modulePath ?? '(नाम नहीं दिया)'} है${mod.goVersion ? `, Go ${mod.goVersion} के लिए` : ''}${mod.toolchain ? `, toolchain ${mod.toolchain}` : ''}।`
      : `This is the Go module ${mod.modulePath ?? '(no module path given)'}${mod.goVersion ? `, for Go ${mod.goVersion}` : ''}${mod.toolchain ? `, toolchain ${mod.toolchain}` : ''}.`,
  );
  if (direct.length > 0) {
    parts.push(
      language === 'hi'
        ? `${direct.length} direct ${direct.length === 1 ? 'dependency' : 'dependencies'}: ${capped(direct.map(goDepLabel), MANIFEST_DEP_CAP, language)}।`
        : `${direct.length} direct ${direct.length === 1 ? 'dependency' : 'dependencies'}: ${capped(direct.map(goDepLabel), MANIFEST_DEP_CAP, language)}.`,
    );
  } else {
    parts.push(
      language === 'hi'
        ? 'कोई direct dependency नहीं है।'
        : 'No direct dependencies.',
    );
  }
  if (indirect > 0) {
    parts.push(
      language === 'hi'
        ? `इसके अलावा ${indirect} indirect ${indirect === 1 ? 'dependency' : 'dependencies'} हैं।`
        : `Plus ${indirect} indirect ${indirect === 1 ? 'dependency' : 'dependencies'}.`,
    );
  }
  if (mod.replaces.length > 0) {
    const labels = mod.replaces.map(
      (replace) =>
        `${replace.from}${replace.fromVersion ? ` ${replace.fromVersion}` : ''} की जगह ${replace.to}${replace.toVersion ? ` ${replace.toVersion}` : ''}`,
    );
    const labelsEn = mod.replaces.map(
      (replace) =>
        `${replace.from}${replace.fromVersion ? ` ${replace.fromVersion}` : ''} replaced by ${replace.to}${replace.toVersion ? ` ${replace.toVersion}` : ''}`,
    );
    parts.push(
      language === 'hi'
        ? `${mod.replaces.length} replace ${mod.replaces.length === 1 ? 'directive' : 'directives'}: ${capped(labels, 4, language)}।`
        : `${mod.replaces.length} replace ${mod.replaces.length === 1 ? 'directive' : 'directives'}: ${capped(labelsEn, 4, language)}.`,
    );
  }
  if (mod.excludes.length > 0) {
    parts.push(
      language === 'hi'
        ? `${mod.excludes.length} excluded ${mod.excludes.length === 1 ? 'version' : 'versions'}: ${capped(mod.excludes.map((e) => `${e.path} ${e.version}`), 4, language)}।`
        : `${mod.excludes.length} excluded ${mod.excludes.length === 1 ? 'version' : 'versions'}: ${capped(mod.excludes.map((e) => `${e.path} ${e.version}`), 4, language)}.`,
    );
  }
  if (mod.retracts > 0) {
    parts.push(
      language === 'hi'
        ? `${mod.retracts} retracted ${mod.retracts === 1 ? 'version' : 'versions'} भी हैं।`
        : `Also ${mod.retracts} retracted ${mod.retracts === 1 ? 'version' : 'versions'}.`,
    );
  }
  if (mod.malformed.length > 0) {
    parts.push(
      language === 'hi'
        ? `${mod.malformed.length} ${mod.malformed.length === 1 ? 'line' : 'lines'} समझ नहीं आईं (line ${mod.malformed.slice(0, 4).join(', ')})।`
        : `${mod.malformed.length} ${mod.malformed.length === 1 ? 'line' : 'lines'} did not parse (line ${mod.malformed.slice(0, 4).join(', ')}).`,
    );
  }
  return parts.join(' ');
}

export function formatGoVersion(
  text: string,
  language: ManifestLanguage = 'en',
): string {
  const mod = parseGoMod(text);
  if (!mod.goVersion && !mod.toolchain) {
    return language === 'hi'
      ? 'इस go.mod में कोई go version नहीं लिखा है, इसलिए version की कोई माँग दर्ज नहीं है।'
      : 'This go.mod names no go version, so it records no version requirement.';
  }
  const base = mod.goVersion
    ? language === 'hi'
      ? `इस module को Go ${mod.goVersion} या उससे नया चाहिए।`
      : `This module needs Go ${mod.goVersion} or newer.`
    : language === 'hi'
      ? 'इस go.mod में go version नहीं है।'
      : 'This go.mod names no go version.';
  if (!mod.toolchain) {
    return base;
  }
  return language === 'hi'
    ? `${base} Toolchain ${mod.toolchain} माँगा गया है।`
    : `${base} It asks for toolchain ${mod.toolchain}.`;
}

export function formatGoDependencies(
  text: string,
  language: ManifestLanguage = 'en',
): string {
  const mod = parseGoMod(text);
  const direct = mod.requires.filter((dep) => !dep.indirect);
  const indirect = mod.requires.filter((dep) => dep.indirect);
  if (mod.requires.length === 0) {
    return language === 'hi'
      ? 'इस go.mod में कोई dependency नहीं है।'
      : 'This go.mod has no dependencies.';
  }
  const parts: string[] = [];
  parts.push(
    direct.length > 0
      ? language === 'hi'
        ? `${direct.length} direct Go ${direct.length === 1 ? 'dependency' : 'dependencies'}: ${capped(direct.map(goDepLabel), MANIFEST_LIST_CAP, language)}।`
        : `${direct.length} direct Go ${direct.length === 1 ? 'dependency' : 'dependencies'}: ${capped(direct.map(goDepLabel), MANIFEST_LIST_CAP, language)}.`
      : language === 'hi'
        ? 'कोई direct Go dependency नहीं है।'
        : 'No direct Go dependencies.',
  );
  if (indirect.length > 0) {
    parts.push(
      language === 'hi'
        ? `${indirect.length} indirect: ${capped(indirect.map(goDepLabel), MANIFEST_LIST_CAP, language)}।`
        : `${indirect.length} indirect: ${capped(indirect.map(goDepLabel), MANIFEST_LIST_CAP, language)}.`,
    );
  }
  return parts.join(' ');
}

function cargoCounts(cargo: CargoToml): {
  direct: CargoDep[];
  dev: CargoDep[];
  build: CargoDep[];
  target: CargoDep[];
} {
  return {
    direct: cargo.dependencies.filter((dep) => dep.kind === 'dependencies'),
    dev: cargo.dependencies.filter((dep) => dep.kind === 'dev'),
    build: cargo.dependencies.filter((dep) => dep.kind === 'build'),
    target: cargo.dependencies.filter((dep) => dep.kind === 'target'),
  };
}

export function formatCargoExplain(
  text: string,
  language: ManifestLanguage = 'en',
): string {
  const cargo = parseCargoToml(text);
  const { direct, dev, build, target } = cargoCounts(cargo);
  if (
    !cargo.packageName &&
    !cargo.hasWorkspace &&
    cargo.dependencies.length === 0
  ) {
    return language === 'hi'
      ? 'इस Cargo.toml में package, workspace या dependencies कुछ नहीं मिला — यह खाली या अधूरी लगती है।'
      : 'This Cargo.toml has no package, workspace or dependencies — it looks empty or incomplete.';
  }
  const parts: string[] = [];
  if (cargo.packageName) {
    const version = cargo.version
      ? ` ${cargo.version}${cargo.versionInherited ? (language === 'hi' ? ' (workspace से inherited)' : ' (inherited from the workspace)') : ''}`
      : cargo.versionInherited
        ? language === 'hi'
          ? ' (version workspace root से inherited)'
          : ' (version inherited from the workspace root)'
        : '';
    const edition = cargo.edition
      ? language === 'hi'
        ? `, Rust edition ${cargo.edition}${cargo.editionInherited ? ' (inherited)' : ''}`
        : `, Rust edition ${cargo.edition}${cargo.editionInherited ? ' (inherited)' : ''}`
      : cargo.editionInherited
        ? language === 'hi'
          ? ', edition workspace root से inherited'
          : ', edition inherited from the workspace root'
        : '';
    const rust = cargo.rustVersion
      ? language === 'hi'
        ? `, कम से कम Rust ${cargo.rustVersion} चाहिए`
        : `, needs Rust ${cargo.rustVersion} or newer`
      : '';
    parts.push(
      language === 'hi'
        ? `यह Rust package ${cargo.packageName}${version} है${edition}${rust}।`
        : `This is the Rust package ${cargo.packageName}${version}${edition}${rust}.`,
    );
  } else if (cargo.hasWorkspace) {
    parts.push(
      language === 'hi'
        ? 'यह एक virtual Cargo workspace है — इसमें कोई package नहीं, सिर्फ़ workspace है।'
        : 'This is a virtual Cargo workspace — no package of its own, just the workspace.',
    );
  }
  if (cargo.hasWorkspace && cargo.workspaceMembers.length > 0) {
    parts.push(
      language === 'hi'
        ? `Workspace में ${cargo.workspaceMembers.length} ${cargo.workspaceMembers.length === 1 ? 'member' : 'members'}: ${capped(cargo.workspaceMembers, MANIFEST_DEP_CAP, language)}।`
        : `The workspace has ${cargo.workspaceMembers.length} ${cargo.workspaceMembers.length === 1 ? 'member' : 'members'}: ${capped(cargo.workspaceMembers, MANIFEST_DEP_CAP, language)}.`,
    );
  } else if (cargo.hasWorkspace && cargo.packageName) {
    parts.push(
      language === 'hi'
        ? 'यह package एक workspace का root भी है।'
        : 'This package is also a workspace root.',
    );
  }
  if (direct.length > 0) {
    parts.push(
      language === 'hi'
        ? `${direct.length} direct ${direct.length === 1 ? 'dependency' : 'dependencies'}: ${capped(direct.map((dep) => cargoDepLabel(dep, language)), MANIFEST_DEP_CAP, language)}।`
        : `${direct.length} direct ${direct.length === 1 ? 'dependency' : 'dependencies'}: ${capped(direct.map((dep) => cargoDepLabel(dep, language)), MANIFEST_DEP_CAP, language)}.`,
    );
  } else if (cargo.packageName) {
    parts.push(
      language === 'hi'
        ? 'कोई direct dependency नहीं है।'
        : 'No direct dependencies.',
    );
  }
  const counted: string[] = [];
  if (dev.length > 0) {
    counted.push(
      language === 'hi' ? `${dev.length} dev` : `${dev.length} dev`,
    );
  }
  if (build.length > 0) {
    counted.push(
      language === 'hi' ? `${build.length} build` : `${build.length} build`,
    );
  }
  if (target.length > 0) {
    counted.push(
      language === 'hi'
        ? `${target.length} target-specific`
        : `${target.length} target-specific`,
    );
  }
  if (counted.length > 0) {
    parts.push(
      language === 'hi'
        ? `इसके अलावा ${counted.join(', ')} dependencies हैं।`
        : `Plus ${counted.join(', ')} ${counted.length === 1 && counted[0].startsWith('1 ') ? 'dependency' : 'dependencies'}.`,
    );
  }
  if (cargo.features.length > 0) {
    const defaults =
      cargo.defaultFeatures.length > 0
        ? language === 'hi'
          ? `; default में ${capped(cargo.defaultFeatures, 6, language)}`
          : `; default turns on ${capped(cargo.defaultFeatures, 6, language)}`
        : '';
    parts.push(
      language === 'hi'
        ? `${cargo.features.length} features: ${capped(cargo.features, MANIFEST_DEP_CAP, language)}${defaults}।`
        : `${cargo.features.length} ${cargo.features.length === 1 ? 'feature' : 'features'}: ${capped(cargo.features, MANIFEST_DEP_CAP, language)}${defaults}.`,
    );
  }
  if (cargo.malformed.length > 0) {
    parts.push(
      language === 'hi'
        ? `${cargo.malformed.length} ${cargo.malformed.length === 1 ? 'line' : 'lines'} समझ नहीं आईं (line ${cargo.malformed.slice(0, 4).join(', ')})।`
        : `${cargo.malformed.length} ${cargo.malformed.length === 1 ? 'line' : 'lines'} did not parse (line ${cargo.malformed.slice(0, 4).join(', ')}).`,
    );
  }
  return parts.join(' ');
}

export function formatCargoVersion(
  text: string,
  language: ManifestLanguage = 'en',
): string {
  const cargo = parseCargoToml(text);
  const bits: string[] = [];
  if (cargo.rustVersion) {
    bits.push(
      language === 'hi'
        ? `इस package को Rust ${cargo.rustVersion} या उससे नया चाहिए${cargo.rustVersionInherited ? ' (workspace से inherited)' : ''}`
        : `This package needs Rust ${cargo.rustVersion} or newer${cargo.rustVersionInherited ? ' (inherited from the workspace)' : ''}`,
    );
  } else if (cargo.rustVersionInherited) {
    bits.push(
      language === 'hi'
        ? 'Rust version workspace root से inherited है, इसलिए इस फाइल में नहीं लिखा'
        : 'The Rust version is inherited from the workspace root, so this file does not state it',
    );
  } else {
    bits.push(
      language === 'hi'
        ? 'इस Cargo.toml में कोई rust-version नहीं लिखा है'
        : 'This Cargo.toml states no rust-version',
    );
  }
  if (cargo.edition) {
    bits.push(
      language === 'hi'
        ? `edition ${cargo.edition} है${cargo.editionInherited ? ' (inherited)' : ''}`
        : `the edition is ${cargo.edition}${cargo.editionInherited ? ' (inherited)' : ''}`,
    );
  } else if (cargo.editionInherited) {
    bits.push(
      language === 'hi'
        ? 'edition workspace root से inherited है'
        : 'the edition is inherited from the workspace root',
    );
  }
  if (cargo.version) {
    bits.push(
      language === 'hi'
        ? `package version ${cargo.version} है`
        : `the package version is ${cargo.version}`,
    );
  }
  return `${bits.join(language === 'hi' ? '; ' : '; ')}${language === 'hi' ? '।' : '.'}`;
}

export function formatCargoDependencies(
  text: string,
  language: ManifestLanguage = 'en',
): string {
  const cargo = parseCargoToml(text);
  const { direct, dev, build, target } = cargoCounts(cargo);
  if (cargo.dependencies.length === 0) {
    return language === 'hi'
      ? 'इस Cargo.toml में कोई dependency नहीं है।'
      : 'This Cargo.toml has no dependencies.';
  }
  const parts: string[] = [];
  const group = (labelEn: string, labelHi: string, deps: CargoDep[]) => {
    if (deps.length === 0) {
      return;
    }
    parts.push(
      language === 'hi'
        ? `${deps.length} ${labelHi}: ${capped(deps.map((dep) => cargoDepLabel(dep, language)), MANIFEST_LIST_CAP, language)}।`
        : `${deps.length} ${labelEn}: ${capped(deps.map((dep) => cargoDepLabel(dep, language)), MANIFEST_LIST_CAP, language)}.`,
    );
  };
  group('direct Rust dependencies', 'direct Rust dependencies', direct);
  group('dev dependencies', 'dev dependencies', dev);
  group('build dependencies', 'build dependencies', build);
  if (target.length > 0) {
    const labels = target.map(
      (dep) => `${cargoDepLabel(dep, language)} for ${dep.target ?? 'a target'}`,
    );
    parts.push(
      language === 'hi'
        ? `${target.length} target-specific dependencies: ${capped(labels, MANIFEST_LIST_CAP, language)}।`
        : `${target.length} target-specific ${target.length === 1 ? 'dependency' : 'dependencies'}: ${capped(labels, MANIFEST_LIST_CAP, language)}.`,
    );
  }
  return parts.join(' ');
}

export function formatManifestNoFile(
  kind: 'go' | 'cargo',
  openName: string | undefined,
  language: ManifestLanguage = 'en',
): string {
  const wanted = kind === 'go' ? 'go.mod' : 'Cargo.toml';
  if (language === 'hi') {
    return openName
      ? `खुली फाइल ${openName} है, ${wanted} नहीं, और project folder में भी कोई ${wanted} नहीं मिला। पहले ${wanted} खोलिए।`
      : `कोई ${wanted} नहीं मिला। पहले वह फाइल खोलिए, फिर पूछिए।`;
  }
  return openName
    ? `The open file is ${openName}, not a ${wanted}, and there is no ${wanted} in the project folder. Open the ${wanted} first.`
    : `I found no ${wanted}. Open that file first, then ask again.`;
}
