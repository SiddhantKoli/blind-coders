/**
 * Workspace / project summary — pure TypeScript, no VS Code
 * dependency.
 *
 * "Project summary" answers, in one spoken report, what a blind
 * developer opening an unfamiliar folder needs first: which
 * languages, how many files and lines, how many TODOs, how many
 * errors and warnings, which git branch, how many test files, and
 * which dependencies are declared. This module is the counting and
 * speaking half: it takes file paths + text plus the facts only the
 * editor knows (diagnostics, branch) and formats the report in
 * English or Hindi. The VS Code wiring that scans the real
 * workspace lives in workspaceSummaryHandlers.ts.
 *
 * Honesty rules, because the listener cannot glance at a file tree
 * to check: only text files are scanned (binaries, lockfiles,
 * generated folders and secret-bearing files are skipped, and the
 * report says "text files scanned" when that is fewer than the
 * files found), a capped scan says it stopped early, and "no
 * dependency manifest found" is never spoken as "no dependencies".
 */

import { parsePackageJson } from './packageVoicePure';

/** One scanned file: workspace-relative path and its text. */
export interface SummaryFile {
  path: string;
  content: string;
}

/** Declared dependencies from one manifest (package.json & friends). */
export interface DependencySummary {
  /** Manifest file name, e.g. "package.json". */
  source: string;
  /** The project's own declared name, when the manifest has one. */
  projectName?: string;
  dependencies: string[];
  devDependencies: string[];
  /** package.json has a "test" script. Undefined for other manifests. */
  hasTestScript?: boolean;
}

export type BranchState = 'branch' | 'detached' | 'none' | 'unknown';

/** Everything formatWorkspaceSummary needs, gathered by the handler. */
export interface WorkspaceSummaryInput {
  /** Workspace folder name (manifest name wins when declared). */
  folderName?: string;
  files: SummaryFile[];
  /** Files the search found before text/binary filtering. */
  totalFilesFound?: number;
  /** The scan hit its file cap, so counts cover only part of the tree. */
  capped?: boolean;
  errors: number;
  warnings: number;
  filesWithErrors?: number;
  branch?: string;
  branchState: BranchState;
  dependencies?: DependencySummary;
}

export interface LanguageStat {
  language: string;
  files: number;
  lines: number;
}

export interface WorkspaceStats {
  fileCount: number;
  totalLines: number;
  nonEmptyLines: number;
  languages: LanguageStat[];
  todoCount: number;
  fixmeCount: number;
  testFileCount: number;
  largestFile?: { path: string; lines: number };
}

/** Languages spoken by name before the rest are grouped. */
export const MAX_SPOKEN_LANGUAGES = 4;
/** Dependency names spoken before the rest are counted. */
export const MAX_SPOKEN_DEPENDENCIES = 5;

// ---------------------------------------------------------------------------
// Which files count, and what language they are
// ---------------------------------------------------------------------------

const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  ts: 'TypeScript', tsx: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript',
  js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript',
  py: 'Python', pyi: 'Python',
  dart: 'Dart',
  java: 'Java', kt: 'Kotlin', kts: 'Kotlin', scala: 'Scala',
  c: 'C', h: 'C',
  cpp: 'C++', cc: 'C++', cxx: 'C++', hpp: 'C++', hh: 'C++',
  cs: 'C#', fs: 'F#',
  go: 'Go', rs: 'Rust', rb: 'Ruby', php: 'PHP', swift: 'Swift',
  html: 'HTML', htm: 'HTML', css: 'CSS', scss: 'SCSS', sass: 'Sass',
  less: 'Less', vue: 'Vue', svelte: 'Svelte',
  json: 'JSON', jsonc: 'JSON', yml: 'YAML', yaml: 'YAML', toml: 'TOML',
  xml: 'XML', md: 'Markdown', markdown: 'Markdown', txt: 'Text',
  sh: 'Shell', bash: 'Shell', zsh: 'Shell', ps1: 'PowerShell',
  sql: 'SQL', lua: 'Lua', r: 'R', pl: 'Perl', ex: 'Elixir', exs: 'Elixir',
  erl: 'Erlang', hs: 'Haskell', ml: 'OCaml', clj: 'Clojure',
  groovy: 'Groovy', gradle: 'Gradle', proto: 'Protocol Buffers',
  ipynb: 'Jupyter Notebook',
};

