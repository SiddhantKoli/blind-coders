/**
 * Voice file explorer — pure TypeScript, no VS Code dependency.
 *
 * Everything a blind user needs to navigate files by ear that can be
 * decided without touching the disk lives here, so it is unit-testable
 * with plain node: fuzzy file-name matching for "open file …" (the
 * spoken name is rarely the exact name — "read me", "auth js",
 * "usercard", a typo), spoken-path normalisation for create/rename
 * ("src slash utils slash helper dot ts"), path safety validation
 * (nothing outside the workspace, no Windows reserved names, never
 * .git or node_modules), the recent-files list shape persisted in
 * workspaceState, and the spoken formatting for lists.
 *
 * The VS Code side (reading directories, proposing a create/rename/
 * delete and only acting on a spoken yes) is fileExplorerHandlers.ts.
 */

/** One entry in a spoken directory listing. */
export interface FileEntry {
  name: string;
  /** Workspace-relative path with forward slashes ("src/auth.js"). */
  relativePath: string;
  kind: 'file' | 'folder' | 'link';
}

/** One remembered recent file, persisted in workspaceState. */
export interface RecentFile {
  /** Document URI string (vscode.Uri.toString()), for reopening. */
  uri: string;
  /** Workspace-relative path label for speech ("src/auth.js"). */
  label: string;
  /** When it was last opened (epoch ms). */
  at: number;
}

/** workspaceState key the handler persists recent files under. */
export const RECENT_FILES_STATE_KEY = 'blindCoders.recentFiles';

/** How many recent files are remembered (spoken list caps lower). */
export const MAX_RECENT_FILES = 20;

/** Most entries one spoken listing names before counting the rest. */
export const MAX_SPOKEN_ENTRIES = 20;

/** A create/rename/delete proposal stops being answerable after this. */
export const FILE_OPERATION_CONFIRM_TTL_MS = 120_000;

/** Is a pending file-operation proposal too old to confirm? */
export function isFileOperationExpired(
  proposedAt: number,
  now: number,
): boolean {
  return now - proposedAt > FILE_OPERATION_CONFIRM_TTL_MS;
}

/** Base name of a forward-slash relative path. */
export function baseNameOf(relativePath: string): string {
  const parts = relativePath.split('/').filter(Boolean);
  return parts[parts.length - 1] ?? relativePath;
}

/** Parent folder of a relative path ('' for a root-level file). */
export function parentPathOf(relativePath: string): string {
  const parts = relativePath.split('/').filter(Boolean);
  return parts.slice(0, -1).join('/');
}

const KNOWN_EXTENSIONS = new Set([
  'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'json', 'md', 'txt', 'html',
  'htm', 'css', 'scss', 'py', 'java', 'c', 'h', 'cpp', 'cs', 'go', 'rs',
  'rb', 'php', 'swift', 'kt', 'dart', 'yml', 'yaml', 'toml', 'xml', 'csv',
  'sh', 'sql', 'vue', 'svelte',
]);

/**
 * Turn a spoken file name into a real relative path:
 * "src slash utils slash helper dot ts" -> "src/utils/helper.ts",
 * "my notes dot md" -> "my-notes.md", "user underscore card dot tsx"
 * -> "user_card.tsx", "notes md" -> "notes.md" (a trailing known
 * extension word joins with a dot). Remaining spaces become hyphens —
 * a spoken name with literal spaces is almost never what was meant,
 * and the proposal is read back before anything is created, so the
 * user hears the exact name and can say no.
 */
