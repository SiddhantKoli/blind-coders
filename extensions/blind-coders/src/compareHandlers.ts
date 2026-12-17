/**
 * Compare files by voice — VS Code wiring for comparePure.ts
 * (loop 16, FEATURE AK).
 *
 * "Compare this file with clipboard" and "compare with auth"
 * (another open editor, matched by spoken name; ambiguous and
 * missing names are named back) speak identical-or-how-many-lines-
 * differ with a capped hunk summary and the first differing lines.
 * "Next/previous difference" jumps the cursor to the next hunk in
 * the current file and speaks both sides, capped.
 *
 * Privacy: secret files (isSecretPath) are refused by name before
 * any content is read, on either side. Clipboard content is never
 * stored or logged — the remembered comparison holds only which
 * two sides to re-read, so stepping re-reads the clipboard (or the
 * other document) fresh and recomputes; differing lines are spoken
 * capped and redacted by comparePure. Asked in Hindi, answers are
 * spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import { isSecretPath } from './codebase';
import {
  diffLines,
  formatCompareAmbiguous,
  formatCompareBinary,
  formatCompareClipboardEmpty,
  formatCompareNoEditor,
  formatCompareNoMatch,
  formatCompareSameFile,
  formatCompareSecret,
  formatCompareSummary,
  formatComparisonGone,
  formatDifferenceStep,
  formatNoComparisonYet,
  looksBinary,
  resolveOpenFileMatch,
  stepDifferenceIndex,
} from './comparePure';
import type { CompareLabels, CompareLanguage } from './comparePure';

interface RememberedComparison {
  /** URI string of the file that was current at compare time. */
  aUri: string;
  kind: 'clipboard' | 'file';
  /** URI string of the other open file (kind 'file' only). */
  otherUri?: string;
  /** Basename of the other file, for spoken labels. */
  otherLabel?: string;
  language: CompareLanguage;
}

/** Only the identities of the two sides — never their content. */
let remembered: RememberedComparison | undefined;

/** Drop the remembered comparison (deactivation, tests). */
export function clearComparison(): void {
  remembered = undefined;
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function labelsFor(
  aLabel: string,
  comparison: Pick<RememberedComparison, 'kind' | 'otherLabel'>,
  language: CompareLanguage,
): CompareLabels {
  return {
    a: aLabel,
    b:
      comparison.kind === 'clipboard'
        ? language === 'hi'
          ? 'क्लिपबोर्ड'
          : 'the clipboard'
        : (comparison.otherLabel ?? 'the other file'),
  };
}

interface OpenFile {
  uri: vscode.Uri;
  label: string;
  pathLabel: string;
}

/** Every open text editor: tabs first (all splits), then any loaded
 * document without a tab. Deduplicated by URI. */
function collectOpenFiles(): OpenFile[] {
  const seen = new Set<string>();
  const files: OpenFile[] = [];
  const add = (uri: vscode.Uri): void => {
    const key = uri.toString();
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    const label = baseName(uri.fsPath || uri.path);
    files.push({
      uri,
      label,
      pathLabel:
        uri.scheme === 'file'
          ? vscode.workspace.asRelativePath(uri, false)
          : label,
    });
  };
  for (const group of vscode.window.tabGroups?.all ?? []) {
    for (const tab of group.tabs) {
      if (tab.input instanceof vscode.TabInputText) {
        add(tab.input.uri);
      } else if (tab.input instanceof vscode.TabInputTextDiff) {
        add(tab.input.modified);
      }
    }
  }
  for (const doc of vscode.workspace.textDocuments) {
    add(doc.uri);
  }
  return files;
}

/** The other document's live text (unsaved edits included). */
async function readOpenFile(uri: vscode.Uri): Promise<string> {
  const loaded = vscode.workspace.textDocuments.find(
    (doc) => doc.uri.toString() === uri.toString(),
  );
  const doc = loaded ?? (await vscode.workspace.openTextDocument(uri));
  return doc.getText();
}

interface CurrentFile {
  editor: vscode.TextEditor;
  label: string;
  text: string;
}

/** The current file, or a spoken refusal (no editor / secret /
 * binary) and undefined. */
async function currentFile(
  speak: SpeakFn,
  language: CompareLanguage,
): Promise<CurrentFile | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(formatCompareNoEditor(language));
    return undefined;
  }
  const label = baseName(editor.document.fileName);
  if (isSecretPath(editor.document.uri.fsPath || editor.document.fileName)) {
    await speak(formatCompareSecret(label, language));
    return undefined;
  }
  const text = editor.document.getText();
  if (looksBinary(text)) {
    await speak(formatCompareBinary(label, language));
    return undefined;
  }
  return { editor, label, text };
}

async function runCompare(
  speak: SpeakFn,
  current: CurrentFile,
  otherText: string,
  comparison: RememberedComparison,
): Promise<void> {
  remembered = comparison;
  const result = diffLines(current.text, otherText);
  await speak(
    formatCompareSummary(
      result,
      labelsFor(current.label, comparison, comparison.language),
      comparison.language,
    ),
  );
}

