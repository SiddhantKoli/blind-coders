/**
 * Gitignore checker — pure TypeScript, no VS Code dependency.
 *
 * Three jobs, all read-only:
 *  1. A small gitignore pattern matcher (negation `!`, directory
 *     patterns `node_modules/`, `**`, anchored `/dist`, `*`, `?`,
 *     character classes, nested .gitignore files). This is the
 *     fallback estimate for when `git check-ignore` cannot run;
 *     the handler prefers real git and labels this an estimate.
 *     Known simplification: git cannot re-include a file whose
 *     parent directory is excluded (`logs/` + `!logs/keep.txt`
 *     stays ignored in git); this matcher lets the later negation
 *     win, so that one shape can disagree with git.
 *  2. Grouping a workspace's ignore patterns for a spoken summary
 *     (dependencies, env/secrets, build output, logs, OS files…).
 *  3. Spotting secret-looking paths among tracked files, by name
 *     only — file contents are never read here.
 *
 * Plus parsers for `git check-ignore -v --non-matching` and
 * `git ls-files` output, and the spoken answers in English and
 * Hindi (Hinglish, like the coverage reader).
 */

export type GitignoreLanguage = 'en' | 'hi';

export interface GitignoreRule {
  /** The pattern exactly as written (negation `!` included). */
  pattern: string;
  /** Pattern body: no leading `!` or `/`, no trailing `/`. */
  body: string;
  negated: boolean;
  dirOnly: boolean;
  anchored: boolean;
  /** Where the pattern came from, e.g. ".gitignore" or "sub/.gitignore". */
  source: string;
  /** 1-based line number in the source file. */
  line: number;
  /** Directory the source .gitignore sits in ("" for the root). */
  base: string;
}

export interface IgnoreMatch {
  ignored: boolean;
  /** The last matching rule, if any (may be a negation). */
  rule?: GitignoreRule;
}

/** Parse one .gitignore file's text into rules. */
export function parseGitignore(text: string, source: string): GitignoreRule[] {
  const slash = source.lastIndexOf('/');
  const base = slash >= 0 ? source.slice(0, slash) : '';
  const rules: GitignoreRule[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    let raw = lines[i].replace(/\s+$/, '');
    if (!raw.trim() || raw.startsWith('#')) {
      continue;
    }
    let negated = false;
    if (raw.startsWith('\\#') || raw.startsWith('\\!')) {
      raw = raw.slice(1);
    } else if (raw.startsWith('!')) {
      negated = true;
      raw = raw.slice(1);
    }
    if (!raw) {
      continue;
    }
    const pattern = (negated ? '!' : '') + raw;
    let body = raw;
    const dirOnly = body.endsWith('/');
    if (dirOnly) {
      body = body.slice(0, -1);
    }
    let anchored = false;
    if (body.startsWith('/')) {
      anchored = true;
      body = body.slice(1);
    } else if (body.includes('/')) {
      // A slash anywhere but the end anchors the pattern to the
      // directory holding this .gitignore (gitignore(5)).
      anchored = true;
    }
    if (!body) {
      continue;
    }
    rules.push({
      pattern,
      body,
      negated,
      dirOnly,
      anchored,
      source,
      line: i + 1,
      base,
    });
  }
  return rules;
}

/** Compile a gitignore glob body to an anchored RegExp. */
export function globToRegex(body: string): RegExp {
  let out = '^';
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (ch === '*') {
      if (body[i + 1] === '*') {
        // `**/` — zero or more directories.
        if (body[i + 2] === '/') {
          out += '(?:[^/]+/)*';
          i += 3;
          continue;
        }
        // Trailing `/**` — everything inside, not the dir itself.
        if (i > 0 && body[i - 1] === '/' && i + 2 === body.length) {
          out = out.slice(0, -1) + '/.+';
          i += 2;
          continue;
        }
        if (body.length === 2) {
          out += '.*';
          i += 2;
          continue;
        }
        // Other `**` runs behave like a single `*` in git.
        out += '[^/]*';
        i += 2;
        continue;
      }
      out += '[^/]*';
      i += 1;
      continue;
    }
    if (ch === '/') {
      // `/**/` — zero or more directories between two names.
      if (body.slice(i, i + 4) === '/**/') {
        out += '/(?:[^/]+/)*';
        i += 4;
        continue;
      }
      out += '/';
      i += 1;
      continue;
    }
    if (ch === '?') {
      out += '[^/]';
      i += 1;
      continue;
    }
    if (ch === '[') {
      let j = i + 1;
      if (body[j] === '!' || body[j] === '^') {
        j += 1;
      }
      if (body[j] === ']') {
        j += 1;
      }
      while (j < body.length && body[j] !== ']') {
        j += 1;
      }
      if (j >= body.length) {
        out += '\\[';
        i += 1;
        continue;
      }
      let cls = body.slice(i + 1, j);
      if (cls.startsWith('!')) {
        cls = '^' + cls.slice(1);
      }
      out += `[${cls.replace(/\\/g, '\\\\')}]`;
      i = j + 1;
      continue;
    }
    if (ch === '\\' && i + 1 < body.length) {
      out += body[i + 1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      i += 2;
      continue;
    }
    out += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    i += 1;
  }
  return new RegExp(out + '$');
}

