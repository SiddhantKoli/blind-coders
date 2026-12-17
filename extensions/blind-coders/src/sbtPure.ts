/**
 * sbt build reader — pure TypeScript, no VS Code dependency.
 * Parses build.sbt (and other .sbt files) statically and
 * speaks its shape: name / organization / version /
 * scalaVersion settings (scoped `ThisBuild / …` included),
 * crossScalaVersions, lazy val projects with dependsOn /
 * aggregate, libraryDependencies (%% cross-versioned vs %
 * plain, % Test style scopes, exclusions counted), sbt
 * plugins from project/plugins.sbt, the sbt version from
 * project/build.properties, and resolvers by host only.
 *
 * Read-only by construction: sbt is never run, nothing is
 * downloaded or evaluated — a variable or expression is
 * spoken as its name, never resolved. Secret-looking
 * setting values (KEY / TOKEN / SECRET / PASSWORD segments,
 * camel-case split included, credentials included) are
 * never spoken, names only, and resolver URLs are spoken
 * as host only (credentials, path and query dropped).
 * Scanning respects strings (including triple-quoted and
 * interpolated) and comments (nested block comments, as
 * Scala allows); unbalanced brackets or unterminated
 * strings/comments are warned about by line, never
 * half-read silently.
 */

export type SbtLanguage = 'en' | 'hi';

export const SBT_LIST_CAP = 12;
export const SBT_SMALL_CAP = 8;

export function isSbtFileName(name: string): boolean {
  return /\.sbt$/i.test(name);
}

export interface SbtDependency {
  org?: string;
  name?: string;
  version?: string;
  /** Version written as a variable/expression, not evaluated. */
  versionExpr?: boolean;
  /** True for %% (cross-versioned), false for plain %. */
  cross: boolean;
  scope?: string;
  exclusions: number;
  /** Non-coordinate dependency, spoken as written. */
  expression?: string;
}

export interface SbtProject {
  name: string;
  dir?: string;
  dependsOn: string[];
  aggregate: string[];
  enablePlugins: string[];
}

export interface SbtResolver {
  name?: string;
  /** Host only; credentials/path/query never spoken. */
  host?: string;
}

export interface SbtInfo {
  name?: string;
  organization?: string;
  version?: string;
  scalaVersion?: string;
  /** scalaVersion set from a variable, spoken by name only. */
  scalaVersionExpr?: string;
  crossScalaVersions: string[];
  dependencies: SbtDependency[];
  projects: SbtProject[];
  /** addSbtPlugin entries found in this file. */
  plugins: SbtDependency[];
  resolvers: SbtResolver[];
  /** Secret-looking setting names; values never recorded. */
  secretSettings: string[];
  enablePlugins: string[];
  malformed: number[];
}

/** Neighbouring files the handler read beside the main file. */
export interface SbtExtras {
  pluginsText?: string;
  pluginsProblem?: 'tooLarge';
  buildPropertiesText?: string;
  buildPropertiesProblem?: 'tooLarge';
  /** Sibling build.sbt, when the main file is another .sbt. */
  buildText?: string;
  buildName?: string;
}

// ---------------------------------------------------------------------
// Scanner: identifiers, strings (plain, triple, interpolated), char
// and symbol literals, numbers, operator runs and newlines. Comments
// are dropped; braces inside strings/comments never reach balance.
// ---------------------------------------------------------------------

export interface SbtToken {
  kind: 'ident' | 'string' | 'number' | 'symbol' | 'newline';
  value: string;
  line: number;
}

const OPERATOR_CHARS = '!#%&*+-/:<=>?@\\^|~';

