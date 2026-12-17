/**
 * CircleCI config reader — VS Code wiring for
 * circleCiPure.ts.
 *
 * "Explain this circleci config" reads the active file when
 * it is a .circleci/config.yml/.yaml; otherwise it looks for
 * .circleci/config.yml (then .yaml) beside the active file,
 * walking up to the workspace root, so a package in a
 * subfolder answers about its own config first. Read-only:
 * a pipeline is never triggered, orbs are never fetched, and
 * environment values are never spoken. Asked in Hindi,
 * answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatCircleCiExplain,
  formatCircleCiJob,
  formatCircleCiJobs,
  formatCircleCiNoFile,
  formatCircleCiTooLarge,
  isCircleCiConfigPath,
} from './circleCiPure';
import type { CircleCiLanguage } from './circleCiPure';

const MAX_CIRCLECI_BYTES = 1024 * 1024;
const CONFIG_NAMES = ['config.yml', 'config.yaml'];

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
  language: CircleCiLanguage,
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
  if (size > MAX_CIRCLECI_BYTES) {
    return { ok: false, spoken: formatCircleCiTooLarge(fileName, language) };
  }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    return {
      ok: true,
      fileName,
      text: new TextDecoder().decode(bytes),
    };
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

async function loadCircleCi(language: CircleCiLanguage): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const openName = activePath ? baseName(activePath) : undefined;
  if (editor && activePath && isCircleCiConfigPath(activePath)) {
    // The open file itself, unsaved edits included.
    const text = editor.document.getText();
    if (text.length > MAX_CIRCLECI_BYTES) {
      return {
        ok: false,
        spoken: formatCircleCiTooLarge(openName ?? 'config.yml', language),
      };
    }
    return { ok: true, fileName: openName ?? 'config.yml', text };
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
        vscode.Uri.file(`${dir}/.circleci/${name}`),
        language,
      );
      if (loaded) {
        return loaded;
      }
    }
  }
  return { ok: false, spoken: formatCircleCiNoFile(openName, language) };
}

export async function explainCircleCi(
  speak: SpeakFn,
  language: CircleCiLanguage = 'en',
): Promise<void> {
  const loaded = await loadCircleCi(language);
  await speak(
    loaded.ok
      ? formatCircleCiExplain(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}

export async function listCircleCiJobs(
  speak: SpeakFn,
  language: CircleCiLanguage = 'en',
): Promise<void> {
  const loaded = await loadCircleCi(language);
  await speak(
    loaded.ok
      ? formatCircleCiJobs(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}

export async function explainCircleCiJob(
  speak: SpeakFn,
  job: string | undefined,
  language: CircleCiLanguage = 'en',
): Promise<void> {
  const loaded = await loadCircleCi(language);
  await speak(
    loaded.ok
      ? formatCircleCiJob(loaded.text, job ?? '', language, loaded.fileName)
      : loaded.spoken,
  );
}