export function normalizeSpokenFileName(raw: string): string {
  let text = raw
    .trim()
    .toLowerCase()
    .replace(/^[\"']|[\"']$/g, '')
    .replace(/\s+/g, ' ');
  text = text
    .replace(/\s+(?:slash|forward slash)\s+/g, '/')
    .replace(/\s+(?:dot|point)\s+/g, '.')
    .replace(/\s+underscore\s+/g, '_')
    .replace(/\s+(?:dash|hyphen)\s+/g, '-');
  // A trailing spoken extension ("notes md") joins with a dot, but
  // only when the name has no dot yet — "auth.test js" is left for
  // the hyphen rule rather than guessed at.
  const tokens = text.split(' ');
  if (
    tokens.length > 1 &&
    !text.includes('.') &&
    KNOWN_EXTENSIONS.has(tokens[tokens.length - 1])
  ) {
    text = `${tokens.slice(0, -1).join(' ')}.${tokens[tokens.length - 1]}`;
  }
  return text
    .replace(/\s+/g, '-')
    .replace(/-+\./g, '.')
    .replace(/\.-+/g, '.')
    .replace(/\/-+/g, '/')
    .replace(/-+\//g, '/')
    .replace(/^\.\//, '')
    .replace(/\/+$/, '');
}

/**
 * Canonical form of a spoken open/delete/rename query for matching:
 * lower-cased, "dot"/"slash" words become punctuation, a trailing
 * extension word joins ("auth js" -> "auth.js"). Spaces otherwise
 * stay — scoring compares a compact (space-free) form too, so
 * "read me" still finds README.md.
 */
export function normalizeFileQuery(raw: string): string {
  let text = raw
    .trim()
    .toLowerCase()
    .replace(/^[\"']|[\"']$/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 200);
  text = text
    .replace(/\s+(?:slash|forward slash)\s+/g, '/')
    .replace(/\s+(?:dot|point)\s+/g, '.');
  const tokens = text.split(' ');
  if (
    tokens.length > 1 &&
    !text.includes('.') &&
    !text.includes('/') &&
    KNOWN_EXTENSIONS.has(tokens[tokens.length - 1])
  ) {
    text = `${tokens.slice(0, -1).join(' ')}.${tokens[tokens.length - 1]}`;
  }
  return text;
}

function compact(text: string): string {
  return text.replace(/[\s\-_]+/g, '');
}

function stemOf(base: string): string {
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(0, dot) : base;
}

/** Classic Levenshtein distance, capped early for long strings. */
function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 3) {
    return 99;
  }
  // A swapped pair of letters ("auht" for "auth") is one typo, not
  // two — plain Levenshtein would charge it double.
  if (a.length === b.length) {
    const diffs = [...a].flatMap((ch, i) => (ch === b[i] ? [] : [i]));
    if (
      diffs.length === 2 &&
      diffs[1] === diffs[0] + 1 &&
      a[diffs[0]] === b[diffs[1]] &&
      a[diffs[1]] === b[diffs[0]]
    ) {
      return 1;
    }
  }
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length];
}

/** Is every character of `needle` in `haystack`, in order? */
function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (const ch of haystack) {
    if (ch === needle[i]) {
      i++;
      if (i === needle.length) {
        return true;
      }
    }
  }
  return i === needle.length;
}

/** Longest run of query characters that appear consecutively. */
function longestConsecutiveRun(needle: string, haystack: string): number {
  let best = 0;
  for (let start = 0; start < needle.length; start++) {
    for (let end = start + best + 1; end <= needle.length; end++) {
      if (haystack.includes(needle.slice(start, end))) {
        best = end - start;
      } else {
        break;
      }
    }
  }
  return best;
}

/**
 * Score one candidate path against a spoken query (higher is better,
 * 0 is no match). Exact name/stem matches dominate so "auth" opens
 * auth.js, never auth.test.js; compact comparison makes "read me"
 * and "usercard" find README.md and user-card.tsx; subsequence and
 * small-edit-distance matches cover partial names and typos.
 */
export function scoreFileMatch(query: string, relativePath: string): number {
  const q = normalizeFileQuery(query);
  if (!q) {
    return 0;
  }
  const rel = relativePath.replace(/\\/g, '/').toLowerCase();
  const base = baseNameOf(rel);
  const stem = stemOf(base);
  const qCompact = compact(q);
  let score = 0;
  const consider = (value: number) => {
    score = Math.max(score, value);
  };
  if (rel === q) {
    consider(1000);
  }
  if (base === q) {
    consider(960);
  }
  if (stem === q) {
    consider(920);
  }
  if (compact(base) === qCompact) {
    consider(910);
  }
  if (compact(stem) === qCompact) {
    consider(900);
  }
  if (base.startsWith(q)) {
    consider(820 - Math.min(120, (base.length - q.length) * 10));
  }
  if (stem.startsWith(q)) {
    consider(800 - Math.min(120, (stem.length - q.length) * 10));
  }
  if (compact(stem).startsWith(qCompact)) {
    consider(790 - Math.min(120, (compact(stem).length - qCompact.length) * 10));
  }
  if (base.includes(q)) {
    consider(720);
  }
  if (stem.includes(q)) {
    consider(700);
  }
  if (rel.includes(q.replace(/\s+/g, '/'))) {
    consider(660);
  }
  if (rel.includes(q)) {
    consider(640);
  }
  const tokens = q.split(/[\s/]+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((token) => rel.includes(token))) {
    consider(620);
    // "src auth": the last word is the file, the rest its folder —
    // an exact stem in that folder beats a longer sibling there.
    const last = tokens[tokens.length - 1];
    const folders = rel.split('/').slice(0, -1);
    if (
      tokens.slice(0, -1).every((token) => folders.includes(token)) &&
      (last === stem || compact(last) === compact(stem))
    ) {
      consider(880);
    }
    if (
      tokens.slice(0, -1).every((token) => folders.includes(token)) &&
      last === base
    ) {
      consider(940);
    }
  }
  // Typo tolerance: a small edit distance from the stem or base name.
  for (const candidate of [compact(stem), compact(base)]) {
    const distance = editDistance(qCompact, candidate);
    const allowed = qCompact.length >= 7 ? 3 : 2;
    if (distance >= 1 && distance <= allowed) {
      consider(
        640 - 90 * distance + (candidate[0] === qCompact[0] ? 30 : 0),
      );
    }
  }
  // Partial-name subsequence ("ucard" in "usercard").
  const baseCompact = compact(base);
  if (qCompact.length >= 3 && isSubsequence(qCompact, baseCompact)) {
    const ratio = qCompact.length / Math.max(1, baseCompact.length);
    const run = longestConsecutiveRun(qCompact, baseCompact);
    consider(420 + Math.round(180 * ratio) + Math.min(60, run * 10));
  }
  return score;
}

export interface RankedFileMatch {
  path: string;
  score: number;
}

/** Rank candidate paths against a query, best first. */
export function rankFileMatches(
  query: string,
  relativePaths: string[],
): RankedFileMatch[] {
  return relativePaths
    .map((path) => ({ path, score: scoreFileMatch(query, path) }))
    .filter((match) => match.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.path.length - b.path.length ||
        a.path.localeCompare(b.path),
    );
}

export type FileMatchResolution =
  | { kind: 'found'; path: string; score: number }
  | { kind: 'ambiguous'; candidates: RankedFileMatch[] }
  | { kind: 'missing'; suggestion?: string };

/** Below this score a match is too weak to act on. */
export const MIN_FILE_MATCH_SCORE = 430;

/**
 * Resolve a spoken name to one file — or refuse to guess. Two files
 * with near-equal scores (src/index.ts and lib/index.ts for "index")
 * are ambiguous: the caller speaks the candidates and the user says
 * the fuller name. Acting on a guess is how a blind user ends up
 * editing, renaming or deleting the wrong file.
 */
export function resolveFileMatch(
  query: string,
  relativePaths: string[],
): FileMatchResolution {
  const ranked = rankFileMatches(query, relativePaths);
  const top = ranked[0];
  if (!top || top.score < MIN_FILE_MATCH_SCORE) {
    return top && top.score >= 300
      ? { kind: 'missing', suggestion: top.path }
      : { kind: 'missing' };
  }
  const second = ranked[1];
  if (
    second &&
    second.score >= MIN_FILE_MATCH_SCORE &&
    top.score - second.score <= 30
  ) {
    return {
      kind: 'ambiguous',
      candidates: ranked
        .filter((match) => top.score - match.score <= 30)
        .slice(0, 4),
    };
  }
  return { kind: 'found', path: top.path, score: top.score };
}

/** Spoken refusal for an ambiguous name, naming the candidates. */
export function formatAmbiguousFiles(
  query: string,
  candidates: RankedFileMatch[],
): string {
  const names = candidates.map((candidate) => candidate.path).join(', ');
  return (
    `More than one file matches "${query.trim()}": ${names}. ` +
    'Say open file, then the fuller name, for example with its folder.'
  );
}

/** Paths voice file operations must never touch. */
export function isProtectedPath(relativePath: string): boolean {
  return relativePath
    .replace(/\\/g, '/')
    .split('/')
    .some((segment) => segment === '.git' || segment === 'node_modules');
}

const WINDOWS_RESERVED = new Set([
  'con', 'prn', 'aux', 'nul',
  'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
  'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9',
]);

export type PathValidation =
  | { ok: true; path: string }
  | { ok: false; error: string };

/**
 * Validate a workspace-relative file path for create/rename. The
 * error is spoken verbatim, so it says what is wrong and what to say
 * instead. Rejects anything that could escape the workspace
 * (absolute paths, ".."), characters Windows forbids, reserved
 * Windows device names (the installer target is Windows), and
 * .git / node_modules internals.
 */
export function validateRelativeFilePath(raw: string): PathValidation {
  const path = raw.trim().replace(/\\/g, '/');
  if (!path) {
    return { ok: false, error: 'I need a file name. Say create file, then a name like notes dot md.' };
  }
  if (path.length > 240) {
    return { ok: false, error: 'That file path is too long. Say a shorter name.' };
  }
  if (
    path.startsWith('/') ||
    path.startsWith('~') ||
    /^[a-zA-Z]:/.test(path)
  ) {
    return {
      ok: false,
      error: 'That is a path outside this project. Say a name inside the project, like src slash notes dot md.',
    };
  }
  const segments = path.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') {
      return {
        ok: false,
        error: 'That path could leave this project, so I will not use it. Say a plain name inside the project.',
      };
    }
    if (segment.length > 100) {
      return { ok: false, error: `"${segment}" is too long for a file name. Say a shorter name.` };
    }
    // eslint-disable-next-line no-control-regex
    if (/[<>:"|?*\u0000-\u001f]/.test(segment)) {
      return {
        ok: false,
        error: `"${segment}" contains a character file names cannot use. Say the name with letters, numbers, dots, dashes or underscores.`,
      };
    }
    if (/[. ]$/.test(segment)) {
      return {
        ok: false,
        error: `"${segment}" ends with a dot or space, which Windows does not allow. Say the name without that ending.`,
      };
    }
    if (WINDOWS_RESERVED.has(stemOf(segment.toLowerCase()))) {
      return {
        ok: false,
        error: `"${segment}" is a reserved Windows name and cannot be a file. Say a different name.`,
      };
    }
  }
  if (isProtectedPath(path)) {
    return {
      ok: false,
      error: 'I will not create, rename or delete files inside .git or node_modules by voice.',
    };
  }
  return { ok: true, path };
}

/**
 * Where a rename lands. A new name with a folder in it is taken as a
 * project-relative path; a bare name stays in the source folder, and
 * keeps the source extension when the spoken name has none — so
 * "rename file auth to login" proposes src/login.js, read back in
 * full before the user confirms.
 */
export function renameTargetPath(sourcePath: string, newName: string): string {
  const name = newName.trim().replace(/\\/g, '/');
  if (name.includes('/')) {
    return name;
  }
  const sourceBase = baseNameOf(sourcePath);
  const dot = sourceBase.lastIndexOf('.');
  const extension = dot > 0 ? sourceBase.slice(dot) : '';
  const withExtension =
    extension && !name.includes('.') ? `${name}${extension}` : name;
  const parent = parentPathOf(sourcePath);
  return parent ? `${parent}/${withExtension}` : withExtension;
}

function sortEntries(entries: FileEntry[]): FileEntry[] {
  const rank = (entry: FileEntry) => (entry.kind === 'folder' ? 0 : 1);
  return [...entries].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
  );
}

