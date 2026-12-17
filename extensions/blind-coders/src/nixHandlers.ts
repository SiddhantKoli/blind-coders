/**
 * Nix flake / shell reader — VS Code wiring for nixPure.ts.
 *
 * Discovery: the active file itself when it is a `.nix` file
 * (unsaved edits included), plus any flake.nix / shell.nix /
 * default.nix beside it; otherwise the nearest folder walking
 * up from the active file to the workspace root that holds one
 * of those files, so a package in a subfolder answers about its
 * own flake first. When the nearest folder has no flake.nix
 * (editing a module in a subfolder, say), the walk continues
 * up for a companion flake so inputs still answer from the
 * project flake. `flake.lock` beside a flake.nix is read for
 * locked input names only. Every file is capped at one
 * megabyte, refused honestly by name. Read-only and offline:
 * nix is never run, nothing is evaluated, and no input is
 * fetched.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  NIX_MAX_BYTES,
  formatExplainNix,
  formatListFlakeInputs,
  formatNixNoWorkspace,
  formatNixShellPackages,
  formatNixTooLarge,
  formatNoNix,
  isNixFileName,
  parseNixProject,
} from './nixPure';
import type { NixFileInput, NixLanguage, NixProject, NixUnreadFile } from './nixPure';

const CANDIDATE_NAMES = ['flake.nix', 'shell.nix', 'default.nix'];

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function dirName(path: string): string {
  const flat = path.replace(/\\/g, '/');
  const cut = flat.lastIndexOf('/');
  return cut <= 0 ? '/' : flat.slice(0, cut);
}

/** Folder label for speech: workspace-relative when inside it. */
function folderLabel(dirPath: string): string {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (folder) {
    const root = folder.uri.fsPath.replace(/\\/g, '/').replace(/\/$/, '');
    const flat = dirPath.replace(/\\/g, '/');
    if (flat === root) {
      return baseName(root) || 'the workspace root';
    }
    if (flat.startsWith(root + '/')) {
      return flat.slice(root.length + 1);
    }
  }
  return baseName(dirPath) || dirPath;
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

async function fileExists(uri: vscode.Uri): Promise<boolean> {
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    return !(stat.type & vscode.FileType.Directory);
  } catch {
    return false;
  }
}

interface Loaded {
  label: string;
  project: NixProject;
}

