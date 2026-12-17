/**
 * Runtime version reader — pure TypeScript, no VS Code
 * dependency. Reads the files a project uses to say which
 * runtime versions it wants: .nvmrc, .node-version,
 * .python-version, .ruby-version, .tool-versions (asdf/mise),
 * and package.json's engines, volta and packageManager fields.
 *
 * Values are spoken as written — "lts/*", "v20", "20.11.0",
 * ">=18 <21" — never resolved, installed or switched, and the
 * versions installed on this machine are never checked (nothing
 * here shells out). When sources disagree about node, every
 * source is named; one is never silently picked. The Python
 * requirement in pyproject.toml belongs to the pyproject reader
 * and Go/Rust versions to the manifest reader, so neither is
 * duplicated here. Malformed lines are warned about by number
 * and never guessed into a version.
 */

import { parseRange, parseVersion, satisfiesRange } from './semverPure';

export type RuntimeLanguage = 'en' | 'hi';

/** Spoken cap for the all-runtimes answer; the rest are counted. */
export const RUNTIME_LIST_CAP = 12;

/** The file names discovery looks for, nearest of each wins. */
export const RUNTIME_FILE_NAMES = [
  '.nvmrc',
  '.node-version',
  '.python-version',
  '.ruby-version',
  '.tool-versions',
  'package.json',
] as const;

export type RuntimeFileName = (typeof RUNTIME_FILE_NAMES)[number];

export function isRuntimeFileName(name: string): name is RuntimeFileName {
  return (RUNTIME_FILE_NAMES as readonly string[]).includes(name);
}

export interface RuntimePin {
  /** Normalized tool: node, python, ruby, or as written. */
  tool: string;
  /** Version values as written; more than one means also listed. */
  values: string[];
  /** Source label spoken aloud, e.g. "src/.nvmrc". */
  source: string;
  /** How the source states it, e.g. "engines.node", "volta". */
  via: string;
  kind: 'pin' | 'range' | 'manager';
  line?: number;
}

export interface RuntimeWarning {
  source: string;
  line?: number;
  kind: 'malformed-line' | 'invalid-json' | 'bad-field' | 'empty-file' | 'duplicate-tool';
  detail?: string;
}

export interface RuntimeReport {
  pins: RuntimePin[];
  warnings: RuntimeWarning[];
  /** Labels of the source files that were found and read. */
  filesFound: string[];
}

export interface RuntimeSourceText {
  name: RuntimeFileName;
  label: string;
  text: string;
}

