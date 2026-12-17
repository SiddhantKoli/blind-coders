/**
 * Environment-variable usage reader — pure TypeScript, no
 * VS Code dependency.
 *
 * The safe env reader (envPure.ts) answers what key names
 * sit inside a `.env` file. This answers the other half:
 * which environment variables the CODE actually reads —
 * `process.env.NAME`, `import.meta.env.NAME`,
 * `Deno.env.get('NAME')`, `os.environ['NAME']` /
 * `os.getenv('NAME')`, `getenv("NAME")`, `env::var("NAME")`,
 * `System.getenv("NAME")` and their close cousins — and,
 * against the key names documented in a `.env.example` /
 * `.env.sample`, which used names are undocumented and
 * which documented names nothing reads.
 *
 * HARD RULE: names only. A value is never read, stored or
 * spoken — there is no field here a value could hide in.
 * A fallback/default in code (`process.env.PORT || '3000'`,
 * `os.getenv('KEY', 'secret')`) is recorded as a boolean,
 * has-fallback yes/no; the default text itself is never
 * captured, whatever it looks like. The example file is
 * parsed for key names only (envPure's parser discards
 * values while parsing), and a real `.env` file is never
 * scanned as code: env-file paths are refused by name
 * before their text is looked at.
 *
 * It is a heuristic reading of the text, not a parser:
 * full-line comments are blanked and string contents are
 * blanked for the dotted forms, so a mention in a comment
 * or a string counts for nothing, but a dynamically built
 * name (`process.env[someVar]`) cannot be named and is
 * honestly not counted.
 */

import { isEnvFileName, parseEnvKeys } from './envPure';
import { redactSecrets } from './redact';

export type EnvUsageLanguage = 'en' | 'hi';

export interface EnvUsageEntry {
  /** Variable name exactly as written in code. Never a value. */
  name: string;
  /** How many references were found. */
  count: number;
  /** Files referencing it, capped; fileCount is the true total. */
  files: string[];
  fileCount: number;
  /** True when any reference carries a fallback/default. */
  hasFallback: boolean;
  /** References carrying a fallback/default. */
  fallbackCount: number;
}

export interface EnvUsageScan {
  entries: EnvUsageEntry[];
  /** Total references across all names. */
  totalReferences: number;
  filesScanned: number;
  /** Candidate files refused by name/size/binary checks. */
  filesSkipped: number;
  /** A cap bit: the answer is partial and must say so. */
  truncated: boolean;
}

export interface EnvUsageFile {
  path: string;
  text: string;
}

/** Names spoken in one answer; the rest are counted. */
export const ENV_USAGE_NAME_CAP = 20;
/** Files named per variable; the rest are counted. */
export const ENV_USAGE_FILE_CAP = 3;
/** Files scanned per workspace scan. */
export const ENV_USAGE_MAX_FILES = 200;
/** Characters scanned per file; past this the scan is partial. */
export const ENV_USAGE_MAX_FILE_CHARS = 100_000;

const EXCLUDED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  'build',
  'vendor',
  '.next',
  'coverage',
]);

/**
 * May this path be scanned as code at all? Env files (real
 * or example) are never code here, and dependency/generated
 * folders are refused by name before any text is read. The
 * handler adds the shared secret/binary path guard on top.
 */
export function isEnvUsageScannablePath(path: string): boolean {
  const normalized = path.replace(/\\/g, '/');
  if (isEnvFileName(normalized)) {
    return false;
  }
  return !normalized
    .split('/')
    .some((segment) => EXCLUDED_DIRS.has(segment));
}

const NAME = '[A-Za-z_][A-Za-z0-9_]*';

interface RawMatch {
  name: string;
  index: number;
  hasFallback: boolean;
}

/**
 * Fallback after a reference: `|| …`, `?? …`, Python `or …`,
 * or Rust `.unwrap_or(…)` / `.unwrap_or_else(…)`, within the
 * same statement. Only the operator's presence is kept; the
 * default expression is never captured.
 */
function fallbackAfter(text: string, end: number): boolean {
  const rest = text.slice(end, end + 160);
  const statement = rest.split(/[;\n]/, 1)[0];
  return (
    /^\s*(?:\)\s*)?(?:\|\||\?\?)/.test(statement) ||
    /^\s*(?:\)\s*)?or\b/.test(statement) ||
    /^\s*\.\s*unwrap_or(?:_else)?\s*\(/.test(statement)
  );
}

