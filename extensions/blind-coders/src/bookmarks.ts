/**
 * Voice bookmarks — pure TypeScript, no VS Code dependency.
 *
 * A bookmark is a named place in a file ("bookmark this line named
 * login", later "go to bookmark login") so a blind user can return to
 * a spot without remembering a file name and line number. The list is
 * persisted by the handler in VS Code workspaceState (per workspace,
 * survives restarts); everything about the shape of that stored value
 * lives here so it can be unit-tested with plain node: validating what
 * comes back out of storage, adding/replacing, finding by a spoken
 * name, deleting, and shaping the spoken list.
 *
 * Names are matched loosely because they arrive by voice: case and
 * extra spaces never matter, and a unique prefix or substring of a
 * name ("go to bookmark log" for "login start") still finds it. An
 * ambiguous partial name never guesses — the caller speaks the
 * candidates and the user picks.
 */

/** One named place. `line` is 1-based, as spoken. */
export interface Bookmark {
  /** Display name, as spoken/typed ("login start"). */
  name: string;
  /** Document URI string (vscode.Uri.toString()), for reopening. */
  uri: string;
  /** Short path label for speech ("src/auth.js"), never a full path. */
  pathLabel: string;
  /** 1-based line number. */
  line: number;
  /** 0-based column the cursor was on, when known. */
  character?: number;
  /** Trimmed text of the bookmarked line, capped, for readback. */
  preview?: string;
}

/** Hard cap: a spoken list longer than this is unusable anyway. */
export const MAX_BOOKMARKS = 100;

/** Longest accepted bookmark name, in characters. */
export const MAX_BOOKMARK_NAME_CHARS = 60;

/** workspaceState key the handler persists the list under. */
export const BOOKMARKS_STATE_KEY = 'blindCoders.bookmarks';

/**
 * Canonical form of a bookmark name for matching: lower-cased, quotes
 * and trailing punctuation stripped, whitespace collapsed. Two names
 * with the same canonical form are the same bookmark.
 */
