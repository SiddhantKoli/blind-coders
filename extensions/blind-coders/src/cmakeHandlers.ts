/**
 * CMake reader — VS Code wiring for cmakePure.ts.
 *
 * "Explain this cmake" reads the active file when it is a
 * CMakeLists.txt; otherwise it looks for one beside the
 * active file, walking up to the workspace root, so a
 * package in a subfolder answers about its own CMakeLists
 * first. add_subdirectory CMakeLists files are read one
 * level deep (capped, named as subdirectories) so their
 * targets are included. Read-only: cmake is never run,
 * nothing is configured or built, and a file over one
 * megabyte is refused honestly rather than half-read.
 * Asked in Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  cmakeSubdirectories,
  formatCMakeExplain,
  formatCMakeNoFile,
  formatCMakeTargetLinks,
  formatCMakeTargets,
  formatCMakeTooLarge,
  isCMakeListsName,
} from './cmakePure';
import type { CMakeLanguage, CMakeSubdir } from './cmakePure';

const MAX_CMAKE_BYTES = 1024 * 1024;

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).at(-1) ?? fsPath;
}

function parentPath(fsPath: string): string {
  const cut = Math.max(fsPath.lastIndexOf('/'), fsPath.lastIndexOf('\\'));
  return cut > 0 ? fsPath.slice(0, cut) : fsPath;
}

type Load =
  | { ok: true; fileName: string; dir: string; text: string }
  | { ok: false; spoken: string };

async function readCandidate(
  uri: vscode.Uri,
  language: CMakeLanguage,
): Promise<Load | undefined> {
  const fileName = baseName(uri.fsPath);
  let size: number;
  try {
    // Stat first: a missing file falls through to the next
    // directory, never reads as an empty CMakeLists.
    size = (await vscode.workspace.fs.stat(uri)).size;
  } catch {
    return undefined;
  }
  if (size > MAX_CMAKE_BYTES) {
    return { ok: false, spoken: formatCMakeTooLarge(fileName, language) };
  }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    return {
      ok: true,
      fileName,
      dir: parentPath(uri.fsPath),
      text: new TextDecoder().decode(bytes),
    };
  } catch {
    return undefined;
  }
}

async function loadCMake(language: CMakeLanguage): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const openName = activePath ? baseName(activePath) : undefined;
  if (editor && openName && isCMakeListsName(openName)) {
    // The open file itself, unsaved edits included.
    const text = editor.document.getText();
    if (text.length > MAX_CMAKE_BYTES) {
      return { ok: false, spoken: formatCMakeTooLarge(openName, language) };
    }
    return {
      ok: true,
      fileName: openName,
      dir: activePath ? parentPath(activePath) : '',
      text,
    };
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
    const loaded = await readCandidate(
      vscode.Uri.file(`${dir}/CMakeLists.txt`),
      language,
    );
    if (loaded) {
      return loaded;
    }
  }
  return { ok: false, spoken: formatCMakeNoFile(openName, language) };
}

/** add_subdirectory CMakeLists files, one level deep, capped. */
async function loadSubdirectories(loaded: {
  dir: string;
  text: string;
}): Promise<CMakeSubdir[]> {
  const subs: CMakeSubdir[] = [];
  for (const dir of cmakeSubdirectories(loaded.text)) {
    const uri = vscode.Uri.file(`${loaded.dir}/${dir}/CMakeLists.txt`);
    let size: number;
    try {
      size = (await vscode.workspace.fs.stat(uri)).size;
    } catch {
      subs.push({ dir, problem: 'missing' });
      continue;
    }
    if (size > MAX_CMAKE_BYTES) {
      subs.push({ dir, problem: 'tooLarge' });
      continue;
    }
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      subs.push({ dir, text: new TextDecoder().decode(bytes) });
    } catch {
      subs.push({ dir, problem: 'missing' });
    }
  }
  return subs;
}

export async function explainCMake(
  speak: SpeakFn,
  language: CMakeLanguage = 'en',
): Promise<void> {
  const loaded = await loadCMake(language);
  await speak(
    loaded.ok
      ? formatCMakeExplain(
          loaded.text,
          language,
          loaded.fileName,
          await loadSubdirectories(loaded),
        )
      : loaded.spoken,
  );
}

export async function listCMakeTargets(
  speak: SpeakFn,
  language: CMakeLanguage = 'en',
): Promise<void> {
  const loaded = await loadCMake(language);
  await speak(
    loaded.ok
      ? formatCMakeTargets(
          loaded.text,
          language,
          loaded.fileName,
          await loadSubdirectories(loaded),
        )
      : loaded.spoken,
  );
}

export async function cmakeTargetLinks(
  speak: SpeakFn,
  target: string | undefined,
  language: CMakeLanguage = 'en',
): Promise<void> {
  const loaded = await loadCMake(language);
  await speak(
    loaded.ok
      ? formatCMakeTargetLinks(
          loaded.text,
          target ?? '',
          language,
          loaded.fileName,
          await loadSubdirectories(loaded),
        )
      : loaded.spoken,
  );
}
