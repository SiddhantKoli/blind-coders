/**
 * Voice bookmarks + clipboard — VS Code handlers.
 *
 * Bookmarks are named places persisted in workspaceState (per
 * workspace, so they survive restarts and travel with the project,
 * not the machine). The store is passed in by extension.ts
 * (context.workspaceState) through IntentHooks, which keeps these
 * handlers testable with a fake store and keeps commands.ts free of
 * extension-context plumbing. All list logic (validation, fuzzy
 * name matching, spoken formatting) is pure and lives in
 * bookmarks.ts; clipboard text shaping lives in clipboardPure.ts.
 *
 * Clipboard: copy line/selection and read clipboard act at once;
 * paste never does. "Paste clipboard" reads the clipboard back,
 * says where it would land, and registers a pending confirmation —
 * only a spoken yes (or "confirm paste") inserts, and only if the
 * document and clipboard are unchanged since the proposal, so a
 * stale yes can never paste into a file that moved under it.
 *
 * Every handler ends with a spoken confirmation or a clear spoken
 * reason, and none throws out to the caller.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  BOOKMARKS_STATE_KEY,
  MAX_BOOKMARKS,
  bookmarksAt,
  defaultBookmarkName,
  findBookmark,
  formatAmbiguousBookmarks,
  formatBookmarkList,
  isUsableBookmarkName,
  removeBookmark,
  sanitizeBookmarks,
  upsertBookmark,
} from './bookmarks';
import type { Bookmark } from './bookmarks';
import {
  describeTextSize,
  formatClipboardReadback,
  formatPasteProposal,
  hasClipboardContent,
  previewClipboardText,
} from './clipboardPure';
import { clearPendingConfirm, setPendingConfirm } from './pendingConfirm';

/**
 * The slice of vscode.Memento the bookmarks need. extension.ts
 * passes context.workspaceState; tests pass a fake.
 */
export interface BookmarkStore {
  get(key: string): unknown;
  update(key: string, value: unknown): PromiseLike<void>;
}

function loadBookmarks(store: BookmarkStore | undefined): Bookmark[] {
  if (!store) {
    return [];
  }
  try {
    return sanitizeBookmarks(store.get(BOOKMARKS_STATE_KEY));
  } catch {
    return [];
  }
}

async function saveBookmarks(
  store: BookmarkStore,
  bookmarks: Bookmark[],
): Promise<boolean> {
  try {
    await store.update(BOOKMARKS_STATE_KEY, bookmarks);
    return true;
  } catch {
    return false;
  }
}

const NO_STORE =
  'Bookmark storage is not available in this window, so bookmarks cannot be saved.';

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

/** "bookmark this line named X" (name optional — one is generated). */
export async function addBookmark(
  name: string | undefined,
  speak: SpeakFn,
  store: BookmarkStore | undefined,
): Promise<void> {
  if (!store) {
    await speak(NO_STORE);
    return;
  }
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open. Open a file, put the cursor on a line, then bookmark it.');
    return;
  }
  const doc = editor.document;
  if (doc.uri.scheme === 'untitled') {
    await speak('This file has not been saved yet, so a bookmark would not find it again. Save the file first.');
    return;
  }
  const line = editor.selection.active.line + 1;
  const pathLabel = pathLabelFor(doc);
  const bookmarkName = name?.trim() || defaultBookmarkName(pathLabel, line);
  if (!isUsableBookmarkName(bookmarkName)) {
    await speak(
      `"${bookmarkName}" is not a usable bookmark name. Say, bookmark this line named, then a short name.`,
    );
    return;
  }
  const preview = doc.lineAt(line - 1).text.trim().slice(0, 120);
  const bookmark: Bookmark = {
    name: bookmarkName,
    uri: doc.uri.toString(),
    pathLabel,
    line,
    character: editor.selection.active.character,
    ...(preview ? { preview } : {}),
  };
  const result = upsertBookmark(loadBookmarks(store), bookmark);
  if (!result.added) {
    await speak(
      `You already have ${MAX_BOOKMARKS} bookmarks, the most I keep. Delete one first — say, delete bookmark, then its name.`,
    );
    return;
  }
  if (!(await saveBookmarks(store, result.bookmarks))) {
    await speak('I could not save that bookmark. Nothing was changed.');
    return;
  }
  const where = `${pathLabel} line ${line}`;
  const lineText = preview || '(blank line)';
  await speak(
    result.replaced
      ? `Moved bookmark "${bookmarkName}" to ${where}: ${lineText}`
      : `Bookmarked "${bookmarkName}" at ${where}: ${lineText}. Say go to bookmark ${bookmarkName} to come back here.`,
  );
}

