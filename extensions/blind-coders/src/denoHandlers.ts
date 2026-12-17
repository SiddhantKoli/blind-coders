/**
 * Deno config reader — VS Code wiring for denoPure.ts.
 *
 * "Explain this deno config" reads the active file when it is
 * a deno.json / deno.jsonc (unsaved edits included); otherwise
 * it looks for one beside the active file, walking up to the
 * workspace root, so a file in a subfolder answers about the
 * project config. A referenced import map (import_map.json)
 * is read from disk beside the config when it is a relative
 * path; a remote one is named by host only and never fetched.
 * "What imports does this deno project map" also reads the
 * open file itself when it is an import map. Files are capped
 * at one megabyte, a refusal named rather than half-read.
 * Read-only: deno is never run and nothing is fetched. Asked
 * in Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  extractImportMapRef,
  formatDenoExplain,
  formatDenoImports,
  formatDenoNoFile,
  formatDenoTasks,
  formatDenoTooLarge,
  isDenoConfigName,
  isImportMapName,
  summarizeDenoTarget,
} from './denoPure';
import type { DenoImportMapSource, DenoLanguage } from './denoPure';

const MAX_DENO_BYTES = 1024 * 1024;
const CONFIG_NAMES = ['deno.json', 'deno.jsonc'];

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).at(-1) ?? fsPath;
}

function parentPath(fsPath: string): string {
  const cut = Math.max(fsPath.lastIndexOf('/'), fsPath.lastIndexOf('\\'));
  return cut > 0 ? fsPath.slice(0, cut) : fsPath;
}

/** Resolve a relative reference against a directory, ./.. honoured. */
function resolveRelative(dir: string, ref: string): string {
  const separator = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  const parts = dir.split(/[\\/]/).filter(Boolean);
  const absolute = dir.startsWith('/') || dir.startsWith('\\');
  for (const segment of ref.split(/[\\/]/)) {
    if (!segment || segment === '.') {
      continue;
    }
    if (segment === '..') {
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return `${absolute ? separator : ''}${parts.join(separator)}`;
}

type Load =
  | {
      ok: true;
      fileName: string;
      text: string;
      importMap?: DenoImportMapSource;
    }
  | { ok: false; spoken: string };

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

/** Load the referenced import map from disk; never fetch a URL. */
async function loadImportMap(
  configDir: string,
  configText: string,
  configName: string,
): Promise<DenoImportMapSource | undefined> {
  const ref = extractImportMapRef(configText, configName);
  if (!ref) {
    return undefined;
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(ref)) {
    return { name: summarizeDenoTarget(ref), remote: true };
  }
  const fsPath = resolveRelative(configDir, ref);
  const name = baseName(fsPath);
  const uri = vscode.Uri.file(fsPath);
  let size: number;
  try {
    size = (await vscode.workspace.fs.stat(uri)).size;
  } catch {
    return { name, missing: true };
  }
  if (size > MAX_DENO_BYTES) {
    return { name, tooLarge: true };
  }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    const text = new TextDecoder().decode(bytes);
    if (text.length > MAX_DENO_BYTES) {
      return { name, tooLarge: true };
    }
    return { name, text };
  } catch {
    return { name, missing: true };
  }
}

async function loadDeno(
  language: DenoLanguage,
  allowImportMapFile: boolean,
): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const openName = activePath ? baseName(activePath) : undefined;
  if (editor && openName && isDenoConfigName(openName)) {
    // The open file itself, unsaved edits included.
    const text = editor.document.getText();
    if (text.length > MAX_DENO_BYTES) {
      return { ok: false, spoken: formatDenoTooLarge(openName, language) };
    }
    const importMap = activePath
      ? await loadImportMap(parentPath(activePath), text, openName)
      : undefined;
    return { ok: true, fileName: openName, text, importMap };
  }

  for (const dir of searchDirectories()) {
    for (const name of CONFIG_NAMES) {
      const uri = vscode.Uri.file(`${dir}/${name}`);
      let size: number;
      try {
        // Stat first: a missing file falls through to the next
        // name/directory, never reads as an empty config.
        size = (await vscode.workspace.fs.stat(uri)).size;
      } catch {
        continue;
      }
      if (size > MAX_DENO_BYTES) {
        return { ok: false, spoken: formatDenoTooLarge(name, language) };
      }
      try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        const text = new TextDecoder().decode(bytes);
        if (text.length > MAX_DENO_BYTES) {
          return { ok: false, spoken: formatDenoTooLarge(name, language) };
        }
        const importMap = await loadImportMap(dir, text, name);
        return { ok: true, fileName: name, text, importMap };
      } catch {
        continue;
      }
    }
  }

  if (editor && openName && allowImportMapFile && isImportMapName(openName)) {
    const text = editor.document.getText();
    if (text.length > MAX_DENO_BYTES) {
      return { ok: false, spoken: formatDenoTooLarge(openName, language) };
    }
    return { ok: true, fileName: openName, text };
  }
  return { ok: false, spoken: formatDenoNoFile(openName, language) };
}

export async function explainDenoConfig(
  speak: SpeakFn,
  language: DenoLanguage = 'en',
): Promise<void> {
  const loaded = await loadDeno(language, false);
  await speak(
    loaded.ok
      ? formatDenoExplain(
          loaded.text,
          language,
          loaded.fileName,
          loaded.importMap,
        )
      : loaded.spoken,
  );
}

export async function listDenoTasks(
  speak: SpeakFn,
  language: DenoLanguage = 'en',
): Promise<void> {
  const loaded = await loadDeno(language, false);
  await speak(
    loaded.ok
      ? formatDenoTasks(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}

export async function denoImports(
  speak: SpeakFn,
  language: DenoLanguage = 'en',
): Promise<void> {
  const loaded = await loadDeno(language, true);
  await speak(
    loaded.ok
      ? formatDenoImports(
          loaded.text,
          language,
          loaded.fileName,
          loaded.importMap,
        )
      : loaded.spoken,
  );
}
