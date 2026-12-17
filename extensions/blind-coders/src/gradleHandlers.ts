/**
 * Gradle reader — VS Code wiring for gradlePure.ts.
 *
 * "Explain this gradle build" reads the active file when it
 * is a build.gradle(.kts), settings.gradle(.kts) or
 * gradle.properties; otherwise it looks for one beside the
 * active file, walking up to the workspace root, so a module
 * in a subfolder answers about its own build file first.
 * Neighbouring files are read (each capped at one megabyte,
 * a refusal named rather than half-read): the settings file
 * for included modules, gradle/libs.versions.toml as the
 * version catalog, gradle/wrapper/gradle-wrapper.properties
 * for the wrapper version, and gradle.properties — searched
 * beside the build file and upward, since in an Android
 * project they usually live at the root while the build file
 * sits in app/. Read-only: gradle is never run and nothing
 * is downloaded. Asked in Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatGradleDependencies,
  formatGradleExplain,
  formatGradleNoFile,
  formatGradleTasks,
  formatGradleTooLarge,
  gradleFileKind,
  isGradleFileName,
} from './gradlePure';
import type { GradleExtras, GradleLanguage } from './gradlePure';

const MAX_GRADLE_BYTES = 1024 * 1024;
const GRADLE_NAMES = [
  'build.gradle',
  'build.gradle.kts',
  'settings.gradle',
  'settings.gradle.kts',
  'gradle.properties',
];

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).at(-1) ?? fsPath;
}

function parentPath(fsPath: string): string {
  const cut = Math.max(fsPath.lastIndexOf('/'), fsPath.lastIndexOf('\\'));
  return cut > 0 ? fsPath.slice(0, cut) : fsPath;
}

type Load =
  | { ok: true; fileName: string; dir: string; text: string; extras: GradleExtras }
  | { ok: false; spoken: string };

type ReadResult =
  | { state: 'ok'; text: string }
  | { state: 'missing' }
  | { state: 'tooLarge' };

async function readFileCapped(uri: vscode.Uri): Promise<ReadResult> {
  let size: number;
  try {
    // Stat first: a missing file falls through to the next
    // directory, never reads as an empty gradle file.
    size = (await vscode.workspace.fs.stat(uri)).size;
  } catch {
    return { state: 'missing' };
  }
  if (size > MAX_GRADLE_BYTES) {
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
 * First readable file among `relativeNames` in `directories`
 * (nearest first). A too-large file is reported, not skipped
 * silently in favour of a farther one.
 */
async function findNeighbour(
  directories: string[],
  relativeNames: string[],
): Promise<{ name: string; result: ReadResult } | undefined> {
  for (const dir of directories) {
    for (const name of relativeNames) {
      const result = await readFileCapped(vscode.Uri.file(`${dir}/${name}`));
      if (result.state !== 'missing') {
        return { name: baseName(name), result };
      }
    }
  }
  return undefined;
}

/** Neighbouring settings/catalog/wrapper/properties/build files. */
async function loadExtras(
  mainName: string,
  mainDir: string,
  directories: string[],
): Promise<GradleExtras> {
  const extras: GradleExtras = {};
  // From the main file's folder upward (the search list already
  // runs nearest-first; keep only entries at or above mainDir).
  const fromMain = directories.includes(mainDir)
    ? directories.slice(directories.indexOf(mainDir))
    : [mainDir, ...directories];
  const kind = gradleFileKind(mainName);

  if (kind !== 'settings') {
    const settings = await findNeighbour(fromMain, [
      'settings.gradle',
      'settings.gradle.kts',
    ]);
    if (settings?.result.state === 'ok') {
      extras.settingsText = settings.result.text;
      extras.settingsName = settings.name;
    } else if (settings?.result.state === 'tooLarge') {
      extras.settingsProblem = 'tooLarge';
    }
  }
  const catalog = await findNeighbour(fromMain, ['gradle/libs.versions.toml']);
  if (catalog?.result.state === 'ok') {
    extras.catalogText = catalog.result.text;
  } else if (catalog?.result.state === 'tooLarge') {
    extras.catalogProblem = 'tooLarge';
  }
  const wrapper = await findNeighbour(fromMain, [
    'gradle/wrapper/gradle-wrapper.properties',
  ]);
  if (wrapper?.result.state === 'ok') {
    extras.wrapperText = wrapper.result.text;
  } else if (wrapper?.result.state === 'tooLarge') {
    extras.wrapperProblem = 'tooLarge';
  }
  if (kind !== 'properties') {
    const properties = await findNeighbour(fromMain, ['gradle.properties']);
    if (properties?.result.state === 'ok') {
      extras.propertiesText = properties.result.text;
    } else if (properties?.result.state === 'tooLarge') {
      extras.propertiesProblem = 'tooLarge';
    }
  }
  if (kind !== 'build') {
    // Dependencies/tasks questions asked from the settings or
    // properties file answer from the sibling build file.
    const build = await findNeighbour([mainDir], [
      'build.gradle',
      'build.gradle.kts',
    ]);
    if (build?.result.state === 'ok') {
      extras.buildText = build.result.text;
      extras.buildName = build.name;
    }
  }
  return extras;
}

async function loadGradle(language: GradleLanguage): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const openName = activePath ? baseName(activePath) : undefined;
  const directories = searchDirectories();
  if (editor && openName && isGradleFileName(openName)) {
    // The open file itself, unsaved edits included.
    const text = editor.document.getText();
    if (text.length > MAX_GRADLE_BYTES) {
      return { ok: false, spoken: formatGradleTooLarge(openName, language) };
    }
    const dir = activePath ? parentPath(activePath) : '';
    return {
      ok: true,
      fileName: openName,
      dir,
      text,
      extras: await loadExtras(openName, dir, directories),
    };
  }

  for (const dir of directories) {
    for (const name of GRADLE_NAMES) {
      const result = await readFileCapped(vscode.Uri.file(`${dir}/${name}`));
      if (result.state === 'tooLarge') {
        return { ok: false, spoken: formatGradleTooLarge(name, language) };
      }
      if (result.state === 'ok') {
        return {
          ok: true,
          fileName: name,
          dir,
          text: result.text,
          extras: await loadExtras(name, dir, directories),
        };
      }
    }
  }
  return { ok: false, spoken: formatGradleNoFile(openName, language) };
}

export async function explainGradle(
  speak: SpeakFn,
  language: GradleLanguage = 'en',
): Promise<void> {
  const loaded = await loadGradle(language);
  await speak(
    loaded.ok
      ? formatGradleExplain(loaded.text, language, loaded.fileName, loaded.extras)
      : loaded.spoken,
  );
}

export async function listGradleDependencies(
  speak: SpeakFn,
  language: GradleLanguage = 'en',
): Promise<void> {
  const loaded = await loadGradle(language);
  await speak(
    loaded.ok
      ? formatGradleDependencies(
          loaded.text,
          language,
          loaded.fileName,
          loaded.extras,
        )
      : loaded.spoken,
  );
}

export async function listGradleTasks(
  speak: SpeakFn,
  language: GradleLanguage = 'en',
): Promise<void> {
  const loaded = await loadGradle(language);
  await speak(
    loaded.ok
      ? formatGradleTasks(loaded.text, language, loaded.fileName, loaded.extras)
      : loaded.spoken,
  );
}
