/**
 * Error memory — pure TypeScript, no VS Code dependency.
 *
 * "Have I seen this error before?" Blind developers re-hear
 * the same errors; this module fingerprints an error
 * message so the same error in a different file, at a
 * different line, with a different quoted name still
 * matches, remembers how often it occurred (timestamps are
 * supplied by the caller, never read here), and keeps an
 * optional fix note the user recorded last time.
 *
 * Secret-looking content is redacted BEFORE anything is
 * stored: password/token/key assignments, Bearer tokens,
 * credential URLs, known key shapes and long blobs never
 * reach the store, the fingerprint or the spoken display.
 *
 * The store is in-memory only. Nothing here persists to
 * disk; the handlers say honestly that memory resets when
 * the editor reloads.
 */

import { redactSecrets } from './redact';

export type ErrorMemoryLanguage = 'en' | 'hi';

/**
 * Near-duplicate threshold: two fingerprints whose token
 * sets overlap with a Jaccard similarity of at least this
 * value (and whose error codes do not conflict) are the
 * same error for memory purposes.
 */
export const NEAR_DUPLICATE_THRESHOLD = 0.6;

const DISPLAY_MAX = 200;
const SPOKEN_DISPLAY_MAX = 90;

/**
 * Redact secret-looking content from an error message.
 * Applied before storing, fingerprinting or speaking, so
 * the stored form can never contain the secret.
 */
export function redactErrorSecrets(text: string): string {
  let out = redactSecrets(text, []);
  // Credential URLs: scheme://user:password@host — keep the
  // scheme and host shape, drop the credentials.
  out = out.replace(
    /\b([a-z][a-z0-9+.-]*):\/\/[^\s/@:]+(?::[^\s/@]*)?@/gi,
    '$1://[redacted]@',
  );
  // password=… / token: … / api_key … and "password is …".
  out = out.replace(
    /\b(password|passwd|pwd|token|api[_-]?key|access[_-]?key|secret|auth)\b(\s*[:=]\s*|\s+is\s+)\S+/gi,
    '$1=[redacted]',
  );
  // Long blobs: hex digests, base64-ish runs and UUIDs.
  out = out
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
      '[redacted]',
    )
    .replace(/\b[A-Za-z0-9+/=_-]{32,}\b/g, '[redacted]');
  return out;
}

/**
 * The error code or class worth keeping in a fingerprint:
 * TS2322, EADDRINUSE, ERR_MODULE_NOT_FOUND, TypeError…
 * Returns undefined when the message names none.
 */
