/**
 * Spoken "where was I" reorientation — VS Code wiring for
 * whereWasIPure.ts.
 *
 * Gathers a plain snapshot from APIs the codebase already uses:
 * the active editor, tab groups for open editors and dirty
 * flags, workspace diagnostics, the session tracker's last
 * command, and read-only `git status --porcelain=v2 --branch`
 * via execFile with a fixed argument array (no shell, nothing
 * spoken reaches the command line, timeout and output capped —
 * the same shape as diffRiskHandlers.ts). Every source failure
 * degrades to an honest unknown in the briefing; gathering
 * never throws. Read-only: it changes nothing.
 */

import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { SpeakFn } from './commands';
import { sessionTracker } from './sessionRecap';
import {
  formatNeedsAttention,
  formatOpenRightNow,
  formatWhereWasI,
  parseGitStatusPorcelainV2,
} from './whereWasIPure';
import type {
  OpenEditorSnapshot,
  WhereWasILanguage,
  WhereWasISnapshot,
} from './whereWasIPure';

const execFileAsync = promisify(execFile);

/** Open editors gathered at most, so a huge window stays bounded. */
const MAX_EDITORS_GATHERED = 200;

function displayName(uri: vscode.Uri): string {
  return uri.scheme === 'file'
    ? vscode.workspace.asRelativePath(uri, false)
    : uri.path.split('/').pop() || uri.path;
}

function gatherActive(snapshot: WhereWasISnapshot): void {
  try {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      snapshot.activeFile = null;
      return;
    }
    snapshot.activeFile = displayName(editor.document.uri);
    snapshot.activeLine = editor.selection.active.line + 1;
    const selection = editor.selection;
    if (!selection.isEmpty) {
      snapshot.selectionLines =
        selection.end.line - selection.start.line + 1;
      try {
        snapshot.selectionChars =
          editor.document.offsetAt(selection.end) -
          editor.document.offsetAt(selection.start);
      } catch {
        snapshot.selectionChars =
          selection.start.line === selection.end.line
            ? selection.end.character - selection.start.character
            : undefined;
      }
    } else {
      snapshot.selectionChars = 0;
    }
  } catch {
    snapshot.activeFile = undefined;
  }
}

function tabUri(tab: vscode.Tab): vscode.Uri | undefined {
  const input = tab.input;
  if (input instanceof vscode.TabInputText) {
    return input.uri;
  }
  if (input instanceof vscode.TabInputTextDiff) {
    return input.modified;
  }
  if (
    input instanceof vscode.TabInputCustom ||
    input instanceof vscode.TabInputNotebook
  ) {
    return input.uri;
  }
  if (input instanceof vscode.TabInputNotebookDiff) {
    return input.modified;
  }
  return undefined;
}

function gatherOpenEditors(snapshot: WhereWasISnapshot): void {
  try {
    const groups = vscode.window.tabGroups?.all;
    if (!groups) {
      snapshot.openEditors = undefined;
      snapshot.unsavedCount = undefined;
      return;
    }
    const editors: OpenEditorSnapshot[] = [];
    for (const group of groups) {
      for (const tab of group.tabs) {
        if (editors.length >= MAX_EDITORS_GATHERED) {
          break;
        }
        const uri = tabUri(tab);
        const doc = uri
          ? vscode.workspace.textDocuments.find(
              (d) => d.uri.toString() === uri.toString(),
            )
          : undefined;
        editors.push({
          name: uri ? displayName(uri) : tab.label,
          dirty: tab.isDirty || (doc?.isDirty ?? false),
          active: group.isActive && tab.isActive,
        });
      }
    }
    snapshot.openEditors = editors;
    snapshot.unsavedCount = editors.filter((e) => e.dirty).length;
  } catch {
    snapshot.openEditors = undefined;
    snapshot.unsavedCount = undefined;
  }
}

function gatherDiagnostics(snapshot: WhereWasISnapshot): void {
  try {
    let errors = 0;
    let warnings = 0;
    let worstFile: string | undefined;
    let worstErrors = 0;
    for (const [uri, diagnostics] of vscode.languages.getDiagnostics()) {
      let fileErrors = 0;
      for (const diagnostic of diagnostics) {
        if (diagnostic.severity === vscode.DiagnosticSeverity.Error) {
          errors += 1;
          fileErrors += 1;
        } else if (
          diagnostic.severity === vscode.DiagnosticSeverity.Warning
        ) {
          warnings += 1;
        }
      }
      if (fileErrors > worstErrors) {
        worstErrors = fileErrors;
        worstFile = displayName(uri);
      }
    }
    snapshot.diagnostics = {
      errors,
      warnings,
      ...(worstFile ? { worstFile, worstErrors } : {}),
    };
  } catch {
    snapshot.diagnostics = undefined;
  }
}

async function gatherGit(snapshot: WhereWasISnapshot): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    snapshot.git = null;
    snapshot.gitUnavailableReason = 'noFolder';
    return;
  }
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['status', '--porcelain=v2', '--branch', '--untracked-files=normal'],
      {
        cwd: folder.uri.fsPath,
        timeout: 10000,
        maxBuffer: 1024 * 1024,
      },
    );
    snapshot.git = parseGitStatusPorcelainV2(stdout);
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { stderr?: string };
    if ((e.stderr ?? '').includes('not a git repository')) {
      snapshot.git = null;
      snapshot.gitUnavailableReason = 'notRepo';
    } else {
      // Git missing, timed out, or failed some other way: the
      // briefing says git state is not available, never guesses.
      snapshot.git = undefined;
      snapshot.gitUnavailableReason = 'failed';
    }
  }
}

function gatherLastCommand(snapshot: WhereWasISnapshot): void {
  try {
    const recent = sessionTracker.snapshot().recentCommands;
    snapshot.lastCommand = recent.length > 0 ? recent[recent.length - 1] : null;
  } catch {
    snapshot.lastCommand = undefined;
  }
}

async function gatherSnapshot(): Promise<WhereWasISnapshot> {
  const snapshot: WhereWasISnapshot = { hour: new Date().getHours() };
  gatherActive(snapshot);
  gatherOpenEditors(snapshot);
  gatherDiagnostics(snapshot);
  gatherLastCommand(snapshot);
  await gatherGit(snapshot);
  return snapshot;
}

/** "Where was I" / "catch me up" — the full briefing. */
export async function whereWasIAloud(
  speak: SpeakFn,
  language: WhereWasILanguage = 'en',
): Promise<void> {
  await speak(formatWhereWasI(await gatherSnapshot(), language));
}

/** "What is open right now" — editors and dirty flags. */
export async function openRightNowAloud(
  speak: SpeakFn,
  language: WhereWasILanguage = 'en',
): Promise<void> {
  await speak(formatOpenRightNow(await gatherSnapshot(), language));
}

/** "What needs attention" — errors, unsaved, uncommitted, ranked. */
export async function needsAttentionAloud(
  speak: SpeakFn,
  language: WhereWasILanguage = 'en',
): Promise<void> {
  await speak(formatNeedsAttention(await gatherSnapshot(), language));
}
