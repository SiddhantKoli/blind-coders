/**
 * pre-commit config reader — VS Code wiring for
 * precommitPure.ts.
 *
 * "Explain this pre-commit config" reads the active file when
 * it is a .pre-commit-config.yaml/.yml; otherwise it looks for
 * one beside the active file, walking up to the workspace
 * root, so a package in a subfolder answers about its own
 * hooks first. Read-only and offline: hooks are never
 * installed and never run, and a repo URL is spoken as its
 * host only. Asked in Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatPrecommitCommitHooks,
  formatPrecommitExplain,
  formatPrecommitHooks,
  formatPrecommitNoFile,
  formatPrecommitTooLarge,
  isPrecommitName,
} from './precommitPure';
import type { PrecommitLanguage } from './precommitPure';

const MAX_PRECOMMIT_BYTES = 1024 * 1024;
const CONFIG_NAMES = ['.pre-commit-config.yaml', '.pre-commit-config.yml'];

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).at(-1) ?? fsPath;
}

function parentPath(fsPath: string): string {
  const cut = Math.max(fsPath.lastIndexOf('/'), fsPath.lastIndexOf('\\'));
  return cut > 0 ? fsPath.slice(0, cut) : fsPath;
}

type Load =
  | { ok: true; fileName: string; text: string }
  | { ok: false; spoken: string };

async function readCandidate(
  uri: vscode.Uri,
  language: PrecommitLanguage,
): Promise<Load | undefined> {
  const fileName = baseName(uri.fsPath);
  let size: number;
  try {
    // Stat first: a missing file falls through to the next
    // directory, never reads as an empty config.
    size = (await vscode.workspace.fs.stat(uri)).size;
  } catch {
    return undefined;
  }
  if (size > MAX_PRECOMMIT_BYTES) {
    return { ok: false, spoken: formatPrecommitTooLarge(fileName, language) };
  }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    return { ok: true, fileName, text: new TextDecoder().decode(bytes) };
  } catch {
    return undefined;
  }
}

function containingRoot(fsPath: string | undefined): string | undefined {
  if (!fsPath) {
    return undefined;
  }
  const folders = vscode.workspace.workspaceFolders ?? [];
  return folders.find(
    (folder) =>
      fsPath === folder.uri.fsPath ||
      fsPath.startsWith(`${folder.uri.fsPath}/`) ||
      fsPath.startsWith(`${folder.uri.fsPath}\\`),
  )?.uri.fsPath;
}

async function loadPrecommit(language: PrecommitLanguage): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const openName = activePath ? baseName(activePath) : undefined;
  if (editor && openName && isPrecommitName(openName)) {
    // The open file itself, unsaved edits included.
    const text = editor.document.getText();
    if (text.length > MAX_PRECOMMIT_BYTES) {
      return {
        ok: false,
        spoken: formatPrecommitTooLarge(openName, language),
      };
    }
    return { ok: true, fileName: openName, text };
  }

  const folders = vscode.workspace.workspaceFolders ?? [];

  // Directories to try, nearest first: from the active file's
  // folder up to its workspace root, else every workspace root.
  const directories: string[] = [];
  const root =
    editor?.document.uri.scheme === 'file'
      ? containingRoot(activePath)
      : undefined;
  if (root && activePath) {
    let dir = parentPath(activePath);
    for (;;) {
      directories.push(dir);
      if (dir === root) {
        break;
      }
      const parent = parentPath(dir);
      if (parent === dir) {
        break;
      }
      dir = parent;
    }
  } else {
    directories.push(...folders.map((folder) => folder.uri.fsPath));
  }

  for (const dir of directories) {
    for (const name of CONFIG_NAMES) {
      const loaded = await readCandidate(
        vscode.Uri.file(`${dir}/${name}`),
        language,
      );
      if (loaded) {
        return loaded;
      }
    }
  }
  return { ok: false, spoken: formatPrecommitNoFile(openName, language) };
}

export async function explainPrecommitConfig(
  speak: SpeakFn,
  language: PrecommitLanguage = 'en',
): Promise<void> {
  const loaded = await loadPrecommit(language);
  await speak(
    loaded.ok
      ? formatPrecommitExplain(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}

export async function listPrecommitHooks(
  speak: SpeakFn,
  language: PrecommitLanguage = 'en',
): Promise<void> {
  const loaded = await loadPrecommit(language);
  await speak(
    loaded.ok
      ? formatPrecommitHooks(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}

export async function precommitHooksOnCommit(
  speak: SpeakFn,
  language: PrecommitLanguage = 'en',
): Promise<void> {
  const loaded = await loadPrecommit(language);
  await speak(
    loaded.ok
      ? formatPrecommitCommitHooks(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}