export function extractErrorCode(message: string): string | undefined {
  const code =
    /\b(TS\d{3,5}|ERR_[A-Z0-9_]+|[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+|E[A-Z]{4,})\b/.exec(
      message,
    );
  if (code) {
    return code[1];
  }
  const klass = /\b([A-Z][A-Za-z]*Error|[A-Z][A-Za-z]*Exception)\b/.exec(
    message,
  );
  return klass?.[1];
}

export interface FingerprintOptions {
  /**
   * Replace quoted identifiers ('user', "count", `total`)
   * with a placeholder, so the same error about a different
   * name still matches. Default true.
   */
  stripQuotedIdentifiers?: boolean;
}

/**
 * Normalize an error message into a stable fingerprint:
 * secrets redacted, file paths, line/column numbers,
 * memory addresses and plain numbers stripped, quoted
 * identifiers placeholdered, error code/class kept.
 * The same error from another file or line fingerprints
 * identically.
 */
export function fingerprintError(
  message: string,
  options: FingerprintOptions = {},
): string {
  const stripQuoted = options.stripQuotedIdentifiers ?? true;
  let text = redactErrorSecrets(message);
  const code = extractErrorCode(text);
  // Protect the code/class from the number stripping below
  // (TS2322 must not become ts#).
  if (code) {
    text = text.replace(code, '\u0001code\u0001');
  }
  text = text.toLowerCase();
  text = text
    // URLs and file paths (Windows, Unix, relative with an
    // extension), with any :line:column tail.
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/g, ' path ')
    .replace(/\b[a-z]:\\[^\s'"]+/g, ' path ')
    .replace(/(?:^|\s)(?:\/[\w.@-]+)+\/?(?::\d+(?::\d+)?)?/g, ' path ')
    .replace(
      /\b[\w.@-]+(?:\/[\w.@-]+)+\.[a-z]{1,8}(?::\d+(?::\d+)?)?\b/g,
      ' path ',
    )
    .replace(/\b[\w-]+\.[a-z]{1,8}:\d+(?::\d+)?\b/g, ' path ')
    // Memory addresses and hex.
    .replace(/\b0x[0-9a-f]+\b/g, ' address ')
    // Line/column mentions in prose and (line, column).
    .replace(/\bline\s+\d+\b/g, 'line #')
    .replace(/\bcolumn\s+\d+\b/g, 'column #')
    .replace(/\(\d+\s*,\s*\d+\)/g, '(#,#)')
    .replace(/:\d+(?::\d+)?\b/g, '');
  if (stripQuoted) {
    text = text.replace(/'[^']*'|"[^"]*"|`[^`]*`/g, ' quoted ');
  }
  text = text
    // Remaining numbers (counts, sizes, ports) vary per run.
    .replace(/\b\d+(?:\.\d+)?\b/g, '#')
    .replace(/[^a-z0-9#\s\u0001]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (code) {
    text = text.replace('\u0001code\u0001', code.toLowerCase());
  }
  return text;
}

function fingerprintTokens(fingerprint: string): Set<string> {
  return new Set(
    fingerprint
      .split(' ')
      .filter((token) => token && token !== 'quoted' && token !== '#'),
  );
}

/** Jaccard token overlap of two fingerprints, 0 to 1. */
export function fingerprintSimilarity(a: string, b: string): number {
  const tokensA = fingerprintTokens(a);
  const tokensB = fingerprintTokens(b);
  if (tokensA.size === 0 || tokensB.size === 0) {
    return a === b && a !== '' ? 1 : 0;
  }
  let shared = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) {
      shared += 1;
    }
  }
  return shared / (tokensA.size + tokensB.size - shared);
}

export interface ErrorMemoryEntry {
  fingerprint: string;
  /** Redacted message as first seen, truncated. Safe to speak. */
  display: string;
  code?: string;
  count: number;
  firstSeen: number;
  lastSeen: number;
  /** Redacted fix note the user recorded, if any. */
  fixNote?: string;
}

export interface ErrorLookup {
  entry: ErrorMemoryEntry;
  kind: 'exact' | 'similar';
  similarity: number;
}

export interface RecordResult {
  entry: ErrorMemoryEntry;
  /** True when this fingerprint was not remembered before. */
  isNew: boolean;
  /** True when it merged into a near-duplicate entry. */
  mergedSimilar: boolean;
}

function displayOf(message: string): string {
  const redacted = redactErrorSecrets(message).replace(/\s+/g, ' ').trim();
  return redacted.length > DISPLAY_MAX
    ? `${redacted.slice(0, DISPLAY_MAX - 1)}…`
    : redacted;
}

/**
 * In-memory error store. Timestamps are supplied by the
 * caller (milliseconds), so tests and handlers decide what
 * "now" is. Nothing persists beyond the process.
 */
export class ErrorMemoryStore {
  private readonly entries = new Map<string, ErrorMemoryEntry>();

  get size(): number {
    return this.entries.size;
  }

  /** Exact fingerprint first, then the best near-duplicate. */
  lookup(message: string): ErrorLookup | undefined {
    const fingerprint = fingerprintError(message);
    if (!fingerprint) {
      return undefined;
    }
    const exact = this.entries.get(fingerprint);
    if (exact) {
      return { entry: exact, kind: 'exact', similarity: 1 };
    }
    const code = extractErrorCode(message)?.toLowerCase();
    let best: ErrorLookup | undefined;
    for (const entry of this.entries.values()) {
      // Conflicting error codes are different errors, however
      // similar the wording.
      if (code && entry.code && entry.code.toLowerCase() !== code) {
        continue;
      }
      const similarity = fingerprintSimilarity(fingerprint, entry.fingerprint);
      if (
        similarity >= NEAR_DUPLICATE_THRESHOLD &&
        (!best || similarity > best.similarity)
      ) {
        best = { entry, kind: 'similar', similarity };
      }
    }
    return best;
  }

  /**
   * Record one occurrence at `now`. A near-duplicate merges
   * into the remembered entry (its count grows; the first
   * display form is kept).
   */
  record(message: string, now: number, fixNote?: string): RecordResult {
    const found = this.lookup(message);
    if (found) {
      found.entry.count += 1;
      found.entry.lastSeen = now;
      if (fixNote) {
        found.entry.fixNote = displayOf(fixNote);
      }
      return {
        entry: found.entry,
        isNew: false,
        mergedSimilar: found.kind === 'similar',
      };
    }
    const entry: ErrorMemoryEntry = {
      fingerprint: fingerprintError(message),
      display: displayOf(message),
      code: extractErrorCode(message),
      count: 1,
      firstSeen: now,
      lastSeen: now,
      fixNote: fixNote ? displayOf(fixNote) : undefined,
    };
    this.entries.set(entry.fingerprint, entry);
    return { entry, isNew: true, mergedSimilar: false };
  }

  /**
   * Attach a fix note to the entry matching `message`
   * (exact or near-duplicate). Returns the entry, or
   * undefined when nothing matches — the note is then not
   * stored anywhere.
   */
  setFixNote(
    message: string,
    note: string,
    now: number,
  ): ErrorMemoryEntry | undefined {
    const found = this.lookup(message);
    if (!found) {
      return undefined;
    }
    found.entry.fixNote = displayOf(note);
    found.entry.lastSeen = Math.max(found.entry.lastSeen, now);
    return found.entry;
  }

  /** Attach a fix note to the most recently seen entry. */
  setFixNoteForLatest(
    note: string,
    now: number,
  ): ErrorMemoryEntry | undefined {
    let latest: ErrorMemoryEntry | undefined;
    for (const entry of this.entries.values()) {
      if (!latest || entry.lastSeen > latest.lastSeen) {
        latest = entry;
      }
    }
    if (!latest) {
      return undefined;
    }
    latest.fixNote = displayOf(note);
    latest.lastSeen = Math.max(latest.lastSeen, now);
    return latest;
  }

  /** Most frequent first; ties go to the most recently seen. */
  mostFrequent(limit = 5): ErrorMemoryEntry[] {
    return [...this.entries.values()]
      .sort((a, b) => b.count - a.count || b.lastSeen - a.lastSeen)
      .slice(0, Math.max(0, limit));
  }

  /** Forget one entry by fingerprint. True when it existed. */
  forget(fingerprint: string): boolean {
    return this.entries.delete(fingerprint);
  }

  /** Forget everything. Returns how many entries were cleared. */
  clear(): number {
    const cleared = this.entries.size;
    this.entries.clear();
    return cleared;
  }

  list(): ErrorMemoryEntry[] {
    return [...this.entries.values()];
  }
}

/** "just now", "5 minutes ago", "3 days ago" (Devanagari Hindi for hi). */
export function formatRelativeTime(
  now: number,
  then: number,
  language: ErrorMemoryLanguage = 'en',
): string {
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (language === 'hi') {
    if (seconds < 60) {
      return 'अभी अभी';
    }
    if (minutes < 60) {
      return `${minutes} मिनट पहले`;
    }
    if (hours < 24) {
      return `${hours} घंटे पहले`;
    }
    return `${days} दिन पहले`;
  }
  if (seconds < 60) {
    return 'just now';
  }
  if (minutes < 60) {
    return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  }
  if (hours < 24) {
    return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  }
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

function spokenDisplay(entry: ErrorMemoryEntry): string {
  return entry.display.length > SPOKEN_DISPLAY_MAX
    ? `${entry.display.slice(0, SPOKEN_DISPLAY_MAX - 1)}…`
    : entry.display;
}

const RESET_NOTE_EN =
  'Error memory lives in this session only and resets when the editor reloads.';
const RESET_NOTE_HI =
  'Error memory सिर्फ इस session में रहती है और editor reload होने पर reset हो जाती है।';

/**
 * Answer to "have I seen this error before?", spoken BEFORE
 * the current occurrence is recorded, so the count is how
 * many times it was seen before now.
 */
export function formatSeenBefore(
  prior: ErrorLookup | undefined,
  message: string,
  now: number,
  language: ErrorMemoryLanguage = 'en',
): string {
  if (!prior) {
    const display = displayOf(message);
    const shown =
      display.length > SPOKEN_DISPLAY_MAX
        ? `${display.slice(0, SPOKEN_DISPLAY_MAX - 1)}…`
        : display;
    return language === 'hi'
      ? `नहीं, यह error मुझे नया है: ${shown}। मैंने इसे याद कर लिया है, यह पहली बार है। ${RESET_NOTE_HI}`
      : `No, this error is new to me: ${shown}. I have remembered it now; this is the first time. ${RESET_NOTE_EN}`;
  }
  const { entry, kind } = prior;
  const times =
    language === 'hi'
      ? `${entry.count} बार`
      : `${entry.count} time${entry.count === 1 ? '' : 's'}`;
  const last = formatRelativeTime(now, entry.lastSeen, language);
  const similarNote =
    kind === 'similar'
      ? language === 'hi'
        ? ' शब्द थोड़े अलग हैं, पर यह वही error लगता है।'
        : ' The wording differs a little, but it looks like the same error.'
      : '';
  const fixNote = entry.fixNote
    ? language === 'hi'
      ? ` पिछली बार fix यह था: ${entry.fixNote}।`
      : ` Last time, the fix was: ${entry.fixNote}.`
    : language === 'hi'
      ? ' कोई fix note याद नहीं है; fix मिले तो कहिए, remember the fix was, फिर fix।'
      : ' No fix note is remembered; when you fix it, say remember the fix was, then the fix.';
  return language === 'hi'
    ? `हाँ, यह error पहले ${times} आ चुका है, आखिरी बार ${last}: ${spokenDisplay(entry)}।${similarNote}${fixNote}`
    : `Yes, you have seen this error ${times} before, last ${last}: ${spokenDisplay(entry)}.${similarNote}${fixNote}`;
}

export function formatFrequentErrors(
  entries: ErrorMemoryEntry[],
  now: number,
  language: ErrorMemoryLanguage = 'en',
): string {
  if (entries.length === 0) {
    return language === 'hi'
      ? `अभी कोई error याद नहीं है। ${RESET_NOTE_HI}`
      : `No errors are remembered yet. ${RESET_NOTE_EN}`;
  }
  const parts = entries.map((entry, index) => {
    const last = formatRelativeTime(now, entry.lastSeen, language);
    return language === 'hi'
      ? `${index + 1}: ${spokenDisplay(entry)}, ${entry.count} बार, आखिरी बार ${last}`
      : `${index + 1}: ${spokenDisplay(entry)}, ${entry.count} time${entry.count === 1 ? '' : 's'}, last ${last}`;
  });
  return language === 'hi'
    ? `बार बार आने वाले errors: ${parts.join('. ')}। ${RESET_NOTE_HI}`
    : `Errors that keep coming back: ${parts.join('. ')}. ${RESET_NOTE_EN}`;
}

export function formatForgotten(
  cleared: number,
  language: ErrorMemoryLanguage = 'en',
): string {
  if (language === 'hi') {
    return cleared === 0
      ? 'याद किए errors पहले से खाली थे; भूलने को कुछ नहीं था।'
      : `ठीक है, ${cleared} याद किए error${cleared === 1 ? '' : 's'} भूल गया। Error memory अब खाली है।`;
  }
  return cleared === 0
    ? 'Error memory was already empty; there was nothing to forget.'
    : `Done. I forgot ${cleared} remembered error${cleared === 1 ? '' : 's'}. Error memory is now empty.`;
}

export function formatRemembered(
  result: RecordResult,
  language: ErrorMemoryLanguage = 'en',
): string {
  const { entry, isNew } = result;
  if (language === 'hi') {
    return isNew
      ? `याद कर लिया: ${spokenDisplay(entry)}। यह पहली बार है। ${RESET_NOTE_HI}`
      : `यह error पहले से याद था; अब ${entry.count} बार हो गया: ${spokenDisplay(entry)}।`;
  }
  return isNew
    ? `Remembered: ${spokenDisplay(entry)}. That is the first time. ${RESET_NOTE_EN}`
    : `That error was already remembered; it has now been seen ${entry.count} times: ${spokenDisplay(entry)}.`;
}

export function formatFixRecorded(
  entry: ErrorMemoryEntry,
  language: ErrorMemoryLanguage = 'en',
): string {
  return language === 'hi'
    ? `Fix note याद कर लिया, इस error के लिए: ${spokenDisplay(entry)}। Fix: ${entry.fixNote ?? ''}। अगली बार यह error आएगा तो मैं यह fix बता दूँगा।`
    : `Fix note remembered for this error: ${spokenDisplay(entry)}. The fix: ${entry.fixNote ?? ''}. Next time this error appears, I will tell you this fix.`;
}

export function formatNoErrorHere(
  language: ErrorMemoryLanguage = 'en',
): string {
  return language === 'hi'
    ? 'यहाँ कोई error नहीं है: इस file में कोई problem नहीं दिख रही। Error पर जाकर फिर पूछिए, या कहिए, remember this error, फिर error।'
    : 'No error here: this file shows no problems. Move to an error and ask again, or say remember this error, then the error.';
}

export function formatNoFixTarget(
  language: ErrorMemoryLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई याद किया error नहीं है जिसके साथ fix note जोड़ सकूँ, और इस file में भी कोई error नहीं है। पहले कहिए, have I seen this error before।'
    : 'There is no remembered error to attach that fix to, and no error in this file either. Ask have I seen this error before first.';
}
