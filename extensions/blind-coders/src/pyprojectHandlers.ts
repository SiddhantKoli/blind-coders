/**
 * Pyproject reader — VS Code wiring for pyprojectPure.ts.
 *
 * "Explain this pyproject" reads the active file when it is a
 * pyproject.toml, setup.cfg or requirements file; otherwise it
 * looks for one beside the active file, walking up to the
 * workspace root (pyproject.toml first, then setup.cfg, then
 * requirements.txt), so a Python package in a subfolder of a
 * larger workspace still answers about itself. "What python
 * version does this need" and "list python dependencies" read the
 * same file. Read-only: nothing is edited, installed or checked
 * online, and requirement include lines are never followed.
 * Asked in Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatPyprojectNoWorkspace,
  formatPyprojectNotFound,
  formatPyprojectSummary,
  formatPythonDependencies,
  formatPythonVersion,
  isPythonProjectFileName,
  parsePythonProjectFile,
} from './pyprojectPure';
import type { PyprojectInfo, PyprojectLanguage } from './pyprojectPure';

const CANDIDATES = ['pyproject.toml', 'setup.cfg', 'requirements.txt'];
const MAX_FILE_CHARS = 1_000_000;

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).at(-1) ?? fsPath;
}

function parentPath(fsPath: string): string {
  const cut = Math.max(fsPath.lastIndexOf('/'), fsPath.lastIndexOf('\\'));
  return cut > 0 ? fsPath.slice(0, cut) : fsPath;
}

type Load =
  | { ok: true; info: PyprojectInfo }
  | { ok: false; spoken: string };

async function readCandidate(
  uri: vscode.Uri,
  language: PyprojectLanguage,
): Promise<Load | undefined> {
  let text: string;
  try {
    // Stat first: a missing file falls through to the next
    // candidate, never reads as an empty project.
    await vscode.workspace.fs.stat(uri);
    const bytes = await vscode.workspace.fs.readFile(uri);
    text = new TextDecoder().decode(bytes);
  } catch {
    return undefined;
  }
  return parseText(baseName(uri.fsPath), text, language);
}

function parseText(
  fileName: string,
  text: string,
  language: PyprojectLanguage,
): Load {
  if (text.length > MAX_FILE_CHARS) {
    return {
      ok: false,
      spoken:
        language === 'hi'
          ? `${fileName} बहुत बड़ी है, इसलिए मैंने उसे नहीं पढ़ा।`
          : `${fileName} is too large for me to read aloud safely, so I did not read it.`,
    };
  }
  const parsed = parsePythonProjectFile(fileName, text);
  if (!parsed.ok) {
    return {
      ok: false,
      spoken: language === 'hi' ? parsed.errorHi : parsed.error,
    };
  }
  return { ok: true, info: parsed.info };
}

async function loadPythonProject(
  language: PyprojectLanguage,
): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  if (
    editor &&
    activePath &&
    isPythonProjectFileName(baseName(activePath))
  ) {
    // The open file itself, unsaved edits included.
    return parseText(
      baseName(activePath),
      editor.document.getText(),
      language,
    );
  }

  const folders = vscode.workspace.workspaceFolders ?? [];
  if (folders.length === 0) {
    return { ok: false, spoken: formatPyprojectNoWorkspace(language) };
  }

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
  return { ok: false, spoken: formatPyprojectNotFound(language) };
}

export async function explainPyproject(
  speak: SpeakFn,
  language: PyprojectLanguage = 'en',
): Promise<void> {
  const loaded = await loadPythonProject(language);
  await speak(
    loaded.ok
      ? formatPyprojectSummary(loaded.info, language)
      : loaded.spoken,
  );
}

export async function pythonVersionNeeded(
  speak: SpeakFn,
  language: PyprojectLanguage = 'en',
): Promise<void> {
  const loaded = await loadPythonProject(language);
  await speak(
    loaded.ok
      ? formatPythonVersion(loaded.info, language)
      : loaded.spoken,
  );
}

export async function listPythonDependencies(
  speak: SpeakFn,
  language: PyprojectLanguage = 'en',
): Promise<void> {
  const loaded = await loadPythonProject(language);
  await speak(
    loaded.ok
      ? formatPythonDependencies(loaded.info, language)
      : loaded.spoken,
  );
}
