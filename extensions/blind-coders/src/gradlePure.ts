/**
 * Gradle reader — pure TypeScript, no VS Code dependency.
 * Parses a Gradle build statically (Groovy or Kotlin DSL)
 * and speaks its shape: plugins with versions, repositories,
 * Android basics (namespace, compile/min/target SDK,
 * applicationId, version), Java/Kotlin language versions,
 * dependencies by configuration (version-catalog `libs.*`
 * references and project dependencies named as such), tasks
 * defined in the file, included modules from the settings
 * file, the version catalog, the wrapper version, and
 * gradle.properties keys.
 *
 * Read-only by construction: gradle is never run, nothing is
 * downloaded or evaluated — a variable or expression is
 * spoken as its name, never resolved. Secret-looking
 * property values (KEY / TOKEN / SECRET / PASSWORD segments,
 * camel-case split included) are never spoken, names only,
 * and repository/wrapper URLs are spoken without any
 * credentials or query string. Block tracking respects
 * strings (single, double and triple quoted) and comments;
 * unbalanced braces/parentheses or unterminated strings and
 * comments are warned about by line, never half-read
 * silently. Standard lifecycle tasks (build, test, clean)
 * are not invented: only tasks this file defines are listed.
 */

export type GradleLanguage = 'en' | 'hi';

export const GRADLE_LIST_CAP = 12;
export const GRADLE_SMALL_CAP = 8;
export const GRADLE_MODULE_CAP = 12;

export type GradleFileKind = 'build' | 'settings' | 'properties';

export function gradleFileKind(name: string): GradleFileKind | undefined {
  const lower = name.toLowerCase();
  if (lower === 'build.gradle' || lower === 'build.gradle.kts') {
    return 'build';
  }
  if (lower === 'settings.gradle' || lower === 'settings.gradle.kts') {
    return 'settings';
  }
  if (lower === 'gradle.properties') {
    return 'properties';
  }
  return undefined;
}

export function isGradleFileName(name: string): boolean {
  return gradleFileKind(name) !== undefined;
}

export interface GradlePlugin {
  id: string;
  version?: string;
  applyFalse: boolean;
  /** True when declared as alias(libs.plugins.…). */
  catalogRef: boolean;
}

export interface GradleRepository {
  name: string;
  /** Credential/query-stripped URL for a custom maven/ivy repo. */
  url?: string;
}

export type GradleDependencyKind =
  | 'coordinate'
  | 'catalog'
  | 'project'
  | 'platform'
  | 'files'
  | 'expression';

export interface GradleDependency {
  configuration: string;
  coordinate: string;
  kind: GradleDependencyKind;
}

export interface GradleTaskDef {
  name: string;
  type?: string;
}

export interface GradleAndroid {
  namespace?: string;
  compileSdk?: string;
  minSdk?: string;
  targetSdk?: string;
  applicationId?: string;
  versionCode?: string;
  versionName?: string;
}

export interface GradleInfo {
  plugins: GradlePlugin[];
  repositories: GradleRepository[];
  dependencies: GradleDependency[];
  tasks: GradleTaskDef[];
  android?: GradleAndroid;
  group?: string;
  version?: string;
  rootProjectName?: string;
  includedModules: string[];
  includedBuilds: string[];
  javaVersion?: string;
  javaTargetVersion?: string;
  kotlinJvmTarget?: string;
  /** Top-level block names, first-seen order, for orientation. */
  topBlocks: string[];
  malformed: number[];
}

/** Neighbouring files the handler read beside the main file. */
export interface GradleExtras {
  settingsText?: string;
  settingsName?: string;
  settingsProblem?: 'tooLarge';
  catalogText?: string;
  catalogProblem?: 'tooLarge';
  wrapperText?: string;
  wrapperProblem?: 'tooLarge';
  propertiesText?: string;
  propertiesProblem?: 'tooLarge';
  /** Sibling build file, when the main file is settings/properties. */
  buildText?: string;
  buildName?: string;
}

// ---------------------------------------------------------------------
// Tokenizer: identifiers, string literals (single, double, triple),
// numbers, symbols and newlines. Comments are dropped; braces inside
// strings or comments never reach the block tracker.
// ---------------------------------------------------------------------

export interface GradleToken {
  kind: 'ident' | 'string' | 'number' | 'symbol' | 'newline';
  value: string;
  line: number;
}

