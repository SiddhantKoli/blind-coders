/**
 * Pure workspace index and deterministic retrieval — no VS Code
 * dependency, no network, no AI.
 *
 * The "ask the codebase" feature needs to answer questions out loud
 * about a workspace the user cannot see. This module builds a small
 * in-memory index (files, symbols, doc headings) from file contents
 * and ranks entries against a question with plain token scoring, so
 * the deterministic fallback answer never depends on a model or a
 * network round trip. The VS Code wiring that reads the real workspace
 * and speaks the answer lives in pairProgrammer.ts.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** One file handed to the indexer: a workspace-relative path and text. */
export interface CodebaseFile {
  path: string;
  content: string;
}

export type CodebaseEntryKind = 'file' | 'symbol' | 'doc';

/** One index entry: a file, a symbol inside a file, or a doc heading. */
export interface CodebaseEntry {
  /** Workspace-relative path, e.g. `src/auth.ts`. */
  path: string;
  /** Symbol name, file base name, or heading text. */
  name: string;
  kind: CodebaseEntryKind;
  /** 1-based line number. */
  line: number;
  /** Short plain-language summary, spoken aloud. */
  summary: string;
  /** Lower-case search tokens: name, path and summary words. */
  keywords: string[];
}

/** One ranked search result. */
export interface RankedHit {
  entry: CodebaseEntry;
  score: number;
}

// ---------------------------------------------------------------------------
// Tokenising
// ---------------------------------------------------------------------------

/** Words that carry no meaning in a question ("where do we handle …"). */
export const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'do', 'does',
  'did', 'where', 'what', 'how', 'when', 'why', 'which', 'who', 'we', 'you',
  'i', 'it', 'its', 'in', 'on', 'at', 'to', 'of', 'for', 'this', 'that',
  'these', 'those', 'with', 'by', 'and', 'or', 'from', 'as', 'about', 'into',
  'our', 'my', 'me', 'us', 'there', 'here', 'please', 'can', 'could', 'would',
  'should', 'tell', 'show', 'explain', 'codebase', 'code', 'repo',
  'repository', 'file', 'files', 'handle', 'handles', 'handled', 'handling',
]);

/** Split text into lower-case word tokens, dropping stopwords and 1-letter words. */
export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9_]+/g) ?? [])
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

/** Split an identifier or path into word tokens ("auth.ts" -> auth, ts). */
export function splitName(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1);
}

function baseName(path: string): string {
  return path.split('/').pop() ?? path;
}

function truncate(text: string, limit: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > limit ? `${clean.slice(0, limit - 1)}…` : clean;
}

// ---------------------------------------------------------------------------
// Index building
// ---------------------------------------------------------------------------

/** File extensions the indexer reads as text. */
const TEXT_EXTENSIONS = new Set([
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'json', 'md', 'txt', 'html',
  'css', 'scss', 'yml', 'yaml', 'toml', 'xml', 'sh', 'rs', 'go', 'java',
  'c', 'cpp', 'h', 'cs', 'rb', 'php', 'swift', 'kt',
]);

/** How many characters of a file the indexer reads (the rest is skipped). */
export const MAX_FILE_CHARS = 100_000;

/**
 * Secret-bearing files are never read by voice features: excerpts
 * can be sent to an AI provider, and a search preview or summary
 * could be spoken aloud. Shared by the indexer and workspace
 * search so the exclusion list can never drift between them.
 */
export function isSecretPath(path: string): boolean {
  const lower = path.replace(/\\/g, '/').toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  if (
    lower.includes('/.ssh/') || lower.startsWith('.ssh/') ||
    lower.includes('/.aws/') || lower.startsWith('.aws/') ||
    lower.includes('/.gnupg/') || lower.startsWith('.gnupg/')
  ) {
    return true;
  }
  return (
    base.startsWith('.env') ||
    base.includes('credential') ||
    base.includes('secret') ||
    base.startsWith('service-account') ||
    base.startsWith('id_rsa') ||
    base.startsWith('id_ed25519') ||
    base.startsWith('id_ecdsa') ||
    base === '.npmrc' ||
    base === '.netrc' ||
    /\.(pem|key|p12|pfx|keystore|jks)$/.test(base)
  );
}

