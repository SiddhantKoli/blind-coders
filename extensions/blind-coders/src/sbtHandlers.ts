/**
 * sbt reader — VS Code wiring for sbtPure.ts.
 *
 * "Explain this sbt build" reads the active file when it is
 * build.sbt or any other .sbt file; otherwise it looks for
 * build.sbt beside the active file, walking up to the
 * workspace root, so a module in a subfolder answers about
 * its own build file first. Neighbouring files are read
 * (each capped at one megabyte, a refusal named rather than
 * half-read): project/plugins.sbt for the sbt plugins and
 * project/build.properties for the sbt version — from the
 * build file's folder, or beside a plugins.sbt open inside
 * project/. When the open file is a .sbt other than
 * build.sbt, the sibling build.sbt answers the dependency
 * and scala-version questions. Read-only: sbt is never run
 * and nothing is downloaded. Asked in Hindi, answers are
 * spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatSbtDependencies,
  formatSbtExplain,
  formatSbtNoFile,
  formatSbtScalaVersion,
  formatSbtTooLarge,
  isSbtFileName,
} from './sbtPure';
import type { SbtExtras, SbtLanguage } from './sbtPure';

const MAX_SBT_BYTES = 1024 * 1024;

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).at(-1) ?? fsPath;
}

function parentPath(fsPath: string): string {
  const cut = Math.max(fsPath.lastIndexOf('/'), fsPath.lastIndexOf('\\'));
  return cut > 0 ? fsPath.slice(0, cut) : fsPath;
}

type Load =
  | { ok: true; fileName: string; dir: string; text: string; extras: SbtExtras }
  | { ok: false; spoken: string };

type ReadResult =
  | { state: 'ok'; text: string }
  | { state: 'missing' }
  | { state: 'tooLarge' };

async function readFileCapped(uri: vscode.Uri): Promise<ReadResult> {
  let size: number;
  try {
    // Stat first: a missing file falls through to the next
    // directory, never reads as an empty sbt file.
    size = (await vscode.workspace.fs.stat(uri)).size;
  } catch {
    return { state: 'missing' };
  }
  if (size > MAX_SBT_BYTES) {
    return { state: 'tooLarge' };
  }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    return { state: 'ok', text: new TextDecoder().decode(bytes) };
  } catch {
    return { state: 'missing' };
  }
}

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

/**
 * project/plugins.sbt + project/build.properties beside the
 * main file (or beside it inside project/), and the sibling
 * build.sbt when the main file is another .sbt.
 */
async function loadExtras(
  mainName: string,
  mainDir: string,
): Promise<SbtExtras> {
  const extras: SbtExtras = {};
  const inProjectDir = baseName(mainDir) === 'project';
  const rootDir = inProjectDir ? parentPath(mainDir) : mainDir;

  if (mainName.toLowerCase() !== 'plugins.sbt') {
    const plugins = await readFileCapped(
      vscode.Uri.file(`${rootDir}/project/plugins.sbt`),
    );
    if (plugins.state === 'ok') {
      extras.pluginsText = plugins.text;
    } else if (plugins.state === 'tooLarge') {
      extras.pluginsProblem = 'tooLarge';
    }
  }
  const properties = await readFileCapped(
    vscode.Uri.file(`${rootDir}/project/build.properties`),
  );
  if (properties.state === 'ok') {
    extras.buildPropertiesText = properties.text;
  } else if (properties.state === 'tooLarge') {
    extras.buildPropertiesProblem = 'tooLarge';
  }
  if (mainName.toLowerCase() !== 'build.sbt') {
    // Dependency / scala-version questions asked from
    // plugins.sbt or another .sbt answer from build.sbt.
    const build = await readFileCapped(
      vscode.Uri.file(`${rootDir}/build.sbt`),
    );
    if (build.state === 'ok') {
      extras.buildText = build.text;
      extras.buildName = 'build.sbt';
    }
  }
  return extras;
}

async function loadSbt(language: SbtLanguage): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const openName = activePath ? baseName(activePath) : undefined;
  if (editor && openName && isSbtFileName(openName)) {
    // The open file itself, unsaved edits included.
    const text = editor.document.getText();
    if (text.length > MAX_SBT_BYTES) {
      return { ok: false, spoken: formatSbtTooLarge(openName, language) };
    }
    const dir = activePath ? parentPath(activePath) : '';
    return {
      ok: true,
      fileName: openName,
      dir,
      text,
      extras: await loadExtras(openName, dir),
    };
  }

  for (const dir of searchDirectories()) {
    const result = await readFileCapped(vscode.Uri.file(`${dir}/build.sbt`));
    if (result.state === 'tooLarge') {
      return {
        ok: false,
        spoken: formatSbtTooLarge('build.sbt', language),
      };
    }
    if (result.state === 'ok') {
      return {
        ok: true,
        fileName: 'build.sbt',
        dir,
        text: result.text,
        extras: await loadExtras('build.sbt', dir),
      };
    }
  }
  return { ok: false, spoken: formatSbtNoFile(openName, language) };
}

export async function explainSbt(
  speak: SpeakFn,
  language: SbtLanguage = 'en',
): Promise<void> {
  const loaded = await loadSbt(language);
  await speak(
    loaded.ok
      ? formatSbtExplain(loaded.text, language, loaded.fileName, loaded.extras)
      : loaded.spoken,
  );
}

export async function listSbtDependencies(
  speak: SpeakFn,
  language: SbtLanguage = 'en',
): Promise<void> {
  const loaded = await loadSbt(language);
  await speak(
    loaded.ok
      ? formatSbtDependencies(
          loaded.text,
          language,
          loaded.fileName,
          loaded.extras,
        )
      : loaded.spoken,
  );
}

export async function sbtScalaVersion(
  speak: SpeakFn,
  language: SbtLanguage = 'en',
): Promise<void> {
  const loaded = await loadSbt(language);
  await speak(
    loaded.ok
      ? formatSbtScalaVersion(
          loaded.text,
          language,
          loaded.fileName,
          loaded.extras,
        )
      : loaded.spoken,
  );
}