/**
 * Quoted-name call/bracket forms, read from the original
 * text (the name itself lives in quotes). A comma after the
 * quoted name is a default argument: fallback yes, value
 * never captured.
 */
const QUOTED_PATTERNS: RegExp[] = [
  // process.env['NAME'] / import.meta.env["NAME"] / Bun.env['NAME']
  new RegExp(
    `(?<![\\w$.])(?:process|Bun)\\.env\\s*\\[\\s*(['"\`])(${NAME})\\1\\s*\\]`,
    'g',
  ),
  new RegExp(
    `(?<![\\w$.])import\\.meta\\.env\\s*\\[\\s*(['"\`])(${NAME})\\1\\s*\\]`,
    'g',
  ),
  // Deno.env.get('NAME')
  new RegExp(
    `(?<![\\w$.])Deno\\.env\\.get\\s*\\(\\s*(['"\`])(${NAME})\\1\\s*\\)`,
    'g',
  ),
  // os.environ['NAME'] / environ['NAME'] (from os import environ)
  new RegExp(
    `(?<![\\w$.])(?:os\\.)?environ\\s*\\[\\s*(['"])(${NAME})\\1\\s*\\]`,
    'g',
  ),
  // os.environ.get('NAME', default) / os.getenv('NAME', default)
  // / environ.get('NAME', default)
  new RegExp(
    `(?<![\\w$.])(?:os\\.(?:environ\\.get|getenv)|environ\\.get)` +
      `\\s*\\(\\s*(['"])(${NAME})\\1\\s*(,|\\))`,
    'g',
  ),
  // Ruby ENV['NAME'] / ENV.fetch('NAME', default)
  new RegExp(`(?<![\\w$.])ENV\\s*\\[\\s*(['"])(${NAME})\\1\\s*\\]`, 'g'),
  new RegExp(
    `(?<![\\w$.])ENV\\.fetch\\s*\\(\\s*(['"])(${NAME})\\1\\s*(,|\\))`,
    'g',
  ),
  // PHP $_ENV['NAME'] / $_SERVER['NAME'] is not env-only; $_ENV is.
  new RegExp(`\\$_ENV\\s*\\[\\s*(['"])(${NAME})\\1\\s*\\]`, 'g'),
  // System.getenv("NAME") (Java), os.Getenv / os.LookupEnv (Go),
  // Environment.GetEnvironmentVariable("NAME") (C#)
  new RegExp(
    `(?<![\\w$.])(?:System\\.getenv|os\\.Getenv|os\\.LookupEnv|` +
      `Environment\\.GetEnvironmentVariable)\\s*\\(\\s*"(${NAME})"\\s*\\)`,
    'g',
  ),
  // env::var("NAME") / std::env::var_os("NAME") (Rust)
  new RegExp(
    `(?<![\\w:])(?:std::)?env::var(?:_os)?\\s*\\(\\s*"(${NAME})"\\s*\\)`,
    'g',
  ),
  // Bare getenv('NAME') / getenv("NAME") (C, PHP, Python import).
  // The lookbehind keeps os.getenv / System.getenv single-counted.
  new RegExp(
    `(?<![\\w$.])getenv\\s*\\(\\s*(['"])(${NAME})\\1\\s*(,|\\))`,
    'g',
  ),
];

/** Dotted forms, read from string-blanked text (see header). */
const DOTTED_PATTERNS: RegExp[] = [
  new RegExp(`(?<![\\w$.])(?:process|Bun)\\.env\\.(${NAME})`, 'g'),
  new RegExp(`(?<![\\w$.])import\\.meta\\.env\\.(${NAME})`, 'g'),
];

/** `const { A, B = 'x', C: alias } = process.env` destructuring. */
const DESTRUCTURE = new RegExp(
  `\\{([^{}]*)\\}\\s*=\\s*(?:process\\.env|import\\.meta\\.env|Bun\\.env)\\b`,
  'g',
);

/**
 * Blank full-line comments and string contents, preserving
 * length and newlines, so dotted forms inside them match
 * nothing. Quotes themselves stay, so statement shapes hold.
 */
function blankCommentLines(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const trimmed = line.trimStart();
      if (
        trimmed.startsWith('//') ||
        trimmed.startsWith('#') ||
        trimmed.startsWith('*') ||
        trimmed.startsWith('/*')
      ) {
        return ' '.repeat(line.length);
      }
      return line;
    })
    .join('\n');
}