export function scanGradle(text: string): {
  tokens: GradleToken[];
  malformed: number[];
} {
  const tokens: GradleToken[] = [];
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
    // Comments: // line, /* … */ block (nested, as Kotlin allows).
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
    // String literals: triple single/double first, then single/double.
    // A Kotlin char literal ('a') scans as a short string, harmlessly.
    if (ch === "'" || ch === '"') {
      const startLine = line;
      const triple = peek(1) === ch && peek(2) === ch;
      const quote = triple ? ch.repeat(3) : ch;
      advance(quote.length);
      let value = '';
      let closed = false;
      while (i < text.length) {
        if (text.startsWith(quote, i)) {
          // In a triple-quoted string a lone quote is content; the
          // startsWith check above only fires on the full quote.
          advance(quote.length);
          closed = true;
          break;
        }
        if (!triple && peek() === '\n') {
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
      continue;
    }
    // Backtick identifier (Kotlin DSL: `java-library`).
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
      tokens.push({ kind: 'ident', value, line: startLine });
      continue;
    }
    if (/[0-9]/.test(ch)) {
      const startLine = line;
      let value = '';
      while (i < text.length && /[0-9A-Za-z._]/.test(peek())) {
        // Stop before a trailing dot that starts a member access.
        if (peek() === '.' && !/[0-9]/.test(peek(1))) {
          break;
        }
        value += peek();
        advance();
      }
      tokens.push({ kind: 'number', value, line: startLine });
      continue;
    }
    const two = text.slice(i, i + 2);
    if (
      ['::', '->', '==', '!=', '>=', '<=', '+=', '-=', '?.', '?:', '..', '&&', '||'].includes(
        two,
      )
    ) {
      tokens.push({ kind: 'symbol', value: two, line });
      advance(2);
      continue;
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
// Parser over the token stream, tracking the enclosing block names.
// ---------------------------------------------------------------------

const REPOSITORY_CALLS = new Set([
  'mavenCentral', 'google', 'mavenLocal', 'gradlePluginPortal',
  'jcenter', 'maven', 'ivy', 'flatDir', 'exclusiveContent',
  'mavenContent',
]);

const DEPENDENCY_SKIP = new Set([
  'constraints', 'resolutionStrategy', 'modules', 'exclude',
  'because', 'version', 'capabilities', 'attributes', 'artifact',
]);

function sanitizeUrl(url: string): string {
  const stripped = url
    .replace(/^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)[^/@]*@/, '$1')
    .split(/[?#]/)[0];
  return stripped.length > 80 ? `${stripped.slice(0, 80)}…` : stripped;
}

function normalizeJavaVersion(raw: string): string {
  const versionMatch = /VERSION_(\d+)(?:_(\d+))?/.exec(raw);
  if (versionMatch) {
    return versionMatch[2]
      ? `${versionMatch[1]}.${versionMatch[2]}`
      : versionMatch[1];
  }
  const jvmMatch = /JVM_(\d+)(?:_(\d+))?/.exec(raw);
  if (jvmMatch) {
    return jvmMatch[2] ? `${jvmMatch[1]}.${jvmMatch[2]}` : jvmMatch[1];
  }
  return raw.replace(/^JavaVersion\./, '').replace(/^['"]|['"]$/g, '');
}

export function parseGradle(text: string): GradleInfo {
  const { tokens, malformed } = scanGradle(text);
  const info: GradleInfo = {
    plugins: [],
    repositories: [],
    dependencies: [],
    tasks: [],
    includedModules: [],
    includedBuilds: [],
    topBlocks: [],
    malformed,
  };

  /** Meaningful token at/after index (newlines skipped), or undefined. */
  const at = (index: number): GradleToken | undefined => {
    let k = index;
    while (tokens[k]?.kind === 'newline') {
      k += 1;
    }
    return tokens[k];
  };
  const isSym = (token: GradleToken | undefined, value: string): boolean =>
    token?.kind === 'symbol' && token.value === value;
  const isIdent = (
    token: GradleToken | undefined,
    value?: string,
  ): boolean =>
    token?.kind === 'ident' && (value === undefined || token.value === value);

  /** Index just past the meaningful token at/after `index`. */
  const past = (index: number): number => {
    let k = index;
    while (tokens[k]?.kind === 'newline') {
      k += 1;
    }
    return k + 1;
  };

  /** Dotted chain starting at a meaningful index: libs.plugins.foo. */
  const readChain = (
    index: number,
  ): { chain: string; end: number } | undefined => {
    const first = at(index);
    if (!isIdent(first)) {
      return undefined;
    }
    let chain = first!.value;
    let k = past(index);
    for (;;) {
      if (isSym(at(k), '.') && isIdent(at(past(k)))) {
        chain += `.${at(past(k))!.value}`;
        k = past(past(k));
      } else {
        break;
      }
    }
    return { chain, end: k };
  };

  /** Tokens of the statement starting at index, up to its newline. */
  const statementTokens = (index: number): GradleToken[] => {
    const out: GradleToken[] = [];
    let depth = 0;
    for (let k = index; k < tokens.length; k++) {
      const token = tokens[k];
      if (token.kind === 'newline' && depth === 0) {
        break;
      }
      if (token.kind === 'symbol') {
        if (token.value === '(' || token.value === '[') {
          depth += 1;
        } else if (token.value === ')' || token.value === ']') {
          depth = Math.max(0, depth - 1);
        } else if (token.value === '{' && depth === 0) {
          break;
        } else if (token.value === ';' && depth === 0) {
          break;
        }
      }
      if (token.kind !== 'newline') {
        out.push(token);
      }
    }
    return out;
  };

  /** First string after keyword `key` in a token list (key = "v" / key "v" / key uri("v")). */
  const stringAfter = (
    list: GradleToken[],
    key: string,
  ): string | undefined => {
    for (let k = 0; k < list.length; k++) {
      if (isIdent(list[k], key)) {
        for (let m = k + 1; m < Math.min(k + 5, list.length); m++) {
          if (list[m].kind === 'string') {
            return list[m].value;
          }
          if (list[m].kind === 'ident' && list[m].value !== 'uri') {
            break;
          }
        }
      }
    }
    return undefined;
  };

  const android = (): GradleAndroid => {
    info.android ??= {};
    return info.android;
  };

  // Block stack: name of each enclosing { … } block.
  const blocks: string[] = [];
  const inBlock = (name: string): boolean => blocks.includes(name);
  const innermost = (): string | undefined => blocks.at(-1);

  /** Name for a block whose '{' is at token index `brace`. */
  const blockName = (brace: number): string => {
    // Walk back over meaningful tokens before the brace.
    const prev: GradleToken[] = [];
    for (let k = brace - 1; k >= 0 && prev.length < 40; k--) {
      if (tokens[k].kind !== 'newline') {
        prev.push(tokens[k]);
      }
    }
    const [p0, p1] = prev;
    if (!p0) {
      return '';
    }
    if (isSym(p0, ')')) {
      // ident ( args ) { — find the matching '(' and the ident before it.
      let depth = 0;
      for (let k = 0; k < prev.length; k++) {
        if (isSym(prev[k], ')')) {
          depth += 1;
        } else if (isSym(prev[k], '(')) {
          depth -= 1;
          if (depth === 0) {
            // Skip a generic <…> between name and paren if present.
            let m = k + 1;
            if (isSym(prev[m], '>')) {
              let angle = 0;
              while (m < prev.length) {
                if (isSym(prev[m], '>')) {
                  angle += 1;
                } else if (isSym(prev[m], '<')) {
                  angle -= 1;
                  if (angle === 0) {
                    m += 1;
                    break;
                }
                }
                m += 1;
              }
            }
            return prev[m]?.kind === 'ident' ? prev[m].value : '';
          }
        }
      }
      return '';
    }
    if (p0.kind === 'ident' || p0.kind === 'string') {
      // ident {, or assignment ident = {, or a chain a.b {.
      if (isSym(p1, '=')) {
        return prev[2]?.kind === 'ident' ? prev[2].value : p0.value;
      }
      return p0.value;
    }
    return '';
  };

  /** Type named in a task registration argument list, if stated. */
  const taskType = (list: GradleToken[]): string | undefined => {
    for (let k = 0; k < list.length; k++) {
      if (
        isIdent(list[k], 'type') &&
        (isSym(list[k + 1], ':') || isSym(list[k + 1], '='))
      ) {
        return list[k + 2]?.kind === 'ident' ? list[k + 2].value : undefined;
      }
      if (isSym(list[k], '::') && list[k - 1]?.kind === 'ident') {
        return list[k - 1].value;
      }
      if (isSym(list[k], '.') && isIdent(list[k + 1], 'class')) {
        return list[k - 1]?.kind === 'ident' ? list[k - 1].value : undefined;
      }
      if (isSym(list[k], '<') && list[k + 1]?.kind === 'ident') {
        return list[k + 1].value;
      }
    }
    // register("name", Copy) — a bare second argument identifier.
    const comma = list.findIndex((t) => isSym(t, ','));
    if (comma >= 0 && list[comma + 1]?.kind === 'ident') {
      return list[comma + 1].value;
    }
    return undefined;
  };

  const addTask = (name: string, type: string | undefined): void => {
    if (name && !info.tasks.some((task) => task.name === name)) {
      info.tasks.push({ name, type });
    }
  };

  let statementStart = true;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.kind === 'newline' || isSym(token, ';')) {
      statementStart = true;
      continue;
    }
    if (isSym(token, '{')) {
      const name = blockName(i);
      if (blocks.length === 0 && name && !info.topBlocks.includes(name)) {
        info.topBlocks.push(name);
      }
      blocks.push(name);
      statementStart = true;
      continue;
    }
    if (isSym(token, '}')) {
      blocks.pop();
      statementStart = true;
      continue;
    }
    const wasStart = statementStart;
    statementStart = false;
    if (token.kind !== 'ident') {
      continue;
    }
    const word = token.value;
    const next = at(i + 1);

    // --- settings: include / includeBuild / rootProject.name --------
    if ((word === 'include' || word === 'includeBuild') && wasStart) {
      const list = statementTokens(i);
      const names = list
        .slice(1)
        .filter((t) => t.kind === 'string')
        .map((t) => t.value);
      const target =
        word === 'include' ? info.includedModules : info.includedBuilds;
      for (const name of names) {
        if (!target.includes(name)) {
          target.push(name);
        }
      }
      continue;
    }
    if (word === 'rootProject' && isSym(next, '.')) {
      const nameValue = stringAfter(statementTokens(i), 'name');
      if (nameValue) {
        info.rootProjectName = nameValue;
      }
      continue;
    }

    // --- tasks defined in this file ---------------------------------
    // val x by tasks.registering(Copy::class) / tasks.create("x")
    if (
      (word === 'val' || word === 'var') &&
      wasStart &&
      isIdent(at(i + 1)) &&
      isIdent(at(past(i + 1)), 'by')
    ) {
      const list = statementTokens(i);
      if (
        list.some(
          (t) =>
            isIdent(t, 'registering') ||
            isIdent(t, 'creating') ||
            isIdent(t, 'register') ||
            isIdent(t, 'create'),
        )
      ) {
        addTask(at(i + 1)!.value, taskType(list));
      }
      continue;
    }
    if (word === 'tasks' && isSym(next, '.')) {
      const method = at(past(i + 1));
      if (
        method?.kind === 'ident' &&
        ['register', 'create'].includes(method.value)
      ) {
        const list = statementTokens(i);
        const name = list.find((t) => t.kind === 'string')?.value;
        if (name) {
          addTask(name, taskType(list));
        }
      }
      continue;
    }
    if (
      wasStart &&
      innermost() === 'tasks' &&
      (word === 'register' || word === 'create')
    ) {
      const list = statementTokens(i);
      const name = list.find((t) => t.kind === 'string')?.value;
      if (name) {
        addTask(name, taskType(list));
      }
      continue;
    }
    if (wasStart && word === 'task') {
      // task name { }, task('name', type: Copy), task name(type: Copy)
      const list = statementTokens(i);
      const nameToken = list[1];
      const name =
        nameToken?.kind === 'string' || nameToken?.kind === 'ident'
          ? nameToken.value
          : undefined;
      // task('name') puts the string second; task name puts ident second.
      const parenName =
        isSym(nameToken, '(') && list[2]?.kind === 'string'
          ? list[2].value
          : undefined;
      addTask(parenName ?? name ?? '', taskType(list));
      continue;
    }

    // --- plugins block ----------------------------------------------
    if (wasStart && innermost() === 'plugins') {
      const list = statementTokens(i);
      const applyFalse = list.some(
        (t, k) => isIdent(t, 'apply') && isIdent(list[k + 1], 'false'),
      );
      let version = stringAfter(list, 'version');
      if (!version) {
        const versionAt = list.findIndex((t) => isIdent(t, 'version'));
        if (versionAt >= 0 && list[versionAt + 1]?.kind === 'ident') {
          // version = libs.versions.x / version someVariable
          const parts: string[] = [];
          for (let k = versionAt + 1; k < list.length; k++) {
            if (list[k].kind === 'ident') {
              parts.push(list[k].value);
            } else if (!isSym(list[k], '.') && !isSym(list[k], '=')) {
              break;
            }
          }
          version = parts.join('.') || undefined;
        }
      }
      if (word === 'id') {
        const id = list.find((t) => t.kind === 'string')?.value;
        if (id) {
          info.plugins.push({ id, version, applyFalse, catalogRef: false });
        }
      } else if (word === 'kotlin') {
        const arg = list.find((t) => t.kind === 'string')?.value;
        info.plugins.push({
          id: arg ? `kotlin ${arg}` : 'kotlin',
          version,
          applyFalse,
          catalogRef: false,
        });
      } else if (word === 'alias') {
        const chainParts: string[] = [];
        for (const t of list.slice(1)) {
          if (t.kind === 'ident') {
            if (t.value === 'apply' || t.value === 'version') {
              break;
            }
            chainParts.push(t.value);
          } else if (!isSym(t, '.') && !isSym(t, '(')) {
            break;
          }
        }
        const chain = chainParts.join('.');
        if (chain) {
          info.plugins.push({
            id: chain,
            version,
            applyFalse,
            catalogRef: true,
          });
        }
      } else if (!['version', 'apply'].includes(word)) {
        // Bare plugin id: java, `java-library`, application, groovy…
        info.plugins.push({ id: word, version, applyFalse, catalogRef: false });
      }
      continue;
    }
    // apply plugin: 'java' / apply(plugin = "kotlin-android")
    if (wasStart && word === 'apply' && !inBlock('plugins')) {
      const list = statementTokens(i);
      const id = stringAfter(list, 'plugin');
      if (id) {
        info.plugins.push({ id, applyFalse: false, catalogRef: false });
      }
      continue;
    }

    // --- repositories block -----------------------------------------
    if (
      wasStart &&
      innermost() === 'repositories' &&
      REPOSITORY_CALLS.has(word)
    ) {
      let url: string | undefined;
      let repoName: string | undefined;
      if (word === 'maven' || word === 'ivy') {
        // Look into the block that follows for name/url.
        const braceAt = tokens.findIndex(
          (t, k) => k > i && isSym(t, '{') && t.line <= token.line + 2,
        );
        if (braceAt > i) {
          const inner: GradleToken[] = [];
          let depth = 0;
          for (let k = braceAt; k < tokens.length; k++) {
            if (isSym(tokens[k], '{')) {
              depth += 1;
            } else if (isSym(tokens[k], '}')) {
              depth -= 1;
              if (depth === 0) {
                break;
              }
            } else if (depth === 1 && tokens[k].kind !== 'newline') {
              inner.push(tokens[k]);
            }
          }
          const rawUrl = stringAfter(inner, 'url');
          url = rawUrl ? sanitizeUrl(rawUrl) : undefined;
          repoName = stringAfter(inner, 'name');
        }
      }
      info.repositories.push({
        name: repoName ? `${word} (${repoName})` : word,
        url,
      });
      continue;
    }

    // --- dependencies block -----------------------------------------
    if (
      wasStart &&
      (innermost() === 'dependencies' || innermost() === 'constraints') &&
      !DEPENDENCY_SKIP.has(word)
    ) {
      const list = statementTokens(i);
      const rest = list.slice(1);
      // Drop one wrapping parenthesis pair's opener for arg reading.
      const args = isSym(rest[0], '(') ? rest.slice(1) : rest;
      const first = args[0];
      let dependency: GradleDependency | undefined;
      const wrapKind = (
        inner: GradleDependency | undefined,
        kind: GradleDependencyKind,
        label: string,
      ): GradleDependency | undefined =>
        inner
          ? {
              configuration: word,
              coordinate: `${label} ${inner.coordinate}`,
              kind,
            }
          : undefined;
      const readArg = (
        argTokens: GradleToken[],
      ): GradleDependency | undefined => {
        const head = argTokens[0];
        if (!head) {
          return undefined;
        }
        if (head.kind === 'string') {
          const dynamic = argTokens.some((t) => isSym(t, '+'));
          return {
            configuration: word,
            coordinate: dynamic
              ? `${head.value} (version from an expression)`
              : head.value,
            kind: 'coordinate',
          };
        }
        if (head.kind === 'ident') {
          if (head.value === 'project') {
            const module =
              argTokens.find((t) => t.kind === 'string')?.value ?? 'project';
            return { configuration: word, coordinate: module, kind: 'project' };
          }
          if (
            head.value === 'platform' ||
            head.value === 'enforcedPlatform' ||
            head.value === 'testFixtures'
          ) {
            const inner = argTokens.slice(1).filter((t) => !isSym(t, '('));
            return wrapKind(readArg(inner), 'platform', head.value);
          }
          if (head.value === 'files' || head.value === 'fileTree') {
            const file = argTokens.find((t) => t.kind === 'string')?.value;
            return {
              configuration: word,
              coordinate: file ?? head.value,
              kind: 'files',
            };
          }
          if (head.value === 'libs') {
            const parts: string[] = [];
            for (const t of argTokens) {
              if (t.kind === 'ident') {
                if (t.value === 'get' || t.value === 'asProvider') {
                  break;
                }
                parts.push(t.value);
              } else if (!isSym(t, '.')) {
                break;
              }
            }
            return {
              configuration: word,
              coordinate: parts.join('.'),
              kind: 'catalog',
            };
          }
          if (head.value === 'group') {
            const group = stringAfter(argTokens, 'group');
            const name = stringAfter(argTokens, 'name');
            const version = stringAfter(argTokens, 'version');
            if (group && name) {
              return {
                configuration: word,
                coordinate: version
                  ? `${group}:${name}:${version}`
                  : `${group}:${name}`,
                kind: 'coordinate',
              };
            }
          }
          // A variable or expression: named, never evaluated.
          const parts: string[] = [];
          for (const t of argTokens) {
            if (t.kind === 'ident') {
              parts.push(t.value);
            } else if (!isSym(t, '.')) {
              break;
            }
          }
          return {
            configuration: word,
            coordinate: parts.join('.') || head.value,
            kind: 'expression',
          };
        }
        return undefined;
      };
      dependency = readArg(args);
      if (dependency) {
        info.dependencies.push(dependency);
      }
      continue;
    }

    // --- android basics ---------------------------------------------
    if (inBlock('android')) {
      const fields: Record<string, keyof GradleAndroid> = {
        namespace: 'namespace',
        compileSdk: 'compileSdk',
        compileSdkVersion: 'compileSdk',
        minSdk: 'minSdk',
        minSdkVersion: 'minSdk',
        targetSdk: 'targetSdk',
        targetSdkVersion: 'targetSdk',
        applicationId: 'applicationId',
        versionCode: 'versionCode',
        versionName: 'versionName',
      };
      const field = fields[word];
      if (field && wasStart) {
        const list = statementTokens(i);
        const valueToken = list.find(
          (t, k) =>
            k > 0 &&
            (t.kind === 'string' || t.kind === 'number' || t.kind === 'ident'),
        );
        if (valueToken) {
          let value = valueToken.value;
          if (valueToken.kind === 'ident') {
            // e.g. compileSdk = libs.versions.compileSdk.get().toInt()
            const parts: string[] = [];
            for (const t of list.slice(list.indexOf(valueToken))) {
              if (t.kind === 'ident') {
                if (['get', 'toInt', 'toString'].includes(t.value)) {
                  break;
                }
                parts.push(t.value);
              } else if (!isSym(t, '.')) {
                break;
              }
            }
            value = parts.join('.');
          }
          android()[field] = value;
        }
        continue;
      }
    }

    // --- Java / Kotlin language versions ----------------------------
    if (
      wasStart &&
      [
        'sourceCompatibility', 'targetCompatibility', 'jvmTarget',
        'languageVersion',
      ].includes(word)
    ) {
      const list = statementTokens(i);
      const raw =
        list.find((t) => t.kind === 'string')?.value ??
        list.find((t) => /VERSION_|JVM_/.test(t.value))?.value ??
        list.find((t, k) => k > 0 && t.kind === 'number')?.value;
      if (raw) {
        const value = normalizeJavaVersion(raw);
        if (word === 'jvmTarget') {
          info.kotlinJvmTarget = value;
        } else if (word === 'targetCompatibility') {
          info.javaTargetVersion = value;
        } else {
          info.javaVersion = value;
        }
      }
      continue;
    }
    if (wasStart && word === 'jvmToolchain') {
      const list = statementTokens(i);
      const raw = list.find((t) => t.kind === 'number')?.value;
      if (raw) {
        info.javaVersion = normalizeJavaVersion(raw);
      }
      continue;
    }
    // kotlinOptions.jvmTarget = "17" (chain assignment)
    if (word === 'jvmTarget' && !wasStart) {
      const list = statementTokens(i);
      const raw = list.find((t) => t.kind === 'string')?.value;
      if (raw) {
        info.kotlinJvmTarget = normalizeJavaVersion(raw);
      }
      continue;
    }

    // --- top-level group / version ----------------------------------
    if (wasStart && blocks.length === 0 && (word === 'group' || word === 'version')) {
      const list = statementTokens(i);
      const value = list.find((t) => t.kind === 'string')?.value;
      if (value) {
        if (word === 'group') {
          info.group = value;
        } else {
          info.version = value;
        }
      }
      continue;
    }
  }
  return info;
}

// ---------------------------------------------------------------------
// gradle.properties / wrapper properties
// ---------------------------------------------------------------------

const SECRET_SEGMENTS = new Set([
  'KEY', 'TOKEN', 'SECRET', 'SECRETS', 'PASSWORD', 'PASSWD',
  'CREDENTIAL', 'CREDENTIALS', 'AUTH', 'PRIVATE', 'SESSION',
  'COOKIE', 'APIKEY',
]);

/** True when a property key looks secret (camel-case segments count). */
export function isSecretPropertyName(name: string): boolean {
  const segments = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  return segments.some((segment) => SECRET_SEGMENTS.has(segment));
}

export interface GradleProperty {
  key: string;
  value: string;
  secret: boolean;
}

export function parseProperties(text: string): GradleProperty[] {
  const properties: GradleProperty[] = [];
  const physical = text.split(/\r?\n/);
  const logical: string[] = [];
  for (const line of physical) {
    const previous = logical.at(-1);
    if (previous !== undefined && /(^|[^\\])(\\\\)*\\$/.test(previous)) {
      logical[logical.length - 1] =
        previous.slice(0, -1) + line.replace(/^\s+/, '');
    } else {
      logical.push(line);
    }
  }
  for (const rawLine of logical) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) {
      continue;
    }
    const match = /^((?:\\.|[^=:\s])+)\s*(?:[=:]|\s)\s*(.*)$/.exec(line);
    if (!match) {
      const key = line.replace(/\\(.)/g, '$1');
      properties.push({ key, value: '', secret: isSecretPropertyName(key) });
      continue;
    }
    const key = match[1].replace(/\\(.)/g, '$1');
    const value = match[2].trim().replace(/\\(.)/g, '$1');
    properties.push({ key, value, secret: isSecretPropertyName(key) });
  }
  return properties;
}

/** Wrapper version from gradle-wrapper.properties, URL never spoken. */
export function wrapperVersion(text: string): string | undefined {
  const url = parseProperties(text).find(
    (property) => property.key === 'distributionUrl',
  )?.value;
  if (!url) {
    return undefined;
  }
  const match = /gradle-([0-9][0-9A-Za-z.+-]*?)-(bin|all)\.zip/.exec(url);
  return match ? `${match[1]} (${match[2]})` : undefined;
}

// ---------------------------------------------------------------------
// Version catalog (gradle/libs.versions.toml)
// ---------------------------------------------------------------------

export interface CatalogEntry {
  key: string;
  label: string;
}

export interface CatalogInfo {
  versions: CatalogEntry[];
  libraries: CatalogEntry[];
  plugins: CatalogEntry[];
  bundles: CatalogEntry[];
  malformed: number[];
}

export function parseVersionCatalog(text: string): CatalogInfo {
  const info: CatalogInfo = {
    versions: [],
    libraries: [],
    plugins: [],
    bundles: [],
    malformed: [],
  };
  const versionValues = new Map<string, string>();
  type Section = 'versions' | 'libraries' | 'plugins' | 'bundles';
  const raw: Record<Section, { key: string; value: string }[]> = {
    versions: [],
    libraries: [],
    plugins: [],
    bundles: [],
  };
  let section: Section | undefined;
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    let line = lines[index].trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const sectionMatch = /^\[([A-Za-z]+)\]$/.exec(line);
    if (sectionMatch) {
      const name = sectionMatch[1].toLowerCase();
      section = (
        ['versions', 'libraries', 'plugins', 'bundles'].includes(name)
          ? name
          : undefined
      ) as Section | undefined;
      continue;
    }
    if (!section) {
      continue;
    }
    // Join a multi-line inline table/array.
    while (
      (line.split('{').length > line.split('}').length ||
        line.split('[').length > line.split(']').length) &&
      index + 1 < lines.length
    ) {
      index += 1;
      line += ` ${lines[index].trim()}`;
    }
    const entry = /^"?([A-Za-z0-9_.-]+)"?\s*=\s*(.+)$/.exec(line);
    if (!entry) {
      info.malformed.push(index + 1);
      continue;
    }
    raw[section].push({ key: entry[1], value: entry[2].trim() });
  }

  const quoted = (value: string): string | undefined =>
    /^"([^"]*)"$/.exec(value)?.[1] ?? /^'([^']*)'$/.exec(value)?.[1];
  const field = (value: string, name: string): string | undefined => {
    const match = new RegExp(
      `(?:^|[,{]\\s*)${name.replace('.', '\\.')}\\s*=\\s*"([^"]*)"`,
    ).exec(value);
    return match?.[1];
  };
  const resolveVersion = (value: string): string | undefined => {
    const direct = field(value, 'version');
    if (direct) {
      return direct;
    }
    const ref = field(value, 'version.ref');
    if (ref) {
      const resolved = versionValues.get(ref);
      return resolved ? `${resolved} (version ${ref})` : `version ${ref}`;
    }
    return undefined;
  };

  for (const entry of raw.versions) {
    const value = quoted(entry.value) ?? entry.value;
    versionValues.set(entry.key, value);
    info.versions.push({ key: entry.key, label: `${entry.key} = ${value}` });
  }
  for (const entry of raw.libraries) {
    const plain = quoted(entry.value);
    if (plain) {
      info.libraries.push({ key: entry.key, label: `${entry.key}: ${plain}` });
      continue;
    }
    const module =
      field(entry.value, 'module') ??
      (() => {
        const group = field(entry.value, 'group');
        const name = field(entry.value, 'name');
        return group && name ? `${group}:${name}` : undefined;
      })();
    const version = resolveVersion(entry.value);
    info.libraries.push({
      key: entry.key,
      label: `${entry.key}: ${module ?? 'library'}${version ? `:${version}` : ''}`,
    });
  }
  for (const entry of raw.plugins) {
    const plain = quoted(entry.value);
    if (plain) {
      info.plugins.push({ key: entry.key, label: `${entry.key}: ${plain}` });
      continue;
    }
    const id = field(entry.value, 'id') ?? entry.key;
    const version = resolveVersion(entry.value);
    info.plugins.push({
      key: entry.key,
      label: `${entry.key}: ${id}${version ? ` version ${version}` : ''}`,
    });
  }
  for (const entry of raw.bundles) {
    const members = [...entry.value.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
    info.bundles.push({
      key: entry.key,
      label: `${entry.key} (${members.length} ${members.length === 1 ? 'library' : 'libraries'})`,
    });
  }
  return info;
}