const LANGUAGE_BY_FILENAME: Record<string, string> = {
  dockerfile: 'Dockerfile',
  makefile: 'Makefile',
  gemfile: 'Ruby',
  rakefile: 'Ruby',
  'cmakelists.txt': 'CMake',
  'go.mod': 'Go',
  'go.sum': 'Go',
  'requirements.txt': 'Python',
  'pubspec.yaml': 'YAML',
  'cargo.toml': 'TOML',
};

const LOCKFILES = new Set([
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'npm-shrinkwrap.json',
  'cargo.lock', 'pubspec.lock', 'go.sum', 'composer.lock', 'gemfile.lock',
  'poetry.lock', 'pipfile.lock',
]);

const SKIPPED_DIRS = [
  'node_modules', '.git', 'out', 'dist', 'build', '.vscode-test',
  'coverage', '.next', 'target', 'vendor', '__pycache__', '.venv', 'venv',
];

function baseName(path: string): string {
  return path.replace(/\\/g, '/').split('/').pop() ?? path;
}

function extensionOf(path: string): string {
  const base = baseName(path).toLowerCase();
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1) : '';
}

/** Spoken language for a path, or undefined when it is not known text. */
export function languageForPath(path: string): string | undefined {
  const base = baseName(path).toLowerCase();
  return LANGUAGE_BY_FILENAME[base] ?? LANGUAGE_BY_EXTENSION[extensionOf(path)];
}

/**
 * Is this path worth scanning for the summary? Skips generated and
 * dependency folders, lockfiles (thousands of generated lines would
 * drown the real counts), minified bundles and source maps, binaries
 * (unknown extension), and secret-bearing files — a summary is
 * spoken aloud, so secrets are never even read for it.
 */
export function isScannableSummaryPath(path: string): boolean {
  const lower = path.replace(/\\/g, '/').toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  if (
    base.startsWith('.env') ||
    base.includes('credential') ||
    base.includes('secret') ||
    base.startsWith('service-account') ||
    base.startsWith('id_rsa') ||
    base.startsWith('id_ed25519') ||
    base === '.npmrc' ||
    base === '.netrc'
  ) {
    return false;
  }
  if (LOCKFILES.has(base) || base.endsWith('.min.js') || base.endsWith('.map')) {
    return false;
  }
  const segments = lower.split('/');
  if (segments.some((segment) => SKIPPED_DIRS.includes(segment))) {
    return false;
  }
  return languageForPath(path) !== undefined;
}