const VERSION_TOKEN = /^[A-Za-z0-9][A-Za-z0-9._+\/*:@-]*$/;
const TOOL_NAME = /^[a-z][a-z0-9._-]*$/i;

function isVersionToken(token: string): boolean {
  return token.length <= 80 && VERSION_TOKEN.test(token);
}

/** asdf/mise tool names normalized to the runtime they mean. */
function normalizeTool(tool: string): string {
  const lower = tool.toLowerCase();
  if (lower === 'nodejs' || lower === 'node') {
    return 'node';
  }
  return lower;
}

/**
 * A one-version-per-line file (.nvmrc and friends). Blank lines
 * and # comments are skipped, a trailing # comment after the
 * value is allowed, and extra lines are kept as also-listed
 * values (.python-version really can list several). A line that
 * is not a plain version token is malformed, never guessed.
 */
export function parseVersionFile(
  text: string,
  tool: string,
  source: string,
): { pin?: RuntimePin; warnings: RuntimeWarning[] } {
  const warnings: RuntimeWarning[] = [];
  const values: string[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const tokens = trimmed.split(/\s+/);
    const [value, ...rest] = tokens;
    const restIsComment =
      rest.length === 0 || rest[0].startsWith('#');
    if (!isVersionToken(value) || !restIsComment) {
      warnings.push({ source, line: i + 1, kind: 'malformed-line' });
      continue;
    }
    values.push(value);
  }
  if (values.length === 0) {
    if (warnings.length === 0) {
      warnings.push({ source, kind: 'empty-file' });
    }
    return { warnings };
  }
  return {
    pin: { tool, values, source, via: source.split('/').at(-1) ?? source, kind: 'pin' },
    warnings,
  };
}

/**
 * .tool-versions: one tool per line, "tool version [version…]",
 * # comments whole-line or trailing. Multiple versions for one
 * tool are kept in order; a tool listed twice is warned about
 * and both lines are kept, neither silently winning.
 */
export function parseToolVersions(
  text: string,
  source: string,
): { pins: RuntimePin[]; warnings: RuntimeWarning[] } {
  const pins: RuntimePin[] = [];
  const warnings: RuntimeWarning[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const tokens: string[] = [];
    for (const token of trimmed.split(/\s+/)) {
      if (token.startsWith('#')) {
        break;
      }
      tokens.push(token);
    }
    const [tool, ...versions] = tokens;
    if (
      !tool ||
      !TOOL_NAME.test(tool) ||
      versions.length === 0 ||
      !versions.every(isVersionToken)
    ) {
      warnings.push({ source, line: i + 1, kind: 'malformed-line' });
      continue;
    }
    const normalized = normalizeTool(tool);
    if (seen.has(normalized)) {
      warnings.push({
        source,
        line: i + 1,
        kind: 'duplicate-tool',
        detail: tool,
      });
    }
    seen.add(normalized);
    pins.push({
      tool: normalized,
      values: versions,
      source,
      via: '.tool-versions',
      kind: 'pin',
      line: i + 1,
    });
  }
  if (pins.length === 0 && warnings.length === 0) {
    warnings.push({ source, kind: 'empty-file' });
  }
  return { pins, warnings };
}

/**
 * package.json runtime fields only: engines (ranges, as
 * written), volta (exact pins) and packageManager
 * ("pnpm@9.1.0", an optional +hash suffix noted, not spoken in
 * full). Anything of the wrong shape is warned about by field
 * name; invalid JSON is said plainly, never half-read.
 */
export function parsePackageJsonRuntime(
  text: string,
  source: string,
): { pins: RuntimePin[]; warnings: RuntimeWarning[] } {
  const pins: RuntimePin[] = [];
  const warnings: RuntimeWarning[] = [];
  let pkg: unknown;
  try {
    pkg = JSON.parse(text);
  } catch {
    return { pins, warnings: [{ source, kind: 'invalid-json' }] };
  }
  if (typeof pkg !== 'object' || pkg === null || Array.isArray(pkg)) {
    return { pins, warnings: [{ source, kind: 'invalid-json' }] };
  }
  const record = pkg as Record<string, unknown>;

  const readFieldMap = (
    field: 'engines' | 'volta',
    kind: 'range' | 'pin',
  ): void => {
    const value = record[field];
    if (value === undefined) {
      return;
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      warnings.push({ source, kind: 'bad-field', detail: field });
      return;
    }
    for (const [tool, version] of Object.entries(
      value as Record<string, unknown>,
    )) {
      if (typeof version !== 'string' || !version.trim()) {
        warnings.push({
          source,
          kind: 'bad-field',
          detail: `${field}.${tool}`,
        });
        continue;
      }
      pins.push({
        tool: normalizeTool(tool),
        values: [version.trim()],
        source,
        via: `${field}.${tool}`,
        kind,
      });
    }
  };
  readFieldMap('engines', 'range');
  readFieldMap('volta', 'pin');

  const manager = record.packageManager;
  if (manager !== undefined) {
    const match =
      typeof manager === 'string'
        ? /^([a-z][a-z0-9-]*)@([^\s+]+)(\+.+)?$/i.exec(manager.trim())
        : null;
    if (!match || !isVersionToken(match[2])) {
      warnings.push({ source, kind: 'bad-field', detail: 'packageManager' });
    } else {
      pins.push({
        tool: match[1].toLowerCase(),
        values: [match[2]],
        source,
        via: match[3] ? 'packageManager (with a hash)' : 'packageManager',
        kind: 'manager',
      });
    }
  }
  return { pins, warnings };
}

/** Build the report from the nearest file of each kind found. */
export function collectRuntime(sources: RuntimeSourceText[]): RuntimeReport {
  const pins: RuntimePin[] = [];
  const warnings: RuntimeWarning[] = [];
  const versionFileTools: Partial<Record<RuntimeFileName, string>> = {
    '.nvmrc': 'node',
    '.node-version': 'node',
    '.python-version': 'python',
    '.ruby-version': 'ruby',
  };
  for (const { name, label, text } of sources) {
    const tool = versionFileTools[name];
    if (tool) {
      const parsed = parseVersionFile(text, tool, label);
      if (parsed.pin) {
        pins.push(parsed.pin);
      }
      warnings.push(...parsed.warnings);
    } else if (name === '.tool-versions') {
      const parsed = parseToolVersions(text, label);
      pins.push(...parsed.pins);
      warnings.push(...parsed.warnings);
    } else {
      const parsed = parsePackageJsonRuntime(text, label);
      pins.push(...parsed.pins);
      warnings.push(...parsed.warnings);
    }
  }
  return { pins, warnings, filesFound: sources.map((s) => s.label) };
}

// ---------------------------------------------------------- disagreement

export interface RuntimeDisagreement {
  a: RuntimePin;
  b: RuntimePin;
  kind: 'pin-mismatch' | 'range-excludes';
}

/** Numeric parts of an exact-ish pin: "v20.11" -> [20, 11]. */
function numericParts(value: string): number[] | undefined {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(value);
  if (!match) {
    return undefined;
  }
  return match.slice(1).filter((part) => part !== undefined).map(Number);
}

/**
 * Two numeric pins disagree when they differ at a precision
 * both state: 20 against 18 disagrees, 20 against 20.11.0 does
 * not (the shorter is satisfied by the longer), 20.11.0 against
 * 20.11.1 does. An alias like lts/* cannot be compared exactly
 * and is never called a disagreement.
 */
function pinsDisagree(a: string, b: string): boolean {
  const left = numericParts(a);
  const right = numericParts(b);
  if (!left || !right) {
    return false;
  }
  const shared = Math.min(left.length, right.length);
  for (let i = 0; i < shared; i++) {
    if (left[i] !== right[i]) {
      return true;
    }
  }
  return false;
}

function isAlias(value: string): boolean {
  return numericParts(value) === undefined;
}

/**
 * Every proven disagreement about node: exact pins that differ,
 * and a full exact pin outside an engines range (checked with
 * the semver reader's own range logic). Aliases are reported
 * separately as not exactly comparable, never as disagreement.
 */
export function nodeDisagreements(pins: RuntimePin[]): {
  disagreements: RuntimeDisagreement[];
  aliasPins: RuntimePin[];
} {
  const nodePins = pins.filter(
    (pin) => pin.tool === 'node' && pin.kind === 'pin',
  );
  const ranges = pins.filter(
    (pin) => pin.tool === 'node' && pin.kind === 'range',
  );
  const disagreements: RuntimeDisagreement[] = [];
  for (let i = 0; i < nodePins.length; i++) {
    for (let j = i + 1; j < nodePins.length; j++) {
      if (pinsDisagree(nodePins[i].values[0], nodePins[j].values[0])) {
        disagreements.push({
          a: nodePins[i],
          b: nodePins[j],
          kind: 'pin-mismatch',
        });
      }
    }
  }
  for (const pin of nodePins) {
    const version = parseVersion(pin.values[0].replace(/^v/, ''));
    if (!version.ok || numericParts(pin.values[0])?.length !== 3) {
      continue;
    }
    for (const range of ranges) {
      const parsed = parseRange(range.values[0]);
      if (parsed.ok && !satisfiesRange(version.version, parsed.range).satisfies) {
        disagreements.push({ a: pin, b: range, kind: 'range-excludes' });
      }
    }
  }
  const aliasPins =
    nodePins.length + ranges.length > 1
      ? nodePins.filter((pin) => isAlias(pin.values[0]))
      : [];
  return { disagreements, aliasPins };
}

// -------------------------------------------------------------- speaking

function pinSpoken(pin: RuntimePin, language: RuntimeLanguage): string {
  const [first, ...rest] = pin.values;
  const also =
    rest.length > 0
      ? language === 'hi'
        ? `, साथ में ${rest.slice(0, 3).join(', ')}${rest.length > 3 ? ` और ${rest.length - 3} और` : ''} भी लिखा है`
        : `, also lists ${rest.slice(0, 3).join(', ')}${rest.length > 3 ? ` and ${rest.length - 3} more` : ''}`
      : '';
  if (pin.kind === 'manager') {
    return language === 'hi'
      ? `package manager ${pin.tool} ${first} (${pin.source} के ${pin.via} में)`
      : `package manager ${pin.tool} ${first} (${pin.via} in ${pin.source})`;
  }
  if (pin.via.startsWith('engines.') || pin.via.startsWith('volta.')) {
    return language === 'hi'
      ? `${pin.tool} ${first} (${pin.source} के ${pin.via} में${also})`
      : `${pin.tool} ${first} (${pin.via} in ${pin.source}${also})`;
  }
  return language === 'hi'
    ? `${pin.tool} ${first} (${pin.source} में${also})`
    : `${pin.tool} ${first} (in ${pin.source}${also})`;
}

function warningSpoken(
  warning: RuntimeWarning,
  language: RuntimeLanguage,
): string {
  const { source, line, kind, detail } = warning;
  if (language === 'hi') {
    switch (kind) {
      case 'malformed-line':
        return `चेतावनी: ${source} की लाइन ${line} पढ़ी नहीं जा सकी और इस्तेमाल नहीं हुई।`;
      case 'invalid-json':
        return `चेतावनी: ${source} सही JSON नहीं है, इसलिए उसके runtime fields नहीं पढ़े गए।`;
      case 'bad-field':
        return `चेतावनी: ${source} का ${detail} field सही रूप में नहीं है और इस्तेमाल नहीं हुआ।`;
      case 'empty-file':
        return `चेतावनी: ${source} खाली है, उसमें कोई version नहीं लिखा।`;
      case 'duplicate-tool':
        return `चेतावनी: ${source} में ${detail} दो बार लिखा है (लाइन ${line}); दोनों बताए गए हैं।`;
    }
  }
  switch (kind) {
    case 'malformed-line':
      return `Warning: line ${line} in ${source} could not be read and was not used.`;
    case 'invalid-json':
      return `Warning: ${source} is not valid JSON, so its runtime fields were not read.`;
    case 'bad-field':
      return `Warning: the ${detail} field in ${source} is not in a usable form and was not used.`;
    case 'empty-file':
      return `Warning: ${source} is empty; it states no version.`;
    case 'duplicate-tool':
      return `Warning: ${detail} is listed twice in ${source} (line ${line}); both are reported.`;
  }
}

function warningsSpoken(
  report: RuntimeReport,
  language: RuntimeLanguage,
): string {
  if (report.warnings.length === 0) {
    return '';
  }
  const shown = report.warnings.slice(0, 4);
  const more =
    report.warnings.length > shown.length
      ? language === 'hi'
        ? ` और ${report.warnings.length - shown.length} और चेतावनियाँ।`
        : ` And ${report.warnings.length - shown.length} more warnings.`
      : '';
  return ` ${shown.map((w) => warningSpoken(w, language)).join(' ')}${more}`;
}

function readOnlyNote(language: RuntimeLanguage): string {
  return language === 'hi'
    ? 'ये वो versions हैं जो project माँगता है; इस machine पर क्या installed है, वह check नहीं किया गया, और कुछ install या switch नहीं किया गया।'
    : 'These are the versions the project asks for; what is installed on this machine was not checked, and nothing was installed or switched.';
}

function disagreementSpoken(
  report: RuntimeReport,
  language: RuntimeLanguage,
): string {
  const { disagreements, aliasPins } = nodeDisagreements(report.pins);
  const parts: string[] = [];
  for (const { a, b, kind } of disagreements) {
    if (kind === 'pin-mismatch') {
      parts.push(
        language === 'hi'
          ? `sources आपस में सहमत नहीं हैं: ${pinSpoken(a, language)} और ${pinSpoken(b, language)} अलग-अलग node versions कहते हैं; कोई एक चुपचाप नहीं चुना गया।`
          : `The sources disagree: ${pinSpoken(a, language)} and ${pinSpoken(b, language)} name different node versions; neither was silently picked.`,
      );
    } else {
      parts.push(
        language === 'hi'
          ? `sources आपस में सहमत नहीं हैं: ${pinSpoken(a, language)} उस range के बाहर है जो ${pinSpoken(b, language)} कहता है; कोई एक चुपचाप नहीं चुना गया।`
          : `The sources disagree: ${pinSpoken(a, language)} falls outside the range in ${pinSpoken(b, language)}; neither was silently picked.`,
      );
    }
  }
  for (const alias of aliasPins) {
    parts.push(
      language === 'hi'
        ? `${pinSpoken(alias, language)} एक alias है, इसलिए बाकी sources से उसका ठीक-ठीक मिलान नहीं किया जा सकता।`
        : `${pinSpoken(alias, language)} is an alias, so it cannot be checked exactly against the other sources.`,
    );
  }
  return parts.length > 0 ? ` ${parts.join(' ')}` : '';
}

/** "What node version does this project need", every source. */
export function formatNodeVersion(
  report: RuntimeReport,
  language: RuntimeLanguage = 'en',
): string {
  const relevant = report.pins.filter(
    (pin) => pin.tool === 'node' || pin.kind === 'manager',
  );
  if (relevant.length === 0) {
    const found =
      report.filesFound.length > 0
        ? report.filesFound.join(', ')
        : RUNTIME_FILE_NAMES.join(', ');
    return (
      (language === 'hi'
        ? `इस project में node का कोई version नहीं मिला: ${found} में node के बारे में कुछ नहीं लिखा। ${readOnlyNote(language)}`
        : `No node version is stated for this project: nothing in ${found} speaks about node. ${readOnlyNote(language)}`) +
      warningsSpoken(report, language)
    );
  }
  const listed = relevant.map((pin) => pinSpoken(pin, language)).join('; ');
  const head =
    language === 'hi'
      ? `इस project को node चाहिए, जैसा लिखा है: ${listed}।`
      : `This project asks for node, as written: ${listed}.`;
  return `${head}${disagreementSpoken(report, language)} ${readOnlyNote(language)}${warningsSpoken(report, language)}`;
}

/** "What python version is pinned" — version files only. */
export function formatPinnedPythonVersion(
  report: RuntimeReport,
  language: RuntimeLanguage = 'en',
): string {
  const relevant = report.pins.filter((pin) => pin.tool === 'python');
  const pyprojectNote =
    language === 'hi'
      ? 'pyproject.toml में लिखा Python requirement यहाँ नहीं पढ़ा गया; उसके लिए "what python version does this need" कहिए।'
      : 'A Python requirement in pyproject.toml is not read here; say "what python version does this need" for that.';
  if (relevant.length === 0) {
    return (
      (language === 'hi'
        ? `Python का कोई version pin नहीं मिला: .python-version और .tool-versions में python नहीं लिखा। ${pyprojectNote} ${readOnlyNote(language)}`
        : `No pinned Python version was found: .python-version and .tool-versions do not name python. ${pyprojectNote} ${readOnlyNote(language)}`) +
      warningsSpoken(report, language)
    );
  }
  const listed = relevant.map((pin) => pinSpoken(pin, language)).join('; ');
  const head =
    language === 'hi'
      ? `Python का pin किया version, जैसा लिखा है: ${listed}।`
      : `The pinned Python version, as written: ${listed}.`;
  return `${head} ${pyprojectNote} ${readOnlyNote(language)}${warningsSpoken(report, language)}`;
}

const TOOL_ORDER = ['node', 'python', 'ruby'];

/** "What runtime versions does this project need", all of them. */
export function formatRuntimeVersions(
  report: RuntimeReport,
  language: RuntimeLanguage = 'en',
): string {
  if (report.pins.length === 0) {
    const found =
      report.filesFound.length > 0
        ? report.filesFound.join(', ')
        : RUNTIME_FILE_NAMES.join(', ');
    return (
      (language === 'hi'
        ? `इस project में कोई runtime version नहीं मिला: ${found} में कोई runtime नहीं लिखा। ${readOnlyNote(language)}`
        : `No runtime versions are stated for this project: nothing in ${found} names a runtime. ${readOnlyNote(language)}`) +
      warningsSpoken(report, language)
    );
  }
  const ordered = [...report.pins].sort((a, b) => {
    const rank = (pin: RuntimePin): number => {
      const index = TOOL_ORDER.indexOf(pin.tool);
      return index === -1 ? TOOL_ORDER.length : index;
    };
    return rank(a) - rank(b) || a.tool.localeCompare(b.tool);
  });
  const shown = ordered.slice(0, RUNTIME_LIST_CAP);
  const listed = shown.map((pin) => pinSpoken(pin, language)).join('; ');
  const more =
    ordered.length > shown.length
      ? language === 'hi'
        ? `; और ${ordered.length - shown.length} और`
        : `; and ${ordered.length - shown.length} more`
      : '';
  const head =
    language === 'hi'
      ? `इस project को ये runtime versions चाहिए, जैसा लिखा है: ${listed}${more}।`
      : `This project asks for these runtime versions, as written: ${listed}${more}.`;
  return `${head}${disagreementSpoken(report, language)} ${readOnlyNote(language)}${warningsSpoken(report, language)}`;
}

export function formatRuntimeNoSources(
  openName: string | undefined,
  language: RuntimeLanguage = 'en',
): string {
  const searched = RUNTIME_FILE_NAMES.join(', ');
  if (language === 'hi') {
    return openName
      ? `${openName} के पास या project folder में कोई runtime version file नहीं मिली; ${searched} खोजे गए। कुछ install या switch नहीं किया गया।`
      : `कोई runtime version file नहीं मिली; ${searched} खोजे गए। कुछ install या switch नहीं किया गया।`;
  }
  return openName
    ? `No runtime version files found beside ${openName} or up to the workspace root; I looked for ${searched}. Nothing was installed or switched.`
    : `No runtime version files found; I looked for ${searched}. Nothing was installed or switched.`;
}

export function formatRuntimeTooLarge(
  label: string,
  language: RuntimeLanguage = 'en',
): string {
  return language === 'hi'
    ? `${label} एक megabyte से बड़ी है, इसलिए आधी पढ़ने के बजाय उसे पढ़ने से मना कर दिया गया; कोई version नहीं बताया गया।`
    : `${label} is over one megabyte, so it was refused rather than half-read; no version was reported from it.`;
}