// ---------------------------------------------------------------------
// Spoken formatting (English / Hindi)
// ---------------------------------------------------------------------

function capped(
  items: string[],
  cap: number,
  language: GradleLanguage,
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
  language: GradleLanguage,
): string | undefined {
  if (malformed.length === 0) {
    return undefined;
  }
  const lines = [...new Set(malformed)].slice(0, 4).join(', ');
  return language === 'hi'
    ? `चेतावनी: कुछ हिस्सा ठीक से नहीं पढ़ा गया (लाइन ${lines}), इसलिए यह जानकारी अधूरी हो सकती है।`
    : `Warning: part of the file did not parse cleanly (line ${lines}), so this may be incomplete.`;
}

function readOnlyNote(language: GradleLanguage): string {
  return language === 'hi'
    ? 'मैंने gradle नहीं चलाया और कुछ download नहीं किया; यह सिर्फ पढ़ना है।'
    : 'I did not run gradle or download anything; this is read-only.';
}

function pluginLabel(plugin: GradlePlugin, language: GradleLanguage): string {
  const notes: string[] = [];
  if (plugin.catalogRef) {
    notes.push(
      language === 'hi' ? 'version catalog reference' : 'version catalog reference',
    );
  }
  if (plugin.version) {
    notes.push(`version ${plugin.version}`);
  }
  if (plugin.applyFalse) {
    notes.push(language === 'hi' ? 'apply false, यहाँ लागू नहीं' : 'apply false, not applied here');
  }
  return notes.length > 0 ? `${plugin.id} (${notes.join('; ')})` : plugin.id;
}