/** Test-file shapes across the common ecosystems. */
export function isTestFile(path: string): boolean {
  const lower = path.replace(/\\/g, '/').toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  if (
    /(^|\/)(tests?|__tests__|spec|testdata)\//.test(lower) ||
    /\.(test|spec)\.[a-z]+$/.test(base) ||
    /_test\.[a-z]+$/.test(base) ||
    /^test_.+\.py$/.test(base) ||
    /_test\.py$/.test(base) ||
    base === 'conftest.py'
  ) {
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Counting
// ---------------------------------------------------------------------------

const MARKER_PATTERN = /\b(TODO|FIXME|HACK|XXX)\b/i;

/** Lines in a file's text; a trailing newline is not an extra line. */
export function countLines(content: string): { lines: number; nonEmpty: number } {
  if (content.length === 0) {
    return { lines: 0, nonEmpty: 0 };
  }
  const split = content.split(/\r\n|\r|\n/);
  if (split[split.length - 1] === '') {
    split.pop();
  }
  return {
    lines: split.length,
    nonEmpty: split.filter((line) => line.trim().length > 0).length,
  };
}

/** Aggregate scanned files into the numbers the summary speaks. */
export function summarizeFiles(files: SummaryFile[]): WorkspaceStats {
  const byLanguage = new Map<string, LanguageStat>();
  let totalLines = 0;
  let nonEmptyLines = 0;
  let todoCount = 0;
  let fixmeCount = 0;
  let testFileCount = 0;
  let largestFile: WorkspaceStats['largestFile'];
  for (const file of files) {
    const language = languageForPath(file.path) ?? 'Other';
    const { lines, nonEmpty } = countLines(file.content);
    totalLines += lines;
    nonEmptyLines += nonEmpty;
    const stat = byLanguage.get(language) ?? { language, files: 0, lines: 0 };
    stat.files += 1;
    stat.lines += lines;
    byLanguage.set(language, stat);
    if (isTestFile(file.path)) {
      testFileCount += 1;
    }
    if (!largestFile || lines > largestFile.lines) {
      largestFile = { path: file.path, lines };
    }
    for (const line of file.content.split(/\r\n|\r|\n/)) {
      const marker = MARKER_PATTERN.exec(line)?.[1].toUpperCase();
      if (marker === 'TODO') {
        todoCount += 1;
      } else if (marker === 'FIXME' || marker === 'HACK' || marker === 'XXX') {
        fixmeCount += 1;
      }
    }
  }
  const languages = [...byLanguage.values()].sort(
    (a, b) => b.lines - a.lines || b.files - a.files || a.language.localeCompare(b.language),
  );
  return {
    fileCount: files.length,
    totalLines,
    nonEmptyLines,
    languages,
    todoCount,
    fixmeCount,
    testFileCount,
    ...(largestFile && largestFile.lines > 0 ? { largestFile } : {}),
  };
}

// ---------------------------------------------------------------------------
// Dependency manifests
// ---------------------------------------------------------------------------

function cleanNames(names: string[]): string[] {
  return [...new Set(names.map((name) => name.trim()).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b),
  );
}

function parseRequirements(content: string): string[] {
  const names: string[] = [];
  for (const rawLine of content.split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/\s+#.*$/, '').trim();
    if (!line || line.startsWith('#') || line.startsWith('-')) {
      continue;
    }
    const name = line.split(/[<>=!~;\[(\s]/)[0];
    if (name) {
      names.push(name);
    }
  }
  return cleanNames(names);
}

function parsePubspec(content: string): DependencySummary {
  let projectName: string | undefined;
  let section: 'dependencies' | 'devDependencies' | undefined;
  const dependencies: string[] = [];
  const devDependencies: string[] = [];
  for (const line of content.split(/\r\n|\r|\n/)) {
    const nameMatch = line.match(/^name:\s*(\S+)\s*$/);
    if (nameMatch && !projectName) {
      projectName = nameMatch[1];
      continue;
    }
    if (/^dependencies:\s*$/.test(line)) {
      section = 'dependencies';
      continue;
    }
    if (/^dev_dependencies:\s*$/.test(line)) {
      section = 'devDependencies';
      continue;
    }
    if (/^\S/.test(line)) {
      section = undefined;
      continue;
    }
    // Top-level keys inside the section sit at exactly two spaces;
    // deeper lines are nested options (sdk:, path:, git:).
    const key = line.match(/^ {2}([A-Za-z0-9_-]+):/);
    if (section && key && key[1] !== 'sdk') {
      (section === 'dependencies' ? dependencies : devDependencies).push(key[1]);
    }
  }
  return {
    source: 'pubspec.yaml',
    ...(projectName ? { projectName } : {}),
    dependencies: cleanNames(dependencies),
    devDependencies: cleanNames(devDependencies),
  };
}

function parseCargoToml(content: string): DependencySummary {
  let projectName: string | undefined;
  let section = '';
  const dependencies: string[] = [];
  const devDependencies: string[] = [];
  for (const rawLine of content.split(/\r\n|\r|\n/)) {
    const line = rawLine.trim();
    const sectionMatch = line.match(/^\[([^\]]+)\]$/);
    if (sectionMatch) {
      section = sectionMatch[1].trim().toLowerCase();
      continue;
    }
    if (section === 'package' && !projectName) {
      const nameMatch = line.match(/^name\s*=\s*"([^"]+)"/);
      if (nameMatch) {
        projectName = nameMatch[1];
      }
      continue;
    }
    const key = line.match(/^([A-Za-z0-9_-]+)\s*=/);
    if (!key) {
      continue;
    }
    if (section === 'dependencies') {
      dependencies.push(key[1]);
    } else if (section === 'dev-dependencies') {
      devDependencies.push(key[1]);
    }
  }
  return {
    source: 'Cargo.toml',
    ...(projectName ? { projectName } : {}),
    dependencies: cleanNames(dependencies),
    devDependencies: cleanNames(devDependencies),
  };
}

function parseGoMod(content: string): DependencySummary {
  let projectName: string | undefined;
  const dependencies: string[] = [];
  let inRequireBlock = false;
  for (const rawLine of content.split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/\/\/.*$/, '').trim();
    if (!line) {
      continue;
    }
    const moduleMatch = line.match(/^module\s+(\S+)$/);
    if (moduleMatch) {
      projectName = moduleMatch[1];
      continue;
    }
    if (/^require\s*\($/.test(line)) {
      inRequireBlock = true;
      continue;
    }
    if (inRequireBlock && line === ')') {
      inRequireBlock = false;
      continue;
    }
    const single = line.match(/^require\s+(\S+)\s+v/);
    if (single) {
      dependencies.push(single[1]);
      continue;
    }
    if (inRequireBlock) {
      const entry = line.match(/^(\S+)\s+v/);
      if (entry) {
        dependencies.push(entry[1]);
      }
    }
  }
  return {
    source: 'go.mod',
    ...(projectName ? { projectName } : {}),
    dependencies: cleanNames(dependencies),
    devDependencies: [],
  };
}

function parseGemfile(content: string): DependencySummary {
  const dependencies: string[] = [];
  for (const line of content.split(/\r\n|\r|\n/)) {
    const match = line.match(/^\s*gem\s+['"]([^'"]+)['"]/);
    if (match) {
      dependencies.push(match[1]);
    }
  }
  return {
    source: 'Gemfile',
    dependencies: cleanNames(dependencies),
    devDependencies: [],
  };
}

function parseComposerJson(content: string): DependencySummary | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return undefined;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return undefined;
  }
  const pkg = parsed as Record<string, unknown>;
  const keys = (value: unknown): string[] =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.keys(value as Record<string, unknown>).filter(
          (name) => name !== 'php' && !name.startsWith('ext-'),
        )
      : [];
  return {
    source: 'composer.json',
    ...(typeof pkg.name === 'string' && pkg.name
      ? { projectName: pkg.name }
      : {}),
    dependencies: cleanNames(keys(pkg.require)),
    devDependencies: cleanNames(keys(pkg['require-dev'])),
  };
}

