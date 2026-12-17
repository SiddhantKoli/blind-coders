/**
 * Jenkinsfile reader — VS Code wiring for jenkinsPure.ts.
 *
 * "Explain this jenkinsfile" reads the active file when it
 * is a Jenkinsfile or Jenkinsfile.<suffix>; otherwise it
 * looks for a Jenkinsfile beside the active file, walking
 * up to the workspace root, so a service in a subfolder
 * answers about its own pipeline first. Read-only: Jenkins
 * is never run, no server is contacted, environment values
 * and password defaults are never spoken. Asked in Hindi,
 * answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatJenkinsExplain,
  formatJenkinsNoFile,
  formatJenkinsStage,
  formatJenkinsStages,
  formatJenkinsTooLarge,
  isJenkinsfileName,
} from './jenkinsPure';
import type { JenkinsLanguage } from './jenkinsPure';

const MAX_JENKINS_BYTES = 1024 * 1024;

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
  language: JenkinsLanguage,
): Promise<Load | undefined> {
  const fileName = baseName(uri.fsPath);
  let size: number;
  try {
    // Stat first: a missing file falls through to the next
    // directory, never reads as an empty pipeline.
    size = (await vscode.workspace.fs.stat(uri)).size;
  } catch {
    return undefined;
  }
  if (size > MAX_JENKINS_BYTES) {
    return { ok: false, spoken: formatJenkinsTooLarge(fileName, language) };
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

async function loadJenkinsfile(language: JenkinsLanguage): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const openName = activePath ? baseName(activePath) : undefined;
  if (editor && openName && isJenkinsfileName(openName)) {
    // The open file itself, unsaved edits included.
    const text = editor.document.getText();
    if (text.length > MAX_JENKINS_BYTES) {
      return {
        ok: false,
        spoken: formatJenkinsTooLarge(openName, language),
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
    const loaded = await readCandidate(
      vscode.Uri.file(`${dir}/Jenkinsfile`),
      language,
    );
    if (loaded) {
      return loaded;
    }
  }
  return { ok: false, spoken: formatJenkinsNoFile(openName, language) };
}

export async function explainJenkinsfile(
  speak: SpeakFn,
  language: JenkinsLanguage = 'en',
): Promise<void> {
  const loaded = await loadJenkinsfile(language);
  await speak(
    loaded.ok
      ? formatJenkinsExplain(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}

export async function listJenkinsStages(
  speak: SpeakFn,
  language: JenkinsLanguage = 'en',
): Promise<void> {
  const loaded = await loadJenkinsfile(language);
  await speak(
    loaded.ok
      ? formatJenkinsStages(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}

export async function explainJenkinsStage(
  speak: SpeakFn,
  stage: string | undefined,
  language: JenkinsLanguage = 'en',
): Promise<void> {
  const loaded = await loadJenkinsfile(language);
  await speak(
    loaded.ok
      ? formatJenkinsStage(loaded.text, stage ?? '', language, loaded.fileName)
      : loaded.spoken,
  );
}
