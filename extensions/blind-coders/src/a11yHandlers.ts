/**
 * Accessibility audit — VS Code wiring for a11yPure.ts.
 *
 * "Check accessibility of this file" scans the current file's
 * markup statically and speaks the summary with issues capped;
 * "next accessibility issue" re-scans (so edits since the audit
 * are honoured), jumps the cursor to the next issue after the
 * cursor — wrapping to the top, announced — and speaks it with
 * its fix hint; "list headings and landmarks in this page"
 * speaks the page structure. Nothing here edits anything.
 * Asked in Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  auditMarkup,
  formatA11yAudit,
  formatA11yIssueStep,
  formatA11yNoEditor,
  formatA11yNoIssues,
  formatA11yStructure,
} from './a11yPure';
import type { A11yAudit, A11yLanguage } from './a11yPure';

interface CurrentFile {
  editor: vscode.TextEditor;
  fileName: string;
  audit: A11yAudit;
}

function currentFile(): CurrentFile | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return undefined;
  }
  const fileName =
    editor.document.fileName.split(/[\\/]/).pop() ??
    editor.document.fileName;
  return {
    editor,
    fileName,
    audit: auditMarkup(editor.document.getText()),
  };
}

export async function auditAccessibility(
  speak: SpeakFn,
  language: A11yLanguage = 'en',
): Promise<void> {
  const current = currentFile();
  if (!current) {
    await speak(formatA11yNoEditor(language));
    return;
  }
  await speak(formatA11yAudit(current.audit, current.fileName, language));
}

export async function nextAccessibilityIssue(
  speak: SpeakFn,
  language: A11yLanguage = 'en',
): Promise<void> {
  const current = currentFile();
  if (!current) {
    await speak(formatA11yNoEditor(language));
    return;
  }
  const { editor, fileName, audit } = current;
  if (audit.issues.length === 0) {
    await speak(
      audit.elementCount === 0
        ? formatA11yAudit(audit, fileName, language)
        : formatA11yNoIssues(fileName, language),
    );
    return;
  }
  const cursorLine = editor.selection.active.line + 1;
  let index = audit.issues.findIndex((issue) => issue.line > cursorLine);
  let wrapped = false;
  if (index === -1) {
    index = 0;
    wrapped = true;
  }
  const issue = audit.issues[index];
  const position = new vscode.Position(
    issue.line - 1,
    Math.max(0, issue.column - 1),
  );
  editor.selection = new vscode.Selection(position, position);
  editor.revealRange(new vscode.Range(position, position));
  await speak(
    formatA11yIssueStep(issue, index, audit.issues.length, wrapped, language),
  );
}

export async function listHeadingsAndLandmarks(
  speak: SpeakFn,
  language: A11yLanguage = 'en',
): Promise<void> {
  const current = currentFile();
  if (!current) {
    await speak(formatA11yNoEditor(language));
    return;
  }
  await speak(
    formatA11yStructure(current.audit, current.fileName, language),
  );
}
