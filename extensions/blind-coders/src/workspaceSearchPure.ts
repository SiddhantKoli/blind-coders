/**
 * Workspace-wide voice search — pure helpers, no VS Code dependency.
 *
 * "Search the project for login" answers three questions by ear:
 * how many matches there are in total, which files they live in
 * (per-file counts, capped so the answer stays one utterance), and
 * where result N is when the user jumps to it. This module owns
 * those decisions as plain data in, plain data / speakable strings
 * out; the VS Code wiring (listing files, opening documents,
 * landing the cursor) lives in workspaceSearchHandlers.ts.
 *
 * Matching is literal and case-insensitive, never regex — the same
 * rule as in-file search (searchPure.ts): a spoken pattern cannot
 * be inspected visually, so a regex surprise would be invisible.
 *
 * Safety is decided here, not in the handler, so it is unit-tested:
 * secret files (the shared exclusion list from codebase.ts),
 * dependency/generated folders, binary files and oversized files
 * are skipped before a single line is matched, and every cap that
 * bites is reported in the result so the spoken answer can say
 * "at least" / "partial" instead of presenting a floor as exact.
 */

import { isGeneratedPath, isSecretPath, MAX_FILE_CHARS } from './codebase';
import { findOccurrencesInLines } from './editUtils';
import { SEARCH_MATCH_LIMIT, spokenLine, type SearchMatch } from './searchPure';

/** Files actually scanned per search; past this the answer is partial. */
export const WS_SEARCH_MAX_FILES = 300;

/** Matches kept per search; past this the count is spoken as a floor. */
export const WS_SEARCH_MAX_MATCHES = SEARCH_MATCH_LIMIT;

/** A file larger than this is skipped whole, never read aloud in part. */
export const WS_SEARCH_MAX_FILE_CHARS = MAX_FILE_CHARS;

/** Per-file counts named in one spoken answer; the rest are counted. */
export const WS_SEARCH_MAX_SPOKEN_FILES = 5;

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.webp', '.bmp', '.svg',
  '.tif', '.tiff', '.avif', '.heic',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.pdf', '.zip', '.tar', '.gz', '.bz2', '.xz', '.7z', '.rar',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.dat', '.class', '.jar',
  '.mp3', '.wav', '.ogg', '.flac', '.mp4', '.mov', '.avi', '.mkv',
  '.wasm', '.map', '.lockb', '.db', '.sqlite', '.sqlite3',
]);

/**
 * May this path be searched at all? Secret files, dependency and
 * generated folders, and known-binary extensions are refused by
 * name alone, before the file is ever opened.
 */
export function isWorkspaceSearchablePath(path: string): boolean {
  if (isSecretPath(path) || isGeneratedPath(path)) {
    return false;
  }
  const lower = path.replace(/\\/g, '/').toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  const dot = base.lastIndexOf('.');
  // A leading-dot name (".gitignore") has no extension to judge by.
  const ext = dot > 0 ? base.slice(dot) : '';
  return !BINARY_EXTENSIONS.has(ext);
}

/**
 * Binary content wearing a text name: a NUL byte in the first chunk
 * means the "lines" are not speakable text, whatever the extension
 * claims. Checked on content the handler already read.
 */
export function looksBinaryText(text: string): boolean {
  return text.slice(0, 8192).includes('\0');
}

/** One candidate file: workspace-relative path plus its lines. */
export interface WsSearchFile {
  /** Workspace-relative path, spoken and used for stable ordering. */
  path: string;
  /** Stable identity (fsPath/uri), carried onto matches. */
  fileKey?: string;
  lines: readonly string[];
}

export interface WsSearchResult {
  /** Matches in walking order: file path, then position. */
  matches: SearchMatch[];
  /** Per-file match counts, in the same file order. */
  perFile: { file: string; count: number }[];
  /** Files whose lines were actually searched. */
  filesScanned: number;
  /** Candidate files refused (secret/binary/generated/oversized). */
  filesSkipped: number;
  /** The match cap stopped the scan; the count is a floor. */
  truncatedMatches: boolean;
  /** The file cap stopped the scan; unscanned files may hold more. */
  truncatedFiles: boolean;
}

export interface WsSearchCaps {
  maxFiles?: number;
  maxMatches?: number;
  maxFileChars?: number;
}