/** Dependency / generated / VCS output: never worth searching aloud. */
export function isGeneratedPath(path: string): boolean {
  const lower = path.replace(/\\/g, '/').toLowerCase();
  return (
    lower.includes('/node_modules/') || lower.startsWith('node_modules/') ||
    lower.includes('/.git/') || lower.startsWith('.git/') ||
    lower.includes('/out/') || lower.startsWith('out/') ||
    lower.includes('/dist/') || lower.startsWith('dist/') ||
    lower.includes('/build/') || lower.startsWith('build/') ||
    lower.includes('/.vscode-test/')
  );
}

/** Is this path worth indexing? Skips binaries and generated output. */
export function isIndexablePath(path: string): boolean {
  if (isSecretPath(path) || isGeneratedPath(path)) {
    return false;
  }
  const lower = path.replace(/\\/g, '/').toLowerCase();
  const ext = lower.split('.').pop() ?? '';
  return TEXT_EXTENSIONS.has(ext);
}

interface SymbolPattern {
  kind: 'function' | 'class' | 'interface' | 'enum' | 'type' | 'variable';
  pattern: RegExp;
}

const SYMBOL_PATTERNS: SymbolPattern[] = [
  { kind: 'function', pattern: /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/ },
  { kind: 'class', pattern: /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)\b/ },
  { kind: 'interface', pattern: /^\s*(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)\b/ },
  { kind: 'enum', pattern: /^\s*(?:export\s+)?(?:const\s+)?enum\s+([A-Za-z_$][\w$]*)\b/ },
  { kind: 'type', pattern: /^\s*(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\s*=/ },
  { kind: 'function', pattern: /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/ },
  { kind: 'function', pattern: /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?function\b/ },
  { kind: 'function', pattern: /^\s*def\s+([A-Za-z_]\w*)\s*\(/ },
  { kind: 'class', pattern: /^\s*class\s+([A-Za-z_]\w*)\b/ },
];

const KIND_LABELS: Record<SymbolPattern['kind'], string> = {
  function: 'function',
  class: 'class',
  interface: 'interface',
  enum: 'enum',
  type: 'type',
  variable: 'variable',
};

/** Extract the symbols declared in one file's lines. */
const SYMBOL_STARTERS = new Set([
  'export', 'default', 'async', 'function', 'class', 'abstract',
  'interface', 'enum', 'type', 'const', 'let', 'var', 'def',
]);

export function extractSymbols(
  path: string,
  lines: string[],
): CodebaseEntry[] {
  const entries: CodebaseEntry[] = [];
  const seen = new Set<string>();
  const pathTokens = splitName(path);
  for (let i = 0; i < lines.length; i++) {
    // Quick reject: every pattern starts with one of these words, so a
    // line starting with anything else (most lines) skips all nine
    // regexes. The first word is read by hand to avoid a match alloc.
    const line = lines[i];
    let start = 0;
    while (start < line.length && (line[start] === ' ' || line[start] === '\t')) {
      start++;
    }
    let end = start;
    while (end < line.length) {
      const c = line.charCodeAt(end);
      if (!((c >= 65 && c <= 90) || (c >= 97 && c <= 122))) {
        break;
      }
      end++;
    }
    if (!SYMBOL_STARTERS.has(line.slice(start, end))) {
      continue;
    }
    for (const { kind, pattern } of SYMBOL_PATTERNS) {
      const match = lines[i].match(pattern);
      if (!match) {
        continue;
      }
      const name = match[1];
      const key = `${kind}:${name}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      entries.push({
        path,
        name,
        kind: 'symbol',
        line: i + 1,
        summary: `${KIND_LABELS[kind]} ${name}`,
        keywords: [...new Set([...splitName(name), ...pathTokens])],
      });
      break;
    }
  }
  return entries;
}

/**
 * Summarise a file from its leading comment (or, failing that, its
 * first non-empty, non-import line). Markdown files use their first
 * heading instead.
 */
export function extractFileSummary(path: string, lines: string[]): string {
  const isMarkdown = path.toLowerCase().endsWith('.md');
  const commentLines: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (commentLines.length > 0) {
        break;
      }
      continue;
    }
    if (isMarkdown) {
      if (line.startsWith('#')) {
        return truncate(line.replace(/^#+\s*/, ''), 140);
      }
      return truncate(line, 140);
    }
    if (/^(\/\/|#|\*)/.test(line)) {
      commentLines.push(line.replace(/^(\/\/|#|\*)\s?/, ''));
      if (commentLines.length >= 2) {
        break;
      }
      continue;
    }
    if (line.startsWith('/*') || line.startsWith('"""') || line.startsWith("'''")) {
      commentLines.push(line.replace(/^(\/\*|"""|''')\s?/, ''));
      continue;
    }
    if (line.startsWith('*/')) {
      break;
    }
    // A code line ends a leading comment block — the comment is the
    // summary, the code line is not.
    if (commentLines.length > 0) {
      break;
    }
    if (/^(import|export\s+.*\s+from|require\()/.test(line)) {
      continue;
    }
    return truncate(line, 140);
  }
  if (commentLines.length > 0) {
    return truncate(commentLines.join(' '), 140);
  }
  return 'No summary available.';
}

/** One index entry per Markdown heading, with its first paragraph. */
export function extractDocEntries(path: string, lines: string[]): CodebaseEntry[] {
  const entries: CodebaseEntry[] = [];
  const pathTokens = splitName(path);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].charCodeAt(0) !== 35) {
      continue; // headings start with '#'; most lines do not
    }
    const heading = lines[i].match(/^(#{1,3})\s+(.+)$/);
    if (!heading) {
      continue;
    }
    const name = heading[2].trim();
    let summary = '';
    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j].trim();
      if (!line) {
        continue;
      }
      if (line.startsWith('#')) {
        break;
      }
      summary = truncate(line.replace(/[*_`]/g, ''), 140);
      break;
    }
    entries.push({
      path,
      name,
      kind: 'doc',
      line: i + 1,
      summary: summary || name,
      keywords: [...new Set([...splitName(name), ...pathTokens])],
    });
  }
  return entries;
}