function ruleMatches(rule: GitignoreRule, path: string, isDir: boolean): boolean {
  let rel = path;
  if (rule.base) {
    if (!rel.startsWith(rule.base + '/')) {
      return false;
    }
    rel = rel.slice(rule.base.length + 1);
  }
  const segments = rel.split('/');
  const regex = globToRegex(rule.body);
  if (rule.anchored) {
    // A match on any leading prefix ignores everything under it:
    // `/dist` ignores `dist/app.js` as well as `dist` itself.
    for (let end = 1; end <= segments.length; end++) {
      if (!regex.test(segments.slice(0, end).join('/'))) {
        continue;
      }
      if (end < segments.length) {
        return true; // matched a parent directory
      }
      return !rule.dirOnly || isDir;
    }
    return false;
  }
  // No slash: the pattern matches a name at any depth, and matching
  // a directory name ignores everything under that directory.
  for (let at = 0; at < segments.length; at++) {
    if (!regex.test(segments[at])) {
      continue;
    }
    if (at < segments.length - 1) {
      return true;
    }
    return !rule.dirOnly || isDir;
  }
  return false;
}

/**
 * Would these rules ignore `path` (workspace-relative, `/`-separated)?
 * The last matching rule wins, so a later `!keep.log` un-ignores.
 */
export function matchGitignore(
  rules: GitignoreRule[],
  path: string,
  isDir = false,
): IgnoreMatch {
  let rel = path.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\//, '');
  if (rel.endsWith('/')) {
    isDir = true;
    rel = rel.slice(0, -1);
  }
  if (!rel) {
    return { ignored: false };
  }
  let winner: GitignoreRule | undefined;
  for (const rule of rules) {
    if (ruleMatches(rule, rel, isDir)) {
      winner = rule;
    }
  }
  return { ignored: !!winner && !winner.negated, rule: winner };
}

// --- Grouping patterns for the spoken summary ---------------------------

export type PatternGroup =
  | 'dependencies'
  | 'secrets'
  | 'build'
  | 'logs'
  | 'os'
  | 'editor'
  | 'caches'
  | 'coverage'
  | 'other';

const GROUP_ORDER: PatternGroup[] = [
  'dependencies',
  'secrets',
  'build',
  'logs',
  'os',
  'editor',
  'caches',
  'coverage',
  'other',
];

const GROUP_LABELS: Record<PatternGroup, { en: string; hi: string }> = {
  dependencies: { en: 'dependencies', hi: 'dependencies' },
  secrets: { en: 'env and secrets', hi: 'env aur secrets' },
  build: { en: 'build output', hi: 'build output' },
  logs: { en: 'logs', hi: 'logs' },
  os: { en: 'OS files', hi: 'OS files' },
  editor: { en: 'editor files', hi: 'editor files' },
  caches: { en: 'caches', hi: 'caches' },
  coverage: { en: 'test and coverage output', hi: 'test aur coverage output' },
  other: { en: 'other patterns', hi: 'baaki patterns' },
};