function blankCommentsAndStrings(text: string): string {
  return blankCommentLines(text)
    .replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g, (s) =>
      s.length <= 2 ? s : s[0] + ' '.repeat(s.length - 2) + s[s.length - 1],
    );
}

function collectMatches(rawText: string): RawMatch[] {
  // Full-line comments are blanked for every form, so a
  // commented-out reference counts for nothing; quoted
  // names still read from the (comment-blanked) original.
  const text = blankCommentLines(rawText);
  const matches: RawMatch[] = [];
  for (const pattern of QUOTED_PATTERNS) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      // The name is the NAME-shaped group; a trailing comma
      // group, when the pattern has one, is the default arg.
      const groups = match.slice(1).filter((g) => g !== undefined);
      const name = groups.find((g) => new RegExp(`^${NAME}$`).test(g));
      if (!name) {
        continue;
      }
      const end = match.index + match[0].length;
      matches.push({
        name,
        index: match.index,
        hasFallback: groups.includes(',') || fallbackAfter(text, end),
      });
    }
  }
  const blanked = blankCommentsAndStrings(text);
  for (const pattern of DOTTED_PATTERNS) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(blanked)) !== null) {
      matches.push({
        name: match[1],
        index: match.index,
        hasFallback: fallbackAfter(blanked, match.index + match[0].length),
      });
    }
  }
  DESTRUCTURE.lastIndex = 0;
  let destructure: RegExpExecArray | null;
  while ((destructure = DESTRUCTURE.exec(blanked)) !== null) {
    for (const item of destructure[1].split(',')) {
      const parsed = new RegExp(
        `^\\s*(${NAME})\\s*(?::\\s*${NAME}\\s*)?(=|$)`,
      ).exec(item);
      if (parsed) {
        matches.push({
          name: parsed[1],
          index: destructure.index,
          hasFallback: parsed[2] === '=',
        });
      }
    }
  }
  return matches.sort((a, b) => a.index - b.index);
}

/**
 * Scan source files for env references. Env files and
 * excluded folders are refused by name, binary-looking text
 * is skipped, and every cap that bites sets `truncated` so
 * the spoken answer can say it is partial.
 */
export function scanEnvUsage(
  files: EnvUsageFile[],
  options: {
    maxFiles?: number;
    maxFileChars?: number;
    candidateTruncated?: boolean;
  } = {},
): EnvUsageScan {
  const maxFiles = options.maxFiles ?? ENV_USAGE_MAX_FILES;
  const maxFileChars = options.maxFileChars ?? ENV_USAGE_MAX_FILE_CHARS;
  const byName = new Map<string, EnvUsageEntry>();
  const fileSets = new Map<string, Set<string>>();
  let totalReferences = 0;
  let filesScanned = 0;
  let filesSkipped = 0;
  let truncated = options.candidateTruncated ?? false;

  for (const file of files) {
    if (!isEnvUsageScannablePath(file.path) || file.text.includes('\0')) {
      filesSkipped += 1;
      continue;
    }
    if (filesScanned >= maxFiles) {
      truncated = true;
      filesSkipped += 1;
      continue;
    }
    filesScanned += 1;
    let text = file.text;
    if (text.length > maxFileChars) {
      text = text.slice(0, maxFileChars);
      truncated = true;
    }
    for (const match of collectMatches(text)) {
      totalReferences += 1;
      let entry = byName.get(match.name);
      if (!entry) {
        entry = {
          name: match.name,
          count: 0,
          files: [],
          fileCount: 0,
          hasFallback: false,
          fallbackCount: 0,
        };
        byName.set(match.name, entry);
        fileSets.set(match.name, new Set());
      }
      entry.count += 1;
      if (match.hasFallback) {
        entry.hasFallback = true;
        entry.fallbackCount += 1;
      }
      const seen = fileSets.get(match.name) as Set<string>;
      if (!seen.has(file.path)) {
        seen.add(file.path);
        entry.fileCount = seen.size;
        if (entry.files.length < ENV_USAGE_FILE_CAP + 2) {
          entry.files.push(file.path);
        }
      }
    }
  }
  return {
    entries: [...byName.values()],
    totalReferences,
    filesScanned,
    filesSkipped,
    truncated,
  };
}