/**
 * Declared dependencies from one manifest's text, by file name.
 * Undefined when the file is not a manifest this summary reads, or
 * a JSON manifest that does not parse (never invent an empty list).
 */
export function parseDependencyManifest(
  path: string,
  content: string,
): DependencySummary | undefined {
  const base = baseName(path);
  switch (base.toLowerCase()) {
    case 'package.json': {
      const info = parsePackageJson(content);
      if (!info) {
        return undefined;
      }
      return {
        source: 'package.json',
        ...(info.name ? { projectName: info.name } : {}),
        dependencies: cleanNames(info.dependencies.map((entry) => entry.name)),
        devDependencies: cleanNames(
          info.devDependencies.map((entry) => entry.name),
        ),
        hasTestScript: info.scripts.some((entry) => entry.name === 'test'),
      };
    }
    case 'requirements.txt':
      return {
        source: 'requirements.txt',
        dependencies: parseRequirements(content),
        devDependencies: [],
      };
    case 'pubspec.yaml':
      return parsePubspec(content);
    case 'cargo.toml':
      return parseCargoToml(content);
    case 'go.mod':
      return parseGoMod(content);
    case 'gemfile':
      return parseGemfile(content);
    case 'composer.json':
      return parseComposerJson(content);
    default:
      return undefined;
  }
}