export function scanSbt(text: string): {
  tokens: SbtToken[];
  malformed: number[];
} {
  const tokens: SbtToken[] = [];
  const malformed: number[] = [];
  let i = 0;
  let line = 1;

  const peek = (offset = 0): string => text[i + offset] ?? '';
  const advance = (count = 1): void => {
    for (let n = 0; n < count && i < text.length; n++) {
      if (text[i] === '\n') {
        line += 1;
      }
      i += 1;
    }
  };

  /** Scan a string body starting at the opening quote(s). */
  const scanString = (): void => {
    const startLine = line;
    const triple = peek(1) === '"' && peek(2) === '"';
    advance(triple ? 3 : 1);
    let value = '';
    let closed = false;
    while (i < text.length) {
      if (triple) {
        if (text.startsWith('"""', i)) {
          advance(3);
          closed = true;
          break;
        }
        value += peek();
        advance();
        continue;
      }
      if (peek() === '\n') {
        break;
      }
      if (peek() === '"') {
        advance();
        closed = true;
        break;
      }
      if (peek() === '\\' && i + 1 < text.length) {
        const escaped = peek(1);
        value +=
          escaped === 'n'
            ? '\n'
            : escaped === 't'
              ? '\t'
              : escaped === 'r'
                ? '\r'
                : escaped;
        advance(2);
        continue;
      }
      value += peek();
      advance();
    }
    if (!closed) {
      malformed.push(startLine);
    }
    tokens.push({ kind: 'string', value, line: startLine });
  };

  while (i < text.length) {
    const ch = peek();
    if (ch === '\n') {
      tokens.push({ kind: 'newline', value: '\n', line });
      advance();
      continue;
    }
    if (/\s/.test(ch)) {
      advance();
      continue;
    }
    // Comments: // line, /* … */ block (nested, as Scala allows).
    if (ch === '/' && peek(1) === '/') {
      while (i < text.length && peek() !== '\n') {
        advance();
      }
      continue;
    }
    if (ch === '/' && peek(1) === '*') {
      const startLine = line;
      let depth = 0;
      while (i < text.length) {
        if (peek() === '/' && peek(1) === '*') {
          depth += 1;
          advance(2);
        } else if (peek() === '*' && peek(1) === '/') {
          depth -= 1;
          advance(2);
          if (depth === 0) {
            break;
          }
        } else {
          advance();
        }
      }
      if (depth > 0) {
        malformed.push(startLine);
      }
      continue;
    }
    if (ch === '"') {
      scanString();
      continue;
    }
    // Char literal ('a', '\n') or symbol literal ('foo).
    if (ch === "'") {
      const startLine = line;
      if (peek(1) === '\\' && peek(3) === "'") {
        tokens.push({ kind: 'string', value: peek(2), line: startLine });
        advance(4);
        continue;
      }
      if (peek(1) && peek(1) !== '\n' && peek(2) === "'") {
        tokens.push({ kind: 'string', value: peek(1), line: startLine });
        advance(3);
        continue;
      }
      if (/[A-Za-z_]/.test(peek(1))) {
        let value = "'";
        advance();
        while (i < text.length && /[A-Za-z0-9_]/.test(peek())) {
          value += peek();
          advance();
        }
        tokens.push({ kind: 'ident', value, line: startLine });
        continue;
      }
      tokens.push({ kind: 'symbol', value: ch, line });
      advance();
      continue;
    }
    // Backtick identifier (`type`).
    if (ch === '`') {
      const startLine = line;
      advance();
      let value = '';
      while (i < text.length && peek() !== '`' && peek() !== '\n') {
        value += peek();
        advance();
      }
      if (peek() === '`') {
        advance();
      } else {
        malformed.push(startLine);
      }
      tokens.push({ kind: 'ident', value, line: startLine });
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      const startLine = line;
      let value = '';
      while (i < text.length && /[A-Za-z0-9_$]/.test(peek())) {
        value += peek();
        advance();
      }
      // Interpolated string: s"…", f"…", raw"…", sql"…".
      if (peek() === '"') {
        scanString();
        continue;
      }
      tokens.push({ kind: 'ident', value, line: startLine });
      continue;
    }
    if (/[0-9]/.test(ch)) {
      const startLine = line;
      let value = '';
      while (i < text.length && /[0-9A-Za-z._]/.test(peek())) {
        if (peek() === '.' && !/[0-9]/.test(peek(1))) {
          break;
        }
        value += peek();
        advance();
      }
      tokens.push({ kind: 'number', value, line: startLine });
      continue;
    }
    if (OPERATOR_CHARS.includes(ch)) {
      const startLine = line;
      let value = '';
      while (i < text.length && OPERATOR_CHARS.includes(peek())) {
        // A comment start ends the operator run (a / b // note).
        if (peek() === '/' && (peek(1) === '/' || peek(1) === '*')) {
          break;
        }
        value += peek();
        advance();
      }
      if (value) {
        tokens.push({ kind: 'symbol', value, line: startLine });
        continue;
      }
    }
    tokens.push({ kind: 'symbol', value: ch, line });
    advance();
  }

  // Balance check over (), [] and {} outside strings/comments.
  const openFor: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  const stack: { value: string; line: number }[] = [];
  for (const token of tokens) {
    if (token.kind !== 'symbol') {
      continue;
    }
    if (token.value === '(' || token.value === '[' || token.value === '{') {
      stack.push({ value: token.value, line: token.line });
    } else if (openFor[token.value]) {
      const top = stack.at(-1);
      if (top && top.value === openFor[token.value]) {
        stack.pop();
      } else {
        malformed.push(token.line);
      }
    }
  }
  for (const unclosed of stack) {
    malformed.push(unclosed.line);
  }
  return { tokens, malformed };
}

// ---------------------------------------------------------------------
// Parser over the token stream.
// ---------------------------------------------------------------------

const SECRET_SEGMENTS = new Set([
  'KEY', 'TOKEN', 'SECRET', 'SECRETS', 'PASSWORD', 'PASSWD',
  'CREDENTIAL', 'CREDENTIALS', 'AUTH', 'PRIVATE', 'SESSION',
  'COOKIE', 'APIKEY',
]);

/** True when a setting name looks secret (camel-case segments count). */
export function isSecretSettingName(name: string): boolean {
  const segments = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  return segments.some((segment) => SECRET_SEGMENTS.has(segment));
}

