/**
 * Deno config reader — pure TypeScript, no VS Code dependency.
 *
 * A sighted user scans deno.json / deno.jsonc and sees the
 * package name, tasks and import map at a glance; a blind user
 * hears raw JSON. This module parses the config with the
 * jsonNav scanner (strict JSON for deno.json, JSONC — comments
 * and trailing commas — for deno.jsonc, so a "}" inside a
 * string never closes an object) and speaks the result: package
 * name / version / exports, task and import counts,
 * compilerOptions notable flags, fmt / lint settings, workspace
 * members, unstable flags, nodeModulesDir / vendor. "List deno
 * tasks" names each task with its command summarized as first
 * program plus argument count — the full command is never
 * spoken, so arguments (which can carry tokens) stay unspoken.
 * "What imports does this deno project map" lists import-map
 * entries capped, targets summarized by host/path with any URL
 * credentials, query and fragment stripped, scopes noted.
 *
 * Permissions are not in the config — they are CLI flags — and
 * the explain summary says so rather than inventing them.
 * Malformed JSON is named unreadable with its line. Read-only
 * and offline: deno is never run and nothing is fetched; a
 * referenced import map is only read from disk by the handler,
 * and a remote one is named by host only.
 */

import { parseDataDocument } from './jsonNavPure';
import type { DataNode } from './jsonNavPure';
import { redactSecrets } from './redact';

export type DenoLanguage = 'en' | 'hi';

/** A referenced import map the handler tried to load from disk. */
export interface DenoImportMapSource {
  /** Display name: base name, or host for a remote reference. */
  name: string;
  /** File text when it was read; undefined when it was not. */
  text?: string;
  /** Referenced but not found / not readable on disk. */
  missing?: boolean;
  /** Referenced file exists but is over the size cap. */
  tooLarge?: boolean;
  /** Referenced by URL: named by host only, never fetched. */
  remote?: boolean;
}

/** Is this file name a Deno config? "deno.json" / "deno.jsonc" only. */
export function isDenoConfigName(fileName: string): boolean {
  const name = fileName.split(/[\\/]/).pop() ?? '';
  return /^deno\.jsonc?$/i.test(name);
}

/** Is this file name an import map file? */
export function isImportMapName(fileName: string): boolean {
  const name = fileName.split(/[\\/]/).pop() ?? '';
  return /^import[-_]map\.jsonc?$/i.test(name);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(
    (item): item is string => typeof item === 'string' && item.trim() !== '',
  );
}

/** DataNode tree to plain JS value; duplicate keys: last wins. */
function nodeToValue(node: DataNode): unknown {
  switch (node.valueKind) {
    case 'object': {
      const out: Record<string, unknown> = {};
      for (const child of node.children) {
        if (child.key !== undefined) {
          out[child.key] = nodeToValue(child);
        }
      }
      return out;
    }
    case 'array':
      return node.children.map((child) => nodeToValue(child));
    case 'string':
      return node.scalar ?? '';
    case 'number':
      return Number(node.scalar);
    case 'boolean':
      return node.scalar === 'true';
    default:
      return null;
  }
}

type Parsed =
  | { ok: true; config: Record<string, unknown> }
  | { ok: false; error: string; line: number };

function parseConfig(text: string, fileName: string): Parsed {
  const kind = /\.jsonc$/i.test(fileName) ? 'jsonc' : 'json';
  const parsed = parseDataDocument(text, kind);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error, line: parsed.line };
  }
  const value = nodeToValue(parsed.root);
  if (!isRecord(value)) {
    return {
      ok: false,
      error: 'the top level is not an object',
      line: parsed.root.line,
    };
  }
  return { ok: true, config: value };
}

/**
 * The "importMap" reference written in the config, if any.
 * Undefined when absent or the config does not parse (the
 * formatters then name it unreadable with its line).
 */
export function extractImportMapRef(
  text: string,
  fileName: string,
): string | undefined {
  const parsed = parseConfig(text, fileName);
  return parsed.ok ? asString(parsed.config['importMap']) : undefined;
}