/** Manifests the summary looks for at the workspace root, in order. */
export const SUMMARY_MANIFESTS = [
  'package.json',
  'pubspec.yaml',
  'requirements.txt',
  'Cargo.toml',
  'go.mod',
  'composer.json',
  'Gemfile',
];

// ---------------------------------------------------------------------------
// Spoken report (English / Hindi)
// ---------------------------------------------------------------------------

function plural(count: number, singular: string, pluralForm?: string): string {
  return `${count} ${count === 1 ? singular : (pluralForm ?? `${singular}s`)}`;
}

function languageList(stats: WorkspaceStats, hindi: boolean): string {
  const shown = stats.languages.slice(0, MAX_SPOKEN_LANGUAGES);
  const rest = stats.languages.length - shown.length;
  const parts = shown.map((stat) => {
    const percent =
      stats.totalLines > 0
        ? Math.round((stat.lines / stats.totalLines) * 100)
        : 0;
    return hindi
      ? `${stat.language} ${stat.files} फ़ाइल, ${stat.lines} लाइन (${percent}%)`
      : `${stat.language} ${plural(stat.files, 'file')}, ${plural(stat.lines, 'line')} (${percent}%)`;
  });
  if (rest > 0) {
    parts.push(
      hindi ? `और ${rest} अन्य भाषाएँ` : `and ${plural(rest, 'other language')}`,
    );
  }
  return parts.join('; ');
}

function dependencyPart(
  deps: DependencySummary | undefined,
  hindi: boolean,
): string {
  if (!deps) {
    return hindi
      ? 'कोई dependency manifest (package.json, pubspec.yaml, requirements.txt जैसी फ़ाइल) नहीं मिला, इसलिए dependencies नहीं बताई जा सकतीं।'
      : 'No dependency manifest was found (no package.json, pubspec.yaml, requirements.txt or similar), so dependencies are unknown.';
  }
  const total = deps.dependencies.length;
  const dev = deps.devDependencies.length;
  if (total === 0 && dev === 0) {
    return hindi
      ? `${deps.source} में कोई dependency घोषित नहीं है।`
      : `No dependencies are declared in ${deps.source}.`;
  }
  const named = deps.dependencies.slice(0, MAX_SPOKEN_DEPENDENCIES);
  const more = total - named.length;
  const names =
    named.length > 0
      ? hindi
        ? `: ${named.join(', ')}${more > 0 ? ` और ${more} अन्य` : ''}`
        : `: ${named.join(', ')}${more > 0 ? ` and ${more} more` : ''}`
      : '';
  const devPart =
    dev > 0
      ? hindi
        ? `, और ${dev} dev dependencies`
        : `, plus ${plural(dev, 'dev dependency', 'dev dependencies')}`
      : '';
  return hindi
    ? `${deps.source} में ${total} dependencies${names}${devPart}।`
    : `${plural(total, 'dependency', 'dependencies')} declared in ${deps.source}${names}${devPart}.`;
}

/**
 * The spoken project summary. `language: 'hi'` speaks the same
 * facts in Hindi (Devanagari) for a Hindi request; numbers stay as
 * digits so the voice reads them the same way in both.
 */
