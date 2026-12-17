/**
 * Voice notes / journal — VS Code handlers.
 *
 * Notes are short spoken thoughts persisted in workspaceState (per
 * workspace, so they survive restarts and belong to the project,
 * not the machine), each anchored to the file and line the cursor
 * was on when it was taken. The store is passed in by extension.ts
 * (context.workspaceState) through IntentHooks, which keeps these
 * handlers testable with a fake store and keeps commands.ts free of
 * extension-context plumbing. All list logic (validation, keyword
 * lookup, spoken formatting) is pure and lives in notes.ts.
 *
 * A note taken with no file open (or in an unsaved file) is a
 * journal-only entry: it still journals, it just has no place, and
 * the confirmation says so. Every handler ends with a spoken
 * confirmation or a clear spoken reason, and none throws out to
 * the caller.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  MAX_NOTES,
  NOTES_STATE_KEY,
  appendNote,
  findNotesByKeyword,
  formatAmbiguousNotes,
  formatNoteFull,
  formatNoteList,
  isUsableNoteText,
  normalizeNoteText,
  notesAtLine,
  notesForFile,
  previewNoteText,
  removeNoteByNumber,
  sanitizeNotes,
} from './notes';
import type { VoiceNote } from './notes';

/**
 * The slice of vscode.Memento the journal needs. extension.ts
 * passes context.workspaceState; tests pass a fake.
 */
export interface NoteStore {
  get(key: string): unknown;
  update(key: string, value: unknown): PromiseLike<void>;
}

/** Which note a read/delete means: by number, the latest, a keyword,
 * or the note(s) on the cursor line. */
export interface NoteSelector {
  number?: number;
  latest?: boolean;
  keyword?: string;
  thisLine?: boolean;
}

function loadNotes(store: NoteStore | undefined): VoiceNote[] {
  if (!store) {
    return [];
  }
  try {
    return sanitizeNotes(store.get(NOTES_STATE_KEY));
  } catch {
    return [];
  }
}

async function saveNotes(
  store: NoteStore,
  notes: VoiceNote[],
): Promise<boolean> {
  try {
    await store.update(NOTES_STATE_KEY, notes);
    return true;
  } catch {
    return false;
  }
}

const NO_STORE =
  'Note storage is not available in this window, so notes cannot be saved.';

/** Short spoken path ("src/auth.js"); never a full machine path. */
function pathLabelFor(doc: vscode.TextDocument): string {
  try {
    const relative = vscode.workspace.asRelativePath(doc.uri, false);
    if (relative && !relative.startsWith('/') && !/^[a-zA-Z]:[\\/]/.test(relative)) {
      return relative;
    }
  } catch {
    // Fall through to the base name.
  }
  return doc.fileName.split(/[\\/]/).pop() ?? doc.fileName;
}

let idCounter = 0;

/**
 * "add note <thought>" — journal it, anchored to the cursor's file
 * and line when a saved file is open. With no text, teaches the
 * form instead of journaling the scaffolding.
 */
export async function addNote(
  text: string | undefined,
  speak: SpeakFn,
  store: NoteStore | undefined,
): Promise<void> {
  if (!store) {
    await speak(NO_STORE);
    return;
  }
  const body = text ? normalizeNoteText(text) : '';
  if (!isUsableNoteText(body)) {
    await speak(
      'Say, add note, then your thought — for example, add note check the token expiry. I will journal it with this file and line.',
    );
    return;
  }
  const editor = vscode.window.activeTextEditor;
  const anchored =
    editor && editor.document.uri.scheme !== 'untitled' ? editor : undefined;
  const now = Date.now();
  const note: VoiceNote = {
    id: `${now}-${idCounter++}`,
    text: body,
    createdAt: now,
    ...(anchored
      ? {
          uri: anchored.document.uri.toString(),
          pathLabel: pathLabelFor(anchored.document),
          line: anchored.selection.active.line + 1,
        }
      : {}),
  };
  const result = appendNote(loadNotes(store), note);
  if (!result.added) {
    await speak(
      `Your journal already has ${MAX_NOTES} notes, the most I keep. Delete one first — say, delete note, then its number.`,
    );
    return;
  }
  if (!(await saveNotes(store, result.notes))) {
    await speak('I could not save that note. Nothing was changed.');
    return;
  }
  const where = anchored
    ? `, ${note.pathLabel} line ${note.line}`
    : ' (no file was open, so it is a journal note with no place)';
  await speak(
    `Note ${result.notes.length} saved${where}: ${previewNoteText(body, 160)}`,
  );
}