function unreadable(
  fileName: string,
  error: string,
  line: number,
  language: DenoLanguage,
): string {
  return language === 'hi'
    ? `${fileName} पढ़ा नहीं जा सका: लाइन ${line + 1} पर ${error}। मैंने अंदाज़ा नहीं लगाया।`
    : `${fileName} is unreadable: ${error} at line ${line + 1}. I did not guess at the rest.`;
}

function readOnly(language: DenoLanguage): string {
  return language === 'hi'
    ? 'मैंने deno नहीं चलाया और कुछ fetch नहीं किया; यह सिर्फ़ पढ़ना है।'
    : 'I did not run deno or fetch anything; this is read-only.';
}

export function formatDenoNoFile(
  openName: string | undefined,
  language: DenoLanguage = 'en',
): string {
  if (language === 'hi') {
    return openName
      ? `यहाँ कोई deno.json या deno.jsonc नहीं मिला, ${openName} के पास या project folder तक ऊपर। पहले कोई Deno project खोलिए।`
      : 'कोई deno.json या deno.jsonc नहीं मिला। पहले कोई Deno project खोलिए।';
  }
  return openName
    ? `No deno.json or deno.jsonc found beside ${openName} or up to the project folder. Open a Deno project first.`
    : 'No deno.json or deno.jsonc found. Open a Deno project first.';
}