/**
 * Literal, case-insensitive search across candidate files.
 *
 * Files are visited in path order so result numbering ("go to
 * search result 3") is stable between the spoken list and the
 * jump. Refused files are counted as skipped, never searched.
 * When a cap bites the scan stops and says so in the result —
 * it never silently presents a partial count as the total.
 */
export function searchWorkspaceFiles(
  files: readonly WsSearchFile[],
  query: string,
  caps: WsSearchCaps = {},
): WsSearchResult {
  const maxFiles = caps.maxFiles ?? WS_SEARCH_MAX_FILES;
  const maxMatches = caps.maxMatches ?? WS_SEARCH_MAX_MATCHES;
  const maxFileChars = caps.maxFileChars ?? WS_SEARCH_MAX_FILE_CHARS;
  const needle = query.trim();
  const ordered = [...files].sort((a, b) => a.path.localeCompare(b.path));
  const matches: SearchMatch[] = [];
  const perFile: { file: string; count: number }[] = [];
  let filesScanned = 0;
  let filesSkipped = 0;
  let truncatedMatches = false;
  let truncatedFiles = false;

  for (const file of ordered) {
    if (!needle) {
      break;
    }
    if (!isWorkspaceSearchablePath(file.path)) {
      filesSkipped += 1;
      continue;
    }
    if (filesScanned >= maxFiles) {
      truncatedFiles = true;
      break;
    }
    const chars = file.lines.reduce((sum, line) => sum + line.length + 1, 0);
    if (
      chars > maxFileChars ||
      file.lines.some((line) => line.includes('\0'))
    ) {
      filesSkipped += 1;
      continue;
    }
    filesScanned += 1;
    const found = findOccurrencesInLines(file.lines, needle);
    if (found.length === 0) {
      continue;
    }
    const room = maxMatches - matches.length;
    const kept = found.slice(0, Math.max(room, 0));
    if (kept.length < found.length) {
      truncatedMatches = true;
    }
    for (const match of kept) {
      matches.push({
        file: file.path,
        fileKey: file.fileKey ?? file.path,
        line: match.line,
        character: match.character,
        length: match.length,
        lineText: file.lines[match.line],
      });
    }
    if (kept.length > 0) {
      perFile.push({ file: file.path, count: kept.length });
    }
    if (truncatedMatches) {
      // Later files were not searched at all; that is partial too,
      // but the match cap is the reason spoken, so stop here.
      break;
    }
  }
  return {
    matches,
    perFile,
    filesScanned,
    filesSkipped,
    truncatedMatches,
    truncatedFiles,
  };
}

export type WsSearchLanguage = 'en' | 'hi';

function partialNotes(
  result: WsSearchResult,
  language: WsSearchLanguage,
): string {
  const notes: string[] = [];
  if (result.truncatedMatches) {
    notes.push(
      language === 'hi'
        ? `खोज ${WS_SEARCH_MAX_MATCHES} matches पर रुक गई, इसलिए और भी हो सकते हैं।`
        : `The search stopped at ${WS_SEARCH_MAX_MATCHES} matches, so there may be more.`,
    );
  }
  if (result.truncatedFiles) {
    notes.push(
      language === 'hi'
        ? `सिर्फ़ पहली ${result.filesScanned} files खोजी गईं, इसलिए यह आंशिक नतीजा है और और भी हो सकते हैं।`
        : `Only the first ${result.filesScanned} files were scanned, so this is a partial result and there may be more.`,
    );
  }
  return notes.length > 0 ? ` ${notes.join(' ')}` : '';
}

/**
 * The spoken answer to a workspace search: total first, then the
 * per-file counts (capped, the rest counted), then how to jump.
 * A capped count is always "at least", never exact-sounding.
 */