/**
 * Key names documented in an example file's text. Values are
 * discarded by envPure's parser while parsing; only distinct
 * names, in file order, survive. The handler must only ever
 * pass a `.env.example` / `.env.sample` / `.env.template`
 * here — never a real `.env`.
 */
export function parseDocumentedEnvKeys(text: string): string[] {
  const seen = new Set<string>();
  for (const entry of parseEnvKeys(text).entries) {
    seen.add(entry.key);
  }
  return [...seen];
}

export interface EnvUsageComparison {
  /** Used in code, absent from the example file. */
  usedUndocumented: string[];
  /** Documented in the example file, never read in code. */
  documentedUnused: string[];
  /** Documented and used. */
  documentedUsed: string[];
}

/** Exact, case-sensitive name comparison (env names are). */
export function compareEnvUsage(
  scan: EnvUsageScan,
  documented: string[],
): EnvUsageComparison {
  const used = new Set(scan.entries.map((entry) => entry.name));
  const documentedSet = new Set(documented);
  return {
    usedUndocumented: scan.entries
      .map((entry) => entry.name)
      .filter((name) => !documentedSet.has(name)),
    documentedUnused: documented.filter((name) => !used.has(name)),
    documentedUsed: documented.filter((name) => used.has(name)),
  };
}

function joinCapped(
  names: string[],
  cap: number,
  language: EnvUsageLanguage,
): string {
  const shown = names.slice(0, cap).map((n) => redactSecrets(n, []));
  const rest = names.length - shown.length;
  let joined = shown.join(', ');
  if (rest > 0) {
    joined += language === 'hi' ? `, और ${rest} और` : `, and ${rest} more`;
  }
  return joined;
}

function partialNote(scan: EnvUsageScan, language: EnvUsageLanguage): string {
  if (!scan.truncated) {
    return '';
  }
  return language === 'hi'
    ? ' Scan सीमा पर रुका, इसलिए यह सूची अधूरी हो सकती है।'
    : ' The scan hit its cap, so this list may be incomplete.';
}

function describeEntry(
  entry: EnvUsageEntry,
  showFiles: boolean,
  language: EnvUsageLanguage,
): string {
  const parts: string[] = [];
  const shownFiles = entry.files
    .slice(0, ENV_USAGE_FILE_CAP)
    .map((f) => redactSecrets(f, []));
  const restFiles = entry.fileCount - shownFiles.length;
  const fileList =
    shownFiles.join(', ') +
    (restFiles > 0
      ? language === 'hi'
        ? `, और ${restFiles} और files`
        : `, and ${restFiles} more files`
      : '');
  if (language === 'hi') {
    parts.push(`${entry.count} बार`);
    parts.push(entry.hasFallback ? 'default मौजूद है' : 'default नहीं है');
    if (showFiles) {
      parts.push(fileList);
    }
  } else {
    parts.push(entry.count === 1 ? '1 use' : `${entry.count} uses`);
    parts.push(entry.hasFallback ? 'fallback: yes' : 'fallback: no');
    if (showFiles) {
      parts.push(`in ${fileList}`);
    }
  }
  return `${redactSecrets(entry.name, [])} (${parts.join(', ')})`;
}

/** "What environment variables does this code use" — names only. */
export function formatEnvUsage(
  scan: EnvUsageScan,
  scope: string,
  language: EnvUsageLanguage = 'en',
): string {
  scope = redactSecrets(scope, []);
  if (scan.entries.length === 0) {
    const base =
      language === 'hi'
        ? `${scope} में कोई environment variable नहीं पढ़ा जाता।`
        : `${scope} reads no environment variables.`;
    return base + partialNote(scan, language);
  }
  const showFiles = scan.filesScanned > 1;
  const listed = scan.entries
    .slice(0, ENV_USAGE_NAME_CAP)
    .map((entry) => describeEntry(entry, showFiles, language));
  const rest = scan.entries.length - listed.length;
  if (rest > 0) {
    listed.push(
      language === 'hi' ? `और ${rest} और` : `and ${rest} more`,
    );
  }
  const names = listed.join('; ');
  const base =
    language === 'hi'
      ? `${scope} कुल ${scan.entries.length} environment variables पढ़ता है, ` +
        `${scan.totalReferences} जगह: ${names}। सिर्फ़ नाम — मैं values कभी नहीं पढ़ता या बोलता।`
      : `${scope} reads ${scan.entries.length} environment ` +
        `${scan.entries.length === 1 ? 'variable' : 'variables'} ` +
        `(${scan.totalReferences} ${scan.totalReferences === 1 ? 'reference' : 'references'}): ` +
        `${names}. Names only; I never read or speak values.`;
  return base + partialNote(scan, language);
}

