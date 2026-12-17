/**
 * Tiltfile reader — VS Code wiring for tiltPure.ts.
 *
 * "Explain this tiltfile" reads the active file when it
 * is a Tiltfile (unsaved edits included); otherwise it
 * looks for a Tiltfile beside the active file, walking
 * up folder by folder to the workspace root. With no
 * file open, the workspace roots are checked. Read-only:
 * tilt is never run, no cluster is contacted, and a file
 * over one megabyte is refused honestly rather than
 * half-read. Asked in Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatTiltExplain,
  formatTiltImages,
  formatTiltLocalResources,
  formatTiltNoFile,
  formatTiltTooLarge,
  isTiltfileName,
} from './tiltPure';
import type { TiltLanguage } from './tiltPure';

const MAX_TILT_BYTES = 1024 * 1024;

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

async function loadTiltfile(language: TiltLanguage): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const openName = activePath ? baseName(activePath) : undefined;
  const folders = vscode.workspace.workspaceFolders ?? [];

  if (editor && openName && isTiltfileName(openName)) {
    const text = editor.document.getText();
    if (text.length > MAX_TILT_BYTES) {
      return { ok: false, spoken: formatTiltTooLarge(openName, language) };
    }
    return { ok: true, fileName: openName, text };
  }

  // Directories to walk, nearest first: from the active
  // file's folder up to its workspace root, else every
  // workspace root.
  const directories: string[] = [];
  const containing =
    activePath && editor?.document.uri.scheme === 'file'
      ? folders.find(
          (folder) =>
            activePath === folder.uri.fsPath ||
            activePath.startsWith(`${folder.uri.fsPath}/`) ||
            activePath.startsWith(`${folder.uri.fsPath}\\`),
        )
      : undefined;
  if (containing && activePath) {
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
  } else {
    directories.push(...folders.map((folder) => folder.uri.fsPath));
  }

  for (const dir of directories) {
    const uri = vscode.Uri.file(`${dir}/Tiltfile`);
    let size: number;
    try {
      // Stat first: a missing Tiltfile falls through to
      // the next directory up, never reads as empty.
      size = (await vscode.workspace.fs.stat(uri)).size;
    } catch {
      continue;
    }
    if (size > MAX_TILT_BYTES) {
      return { ok: false, spoken: formatTiltTooLarge('Tiltfile', language) };
    }
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      return {
        ok: true,
        fileName: 'Tiltfile',
        text: new TextDecoder().decode(bytes),
      };
    } catch {
      continue;
    }
  }
  return { ok: false, spoken: formatTiltNoFile(openName, language) };
}

export async function explainTiltfile(
  speak: SpeakFn,
  language: TiltLanguage = 'en',
): Promise<void> {
  const loaded = await loadTiltfile(language);
  await speak(
    loaded.ok
      ? formatTiltExplain(loaded.fileName, loaded.text, language)
      : loaded.spoken,
  );
}

export async function tiltImages(
  speak: SpeakFn,
  language: TiltLanguage = 'en',
): Promise<void> {
  const loaded = await loadTiltfile(language);
  await speak(
    loaded.ok
      ? formatTiltImages(loaded.fileName, loaded.text, language)
      : loaded.spoken,
  );
}

export async function tiltLocalResources(
  speak: SpeakFn,
  language: TiltLanguage = 'en',
): Promise<void> {
  const loaded = await loadTiltfile(language);
  await speak(
    loaded.ok
      ? formatTiltLocalResources(loaded.fileName, loaded.text, language)
      : loaded.spoken,
  );
}