function dependencyLabel(
  dependency: GradleDependency,
  language: GradleLanguage,
): string {
  const suffix =
    dependency.kind === 'catalog'
      ? language === 'hi'
        ? ' (version catalog reference)'
        : ' (version catalog reference)'
      : dependency.kind === 'project'
        ? language === 'hi'
          ? ' (project dependency)'
          : ' (project dependency)'
        : dependency.kind === 'expression'
          ? language === 'hi'
            ? ' (expression, value नहीं पढ़ी गई)'
            : ' (expression, not evaluated)'
          : '';
  return `${dependency.configuration}: ${dependency.coordinate}${suffix}`;
}

function taskLabel(task: GradleTaskDef, language: GradleLanguage): string {
  return task.type
    ? language === 'hi'
      ? `${task.name} (${task.type} type)`
      : `${task.name} (${task.type} type)`
    : task.name;
}

/** gradle.properties spoken summary; secret values never spoken. */
export function formatPropertiesSummary(
  text: string,
  language: GradleLanguage,
): string {
  const properties = parseProperties(text);
  if (properties.length === 0) {
    return language === 'hi'
      ? 'gradle.properties में कोई property नहीं है।'
      : 'gradle.properties sets no properties.';
  }
  const parts: string[] = [];
  const orgGradle = properties.filter((p) => p.key.startsWith('org.gradle.'));
  if (orgGradle.length > 0) {
    const labels = orgGradle.map((p) =>
      p.secret
        ? language === 'hi'
          ? `${p.key} (value छिपी है)`
          : `${p.key} (value hidden)`
        : `${p.key} = ${p.value}`,
    );
    parts.push(
      language === 'hi'
        ? `Gradle settings: ${capped(labels, GRADLE_SMALL_CAP, language)}।`
        : `Gradle settings: ${capped(labels, GRADLE_SMALL_CAP, language)}.`,
    );
  }
  const others = properties.filter((p) => !p.key.startsWith('org.gradle.'));
  if (others.length > 0) {
    const labels = others.map((p) => {
      if (p.secret) {
        return language === 'hi'
          ? `${p.key} (value छिपी है)`
          : `${p.key} (value hidden)`;
      }
      if (
        p.key.startsWith('android.') ||
        p.key.startsWith('kotlin.') ||
        p.key.startsWith('kapt.')
      ) {
        return `${p.key} = ${p.value}`;
      }
      return p.key;
    });
    parts.push(
      language === 'hi'
        ? `${others.length} अन्य properties हैं: ${capped(labels, GRADLE_LIST_CAP, language)}।`
        : `${others.length} other ${others.length === 1 ? 'property' : 'properties'}: ${capped(labels, GRADLE_LIST_CAP, language)}.`,
    );
  }
  return parts.join(' ');
}