async function loadNixProject(
  speak: SpeakFn,
  language: NixLanguage,
): Promise<Loaded | undefined> {
  const editor = vscode.window.activeTextEditor;
  const activePath =
    editor && editor.document.uri.scheme === 'file'
      ? editor.document.uri.fsPath
      : undefined;
  const activeName =
    activePath && isNixFileName(baseName(activePath))
      ? baseName(activePath)
      : undefined;
  const activeText = activeName ? editor?.document.getText() : undefined;

  // Directories to try, nearest first: from the active file's
  // folder up to its workspace root; an active file outside any
  // workspace searches only its own folder; with no file open,
  // every workspace root.
  const directories: string[] = [];
  if (activePath) {
    const root = containingRoot(activePath);
    let dir = dirName(activePath);
    for (;;) {
      directories.push(dir);
      if (!root || dir === root) {
        break;
      }
      const parent = dirName(dir);
      if (parent === dir) {
        break;
      }
      dir = parent;
    }
  } else {
    directories.push(
      ...(vscode.workspace.workspaceFolders ?? []).map(
        (folder) => folder.uri.fsPath,
      ),
    );
  }
  if (directories.length === 0) {
    await speak(formatNixNoWorkspace(language));
    return undefined;
  }

  // Nearest folder holding a candidate (or the active .nix file).
  let foundDir: string | undefined;
  let foundIndex = -1;
  let foundNames: string[] = [];
  for (const [index, dir] of directories.entries()) {
    const present: string[] = [];
    for (const name of CANDIDATE_NAMES) {
      if (await fileExists(vscode.Uri.file(`${dir}/${name}`))) {
        present.push(name);
      }
    }
    if (index === 0 && activeName && !present.includes(activeName)) {
      present.push(activeName);
    }
    if (present.length > 0) {
      foundDir = dir;
      foundIndex = index;
      foundNames = present;
      break;
    }
  }
  if (!foundDir) {
    await speak(formatNoNix(folderLabel(directories[0]), language));
    return undefined;
  }

  // Companion flake higher up when the nearest folder has none.
  let flakeDir: string | undefined = foundNames.includes('flake.nix')
    ? foundDir
    : undefined;
  if (!flakeDir) {
    for (const dir of directories.slice(foundIndex + 1)) {
      if (await fileExists(vscode.Uri.file(`${dir}/flake.nix`))) {
        flakeDir = dir;
        break;
      }
    }
  }

  const files: NixFileInput[] = [];
  const unreadFiles: NixUnreadFile[] = [];
  const loadOne = async (dir: string, name: string): Promise<void> => {
    if (
      name === activeName &&
      activeText !== undefined &&
      dir === directories[0]
    ) {
      if (Buffer.byteLength(activeText, 'utf8') > NIX_MAX_BYTES) {
        unreadFiles.push({ name, reason: 'too-large' });
        return;
      }
      files.push({ name, text: activeText });
      return;
    }
    const uri = vscode.Uri.file(`${dir}/${name}`);
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      if (stat.size > NIX_MAX_BYTES) {
        unreadFiles.push({ name, reason: 'too-large' });
        return;
      }
      const bytes = await vscode.workspace.fs.readFile(uri);
      if (bytes.byteLength > NIX_MAX_BYTES) {
        unreadFiles.push({ name, reason: 'too-large' });
        return;
      }
      files.push({ name, text: Buffer.from(bytes).toString('utf8') });
    } catch {
      unreadFiles.push({ name, reason: 'unreadable' });
    }
  };
  for (const name of foundNames) {
    await loadOne(foundDir, name);
  }
  if (flakeDir && flakeDir !== foundDir) {
    await loadOne(flakeDir, 'flake.nix');
  }
  if (files.length === 0) {
    const tooLarge = unreadFiles.find((unread) => unread.reason === 'too-large');
    await speak(
      tooLarge
        ? formatNixTooLarge(tooLarge.name, language)
        : formatNoNix(folderLabel(foundDir), language),
    );
    return undefined;
  }

  // flake.lock beside the flake: locked input names only.
  let lockText: string | undefined;
  let lockTooLarge = false;
  if (flakeDir) {
    const lockUri = vscode.Uri.file(`${flakeDir}/flake.lock`);
    try {
      const stat = await vscode.workspace.fs.stat(lockUri);
      if (!(stat.type & vscode.FileType.Directory)) {
        if (stat.size > NIX_MAX_BYTES) {
          lockTooLarge = true;
        } else {
          const bytes = await vscode.workspace.fs.readFile(lockUri);
          if (bytes.byteLength > NIX_MAX_BYTES) {
            lockTooLarge = true;
          } else {
            lockText = Buffer.from(bytes).toString('utf8');
          }
        }
      }
    } catch {
      lockText = undefined;
    }
  }

  return {
    label: folderLabel(foundDir),
    project: parseNixProject(files, {
      activeName:
        activeName && foundDir === directories[0] ? activeName : undefined,
      primaryName:
        activeName && foundDir === directories[0]
          ? activeName
          : foundNames[0],
      lockText,
      lockTooLarge,
      unreadFiles,
    }),
  };
}

export async function explainNixFlake(
  speak: SpeakFn,
  language: NixLanguage = 'en',
): Promise<void> {
  const loaded = await loadNixProject(speak, language);
  if (loaded) {
    await speak(formatExplainNix(loaded.project, loaded.label, language));
  }
}

export async function nixShellPackages(
  speak: SpeakFn,
  language: NixLanguage = 'en',
): Promise<void> {
  const loaded = await loadNixProject(speak, language);
  if (loaded) {
    await speak(
      formatNixShellPackages(loaded.project, loaded.label, language),
    );
  }
}

export async function listFlakeInputs(
  speak: SpeakFn,
  language: NixLanguage = 'en',
): Promise<void> {
  const loaded = await loadNixProject(speak, language);
  if (loaded) {
    await speak(formatListFlakeInputs(loaded.project, loaded.label, language));
  }
}
