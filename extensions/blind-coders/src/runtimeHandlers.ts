/**
 * Runtime version reader — VS Code wiring for runtimePure.ts.
 *
 * "What node version does this project need", "what runtime
 * versions does this project need" and "what python version is
 * pinned" discover .nvmrc, .node-version, .python-version,
 * .ruby-version, .tool-versions and package.json beside the
 * active file, walking up to the workspace root; the nearest
 * file of each kind wins and a farther file of the same kind is
 * not read. The open file itself counts, unsaved edits included.
 * A file over one megabyte is refused honestly rather than
 * half-read. Read-only: nothing is installed or switched, and
 * what is installed on this machine is never checked. Asked in
 * Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  RUNTIME_FILE_NAMES,
  collectRuntime,
  formatNodeVersion,
  formatPinnedPythonVersion,
  formatRuntimeNoSources,
  formatRuntimeTooLarge,
  formatRuntimeVersions,
  isRuntimeFileName,
} from './runtimePure';
import type {
  RuntimeFileName,
  RuntimeLanguage,
  RuntimeReport,
  RuntimeSourceText,
} from './runtimePure';

const MAX_RUNTIME_BYTES = 1024 * 1024;

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).at(-1) ?? fsPath;
}

function parentPath(fsPath: string): string {
  const cut = Math.max(fsPath.lastIndexOf('/'), fsPath.lastIndexOf('\\'));
  return cut > 0 ? fsPath.slice(0, cut) : fsPath;
}

function normalize(fsPath: string): string {
  return fsPath.replace(/\\/g, '/').replace(/\/+$/, '') || '/';
}

type Load =
  | { ok: true; report: RuntimeReport }
  | { ok: false; spoken: string };

async function loadReport(language: RuntimeLanguage): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath =
    editor && editor.document.uri.scheme === 'file'
      ? normalize(editor.document.uri.fsPath)
      : undefined;
  const openName = activePath ? baseName(activePath) : undefined;
  const folders = (vscode.workspace.workspaceFolders ?? []).map((folder) =>
    normalize(folder.uri.fsPath),
  );
  const containing = activePath
    ? folders
        .filter(
          (folder) =>
            activePath === folder || activePath.startsWith(`${folder}/`),
        )
        .sort((a, b) => b.length - a.length)[0]
    : undefined;

  // Directory groups to search, each nearest first. Beside the
  // active file that is one walk up to its workspace root (or
  // just its folder outside a workspace); with no open file each
  // workspace root is its own project, so the first root with
  // any runtime file is the one read, never a mix of roots.
  const groups: { root?: string; directories: string[] }[] = [];
  if (activePath) {
    const directories: string[] = [];
    let dir = parentPath(activePath);
    for (;;) {
      directories.push(dir);
      if (!containing || dir === containing) {
        break;
      }
      const parent = parentPath(dir);
      if (parent === dir) {
        break;
      }
      dir = parent;
    }
    groups.push({ root: containing, directories });
  } else {
    for (const folder of folders) {
      groups.push({ root: folder, directories: [folder] });
    }
  }

  for (const group of groups) {
    const sources: RuntimeSourceText[] = [];
    for (const name of RUNTIME_FILE_NAMES) {
      for (const dir of group.directories) {
        const label =
          group.root && dir.startsWith(`${group.root}/`)
            ? `${dir.slice(group.root.length + 1)}/${name}`
            : name;
        let text: string | undefined;
        if (
          editor &&
          activePath &&
          openName === name &&
          isRuntimeFileName(openName) &&
          parentPath(activePath) === dir
        ) {
          // The open file itself, unsaved edits included.
          text = editor.document.getText();
          if (text.length > MAX_RUNTIME_BYTES) {
            return {
              ok: false,
              spoken: formatRuntimeTooLarge(label, language),
            };
          }
        } else {
          const uri = vscode.Uri.file(`${dir}/${name}`);
          let size: number;
          try {
            // Stat first: a missing file is simply not there,
            // never read as an empty version file.
            size = (await vscode.workspace.fs.stat(uri)).size;
          } catch {
            continue;
          }
          if (size > MAX_RUNTIME_BYTES) {
            return {
              ok: false,
              spoken: formatRuntimeTooLarge(label, language),
            };
          }
          try {
            const bytes = await vscode.workspace.fs.readFile(uri);
            text = new TextDecoder().decode(bytes);
          } catch {
            continue;
          }
        }
        sources.push({ name: name as RuntimeFileName, label, text });
        // Nearest file of this kind wins; do not walk farther
        // for the same name.
        break;
      }
    }
    if (sources.length > 0) {
      return { ok: true, report: collectRuntime(sources) };
    }
  }
  return { ok: false, spoken: formatRuntimeNoSources(openName, language) };
}

export async function nodeVersionNeeded(
  speak: SpeakFn,
  language: RuntimeLanguage = 'en',
): Promise<void> {
  const loaded = await loadReport(language);
  await speak(
    loaded.ok ? formatNodeVersion(loaded.report, language) : loaded.spoken,
  );
}

export async function runtimeVersionsNeeded(
  speak: SpeakFn,
  language: RuntimeLanguage = 'en',
): Promise<void> {
  const loaded = await loadReport(language);
  await speak(
    loaded.ok
      ? formatRuntimeVersions(loaded.report, language)
      : loaded.spoken,
  );
}

export async function pinnedPythonVersion(
  speak: SpeakFn,
  language: RuntimeLanguage = 'en',
): Promise<void> {
  const loaded = await loadReport(language);
  await speak(
    loaded.ok
      ? formatPinnedPythonVersion(loaded.report, language)
      : loaded.spoken,
  );
}
