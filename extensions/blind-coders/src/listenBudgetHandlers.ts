/**
 * Listening-budget summariser — VS Code wiring for
 * listenBudgetPure.ts.
 *
 * Summarises the active editor's file (unsaved changes
 * included) within a spoken time budget, keeps the
 * continuation chunks in memory so "continue the summary"
 * speaks the next budget-sized chunk, and estimates how
 * long the file or selection would take to hear. A new
 * summary resets the continuation state. Read-only and
 * offline: nothing is run and no AI is called.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  buildListenSummary,
  formatListeningTime,
  formatNoFileForListen,
  formatNoSummaryInProgress,
  formatSummaryDone,
} from './listenBudgetPure';
import type { ListenLanguage } from './listenBudgetPure';

interface PendingSummary {
  chunks: string[];
  /** Index of the next chunk to speak. */
  next: number;
  fileName: string;
}

let pending: PendingSummary | undefined;

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export async function summariseFileWithinBudget(
  speak: SpeakFn,
  budgetSeconds = 30,
  language: ListenLanguage = 'en',
  defaulted = false,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    pending = undefined;
    await speak(formatNoFileForListen(language));
    return;
  }
  const fileName = baseName(editor.document.fileName);
  const plan = buildListenSummary({
    fileName,
    languageId: editor.document.languageId,
    text: editor.document.getText(),
    budgetSeconds,
    language,
    defaulted,
  });
  // A new summary resets any earlier continuation state,
  // even when this one fits in a single chunk: continuing
  // afterwards honestly says that was everything.
  pending = { chunks: plan.chunks, next: 1, fileName };
  await speak(plan.chunks[0]);
}

export async function continueListenSummary(
  speak: SpeakFn,
  language: ListenLanguage = 'en',
): Promise<void> {
  if (!pending) {
    await speak(formatNoSummaryInProgress(language));
    return;
  }
  if (pending.next >= pending.chunks.length) {
    await speak(formatSummaryDone(language));
    return;
  }
  const chunk = pending.chunks[pending.next];
  pending.next++;
  await speak(chunk);
}

export async function listeningTimeAloud(
  speak: SpeakFn,
  scope: 'file' | 'selection' | 'auto' = 'auto',
  language: ListenLanguage = 'en',
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(formatNoFileForListen(language));
    return;
  }
  const selectionText = editor.document.getText(editor.selection);
  const useSelection =
    scope === 'selection' ||
    (scope === 'auto' && selectionText.trim().length > 0);
  if (scope === 'selection' && selectionText.trim().length === 0) {
    await speak(
      language === 'hi'
        ? 'कुछ चुना नहीं गया है, इसलिए चुने हुए हिस्से का समय नहीं बता सकता।'
        : 'Nothing is selected, so I cannot time the selection.',
    );
    return;
  }
  await speak(
    formatListeningTime({
      fileName: baseName(editor.document.fileName),
      scope: useSelection ? 'selection' : 'file',
      text: useSelection ? selectionText : editor.document.getText(),
      language,
    }),
  );
}