/** Used in code but missing from the example file. */
export function formatEnvUsageMissing(
  scan: EnvUsageScan,
  documented: string[],
  exampleName: string,
  language: EnvUsageLanguage = 'en',
): string {
  exampleName = redactSecrets(exampleName, []);
  const { usedUndocumented } = compareEnvUsage(scan, documented);
  if (usedUndocumented.length === 0) {
    const base =
      language === 'hi'
        ? `Code में पढ़ा हर environment variable ${exampleName} में दर्ज है ` +
          `(${documented.length} दर्ज, ${scan.entries.length} पढ़े जाते हैं)।`
        : `Every environment variable the code reads is documented in ` +
          `${exampleName} (${documented.length} documented, ` +
          `${scan.entries.length} used).`;
    return base + partialNote(scan, language);
  }
  const names = joinCapped(usedUndocumented, ENV_USAGE_NAME_CAP, language);
  const base =
    language === 'hi'
      ? `${usedUndocumented.length} environment variables code में पढ़े जाते हैं ` +
        `लेकिन ${exampleName} में दर्ज नहीं हैं: ${names}। सिर्फ़ नाम — values कभी नहीं पढ़ी जातीं।`
      : `${usedUndocumented.length} environment ` +
        `${usedUndocumented.length === 1 ? 'variable is' : 'variables are'} ` +
        `used in code but missing from ${exampleName}: ${names}. ` +
        `Names only; values are never read.`;
  return base + partialNote(scan, language);
}

/** Documented in the example file but never read in code. */
export function formatEnvUsageUnused(
  scan: EnvUsageScan,
  documented: string[],
  exampleName: string,
  language: EnvUsageLanguage = 'en',
): string {
  exampleName = redactSecrets(exampleName, []);
  const { documentedUnused } = compareEnvUsage(scan, documented);
  if (documentedUnused.length === 0) {
    const base =
      language === 'hi'
        ? `${exampleName} में दर्ज हर environment variable code में पढ़ा जाता है ` +
          `(${documented.length} दर्ज)।`
        : `Every environment variable documented in ${exampleName} is ` +
          `used in code (${documented.length} documented).`;
    return base + partialNote(scan, language);
  }
  const names = joinCapped(documentedUnused, ENV_USAGE_NAME_CAP, language);
  const base =
    language === 'hi'
      ? `${documentedUnused.length} दर्ज environment variables ${exampleName} में हैं ` +
        `लेकिन code में कहीं नहीं पढ़े जाते: ${names}। सिर्फ़ नाम — values कभी नहीं पढ़ी जातीं।`
      : `${documentedUnused.length} documented environment ` +
        `${documentedUnused.length === 1 ? 'variable' : 'variables'} in ` +
        `${exampleName} ${documentedUnused.length === 1 ? 'is' : 'are'} ` +
        `never used in code: ${names}. Names only; values are never read.`;
  return base + partialNote(scan, language);
}

export function formatNoFileForEnvUsage(
  language: EnvUsageLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई file खुली नहीं है और कोई workspace folder भी नहीं है, इसलिए code scan नहीं हो सकता। पहले एक code file या folder खोलिए।'
    : 'No file is open and no workspace folder is open, so there is no code to scan. Open a code file or a folder first.';
}

export function formatNoExampleForEnvUsage(
  language: EnvUsageLanguage = 'en',
): string {
  return language === 'hi'
    ? 'Project में कोई .env.example या .env.sample file नहीं मिली, इसलिए तुलना नहीं हो सकती। मैं असली .env कभी नहीं खोलता।'
    : 'No .env.example or .env.sample file was found in this project, so there is nothing to compare against. I never open a real .env.';
}

/** The open file is an env file, not code: refuse, point at the env reader. */
export function formatEnvFileNotCode(
  fileName: string,
  language: EnvUsageLanguage = 'en',
): string {
  fileName = redactSecrets(fileName, []);
  return language === 'hi'
    ? `${fileName} एक env file है, code नहीं, इसलिए मैं इसे code की तरह scan नहीं करूँगा। इसके key names के लिए "list env keys" कहिए।`
    : `${fileName} is an env file, not code, so I won't scan it as code. Say "list env keys" for its key names.`;
}
