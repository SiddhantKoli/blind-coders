/**
 * Test-gap finder — pure TypeScript, no VS Code dependency.
 *
 * Given workspace-relative paths (gathered bounded by the
 * handler in testGapHandlers.ts), this classifies each file
 * as source or test by naming convention only, matches test
 * files to source files by stem within a language family
 * (foo.ts <-> foo.test.ts, foo.py <-> test_foo.py /
 * foo_test.py, foo.go <-> foo_test.go, Foo.java <->
 * FooTest.java, foo.rb <-> foo_spec.rb, and friends, plus
 * anything under tests/, test/, __tests__/ or spec/), and
 * reports how many source files have a matching test file,
 * which ones do not, and which test files match no source.
 *
 * Honest heuristic: this is name matching only. It never
 * reads file contents and it does not measure coverage — a
 * matching test file may test nothing, and a source file
 * may be well covered by an integration test with a
 * different name. Real coverage numbers are the coverage
 * reader's job ("what is the test coverage"). Every spoken
 * answer says so.
 *
 * Excluded before counting: dependency/build/VCS folders
 * (node_modules, .git, dist, out, vendor, build, target,
 * coverage, virtualenvs and caches), declaration and
 * minified files, package markers (__init__.py), test
 * support files (conftest.py, setup/helpers/fixtures under
 * a test folder), non-source extensions, and secret-looking
 * paths by the shared isSecretPath name policy — those are
 * never counted or named.
 */

import { isSecretPath } from './codebase';
import { redactSecrets } from './redact';

export type TestGapLanguage = 'en' | 'hi';

/** Paths examined at most; the handler asks for one more so
 * truncation can be stated honestly. */
export const TEST_GAP_PATH_CAP = 5000;
/** Untested files named aloud before "and N more". */
export const TEST_GAP_UNTESTED_CAP = 10;
/** Orphan test files named aloud before "and N more". */
export const TEST_GAP_ORPHAN_CAP = 10;
/** Folders in the per-folder summary before "and N more". */
export const TEST_GAP_FOLDER_CAP = 6;

const EXCLUDED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  'vendor',
  'build',
  'target',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  '.tox',
  '.gradle',
  '.next',
  '.cache',
  'bin',
  'obj',
  'pods',
  'deriveddata',
  '.vscode-test',
]);

const TEST_DIRS = new Set(['tests', 'test', '__tests__', 'spec', 'specs']);

/** Extension -> language family, so foo.ts matches
 * foo.test.tsx but never test_foo.py. */
const FAMILIES: Record<string, string> = {
  ts: 'js',
  tsx: 'js',
  js: 'js',
  jsx: 'js',
  mjs: 'js',
  cjs: 'js',
  py: 'py',
  go: 'go',
  rb: 'rb',
  java: 'jvm',
  kt: 'jvm',
  kts: 'jvm',
  scala: 'jvm',
  groovy: 'jvm',
  c: 'c',
  h: 'c',
  cpp: 'c',
  cxx: 'c',
  cc: 'c',
  hpp: 'c',
  cs: 'cs',
  rs: 'rs',
  php: 'php',
  swift: 'swift',
  dart: 'dart',
  lua: 'lua',
  ex: 'elixir',
  exs: 'elixir',
  erl: 'erlang',
  hs: 'hs',
  ml: 'ml',
  fs: 'fs',
  fsx: 'fs',
  vb: 'vb',
  pl: 'perl',
  pm: 'perl',
  r: 'r',
  jl: 'jl',
};

/** Test-support stems that are neither source nor a test of
 * anything, when they sit under a test folder. */
const SUPPORT_STEMS = new Set([
  'conftest',
  'setup',
  'setuptests',
  'testsetup',
  'helpers',
  'helper',
  'fixtures',
  'fixture',
  'testdata',
  'mocks',
  'mock',
  'factories',
  'factory',
  'support',
  'shared',
  'common',
  'utils',
  'main',
  'index',
]);

export interface TestGapFolder {
  /** Directory of the source files, '.' for the root. */
  folder: string;
  sourceCount: number;
  testedCount: number;
  untestedCount: number;
}

export interface TestGapReport {
  /** Paths handed in (before the cap). */
  pathsSeen: number;
  /** True when more paths existed than the cap examined. */
  truncated: boolean;
  sourceCount: number;
  testCount: number;
  testedCount: number;
  untestedCount: number;
  /** tested / source as a percent, one decimal; 0 when
   * there are no source files. */
  testedPercent: number;
  /** Every untested source path, ranked (see rankUntested). */
  untested: string[];
  /** Every test path whose stem matches no source file. */
  orphans: string[];
  /** Per-folder counts, worst (most untested) first. */
  folders: TestGapFolder[];
}

