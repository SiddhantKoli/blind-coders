/**
 * Token and hash identifier — VS Code wiring for tokenPure.ts.
 *
 * "What is this token?" takes the selection when there is one,
 * else the token at (or nearest to) the cursor on the current
 * line, saying when it took the nearest. The description is built
 * by the pure identifier and spoken as-is: the token itself is
 * never spoken in full, never logged and never stored — it lives
 * only in this call frame. Nothing here edits anything, touches
 * the clipboard, or goes to the network; a JWT is decoded locally
 * and its signature is explicitly not verified. Asked in Hindi,
 * the answer is spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  cleanTokenCandidate,
  formatTokenNearestPrefix,
  formatTokenNoCandidate,
  formatTokenNoEditor,
  formatTokenSelectionUnclear,
  identifyToken,
  tokenNearOffset,
} from './tokenPure';
import type { TokenLanguage } from './tokenPure';

export async function identifyTokenAtCursor(
  speak: SpeakFn,
  language: TokenLanguage = 'en',
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(formatTokenNoEditor(language));
    return;
  }
  const selection = editor.selection;
  if (!selection.isEmpty) {
    const selected = editor.document.getText(selection);
    const candidate = cleanTokenCandidate(selected);
    if (!candidate) {
      await speak(formatTokenSelectionUnclear(language));
      return;
    }
    await speak(identifyToken(candidate, language).spoken);
    return;
  }
  const line = editor.document.lineAt(selection.active.line).text;
  const found = tokenNearOffset(line, selection.active.character);
  if (!found) {
    await speak(formatTokenNoCandidate(language));
    return;
  }
  const prefix = found.nearest
    ? formatTokenNearestPrefix(language)
    : '';
  await speak(prefix + identifyToken(found.token, language).spoken);
}