/** Host of a URL, or undefined; credentials/path/query dropped. */
export function resolverHost(url: string): string | undefined {
  const match = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/(?:[^/@]*@)?([^/:?#]+)/.exec(
    url.trim(),
  );
  return match?.[1];
}

/** sbt.version from project/build.properties, if stated. */
export function sbtVersionFromProperties(text: string): string | undefined {
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) {
      continue;
    }
    const match = /^sbt\.version\s*[=:]\s*(\S+)\s*$/.exec(line);
    if (match) {
      return match[1];
    }
  }
  return undefined;
}

export function parseSbt(text: string): SbtInfo {
  const { tokens, malformed } = scanSbt(text);
  const info: SbtInfo = {
    crossScalaVersions: [],
    dependencies: [],
    projects: [],
    plugins: [],
    resolvers: [],
    secretSettings: [],
    enablePlugins: [],
    malformed,
  };

  const at = (index: number): SbtToken | undefined => {
    let k = index;
    while (tokens[k]?.kind === 'newline') {
      k += 1;
    }
    return tokens[k];
  };
  const past = (index: number): number => {
    let k = index;
    while (tokens[k]?.kind === 'newline') {
      k += 1;
    }
    return k + 1;
  };
  const isSym = (token: SbtToken | undefined, value: string): boolean =>
    token?.kind === 'symbol' && token.value === value;
  const isIdent = (token: SbtToken | undefined, value?: string): boolean =>
    token?.kind === 'ident' &&
    (value === undefined || token.value === value);

  /**
   * Value tokens starting at index: up to a newline or comma at
   * bracket depth zero (a trailing operator/comma/dot continues
   * onto the next line, as Scala allows), or a closing bracket
   * that belongs to an enclosing call.
   */
  const collectValue = (index: number): { list: SbtToken[]; end: number } => {
    const list: SbtToken[] = [];
    let depth = 0;
    let k = index;
    for (; k < tokens.length; k++) {
      const token = tokens[k];
      if (token.kind === 'newline') {
        if (depth > 0) {
          continue;
        }
        const last = list.at(-1);
        const continues =
          last !== undefined &&
          last.kind === 'symbol' &&
          last.value !== ')' &&
          last.value !== ']' &&
          last.value !== '}';
        // A following line starting with '.' chains on.
        const next = at(k + 1);
        if (continues || isSym(next, '.')) {
          continue;
        }
        break;
      }
      if (token.kind === 'symbol') {
        if (token.value === '(' || token.value === '[' || token.value === '{') {
          depth += 1;
        } else if (
          token.value === ')' ||
          token.value === ']' ||
          token.value === '}'
        ) {
          if (depth === 0) {
            break;
          }
          depth -= 1;
        } else if (token.value === ',' && depth === 0) {
          break;
        } else if (token.value === ';' && depth === 0) {
          break;
        }
      }
      list.push(token);
    }
    return { list, end: k };
  };

  /** Split a token list on top-level commas. */
  const splitCommas = (list: SbtToken[]): SbtToken[][] => {
    const parts: SbtToken[][] = [[]];
    let depth = 0;
    for (const token of list) {
      if (token.kind === 'symbol') {
        if (token.value === '(' || token.value === '[' || token.value === '{') {
          depth += 1;
        } else if (
          token.value === ')' ||
          token.value === ']' ||
          token.value === '}'
        ) {
          depth -= 1;
        } else if (token.value === ',' && depth === 0) {
          parts.push([]);
          continue;
        }
      }
      parts.at(-1)!.push(token);
    }
    return parts.filter((part) => part.length > 0);
  };

  /** Inner tokens of the parenthesised group opening at list[index]. */
  const parenInner = (
    list: SbtToken[],
    index: number,
  ): { inner: SbtToken[]; end: number } | undefined => {
    if (!isSym(list[index], '(')) {
      return undefined;
    }
    const inner: SbtToken[] = [];
    let depth = 0;
    for (let k = index; k < list.length; k++) {
      const token = list[k];
      if (isSym(token, '(')) {
        depth += 1;
        if (depth > 1) {
          inner.push(token);
        }
      } else if (isSym(token, ')')) {
        depth -= 1;
        if (depth === 0) {
          return { inner, end: k + 1 };
        }
        inner.push(token);
      } else if (depth >= 1) {
        inner.push(token);
      }
    }
    return { inner, end: list.length };
  };

  /** Readable rendering of an expression, capped, strings quoted. */
  const renderExpr = (list: SbtToken[]): string => {
    const rendered = list
      .map((token) =>
        token.kind === 'string' ? `"${token.value}"` : token.value,
      )
      .join(' ')
      .replace(/ \. /g, '.')
      .replace(/\( /g, '(')
      .replace(/ \)/g, ')');
    return rendered.length > 60 ? `${rendered.slice(0, 60)}…` : rendered;
  };

  /** One dependency item: "org" %% "name" % "ver" % Test exclude(…). */
  const parseDependency = (list: SbtToken[]): SbtDependency | undefined => {
    if (list.length === 0) {
      return undefined;
    }
    const exclusions =
      list.filter(
        (token, k) =>
          (isIdent(token, 'exclude') || isIdent(token, 'excludeAll')) &&
          isSym(list[k + 1], '('),
      ).length;
    const head =
      list[0].kind === 'string' &&
      (isSym(list[1], '%%') || isSym(list[1], '%')) &&
      list[2]?.kind === 'string' &&
      isSym(list[3], '%');
    if (!head) {
      return {
        cross: false,
        exclusions,
        expression: renderExpr(list),
      };
    }
    const dependency: SbtDependency = {
      org: list[0].value,
      name: list[2].value,
      cross: isSym(list[1], '%%'),
      exclusions,
    };
    let k = 4;
    if (list[k]?.kind === 'string' || list[k]?.kind === 'number') {
      dependency.version = list[k].value;
      k += 1;
    } else if (list[k]?.kind === 'ident') {
      // Dotted variable chain: Versions.cats
      const parts = [list[k].value];
      k += 1;
      while (isSym(list[k], '.') && list[k + 1]?.kind === 'ident') {
        parts.push(list[k + 1].value);
        k += 2;
      }
      dependency.version = parts.join('.');
      dependency.versionExpr = true;
    }
    // Optional % scope (Test, Compile, "test", …).
    if (isSym(list[k], '%') && list[k + 1]) {
      const scopeToken = list[k + 1];
      if (scopeToken.kind === 'ident' || scopeToken.kind === 'string') {
        dependency.scope = scopeToken.value;
      }
    }
    return dependency;
  };

  /** Dependencies in a libraryDependencies value (Seq or single). */
  const parseDependencyValue = (list: SbtToken[]): SbtDependency[] => {
    const dependencies: SbtDependency[] = [];
    let k = 0;
    let sawWrapper = false;
    while (k < list.length) {
      if (
        (isIdent(list[k], 'Seq') ||
          isIdent(list[k], 'List') ||
          isIdent(list[k], 'Vector')) &&
        isSym(list[k + 1], '(')
      ) {
        sawWrapper = true;
        const group = parenInner(list, k + 1);
        if (!group) {
          break;
        }
        for (const item of splitCommas(group.inner)) {
          const dependency = parseDependency(item);
          if (dependency) {
            dependencies.push(dependency);
          }
        }
        k = group.end;
        continue;
      }
      k += 1;
    }
    if (!sawWrapper) {
      const dependency = parseDependency(list);
      if (dependency) {
        dependencies.push(dependency);
      }
    }
    return dependencies;
  };

  const stringList = (list: SbtToken[]): string[] => {
    // Seq("a", "b") / List(…) / a lone string; variables skipped.
    const strings = list
      .filter((token) => token.kind === 'string')
      .map((token) => token.value);
    return strings;
  };

  const singleValue = (
    list: SbtToken[],
  ): { value?: string; expression?: string } => {
    if (list.length === 1 && list[0].kind === 'string') {
      return { value: list[0].value };
    }
    if (list.length === 1 && list[0].kind === 'number') {
      return { value: list[0].value };
    }
    if (list.length > 0) {
      return { expression: renderExpr(list) };
    }
    return {};
  };

  const addSecret = (name: string): void => {
    if (!info.secretSettings.includes(name)) {
      info.secretSettings.push(name);
    }
  };
  const addEnablePlugins = (names: string[]): void => {
    for (const name of names) {
      if (!info.enablePlugins.includes(name)) {
        info.enablePlugins.push(name);
      }
    }
  };

  /** Ident arguments of a call whose '(' is at list[index]. */
  const callIdentArgs = (list: SbtToken[], index: number): string[] => {
    const group = parenInner(list, index);
    if (!group) {
      return [];
    }
    return splitCommas(group.inner)
      .map((arg) => arg.find((token) => token.kind === 'ident')?.value)
      .filter((name): name is string => name !== undefined);
  };

  // Preferred (unscoped / ThisBuild) identity settings win over
  // project-scoped ones; first seen wins within each tier.
  const identity: Record<
    string,
    { preferred?: string; fallback?: string; expression?: string }
  > = {};

  const SETTING_OPS = new Set([':=', '+=', '++=', '-=', '--=']);

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.kind !== 'ident') {
      continue;
    }
    const word = token.value;

    // addSbtPlugin("org" % "name" % "version")
    if (word === 'addSbtPlugin' && isSym(at(i + 1), '(')) {
      const { list } = collectValue(i);
      const open = list.findIndex((t) => isSym(t, '('));
      const group = parenInner(list, open);
      if (group) {
        const plugin = parseDependency(group.inner);
        if (plugin && !plugin.expression) {
          info.plugins.push(plugin);
        }
      }
      continue;
    }

    // enablePlugins(A, B) anywhere (top level or project chain).
    if (word === 'enablePlugins' && isSym(at(i + 1), '(')) {
      const { list } = collectValue(i);
      const open = list.findIndex((t) => isSym(t, '('));
      addEnablePlugins(callIdentArgs(list, open));
      continue;
    }

    // (lazy) val name = (project in file("dir")).dependsOn(…)…
    if (
      (word === 'val' || word === 'lazy') &&
      (word === 'val' || isIdent(at(i + 1), 'val'))
    ) {
      const nameIndex = word === 'lazy' ? past(i + 1) : i + 1;
      const nameToken = at(nameIndex);
      if (nameToken?.kind === 'ident') {
        // Skip an optional type ascription up to '='.
        let eq = past(nameIndex);
        let guard = 0;
        while (
          at(eq) &&
          !isSym(at(eq), '=') &&
          !isSym(at(eq), ':=') &&
          guard < 8
        ) {
          eq = past(eq);
          guard += 1;
        }
        if (isSym(at(eq), '=')) {
          const { list } = collectValue(past(eq));
          if (list.some((t) => isIdent(t, 'project'))) {
            const project: SbtProject = {
              name: nameToken.value,
              dependsOn: [],
              aggregate: [],
              enablePlugins: [],
            };
            for (let k = 0; k < list.length; k++) {
              if (isIdent(list[k], 'file') && isSym(list[k + 1], '(')) {
                const dir = list[k + 2];
                if (dir?.kind === 'string' && project.dir === undefined) {
                  project.dir = dir.value;
                }
              } else if (
                isIdent(list[k], 'dependsOn') &&
                isSym(list[k + 1], '(')
              ) {
                project.dependsOn.push(
                  ...callIdentArgs(list, k + 1).filter(
                    (name) =>
                      !['ProjectRef', 'RootProject', 'ClasspathDependency'].includes(
                        name,
                      ),
                  ),
                );
              } else if (
                isIdent(list[k], 'aggregate') &&
                isSym(list[k + 1], '(')
              ) {
                project.aggregate.push(...callIdentArgs(list, k + 1));
              } else if (
                isIdent(list[k], 'enablePlugins') &&
                isSym(list[k + 1], '(')
              ) {
                project.enablePlugins.push(...callIdentArgs(list, k + 1));
              }
            }
            if (!info.projects.some((p) => p.name === project.name)) {
              info.projects.push(project);
            }
          } else if (isSecretSettingName(nameToken.value)) {
            // val apiToken = "…" — name only, value never recorded.
            addSecret(nameToken.value);
          }
        }
      }
      continue;
    }

    // Settings: [scope /]* key (:=|+=|++=|…) value, and the old
    // `key in ThisBuild := value` spelling.
    const chain: string[] = [word];
    let cursor = i;
    for (;;) {
      const slash = at(cursor + 1);
      const nextIdent = at(past(cursor + 1));
      if (isSym(slash, '/') && nextIdent?.kind === 'ident') {
        chain.push(nextIdent.value);
        cursor = past(cursor + 1);
        continue;
      }
      break;
    }
    let key = chain.at(-1)!;
    let scope = chain.slice(0, -1);
    let opIndex = past(cursor);
    if (
      chain.length === 1 &&
      isIdent(at(opIndex), 'in') &&
      at(past(opIndex))?.kind === 'ident'
    ) {
      scope = [at(past(opIndex))!.value];
      opIndex = past(past(opIndex));
    }
    const op = at(opIndex);
    if (!op || op.kind !== 'symbol' || !SETTING_OPS.has(op.value)) {
      continue;
    }
    // `a / b :=` where a is not a scope-like name is still a
    // setting in sbt; a lone `x :=` inside a block is one too.
    const { list: value } = collectValue(past(opIndex));
    const preferred =
      scope.length === 0 || scope.includes('ThisBuild');

    if (key === 'libraryDependencies') {
      info.dependencies.push(...parseDependencyValue(value));
      continue;
    }
    if (key === 'resolvers' || key === 'resolver') {
      const strings = stringList(value);
      const url = strings.find((s) => resolverHost(s) !== undefined);
      const name = strings.find((s) => s !== url);
      const exprName = value.some((t) => isIdent(t, 'Resolver'))
        ? renderExpr(value)
        : undefined;
      info.resolvers.push({
        name: name ?? exprName,
        host: url ? resolverHost(url) : undefined,
      });
      continue;
    }
    if (key === 'credentials' || isSecretSettingName(key)) {
      addSecret(key);
      continue;
    }
    if (key === 'crossScalaVersions') {
      for (const version of stringList(value)) {
        if (!info.crossScalaVersions.includes(version)) {
          info.crossScalaVersions.push(version);
        }
      }
      continue;
    }
    if (
      ['name', 'organization', 'version', 'scalaVersion'].includes(key)
    ) {
      const slot = (identity[key] ??= {});
      const { value: literal, expression } = singleValue(value);
      if (preferred) {
        slot.preferred ??= literal;
        if (key === 'scalaVersion' && expression && !literal) {
          slot.expression ??= expression;
        }
      } else {
        slot.fallback ??= literal;
      }
      continue;
    }
    // Any other setting: not spoken individually.
    void key;
  }

  info.name = identity.name?.preferred ?? identity.name?.fallback;
  info.organization =
    identity.organization?.preferred ?? identity.organization?.fallback;
  info.version = identity.version?.preferred ?? identity.version?.fallback;
  info.scalaVersion =
    identity.scalaVersion?.preferred ?? identity.scalaVersion?.fallback;
  if (!info.scalaVersion) {
    info.scalaVersionExpr = identity.scalaVersion?.expression;
  }
  return info;
}