/** "go to bookmark X" — open the file, land on the line, read it. */
export async function goToBookmark(
  name: string,
  speak: SpeakFn,
  store: BookmarkStore | undefined,
): Promise<void> {
  if (!store) {
    await speak(NO_STORE);
    return;
  }
  const bookmarks = loadBookmarks(store);
  if (bookmarks.length === 0) {
    await speak(formatBookmarkList(bookmarks));
    return;
  }
  const lookup = findBookmark(bookmarks, name);
  if (lookup.kind === 'ambiguous') {
    await speak(formatAmbiguousBookmarks(name, lookup.candidates));
    return;
  }
  if (lookup.kind === 'missing') {
    await speak(
      `No bookmark called "${name.trim()}". Say list bookmarks to hear them all.`,
    );
    return;
  }
  const bookmark = lookup.bookmark;
  let doc: vscode.TextDocument;
  try {
    doc = await vscode.workspace.openTextDocument(
      vscode.Uri.parse(bookmark.uri),
    );
  } catch {
    await speak(
      `I could not open ${bookmark.pathLabel} for bookmark "${bookmark.name}" — the file may have moved or been deleted. Say delete bookmark ${bookmark.name} to remove it.`,
    );
    return;
  }
  const editor = await vscode.window.showTextDocument(doc);
  const clamped = Math.max(1, Math.min(bookmark.line, doc.lineCount));
  const lineText = doc.lineAt(clamped - 1).text;
  const character = Math.min(bookmark.character ?? 0, lineText.length);
  const pos = new vscode.Position(clamped - 1, character);
  editor.selection = new vscode.Selection(pos, pos);
  editor.revealRange(new vscode.Range(pos, pos));
  const drift =
    clamped !== bookmark.line
      ? ` The file now has ${doc.lineCount} lines, so I went to the last line instead of line ${bookmark.line}.`
      : '';
  await speak(
    `Bookmark "${bookmark.name}", ${bookmark.pathLabel} line ${clamped}: ${lineText.trim() || '(blank line)'}${drift}`,
  );
}

/** "list bookmarks" */
export async function listBookmarks(
  speak: SpeakFn,
  store: BookmarkStore | undefined,
): Promise<void> {
  if (!store) {
    await speak(NO_STORE);
    return;
  }
  await speak(formatBookmarkList(loadBookmarks(store)));
}

/**
 * "delete bookmark X", or with no name: the bookmark on the cursor
 * line. Several on one line are named, never guessed between.
 */
export async function deleteBookmark(
  name: string | undefined,
  speak: SpeakFn,
  store: BookmarkStore | undefined,
): Promise<void> {
  if (!store) {
    await speak(NO_STORE);
    return;
  }
  const bookmarks = loadBookmarks(store);
  if (bookmarks.length === 0) {
    await speak(formatBookmarkList(bookmarks));
    return;
  }
  let target: Bookmark;
  if (name?.trim()) {
    const lookup = findBookmark(bookmarks, name);
    if (lookup.kind === 'ambiguous') {
      await speak(formatAmbiguousBookmarks(name, lookup.candidates));
      return;
    }
    if (lookup.kind === 'missing') {
      await speak(
        `No bookmark called "${name.trim()}". Say list bookmarks to hear them all.`,
      );
      return;
    }
    target = lookup.bookmark;
  } else {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      await speak('No file is open. Say delete bookmark, then a name.');
      return;
    }
    const line = editor.selection.active.line + 1;
    const here = bookmarksAt(bookmarks, editor.document.uri.toString(), line);
    if (here.length === 0) {
      await speak(
        `No bookmark on line ${line} of ${pathLabelFor(editor.document)}. Say delete bookmark, then a name, or list bookmarks.`,
      );
      return;
    }
    if (here.length > 1) {
      const names = here.map((b) => `"${b.name}"`).join(', ');
      await speak(
        `${here.length} bookmarks are on this line: ${names}. Say delete bookmark, then the name.`,
      );
      return;
    }
    target = here[0];
  }
  const { bookmarks: next, removed } = removeBookmark(bookmarks, target.name);
  if (!removed || !(await saveBookmarks(store, next))) {
    await speak(`I could not delete bookmark "${target.name}". Nothing was changed.`);
    return;
  }
  await speak(
    `Deleted bookmark "${removed.name}" (${removed.pathLabel} line ${removed.line}). ${next.length === 1 ? '1 bookmark' : `${next.length} bookmarks`} left.`,
  );
}

/** "copy this line" — the whole cursor line, without its newline. */
export async function copyLine(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open. Nothing copied.');
    return;
  }
  const line = editor.selection.active.line + 1;
  const text = editor.document.lineAt(line - 1).text;
  if (!hasClipboardContent(text)) {
    // Copying a blank line would silently wipe the previous
    // clipboard; say so and keep it.
    await speak(`Line ${line} is blank, so I copied nothing. The clipboard is unchanged.`);
    return;
  }
  await vscode.env.clipboard.writeText(text);
  await speak(`Copied line ${line}: ${previewClipboardText(text, 160)}`);
}

