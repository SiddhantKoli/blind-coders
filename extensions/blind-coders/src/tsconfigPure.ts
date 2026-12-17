/**
 * tsconfig / jsconfig reader — pure TypeScript, no VS Code
 * dependency (loop 22, FEATURE BC).
 *
 * A sighted user scans a tsconfig and sees at a glance what it
 * extends, whether strict is on, and where output goes; a blind
 * user hears raw JSONC, comments and all, and the effective
 * settings may live in a base file two folders up. This module
 * parses the config with the jsonNav JSONC scanner (comments and
 * trailing commas honoured, a "}" inside a string never closes an
 * object), walks the "extends" chain through an injected resolver
 * (the handler reads files; unit tests use a map), merges
 * compilerOptions the way TypeScript does — bases first, later
 * extends entries win over earlier ones, the child wins over all,
 * each option remembering which file set it — and speaks the
 * result: extends chain with unresolved bases named, target /
 * module / moduleResolution, every strict-family flag on or off
 * individually, outDir / rootDir, path aliases, include / exclude
 * / files counts, allowJs / checkJs, sourceMap / declaration.
 *
 * Honesty rules: a setting that is not set anywhere in a fully
 * resolved chain is reported with its TypeScript default where
 * that default is fixed (strict and its family default off,
 * allowJs / checkJs / sourceMap / declaration default off) and as
 * "not set, the default depends on …" where it is not (target,
 * module, moduleResolution). When a base config cannot be found,
 * unset settings are unknown, never guessed as defaults, because
 * the missing base might set them. Malformed JSONC is refused
 * with its line; a malformed base is named and treated as
 * unresolved. Nothing here edits anything.
 */

import { parseDataDocument } from './jsonNavPure';
import type { DataNode } from './jsonNavPure';

export type TsconfigLanguage = 'en' | 'hi';

/** A base config the resolver found for one "extends" entry. */
export interface ResolvedExtends {
  /** Stable identity for cycle detection (usually the file path). */
  id: string;
  /** Display name spoken to the user (usually the base name). */
  name: string;
  text: string;
}

/**
 * Finds the base config for an "extends" specifier written in the
 * file identified by fromId. Undefined means unresolved: the
 * summary names it and treats inherited settings as unknown.
 */
export type ExtendsResolver = (
  spec: string,
  fromId: string,
) => Promise<ResolvedExtends | undefined>;

/** One merged setting and the config file that set it. */
export interface OptionValue {
  value: unknown;
  from: string;
}

export interface ExtendsStep {
  /** The specifier exactly as written, e.g. "./tsconfig.base.json". */
  spec: string;
  /** File the specifier was written in. */
  from: string;
  /** Resolved base name, undefined when unresolved or cyclic. */
  resolvedName?: string;
}

export interface TsconfigSummary {
  ok: true;
  fileName: string;
  kind: 'tsconfig' | 'jsconfig';
  extendsChain: ExtendsStep[];
  /** Specifiers that could not be resolved to a readable file. */
  unresolved: string[];
  /** Bases that resolved but did not parse (name + line). */
  malformedBases: { name: string; error: string; line: number }[];
  /** Specifiers that loop back to a config already in the chain. */
  cycles: string[];
  /** Merged compilerOptions, bases first, child last. */
  options: Record<string, OptionValue>;
  /** Merged include / exclude / files / references. */
  topLevel: Record<string, OptionValue>;
  /** True when some base is missing, malformed or cyclic. */
  hasUnresolved: boolean;
  warnings: { en: string; hi: string }[];
}

export type TsconfigResult =
  | TsconfigSummary
  | {
      ok: false;
      fileName: string;
      reason: 'malformed' | 'notObject';
      error: string;
      line: number;
    };

/**
 * Is this file name a tsconfig / jsconfig? "tsconfig.json",
 * "tsconfig.app.json", "tsconfig-base.json", "jsconfig.json"
 * (a .jsonc spelling is accepted too). "mytsconfig.json" and
 * "tsconfig.txt" are not configs this reader claims.
 */
export function isTsconfigFileName(fileName: string): boolean {
  const name = fileName.split(/[\\/]/).pop() ?? '';
  return /^(?:tsconfig|jsconfig)(?:[.-][\w.-]*)?\.jsonc?$/i.test(name);
}

