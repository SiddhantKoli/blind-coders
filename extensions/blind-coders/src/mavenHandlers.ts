/**
 * Maven pom.xml reader — VS Code wiring for mavenPure.ts.
 *
 * "Explain this pom" reads the active file when it is a
 * pom.xml; otherwise it looks for a pom.xml beside the
 * active file, walking up to the workspace root, so a
 * module in a subfolder answers about its own pom first.
 * Read-only: mvn is never run, nothing is downloaded, the
 * parent pom is named but never fetched, and settings.xml
 * is never read (it can hold credentials). A pom over one
 * megabyte is refused honestly rather than half-read.
 * Asked in Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatMavenDependencies,
  formatMavenExplain,
  formatMavenNoFile,
  formatMavenPlugins,
  formatMavenTooLarge,
  isPomFileName,
} from './mavenPure';
import type { MavenLanguage } from './mavenPure';

const MAX_POM_BYTES = 1024 * 1024;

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

async function loadPom(language: MavenLanguage): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const openName = activePath ? baseName(activePath) : undefined;
  if (editor && openName && isPomFileName(openName)) {
    // The open pom itself, unsaved edits included.
    const text = editor.document.getText();
    if (text.length > MAX_POM_BYTES) {
      return { ok: false, spoken: formatMavenTooLarge(openName, language) };
    }
    return { ok: true, fileName: openName, text };
  }

  const folders = vscode.workspace.workspaceFolders ?? [];

  // Directories to try, nearest first: from the active file's
  // folder up to its workspace root, else every workspace root.
  // Only pom.xml is ever looked for — settings.xml is never read.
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
    const uri = vscode.Uri.file(`${dir}/pom.xml`);
    let size: number;
    try {
      // Stat first: a missing pom falls through to the next
      // directory, never reads as an empty project.
      size = (await vscode.workspace.fs.stat(uri)).size;
    } catch {
      continue;
    }
    if (size > MAX_POM_BYTES) {
      return {
        ok: false,
        spoken: formatMavenTooLarge('pom.xml', language),
      };
    }
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      return {
        ok: true,
        fileName: 'pom.xml',
        text: new TextDecoder().decode(bytes),
      };
    } catch {
      continue;
    }
  }
  return { ok: false, spoken: formatMavenNoFile(openName, language) };
}

export async function explainMavenPom(
  speak: SpeakFn,
  language: MavenLanguage = 'en',
): Promise<void> {
  const loaded = await loadPom(language);
  await speak(
    loaded.ok
      ? formatMavenExplain(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}

export async function listMavenDependencies(
  speak: SpeakFn,
  language: MavenLanguage = 'en',
): Promise<void> {
  const loaded = await loadPom(language);
  await speak(
    loaded.ok
      ? formatMavenDependencies(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}

export async function listMavenPlugins(
  speak: SpeakFn,
  language: MavenLanguage = 'en',
): Promise<void> {
  const loaded = await loadPom(language);
  await speak(
    loaded.ok
      ? formatMavenPlugins(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}