/** Which spoken group one pattern belongs to. */
export function classifyPattern(pattern: string): PatternGroup {
  const body = pattern
    .replace(/^!/, '')
    .replace(/^\//, '')
    .replace(/\/$/, '')
    .toLowerCase();
  const name = body.split('/').pop() ?? body;
  if (
    /(^|\/)\.env($|\.)/.test(body) ||
    /\.(pem|key|p12|pfx|keystore|jks)$/.test(name) ||
    /^(id_rsa|id_dsa|id_ecdsa|id_ed25519)/.test(name) ||
    /(secret|credential)/.test(name) ||
    ['.npmrc', '.pypirc', '.netrc'].includes(name)
  ) {
    return 'secrets';
  }
  if (
    [
      'node_modules',
      'vendor',
      'bower_components',
      '.venv',
      'venv',
      '__pypackages__',
      'pods',
      '.terraform',
    ].includes(name)
  ) {
    return 'dependencies';
  }
  if (
    [
      'dist',
      'build',
      'out',
      'target',
      'bin',
      'obj',
      '.next',
      '.nuxt',
      '.output',
      'release',
      '.angular',
    ].includes(name) ||
    /\.(apk|aab|exe|dll|so|dylib|o|class)$/.test(name)
  ) {
    return 'build';
  }
  if (/\.log(\.|$|\*)/.test(name) || name === 'logs' || name === 'log') {
    return 'logs';
  }
  if (
    [
      '.ds_store',
      'thumbs.db',
      'desktop.ini',
      'ehthumbs.db',
      '.spotlight-v100',
      '.trashes',
      '$recycle.bin',
    ].includes(name)
  ) {
    return 'os';
  }
  if (
    ['.vscode', '.idea', '.project', '.settings', '.classpath', '.fleet'].includes(
      name,
    ) ||
    /\.(swp|swo|iml)$/.test(name) ||
    name.endsWith('~')
  ) {
    return 'editor';
  }
  if (
    [
      '__pycache__',
      '.cache',
      '.pytest_cache',
      '.mypy_cache',
      '.ruff_cache',
      '.parcel-cache',
      '.turbo',
      '.eslintcache',
      '.gradle',
    ].includes(name) ||
    /\.py[co]$/.test(name)
  ) {
    return 'caches';
  }
  if (
    ['coverage', '.coverage', 'htmlcov', 'test-results', 'playwright-report', '.nyc_output'].includes(
      name,
    )
  ) {
    return 'coverage';
  }
  return 'other';
}

export interface PatternGroupSummary {
  group: PatternGroup;
  patterns: string[];
}

/** Group rules (negations excluded) in spoken order. */
export function groupPatterns(rules: GitignoreRule[]): PatternGroupSummary[] {
  const byGroup = new Map<PatternGroup, string[]>();
  for (const rule of rules) {
    if (rule.negated) {
      continue;
    }
    const group = classifyPattern(rule.pattern);
    const list = byGroup.get(group) ?? [];
    if (!list.includes(rule.pattern)) {
      list.push(rule.pattern);
    }
    byGroup.set(group, list);
  }
  return GROUP_ORDER.filter((group) => byGroup.has(group)).map((group) => ({
    group,
    patterns: byGroup.get(group) ?? [],
  }));
}

// --- Secret-looking tracked paths (names only) --------------------------

const SAFE_ENV_SUFFIX = /\.(example|sample|template|dist|default)$/;

/** Why a path looks secret, or undefined when it does not. */
export function secretPathReason(path: string): string | undefined {
  const name = (path.split('/').pop() ?? path).toLowerCase();
  if (name === '.env' || (name.startsWith('.env.') && !SAFE_ENV_SUFFIX.test(name))) {
    return 'env file';
  }
  if (/^id_(rsa|dsa|ecdsa|ed25519)$/.test(name)) {
    return 'private key';
  }
  if (/\.(pem|key|p12|pfx|keystore|jks)$/.test(name) && !name.endsWith('.pub')) {
    return 'key file';
  }
  if (
    name === 'credentials' ||
    name === 'credentials.json' ||
    /^service-account.*\.json$/.test(name) ||
    /^secrets?\.(json|ya?ml|toml)$/.test(name)
  ) {
    return 'credentials file';
  }
  if (['.npmrc', '.pypirc', '.netrc'].includes(name)) {
    return 'config that can hold tokens';
  }
  return undefined;
}

export interface TrackedSecret {
  path: string;
  reason: string;
}

/** Secret-looking paths among tracked files, capped for speech. */
export function findTrackedSecrets(
  trackedPaths: string[],
  cap = 8,
): { secrets: TrackedSecret[]; total: number; checked: number } {
  const found: TrackedSecret[] = [];
  for (const path of trackedPaths) {
    const reason = secretPathReason(path);
    if (reason) {
      found.push({ path, reason });
    }
  }
  return {
    secrets: found.slice(0, cap),
    total: found.length,
    checked: trackedPaths.length,
  };
}

// --- git CLI output parsers ---------------------------------------------

export interface CheckIgnoreResult {
  ignored: boolean;
  negated: boolean;
  pattern?: string;
  source?: string;
  line?: number;
  path?: string;
}

/**
 * Parse `git check-ignore -v --non-matching -- <path>` output:
 * `<source>:<line>:<pattern>\t<path>`, or `::\t<path>` when nothing
 * matches. A `!` pattern means explicitly un-ignored. Note git
 * exits 1 when the path is not ignored — the output still parses.
 */
export function parseCheckIgnoreVerbose(
  output: string,
): CheckIgnoreResult | undefined {
  const first = output.split(/\r?\n/).find((line) => line.includes('\t'));
  if (!first) {
    return undefined;
  }
  const tab = first.indexOf('\t');
  const left = first.slice(0, tab);
  const path = first.slice(tab + 1);
  if (left === '::' || left === '') {
    return { ignored: false, negated: false, path };
  }
  const match = /^(.+?):(\d+):(.*)$/.exec(left);
  if (!match) {
    return undefined;
  }
  const pattern = match[3];
  const negated = pattern.startsWith('!');
  return {
    ignored: !negated,
    negated,
    pattern,
    source: match[1],
    line: Number(match[2]),
    path,
  };
}

/** Parse `git ls-files` output into paths. */
export function parseLsFiles(output: string): string[] {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

// --- Spoken target names --------------------------------------------------

const THIS_FILE_WORDS = new Set([
  'this',
  'this file',
  'the current file',
  'current file',
  'it',
  'that',
  'that file',
  'yeh file',
  'is file',
  'yeh',
]);

export function isThisFileTarget(raw: string): boolean {
  return THIS_FILE_WORDS.has(raw.trim().toLowerCase());
}

/**
 * Turn a spoken name into a safe workspace-relative path:
 * "dot env" / "env file" -> ".env", "node modules" ->
 * "node_modules", "auth dot js" -> "auth.js",
 * "src slash auth dot js" -> "src/auth.js". Returns undefined for
 * anything unsafe to hand to git (leading `-`, `..`, absolute
 * paths, shell-ish characters) — the caller refuses out loud.
 */
export function normalizeSpokenTarget(raw: string): string | undefined {
  let text = raw.trim().toLowerCase().replace(/^["']|["']$/g, '');
  text = text.replace(/^(?:the|a|an)\s+/, '');
  if (text === 'env' || text === 'env file' || text === 'dot env file') {
    return '.env';
  }
  if (text === 'node modules') {
    return 'node_modules';
  }
  if (text === 'gitignore' || text === 'git ignore') {
    return '.gitignore';
  }
  text = text.replace(/\s+(?:file|folder|directory)$/, '');
  if (text === 'env') {
    return '.env';
  }
  const tokens = text.split(/\s+/).filter(Boolean);
  let joined = '';
  for (const token of tokens) {
    if (token === 'dot') {
      joined += '.';
    } else if (token === 'slash') {
      joined += '/';
    } else if (token === 'underscore') {
      joined += '_';
    } else if (token === 'hyphen' || token === 'dash') {
      joined += '-';
    } else {
      if (joined && !/[._/-]$/.test(joined)) {
        joined += '-';
      }
      joined += token;
    }
  }
  const target = joined.replace(/\/$/, '');
  if (
    !target ||
    target.length > 200 ||
    target.startsWith('-') ||
    target.startsWith('/') ||
    target.includes('..') ||
    target.includes('//') ||
    target.includes('\\') ||
    !/^[A-Za-z0-9._][A-Za-z0-9._/-]*$/.test(target)
  ) {
    return undefined;
  }
  return target;
}

// --- Spoken answers -------------------------------------------------------

/** Shorten a pattern source for speech (global ignore files etc.). */
export function displaySource(source: string): string {
  if (source.endsWith('/.git/info/exclude')) {
    return '.git/info/exclude';
  }
  if (source.startsWith('/') || /^[A-Za-z]:[\\/]/.test(source)) {
    const parts = source.replace(/\\/g, '/').split('/').filter(Boolean);
    return parts.slice(-2).join('/');
  }
  return source;
}

export interface CheckAnswer {
  target: string;
  ignored: boolean;
  negated?: boolean;
  pattern?: string;
  source?: string;
  line?: number;
  /** Already tracked by git: ignore rules no longer protect it. */
  tracked?: boolean;
  /** Pure-matcher fallback; must be labelled an estimate. */
  estimate?: boolean;
  estimateReason?: string;
}

export function formatCheckAnswer(
  answer: CheckAnswer,
  language: GitignoreLanguage = 'en',
): string {
  const { target, pattern } = answer;
  const where =
    answer.source && answer.line
      ? language === 'hi'
        ? `${displaySource(answer.source)} ki line ${answer.line} par`
        : `in ${displaySource(answer.source)} line ${answer.line}`
      : '';
  const estimate = answer.estimate
    ? language === 'hi'
      ? `Yeh sirf ek estimate hai${answer.estimateReason ? `, kyunki ${answer.estimateReason}` : ''}. `
      : `This is only an estimate${answer.estimateReason ? `, because ${answer.estimateReason}` : ''}. `
    : '';
  if (language === 'hi') {
    if (answer.tracked) {
      return (
        `${estimate}Dhyaan do: ${target} pehle se git mein tracked hai, ` +
        `isliye ignore rules use commit hone se nahi rokenge` +
        (pattern ? `, chahe pattern "${pattern}" ${where} match karta ho` : '') +
        `. Use git se hatana hoga, sirf gitignore mein daalna kaafi nahi hai.`
      );
    }
    if (answer.ignored) {
      return (
        `${estimate}Haan, ${target} ignored hai. Pattern "${pattern}" ${where} ` +
        `use match karta hai, isliye git use commit nahi karega jab tak force-add na karo.`
      );
    }
    if (answer.negated && pattern) {
      return (
        `${estimate}Nahi, ${target} ignored nahi hai. Pattern "${pattern}" ${where} ` +
        `use khaas taur par un-ignore karta hai, isliye git use commit kar sakta hai.`
      );
    }
    return (
      `${estimate}Nahi, ${target} ignored nahi hai. Koi gitignore pattern use ` +
      `match nahi karta, isliye git use commit kar sakta hai.`
    );
  }
  if (answer.tracked) {
    return (
      `${estimate}Careful: ${target} is already tracked by git, so ignore ` +
      `rules will not stop it being committed` +
      (pattern ? `, even though pattern "${pattern}" ${where} matches it` : '') +
      `. It would need removing from git, not just adding to gitignore.`
    );
  }
  if (answer.ignored) {
    return (
      `${estimate}Yes, ${target} is ignored. Pattern "${pattern}" ${where} ` +
      `matches it, so git will not commit it unless it is force-added.`
    );
  }
  if (answer.negated && pattern) {
    return (
      `${estimate}No, ${target} is not ignored. Pattern "${pattern}" ${where} ` +
      `explicitly un-ignores it, so git can commit it.`
    );
  }
  return (
    `${estimate}No, ${target} is not ignored. No gitignore pattern matches ` +
    `it, so git can commit it.`
  );
}

export function formatNoGitignore(
  language: GitignoreLanguage = 'en',
): string {
  return language === 'hi'
    ? 'Is workspace mein koi .gitignore file nahi mili, isliye kuch bhi ignore nahi ho raha hai. Dependencies, env files aur build output sab commit ho sakte hain.'
    : 'I found no .gitignore file in this workspace, so nothing is being ignored. Dependencies, env files and build output can all be committed.';
}

export function formatGitignoreSummary(
  rules: GitignoreRule[],
  fileCount: number,
  language: GitignoreLanguage = 'en',
): string {
  if (rules.length === 0) {
    return formatNoGitignore(language);
  }
  const groups = groupPatterns(rules);
  const exceptions = rules.filter((rule) => rule.negated).length;
  const parts = groups.map(({ group, patterns }) => {
    const shown = patterns.slice(0, 3).join(', ');
    const more = patterns.length - 3;
    const moreText =
      more > 0
        ? language === 'hi'
          ? `, aur ${more} aur`
          : `, and ${more} more`
        : '';
    return `${GROUP_LABELS[group][language]} ${patterns.length} (${shown}${moreText})`;
  });
  const files =
    fileCount > 1
      ? language === 'hi'
        ? ` ${fileCount} gitignore files mein`
        : ` across ${fileCount} gitignore files`
      : '';
  const exceptionText =
    exceptions > 0
      ? language === 'hi'
        ? ` ${exceptions} exception ${exceptions === 1 ? 'pattern hai' : 'patterns hain'} jo ! se shuru hote hain.`
        : ` Plus ${exceptions} exception ${exceptions === 1 ? 'pattern' : 'patterns'} starting with !.`
      : '';
  if (language === 'hi') {
    return (
      `Gitignore${files} kul ${rules.length} patterns cover karta hai: ` +
      `${parts.join('; ')}.${exceptionText}`
    );
  }
  return (
    `Gitignore covers ${rules.length} patterns${files}: ` +
    `${parts.join('; ')}.${exceptionText}`
  );
}

export function formatTrackedSecrets(
  result: { secrets: TrackedSecret[]; total: number; checked: number },
  language: GitignoreLanguage = 'en',
): string {
  if (result.total === 0) {
    return language === 'hi'
      ? `Achhi khabar: koi secret jaisi file git mein tracked nahi hai. Maine ${result.checked} tracked files ke sirf naam check kiye, contents nahi padhe.`
      : `Good news: no secret-looking files are tracked by git. I checked the names of ${result.checked} tracked files only, never their contents.`;
  }
  const names = result.secrets.map((secret) => secret.path).join(', ');
  const more = result.total - result.secrets.length;
  const moreText =
    more > 0
      ? language === 'hi'
        ? `, aur ${more} aur`
        : `, and ${more} more`
      : '';
  if (language === 'hi') {
    return (
      `Warning: ${result.total} secret jaisi ${result.total === 1 ? 'file' : 'files'} ` +
      `git mein tracked ${result.total === 1 ? 'hai' : 'hain'}: ${names}${moreText}. ` +
      `Repo access wala koi bhi inhe padh sakta hai. Inhe git se hatao aur inke secrets rotate karo. ` +
      `Maine sirf naam check kiye hain, contents nahi padhe.`
    );
  }
  return (
    `Warning: ${result.total} secret-looking ${result.total === 1 ? 'file is' : 'files are'} ` +
    `tracked by git: ${names}${moreText}. Anyone with repo access can read ` +
    `${result.total === 1 ? 'it' : 'them'}. Remove ${result.total === 1 ? 'it' : 'them'} ` +
    `from git and rotate the secrets inside. I checked names only, never contents.`
  );
}

export function formatNoWorkspace(language: GitignoreLanguage = 'en'): string {
  return language === 'hi'
    ? 'Koi folder open nahi hai, isliye main gitignore check nahi kar sakta.'
    : 'No folder is open, so I cannot check gitignore.';
}

export function formatNoEditor(language: GitignoreLanguage = 'en'): string {
  return language === 'hi'
    ? 'Koi file open nahi hai. Ek file kholo, ya naam bolo, jaise "kya .env ignored hai".'
    : 'No file is open. Open a file, or name one, like "is .env ignored".';
}

export function formatBadTarget(
  raw: string,
  language: GitignoreLanguage = 'en',
): string {
  return language === 'hi'
    ? `Main "${raw}" ko ek file naam ki tarah nahi samajh paya. Naam aise bolo: "kya .env ignored hai" ya "kya node modules commit hoga".`
    : `I could not read "${raw}" as a file name. Try naming it like "is .env ignored" or "would node modules be committed".`;
}

export function formatTrackedSecretsNoGit(
  language: GitignoreLanguage = 'en',
): string {
  return language === 'hi'
    ? 'Main tracked secrets check nahi kar paya, kyunki yeh folder git repository nahi lagta ya git available nahi hai. Bina git ke main nahi bata sakta ki kaunsi files tracked hain.'
    : 'I could not check tracked secrets, because this folder does not look like a git repository or git is not available. Without git I cannot tell which files are tracked.';
}

export function formatOutsideWorkspace(
  language: GitignoreLanguage = 'en',
): string {
  return language === 'hi'
    ? 'Open file is workspace ke bahar hai, isliye is gitignore se uska koi lena-dena nahi hai.'
    : 'The open file is outside this workspace, so this gitignore does not apply to it.';
}
