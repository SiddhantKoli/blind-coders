/**
 * Safe env/config reader — pure TypeScript, no VS Code dependency.
 *
 * HARD RULE: a value from a .env file must never be spoken, logged
 * or stored. This module enforces that by construction: the parser
 * reads each line, keeps ONLY the key name, its line number and
 * whether the value is empty, and discards the value immediately.
 * No type here has a field a value could hide in, and every spoken
 * string is built from key names, counts and line numbers alone.
 * The unit tests feed fake secrets through every formatter and
 * assert they never appear in the output.
 *
 * Malformed lines are reported by line number only — their content
 * is never quoted, because a malformed line may BE a leaked secret
 * (a bare token pasted without a key). Multiline quoted values are
 * consumed as value continuation, so a secret spanning lines can
 * never be misread as extra keys.
 */

export type EnvLanguage = 'en' | 'hi';

export interface EnvEntry {
  /** Key name exactly as written in the file. Never the value. */
  key: string;
  /** 1-based line number. */
  line: number;
  /** True when the value is absent, blank, or empty quotes. */
  empty: boolean;
}

export interface ParsedEnv {
  entries: EnvEntry[];
  /** 1-based line numbers that are not blank, comment or KEY=… */
  malformedLines: number[];
}

/** Distinct keys named aloud before the rest are only counted. */
export const ENV_KEY_LIST_CAP = 20;
/** Empty/missing keys named aloud per section. */
export const ENV_SECTION_CAP = 10;
/** Env filenames named aloud before the rest are only counted. */
export const ENV_FILE_LIST_CAP = 15;

const EXCLUDED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  'vendor',
  '.next',
  'coverage',
]);

function baseName(pathOrName: string): string {
  return pathOrName.split(/[\\/]/).pop() ?? pathOrName;
}

/** True for `.env` and `.env.<anything>` (`.env.local`, `.env.example`). */
export function isEnvFileName(pathOrName: string): boolean {
  const name = baseName(pathOrName).toLowerCase();
  return name === '.env' || (name.startsWith('.env.') && name.length > 5);
}

/** True for the template siblings a real .env is compared against. */
export function isExampleEnvFileName(pathOrName: string): boolean {
  const name = baseName(pathOrName).toLowerCase();
  return (
    name === '.env.example' ||
    name === '.env.sample' ||
    name === '.env.template'
  );
}

/**
 * Workspace-relative paths that are env files, sorted, deduplicated,
 * with dependency/generated folders excluded. Names only — this
 * never opens a file.
 */