/**
 * Per-file entries from the last index build, keyed by path and
 * validated by exact content. Any keystroke invalidates the whole
 * workspace index (pairProgrammer.ts), so the next question re-reads
 * every file; without this, it also re-scanned every line of every
 * unchanged file. String equality is a fast native compare, so an
 * unchanged file costs a memcmp instead of a full symbol scan, and a
 * changed file can never be served stale entries. Bounded, oldest
 * evicted first. Returned arrays are copies; entry objects are
 * shared and treated as immutable (as the token cache below already
 * assumes).
 */
const fileEntryCache = new Map<
  string,
  { content: string; entries: CodebaseEntry[] }
>();
const FILE_ENTRY_CACHE_LIMIT = 600;

/** Build the whole workspace index from file contents. */
export function buildWorkspaceIndex(files: CodebaseFile[]): CodebaseEntry[] {
  const entries: CodebaseEntry[] = [];
  for (const file of files) {
    if (!isIndexablePath(file.path)) {
      continue;
    }
    const content = file.content.slice(0, MAX_FILE_CHARS);
    const cached = fileEntryCache.get(file.path);
    if (cached && cached.content === content) {
      // Refresh recency so hot files survive eviction.
      fileEntryCache.delete(file.path);
      fileEntryCache.set(file.path, cached);
      entries.push(...cached.entries);
      continue;
    }
    const lines = content.split('\n');
    const summary = extractFileSummary(file.path, lines);
    const fileEntries: CodebaseEntry[] = [
      {
        path: file.path,
        name: baseName(file.path),
        kind: 'file',
        line: 1,
        summary,
        keywords: [...new Set([...splitName(file.path), ...tokenize(summary)])],
      },
      ...extractSymbols(file.path, lines),
    ];
    if (file.path.toLowerCase().endsWith('.md')) {
      fileEntries.push(...extractDocEntries(file.path, lines));
    }
    fileEntryCache.delete(file.path);
    fileEntryCache.set(file.path, { content, entries: fileEntries });
    if (fileEntryCache.size > FILE_ENTRY_CACHE_LIMIT) {
      const oldest = fileEntryCache.keys().next().value;
      if (oldest !== undefined) {
        fileEntryCache.delete(oldest);
      }
    }
    entries.push(...fileEntries);
  }
  return entries;
}

