/**
 * Regex explainer — VS Code wiring for regexPure.ts (loop 16,
 * FEATURE AL). Deterministic and offline: no AI call, ever.
 *
 * "Explain this regex" reads the selection if there is one, else
 * the regex at or nearest the cursor on the current line (a
 * /literal/flags, a Python r"..." string, a new RegExp("...")
 * call, or a string plainly holding a pattern). "Explain regex
 * ^[a-z]+$" explains a dictated pattern. "Test this regex against
 * abc123" runs the pattern against the dictated sample only after
 * the pure guard has refused nested-quantifier and ambiguous
 * alternation shapes — a synchronous RegExp cannot be interrupted,
 * so refusal up front is the timeout guard, and it says so.
 * Asked in Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  explainRegex as explainFound,
  findRegexOnLine,
  formatNoRegex,
  formatRegexNoEditor,
  parseRegexSource,
  testRegex as testFound,
} from './regexPure';
import type { FoundRegex, RegexLanguage } from './regexPure';

/** The regex the user means: dictated, selected, or near the cursor. */
function resolveRegex(
  dictated: string | undefined,
): FoundRegex | 'noEditor' | undefined {
  if (dictated) {
    const found = parseRegexSource(dictated);
    return { ...found, source: 'dictated' };
  }
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return 'noEditor';
  }
  const selection = editor.selection;
  if (!selection.isEmpty) {
    const selected = editor.document.getText(selection).trim();
    if (selected && !selected.includes('\n')) {
      if (/^\S+$/.test(selected) || /^[/"'`rR]/.test(selected)) {
        return parseRegexSource(selected);
      }
      return findRegexOnLine(selected, 0) ?? parseRegexSource(selected);
    }
  }
  const line = editor.document.lineAt(selection.active.line).text;
  return findRegexOnLine(line, selection.active.character);
}

/** "Explain this regex" / "explain regex ^[a-z]+$". */
export async function explainRegex(
  speak: SpeakFn,
  language: RegexLanguage = 'en',
  dictated?: string,
): Promise<void> {
  const found = resolveRegex(dictated);
  if (found === 'noEditor') {
    await speak(formatRegexNoEditor(language));
    return;
  }
  if (!found) {
    await speak(formatNoRegex(language));
    return;
  }
  await speak(explainFound(found, language));
}

/**
 * "Test this regex against <sample>". From the palette there is no
 * dictated sample, so an input box asks for one; cancelling it
 * tests nothing and says so.
 */
export async function testRegex(
  speak: SpeakFn,
  language: RegexLanguage = 'en',
  sample?: string,
  dictated?: string,
): Promise<void> {
  const found = resolveRegex(dictated);
  if (found === 'noEditor') {
    await speak(formatRegexNoEditor(language));
    return;
  }
  if (!found) {
    await speak(formatNoRegex(language));
    return;
  }
  let text = sample;
  if (text === undefined) {
    text = await vscode.window.showInputBox({
      prompt:
        language === 'hi'
          ? 'Regex को किस sample text पर test करूँ?'
          : 'Sample text to test the regex against',
      placeHolder: 'abc123',
    });
    if (text === undefined) {
      await speak(
        language === 'hi'
          ? 'Test रद्द कर दिया। कुछ नहीं चलाया।'
          : 'Test cancelled. I did not run anything.',
      );
      return;
    }
  }
  await speak(testFound(found, text, language));
}