// ---------------------------------------------------------------------
// Spoken formatting (English / Hindi)
// ---------------------------------------------------------------------

function capped(
  items: string[],
  cap: number,
  language: SbtLanguage,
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

function malformedWarning(
  malformed: number[],
  language: SbtLanguage,
): string | undefined {
  if (malformed.length === 0) {
    return undefined;
  }
  const lines = [...new Set(malformed)].slice(0, 4).join(', ');
  return language === 'hi'
    ? `चेतावनी: कुछ हिस्सा ठीक से नहीं पढ़ा गया (लाइन ${lines}), इसलिए यह जानकारी अधूरी हो सकती है।`
    : `Warning: part of the file did not parse cleanly (line ${lines}), so this may be incomplete.`;
}

function readOnlyNote(language: SbtLanguage): string {
  return language === 'hi'
    ? 'मैंने sbt नहीं चलाया और कुछ download नहीं किया; यह सिर्फ पढ़ना है।'
    : 'I did not run sbt or download anything; this is read-only.';
}

function dependencyLabel(
  dependency: SbtDependency,
  language: SbtLanguage,
): string {
  if (dependency.expression) {
    return language === 'hi'
      ? `${dependency.expression} (expression, value नहीं पढ़ी गई)`
      : `${dependency.expression} (expression, not evaluated)`;
  }
  const notes: string[] = [
    dependency.cross
      ? language === 'hi'
        ? 'cross-versioned, %%'
        : 'cross-versioned, %%'
      : language === 'hi'
        ? 'plain %, cross-versioned नहीं'
        : 'plain %, not cross-versioned',
  ];
  if (dependency.versionExpr) {
    notes.push(
      language === 'hi' ? 'version variable है' : 'version is a variable',
    );
  }
  if (dependency.scope) {
    notes.push(
      language === 'hi'
        ? `${dependency.scope} scope`
        : `${dependency.scope} scope`,
    );
  }
  if (dependency.exclusions > 0) {
    notes.push(
      language === 'hi'
        ? `${dependency.exclusions} exclusions`
        : `${dependency.exclusions} ${dependency.exclusions === 1 ? 'exclusion' : 'exclusions'}`,
    );
  }
  const coordinate = `${dependency.org} ${dependency.cross ? '%%' : '%'} ${dependency.name}${dependency.version ? ` % ${dependency.version}` : ''}`;
  return `${coordinate} (${notes.join('; ')})`;
}

function pluginLabel(plugin: SbtDependency): string {
  return `${plugin.org} ${plugin.cross ? '%%' : '%'} ${plugin.name}${plugin.version ? ` % ${plugin.version}` : ''}`;
}

function projectLabel(project: SbtProject, language: SbtLanguage): string {
  const notes: string[] = [];
  if (project.dir && project.dir !== '.') {
    notes.push(
      language === 'hi' ? `${project.dir} में` : `in ${project.dir}`,
    );
  }
  if (project.dependsOn.length > 0) {
    notes.push(
      language === 'hi'
        ? `${project.dependsOn.join(', ')} पर depends करता है`
        : `depends on ${project.dependsOn.join(', ')}`,
    );
  }
  if (project.aggregate.length > 0) {
    notes.push(
      language === 'hi'
        ? `${project.aggregate.join(', ')} को aggregate करता है`
        : `aggregates ${project.aggregate.join(', ')}`,
    );
  }
  return notes.length > 0
    ? `${project.name} (${notes.join('; ')})`
    : project.name;
}

/** The build text a focused question should read. */
function focusedBuild(
  text: string,
  fileName: string,
  extras: SbtExtras,
): { text: string; fileName: string } {
  if (
    fileName.toLowerCase() !== 'build.sbt' &&
    extras.buildText !== undefined
  ) {
    return { text: extras.buildText, fileName: extras.buildName ?? 'build.sbt' };
  }
  return { text, fileName };
}

export function formatSbtExplain(
  text: string,
  language: SbtLanguage = 'en',
  fileName = 'build.sbt',
  extras: SbtExtras = {},
): string {
  const info = parseSbt(text);
  const parts: string[] = [];
  parts.push(
    language === 'hi'
      ? `यह ${fileName} है। ${readOnlyNote(language)}`
      : `This is ${fileName}. ${readOnlyNote(language)}`,
  );

  const identityBits: string[] = [];
  if (info.name) {
    identityBits.push(
      language === 'hi' ? `नाम ${info.name}` : `name ${info.name}`,
    );
  }
  if (info.organization) {
    identityBits.push(`organization ${info.organization}`);
  }
  if (info.version) {
    identityBits.push(`version ${info.version}`);
  }
  if (identityBits.length > 0) {
    parts.push(
      language === 'hi'
        ? `Project: ${identityBits.join(', ')}।`
        : `The project has ${identityBits.join(', ')}.`,
    );
  }
  if (info.scalaVersion) {
    parts.push(
      language === 'hi'
        ? `Scala version ${info.scalaVersion} है।`
        : `The Scala version is ${info.scalaVersion}.`,
    );
  } else if (info.scalaVersionExpr) {
    parts.push(
      language === 'hi'
        ? `scalaVersion ${info.scalaVersionExpr} से set है, जिसे मैंने evaluate नहीं किया।`
        : `scalaVersion is set from ${info.scalaVersionExpr}, which I did not evaluate.`,
    );
  }
  if (info.crossScalaVersions.length > 0) {
    parts.push(
      language === 'hi'
        ? `Cross Scala versions: ${capped(info.crossScalaVersions, SBT_SMALL_CAP, language)}।`
        : `Cross-built for Scala ${capped(info.crossScalaVersions, SBT_SMALL_CAP, language)}.`,
    );
  }

  if (extras.buildPropertiesProblem === 'tooLarge') {
    parts.push(
      language === 'hi'
        ? 'project/build.properties एक megabyte से बड़ी है, इसलिए sbt version नहीं पढ़ा।'
        : 'project/build.properties is over one megabyte, so I did not read the sbt version.',
    );
  } else if (extras.buildPropertiesText !== undefined) {
    const sbtVersion = sbtVersionFromProperties(extras.buildPropertiesText);
    if (sbtVersion) {
      parts.push(
        language === 'hi'
          ? `sbt version ${sbtVersion} है (project/build.properties से)।`
          : `The sbt version is ${sbtVersion} (from project/build.properties).`,
      );
    }
  }

  if (info.projects.length > 0) {
    parts.push(
      language === 'hi'
        ? `${info.projects.length} projects बनाए गए हैं: ${capped(info.projects.map((p) => projectLabel(p, language)), SBT_SMALL_CAP, language)}।`
        : `${info.projects.length} ${info.projects.length === 1 ? 'project is' : 'projects are'} defined: ${capped(info.projects.map((p) => projectLabel(p, language)), SBT_SMALL_CAP, language)}.`,
    );
  }

  // Plugins: this file's own addSbtPlugin lines plus
  // project/plugins.sbt beside it, deduplicated.
  const plugins = [...info.plugins];
  let pluginsWarning: string | undefined;
  if (extras.pluginsProblem === 'tooLarge') {
    parts.push(
      language === 'hi'
        ? 'project/plugins.sbt एक megabyte से बड़ी है, इसलिए plugins नहीं पढ़े।'
        : 'project/plugins.sbt is over one megabyte, so I did not read the plugins.',
    );
  } else if (extras.pluginsText !== undefined) {
    const fromFile = parseSbt(extras.pluginsText);
    pluginsWarning = malformedWarning(fromFile.malformed, language);
    for (const plugin of fromFile.plugins) {
      if (
        !plugins.some(
          (p) => p.org === plugin.org && p.name === plugin.name,
        )
      ) {
        plugins.push(plugin);
      }
    }
  }
  if (plugins.length > 0) {
    const fromPluginsFile =
      extras.pluginsText !== undefined &&
      fileName.toLowerCase() !== 'plugins.sbt';
    parts.push(
      language === 'hi'
        ? `${plugins.length} sbt plugins हैं${fromPluginsFile ? ' (project/plugins.sbt से)' : ''}: ${capped(plugins.map(pluginLabel), SBT_SMALL_CAP, language)}।`
        : `${plugins.length} sbt ${plugins.length === 1 ? 'plugin' : 'plugins'}${fromPluginsFile ? ' (from project/plugins.sbt)' : ''}: ${capped(plugins.map(pluginLabel), SBT_SMALL_CAP, language)}.`,
    );
  }
  if (pluginsWarning) {
    parts.push(pluginsWarning);
  }

  if (info.dependencies.length > 0) {
    parts.push(
      language === 'hi'
        ? `${info.dependencies.length} library dependencies हैं; "sbt dependencies batao" कहने पर पूरी सूची मिलेगी।`
        : `${info.dependencies.length} library ${info.dependencies.length === 1 ? 'dependency' : 'dependencies'}; say "list sbt dependencies" for the list.`,
    );
  } else if (fileName.toLowerCase() === 'build.sbt') {
    parts.push(
      language === 'hi'
        ? 'इस फाइल में कोई library dependency नहीं दी गई।'
        : 'No library dependencies are declared in this file.',
    );
  }

  if (info.enablePlugins.length > 0) {
    parts.push(
      language === 'hi'
        ? `Enabled plugins: ${capped(info.enablePlugins, SBT_SMALL_CAP, language)}।`
        : `Enabled plugins: ${capped(info.enablePlugins, SBT_SMALL_CAP, language)}.`,
    );
  }
  if (info.resolvers.length > 0) {
    const labels = info.resolvers.map((resolver) =>
      resolver.name && resolver.host
        ? `${resolver.name} at ${resolver.host}`
        : (resolver.host ?? resolver.name ?? 'resolver'),
    );
    parts.push(
      language === 'hi'
        ? `Resolvers (सिर्फ host): ${capped(labels, SBT_SMALL_CAP, language)}।`
        : `Resolvers (host only): ${capped(labels, SBT_SMALL_CAP, language)}.`,
    );
  }
  if (info.secretSettings.length > 0) {
    parts.push(
      language === 'hi'
        ? `Secret जैसी settings set हैं, पर उनकी values छिपी हैं: ${capped(info.secretSettings, SBT_SMALL_CAP, language)}।`
        : `Secret-looking settings are set but their values are hidden: ${capped(info.secretSettings, SBT_SMALL_CAP, language)}.`,
    );
  }
  if (
    identityBits.length === 0 &&
    !info.scalaVersion &&
    !info.scalaVersionExpr &&
    info.projects.length === 0 &&
    plugins.length === 0 &&
    info.dependencies.length === 0
  ) {
    parts.push(
      language === 'hi'
        ? 'इस फाइल में कोई नाम, scala version, project, plugin या dependency नहीं मिली।'
        : 'No name, Scala version, projects, plugins or dependencies were found in this file.',
    );
  }
  const warning = malformedWarning(info.malformed, language);
  if (warning) {
    parts.push(warning);
  }
  return parts.join(' ');
}

export function formatSbtDependencies(
  text: string,
  language: SbtLanguage = 'en',
  fileName = 'build.sbt',
  extras: SbtExtras = {},
): string {
  const build = focusedBuild(text, fileName, extras);
  const info = parseSbt(build.text);
  const warning = malformedWarning(info.malformed, language);
  if (info.dependencies.length === 0) {
    const empty =
      language === 'hi'
        ? `${build.fileName} में कोई library dependency नहीं दी गई। ${readOnlyNote(language)}`
        : `${build.fileName} declares no library dependencies. ${readOnlyNote(language)}`;
    return warning ? `${empty} ${warning}` : empty;
  }
  const list =
    language === 'hi'
      ? `${build.fileName} में ${info.dependencies.length} library dependencies हैं: ${capped(info.dependencies.map((d) => dependencyLabel(d, language)), SBT_LIST_CAP, language)}। ${readOnlyNote(language)}`
      : `${build.fileName} declares ${info.dependencies.length} library ${info.dependencies.length === 1 ? 'dependency' : 'dependencies'}: ${capped(info.dependencies.map((d) => dependencyLabel(d, language)), SBT_LIST_CAP, language)}. ${readOnlyNote(language)}`;
  return warning ? `${list} ${warning}` : list;
}

export function formatSbtScalaVersion(
  text: string,
  language: SbtLanguage = 'en',
  fileName = 'build.sbt',
  extras: SbtExtras = {},
): string {
  const build = focusedBuild(text, fileName, extras);
  const info = parseSbt(build.text);
  const warning = malformedWarning(info.malformed, language);
  const parts: string[] = [];
  if (info.scalaVersion) {
    parts.push(
      language === 'hi'
        ? `${build.fileName} में Scala version ${info.scalaVersion} है।`
        : `This uses Scala ${info.scalaVersion} (scalaVersion in ${build.fileName}).`,
    );
  } else if (info.scalaVersionExpr) {
    parts.push(
      language === 'hi'
        ? `scalaVersion ${info.scalaVersionExpr} से set है, जिसे मैंने evaluate नहीं किया, इसलिए पक्का version नहीं बता सकता।`
        : `scalaVersion is set from ${info.scalaVersionExpr}, which I did not evaluate, so I cannot state the exact version.`,
    );
  } else {
    parts.push(
      language === 'hi'
        ? `${build.fileName} में scalaVersion set नहीं है, इसलिए Scala version यहाँ नहीं दिया गया; मैं कोई default नहीं मान रहा।`
        : `No scalaVersion is set in ${build.fileName}, so the Scala version is not stated here; I am not assuming a default.`,
    );
  }
  if (info.crossScalaVersions.length > 0) {
    parts.push(
      language === 'hi'
        ? `Cross Scala versions: ${capped(info.crossScalaVersions, SBT_SMALL_CAP, language)}।`
        : `Cross Scala versions: ${capped(info.crossScalaVersions, SBT_SMALL_CAP, language)}.`,
    );
  }
  parts.push(readOnlyNote(language));
  if (warning) {
    parts.push(warning);
  }
  return parts.join(' ');
}

export function formatSbtNoFile(
  openName: string | undefined,
  language: SbtLanguage = 'en',
): string {
  if (language === 'hi') {
    return openName
      ? `खुली फाइल ${openName} है, कोई sbt फाइल नहीं, और इस फोल्डर से project folder तक कोई build.sbt नहीं मिली। पहले वह फाइल खोलिए।`
      : 'कोई sbt फाइल नहीं मिली। पहले build.sbt खोलिए, फिर पूछिए।';
  }
  return openName
    ? `The open file is ${openName}, not an sbt file, and I found no build.sbt beside it or up to the project folder. Open build.sbt first.`
    : 'I found no sbt file. Open build.sbt first, then ask again.';
}

export function formatSbtTooLarge(
  fileName: string,
  language: SbtLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा।`
    : `${fileName} is over one megabyte, so I did not read it.`;
}