/**
 * The spoken directory listing: counts first (so the user knows the
 * size before the names), folders before files, capped with an
 * honest "and N more" plus how to narrow it down.
 */
export function formatEntryList(options: {
  /** "the project root" or a relative folder path like "src". */
  folderLabel: string;
  entries: FileEntry[];
  /** Restrict the spoken list to files or folders only. */
  only?: 'files' | 'folders';
  /** Names deliberately not listed (".git", "node_modules"). */
  skipped?: string[];
}): string {
  const { folderLabel, only, skipped = [] } = options;
  const all = sortEntries(options.entries);
  const folders = all.filter((entry) => entry.kind === 'folder');
  const files = all.filter((entry) => entry.kind !== 'folder');
  const shown =
    only === 'files' ? files : only === 'folders' ? folders : all;
  const skippedNote = skipped.length
    ? ` Skipping ${skipped.join(' and ')}.`
    : '';
  if (shown.length === 0) {
    if (only === 'files') {
      return `No files in ${folderLabel}.${skippedNote}`;
    }
    if (only === 'folders') {
      return `No folders in ${folderLabel}.${skippedNote}`;
    }
    return `${folderLabel} is empty.${skippedNote}`;
  }
  const countParts: string[] = [];
  if (only !== 'files') {
    countParts.push(
      `${folders.length} folder${folders.length === 1 ? '' : 's'}`,
    );
  }
  if (only !== 'folders') {
    countParts.push(`${files.length} file${files.length === 1 ? '' : 's'}`);
  }
  const capped = shown.slice(0, MAX_SPOKEN_ENTRIES);
  const names = capped
    .map((entry) =>
      entry.kind === 'folder' ? `folder ${entry.name}` : entry.name,
    )
    .join(', ');
  const extra = shown.length - capped.length;
  const extraNote =
    extra > 0
      ? ` And ${extra} more. Say list files in a folder name to narrow it down.`
      : ' Say list files in a folder name to look inside one, or open file, then a name.';
  return `${folderLabel} has ${countParts.join(' and ')}: ${names}.${extraNote}${skippedNote}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate whatever came back out of workspaceState into a clean
 * recent-files list, most recent first. Storage can hold anything,
 * so malformed entries are dropped, duplicates keep the newest.
 */
export function sanitizeRecentFiles(raw: unknown): RecentFile[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const byUri = new Map<string, RecentFile>();
  for (const entry of raw) {
    if (!isRecord(entry)) {
      continue;
    }
    const { uri, label, at } = entry;
    if (
      typeof uri !== 'string' ||
      !uri.trim() ||
      typeof label !== 'string' ||
      !label.trim() ||
      typeof at !== 'number' ||
      !Number.isFinite(at)
    ) {
      continue;
    }
    const existing = byUri.get(uri);
    if (!existing || at > existing.at) {
      byUri.set(uri, { uri: uri.trim(), label: label.trim(), at });
    }
  }
  return [...byUri.values()]
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_RECENT_FILES);
}

/** Record a file as most-recently opened, de-duplicated and capped. */
export function upsertRecentFile(
  recent: RecentFile[],
  entry: RecentFile,
): RecentFile[] {
  return [entry, ...recent.filter((item) => item.uri !== entry.uri)].slice(
    0,
    MAX_RECENT_FILES,
  );
}

/** Drop one recent file (it was deleted or renamed away). */
export function removeRecentFile(
  recent: RecentFile[],
  uri: string,
): RecentFile[] {
  return recent.filter((item) => item.uri !== uri);
}

/** The spoken recent-files list, numbered, most recent first. */
export function formatRecentFiles(recent: RecentFile[]): string {
  if (recent.length === 0) {
    return 'No recent files yet. Open a file by name and it will be remembered here.';
  }
  const capped = recent.slice(0, 10);
  const names = capped
    .map((entry, index) => `${index + 1}. ${entry.label}`)
    .join('; ');
  const extra =
    recent.length > capped.length
      ? ` And ${recent.length - capped.length} older ones.`
      : '';
  return `Recent files, most recent first: ${names}.${extra} Say open file, then a name, to open one.`;
}