interface Classified {
  path: string;
  kind: 'source' | 'test';
  /** Lower-case stem with test markers stripped. */
  stem: string;
  family: string;
  folder: string;
  depth: number;
}

function normalise(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * Classify one workspace-relative path. Returns undefined
 * for anything excluded or not source/test shaped.
 */
export function classifyTestGapPath(
  rawPath: string,
): Classified | undefined {
  const path = normalise(rawPath);
  if (!path || path.endsWith('/')) {
    return undefined;
  }
  if (isSecretPath(path)) {
    return undefined;
  }
  const segments = path.split('/');
  const fileName = segments[segments.length - 1];
  const dirs = segments.slice(0, -1);
  if (dirs.some((dir) => EXCLUDED_DIRS.has(dir.toLowerCase()))) {
    return undefined;
  }
  const lowerName = fileName.toLowerCase();
  if (
    lowerName.endsWith('.d.ts') ||
    lowerName.endsWith('.min.js') ||
    lowerName.endsWith('.min.css') ||
    lowerName === '__init__.py' ||
    lowerName === 'conftest.py'
  ) {
    return undefined;
  }
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) {
    return undefined;
  }
  const ext = fileName.slice(dot + 1).toLowerCase();
  const family = FAMILIES[ext];
  if (!family) {
    return undefined;
  }
  let stem = fileName.slice(0, dot);
  const inTestDir = dirs.some((dir) => TEST_DIRS.has(dir.toLowerCase()));

  // Test markers in the name itself. Order matters: strip
  // the outermost marker only, so foo.test.ts -> foo and
  // test_foo.py -> foo, while contest.py stays a source.
  let isTest = inTestDir;
  const lowerStem = stem.toLowerCase();
  if (/\.(test|spec)$/.test(lowerStem)) {
    isTest = true;
    stem = stem.slice(0, stem.lastIndexOf('.'));
  } else if (/_(test|spec)$/.test(lowerStem)) {
    isTest = true;
    stem = stem.slice(0, stem.length - 5);
  } else if (/-(test|spec)$/.test(lowerStem)) {
    isTest = true;
    stem = stem.slice(0, stem.length - 5);
  } else if (/^test_/.test(lowerStem)) {
    isTest = true;
    stem = stem.slice(5);
  } else if (/^test-/.test(lowerStem)) {
    isTest = true;
    stem = stem.slice(5);
  } else if (/(Test|Tests|Spec)$/.test(stem) && stem.length > 5) {
    // FooTest.java / FooTests.cs / FooSpec.scala. The
    // capital keeps "latest.ts" and "contest.py" source.
    isTest = true;
    stem = stem.replace(/(Test|Tests|Spec)$/, '');
  }

  const stemKey = stem.toLowerCase();
  if (!stemKey) {
    return undefined;
  }
  if (isTest && inTestDir && SUPPORT_STEMS.has(stemKey)) {
    // tests/helpers.ts and friends support tests; they are
    // not a test of a same-named source file, and naming
    // them orphans would be noise.
    return undefined;
  }
  return {
    path,
    kind: isTest ? 'test' : 'source',
    stem: stemKey,
    family,
    folder: dirs.length > 0 ? dirs.join('/') : '.',
    depth: segments.length,
  };
}

/**
 * Untested ranking heuristic, stated in the spoken answer:
 * shallower paths first (top-level modules before deep
 * leaves), then longer file names (more specific names
 * before short ones), then alphabetical. It is a reading
 * order, not an importance score — contents are never read.
 */
function rankUntested(files: Classified[]): Classified[] {
  return [...files].sort((a, b) => {
    if (a.depth !== b.depth) {
      return a.depth - b.depth;
    }
    const nameA = a.path.split('/').pop() ?? a.path;
    const nameB = b.path.split('/').pop() ?? b.path;
    if (nameA.length !== nameB.length) {
      return nameB.length - nameA.length;
    }
    return a.path.localeCompare(b.path);
  });
}