export function filterEnvFilePaths(paths: string[]): string[] {
  const kept = new Set<string>();
  for (const path of paths) {
    const normalized = path.replace(/\\/g, '/').replace(/^\.\//, '');
    const segments = normalized.split('/');
    if (segments.some((segment) => EXCLUDED_DIRS.has(segment))) {
      continue;
    }
    if (isEnvFileName(normalized)) {
      kept.add(normalized);
    }
  }
  return [...kept].sort((a, b) => a.localeCompare(b));
}

const KEY_LINE =
  /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*(?:=(.*))?$/;

/**
 * Is the part after `=` empty? `KEY=`, `KEY=   `, `KEY=""`,
 * `KEY=''` and `KEY= # comment` are empty; `KEY=#abc` is not (no
 * space, so the hash is part of the value in dotenv). Only the
 * boolean survives — the value itself is never returned.
 */
function valueIsEmpty(rawValue: string | undefined): boolean {
  if (rawValue === undefined) {
    return true; // bare `KEY` with no `=`
  }
  const trimmed = rawValue.trim();
  if (trimmed === '') {
    return true;
  }
  if (/^\s/.test(rawValue) && trimmed.startsWith('#')) {
    return true;
  }
  const quote = trimmed[0];
  if (quote === '"' || quote === "'") {
    const close = trimmed.indexOf(quote, 1);
    if (close === -1) {
      return false; // multiline value; content continues below
    }
    return trimmed.slice(1, close) === '';
  }
  return false;
}

/**
 * The quote character a value opens without closing on this line,
 * or undefined. Continuation lines of a multiline quoted value are
 * value, not keys, and must never be parsed (or quoted) as either.
 */
function unclosedQuote(rawValue: string | undefined): string | undefined {
  if (rawValue === undefined) {
    return undefined;
  }
  const trimmed = rawValue.trim();
  const quote = trimmed[0];
  if (quote !== '"' && quote !== "'") {
    return undefined;
  }
  // An escaped quote inside double quotes does not close the value.
  const body =
    quote === '"' ? trimmed.slice(1).replace(/\\"/g, '') : trimmed.slice(1);
  return body.includes(quote) ? undefined : quote;
}

export function parseEnvKeys(text: string): ParsedEnv {
  const entries: EnvEntry[] = [];
  const malformedLines: number[] = [];
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  let continuationQuote: string | undefined;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (continuationQuote !== undefined) {
      const body =
        continuationQuote === '"' ? line.replace(/\\"/g, '') : line;
      if (body.includes(continuationQuote)) {
        continuationQuote = undefined;
      }
      continue;
    }
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    const match = KEY_LINE.exec(trimmed);
    if (!match) {
      malformedLines.push(index + 1);
      continue;
    }
    entries.push({
      key: match[1],
      line: index + 1,
      empty: valueIsEmpty(match[2]),
    });
    continuationQuote = unclosedQuote(match[2]);
  }
  return { entries, malformedLines };
}

interface GroupedKey {
  key: string;
  lines: number[];
  /** Empty state of the LAST occurrence. */
  empty: boolean;
  /** True when any occurrence is empty. */
  anyEmpty: boolean;
}

function groupEntries(entries: EnvEntry[]): GroupedKey[] {
  const groups: GroupedKey[] = [];
  const byKey = new Map<string, GroupedKey>();
  for (const entry of entries) {
    let group = byKey.get(entry.key);
    if (!group) {
      group = { key: entry.key, lines: [], empty: entry.empty, anyEmpty: false };
      byKey.set(entry.key, group);
      groups.push(group);
    }
    group.lines.push(entry.line);
    group.empty = entry.empty;
    group.anyEmpty = group.anyEmpty || entry.empty;
  }
  return groups;
}

function joinCapped(
  names: string[],
  cap: number,
  language: EnvLanguage,
): string {
  const shown = names.slice(0, cap);
  const rest = names.length - shown.length;
  let joined = shown.join(', ');
  if (rest > 0) {
    joined +=
      language === 'hi'
        ? `, और ${rest} और`
        : `, and ${rest} more`;
  }
  return joined;
}

function lineList(lines: number[], language: EnvLanguage): string {
  const shown = lines.slice(0, ENV_SECTION_CAP);
  const rest = lines.length - shown.length;
  let joined = shown.join(', ');
  if (rest > 0) {
    joined += language === 'hi' ? `, और ${rest} और` : `, and ${rest} more`;
  }
  return joined;
}

function malformedNote(
  malformedLines: number[],
  language: EnvLanguage,
): string {
  if (malformedLines.length === 0) {
    return '';
  }
  const lines = lineList(malformedLines, language);
  return language === 'hi'
    ? ` ${malformedLines.length} लाइन समझ नहीं आई, लाइन ${lines} पर; उन लाइनों को मैं बोलकर नहीं सुनाऊँगा, उनमें secret हो सकता है।`
    : ` ${malformedLines.length} malformed ${malformedLines.length === 1 ? 'line' : 'lines'}, on ${malformedLines.length === 1 ? 'line' : 'lines'} ${lines}; I won't read those lines aloud, in case one is a leaked secret.`;
}

/**
 * "What variables are in this env file" — key names only, duplicates
 * grouped with their lines, empty-value keys named, malformed lines
 * counted by number. Values are never included (see header).
 */
export function formatEnvKeyList(
  text: string,
  fileName: string,
  language: EnvLanguage = 'en',
): string {
  const { entries, malformedLines } = parseEnvKeys(text);
  const groups = groupEntries(entries);
  if (groups.length === 0) {
    const base =
      language === 'hi'
        ? `${fileName} में कोई variable नहीं है।`
        : `${fileName} has no variables.`;
    return base + malformedNote(malformedLines, language);
  }
  const named = groups.slice(0, ENV_KEY_LIST_CAP).map((group) => {
    if (group.lines.length === 1) {
      return group.key;
    }
    return language === 'hi'
      ? `${group.key} (${group.lines.length} बार, लाइन ${lineList(group.lines, language)})`
      : `${group.key} (${group.lines.length} times, lines ${lineList(group.lines, language)})`;
  });
  const rest = groups.length - named.length;
  const keyList =
    named.join(', ') +
    (rest > 0
      ? language === 'hi'
        ? `, और ${rest} और keys`
        : `, and ${rest} more keys`
      : '');
  const emptyKeys = groups.filter((group) => group.empty).map((g) => g.key);
  const emptyNote =
    emptyKeys.length === 0
      ? ''
      : language === 'hi'
        ? ` खाली value वाली keys: ${joinCapped(emptyKeys, ENV_SECTION_CAP, language)}।`
        : ` Empty value: ${joinCapped(emptyKeys, ENV_SECTION_CAP, language)}.`;
  const header =
    language === 'hi'
      ? `${fileName} में ${entries.length} variables हैं, ${groups.length} अलग-अलग। सिर्फ़ key के नाम; values कभी बोलकर नहीं सुनाई जातीं। Keys: ${keyList}।`
      : `${fileName} has ${entries.length} ${entries.length === 1 ? 'variable' : 'variables'}, ${groups.length} distinct. Key names only; values are never read aloud. Keys: ${keyList}.`;
  return header + emptyNote + malformedNote(malformedLines, language);
}

/**
 * A spoken key ("database url", "database underscore url",
 * "database_url") as candidate key names, most likely first.
 */
export function spokenEnvKeyCandidates(spoken: string): string[] {
  const normalized = spoken
    .trim()
    .toLowerCase()
    .replace(/\bunderscore\b/g, '_')
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase();
  if (!normalized) {
    return [];
  }
  const candidates = [normalized];
  const joined = normalized.replace(/_/g, '');
  if (joined !== normalized) {
    candidates.push(joined);
  }
  return candidates;
}

/**
 * "Is DATABASE_URL set in this env" — yes/no plus empty or not, with
 * line numbers. Never the value, never its length.
 */
export function formatEnvKeyCheck(
  text: string,
  fileName: string,
  spokenKey: string,
  language: EnvLanguage = 'en',
): string {
  const candidates = spokenEnvKeyCandidates(spokenKey);
  const displayKey = candidates[0] ?? spokenKey.trim().toUpperCase();
  const { entries } = parseEnvKeys(text);
  let matches: EnvEntry[] = [];
  for (const candidate of candidates) {
    matches = entries.filter(
      (entry) => entry.key.toUpperCase() === candidate,
    );
    if (matches.length > 0) {
      break;
    }
  }
  if (matches.length === 0) {
    // A near miss by first token ("database" → DATABASE_HOST) is a
    // key name, so naming it is safe and saves a guessing game.
    const firstToken = displayKey.split('_')[0];
    const similar = [
      ...new Set(
        entries
          .map((entry) => entry.key)
          .filter(
            (key) =>
              firstToken.length > 2 &&
              key.toUpperCase().startsWith(`${firstToken}_`),
          ),
      ),
    ].slice(0, 3);
    const hint =
      similar.length === 0
        ? ''
        : language === 'hi'
          ? ` क्या आपका मतलब ${similar.join(', ')} था?`
          : ` Did you mean ${similar.join(', ')}?`;
    return (
      (language === 'hi'
        ? `नहीं। ${displayKey} ${fileName} में set नहीं है।`
        : `No. ${displayKey} is not set in ${fileName}.`) + hint
    );
  }
  const key = matches[0].key;
  const last = matches[matches.length - 1];
  const state =
    language === 'hi'
      ? last.empty
        ? 'लेकिन उसकी value खाली है'
        : 'और उसकी value भरी हुई है'
      : last.empty
        ? 'but its value is empty'
        : 'and it has a value';
  if (matches.length === 1) {
    return language === 'hi'
      ? `हाँ। ${key} ${fileName} में set है, लाइन ${last.line} पर, ${state}।`
      : `Yes. ${key} is set in ${fileName}, on line ${last.line}, ${state}.`;
  }
  const lines = lineList(
    matches.map((match) => match.line),
    language,
  );
  const lastState =
    language === 'hi'
      ? last.empty
        ? 'उसकी value खाली है'
        : 'उसकी value भरी हुई है'
      : last.empty
        ? 'has an empty value'
        : 'has a value';
  return language === 'hi'
    ? `हाँ। ${key} ${fileName} में ${matches.length} बार set है, लाइन ${lines} पर। आख़िरी वाला, लाइन ${last.line} पर, ${lastState}।`
    : `Yes. ${key} is set ${matches.length} times in ${fileName}, on lines ${lines}. The last one, on line ${last.line}, ${lastState}.`;
}

/**
 * Compare a real env file with its example template: keys missing
 * on each side, plus keys present in both but empty in the real
 * file. Names only, capped per section.
 */
export function formatEnvCompare(
  envText: string,
  envName: string,
  exampleText: string,
  exampleName: string,
  language: EnvLanguage = 'en',
): string {
  const envGroups = groupEntries(parseEnvKeys(envText).entries);
  const exampleGroups = groupEntries(parseEnvKeys(exampleText).entries);
  const envKeys = new Map(envGroups.map((g) => [g.key.toUpperCase(), g]));
  const exampleKeys = new Map(
    exampleGroups.map((g) => [g.key.toUpperCase(), g]),
  );
  const missingFromEnv = exampleGroups
    .filter((g) => !envKeys.has(g.key.toUpperCase()))
    .map((g) => g.key);
  const missingFromExample = envGroups
    .filter((g) => !exampleKeys.has(g.key.toUpperCase()))
    .map((g) => g.key);
  const emptyInEnv = envGroups
    .filter((g) => g.empty && exampleKeys.has(g.key.toUpperCase()))
    .map((g) => g.key);

  const parts: string[] = [];
  if (missingFromEnv.length === 0 && missingFromExample.length === 0) {
    parts.push(
      language === 'hi'
        ? `${envName} और ${exampleName} में एक जैसे ${envGroups.length} keys हैं।`
        : `${envName} and ${exampleName} have the same ${envGroups.length} keys.`,
    );
  } else {
    parts.push(
      language === 'hi'
        ? `${envName} को ${exampleName} से compare किया।`
        : `Comparing ${envName} with ${exampleName}.`,
    );
    if (missingFromEnv.length > 0) {
      parts.push(
        language === 'hi'
          ? `${envName} में missing: ${joinCapped(missingFromEnv, ENV_SECTION_CAP, language)}।`
          : `Missing from ${envName}: ${joinCapped(missingFromEnv, ENV_SECTION_CAP, language)}.`,
      );
    }
    if (missingFromExample.length > 0) {
      parts.push(
        language === 'hi'
          ? `${exampleName} में missing: ${joinCapped(missingFromExample, ENV_SECTION_CAP, language)}।`
          : `Missing from ${exampleName}: ${joinCapped(missingFromExample, ENV_SECTION_CAP, language)}.`,
      );
    }
  }
  if (emptyInEnv.length > 0) {
    parts.push(
      language === 'hi'
        ? `दोनों में हैं लेकिन ${envName} में खाली: ${joinCapped(emptyInEnv, ENV_SECTION_CAP, language)}।`
        : `Present in both but empty in ${envName}: ${joinCapped(emptyInEnv, ENV_SECTION_CAP, language)}.`,
    );
  }
  return parts.join(' ');
}

/** "What env files are in this project" — filenames only, capped. */
export function formatEnvFileList(
  relativePaths: string[],
  language: EnvLanguage = 'en',
  scanCapped = false,
): string {
  const files = filterEnvFilePaths(relativePaths);
  if (files.length === 0) {
    return language === 'hi'
      ? 'इस project में कोई env file नहीं मिली।'
      : 'No env files found in this project.';
  }
  const count = scanCapped
    ? language === 'hi'
      ? `कम से कम ${files.length}`
      : `at least ${files.length}`
    : `${files.length}`;
  const list = joinCapped(files, ENV_FILE_LIST_CAP, language);
  return language === 'hi'
    ? `इस project में ${count} env files हैं: ${list}। सिर्फ़ नाम; values कभी बोलकर नहीं सुनाई जातीं।`
    : `${count} env ${files.length === 1 && !scanCapped ? 'file' : 'files'} in this project: ${list}. Names only; values are never read aloud.`;
}

export function formatEnvNoEditor(language: EnvLanguage = 'en'): string {
  return language === 'hi'
    ? 'कोई फाइल खुली नहीं है। पहले एक .env फाइल खोलिए, फिर पूछिए।'
    : 'No file is open. Open a .env file first, then ask again.';
}

/** Non-env refusal, naming the file that is actually open. */
export function formatNotEnvFile(
  fileName: string,
  language: EnvLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} env फाइल नहीं है, इसलिए मैं उसे env variables की तरह नहीं पढूँगा। एक .env या .env.local जैसी फाइल खोलिए।`
    : `${fileName} is not an env file, so I won't read it as env variables. Open a .env or .env.local style file and ask again.`;
}

export function formatNoEnvExample(
  envName: string,
  language: EnvLanguage = 'en',
): string {
  return language === 'hi'
    ? `${envName} मिला, लेकिन उसके पास या खुली हुई कोई .env.example फाइल नहीं है, इसलिए compare करने को कुछ नहीं है।`
    : `I found ${envName}, but there is no .env.example beside it or open, so there is nothing to compare it with.`;
}

/** The refusal for any ask that wants a value read aloud. */
export function formatEnvValuesRefused(
  language: EnvLanguage = 'en',
): string {
  return language === 'hi'
    ? 'मैं env values कभी बोलकर नहीं सुनाता, ताकि secrets secret रहें। मैं key के नाम बता सकता हूँ, या यह बता सकता हूँ कि कोई key set है या नहीं और खाली है या नहीं।'
    : 'I never read env values aloud, so secrets stay secret. I can list the key names, or tell you whether a key is set and whether it is empty.';
}