export function formatWorkspaceSearchResults(opts: {
  query: string;
  result: WsSearchResult;
  language?: WsSearchLanguage;
}): string {
  const language = opts.language ?? 'en';
  const { result, query } = opts;
  const total = result.matches.length;
  const partial = result.truncatedMatches || result.truncatedFiles;
  if (total === 0) {
    const base =
      language === 'hi'
        ? `पूरे प्रोजेक्ट में ${query} का कोई match नहीं मिला।`
        : `No matches for ${query} in the project.`;
    return base + partialNotes(result, language);
  }
  const shown = result.perFile.slice(0, WS_SEARCH_MAX_SPOKEN_FILES);
  const files = shown.map((f) => `${f.file} (${f.count})`).join(', ');
  const extraFiles = result.perFile.length - shown.length;
  if (language === 'hi') {
    const atLeast = partial ? 'कम से कम ' : '';
    const extra =
      extraFiles > 0 ? `, और ${extraFiles} files में भी` : '';
    return (
      `पूरे प्रोजेक्ट में ${query} के ${atLeast}${total} matches ` +
      `${result.perFile.length} files में मिले: ${files}${extra}।` +
      `${partialNotes(result, language)} ` +
      'किसी पर जाने के लिए search result का नंबर बोलिए, या अगला search result बोलिए।'
    );
  }
  const atLeast = partial ? 'at least ' : '';
  const noun = total === 1 ? 'match' : 'matches';
  const fileNoun = result.perFile.length === 1 ? 'file' : 'files';
  const extra =
    extraFiles > 0
      ? `, and ${extraFiles} more ${extraFiles === 1 ? 'file' : 'files'}`
      : '';
  return (
    `${atLeast}${total} ${noun} for ${query} in ` +
    `${result.perFile.length} ${fileNoun}: ${files}${extra}.` +
    `${partialNotes(result, language)} ` +
    'Say go to search result 1, or next search result, to jump to one.'
  );
}

export type SearchResultTarget =
  | { kind: 'number'; number: number }
  | { kind: 'next' }
  | { kind: 'previous' }
  | { kind: 'first' }
  | { kind: 'last' };

export interface SearchResultStep {
  /** 0-based index into the matches. */
  index: number;
  total: number;
  /** True when next/previous wrapped past an end. */
  wrapped: boolean;
}

/**
 * Resolve "go to search result 3" / "next search result" against
 * the remembered list. A number outside the list resolves to
 * undefined — the handler says how many there are and jumps
 * nowhere, rather than clamping to a result the user did not ask
 * for. Next/previous wrap, with the wrap reported.
 */
export function resolveSearchResultStep(
  total: number,
  currentIndex: number | undefined,
  target: SearchResultTarget,
): SearchResultStep | undefined {
  if (total <= 0) {
    return undefined;
  }
  switch (target.kind) {
    case 'number':
      return target.number >= 1 && target.number <= total
        ? { index: target.number - 1, total, wrapped: false }
        : undefined;
    case 'first':
      return { index: 0, total, wrapped: false };
    case 'last':
      return { index: total - 1, total, wrapped: false };
    case 'next': {
      if (currentIndex === undefined || currentIndex < 0 || currentIndex >= total) {
        return { index: 0, total, wrapped: false };
      }
      const index = currentIndex + 1;
      return index >= total
        ? { index: 0, total, wrapped: total > 1 }
        : { index, total, wrapped: false };
    }
    case 'previous': {
      if (currentIndex === undefined || currentIndex < 0 || currentIndex >= total) {
        return { index: total - 1, total, wrapped: false };
      }
      const index = currentIndex - 1;
      return index < 0
        ? { index: total - 1, total, wrapped: total > 1 }
        : { index, total, wrapped: false };
    }
  }
}

/** Spoken landing: "Search result 3 of 5 for login, src/index.ts, line 2: …". */
export function formatSearchResultLanding(opts: {
  query: string;
  match: SearchMatch;
  index: number;
  total: number;
  wrapped?: boolean;
  language?: WsSearchLanguage;
}): string {
  const language = opts.language ?? 'en';
  const line = spokenLine(opts.match.lineText);
  const where = opts.match.file ? `${opts.match.file}, ` : '';
  if (language === 'hi') {
    const wrap = opts.wrapped ? 'घूमकर वापस आए। ' : '';
    return (
      `${wrap}${opts.query} का search result ${opts.index + 1} / ${opts.total}, ` +
      `${where}लाइन ${opts.match.line + 1}, कॉलम ${opts.match.character + 1}` +
      `${line ? `: ${line}` : ''}। अगला या पिछला search result बोलिए।`
    );
  }
  const wrap = opts.wrapped ? 'Wrapped around. ' : '';
  return (
    `${wrap}Search result ${opts.index + 1} of ${opts.total} for ${opts.query}, ` +
    `${where}line ${opts.match.line + 1}, column ${opts.match.character + 1}` +
    `${line ? `: ${line}` : ''}. Say next search result or previous search result to keep walking.`
  );
}