// ---------------------------------------------------------------------------
// Retrieval
// ---------------------------------------------------------------------------

/** How many hits a spoken answer names. */
export const RETRIEVAL_LIMIT = 3;

/**
 * Per-entry search tokens, computed once. Scoring used to re-split
 * every entry's name, summary and path on every question — thousands
 * of entries times every ask, for values that never change.
 */
interface EntryTokens {
  nameTokens: Set<string>;
  summaryTokens: Set<string>;
  pathTokens: Set<string>;
  keywordTokens: Set<string>;
  lowerName: string;
}

const entryTokens = new WeakMap<CodebaseEntry, EntryTokens>();

function tokensFor(entry: CodebaseEntry): EntryTokens {
  let cached = entryTokens.get(entry);
  if (!cached) {
    cached = {
      nameTokens: new Set(splitName(entry.name)),
      summaryTokens: new Set(tokenize(entry.summary)),
      pathTokens: new Set(splitName(entry.path)),
      keywordTokens: new Set(entry.keywords),
      lowerName: entry.name.toLowerCase(),
    };
    entryTokens.set(entry, cached);
  }
  return cached;
}

function scoreEntry(entry: CodebaseEntry, tokens: string[]): number {
  let score = 0;
  const { nameTokens, summaryTokens, pathTokens, keywordTokens, lowerName } =
    tokensFor(entry);
  for (const token of tokens) {
    if (nameTokens.has(token)) {
      score += 10;
    } else if (lowerName.includes(token)) {
      score += 6;
    }
    if (keywordTokens.has(token)) {
      score += 3;
    }
    if (pathTokens.has(token)) {
      score += 2;
    }
    if (summaryTokens.has(token)) {
      score += 1;
    }
  }
  if (score === 0) {
    return 0;
  }
  if (tokens.length === 1 && nameTokens.has(tokens[0])) {
    score += 15;
  }
  // A symbol is a more precise answer than the file that holds it.
  if (entry.kind === 'symbol') {
    score += 3;
  } else if (entry.kind === 'doc') {
    score += 1;
  }
  return score;
}

