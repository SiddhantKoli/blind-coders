/**
 * Voice command handlers.
 *
 * Each handler does one editor job and, where it makes sense, reads the
 * result back aloud through the supplied `speak` callback so the user hears
 * what happened. Handlers never touch the Gradium key or the SDK directly —
 * they go through GradiumVoice (gradium.ts).
 */

import * as vscode from 'vscode';

export type SpeakFn = (text: string) => Promise<void>;

/** Open the best-matching file by (partial) name and read its name aloud. */
export async function openFileByName(
  query: string,
  speak: SpeakFn,
): Promise<void> {
  const trimmed = query.trim();
  if (!trimmed) {
    await speak('Which file? Say a file name.');
    return;
  }
  const files = await vscode.workspace.findFiles(
    `**/*${trimmed}*`,
    '**/node_modules/**',
    5,
  );
  if (files.length === 0) {
    await speak(`No file matching ${trimmed} found.`);
    return;
  }
  const doc = await vscode.workspace.openTextDocument(files[0]);
  await vscode.window.showTextDocument(doc);
  await speak(`Opened ${doc.fileName.split(/[\\/]/).pop()}.`);
}

/** Go to a 1-based line number in the active editor and read that line. */
export async function goToLine(line: number, speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const lineCount = editor.document.lineCount;
  const target = Math.max(1, Math.min(line, lineCount)) - 1;
  const pos = new vscode.Position(target, 0);
  editor.selection = new vscode.Selection(pos, pos);
  editor.revealRange(new vscode.Range(pos, pos));
  await speak(`Line ${target + 1}: ${editor.document.lineAt(target).text}`);
}

/** Read the line under the cursor aloud. */
export async function readCurrentLine(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const line = editor.selection.active.line + 1;
  const text = editor.document.lineAt(line - 1).text || '(blank line)';
  await speak(`Line ${line}: ${text}`);
}

/** Read the current selection aloud, or the current line if nothing is selected. */
export async function readSelection(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const selected = editor.document.getText(editor.selection);
  if (selected.trim()) {
    await speak(selected);
  } else {
    await readCurrentLine(speak);
  }
}

/** Read the problems (errors/warnings) in the active file aloud. */
export async function readProblems(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const diagnostics = vscode.languages.getDiagnostics(editor.document.uri);
  if (diagnostics.length === 0) {
    await speak('No problems in this file.');
    return;
  }
  const errors = diagnostics.filter(
    (d) => d.severity === vscode.DiagnosticSeverity.Error,
  ).length;
  const warnings = diagnostics.length - errors;
  const first = diagnostics
    .slice(0, 3)
    .map(
      (d) =>
        `line ${d.range.start.line + 1}: ${d.message}`,
    )
    .join('. ');
  await speak(
    `${diagnostics.length} problems: ${errors} errors, ${warnings} warnings. ${first}`,
  );
}

/**
 * Insert dictated text at the cursor (Phase 1: the transcript comes from
 * Gradium STT; the caller passes the final text in).
 */
export async function dictateText(text: string, speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return;
  }
  await editor.edit((edit) => {
    edit.insert(editor.selection.active, trimmed);
  });
  await speak(`Inserted: ${trimmed}`);
}
