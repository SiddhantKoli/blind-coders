/**
 * Voice notes / journal — pure TypeScript, no VS Code dependency.
 *
 * A note is a short spoken thought ("add note check the token expiry
 * before Friday") kept in a per-workspace journal, anchored to the
 * file and line the cursor was on when it was taken, so "notes for
 * this file" / "notes on this line" can bring the right ones back
 * by ear. The list is persisted by the handler in VS Code
 * workspaceState (per workspace, survives restarts); everything
 * about the shape of that stored value lives here so it can be
 * unit-tested with plain node: validating what comes back out of
 * storage, appending, finding by spoken number / latest / keyword,
 * deleting, and shaping the spoken list.
 *
 * Notes are numbered in the order they were taken (note 1 is the
 * first), and the numbers are what the list speaks, so "read note 3"
 * and "delete note 3" always mean the note the user just heard as 3.
 * Deleting renumbers the rest, and the handler says how many are
 * left so the new numbering is never a surprise.
 */

/** One journal entry. `line` is 1-based, as spoken. */
export interface VoiceNote {
  /** Stable id (creation time + counter), unique within the list. */
  id: string;
  /** The note text, as spoken/typed. */
  text: string;
  /** Creation time, epoch milliseconds. */
  createdAt: number;
  /** Document URI string the note was taken in, when a file was open. */
  uri?: string;
  /** Short path label for speech ("src/auth.js"), never a full path. */
  pathLabel?: string;
  /** 1-based line the cursor was on, when a file was open. */
  line?: number;
}

/** Hard cap: a spoken journal longer than this is unusable anyway. */
export const MAX_NOTES = 200;

/** Longest accepted note, in characters (about a minute of speech). */
export const MAX_NOTE_CHARS = 1000;

/** workspaceState key the handler persists the list under. */
export const NOTES_STATE_KEY = 'blindCoders.notes';

/**
 * Words that are the command's own scaffolding, never a note:
 * "add note" with nothing after it, or "note saying" with the body
 * missing, must not journal a note literally called "saying".
 */
const PLACEHOLDER_TEXTS = new Set([
  '',
  'note',
  'notes',
  'a note',
  'saying',
  'that',
  'this',
  'here',
  'for this line',
  'on this line',
  'for this file',
]);

