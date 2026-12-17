/**
 * Makefile reader — VS Code wiring for makefilePure.ts.
 *
 * "Explain this makefile" reads the active file when it is a
 * Makefile / makefile / GNUmakefile; otherwise it looks for
 * one beside the active file, walking up to the workspace
 * root (GNU make's own search order: GNUmakefile, makefile,
 * Makefile), so a package in a subfolder answers about its
 * own Makefile first. "What targets does this makefile have"
 * and "what does the build target do" read the same file.
 * Read-only: make is never run, includes are named but not
 * followed, and a file over one megabyte is refused honestly
 * rather than half-read. Asked in Hindi, answers are spoken
 * in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatMakefileExplain,
  formatMakefileNoFile,
  formatMakefileTarget,
  formatMakefileTargets,
  formatMakefileTooLarge,
  isMakefileName,
} from './makefilePure';
import type { MakefileLanguage } from './makefilePure';

const CANDIDATES = ['GNUmakefile', 'makefile', 'Makefile'];
const MAX_MAKEFILE_BYTES = 1024 * 1024;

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
  language: MakefileLanguage,
): Promise<Load | undefined> {
  const fileName = baseName(uri.fsPath);
  let size: number;
  try {
    // Stat first: a missing file falls through to the next
    // candidate, never reads as an empty Makefile.
    size = (await vscode.workspace.fs.stat(uri)).size;
  } catch {
    return undefined;
  }
  if (size > MAX_MAKEFILE_BYTES) {
    return { ok: false, spoken: formatMakefileTooLarge(fileName, language) };
  }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    return { ok: true, fileName, text: new TextDecoder().decode(bytes) };
  } catch {
    return undefined;
  }
}

async function loadMakefile(language: MakefileLanguage): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const openName = activePath ? baseName(activePath) : undefined;
  if (editor && openName && isMakefileName(openName)) {
    // The open file itself, unsaved edits included.
    const text = editor.document.getText();
    if (text.length > MAX_MAKEFILE_BYTES) {
      return {
        ok: false,
        spoken: formatMakefileTooLarge(openName, language),
      };
    }
    return { ok: true, fileName: openName, text };
  }

  const folders = vscode.workspace.workspaceFolders ?? [];

  // Directories to try, nearest first: from the active file's
  // folder up to its workspace root, else every workspace root.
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
    for (const candidate of CANDIDATES) {
      const loaded = await readCandidate(
        vscode.Uri.file(`${dir}/${candidate}`),
        language,
      );
      if (loaded) {
        return loaded;
      }
    }
  }
  return { ok: false, spoken: formatMakefileNoFile(openName, language) };
}

export async function explainMakefile(
  speak: SpeakFn,
  language: MakefileLanguage = 'en',
): Promise<void> {
  const loaded = await loadMakefile(language);
  await speak(
    loaded.ok
      ? formatMakefileExplain(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}

export async function listMakefileTargets(
  speak: SpeakFn,
  language: MakefileLanguage = 'en',
): Promise<void> {
  const loaded = await loadMakefile(language);
  await speak(
    loaded.ok
      ? formatMakefileTargets(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}

export async function explainMakefileTarget(
  speak: SpeakFn,
  target: string | undefined,
  language: MakefileLanguage = 'en',
): Promise<void> {
  const loaded = await loadMakefile(language);
  await speak(
    loaded.ok
      ? formatMakefileTarget(loaded.text, target ?? '', language, loaded.fileName)
      : loaded.spoken,
  );
}