/** "list notes" / "notes for this file" / "notes on this line" */
export async function listNotes(
  scope: 'all' | 'file' | 'line' | undefined,
  speak: SpeakFn,
  store: NoteStore | undefined,
): Promise<void> {
  if (!store) {
    await speak(NO_STORE);
    return;
  }
  const notes = loadNotes(store);
  if (!scope || scope === 'all') {
    await speak(
      formatNoteList(notes.map((note, i) => ({ note, number: i + 1 }))),
    );
    return;
  }
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(
      scope === 'file'
        ? 'No file is open. Say list notes to hear the whole journal.'
        : 'No file is open. Say list notes to hear the whole journal.',
    );
    return;
  }
  const uri = editor.document.uri.toString();
  const label = pathLabelFor(editor.document);
  if (scope === 'file') {
    await speak(
      formatNoteList(notesForFile(notes, uri), { scope: `for ${label}` }),
    );
    return;
  }
  const line = editor.selection.active.line + 1;
  await speak(
    formatNoteList(notesAtLine(notes, uri, line), {
      scope: `on ${label} line ${line}`,
    }),
  );
}

/**
 * Resolve a selector to one note, speaking the reason when it
 * cannot (empty journal, out-of-range number, ambiguous keyword,
 * several notes on this line — never guess between thoughts).
 */
async function resolveNote(
  selector: NoteSelector,
  notes: VoiceNote[],
  speak: SpeakFn,
): Promise<{ note: VoiceNote; number: number } | undefined> {
  if (notes.length === 0) {
    await speak(formatNoteList([]));
    return undefined;
  }
  if (selector.number !== undefined) {
    const note = notes[selector.number - 1];
    if (!note) {
      await speak(
        `There is no note ${selector.number}. You have ${notes.length === 1 ? '1 note' : `${notes.length} notes`}. Say list notes to hear them.`,
      );
      return undefined;
    }
    return { note, number: selector.number };
  }
  if (selector.keyword?.trim()) {
    const lookup = findNotesByKeyword(notes, selector.keyword);
    if (lookup.kind === 'ambiguous') {
      await speak(formatAmbiguousNotes(selector.keyword, lookup.candidates));
      return undefined;
    }
    if (lookup.kind === 'missing') {
      await speak(
        `No note mentions "${selector.keyword.trim()}". Say list notes to hear them all.`,
      );
      return undefined;
    }
    return { note: lookup.note, number: lookup.number };
  }
  if (selector.thisLine) {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      await speak('No file is open. Say read note, then its number.');
      return undefined;
    }
    const line = editor.selection.active.line + 1;
    const here = notesAtLine(notes, editor.document.uri.toString(), line);
    if (here.length === 0) {
      await speak(
        `No note on line ${line} of ${pathLabelFor(editor.document)}. Say list notes, or add note, then your thought, to put one here.`,
      );
      return undefined;
    }
    if (here.length > 1) {
      await speak(
        `${here.length} notes are on this line: ${here
          .map(({ note, number }) => `note ${number}: ${previewNoteText(note.text, 40)}`)
          .join('; ')}. Say read note, then its number.`,
      );
      return undefined;
    }
    return here[0];
  }
  // Latest (also the bare "read note" default).
  return { note: notes[notes.length - 1], number: notes.length };
}

/** "read note 3" / "read latest note" / "read note about login" */
export async function readNote(
  selector: NoteSelector,
  speak: SpeakFn,
  store: NoteStore | undefined,
): Promise<void> {
  if (!store) {
    await speak(NO_STORE);
    return;
  }
  const found = await resolveNote(selector, loadNotes(store), speak);
  if (found) {
    await speak(formatNoteFull(found.note, found.number));
  }
}

/** "delete note 3" / "delete latest note" / "delete note about login" */
export async function deleteNote(
  selector: NoteSelector,
  speak: SpeakFn,
  store: NoteStore | undefined,
): Promise<void> {
  if (!store) {
    await speak(NO_STORE);
    return;
  }
  const notes = loadNotes(store);
  const found = await resolveNote(selector, notes, speak);
  if (!found) {
    return;
  }
  const { notes: next, removed } = removeNoteByNumber(notes, found.number);
  if (!removed || !(await saveNotes(store, next))) {
    await speak(`I could not delete note ${found.number}. Nothing was changed.`);
    return;
  }
  await speak(
    `Deleted note ${found.number}: ${previewNoteText(removed.text, 120)}. ${next.length === 1 ? '1 note' : `${next.length} notes`} left; the rest are renumbered.`,
  );
}