export function analyseTestGaps(paths: string[]): TestGapReport {
  const truncated = paths.length > TEST_GAP_PATH_CAP;
  const examined = truncated ? paths.slice(0, TEST_GAP_PATH_CAP) : paths;

  const seen = new Set<string>();
  const sources: Classified[] = [];
  const tests: Classified[] = [];
  for (const raw of examined) {
    const classified = classifyTestGapPath(raw);
    if (!classified || seen.has(classified.path)) {
      continue;
    }
    seen.add(classified.path);
    if (classified.kind === 'source') {
      sources.push(classified);
    } else {
      tests.push(classified);
    }
  }

  const testKeys = new Set(tests.map((t) => `${t.family}:${t.stem}`));
  const sourceKeys = new Set(sources.map((s) => `${s.family}:${s.stem}`));
  const tested = sources.filter((s) =>
    testKeys.has(`${s.family}:${s.stem}`),
  );
  const untested = rankUntested(
    sources.filter((s) => !testKeys.has(`${s.family}:${s.stem}`)),
  );
  const orphans = tests
    .filter((t) => !sourceKeys.has(`${t.family}:${t.stem}`))
    .sort((a, b) => a.path.localeCompare(b.path));

  const byFolder = new Map<string, TestGapFolder>();
  for (const source of sources) {
    let entry = byFolder.get(source.folder);
    if (!entry) {
      entry = {
        folder: source.folder,
        sourceCount: 0,
        testedCount: 0,
        untestedCount: 0,
      };
      byFolder.set(source.folder, entry);
    }
    entry.sourceCount += 1;
    if (testKeys.has(`${source.family}:${source.stem}`)) {
      entry.testedCount += 1;
    } else {
      entry.untestedCount += 1;
    }
  }
  const folders = [...byFolder.values()].sort((a, b) => {
    if (a.untestedCount !== b.untestedCount) {
      return b.untestedCount - a.untestedCount;
    }
    if (a.sourceCount !== b.sourceCount) {
      return b.sourceCount - a.sourceCount;
    }
    return a.folder.localeCompare(b.folder);
  });

  const testedPercent =
    sources.length === 0
      ? 0
      : Math.round((tested.length / sources.length) * 1000) / 10;

  return {
    pathsSeen: paths.length,
    truncated,
    sourceCount: sources.length,
    testCount: tests.length,
    testedCount: tested.length,
    untestedCount: untested.length,
    testedPercent,
    // Paths are spoken: a credential-shaped file name is
    // redacted, not read aloud (audit39 fuzz).
    untested: untested.map((f) => redactSecrets(f.path, [])),
    orphans: orphans.map((f) => redactSecrets(f.path, [])),
    folders: folders.map((f) => ({
      ...f,
      folder: redactSecrets(f.folder, []),
    })),
  };
}

// ---------------------------------------------------------------------------
// Spoken formatting (English / Hindi in Devanagari)
// ---------------------------------------------------------------------------

function percentText(percent: number): string {
  return Number.isInteger(percent) ? String(percent) : percent.toFixed(1);
}

function cappedList(paths: string[], cap: number, language: TestGapLanguage): string {
  const shown = paths.slice(0, cap).join(', ');
  const rest = paths.length - cap;
  if (rest <= 0) {
    return shown;
  }
  return language === 'hi'
    ? `${shown}, और ${rest} और`
    : `${shown}, and ${rest} more`;
}

function folderSummary(
  report: TestGapReport,
  language: TestGapLanguage,
): string {
  if (report.folders.length === 0) {
    return '';
  }
  const shown = report.folders.slice(0, TEST_GAP_FOLDER_CAP);
  const parts = shown.map((entry) => {
    const name =
      entry.folder === '.'
        ? language === 'hi'
          ? 'project root'
          : 'the project root'
        : entry.folder;
    return language === 'hi'
      ? `${name} में ${entry.sourceCount} में से ${entry.testedCount} के tests हैं`
      : `${name}: ${entry.testedCount} of ${entry.sourceCount} tested`;
  });
  const rest = report.folders.length - shown.length;
  const tail =
    rest > 0
      ? language === 'hi'
        ? `, और ${rest} folders और`
        : `, and ${rest} more folders`
      : '';
  return language === 'hi'
    ? ` Folder के हिसाब से: ${parts.join('; ')}${tail}.`
    : ` By folder: ${parts.join('; ')}${tail}.`;
}

function disclaimer(language: TestGapLanguage): string {
  return language === 'hi'
    ? ' यह सिर्फ़ नाम मिलान है: file के अंदर कुछ नहीं पढ़ा गया और coverage नहीं नापा गया। असली coverage के लिए पूछिए, what is the test coverage.'
    : ' This is name matching only: no file contents were read and coverage was not measured. For real coverage, ask, what is the test coverage.';
}

