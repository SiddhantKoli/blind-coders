/**
 * Vagrantfile reader — VS Code wiring for vagrantPure.ts.
 *
 * "Explain this vagrantfile" reads the active file when it is
 * a Vagrantfile (unsaved edits included); otherwise it looks
 * for a Vagrantfile beside the active file, walking up to the
 * workspace root, so a file in a subfolder answers about the
 * project Vagrantfile. The file is capped at one megabyte, a
 * refusal named rather than half-read. Read-only: vagrant is
 * never run and no box is downloaded. Asked in Hindi, answers
 * are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatVagrantExplain,
  formatVagrantNoFile,
  formatVagrantPorts,
  formatVagrantProvisioners,
  formatVagrantTooLarge,
  isVagrantFileName,
} from './vagrantPure';
import type { VagrantLanguage } from './vagrantPure';

const MAX_VAGRANT_BYTES = 1024 * 1024;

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

/** Directories from the active file up to its workspace root. */
function searchDirectories(): string[] {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const folders = vscode.workspace.workspaceFolders ?? [];
  const containing =
    activePath && editor?.document.uri.scheme === 'file'
      ? folders.find(
          (folder) =>
            activePath === folder.uri.fsPath ||
            activePath.startsWith(`${folder.uri.fsPath}/`) ||
            activePath.startsWith(`${folder.uri.fsPath}\\`),
        )
      : undefined;
  if (!containing || !activePath) {
    return folders.map((folder) => folder.uri.fsPath);
  }
  const directories: string[] = [];
  let dir = parentPath(activePath);
  for (;;) {
    directories.push(dir);
    if (dir === containing.uri.fsPath) {
      break;
    }
    const parent = parentPath(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  return directories;
}

async function loadVagrant(language: VagrantLanguage): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const openName = activePath ? baseName(activePath) : undefined;
  if (editor && openName && isVagrantFileName(openName)) {
    // The open file itself, unsaved edits included.
    const text = editor.document.getText();
    if (text.length > MAX_VAGRANT_BYTES) {
      return { ok: false, spoken: formatVagrantTooLarge(openName, language) };
    }
    return { ok: true, fileName: openName, text };
  }

  for (const dir of searchDirectories()) {
    const uri = vscode.Uri.file(`${dir}/Vagrantfile`);
    let size: number;
    try {
      // Stat first: a missing file falls through to the next
      // directory, never reads as an empty Vagrantfile.
      size = (await vscode.workspace.fs.stat(uri)).size;
    } catch {
      continue;
    }
    if (size > MAX_VAGRANT_BYTES) {
      return {
        ok: false,
        spoken: formatVagrantTooLarge('Vagrantfile', language),
      };
    }
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      return {
        ok: true,
        fileName: 'Vagrantfile',
        text: new TextDecoder().decode(bytes),
      };
    } catch {
      continue;
    }
  }
  return { ok: false, spoken: formatVagrantNoFile(openName, language) };
}

export async function explainVagrantfile(
  speak: SpeakFn,
  language: VagrantLanguage = 'en',
): Promise<void> {
  const loaded = await loadVagrant(language);
  await speak(
    loaded.ok
      ? formatVagrantExplain(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}

export async function vagrantPorts(
  speak: SpeakFn,
  language: VagrantLanguage = 'en',
): Promise<void> {
  const loaded = await loadVagrant(language);
  await speak(
    loaded.ok
      ? formatVagrantPorts(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}

export async function vagrantProvisioners(
  speak: SpeakFn,
  language: VagrantLanguage = 'en',
): Promise<void> {
  const loaded = await loadVagrant(language);
  await speak(
    loaded.ok
      ? formatVagrantProvisioners(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}