/** Clean spoken note text: trim, drop wrapping quotes, collapse space. */
export function normalizeNoteText(text: string): string {
  return text
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Is this usable note text (not scaffolding, not over-long)? */
export function isUsableNoteText(text: string): boolean {
  const normalized = normalizeNoteText(text);
  return (
    normalized.length > 0 &&
    normalized.length <= MAX_NOTE_CHARS &&
    !PLACEHOLDER_TEXTS.has(normalized.toLowerCase())
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate whatever came out of workspaceState into a clean list.
 * Storage can hold anything (an older version's shape, a hand-edited
 * state file), so entries that are not well-formed notes are
 * dropped, never trusted. Order is preserved (it is the numbering),
 * duplicate ids keep the first entry, and the result is capped at
 * MAX_NOTES keeping the most recent.
 */
export function sanitizeNotes(raw: unknown): VoiceNote[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const notes: VoiceNote[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) {
      continue;
    }
    const { id, text, createdAt, uri, pathLabel, line } = entry;
    if (
      typeof id !== 'string' ||
      !id.trim() ||
      seen.has(id) ||
      typeof text !== 'string' ||
      !isUsableNoteText(text) ||
      typeof createdAt !== 'number' ||
      !Number.isFinite(createdAt) ||
      createdAt <= 0
    ) {
      continue;
    }
    seen.add(id);
    const note: VoiceNote = {
      id,
      text: normalizeNoteText(text),
      createdAt,
    };
    if (typeof uri === 'string' && uri.trim()) {
      note.uri = uri.trim();
    }
    if (typeof pathLabel === 'string' && pathLabel.trim()) {
      note.pathLabel = pathLabel.trim();
    }
    if (typeof line === 'number' && Number.isInteger(line) && line >= 1) {
      note.line = line;
    }
    notes.push(note);
  }
  return notes.slice(-MAX_NOTES);
}

/**
 * Append a note. Returns the new list and false in `added` when the
 * journal is full — the caller says so instead of silently dropping
 * the oldest entry, which the user may still want.
 */
export function appendNote(
  notes: VoiceNote[],
  note: VoiceNote,
): { notes: VoiceNote[]; added: boolean } {
  if (notes.length >= MAX_NOTES) {
    return { notes, added: false };
  }
  return { notes: [...notes, note], added: true };
}

/** Notes taken in one file, with their journal numbers (1-based). */
export function notesForFile(
  notes: VoiceNote[],
  uri: string,
): { note: VoiceNote; number: number }[] {
  return notes
    .map((note, i) => ({ note, number: i + 1 }))
    .filter(({ note }) => note.uri === uri);
}

/** Notes taken on one line of one file, with journal numbers. */
export function notesAtLine(
  notes: VoiceNote[],
  uri: string,
  line: number,
): { note: VoiceNote; number: number }[] {
  return notesForFile(notes, uri).filter(({ note }) => note.line === line);
}

export type NoteLookup =
  | { kind: 'found'; note: VoiceNote; number: number }
  | { kind: 'ambiguous'; candidates: { note: VoiceNote; number: number }[] }
  | { kind: 'missing' };

/**
 * Find a note by a spoken keyword ("read note about login"): every
 * note whose text contains the keyword, case-insensitively. One
 * match is found; several are ambiguous — never guess which thought
 * the user meant.
 */
export function findNotesByKeyword(
  notes: VoiceNote[],
  keyword: string,
): NoteLookup {
  const wanted = normalizeNoteText(keyword).toLowerCase();
  if (!wanted) {
    return { kind: 'missing' };
  }
  const matches = notes
    .map((note, i) => ({ note, number: i + 1 }))
    .filter(({ note }) => note.text.toLowerCase().includes(wanted));
  if (matches.length === 1) {
    return { kind: 'found', ...matches[0] };
  }
  if (matches.length > 1) {
    return { kind: 'ambiguous', candidates: matches };
  }
  return { kind: 'missing' };
}

/** Remove the note with this journal number (1-based). */
export function removeNoteByNumber(
  notes: VoiceNote[],
  number: number,
): { notes: VoiceNote[]; removed?: VoiceNote } {
  if (!Number.isInteger(number) || number < 1 || number > notes.length) {
    return { notes };
  }
  const removed = notes[number - 1];
  return { notes: notes.filter((_, i) => i !== number - 1), removed };
}

/** Short spoken preview of a note's text, capped with an ellipsis. */
export function previewNoteText(text: string, maxChars = 80): string {
  const clean = normalizeNoteText(text);
  return clean.length <= maxChars
    ? clean
    : `${clean.slice(0, maxChars - 1).trimEnd()}…`;
}

/** "src/auth.js line 12", or '' for a journal-only note. */
export function noteWhere(note: VoiceNote): string {
  if (!note.pathLabel) {
    return '';
  }
  return note.line ? `${note.pathLabel} line ${note.line}` : note.pathLabel;
}

/** "Note 3, src/auth.js line 12: check the token expiry" — one note. */
export function describeNote(note: VoiceNote, number: number): string {
  const where = noteWhere(note);
  return `Note ${number}${where ? `, ${where}` : ''}: ${previewNoteText(note.text)}`;
}

/**
 * The spoken note list. The most recent `maxSpoken` entries are
 * named with their journal numbers (older ones are counted, since
 * "read note 1" still reaches them), so one utterance stays short
 * however long the journal grows. `scope` names a filtered list
 * ("for this file") and `emptyHint` teaches how to make the first
 * note instead of a bare "none".
 */
export function formatNoteList(
  entries: { note: VoiceNote; number: number }[],
  options: { scope?: string; maxSpoken?: number } = {},
): string {
  const scope = options.scope ? ` ${options.scope}` : '';
  if (entries.length === 0) {
    return `No notes${scope} yet. Say, add note, then your thought, to journal one.`;
  }
  const maxSpoken = options.maxSpoken ?? 10;
  const shown = entries.slice(-maxSpoken);
  const older = entries.length - shown.length;
  const count =
    entries.length === 1 ? '1 note' : `${entries.length} notes`;
  const olderTail =
    older > 0
      ? ` ${older} older ${older === 1 ? 'note is' : 'notes are'} not read out; say read note, then its number.`
      : '';
  return `${count}${scope}: ${shown
    .map(({ note, number }) => describeNote(note, number))
    .join('; ')}.${olderTail} Say read note, then a number, to hear one in full.`;
}

/**
 * One note read in full, with where and when it was taken. The date
 * is the ISO calendar day (no locale guessing); the handler speaks
 * this verbatim.
 */
export function formatNoteFull(note: VoiceNote, number: number): string {
  const where = noteWhere(note);
  const day = new Date(note.createdAt).toISOString().slice(0, 10);
  return `Note ${number}, taken ${day}${where ? `, ${where}` : ''}: ${note.text}`;
}

/** Spoken reply when a keyword matches several notes. */
export function formatAmbiguousNotes(
  keyword: string,
  candidates: { note: VoiceNote; number: number }[],
): string {
  const shown = candidates
    .slice(0, 5)
    .map(({ note, number }) => `note ${number}: ${previewNoteText(note.text, 40)}`)
    .join('; ');
  const rest =
    candidates.length > 5 ? `, and ${candidates.length - 5} more` : '';
  return `"${keyword.trim()}" matches ${candidates.length} notes: ${shown}${rest}. Say read note, then its number.`;
}