/** Rank index entries against a question; empty when nothing matches. */
export function searchIndex(
  index: CodebaseEntry[],
  question: string,
  limit = RETRIEVAL_LIMIT,
): RankedHit[] {
  const tokens = [...new Set(tokenize(question))];
  if (tokens.length === 0 || limit <= 0) {
    return [];
  }
  // Ranking order: score, then path, then line. Exact ties keep index
  // order, exactly as the previous stable full sort did.
  const compare = (a: RankedHit, b: RankedHit): number =>
    b.score - a.score ||
    a.entry.path.localeCompare(b.entry.path) ||
    a.entry.line - b.entry.line;
  if (limit > 32) {
    return index
      .map((entry) => ({ entry, score: scoreEntry(entry, tokens) }))
      .filter((hit) => hit.score > 0)
      .sort(compare)
      .slice(0, limit);
  }
  // Spoken answers name at most a few hits, so keep only the best
  // `limit` instead of sorting every match in a 6,000-entry index.
  const best: RankedHit[] = [];
  for (const entry of index) {
    const score = scoreEntry(entry, tokens);
    if (score <= 0) {
      continue;
    }
    const hit: RankedHit = { entry, score };
    if (best.length === limit && compare(hit, best[best.length - 1]) >= 0) {
      continue; // no better than the worst kept hit (ties: earlier wins)
    }
    let at = best.length;
    while (at > 0 && compare(best[at - 1], hit) > 0) {
      at--;
    }
    best.splice(at, 0, hit);
    if (best.length > limit) {
      best.pop();
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Spoken answers (deterministic path)
// ---------------------------------------------------------------------------

/** How a hit is named aloud: "auth.js, line 1". */
export function describeHit(hit: RankedHit): string {
  const { entry } = hit;
  return `${baseName(entry.path)}, line ${entry.line}`;
}

/**
 * Render ranked hits as one short spoken answer, ending with the
 * follow-up that actually navigates ("say go there to jump to it").
 */
export function formatRetrievalAnswer(
  question: string,
  hits: RankedHit[],
): string {
  if (hits.length === 0) {
    return (
      `I couldn't find anything about ${question} in this workspace. ` +
      `Try different words, or say walk me through this repo for an overview.`
    );
  }
  const top = hits[0];
  const detail = top.entry.kind === 'symbol' || top.entry.kind === 'doc'
    ? `${top.entry.summary}`
    : top.entry.summary;
  let answer = `Found in ${describeHit(top)} — ${detail}.`;
  if (hits.length > 1) {
    const others = hits
      .slice(1)
      .map((hit) => describeHit(hit))
      .join(', ');
    answer += ` Also ${others}.`;
  }
  answer += ' Say go there to jump to it.';
  return answer;
}

/** Describe one file: its summary plus the symbols it defines. */
export function formatFileDescription(
  fileEntry: CodebaseEntry,
  symbols: CodebaseEntry[],
): string {
  const shown = symbols.slice(0, 10);
  const listed = shown
    .map((s) => `${s.summary}, line ${s.line}`)
    .join('; ');
  const extra =
    symbols.length > shown.length
      ? ` And ${symbols.length - shown.length} more.`
      : '';
  const defines = symbols.length === 0
    ? 'It defines no symbols I can list.'
    : `It defines ${listed}.${extra}`;
  return `${baseName(fileEntry.path)} — ${fileEntry.summary} ${defines}`;
}

/** The entries of one file: its file entry plus its symbols. */
export function entriesForFile(
  index: CodebaseEntry[],
  path: string,
): { fileEntry?: CodebaseEntry; symbols: CodebaseEntry[] } {
  return {
    fileEntry: index.find((e) => e.path === path && e.kind === 'file'),
    symbols: index.filter((e) => e.path === path && e.kind === 'symbol'),
  };
}

/**
 * A spoken tour of the whole repo: file/symbol counts, where the code
 * lives, and what the README says the project is.
 */
export function summarizeWorkspace(index: CodebaseEntry[]): string {
  const files = index.filter((e) => e.kind === 'file');
  const symbols = index.filter((e) => e.kind === 'symbol');
  if (files.length === 0) {
    return 'This workspace looks empty — no files indexed.';
  }
  const byDir = new Map<string, number>();
  for (const file of files) {
    const dir = file.path.includes('/') ? file.path.split('/')[0] : '(root)';
    byDir.set(dir, (byDir.get(dir) ?? 0) + 1);
  }
  const topDirs = [...byDir.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([dir, count]) => `${dir} (${count} file${count === 1 ? '' : 's'})`)
    .join(', ');
  const readme = files.find((f) => /readme\.md$/i.test(f.path));
  const readmePart = readme
    ? ` The readme says: ${readme.summary}`
    : '';
  return (
    `This repo has ${files.length} files and ${symbols.length} symbols. ` +
    `Most of the code lives in ${topDirs}.${readmePart} ` +
    `Ask the codebase about anything in it, for example where do we handle login.`
  );
}