export function formatDenoTooLarge(
  fileName: string,
  language: DenoLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ी है, इसलिए मैंने उसे आधा नहीं पढ़ा।`
    : `${fileName} is over one megabyte, so I did not half-read it.`;
}

/** "a, b, c, and 4 more" — capped spoken list. */
function capped(items: string[], limit: number, language: DenoLanguage): string {
  const shown = items.slice(0, limit);
  const more = items.length - shown.length;
  if (more <= 0) {
    return shown.join(', ');
  }
  return language === 'hi'
    ? `${shown.join(', ')}, और ${more} और`
    : `${shown.join(', ')}, and ${more} more`;
}

function countWord(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * Summarize an import target or specifier for speech: a URL is
 * named by host plus path, with credentials, query and fragment
 * stripped (they can carry tokens); jsr:/npm: specifiers keep
 * the package name; relative paths are spoken capped. The full
 * value is never echoed when it could carry a secret.
 */
export function summarizeDenoTarget(target: string): string {
  const value = target.trim();
  const url = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)/i.exec(value);
  if (url) {
    const host = url[2].split('@').pop() ?? '';
    const path = url[3] && url[3] !== '/' ? url[3] : '';
    const shown = `${host}${path}`;
    return shown.length > 80 ? `${shown.slice(0, 77)}…` : shown;
  }
  const cleaned = redactSecrets(value, []).split(/[?#]/)[0];
  return cleaned.length > 80 ? `${cleaned.slice(0, 77)}…` : cleaned;
}

/** Entries of an imports/scopes object: specifier -> target string. */
function importEntries(value: unknown): [string, string][] {
  if (!isRecord(value)) {
    return [];
  }
  const out: [string, string][] = [];
  for (const [specifier, target] of Object.entries(value)) {
    if (typeof target === 'string') {
      out.push([specifier, target]);
    }
  }
  return out;
}

/** Scope name -> its mapping count, for scopes objects. */
function scopeSummaries(value: unknown): { scope: string; count: number }[] {
  if (!isRecord(value)) {
    return [];
  }
  return Object.entries(value).map(([scope, mappings]) => ({
    scope,
    count: importEntries(mappings).length,
  }));
}

interface ImportMapInfo {
  /** Spoken clause about the referenced import map, if any. */
  clause?: string;
  entries: [string, string][];
  scopes: { scope: string; count: number }[];
}

/**
 * Resolve what the config's importMap reference means for
 * speech, given what the handler managed to load.
 */
function importMapInfo(
  config: Record<string, unknown>,
  source: DenoImportMapSource | undefined,
  language: DenoLanguage,
): ImportMapInfo {
  const ref = asString(config['importMap']);
  if (!ref) {
    return { entries: [], scopes: [] };
  }
  const shown = summarizeDenoTarget(ref);
  if (!source) {
    return {
      clause:
        language === 'hi'
          ? `यह import map ${shown} का reference देता है, जो पढ़ा नहीं गया।`
          : `It references the import map ${shown}, which was not read.`,
      entries: [],
      scopes: [],
    };
  }
  if (source.remote) {
    return {
      clause:
        language === 'hi'
          ? `यह remote import map ${source.name} का reference देता है; मैंने उसे fetch नहीं किया।`
          : `It references a remote import map at ${source.name}; I did not fetch it.`,
      entries: [],
      scopes: [],
    };
  }
  if (source.tooLarge) {
    return {
      clause:
        language === 'hi'
          ? `यह import map ${source.name} का reference देता है, जो एक megabyte से बड़ी है, इसलिए पढ़ी नहीं गई।`
          : `It references the import map ${source.name}, which is over one megabyte, so it was not read.`,
      entries: [],
      scopes: [],
    };
  }
  if (source.missing || source.text === undefined) {
    return {
      clause:
        language === 'hi'
          ? `यह import map ${source.name} का reference देता है, जो disk पर नहीं मिली।`
          : `It references the import map ${source.name}, which was not found on disk.`,
      entries: [],
      scopes: [],
    };
  }
  const parsed = parseConfig(source.text, source.name);
  if (!parsed.ok) {
    return {
      clause:
        language === 'hi'
          ? `यह import map ${source.name} का reference देता है, जो पढ़ी नहीं जा सकी: लाइन ${parsed.line + 1} पर ${parsed.error}।`
          : `It references the import map ${source.name}, which is unreadable: ${parsed.error} at line ${parsed.line + 1}.`,
      entries: [],
      scopes: [],
    };
  }
  const entries = importEntries(parsed.config['imports']);
  const scopes = scopeSummaries(parsed.config['scopes']);
  return {
    clause:
      language === 'hi'
        ? `यह import map ${source.name} का reference देता है, जिसमें ${countWord(entries.length, 'mapping', 'mappings')} हैं।`
        : `It references the import map ${source.name}, with ${countWord(entries.length, 'mapping', 'mappings')}.`,
    entries,
    scopes,
  };
}

const NOTABLE_COMPILER_OPTIONS = [
  'strict',
  'noImplicitAny',
  'strictNullChecks',
  'noUncheckedIndexedAccess',
  'exactOptionalPropertyTypes',
  'checkJs',
  'allowJs',
  'noLib',
  'lib',
  'types',
  'jsx',
  'jsxImportSource',
  'target',
  'module',
  'moduleResolution',
  'experimentalDecorators',
  'emitDecoratorMetadata',
  'useDefineForClassFields',
];

function optionValueText(value: unknown, language: DenoLanguage): string {
  if (typeof value === 'boolean') {
    return language === 'hi' ? (value ? 'चालू' : 'बंद') : value ? 'on' : 'off';
  }
  if (Array.isArray(value)) {
    const items = stringList(value);
    return items.length > 0 ? capped(items, 4, language) : `${value.length}`;
  }
  if (typeof value === 'string') {
    return value.length > 40 ? `${value.slice(0, 37)}…` : value;
  }
  return String(value);
}

function compilerOptionsClause(
  config: Record<string, unknown>,
  language: DenoLanguage,
): string | undefined {
  const options = config['compilerOptions'];
  if (!isRecord(options) || Object.keys(options).length === 0) {
    return language === 'hi'
      ? 'कोई compilerOptions set नहीं हैं।'
      : 'No compilerOptions are set.';
  }
  const parts: string[] = [];
  for (const key of NOTABLE_COMPILER_OPTIONS) {
    if (key in options) {
      parts.push(`${key} ${optionValueText(options[key], language)}`);
    }
  }
  const rest = Object.keys(options).filter(
    (key) => !NOTABLE_COMPILER_OPTIONS.includes(key),
  ).length;
  if (parts.length === 0) {
    return language === 'hi'
      ? `compilerOptions में ${countWord(Object.keys(options).length, 'setting', 'settings')} हैं, कोई ख़ास flag नहीं।`
      : `compilerOptions sets ${countWord(Object.keys(options).length, 'setting', 'settings')}, no notable flags.`;
  }
  const shown = capped(parts, 8, language);
  const extra =
    rest > 0
      ? language === 'hi'
        ? `, और ${rest} अन्य settings`
        : `, plus ${countWord(rest, 'other setting', 'other settings')}`
      : '';
  return language === 'hi'
    ? `compilerOptions: ${shown}${extra}।`
    : `compilerOptions: ${shown}${extra}.`;
}

function fmtClause(
  config: Record<string, unknown>,
  language: DenoLanguage,
): string | undefined {
  const fmt = config['fmt'];
  if (!isRecord(fmt)) {
    return undefined;
  }
  // Older configs nest the options under fmt.options.
  const options = isRecord(fmt['options']) ? { ...fmt['options'], ...fmt } : fmt;
  const parts: string[] = [];
  for (const key of [
    'useTabs',
    'lineWidth',
    'indentWidth',
    'semiColons',
    'singleQuote',
    'proseWrap',
  ]) {
    if (key in options) {
      parts.push(`${key} ${optionValueText(options[key], language)}`);
    }
  }
  for (const key of ['include', 'exclude']) {
    const list = stringList(fmt[key]);
    if (list.length > 0) {
      parts.push(
        language === 'hi'
          ? `${key} में ${list.length} patterns`
          : `${key} ${countWord(list.length, 'pattern', 'patterns')}`,
      );
    }
  }
  if (parts.length === 0) {
    return language === 'hi' ? 'fmt settings मौजूद हैं।' : 'fmt settings are present.';
  }
  return language === 'hi'
    ? `fmt: ${capped(parts, 8, language)}।`
    : `fmt: ${capped(parts, 8, language)}.`;
}

function lintClause(
  config: Record<string, unknown>,
  language: DenoLanguage,
): string | undefined {
  const lint = config['lint'];
  if (!isRecord(lint)) {
    return undefined;
  }
  const parts: string[] = [];
  const rules = isRecord(lint['rules']) ? lint['rules'] : undefined;
  const tags = rules ? stringList(rules['tags']) : [];
  if (tags.length > 0) {
    parts.push(
      language === 'hi'
        ? `rule tags ${capped(tags, 4, language)}`
        : `rule tags ${capped(tags, 4, language)}`,
    );
  }
  for (const [label, value] of [
    ['include rules', rules?.['include']],
    ['exclude rules', rules?.['exclude']],
    ['include', lint['include']],
    ['exclude', lint['exclude']],
  ] as const) {
    const list = stringList(value);
    if (list.length > 0) {
      parts.push(`${label} ${list.length}`);
    }
  }
  if (parts.length === 0) {
    return language === 'hi' ? 'lint settings मौजूद हैं।' : 'lint settings are present.';
  }
  return language === 'hi'
    ? `lint: ${capped(parts, 6, language)}।`
    : `lint: ${capped(parts, 6, language)}.`;
}

function exportsClause(
  config: Record<string, unknown>,
  language: DenoLanguage,
): string | undefined {
  const exportsValue = config['exports'];
  if (typeof exportsValue === 'string') {
    return language === 'hi'
      ? `exports ${summarizeDenoTarget(exportsValue)} है।`
      : `Exports ${summarizeDenoTarget(exportsValue)}.`;
  }
  if (isRecord(exportsValue)) {
    const parts = Object.entries(exportsValue).map(([key, value]) => {
      if (typeof value === 'string') {
        return `${key} to ${summarizeDenoTarget(value)}`;
      }
      if (isRecord(value)) {
        const first = Object.values(value).find(
          (item): item is string => typeof item === 'string',
        );
        return first ? `${key} to ${summarizeDenoTarget(first)}` : key;
      }
      return key;
    });
    if (parts.length > 0) {
      return language === 'hi'
        ? `exports: ${capped(parts, 6, language)}।`
        : `Exports: ${capped(parts, 6, language)}.`;
    }
  }
  return undefined;
}

function workspaceMembers(config: Record<string, unknown>): string[] {
  const workspace = config['workspace'];
  if (Array.isArray(workspace)) {
    return stringList(workspace);
  }
  if (isRecord(workspace)) {
    return stringList(workspace['members']);
  }
  return [];
}

function unstableFlags(config: Record<string, unknown>): string[] {
  const unstable = config['unstable'];
  if (Array.isArray(unstable)) {
    return stringList(unstable);
  }
  if (typeof unstable === 'string') {
    return [unstable];
  }
  if (isRecord(unstable)) {
    return Object.entries(unstable)
      .filter(([, value]) => value === true)
      .map(([key]) => key);
  }
  return [];
}

function taskNames(config: Record<string, unknown>): string[] {
  return isRecord(config['tasks']) ? Object.keys(config['tasks']) : [];
}

/** "Explain this deno config" — the whole-config summary. */
export function formatDenoExplain(
  text: string,
  language: DenoLanguage = 'en',
  fileName = 'deno.json',
  importMap?: DenoImportMapSource,
): string {
  const parsed = parseConfig(text, fileName);
  if (!parsed.ok) {
    return unreadable(fileName, parsed.error, parsed.line, language);
  }
  const config = parsed.config;
  const sentences: string[] = [
    language === 'hi'
      ? `${fileName} एक Deno config है।`
      : `${fileName} is a Deno config.`,
  ];

  const name = asString(config['name']);
  const version = asString(config['version']);
  if (name || version) {
    const bits = [
      name
        ? language === 'hi'
          ? `package ${name}`
          : `Package ${name}`
        : undefined,
      version
        ? language === 'hi'
          ? `version ${version}`
          : `version ${version}`
        : undefined,
    ].filter(Boolean);
    sentences.push(`${bits.join(', ')}.`);
  }
  const exportsText = exportsClause(config, language);
  if (exportsText) {
    sentences.push(exportsText);
  }

  const tasks = taskNames(config);
  sentences.push(
    tasks.length === 0
      ? language === 'hi'
        ? 'कोई tasks नहीं हैं।'
        : 'It defines no tasks.'
      : language === 'hi'
        ? `${countWord(tasks.length, 'task', 'tasks')} हैं: ${capped(tasks, 8, language)}।`
        : `It defines ${countWord(tasks.length, 'task', 'tasks')}: ${capped(tasks, 8, language)}.`,
  );

  const imports = importEntries(config['imports']);
  const scopes = scopeSummaries(config['scopes']);
  sentences.push(
    language === 'hi'
      ? `imports में ${countWord(imports.length, 'mapping', 'mappings')} हैं${scopes.length > 0 ? ` और ${countWord(scopes.length, 'scope', 'scopes')}` : ''}।`
      : `Its imports map ${countWord(imports.length, 'specifier', 'specifiers')}${scopes.length > 0 ? `, with ${countWord(scopes.length, 'scope', 'scopes')}` : ''}.`,
  );
  const mapInfo = importMapInfo(config, importMap, language);
  if (mapInfo.clause) {
    sentences.push(mapInfo.clause);
  }

  const compiler = compilerOptionsClause(config, language);
  if (compiler) {
    sentences.push(compiler);
  }
  const fmt = fmtClause(config, language);
  if (fmt) {
    sentences.push(fmt);
  }
  const lint = lintClause(config, language);
  if (lint) {
    sentences.push(lint);
  }

  const members = workspaceMembers(config);
  if (members.length > 0) {
    sentences.push(
      language === 'hi'
        ? `workspace members: ${capped(members, 8, language)}।`
        : `Workspace members: ${capped(members, 8, language)}.`,
    );
  }

  const unstable = unstableFlags(config);
  if (unstable.length > 0) {
    sentences.push(
      language === 'hi'
        ? `unstable flags: ${capped(unstable, 8, language)}।`
        : `Unstable flags: ${capped(unstable, 8, language)}.`,
    );
  }

  const nodeModulesDir = config['nodeModulesDir'];
  if (nodeModulesDir !== undefined) {
    const shown =
      typeof nodeModulesDir === 'boolean'
        ? optionValueText(nodeModulesDir, language)
        : String(nodeModulesDir);
    sentences.push(
      language === 'hi'
        ? `nodeModulesDir ${shown} है।`
        : `nodeModulesDir is ${shown}.`,
    );
  }
  if (config['vendor'] !== undefined) {
    sentences.push(
      language === 'hi'
        ? `vendor ${optionValueText(config['vendor'], language)} है।`
        : `Vendor is ${optionValueText(config['vendor'], language)}.`,
    );
  }
  if (config['lock'] !== undefined) {
    const lock = config['lock'];
    sentences.push(
      language === 'hi'
        ? `lock ${typeof lock === 'string' ? summarizeDenoTarget(lock) : optionValueText(lock, language)} है।`
        : `Lock is ${typeof lock === 'string' ? summarizeDenoTarget(lock) : optionValueText(lock, language)}.`,
    );
  }

  sentences.push(
    language === 'hi'
      ? 'permissions config में नहीं होतीं; वे --allow-read जैसे CLI flags हैं, यहाँ नहीं पढ़े गए।'
      : 'Permissions are not in the config; they are CLI flags like --allow-read, not read here.',
  );
  sentences.push(readOnly(language));
  return sentences.join(' ');
}

interface TaskSummary {
  name: string;
  program?: string;
  argCount: number;
  extraCommands: number;
  envNames: string[];
  description?: string;
  dependencies: string[];
}

/** Split a shell-ish command into segments on &&, ||, ; and |. */
function commandSegments(command: string): string[] {
  const segments: string[] = [];
  let current = '';
  let quote: string | undefined;
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote) {
      current += ch;
      if (ch === quote) {
        quote = undefined;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (
      (ch === '&' && command[i + 1] === '&') ||
      (ch === '|' && command[i + 1] === '|')
    ) {
      segments.push(current);
      current = '';
      i++;
      continue;
    }
    if (ch === ';' || ch === '|') {
      segments.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  segments.push(current);
  return segments.map((segment) => segment.trim()).filter(Boolean);
}

function summarizeTask(name: string, value: unknown): TaskSummary {
  let command: string | undefined;
  let description: string | undefined;
  let dependencies: string[] = [];
  if (typeof value === 'string') {
    command = value;
  } else if (isRecord(value)) {
    command = asString(value['command']);
    description = asString(value['description']);
    dependencies = stringList(value['dependencies']);
    if (typeof value['dependencies'] === 'string') {
      dependencies = [value['dependencies']];
    }
  }
  const summary: TaskSummary = {
    name,
    argCount: 0,
    extraCommands: 0,
    envNames: [],
    description:
      description && description.length > 80
        ? `${redactSecrets(description, []).slice(0, 77)}…`
        : description
          ? redactSecrets(description, [])
          : undefined,
    dependencies,
  };
  if (!command) {
    return summary;
  }
  const segments = commandSegments(command);
  summary.extraCommands = Math.max(0, segments.length - 1);
  const tokens = segments[0]?.match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
  let index = 0;
  // Leading VAR=value assignments: names only, values never spoken.
  while (index < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[index])) {
    summary.envNames.push(tokens[index].split('=')[0]);
    index++;
  }
  if (index < tokens.length) {
    const program = tokens[index].replace(/^["']|["']$/g, '');
    summary.program = program.split(/[\\/]/).pop() ?? program;
    summary.argCount = tokens.length - index - 1;
  }
  return summary;
}

function taskClause(task: TaskSummary, language: DenoLanguage): string {
  const bits: string[] = [];
  if (task.program) {
    bits.push(
      language === 'hi'
        ? `${task.program} चलाता है, ${countWord(task.argCount, 'argument', 'arguments')}`
        : `runs ${task.program} with ${countWord(task.argCount, 'argument', 'arguments')}`,
    );
  } else {
    bits.push(
      language === 'hi' ? 'कोई command नहीं लिखा' : 'no command written',
    );
  }
  if (task.extraCommands > 0) {
    bits.push(
      language === 'hi'
        ? `फिर ${countWord(task.extraCommands, 'और command', 'और commands')}`
        : `then ${countWord(task.extraCommands, 'more command', 'more commands')}`,
    );
  }
  if (task.envNames.length > 0) {
    bits.push(
      language === 'hi'
        ? `env ${capped(task.envNames, 4, language)} set करता है (values नहीं बोली गईं)`
        : `sets env ${capped(task.envNames, 4, language)} (values not spoken)`,
    );
  }
  if (task.dependencies.length > 0) {
    bits.push(
      language === 'hi'
        ? `${capped(task.dependencies, 6, language)} पर निर्भर है`
        : `depends on ${capped(task.dependencies, 6, language)}`,
    );
  }
  if (task.description) {
    bits.push(`"${task.description}"`);
  }
  return `${task.name}: ${bits.join(', ')}`;
}

/** "List deno tasks" — names capped, commands summarized only. */
export function formatDenoTasks(
  text: string,
  language: DenoLanguage = 'en',
  fileName = 'deno.json',
): string {
  const parsed = parseConfig(text, fileName);
  if (!parsed.ok) {
    return unreadable(fileName, parsed.error, parsed.line, language);
  }
  const tasks = isRecord(parsed.config['tasks'])
    ? Object.entries(parsed.config['tasks'])
    : [];
  if (tasks.length === 0) {
    return language === 'hi'
      ? `${fileName} में कोई tasks नहीं हैं। ${readOnly(language)}`
      : `${fileName} defines no tasks. ${readOnly(language)}`;
  }
  const shown = tasks
    .slice(0, 12)
    .map(([name, value]) => taskClause(summarizeTask(name, value), language));
  const more = tasks.length - shown.length;
  const head =
    language === 'hi'
      ? `${fileName} में ${countWord(tasks.length, 'task', 'tasks')} हैं`
      : `${fileName} defines ${countWord(tasks.length, 'task', 'tasks')}`;
  const tail =
    more > 0
      ? language === 'hi'
        ? `, और ${more} और tasks नहीं बोले गए`
        : `, and ${more} more tasks not spoken`
      : '';
  return `${head}: ${shown.join('; ')}${tail}. ${readOnly(language)}`;
}

function entryClause(
  [specifier, target]: [string, string],
  language: DenoLanguage,
): string {
  const from = summarizeDenoTarget(specifier);
  const to = summarizeDenoTarget(target);
  return language === 'hi' ? `${from} से ${to}` : `${from} maps to ${to}`;
}

/**
 * "What imports does this deno project map" — config imports
 * plus a referenced import map the handler loaded, capped,
 * credentials stripped, scopes noted. When the open file is
 * itself an import map, its own imports/scopes are read.
 */
export function formatDenoImports(
  text: string,
  language: DenoLanguage = 'en',
  fileName = 'deno.json',
  importMap?: DenoImportMapSource,
): string {
  const parsed = parseConfig(text, fileName);
  if (!parsed.ok) {
    return unreadable(fileName, parsed.error, parsed.line, language);
  }
  const config = parsed.config;
  const ownEntries = importEntries(config['imports']);
  const ownScopes = scopeSummaries(config['scopes']);
  const mapInfo = isImportMapName(fileName)
    ? { entries: [], scopes: [] }
    : importMapInfo(config, importMap, language);
  const entries = [...ownEntries, ...mapInfo.entries];
  const scopes = [...ownScopes, ...mapInfo.scopes];

  const sentences: string[] = [];
  if (entries.length === 0) {
    sentences.push(
      language === 'hi'
        ? `${fileName} कोई imports map नहीं करता।`
        : `${fileName} maps no imports.`,
    );
  } else {
    const shown = entries
      .slice(0, 12)
      .map((entry) => entryClause(entry, language));
    const more = entries.length - shown.length;
    const head =
      language === 'hi'
        ? `${countWord(entries.length, 'import mapping', 'import mappings')} हैं`
        : `It maps ${countWord(entries.length, 'import', 'imports')}`;
    const tail =
      more > 0
        ? language === 'hi'
          ? `, और ${more} और नहीं बोले गए`
          : `, and ${more} more not spoken`
        : '';
    sentences.push(`${head}: ${shown.join('; ')}${tail}.`);
  }
  if (scopes.length > 0) {
    const shown = scopes.map(
        (scope) =>
          `${summarizeDenoTarget(scope.scope)} (${countWord(scope.count, 'mapping', 'mappings')})`,
      );
    sentences.push(
      language === 'hi'
        ? `${countWord(scopes.length, 'scope', 'scopes')} भी हैं: ${capped(shown, 6, language)}।`
        : `There ${scopes.length === 1 ? 'is' : 'are'} also ${countWord(scopes.length, 'scope', 'scopes')}: ${capped(shown, 6, language)}.`,
    );
  }
  if (mapInfo.clause) {
    sentences.push(mapInfo.clause);
  }
  sentences.push(readOnly(language));
  return sentences.join(' ');
}
