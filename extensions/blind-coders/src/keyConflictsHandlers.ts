/**
 * Keybinding conflict reader — VS Code wiring for
 * keyConflictsPure.ts.
 *
 * Discovery, in order: the open file when it is a
 * keybindings.json (unsaved changes included) or a
 * package.json that actually contributes keybindings;
 * otherwise each workspace folder's .vscode/keybindings.json
 * plus its root package.json when that contributes
 * keybindings (bounded folder count and file size). A root
 * package.json with no keybindings is not a source, and a
 * malformed one is named rather than silently skipped.
 * Nothing found is said honestly, including where we
 * looked. User-level keybindings outside the workspace are
 * never read — the spoken text says so every time.
 * Read-only and offline: no keybinding is ever edited.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  analyseKeybindingSources,
  formatBoundToKey,
  formatChordShortcuts,
  formatKeybindingConflicts,
  formatNoKeybindingsFound,
  formatWhichShortcutsConflict,
  parsePackageKeybindingsText,
} from './keyConflictsPure';
import type {
  KeybindingReport,
  KeybindingSourceText,
  KeyConflictsLanguage,
} from './keyConflictsPure';

const MAX_KEYBINDING_BYTES = 1024 * 1024;
const MAX_WORKSPACE_FOLDERS = 4;

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

async function readIfPresent(
  uri: vscode.Uri,
): Promise<string | undefined> {
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.size > MAX_KEYBINDING_BYTES) {
      return undefined;
    }
    const bytes = await vscode.workspace.fs.readFile(uri);
    if (bytes.byteLength > MAX_KEYBINDING_BYTES) {
      return undefined;
    }
    return Buffer.from(bytes).toString('utf8');
  } catch {
    return undefined;
  }
}

async function collectSources(): Promise<KeybindingSourceText[]> {
  const editor = vscode.window.activeTextEditor;
  if (editor) {
    const name = baseName(editor.document.fileName);
    if (name === 'keybindings.json') {
      return [
        {
          label: 'keybindings.json (open file)',
          text: editor.document.getText(),
          kind: 'keybindings',
        },
      ];
    }
    if (name === 'package.json') {
      const text = editor.document.getText();
      const parsed = parsePackageKeybindingsText(text);
      if (parsed.hasKeybindings || parsed.malformedDetail) {
        return [
          {
            label: 'package.json contributes.keybindings (open file)',
            text,
            kind: 'package',
          },
        ];
      }
      // An open package.json without keybindings falls
      // through to the workspace search below.
    }
  }
  const sources: KeybindingSourceText[] = [];
  const folders = (vscode.workspace.workspaceFolders ?? []).slice(
    0,
    MAX_WORKSPACE_FOLDERS,
  );
  for (const folder of folders) {
    const keybindingsText = await readIfPresent(
      vscode.Uri.joinPath(folder.uri, '.vscode', 'keybindings.json'),
    );
    if (keybindingsText !== undefined) {
      sources.push({
        label: '.vscode/keybindings.json',
        text: keybindingsText,
        kind: 'keybindings',
      });
    }
    const packageText = await readIfPresent(
      vscode.Uri.joinPath(folder.uri, 'package.json'),
    );
    if (packageText !== undefined) {
      const parsed = parsePackageKeybindingsText(packageText);
      if (parsed.hasKeybindings || parsed.malformedDetail) {
        sources.push({
          label: 'package.json contributes.keybindings',
          text: packageText,
          kind: 'package',
        });
      }
    }
  }
  return sources;
}

async function collectReport(): Promise<KeybindingReport | undefined> {
  const sources = await collectSources();
  if (sources.length === 0) {
    return undefined;
  }
  return analyseKeybindingSources(sources);
}

export async function checkKeybindingConflicts(
  speak: SpeakFn,
  language: KeyConflictsLanguage = 'en',
): Promise<void> {
  const report = await collectReport();
  await speak(
    report
      ? formatKeybindingConflicts(report, language)
      : formatNoKeybindingsFound(language),
  );
}

export async function whichShortcutsConflict(
  speak: SpeakFn,
  language: KeyConflictsLanguage = 'en',
): Promise<void> {
  const report = await collectReport();
  await speak(
    report
      ? formatWhichShortcutsConflict(report, language)
      : formatNoKeybindingsFound(language),
  );
}

export async function whatIsBoundToKey(
  speak: SpeakFn,
  key?: string,
  language: KeyConflictsLanguage = 'en',
): Promise<void> {
  const report = await collectReport();
  if (!report) {
    await speak(formatNoKeybindingsFound(language));
    return;
  }
  // The palette command names no key, so it lists the chord
  // shortcuts and teaches the spoken form instead.
  await speak(
    key
      ? formatBoundToKey(report, key, language)
      : formatChordShortcuts(report, language),
  );
}