/** "Compare this file with clipboard". */
export async function compareWithClipboard(
  speak: SpeakFn,
  language: CompareLanguage = 'en',
): Promise<void> {
  const current = await currentFile(speak, language);
  if (!current) {
    return;
  }
  const clipboard = await vscode.env.clipboard.readText();
  if (clipboard.trim() === '') {
    await speak(formatCompareClipboardEmpty(language));
    return;
  }
  if (looksBinary(clipboard)) {
    await speak(
      formatCompareBinary(
        language === 'hi' ? 'क्लिपबोर्ड' : 'The clipboard',
        language,
      ),
    );
    return;
  }
  await runCompare(speak, current, clipboard, {
    aUri: current.editor.document.uri.toString(),
    kind: 'clipboard',
    language,
  });
}

/** "Compare with auth" — another open editor, by spoken name. */
export async function compareWithOpenFile(
  name: string,
  speak: SpeakFn,
  language: CompareLanguage = 'en',
): Promise<void> {
  const current = await currentFile(speak, language);
  if (!current) {
    return;
  }
  const currentUri = current.editor.document.uri.toString();
  const candidates = collectOpenFiles().filter(
    (file) => file.uri.toString() !== currentUri,
  );
  const match = resolveOpenFileMatch(name, candidates);
  if (match.kind === 'ambiguous') {
    await speak(formatCompareAmbiguous(name, match.labels, language));
    return;
  }
  if (match.kind === 'none') {
    // The only match may be this file itself — say so plainly.
    const self = resolveOpenFileMatch(name, [
      { label: current.label, pathLabel: current.label },
    ]);
    if (self.kind === 'one') {
      await speak(formatCompareSameFile(current.label, language));
      return;
    }
    await speak(
      formatCompareNoMatch(
        name,
        candidates.map((file) => file.label),
        language,
      ),
    );
    return;
  }
  const other = candidates[match.index];
  if (isSecretPath(other.uri.fsPath || other.uri.path)) {
    await speak(formatCompareSecret(other.label, language));
    return;
  }
  const otherText = await readOpenFile(other.uri);
  if (looksBinary(otherText)) {
    await speak(formatCompareBinary(other.label, language));
    return;
  }
  await runCompare(speak, current, otherText, {
    aUri: currentUri,
    kind: 'file',
    otherUri: other.uri.toString(),
    otherLabel: other.label,
    language,
  });
}

/**
 * "Next/previous difference" — re-read both sides of the remembered
 * comparison, recompute, jump the cursor to the neighbouring hunk
 * and speak both sides capped. Nothing about the content was kept
 * between asks, so edits (or a changed clipboard) are simply what
 * the fresh diff sees.
 */
export async function stepDifference(
  direction: 'next' | 'previous',
  speak: SpeakFn,
  language?: CompareLanguage,
): Promise<void> {
  const comparison = remembered;
  const spokenLanguage = language ?? comparison?.language ?? 'en';
  if (!comparison) {
    await speak(formatNoComparisonYet(spokenLanguage));
    return;
  }
  const current = await currentFile(speak, spokenLanguage);
  if (!current) {
    return;
  }
  if (current.editor.document.uri.toString() !== comparison.aUri) {
    await speak(formatComparisonGone(spokenLanguage, 'different-file'));
    return;
  }
  let otherText: string;
  if (comparison.kind === 'clipboard') {
    otherText = await vscode.env.clipboard.readText();
    if (otherText.trim() === '') {
      await speak(formatCompareClipboardEmpty(spokenLanguage));
      return;
    }
  } else {
    const other = collectOpenFiles().find(
      (file) => file.uri.toString() === comparison.otherUri,
    );
    if (!other) {
      remembered = undefined;
      await speak(formatComparisonGone(spokenLanguage, 'file-closed'));
      return;
    }
    if (isSecretPath(other.uri.fsPath || other.uri.path)) {
      await speak(formatCompareSecret(other.label, spokenLanguage));
      return;
    }
    otherText = await readOpenFile(other.uri);
  }
  const result = diffLines(current.text, otherText);
  const cursorLine = current.editor.selection.active.line + 1;
  const step = stepDifferenceIndex(result.hunks, cursorLine, direction);
  if (!step) {
    await speak(formatComparisonGone(spokenLanguage, 'now-identical'));
    return;
  }
  const hunk = result.hunks[step.index];
  const targetLine = Math.min(
    Math.max(hunk.aStart, 1),
    Math.max(current.editor.document.lineCount, 1),
  );
  const position = new vscode.Position(targetLine - 1, 0);
  current.editor.selection = new vscode.Selection(position, position);
  current.editor.revealRange(new vscode.Range(position, position));
  await speak(
    formatDifferenceStep(
      result,
      step.index,
      labelsFor(current.label, comparison, spokenLanguage),
      spokenLanguage,
      step.wrapped,
      direction,
    ),
  );
}
