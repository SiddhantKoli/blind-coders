/**
 * Error memory — VS Code wiring for errorMemoryPure.ts.
 *
 * The store is in-memory only: it lives in this module,
 * resets when the editor reloads, and is never written to
 * disk in this feature. The spoken answers say so.
 *
 * The current error comes from the active editor's
 * diagnostics the same way "explain this error" finds it
 * (understand.ts): vscode.languages.getDiagnostics for the
 * open file, the diagnostic at the cursor if there is one,
 * else the nearest. No diagnostic means an honest "no
 * error here", never a guess.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  ErrorMemoryStore,
  formatFixRecorded,
  formatForgotten,
  formatFrequentErrors,
  formatNoErrorHere,
  formatNoFixTarget,
  formatRemembered,
  formatSeenBefore,
} from './errorMemoryPure';
import type { ErrorMemoryLanguage } from './errorMemoryPure';

const store = new ErrorMemoryStore();

/**
 * Message of the diagnostic at the cursor, else the
 * nearest diagnostic in the active file (errors preferred
 * on a tie), else undefined.
 */
function currentDiagnosticMessage(): string | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return undefined;
  }
  const diagnostics = vscode.languages.getDiagnostics(editor.document.uri);
  if (diagnostics.length === 0) {
    return undefined;
  }
  const cursorLine = editor.selection.active.line;
  const ranked = [...diagnostics].sort((a, b) => {
    const distance = (d: vscode.Diagnostic): number =>
      cursorLine < d.range.start.line
        ? d.range.start.line - cursorLine
        : cursorLine > d.range.end.line
          ? cursorLine - d.range.end.line
          : 0;
    return (
      distance(a) - distance(b) ||
      a.severity - b.severity ||
      a.range.start.line - b.range.start.line
    );
  });
  return ranked[0].message;
}

/**
 * "Have I seen this error before?" — the spoken remainder
 * when given, else the current diagnostic. The answer
 * counts sightings before now; the current occurrence is
 * then recorded, so asking again counts this one.
 */
export async function checkSeenBefore(
  speak: SpeakFn,
  message: string | undefined,
  language: ErrorMemoryLanguage = 'en',
): Promise<void> {
  const text = message?.trim() || currentDiagnosticMessage();
  if (!text) {
    await speak(formatNoErrorHere(language));
    return;
  }
  const now = Date.now();
  const prior = store.lookup(text);
  const answer = formatSeenBefore(prior, text, now, language);
  store.record(text, now);
  await speak(answer);
}

/** "What errors keep coming back?" — most frequent, capped. */
export async function recurringErrors(
  speak: SpeakFn,
  language: ErrorMemoryLanguage = 'en',
): Promise<void> {
  await speak(
    formatFrequentErrors(store.mostFrequent(5), Date.now(), language),
  );
}

/** "Forget remembered errors" — exact phrase only (parser). */
export async function forgetRememberedErrors(
  speak: SpeakFn,
  language: ErrorMemoryLanguage = 'en',
): Promise<void> {
  await speak(formatForgotten(store.clear(), language));
}

/** "Remember this error …" — record from spoken text. */
export async function rememberError(
  speak: SpeakFn,
  message: string,
  language: ErrorMemoryLanguage = 'en',
): Promise<void> {
  await speak(
    formatRemembered(store.record(message, Date.now()), language),
  );
}

/**
 * "Remember the fix was …" — attach the note to the most
 * recently seen remembered error; failing that, to the
 * current diagnostic (recorded first); failing that, an
 * honest no. The note is redacted before storing.
 */
export async function rememberFix(
  speak: SpeakFn,
  note: string,
  language: ErrorMemoryLanguage = 'en',
): Promise<void> {
  const now = Date.now();
  let entry = store.setFixNoteForLatest(note, now);
  if (!entry) {
    const current = currentDiagnosticMessage();
    if (current) {
      entry = store.record(current, now, note).entry;
    }
  }
  if (!entry) {
    await speak(formatNoFixTarget(language));
    return;
  }
  await speak(formatFixRecorded(entry, language));
}
