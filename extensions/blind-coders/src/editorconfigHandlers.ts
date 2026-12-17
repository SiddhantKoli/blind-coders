/**
 * EditorConfig reader — VS Code wiring for editorconfigPure.ts.
 *
 * Discovery follows EditorConfig semantics: starting beside the
 * active file (or the active file itself when it is a
 * .editorconfig, unsaved edits included), walk up to the workspace
 * root collecting every .editorconfig, stopping after one that
 * sets root = true. The nearer file wins over a farther one, and
 * a later section wins within a file. Read-only: nothing is
 * applied or reformatted, and a file over one megabyte is refused
 * honestly rather than half-read. Asked in Hindi, answers are
 * spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatEditorconfigExplain,
  formatEditorconfigIndent,
  formatEditorconfigNoFile,
  formatEditorconfigRules,
  formatEditorconfigTooLarge,
  isEditorconfigName,
  parseEditorconfig,
} from './editorconfigPure';
import type {
  EditorconfigLanguage,
  EditorconfigSource,
} from './editorconfigPure';

const MAX_EDITORCONFIG_BYTES = 1024 * 1024;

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
  | {
      ok: true;
      /** Collected sources, farthest first so the nearer wins. */
      sources: EditorconfigSource[];
      targetLabel: string;
      openName?: string;
    }
  | { ok: false; spoken: string };

async function loadChain(language: EditorconfigLanguage): Promise<Load> {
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

  // Directories to collect from, nearest first.
  const directories: string[] = [];
  if (activePath) {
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
  } else {
    directories.push(...folders);
  }

  const targetPath = activePath;
  const collected: EditorconfigSource[] = [];
  for (const dir of directories) {
    const label =
      containing && dir.startsWith(`${containing}/`)
        ? `${dir.slice(containing.length + 1)}/.editorconfig`
        : '.editorconfig';
    let text: string | undefined;
    if (
      editor &&
      activePath &&
      openName &&
      isEditorconfigName(openName) &&
      parentPath(activePath) === dir
    ) {
      // The open file itself, unsaved edits included.
      text = editor.document.getText();
      if (text.length > MAX_EDITORCONFIG_BYTES) {
        return {
          ok: false,
          spoken: formatEditorconfigTooLarge(label, language),
        };
      }
    } else {
      const uri = vscode.Uri.file(`${dir}/.editorconfig`);
      let size: number;
      try {
        // Stat first: a missing file is simply not in the chain,
        // never read as an empty .editorconfig.
        size = (await vscode.workspace.fs.stat(uri)).size;
      } catch {
        continue;
      }
      if (size > MAX_EDITORCONFIG_BYTES) {
        return {
          ok: false,
          spoken: formatEditorconfigTooLarge(label, language),
        };
      }
      try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        text = new TextDecoder().decode(bytes);
      } catch {
        continue;
      }
    }
    const info = parseEditorconfig(text);
    const relPath = targetPath
      ? targetPath.startsWith(`${dir}/`)
        ? targetPath.slice(dir.length + 1)
        : targetPath
      : '.editorconfig';
    collected.push({ label, relPath, info });
    if (info.root === true) {
      break;
    }
    if (!activePath) {
      // No open file: the first workspace root with a config is
      // the chain; other roots are other projects.
      break;
    }
  }

  if (collected.length === 0) {
    return { ok: false, spoken: formatEditorconfigNoFile(openName, language) };
  }
  const targetLabel =
    containing && targetPath?.startsWith(`${containing}/`)
      ? targetPath.slice(containing.length + 1)
      : (openName ?? '.editorconfig');
  return {
    ok: true,
    sources: [...collected].reverse(),
    targetLabel,
    openName,
  };
}

export async function explainEditorconfig(
  speak: SpeakFn,
  language: EditorconfigLanguage = 'en',
): Promise<void> {
  const loaded = await loadChain(language);
  if (!loaded.ok) {
    await speak(loaded.spoken);
    return;
  }
  // The nearest file is the one "this editorconfig" means; the
  // chain count is spoken so farther files are not hidden.
  const nearest = loaded.sources.at(-1);
  await speak(
    nearest
      ? formatEditorconfigExplain(
          nearest.label,
          nearest.info,
          language,
          loaded.sources.length,
        )
      : formatEditorconfigNoFile(loaded.openName, language),
  );
}

export async function editorconfigRulesForFile(
  speak: SpeakFn,
  language: EditorconfigLanguage = 'en',
): Promise<void> {
  const loaded = await loadChain(language);
  await speak(
    loaded.ok
      ? formatEditorconfigRules(loaded.targetLabel, loaded.sources, language)
      : loaded.spoken,
  );
}

export async function editorconfigIndent(
  speak: SpeakFn,
  language: EditorconfigLanguage = 'en',
): Promise<void> {
  const loaded = await loadChain(language);
  await speak(
    loaded.ok
      ? formatEditorconfigIndent(loaded.targetLabel, loaded.sources, language)
      : loaded.spoken,
  );
}