function catalogSummary(
  extras: GradleExtras,
  language: GradleLanguage,
): string | undefined {
  if (extras.catalogProblem === 'tooLarge') {
    return language === 'hi'
      ? 'Version catalog gradle/libs.versions.toml एक megabyte से बड़ी है, इसलिए उसे नहीं पढ़ा।'
      : 'The version catalog gradle/libs.versions.toml is over one megabyte, so I did not read it.';
  }
  if (extras.catalogText === undefined) {
    return undefined;
  }
  const catalog = parseVersionCatalog(extras.catalogText);
  const sections: string[] = [];
  if (catalog.versions.length > 0) {
    sections.push(
      language === 'hi'
        ? `${catalog.versions.length} versions (${capped(catalog.versions.map((e) => e.label), GRADLE_SMALL_CAP, language)})`
        : `${catalog.versions.length} versions (${capped(catalog.versions.map((e) => e.label), GRADLE_SMALL_CAP, language)})`,
    );
  }
  if (catalog.libraries.length > 0) {
    sections.push(
      language === 'hi'
        ? `${catalog.libraries.length} libraries (${capped(catalog.libraries.map((e) => e.label), GRADLE_SMALL_CAP, language)})`
        : `${catalog.libraries.length} libraries (${capped(catalog.libraries.map((e) => e.label), GRADLE_SMALL_CAP, language)})`,
    );
  }
  if (catalog.plugins.length > 0) {
    sections.push(
      language === 'hi'
        ? `${catalog.plugins.length} plugins (${capped(catalog.plugins.map((e) => e.label), GRADLE_SMALL_CAP, language)})`
        : `${catalog.plugins.length} plugins (${capped(catalog.plugins.map((e) => e.label), GRADLE_SMALL_CAP, language)})`,
    );
  }
  if (catalog.bundles.length > 0) {
    sections.push(
      language === 'hi'
        ? `${catalog.bundles.length} bundles (${capped(catalog.bundles.map((e) => e.label), GRADLE_SMALL_CAP, language)})`
        : `${catalog.bundles.length} bundles (${capped(catalog.bundles.map((e) => e.label), GRADLE_SMALL_CAP, language)})`,
    );
  }
  const warning = malformedWarning(catalog.malformed, language);
  const summary =
    sections.length > 0
      ? language === 'hi'
        ? `Version catalog gradle/libs.versions.toml में ${sections.join('; ')} हैं।`
        : `The version catalog gradle/libs.versions.toml has ${sections.join('; ')}.`
      : language === 'hi'
        ? 'Version catalog gradle/libs.versions.toml खाली है।'
        : 'The version catalog gradle/libs.versions.toml is empty.';
  return warning ? `${summary} ${warning}` : summary;
}