function truncatedNote(
  report: TestGapReport,
  language: TestGapLanguage,
): string {
  if (!report.truncated) {
    return '';
  }
  return language === 'hi'
    ? ` Workspace बड़ा है, इसलिए सिर्फ़ पहले ${TEST_GAP_PATH_CAP} paths देखे गए।`
    : ` The workspace is large, so only the first ${TEST_GAP_PATH_CAP} paths were examined.`;
}

function noSource(report: TestGapReport, language: TestGapLanguage): string {
  const base =
    language === 'hi'
      ? 'इस workspace में कोई source files नहीं मिलीं, इसलिए test gaps नहीं बताए जा सकते।'
      : 'I found no source files in this workspace, so there are no test gaps to report.';
  return base + truncatedNote(report, language) + disclaimer(language);
}

export function formatTestGaps(
  report: TestGapReport,
  language: TestGapLanguage = 'en',
): string {
  if (report.sourceCount === 0) {
    return noSource(report, language);
  }
  if (report.untestedCount === 0) {
    const base =
      language === 'hi'
        ? `अच्छी ख़बर: सभी ${report.sourceCount} source files के नाम से मिलते test files हैं, कोई test gap नहीं मिला।`
        : `Good news: all ${report.sourceCount} source files have a matching test file by name, so no test gaps were found.`;
    return (
      base +
      folderSummary(report, language) +
      truncatedNote(report, language) +
      disclaimer(language)
    );
  }
  const list = cappedList(report.untested, TEST_GAP_UNTESTED_CAP, language);
  const base =
    language === 'hi'
      ? `${report.sourceCount} source files में से ${report.untestedCount} के नाम से मिलता कोई test file नहीं है: ${list}. सूची ऊपर के folders की files पहले, फिर लंबे नाम पहले, इस क्रम में है।`
      : `${report.untestedCount} of ${report.sourceCount} source files have no matching test file by name: ${list}. The list puts shallower paths first, then longer file names.`;
  return (
    base +
    folderSummary(report, language) +
    truncatedNote(report, language) +
    disclaimer(language)
  );
}

export function formatTestedShare(
  report: TestGapReport,
  language: TestGapLanguage = 'en',
): string {
  if (report.sourceCount === 0) {
    return noSource(report, language);
  }
  const percent = percentText(report.testedPercent);
  const base =
    language === 'hi'
      ? `इस project की ${report.sourceCount} source files में से ${report.testedCount} के नाम से मिलते test files हैं, यानी ${percent} percent. ${report.untestedCount} files बिना matching test के हैं, और कुल ${report.testCount} test files मिलीं।`
      : `${report.testedCount} of ${report.sourceCount} source files in this project have a matching test file by name, which is ${percent} percent. ${report.untestedCount} files have no matching test, and ${report.testCount} test files were found in total.`;
  return (
    base +
    folderSummary(report, language) +
    truncatedNote(report, language) +
    disclaimer(language)
  );
}

export function formatOrphanTests(
  report: TestGapReport,
  language: TestGapLanguage = 'en',
): string {
  if (report.testCount === 0) {
    const base =
      language === 'hi'
        ? 'इस workspace में कोई test files ही नहीं मिलीं, इसलिए orphan tests भी नहीं हैं।'
        : 'I found no test files in this workspace at all, so there are no orphan tests.';
    return base + truncatedNote(report, language) + disclaimer(language);
  }
  if (report.orphans.length === 0) {
    const base =
      language === 'hi'
        ? `कोई orphan tests नहीं हैं: सभी ${report.testCount} test files के नाम से मिलती source file है।`
        : `No orphan tests: all ${report.testCount} test files match a source file by name.`;
    return base + truncatedNote(report, language) + disclaimer(language);
  }
  const list = cappedList(report.orphans, TEST_GAP_ORPHAN_CAP, language);
  const base =
    language === 'hi'
      ? `${report.testCount} test files में से ${report.orphans.length} orphan हैं, यानी उनके नाम से मिलती कोई source file नहीं है: ${list}. ये integration tests भी हो सकते हैं, या source file का नाम बदल गया होगा।`
      : `${report.orphans.length} of ${report.testCount} test files are orphans, with no source file matching by name: ${list}. They may be integration tests, or their source file may have been renamed.`;
  return base + truncatedNote(report, language) + disclaimer(language);
}

export function formatNoWorkspaceForTestGaps(
  language: TestGapLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई workspace खुला नहीं है, इसलिए test gaps नहीं देखे जा सकते। पहले कोई folder खोलिए।'
    : 'No workspace is open, so I cannot look for test gaps. Open a folder first.';
}