/**
 * "copy selection" — the selected text. With nothing selected it
 * copies the current line and says so, mirroring read selection.
 */
export async function copySelection(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open. Nothing copied.');
    return;
  }
  const selected = editor.document.getText(editor.selection);
  if (!hasClipboardContent(selected)) {
    if (selected) {
      await speak('The selection is only whitespace, so I copied nothing. The clipboard is unchanged.');
      return;
    }
    const line = editor.selection.active.line + 1;
    await speak(`Nothing is selected, so I will copy line ${line} instead.`);
    await copyLine(speak);
    return;
  }
  await vscode.env.clipboard.writeText(selected);
  await speak(
    `Copied selection, ${describeTextSize(selected)}: ${previewClipboardText(selected, 160)}`,
  );
}

/** "read clipboard" / "what did i copy" */
export async function readClipboard(speak: SpeakFn): Promise<void> {
  const text = await vscode.env.clipboard.readText();
  await speak(formatClipboardReadback(text));
}

interface PendingPaste {
  uri: string;
  /** Document version at proposal time; any edit makes it stale. */
  version: number;
  range: vscode.Range;
  text: string;
  fileLabel: string;
  line: number;
}

let pendingPaste: PendingPaste | undefined;

/** Drop a proposed paste without applying it (tests / shutdown). */
export function clearPendingPaste(): void {
  pendingPaste = undefined;
  clearPendingConfirm('pasteClipboard');
}

/**
 * "paste clipboard" — propose only. Reads the clipboard back with
 * its size and landing spot, then waits for a spoken yes.
 */
export async function pasteClipboard(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open. Open a file and put the cursor where the paste should go.');
    return;
  }
  const text = await vscode.env.clipboard.readText();
  if (!hasClipboardContent(text)) {
    clearPendingPaste();
    await speak('The clipboard is empty, so there is nothing to paste. Say copy this line first.');
    return;
  }
  const selection = editor.selection;
  pendingPaste = {
    uri: editor.document.uri.toString(),
    version: editor.document.version,
    range: new vscode.Range(selection.start, selection.end),
    text,
    fileLabel: pathLabelFor(editor.document),
    line: selection.start.line + 1,
  };
  setPendingConfirm('pasteClipboard');
  await speak(
    formatPasteProposal({
      text,
      fileLabel: pendingPaste.fileLabel,
      line: pendingPaste.line,
      replacingChars: editor.document.getText(selection).length,
    }),
  );
}

/** "yes" / "confirm paste" — apply the proposed paste, if still valid. */
export async function confirmPaste(speak: SpeakFn): Promise<void> {
  const pending = pendingPaste;
  if (!pending) {
    await speak('Nothing is waiting to be pasted. Say paste clipboard first, and I will read it back before inserting.');
    return;
  }
  clearPendingPaste();
  const editor = vscode.window.activeTextEditor;
  if (
    !editor ||
    editor.document.uri.toString() !== pending.uri ||
    editor.document.version !== pending.version
  ) {
    await speak(
      'The file changed since I proposed that paste, so I pasted nothing. Say paste clipboard again when you are ready.',
    );
    return;
  }
  const clipboardNow = await vscode.env.clipboard.readText();
  if (clipboardNow !== pending.text) {
    await speak(
      'The clipboard changed since I proposed that paste, so I pasted nothing. Say paste clipboard to hear the new contents first.',
    );
    return;
  }
  const applied = await editor.edit((builder) => {
    builder.replace(pending.range, pending.text);
  });
  if (!applied) {
    await speak('The paste could not be applied. Nothing was changed.');
    return;
  }
  // Leave the cursor at the end of the inserted text, where a
  // sighted paste would leave it, and say what landed.
  const insertedLines = pending.text.split('\n');
  const endLine = pending.range.start.line + insertedLines.length - 1;
  const endCharacter =
    insertedLines.length === 1
      ? pending.range.start.character + pending.text.length
      : insertedLines[insertedLines.length - 1].length;
  const pos = new vscode.Position(endLine, endCharacter);
  editor.selection = new vscode.Selection(pos, pos);
  editor.revealRange(new vscode.Range(pos, pos));
  await speak(
    `Pasted ${describeTextSize(pending.text)} in ${pending.fileLabel} at line ${pending.line}: ${previewClipboardText(pending.text, 160)}`,
  );
}

/** "no" / "cancel paste" — drop the proposal, change nothing. */
export async function cancelPaste(speak: SpeakFn): Promise<void> {
  if (!pendingPaste) {
    await speak('Nothing is waiting to be pasted.');
    return;
  }
  clearPendingPaste();
  await speak('Paste cancelled. Nothing was changed.');
}