function wrapperSummary(
  extras: GradleExtras,
  language: GradleLanguage,
): string | undefined {
  if (extras.wrapperProblem === 'tooLarge') {
    return language === 'hi'
      ? 'Gradle wrapper properties एक megabyte से बड़ी है, इसलिए wrapper version नहीं पढ़ा।'
      : 'The gradle wrapper properties file is over one megabyte, so I did not read the wrapper version.';
  }
  if (extras.wrapperText === undefined) {
    return undefined;
  }
  const version = wrapperVersion(extras.wrapperText);
  if (!version) {
    return language === 'hi'
      ? 'Gradle wrapper मिला, पर उसका version नहीं पढ़ा गया।'
      : 'A gradle wrapper is present, but its version was not read.';
  }
  return language === 'hi'
    ? `Gradle wrapper version ${version} है।`
    : `The gradle wrapper is version ${version}.`;
}

function modulesSummary(
  modules: string[],
  builds: string[],
  language: GradleLanguage,
  fromSettings: boolean,
): string | undefined {
  const parts: string[] = [];
  if (modules.length > 0) {
    parts.push(
      language === 'hi'
        ? `${fromSettings ? 'Settings से ' : ''}${modules.length} modules शामिल हैं: ${capped(modules, GRADLE_MODULE_CAP, language)}।`
        : `${modules.length} ${modules.length === 1 ? 'module is' : 'modules are'} included${fromSettings ? ' in the settings file' : ''}: ${capped(modules, GRADLE_MODULE_CAP, language)}.`,
    );
  }
  if (builds.length > 0) {
    parts.push(
      language === 'hi'
        ? `Included builds: ${capped(builds, GRADLE_SMALL_CAP, language)}।`
        : `Included builds: ${capped(builds, GRADLE_SMALL_CAP, language)}.`,
    );
  }
  return parts.length > 0 ? parts.join(' ') : undefined;
}

