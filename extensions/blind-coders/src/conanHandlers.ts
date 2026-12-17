/**
 * Conan + vcpkg reader — VS Code wiring for conanPure.ts.
 *
 * "Explain this conanfile" reads the active file when it is
 * a conanfile.txt / conanfile.py; otherwise it looks for one
 * beside the active file, walking up to the workspace root,
 * so a package in a subfolder answers about its own file
 * first. "Explain this vcpkg manifest" does the same for
 * vcpkg.json / vcpkg-configuration.json, and also reads a
 * neighbouring vcpkg-configuration.json for its registries
 * (host only). Read-only: conan and vcpkg are never run,
 * nothing is downloaded, and a file over one megabyte is
 * refused honestly rather than half-read. Asked in Hindi,
 * answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatConanDependencies,
  formatConanExplain,
  formatConanNoFile,
  formatConanTooLarge,
  formatVcpkgExplain,
  isConanFileName,
  isVcpkgFileName,
} from './conanPure';
import type { ConanLanguage } from './conanPure';

const MAX_CONAN_BYTES = 1024 * 1024;

const CANDIDATES: Record<'conan' | 'vcpkg', string[]> = {
  conan: ['conanfile.txt', 'conanfile.py'],
  vcpkg: ['vcpkg.json', 'vcpkg-configuration.json'],
};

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
  language: ConanLanguage,
): Promise<Load | undefined> {
  const fileName = baseName(uri.fsPath);
  let size: number;
  try {
    // Stat first: a missing file falls through to the next
    // directory, never reads as an empty manifest.
    size = (await vscode.workspace.fs.stat(uri)).size;
  } catch {
    return undefined;
  }
  if (size > MAX_CONAN_BYTES) {
    return { ok: false, spoken: formatConanTooLarge(fileName, language) };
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

async function loadManifest(
  kind: 'conan' | 'vcpkg',
  language: ConanLanguage,
): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const openName = activePath ? baseName(activePath) : undefined;
  const isOwnFile =
    kind === 'conan' ? isConanFileName : isVcpkgFileName;
  if (editor && openName && isOwnFile(openName)) {
    // The open file itself, unsaved edits included.
    const text = editor.document.getText();
    if (text.length > MAX_CONAN_BYTES) {
      return { ok: false, spoken: formatConanTooLarge(openName, language) };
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
    for (const candidate of CANDIDATES[kind]) {
      const loaded = await readCandidate(
        vscode.Uri.file(`${dir}/${candidate}`),
        language,
      );
      if (loaded) {
        return loaded;
      }
    }
  }
  return { ok: false, spoken: formatConanNoFile(openName, language, kind) };
}

/** Neighbouring vcpkg-configuration.json text, when readable. */
async function loadVcpkgConfig(dir: string): Promise<string | undefined> {
  if (!dir) {
    return undefined;
  }
  const uri = vscode.Uri.file(`${dir}/vcpkg-configuration.json`);
  try {
    const size = (await vscode.workspace.fs.stat(uri)).size;
    if (size > MAX_CONAN_BYTES) {
      return undefined;
    }
    const bytes = await vscode.workspace.fs.readFile(uri);
    return new TextDecoder().decode(bytes);
  } catch {
    return undefined;
  }
}

export async function explainConanfile(
  speak: SpeakFn,
  language: ConanLanguage = 'en',
): Promise<void> {
  const loaded = await loadManifest('conan', language);
  await speak(
    loaded.ok
      ? formatConanExplain(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}

export async function listConanDependencies(
  speak: SpeakFn,
  language: ConanLanguage = 'en',
): Promise<void> {
  const loaded = await loadManifest('conan', language);
  await speak(
    loaded.ok
      ? formatConanDependencies(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}

export async function explainVcpkgManifest(
  speak: SpeakFn,
  language: ConanLanguage = 'en',
): Promise<void> {
  const loaded = await loadManifest('vcpkg', language);
  if (!loaded.ok) {
    await speak(loaded.spoken);
    return;
  }
  const configText =
    loaded.fileName.toLowerCase() === 'vcpkg.json'
      ? await loadVcpkgConfig(loaded.dir)
      : undefined;
  await speak(
    formatVcpkgExplain(loaded.text, language, loaded.fileName, configText),
  );
}