function configKind(fileName: string): 'tsconfig' | 'jsconfig' {
  const name = fileName.split(/[\\/]/).pop() ?? '';
  return /^jsconfig/i.test(name) ? 'jsconfig' : 'tsconfig';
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const MAX_EXTENDS_DEPTH = 10;
const TOP_LEVEL_KEYS = ['include', 'exclude', 'files', 'references'];

/**
 * Parse a tsconfig and merge its extends chain. The resolver is
 * optional: without one every extends entry is unresolved and
 * unset settings are reported as unknown, not as defaults.
 */
export async function summarizeTsconfig(
  text: string,
  fileName: string,
  resolveExtends?: ExtendsResolver,
  rootId?: string,
): Promise<TsconfigResult> {
  const summary: TsconfigSummary = {
    ok: true,
    fileName,
    kind: configKind(fileName),
    extendsChain: [],
    unresolved: [],
    malformedBases: [],
    cycles: [],
    options: {},
    topLevel: {},
    hasUnresolved: false,
    warnings: [],
  };

  const applyConfig = (
    config: Record<string, unknown>,
    fromName: string,
  ): void => {
    const compilerOptions = config['compilerOptions'];
    if (compilerOptions !== undefined) {
      if (isRecord(compilerOptions)) {
        for (const [key, value] of Object.entries(compilerOptions)) {
          summary.options[key] = { value, from: fromName };
        }
      } else {
        summary.warnings.push({
          en: `compilerOptions in ${fromName} is not an object, so it was ignored`,
          hi: `${fromName} में compilerOptions object नहीं है, इसलिए उसे छोड़ दिया गया`,
        });
      }
    }
    for (const key of TOP_LEVEL_KEYS) {
      if (config[key] !== undefined) {
        summary.topLevel[key] = { value: config[key], from: fromName };
      }
    }
  };

  const walk = async (
    id: string,
    name: string,
    configText: string,
    depth: number,
    stack: string[],
    isRoot: boolean,
  ): Promise<TsconfigResult | undefined> => {
    const parsed = parseDataDocument(configText, 'jsonc');
    if (!parsed.ok) {
      if (isRoot) {
        return {
          ok: false,
          fileName,
          reason: 'malformed',
          error: parsed.error,
          line: parsed.line,
        };
      }
      summary.malformedBases.push({
        name,
        error: parsed.error,
        line: parsed.line,
      });
      summary.hasUnresolved = true;
      return undefined;
    }
    const value = nodeToValue(parsed.root);
    if (!isRecord(value)) {
      if (isRoot) {
        return {
          ok: false,
          fileName,
          reason: 'notObject',
          error: 'the top level is not an object',
          line: parsed.root.line,
        };
      }
      summary.malformedBases.push({
        name,
        error: 'the top level is not an object',
        line: parsed.root.line,
      });
      summary.hasUnresolved = true;
      return undefined;
    }

    // Bases first, in extends order, so later entries and then
    // this file's own settings override earlier ones.
    const extendsValue = value['extends'];
    const specs: string[] = [];
    if (typeof extendsValue === 'string') {
      specs.push(extendsValue);
    } else if (Array.isArray(extendsValue)) {
      for (const entry of extendsValue) {
        if (typeof entry === 'string') {
          specs.push(entry);
        } else {
          summary.warnings.push({
            en: `an extends entry in ${name} is not a string, so it was ignored`,
            hi: `${name} में एक extends entry string नहीं है, इसलिए उसे छोड़ दिया गया`,
          });
        }
      }
    } else if (extendsValue !== undefined) {
      summary.warnings.push({
        en: `extends in ${name} is not a string or a list of strings, so it was ignored`,
        hi: `${name} में extends string या strings की list नहीं है, इसलिए उसे छोड़ दिया गया`,
      });
      summary.hasUnresolved = true;
    }

    for (const spec of specs) {
      const step: ExtendsStep = { spec, from: name };
      summary.extendsChain.push(step);
      if (!resolveExtends || depth >= MAX_EXTENDS_DEPTH) {
        summary.unresolved.push(spec);
        summary.hasUnresolved = true;
        continue;
      }
      const resolved = await resolveExtends(spec, id);
      if (!resolved) {
        summary.unresolved.push(spec);
        summary.hasUnresolved = true;
        continue;
      }
      if (stack.includes(resolved.id)) {
        summary.cycles.push(spec);
        summary.hasUnresolved = true;
        continue;
      }
      step.resolvedName = resolved.name;
      await walk(
        resolved.id,
        resolved.name,
        resolved.text,
        depth + 1,
        [...stack, resolved.id],
        false,
      );
    }

    applyConfig(value, name);
    return undefined;
  };

  const rootIdValue = rootId ?? fileName;
  const failure = await walk(
    rootIdValue,
    fileName,
    text,
    0,
    [rootIdValue],
    true,
  );
  return failure ?? summary;
}

// ---------------------------------------------------------------------------
// Option accessors
// ---------------------------------------------------------------------------

/** A string compilerOption, with where it was set. */
export function stringOption(
  summary: TsconfigSummary,
  name: string,
): OptionValue | undefined {
  const option = summary.options[name];
  return option && typeof option.value === 'string' ? option : undefined;
}

/** A boolean compilerOption, with where it was set. */
export function booleanOption(
  summary: TsconfigSummary,
  name: string,
): { value: boolean; from: string } | undefined {
  const option = summary.options[name];
  return option && typeof option.value === 'boolean'
    ? { value: option.value, from: option.from }
    : undefined;
}

export interface FlagState {
  name: string;
  /** Effective on/off; undefined when a missing base might set it. */
  value: boolean | undefined;
  source: 'explicit' | 'strict' | 'default' | 'unknown';
  /** File that set it explicitly, when source is explicit. */
  from?: string;
}

/** The flags "strict": true turns on (TypeScript's strict family). */
export const STRICT_FAMILY = [
  'noImplicitAny',
  'strictNullChecks',
  'strictFunctionTypes',
  'strictBindCallApply',
  'strictPropertyInitialization',
  'noImplicitThis',
  'useUnknownInCatchVariables',
  'alwaysStrict',
];

/** Extra strictness flags outside the family, spoken when set. */
export const EXTRA_STRICT_FLAGS = [
  'exactOptionalPropertyTypes',
  'noUncheckedIndexedAccess',
  'noImplicitOverride',
  'noPropertyAccessFromIndexSignature',
  'strictBuiltinIteratorReturn',
  'noUncheckedSideEffectImports',
];

function flagState(summary: TsconfigSummary, name: string): FlagState {
  const explicit = booleanOption(summary, name);
  if (explicit) {
    return {
      name,
      value: explicit.value,
      source: 'explicit',
      from: explicit.from,
    };
  }
  if (summary.options[name] !== undefined) {
    // Set, but not to true/false: TypeScript would error; the
    // effective value cannot be stated.
    return { name, value: undefined, source: 'unknown' };
  }
  return { name, value: undefined, source: 'unknown' };
}

/** Effective strict flag: explicit, else unknown/default off. */
export function strictFlag(summary: TsconfigSummary): FlagState {
  const state = flagState(summary, 'strict');
  if (state.source === 'explicit') {
    return state;
  }
  if (summary.options['strict'] !== undefined || summary.hasUnresolved) {
    return state;
  }
  return { name: 'strict', value: false, source: 'default' };
}

/**
 * Every strict-family flag individually: an explicit setting
 * anywhere in the chain wins, otherwise the flag follows strict,
 * otherwise (missing base) it is unknown, otherwise off.
 */
export function strictFamily(summary: TsconfigSummary): FlagState[] {
  const strict = strictFlag(summary);
  return STRICT_FAMILY.map((name) => {
    const state = flagState(summary, name);
    if (state.source === 'explicit') {
      return state;
    }
    if (summary.options[name] !== undefined) {
      return state;
    }
    if (strict.value !== undefined) {
      return {
        name,
        value: strict.value,
        source: strict.source === 'explicit' ? 'strict' : 'default',
      };
    }
    return state;
  });
}

// ---------------------------------------------------------------------------
// Spoken formatting
// ---------------------------------------------------------------------------

function onOff(value: boolean, language: TsconfigLanguage): string {
  if (language === 'hi') {
    return value ? 'on' : 'off';
  }
  return value ? 'on' : 'off';
}

function inheritedNote(
  summary: TsconfigSummary,
  from: string,
  language: TsconfigLanguage,
): string {
  if (from === summary.fileName) {
    return '';
  }
  return language === 'hi' ? ` (${from} से inherited)` : ` (inherited from ${from})`;
}

/**
 * One named string option spoken: its value and provenance, or
 * not set (unknown when a base is missing, else the default
 * depends on other settings and is not guessed).
 */
function describeStringOption(
  summary: TsconfigSummary,
  name: string,
  label: string,
  language: TsconfigLanguage,
): string {
  const option = stringOption(summary, name);
  if (option) {
    return `${label} ${option.value as string}${inheritedNote(summary, option.from, language)}`;
  }
  if (summary.options[name] !== undefined) {
    return language === 'hi'
      ? `${label} set है लेकिन string नहीं है, जो TypeScript को पसंद नहीं आएगा`
      : `${label} is set but is not a string, which TypeScript will reject`;
  }
  if (summary.hasUnresolved) {
    return language === 'hi'
      ? `${label} इस file में set नहीं है और एक base config नहीं मिला, इसलिए इसका effective value पता नहीं है`
      : `${label} is not set in this file and a base config could not be found, so its effective value is unknown`;
  }
  return language === 'hi'
    ? `${label} set नहीं है, इसलिए TypeScript अपना default इस्तेमाल करेगा, जो बाकी settings पर निर्भर करता है`
    : `${label} is not set, so TypeScript uses its default, which depends on the other settings`;
}

/** A boolean option with a fixed off default (allowJs and friends). */
function describeBooleanOption(
  summary: TsconfigSummary,
  name: string,
  language: TsconfigLanguage,
): string {
  const option = booleanOption(summary, name);
  if (option) {
    return `${name} ${onOff(option.value, language)}${inheritedNote(summary, option.from, language)}`;
  }
  if (summary.options[name] !== undefined) {
    return language === 'hi'
      ? `${name} set है लेकिन true या false नहीं है`
      : `${name} is set but is not true or false`;
  }
  if (summary.hasUnresolved) {
    return language === 'hi'
      ? `${name} इस file में set नहीं है और एक base config नहीं मिला, इसलिए पता नहीं है`
      : `${name} is not set in this file and a base config could not be found, so it is unknown`;
  }
  return language === 'hi'
    ? `${name} off (set नहीं है, default off है)`
    : `${name} off (not set, the default is off)`;
}

function describeFlagList(
  flags: FlagState[],
  language: TsconfigLanguage,
): string {
  return flags
    .map((flag) => {
      if (flag.value === undefined) {
        return language === 'hi'
          ? `${flag.name} पता नहीं`
          : `${flag.name} unknown`;
      }
      const explicit =
        flag.source === 'explicit'
          ? language === 'hi'
            ? ' (explicitly set)'
            : ' (set explicitly)'
          : '';
      return `${flag.name} ${onOff(flag.value, language)}${explicit}`;
    })
    .join(', ');
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value.filter((entry): entry is string => typeof entry === 'string');
}

function describePatternList(
  summary: TsconfigSummary,
  key: 'include' | 'exclude' | 'files',
  language: TsconfigLanguage,
): string {
  const entry = summary.topLevel[key];
  if (!entry) {
    if (summary.hasUnresolved) {
      return language === 'hi'
        ? `${key} इस file में नहीं है और एक base config नहीं मिला, इसलिए पता नहीं है`
        : `${key} is not in this file and a base config could not be found, so it is unknown`;
    }
    if (key === 'include') {
      return language === 'hi'
        ? 'include set नहीं है, इसलिए config वाले folder की सभी supported files शामिल हैं, exclude वाली छोड़कर'
        : 'include is not set, so all supported files under the config folder are included, except the excluded ones';
    }
    if (key === 'exclude') {
      return language === 'hi'
        ? 'exclude set नहीं है, इसलिए TypeScript के default excludes लागू हैं, जैसे node_modules'
        : 'exclude is not set, so TypeScript default excludes apply, such as node_modules';
    }
    return language === 'hi'
      ? 'files set नहीं है'
      : 'files is not set';
  }
  const list = stringList(entry.value);
  if (!list) {
    return language === 'hi'
      ? `${key} set है लेकिन strings की list नहीं है`
      : `${key} is set but is not a list of strings`;
  }
  const shown = list.slice(0, 4).join(', ');
  const more = list.length - Math.min(4, list.length);
  const count =
    language === 'hi'
      ? `${key} में ${list.length} ${list.length === 1 ? 'entry' : 'entries'} हैं`
      : `${key} has ${list.length} ${list.length === 1 ? 'entry' : 'entries'}`;
  const examples = list.length > 0 ? `: ${shown}${more > 0 ? (language === 'hi' ? `, और ${more} और` : `, and ${more} more`) : ''}` : '';
  return `${count}${examples}${inheritedNote(summary, entry.from, language)}`;
}

function describePaths(
  summary: TsconfigSummary,
  language: TsconfigLanguage,
): string {
  const baseUrl = stringOption(summary, 'baseUrl');
  const basePart = baseUrl
    ? language === 'hi'
      ? `baseUrl ${baseUrl.value as string}${inheritedNote(summary, baseUrl.from, language)}। `
      : `baseUrl is ${baseUrl.value as string}${inheritedNote(summary, baseUrl.from, language)}. `
    : '';
  const paths = summary.options['paths'];
  if (!paths) {
    if (summary.hasUnresolved) {
      return (
        basePart +
        (language === 'hi'
          ? 'paths aliases इस file में नहीं हैं और एक base config नहीं मिला, इसलिए पता नहीं है।'
          : 'Path aliases are not in this file and a base config could not be found, so they are unknown.')
      );
    }
    return (
      basePart +
      (language === 'hi'
        ? 'कोई paths alias नहीं है।'
        : 'There are no path aliases.')
    );
  }
  if (!isRecord(paths.value)) {
    return (
      basePart +
      (language === 'hi'
        ? 'paths set है लेकिन object नहीं है।'
        : 'paths is set but is not an object.')
    );
  }
  const aliases = Object.entries(paths.value);
  const shown = aliases.slice(0, 6).map(([alias, targets]) => {
    const list = stringList(targets);
    if (!list || list.length === 0) {
      return language === 'hi' ? `${alias} (कोई target नहीं)` : `${alias} (no target)`;
    }
    const extra =
      list.length > 1
        ? language === 'hi'
          ? ` और ${list.length - 1} और target`
          : ` and ${list.length - 1} more ${list.length - 1 === 1 ? 'target' : 'targets'}`
        : '';
    return `${alias} ${language === 'hi' ? 'से' : 'to'} ${list[0]}${extra}`;
  });
  const more = aliases.length - shown.length;
  const head =
    language === 'hi'
      ? `${aliases.length} path ${aliases.length === 1 ? 'alias है' : 'aliases हैं'}`
      : `There ${aliases.length === 1 ? 'is' : 'are'} ${aliases.length} path ${aliases.length === 1 ? 'alias' : 'aliases'}`;
  return `${basePart}${head}: ${shown.join(', ')}${more > 0 ? (language === 'hi' ? `, और ${more} और` : `, and ${more} more`) : ''}${inheritedNote(summary, paths.from, language)}.`;
}

function describeExtends(
  summary: TsconfigSummary,
  language: TsconfigLanguage,
): string {
  if (summary.extendsChain.length === 0) {
    return language === 'hi'
      ? 'यह किसी और config को extend नहीं करता।'
      : 'It does not extend any other config.';
  }
  const steps = summary.extendsChain.map((step) => {
    if (step.resolvedName) {
      return language === 'hi'
        ? `${step.from} extends करता है ${step.spec} को, जो ${step.resolvedName} मिला`
        : `${step.from} extends ${step.spec}, resolved as ${step.resolvedName}`;
    }
    return language === 'hi'
      ? `${step.from} extends करता है ${step.spec} को, जो नहीं मिला`
      : `${step.from} extends ${step.spec}, which could not be found`;
  });
  let text =
    language === 'hi'
      ? `Extends chain: ${steps.join('; ')}।`
      : `Extends chain: ${steps.join('; ')}.`;
  if (summary.cycles.length > 0) {
    text +=
      language === 'hi'
        ? ` ${summary.cycles.join(', ')} वापस उसी config पर loop करता है, इसलिए वहाँ रुक गए।`
        : ` ${summary.cycles.join(', ')} loops back to a config already in the chain, so I stopped there.`;
  }
  for (const base of summary.malformedBases) {
    text +=
      language === 'hi'
        ? ` Base config ${base.name} parse नहीं हुआ, लाइन ${base.line + 1}: ${base.error}।`
        : ` Base config ${base.name} does not parse, line ${base.line + 1}: ${base.error}.`;
  }
  if (summary.hasUnresolved) {
    text +=
      language === 'hi'
        ? ' जो settings सिर्फ़ गायब base में हो सकती हैं, वे पता नहीं बताई गई हैं, अंदाज़ा नहीं लगाया गया।'
        : ' Settings that might only live in a missing base are reported as unknown, not guessed.';
  }
  return text;
}

/** The full spoken explanation of a tsconfig / jsconfig. */
export function formatTsconfigExplain(
  summary: TsconfigSummary,
  language: TsconfigLanguage = 'en',
): string {
  const parts: string[] = [];
  parts.push(
    language === 'hi'
      ? `${summary.fileName} एक ${summary.kind === 'jsconfig' ? 'JavaScript' : 'TypeScript'} config है।`
      : `${summary.fileName} is a ${summary.kind === 'jsconfig' ? 'JavaScript' : 'TypeScript'} config.`,
  );
  parts.push(describeExtends(summary, language));
  parts.push(
    language === 'hi'
      ? `Compile settings: ${describeStringOption(summary, 'target', 'target', language)}; ${describeStringOption(summary, 'module', 'module', language)}; ${describeStringOption(summary, 'moduleResolution', 'moduleResolution', language)}।`
      : `Compile settings: ${describeStringOption(summary, 'target', 'target', language)}; ${describeStringOption(summary, 'module', 'module', language)}; ${describeStringOption(summary, 'moduleResolution', 'moduleResolution', language)}.`,
  );
  const lib = summary.options['lib'];
  const libList = lib ? stringList(lib.value) : undefined;
  if (libList && libList.length > 0) {
    parts.push(
      language === 'hi'
        ? `Lib: ${libList.join(', ')}${inheritedNote(summary, lib!.from, language)}।`
        : `Lib: ${libList.join(', ')}${inheritedNote(summary, lib!.from, language)}.`,
    );
  }
  const jsx = stringOption(summary, 'jsx');
  if (jsx) {
    parts.push(
      language === 'hi'
        ? `JSX mode ${jsx.value as string} है${inheritedNote(summary, jsx.from, language)}।`
        : `JSX mode is ${jsx.value as string}${inheritedNote(summary, jsx.from, language)}.`,
    );
  }
  parts.push(formatTsconfigStrict(summary, language));
  const extraSet = EXTRA_STRICT_FLAGS.filter(
    (name) => booleanOption(summary, name) !== undefined,
  ).map((name) => {
    const option = booleanOption(summary, name)!;
    return `${name} ${onOff(option.value, language)}`;
  });
  if (extraSet.length > 0) {
    parts.push(
      language === 'hi'
        ? `Extra strictness flags explicitly set हैं: ${extraSet.join(', ')}।`
        : `Extra strictness flags set explicitly: ${extraSet.join(', ')}.`,
    );
  }
  const outDir = stringOption(summary, 'outDir');
  const rootDir = stringOption(summary, 'rootDir');
  const outPart = outDir
    ? `outDir ${outDir.value as string}${inheritedNote(summary, outDir.from, language)}`
    : summary.hasUnresolved
      ? language === 'hi'
        ? 'outDir इस file में set नहीं है और एक base config नहीं मिला, इसलिए पता नहीं है'
        : 'outDir is not set in this file and a base config could not be found, so it is unknown'
      : language === 'hi'
        ? 'outDir set नहीं है, इसलिए output source files के बगल में जाएगा'
        : 'outDir is not set, so output goes beside the source files';
  const rootPart = rootDir
    ? `rootDir ${rootDir.value as string}${inheritedNote(summary, rootDir.from, language)}`
    : summary.hasUnresolved
      ? language === 'hi'
        ? 'rootDir इस file में set नहीं है और एक base config नहीं मिला, इसलिए पता नहीं है'
        : 'rootDir is not set in this file and a base config could not be found, so it is unknown'
      : language === 'hi'
        ? 'rootDir set नहीं है, इसलिए TypeScript common source folder खुद निकालता है'
        : 'rootDir is not set, so TypeScript infers the common source folder';
  parts.push(
    language === 'hi'
      ? `Output: ${outPart}; ${rootPart}; ${describeBooleanOption(summary, 'sourceMap', language)}; ${describeBooleanOption(summary, 'declaration', language)}।`
      : `Output: ${outPart}; ${rootPart}; ${describeBooleanOption(summary, 'sourceMap', language)}; ${describeBooleanOption(summary, 'declaration', language)}.`,
  );
  const noEmit = booleanOption(summary, 'noEmit');
  if (noEmit?.value) {
    parts.push(
      language === 'hi'
        ? 'noEmit on है, इसलिए यह config सिर्फ़ type-check करता है, JavaScript files नहीं बनाता।'
        : 'noEmit is on, so this config only type-checks and emits no JavaScript files.',
    );
  }
  parts.push(
    language === 'hi'
      ? `JavaScript files: ${describeBooleanOption(summary, 'allowJs', language)}; ${describeBooleanOption(summary, 'checkJs', language)}।`
      : `JavaScript files: ${describeBooleanOption(summary, 'allowJs', language)}; ${describeBooleanOption(summary, 'checkJs', language)}.`,
  );
  parts.push(describePaths(summary, language));
  parts.push(
    language === 'hi'
      ? `Files: ${describePatternList(summary, 'include', language)}; ${describePatternList(summary, 'exclude', language)}; ${describePatternList(summary, 'files', language)}।`
      : `Files: ${describePatternList(summary, 'include', language)}; ${describePatternList(summary, 'exclude', language)}; ${describePatternList(summary, 'files', language)}.`,
  );
  const references = summary.topLevel['references'];
  if (references && Array.isArray(references.value)) {
    parts.push(
      language === 'hi'
        ? `Project references: ${references.value.length}।`
        : `Project references: ${references.value.length}.`,
    );
  }
  for (const warning of summary.warnings) {
    parts.push(
      language === 'hi'
        ? `चेतावनी: ${warning.hi}।`
        : `Warning: ${warning.en}.`,
    );
  }
  return parts.join(' ');
}

/** "Is strict mode on" — headline plus every family flag. */
export function formatTsconfigStrict(
  summary: TsconfigSummary,
  language: TsconfigLanguage = 'en',
): string {
  const strict = strictFlag(summary);
  const family = strictFamily(summary);
  let head: string;
  if (strict.value === undefined) {
    head =
      language === 'hi'
        ? `${summary.fileName} में strict इस file में set नहीं है और एक base config नहीं मिला, इसलिए पता नहीं है कि strict mode on है या नहीं।`
        : `Strict is not set in ${summary.fileName} and a base config could not be found, so I cannot tell whether strict mode is on.`;
  } else if (strict.value) {
    const offExplicit = family.filter(
      (flag) => flag.value === false && flag.source === 'explicit',
    );
    head =
      language === 'hi'
        ? `हाँ, ${summary.fileName} में strict mode on है${inheritedNote(summary, strict.from ?? summary.fileName, language)}।`
        : `Yes, strict mode is on in ${summary.fileName}${inheritedNote(summary, strict.from ?? summary.fileName, language)}.`;
    if (offExplicit.length > 0) {
      head +=
        language === 'hi'
          ? ` लेकिन ${offExplicit.map((flag) => flag.name).join(', ')} explicitly off किया गया है।`
          : ` But ${offExplicit.map((flag) => flag.name).join(', ')} ${offExplicit.length === 1 ? 'is' : 'are'} turned off explicitly.`;
    }
  } else {
    const onExplicit = family.filter(
      (flag) => flag.value === true && flag.source === 'explicit',
    );
    head =
      language === 'hi'
        ? `नहीं, ${summary.fileName} में strict mode off है${strict.source === 'default' ? ' (set नहीं है, default off है)' : inheritedNote(summary, strict.from ?? summary.fileName, language)}।`
        : `No, strict mode is off in ${summary.fileName}${strict.source === 'default' ? ' (not set, the default is off)' : inheritedNote(summary, strict.from ?? summary.fileName, language)}.`;
    if (onExplicit.length > 0) {
      head +=
        language === 'hi'
          ? ` लेकिन ${onExplicit.map((flag) => flag.name).join(', ')} explicitly on है।`
          : ` But ${onExplicit.map((flag) => flag.name).join(', ')} ${onExplicit.length === 1 ? 'is' : 'are'} turned on explicitly.`;
    }
  }
  return language === 'hi'
    ? `${head} Strict family एक-एक करके: ${describeFlagList(family, language)}।`
    : `${head} Strict family, one by one: ${describeFlagList(family, language)}.`;
}

/** "What target does this compile to" — target, module, resolution. */
export function formatTsconfigTarget(
  summary: TsconfigSummary,
  language: TsconfigLanguage = 'en',
): string {
  const target = stringOption(summary, 'target');
  let head: string;
  if (target) {
    head =
      language === 'hi'
        ? `${summary.fileName} ${(target.value as string).toUpperCase()} पर compile करता है, target ${target.value as string} है${inheritedNote(summary, target.from, language)}।`
        : `${summary.fileName} compiles to ${(target.value as string).toUpperCase()}, target is ${target.value as string}${inheritedNote(summary, target.from, language)}.`;
  } else if (summary.options['target'] !== undefined) {
    head =
      language === 'hi'
        ? `${summary.fileName} में target set है लेकिन string नहीं है, जो TypeScript को पसंद नहीं आएगा।`
        : `Target in ${summary.fileName} is set but is not a string, which TypeScript will reject.`;
  } else if (summary.hasUnresolved) {
    head =
      language === 'hi'
        ? `${summary.fileName} में target इस file में set नहीं है और एक base config नहीं मिला, इसलिए पता नहीं है कि यह किस target पर compile करता है।`
        : `Target is not set in ${summary.fileName} and a base config could not be found, so I cannot tell what it compiles to.`;
  } else {
    head =
      language === 'hi'
        ? `${summary.fileName} में target set नहीं है, इसलिए TypeScript अपना default इस्तेमाल करेगा, जो module setting पर निर्भर करता है।`
        : `Target is not set in ${summary.fileName}, so TypeScript uses its default, which depends on the module setting.`;
  }
  return language === 'hi'
    ? `${head} साथ में: ${describeStringOption(summary, 'module', 'module', language)}; ${describeStringOption(summary, 'moduleResolution', 'moduleResolution', language)}।`
    : `${head} Also: ${describeStringOption(summary, 'module', 'module', language)}; ${describeStringOption(summary, 'moduleResolution', 'moduleResolution', language)}.`;
}

export type TsconfigFailure = 'noFile' | 'notTsconfig' | 'malformed';

export function formatTsconfigFailure(
  failure: TsconfigFailure,
  language: TsconfigLanguage = 'en',
  detail?: string,
): string {
  if (language === 'hi') {
    switch (failure) {
      case 'noFile':
        return 'कोई tsconfig या jsconfig नहीं मिला। पहले कोई tsconfig.json खोलिए, या workspace में एक रखिए।';
      case 'notTsconfig':
        return `${detail ?? 'यह file'} tsconfig या jsconfig नहीं है और workspace में भी कोई tsconfig नहीं मिला। यह सिर्फ़ tsconfig या jsconfig files को समझाता है।`;
      case 'malformed':
        return `यह config parse नहीं हो रहा, इसलिए उसे समझाया नहीं गया। ${detail ?? ''}`.trim();
    }
  }
  switch (failure) {
    case 'noFile':
      return 'No tsconfig or jsconfig found. Open a tsconfig.json first, or put one in the workspace.';
    case 'notTsconfig':
      return `${detail ?? 'This file'} is not a tsconfig or jsconfig, and no tsconfig was found in the workspace either. This only explains tsconfig and jsconfig files.`;
    case 'malformed':
      return `This config does not parse, so I did not explain it. ${detail ?? ''}`.trim();
  }
}