export function formatGradleExplain(
  text: string,
  language: GradleLanguage = 'en',
  fileName = 'build.gradle',
  extras: GradleExtras = {},
): string {
  const kind = gradleFileKind(fileName) ?? 'build';
  const parts: string[] = [];
  parts.push(
    language === 'hi'
      ? `यह ${fileName} है। ${readOnlyNote(language)}`
      : `This is ${fileName}. ${readOnlyNote(language)}`,
  );

  if (kind === 'properties') {
    parts.push(formatPropertiesSummary(text, language));
    const catalog = catalogSummary(extras, language);
    if (catalog) {
      parts.push(catalog);
    }
    const wrapper = wrapperSummary(extras, language);
    if (wrapper) {
      parts.push(wrapper);
    }
    return parts.join(' ');
  }

  const info = parseGradle(text);
  const warning = malformedWarning(info.malformed, language);

  if (info.rootProjectName) {
    parts.push(
      language === 'hi'
        ? `Root project का नाम ${info.rootProjectName} है।`
        : `The root project is named ${info.rootProjectName}.`,
    );
  }
  if (info.group || info.version) {
    const bits: string[] = [];
    if (info.group) {
      bits.push(`group ${info.group}`);
    }
    if (info.version) {
      bits.push(`version ${info.version}`);
    }
    parts.push(
      language === 'hi'
        ? `Project ${bits.join(', ')} है।`
        : `The project has ${bits.join(', ')}.`,
    );
  }
  if (info.plugins.length > 0) {
    parts.push(
      language === 'hi'
        ? `${info.plugins.length} plugins हैं: ${capped(info.plugins.map((p) => pluginLabel(p, language)), GRADLE_SMALL_CAP, language)}।`
        : `${info.plugins.length} ${info.plugins.length === 1 ? 'plugin' : 'plugins'}: ${capped(info.plugins.map((p) => pluginLabel(p, language)), GRADLE_SMALL_CAP, language)}.`,
    );
  } else if (kind === 'build') {
    parts.push(
      language === 'hi'
        ? 'इस फाइल में कोई plugin नहीं लगाया गया।'
        : 'No plugins are applied in this file.',
    );
  }
  if (info.repositories.length > 0) {
    const labels = info.repositories.map((repo) =>
      repo.url ? `${repo.name} at ${repo.url}` : repo.name,
    );
    parts.push(
      language === 'hi'
        ? `Repositories: ${capped(labels, GRADLE_SMALL_CAP, language)}।`
        : `Repositories: ${capped(labels, GRADLE_SMALL_CAP, language)}.`,
    );
  }
  if (info.android) {
    const android = info.android;
    const bits: string[] = [];
    if (android.namespace) {
      bits.push(`namespace ${android.namespace}`);
    }
    if (android.compileSdk) {
      bits.push(`compileSdk ${android.compileSdk}`);
    }
    if (android.minSdk) {
      bits.push(`minSdk ${android.minSdk}`);
    }
    if (android.targetSdk) {
      bits.push(`targetSdk ${android.targetSdk}`);
    }
    if (android.applicationId) {
      bits.push(`applicationId ${android.applicationId}`);
    }
    if (android.versionName) {
      bits.push(`versionName ${android.versionName}`);
    }
    if (android.versionCode) {
      bits.push(`versionCode ${android.versionCode}`);
    }
    if (bits.length > 0) {
      parts.push(
        language === 'hi'
          ? `Android: ${bits.join(', ')}।`
          : `Android: ${bits.join(', ')}.`,
      );
    }
  }
  const languageBits: string[] = [];
  if (info.javaVersion) {
    languageBits.push(`Java ${info.javaVersion}`);
  }
  if (
    info.javaTargetVersion &&
    info.javaTargetVersion !== info.javaVersion
  ) {
    languageBits.push(
      language === 'hi'
        ? `Java target ${info.javaTargetVersion}`
        : `Java target ${info.javaTargetVersion}`,
    );
  }
  if (info.kotlinJvmTarget) {
    languageBits.push(
      language === 'hi'
        ? `Kotlin JVM target ${info.kotlinJvmTarget}`
        : `Kotlin JVM target ${info.kotlinJvmTarget}`,
    );
  }
  if (languageBits.length > 0) {
    parts.push(
      language === 'hi'
        ? `भाषा version: ${languageBits.join(', ')}।`
        : `Language versions: ${languageBits.join(', ')}.`,
    );
  }
  if (kind === 'build') {
    if (info.dependencies.length > 0) {
      const configurations = [...new Set(info.dependencies.map((d) => d.configuration))];
      parts.push(
        language === 'hi'
          ? `${info.dependencies.length} dependencies हैं (${capped(configurations, GRADLE_SMALL_CAP, language)} configurations में); "gradle dependencies batao" कहने पर पूरी सूची मिलेगी।`
          : `${info.dependencies.length} ${info.dependencies.length === 1 ? 'dependency' : 'dependencies'} across ${capped(configurations, GRADLE_SMALL_CAP, language)}; say "list gradle dependencies" for the list.`,
      );
    } else {
      parts.push(
        language === 'hi'
          ? 'इस फाइल में कोई dependency नहीं दी गई।'
          : 'No dependencies are declared in this file.',
      );
    }
    if (info.tasks.length > 0) {
      parts.push(
        language === 'hi'
          ? `इस फाइल में ${info.tasks.length} tasks बनाए गए हैं: ${capped(info.tasks.map((t) => taskLabel(t, language)), GRADLE_SMALL_CAP, language)}।`
          : `${info.tasks.length} ${info.tasks.length === 1 ? 'task is' : 'tasks are'} defined in this file: ${capped(info.tasks.map((t) => taskLabel(t, language)), GRADLE_SMALL_CAP, language)}.`,
      );
    }
  }

  // Included modules: this file if it is the settings file, else the
  // neighbouring settings file the handler read.
  if (kind === 'settings') {
    const modules = modulesSummary(
      info.includedModules,
      info.includedBuilds,
      language,
      false,
    );
    parts.push(
      modules ??
        (language === 'hi'
          ? 'इस settings फाइल में कोई module शामिल नहीं है।'
          : 'This settings file includes no modules.'),
    );
  } else if (extras.settingsProblem === 'tooLarge') {
    parts.push(
      language === 'hi'
        ? 'Settings फाइल एक megabyte से बड़ी है, इसलिए शामिल modules नहीं पढ़े।'
        : 'The settings file is over one megabyte, so I did not read the included modules.',
    );
  } else if (extras.settingsText !== undefined) {
    const settings = parseGradle(extras.settingsText);
    const modules = modulesSummary(
      settings.includedModules,
      settings.includedBuilds,
      language,
      true,
    );
    if (modules) {
      parts.push(modules);
    }
    const settingsWarning = malformedWarning(settings.malformed, language);
    if (settingsWarning) {
      parts.push(settingsWarning);
    }
  }

  const catalog = catalogSummary(extras, language);
  if (catalog) {
    parts.push(catalog);
  }
  const wrapper = wrapperSummary(extras, language);
  if (wrapper) {
    parts.push(wrapper);
  }
  if (extras.propertiesProblem === 'tooLarge') {
    parts.push(
      language === 'hi'
        ? 'gradle.properties एक megabyte से बड़ी है, इसलिए उसे नहीं पढ़ा।'
        : 'gradle.properties is over one megabyte, so I did not read it.',
    );
  } else if (extras.propertiesText !== undefined) {
    parts.push(formatPropertiesSummary(extras.propertiesText, language));
  }
  if (warning) {
    parts.push(warning);
  }
  return parts.join(' ');
}