export function normalizeBookmarkName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[.!?,;:]+$/, '')
    .replace(/^["']+|["']+$/g, '')
    .replace(/[.!?,;:]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Words that are the command's own scaffolding, never a name:
 * "bookmark this line named" (name missing) must not create a
 * bookmark literally called "named", and "go to bookmark" with
 * nothing after it must not look one up.
 */
const PLACEHOLDER_NAMES = new Set([
  '',
  'bookmark',
  'bookmarks',
  'this',
  'this line',
  'the line',
  'line',
  'here',
  'named',
  'called',
  'name',
  'it',
  'that',
]);

/** Is this a usable bookmark name (not scaffolding, not over-long)? */
export function isUsableBookmarkName(name: string): boolean {
  const normalized = normalizeBookmarkName(name);
  return (
    normalized.length > 0 &&
    normalized.length <= MAX_BOOKMARK_NAME_CHARS &&
    !PLACEHOLDER_NAMES.has(normalized)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate whatever came out of workspaceState into a clean list.
 * Storage can hold anything (an older version's shape, a hand-edited
 * state file), so entries that are not well-formed bookmarks are
 * dropped, never trusted. Duplicate names keep the last entry, the
 * same rule upsert applies. The result is capped at MAX_BOOKMARKS.
 */
export function sanitizeBookmarks(raw: unknown): Bookmark[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const byName = new Map<string, Bookmark>();
  for (const entry of raw) {
    if (!isRecord(entry)) {
      continue;
    }
    const { name, uri, pathLabel, line, character, preview } = entry;
    if (
      typeof name !== 'string' ||
      !isUsableBookmarkName(name) ||
      typeof uri !== 'string' ||
      !uri.trim() ||
      typeof line !== 'number' ||
      !Number.isInteger(line) ||
      line < 1
    ) {
      continue;
    }
    const bookmark: Bookmark = {
      name: name.trim(),
      uri: uri.trim(),
      pathLabel:
        typeof pathLabel === 'string' && pathLabel.trim()
          ? pathLabel.trim()
          : 'a file',
      line,
    };
    if (
      typeof character === 'number' &&
      Number.isInteger(character) &&
      character >= 0
    ) {
      bookmark.character = character;
    }
    if (typeof preview === 'string' && preview.trim()) {
      bookmark.preview = preview.trim().slice(0, 120);
    }
    byName.set(normalizeBookmarkName(name), bookmark);
  }
  return [...byName.values()].slice(-MAX_BOOKMARKS);
}

/**
 * Add a bookmark, replacing any existing one with the same name (so
 * "bookmark this line named login" said twice moves the bookmark
 * instead of duplicating it). Returns the new list, whether an old
 * bookmark was replaced, and false in `added` when the list is full
 * and this would be a new name — the caller says so instead of
 * silently dropping the oldest.
 */
export function upsertBookmark(
  bookmarks: Bookmark[],
  bookmark: Bookmark,
): { bookmarks: Bookmark[]; replaced: boolean; added: boolean } {
  const key = normalizeBookmarkName(bookmark.name);
  const existing = bookmarks.findIndex(
    (b) => normalizeBookmarkName(b.name) === key,
  );
  if (existing >= 0) {
    const next = [...bookmarks];
    next[existing] = bookmark;
    return { bookmarks: next, replaced: true, added: true };
  }
  if (bookmarks.length >= MAX_BOOKMARKS) {
    return { bookmarks, replaced: false, added: false };
  }
  return { bookmarks: [...bookmarks, bookmark], replaced: false, added: true };
}

export type BookmarkLookup =
  | { kind: 'found'; bookmark: Bookmark }
  | { kind: 'ambiguous'; candidates: Bookmark[] }
  | { kind: 'missing' };

/**
 * Find a bookmark by spoken name: exact canonical match first, then a
 * unique name-prefix match, then a unique substring match. Several
 * partial matches are ambiguous — never guess which place the user
 * meant.
 */
export function findBookmark(
  bookmarks: Bookmark[],
  spokenName: string,
): BookmarkLookup {
  const wanted = normalizeBookmarkName(spokenName);
  if (!wanted) {
    return { kind: 'missing' };
  }
  const exact = bookmarks.find(
    (b) => normalizeBookmarkName(b.name) === wanted,
  );
  if (exact) {
    return { kind: 'found', bookmark: exact };
  }
  const prefix = bookmarks.filter((b) =>
    normalizeBookmarkName(b.name).startsWith(wanted),
  );
  if (prefix.length === 1) {
    return { kind: 'found', bookmark: prefix[0] };
  }
  if (prefix.length > 1) {
    return { kind: 'ambiguous', candidates: prefix };
  }
  const substring = bookmarks.filter((b) =>
    normalizeBookmarkName(b.name).includes(wanted),
  );
  if (substring.length === 1) {
    return { kind: 'found', bookmark: substring[0] };
  }
  if (substring.length > 1) {
    return { kind: 'ambiguous', candidates: substring };
  }
  return { kind: 'missing' };
}

/** Remove one bookmark by exact canonical name. */
export function removeBookmark(
  bookmarks: Bookmark[],
  name: string,
): { bookmarks: Bookmark[]; removed?: Bookmark } {
  const key = normalizeBookmarkName(name);
  const removed = bookmarks.find(
    (b) => normalizeBookmarkName(b.name) === key,
  );
  if (!removed) {
    return { bookmarks };
  }
  return {
    bookmarks: bookmarks.filter((b) => b !== removed),
    removed,
  };
}

/** Bookmarks sitting on one line of one file (for unnamed delete). */
export function bookmarksAt(
  bookmarks: Bookmark[],
  uri: string,
  line: number,
): Bookmark[] {
  return bookmarks.filter((b) => b.uri === uri && b.line === line);
}

/** "login start, src/auth.js line 12" — one bookmark, spoken. */
export function describeBookmark(bookmark: Bookmark): string {
  return `${bookmark.name}, ${bookmark.pathLabel} line ${bookmark.line}`;
}

/**
 * The spoken bookmark list. Capped so one utterance stays short: at
 * most `maxSpoken` entries are named, the rest are counted. Empty
 * explains how to make one, since a bare "none" teaches nothing.
 */
export function formatBookmarkList(
  bookmarks: Bookmark[],
  maxSpoken = 10,
): string {
  if (bookmarks.length === 0) {
    return 'No bookmarks yet. Say, bookmark this line named, then a name, to make one.';
  }
  const shown = bookmarks.slice(0, maxSpoken).map(describeBookmark);
  const rest = bookmarks.length - shown.length;
  const count =
    bookmarks.length === 1 ? '1 bookmark' : `${bookmarks.length} bookmarks`;
  const tail =
    rest > 0
      ? ` And ${rest} more. Say go to bookmark, then a name, to jump to one.`
      : ' Say go to bookmark, then a name, to jump to one.';
  return `${count}: ${shown.join('; ')}.${tail}`;
}

/** Spoken reply when a partial name matches several bookmarks. */
export function formatAmbiguousBookmarks(
  spokenName: string,
  candidates: Bookmark[],
): string {
  const names = candidates.slice(0, 5).map((b) => `"${b.name}"`).join(', ');
  const rest =
    candidates.length > 5 ? `, and ${candidates.length - 5} more` : '';
  return `"${spokenName.trim()}" matches ${candidates.length} bookmarks: ${names}${rest}. Say the full name.`;
}

/**
 * Default name for an unnamed bookmark: "<file> line <n>" from the
 * path label ("src/auth.js" line 12 -> "auth line 12"), so it can be
 * found again by voice ("go to bookmark auth") and re-bookmarking the
 * same line replaces rather than duplicates.
 */
export function defaultBookmarkName(pathLabel: string, line: number): string {
  const base = pathLabel.split(/[\\/]/).pop() ?? pathLabel;
  const stem = base.replace(/\.[^.]+$/, '') || base || 'bookmark';
  return `${stem} line ${line}`;
}
