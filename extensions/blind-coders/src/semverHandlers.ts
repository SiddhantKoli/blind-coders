/**
 * Semver range reader — VS Code wiring for semverPure.ts.
 *
 * "Explain this version range" reads the selection when it holds
 * a range, else the range at or nearest the cursor on the current
 * line (a package.json dependency value, cursor on the name or
 * the value). "Does version 1.5.0 satisfy this range" checks a
 * dictated version against that range, or against a dictated
 * range ("is 2.0.0 allowed by ^1.2.3") with no editor needed.
 * "What is the latest allowed version" speaks the upper bound
 * honestly and never looks anything up. Asked in Hindi, answers
 * are spoken in Hindi. Nothing here edits anything.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  explainRange,
  findRangeInLine,
  findRangeInSelection,
  formatCheckVersion,
  formatLatestAllowed,
  formatRangeInvalid,
  formatRangeNoEditor,
  formatRangeNotFound,
  parseRange,
  parseVersion,
} from './semverPure';
import type { SemverLanguage, SemverRange } from './semverPure';

/** The range the user means: selection, then the cursor line. */
function rangeAtCursor(): string | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return undefined;
  }
  const selection = editor.selection;
  if (!selection.isEmpty) {
    const found = findRangeInSelection(
      editor.document.getText(selection),
    );
    if (found) {
      return found;
    }
  }
  return findRangeInLine(
    editor.document.lineAt(selection.active.line).text,
    selection.active.character,
  );
}

async function withRange(
  speak: SpeakFn,
  language: SemverLanguage,
  dictated: string | undefined,
  use: (range: SemverRange) => string,
): Promise<void> {
  const found = dictated ?? rangeAtCursor();
  if (!found) {
    await speak(
      vscode.window.activeTextEditor
        ? formatRangeNotFound(language)
        : formatRangeNoEditor(language),
    );
    return;
  }
  const parsed = parseRange(found);
  if (!parsed.ok) {
    await speak(formatRangeInvalid(found, parsed, language));
    return;
  }
  await speak(use(parsed.range));
}

export async function explainVersionRange(
  speak: SpeakFn,
  language: SemverLanguage = 'en',
  range?: string,
): Promise<void> {
  await withRange(speak, language, range, (parsed) =>
    explainRange(parsed, language),
  );
}

export async function latestAllowedVersion(
  speak: SpeakFn,
  language: SemverLanguage = 'en',
  range?: string,
): Promise<void> {
  await withRange(speak, language, range, (parsed) =>
    formatLatestAllowed(parsed, language),
  );
}

export async function checkVersionRange(
  speak: SpeakFn,
  versionText: string,
  language: SemverLanguage = 'en',
  range?: string,
): Promise<void> {
  const parsedVersion = parseVersion(versionText);
  if (!parsedVersion.ok) {
    await speak(
      language === 'hi'
        ? parsedVersion.errorHi
        : parsedVersion.error,
    );
    return;
  }
  await withRange(speak, language, range, (parsed) =>
    formatCheckVersion(parsedVersion.version, parsed, language),
  );
}