/** The build text a focused question should read. */
function focusedBuild(
  text: string,
  fileName: string,
  extras: GradleExtras,
): { text: string; fileName: string } {
  const kind = gradleFileKind(fileName) ?? 'build';
  if (kind !== 'build' && extras.buildText !== undefined) {
    return { text: extras.buildText, fileName: extras.buildName ?? 'build.gradle' };
  }
  return { text, fileName };
}

export function formatGradleDependencies(
  text: string,
  language: GradleLanguage = 'en',
  fileName = 'build.gradle',
  extras: GradleExtras = {},
): string {
  const build = focusedBuild(text, fileName, extras);
  const info = parseGradle(build.text);
  const warning = malformedWarning(info.malformed, language);
  if (info.dependencies.length === 0) {
    const empty =
      language === 'hi'
        ? `${build.fileName} में कोई dependency नहीं दी गई। ${readOnlyNote(language)}`
        : `${build.fileName} declares no dependencies. ${readOnlyNote(language)}`;
    return warning ? `${empty} ${warning}` : empty;
  }
  const list =
    language === 'hi'
      ? `${build.fileName} में ${info.dependencies.length} dependencies हैं: ${capped(info.dependencies.map((d) => dependencyLabel(d, language)), GRADLE_LIST_CAP, language)}। ${readOnlyNote(language)}`
      : `${build.fileName} declares ${info.dependencies.length} ${info.dependencies.length === 1 ? 'dependency' : 'dependencies'}: ${capped(info.dependencies.map((d) => dependencyLabel(d, language)), GRADLE_LIST_CAP, language)}. ${readOnlyNote(language)}`;
  return warning ? `${list} ${warning}` : list;
}

export function formatGradleTasks(
  text: string,
  language: GradleLanguage = 'en',
  fileName = 'build.gradle',
  extras: GradleExtras = {},
): string {
  const build = focusedBuild(text, fileName, extras);
  const info = parseGradle(build.text);
  const warning = malformedWarning(info.malformed, language);
  if (info.tasks.length === 0) {
    const empty =
      language === 'hi'
        ? `${build.fileName} में कोई task नहीं बनाया गया। Standard lifecycle tasks (जैसे build, test, clean) यहाँ नहीं गिनाए गए, क्योंकि वे इस फाइल में नहीं बने हैं; वे plugins से आ सकते हैं। ${readOnlyNote(language)}`
        : `${build.fileName} defines no tasks. Standard lifecycle tasks like build, test and clean are not listed, because they are not defined in this file; they may come from plugins. ${readOnlyNote(language)}`;
    return warning ? `${empty} ${warning}` : empty;
  }
  const list =
    language === 'hi'
      ? `${build.fileName} में ${info.tasks.length} tasks बनाए गए हैं: ${capped(info.tasks.map((t) => taskLabel(t, language)), GRADLE_LIST_CAP, language)}। Standard lifecycle tasks यहाँ नहीं गिनाए गए, क्योंकि वे इस फाइल में नहीं बने हैं। ${readOnlyNote(language)}`
      : `${build.fileName} defines ${info.tasks.length} ${info.tasks.length === 1 ? 'task' : 'tasks'}: ${capped(info.tasks.map((t) => taskLabel(t, language)), GRADLE_LIST_CAP, language)}. Standard lifecycle tasks are not listed, because they are not defined in this file. ${readOnlyNote(language)}`;
  return warning ? `${list} ${warning}` : list;
}

export function formatGradleNoFile(
  openName: string | undefined,
  language: GradleLanguage = 'en',
): string {
  if (language === 'hi') {
    return openName
      ? `खुली फाइल ${openName} है, कोई gradle फाइल नहीं, और इस फोल्डर से project folder तक कोई build.gradle, settings.gradle या gradle.properties नहीं मिली। पहले वह फाइल खोलिए।`
      : 'कोई gradle फाइल नहीं मिली। पहले build.gradle या build.gradle.kts खोलिए, फिर पूछिए।';
  }
  return openName
    ? `The open file is ${openName}, not a gradle file, and I found no build.gradle, build.gradle.kts, settings.gradle or gradle.properties beside it or up to the project folder. Open the gradle file first.`
    : 'I found no gradle file. Open build.gradle or build.gradle.kts first, then ask again.';
}

export function formatGradleTooLarge(
  fileName: string,
  language: GradleLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा।`
    : `${fileName} is over one megabyte, so I did not read it.`;
}