export function formatWorkspaceSummary(
  input: WorkspaceSummaryInput,
  language: 'en' | 'hi' = 'en',
): string {
  const hindi = language === 'hi';
  const stats = summarizeFiles(input.files);
  const name =
    input.dependencies?.projectName ?? input.folderName ?? undefined;
  const title = name
    ? hindi
      ? `प्रोजेक्ट ${name} का सारांश।`
      : `Project summary for ${name}.`
    : hindi
      ? 'प्रोजेक्ट का सारांश।'
      : 'Project summary.';
  if (stats.fileCount === 0) {
    return hindi
      ? `${title} यहाँ कोई text फ़ाइल नहीं मिली जिसे पढ़ा जा सके।`
      : `${title} No text files were found to scan here.`;
  }
  const found = input.totalFilesFound;
  const filesPart =
    found !== undefined && found > stats.fileCount
      ? hindi
        ? `${found} फ़ाइलें मिलीं, ${stats.fileCount} text फ़ाइलें पढ़ी गईं`
        : `${plural(found, 'file')} found, ${plural(stats.fileCount, 'text file')} scanned`
      : hindi
        ? `${stats.fileCount} फ़ाइलें`
        : plural(stats.fileCount, 'file');
  const cappedPart = input.capped
    ? hindi
      ? ' (scan यहीं रोक दिया गया, इसलिए गिनती आंशिक है)'
      : ' (the scan stopped at its limit, so counts are partial)'
    : '';
  const sizePart = hindi
    ? `${filesPart}, कुल ${stats.totalLines} लाइन (${stats.nonEmptyLines} खाली नहीं)${cappedPart}। भाषाएँ: ${languageList(stats, true)}।`
    : `${filesPart}, ${plural(stats.totalLines, 'line')} in total (${stats.nonEmptyLines} non-empty)${cappedPart}. Languages: ${languageList(stats, false)}.`;
  const todoPart =
    stats.todoCount === 0 && stats.fixmeCount === 0
      ? hindi
        ? 'कोई TODO या FIXME नहीं है।'
        : 'No TODOs or FIXMEs.'
      : hindi
        ? `${stats.todoCount} TODO${stats.fixmeCount > 0 ? ` और ${stats.fixmeCount} FIXME` : ''} हैं।`
        : `${plural(stats.todoCount, 'TODO')}${stats.fixmeCount > 0 ? ` and ${plural(stats.fixmeCount, 'FIXME')}` : ''}.`;
  const errorPart =
    input.errors === 0 && input.warnings === 0
      ? hindi
        ? 'कोई error या warning नहीं है।'
        : 'No errors or warnings.'
      : hindi
        ? `${input.errors} error${input.filesWithErrors ? ` (${input.filesWithErrors} फ़ाइलों में)` : ''} और ${input.warnings} warning हैं।`
        : `${plural(input.errors, 'error')}${input.filesWithErrors ? ` in ${plural(input.filesWithErrors, 'file')}` : ''} and ${plural(input.warnings, 'warning')}.`;
  const branchPart =
    input.branchState === 'branch' && input.branch
      ? hindi
        ? `Git branch ${input.branch} है।`
        : `On git branch ${input.branch}.`
      : input.branchState === 'detached'
        ? hindi
          ? 'Git detached HEAD पर है, किसी branch पर नहीं।'
          : 'Git is on a detached HEAD, not a branch.'
        : input.branchState === 'none'
          ? hindi
            ? 'यह git repository नहीं है।'
            : 'This is not a git repository.'
          : hindi
            ? 'Git branch पढ़ा नहीं जा सका।'
            : 'The git branch could not be read.';
  const testScriptPart =
    input.dependencies?.hasTestScript === true
      ? hindi
        ? ', और package.json में test script है'
        : ', and package.json has a test script'
      : input.dependencies?.hasTestScript === false
        ? hindi
          ? ', और package.json में कोई test script नहीं है'
          : ', and package.json has no test script'
        : '';
  const testsPart =
    stats.testFileCount === 0
      ? hindi
        ? `कोई test फ़ाइल नहीं मिली${testScriptPart}।`
        : `No test files found${testScriptPart}.`
      : hindi
        ? `${stats.testFileCount} test फ़ाइलें हैं${testScriptPart}।`
        : `${plural(stats.testFileCount, 'test file')}${testScriptPart}.`;
  const largestPart = stats.largestFile
    ? hindi
      ? ` सबसे बड़ी फ़ाइल ${stats.largestFile.path} है, ${stats.largestFile.lines} लाइन।`
      : ` The largest file is ${stats.largestFile.path} at ${plural(stats.largestFile.lines, 'line')}.`
    : '';
  return [
    title,
    sizePart,
    todoPart,
    errorPart,
    branchPart,
    testsPart,
    dependencyPart(input.dependencies, hindi),
  ].join(' ') + largestPart;
}
