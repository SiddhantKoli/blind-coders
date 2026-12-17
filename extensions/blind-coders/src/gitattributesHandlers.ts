/**
 * .gitattributes reader — VS Code wiring for
 * gitattributesPure.ts.
 *
 * Discovery follows gitattributes(5): starting beside the
 * active file (its unsaved buffer included when the active file
 * is itself a .gitattributes), walk up to the workspace root
 * collecting every .gitattributes — the deeper file wins per
 * attribute. `.git/info/attributes` at the workspace root is
 * collected too and, as in git, has the highest precedence,
 * overriding the in-tree files; it is named in the answer so it
 * is never a hidden override. Global/system gitattributes files
 * are not read and answers say so.
 *
 * Read-only and offline: git is never run, nothing is edited,
 * and a file over one megabyte is refused honestly rather than
 * half-read. Asked in Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatExplainGitattributes,
  formatFileAttributes,
  formatGitattributesNoFile,
  formatGitattributesNoWorkspace,
  formatGitattributesOutside,
  formatGitattributesTooLarge,
  formatLfsPatterns,
  formatNoGitattributes,
  parseGitattributes,
} from './gitattributesPure';
import type {
  GitattributesLanguage,
  GitattributesSource,
} from './gitattributesPure';

const MAX_GITATTRIBUTES_BYTES = 1024 * 1024;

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
      /** Collected sources, low-to-high precedence. */
      sources: GitattributesSource[];
      /** Root-relative path of the active file, when there is one. */
      relPath?: string;
    }
  | { ok: false; spoken: string };

async function readCandidate(
  uri: vscode.Uri,
  label: string,
  language: GitattributesLanguage,
): Promise<{ text?: string; refused?: string }> {
  let size: number;
  try {
    // Stat first: a missing file is simply not in the chain,
    // never read as an empty .gitattributes.
    size = (await vscode.workspace.fs.stat(uri)).size;
  } catch {
    return {};
  }
  if (size > MAX_GITATTRIBUTES_BYTES) {
    return { refused: formatGitattributesTooLarge(label, language) };
  }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    return { text: new TextDecoder().decode(bytes) };
  } catch {
    return {};
  }
}

async function loadChain(
  language: GitattributesLanguage,
  needFile: boolean,
): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath =
    editor && editor.document.uri.scheme === 'file'
      ? normalize(editor.document.uri.fsPath)
      : undefined;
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

  if (needFile && !activePath) {
    return { ok: false, spoken: formatGitattributesNoFile(language) };
  }
  if (needFile && folders.length > 0 && !containing) {
    return { ok: false, spoken: formatGitattributesOutside(language) };
  }
  if (!activePath && folders.length === 0) {
    return { ok: false, spoken: formatGitattributesNoWorkspace(language) };
  }

  // Directories to collect from, nearest first. With no active
  // file, the first workspace root is the project. With an
  // active file outside every workspace (explain/LFS only), just
  // its own directory is read — never the whole filesystem.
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
    directories.push(folders[0]);
  }
  const root = containing ?? directories[directories.length - 1];

  const collected: GitattributesSource[] = [];
  for (const dir of directories) {
    const base =
      dir === root
        ? ''
        : dir.startsWith(`${root}/`)
          ? dir.slice(root.length + 1)
          : '';
    const label = base ? `${base}/.gitattributes` : '.gitattributes';
    let text: string | undefined;
    if (
      editor &&
      activePath &&
      baseName(activePath) === '.gitattributes' &&
      parentPath(activePath) === dir
    ) {
      // The open file itself, unsaved edits included.
      text = editor.document.getText();
      if (text.length > MAX_GITATTRIBUTES_BYTES) {
        return {
          ok: false,
          spoken: formatGitattributesTooLarge(label, language),
        };
      }
    } else {
      const read = await readCandidate(
        vscode.Uri.file(`${dir}/.gitattributes`),
        label,
        language,
      );
      if (read.refused) {
        return { ok: false, spoken: read.refused };
      }
      text = read.text;
    }
    if (text === undefined) {
      continue;
    }
    collected.push({
      label,
      base,
      topLevel: base === '',
      info: parseGitattributes(text, label, base, base === ''),
    });
  }

  // .git/info/attributes at the root: highest precedence in git,
  // so it goes last in low-to-high order.
  if (containing || !activePath) {
    const label = '.git/info/attributes';
    const read = await readCandidate(
      vscode.Uri.file(`${root}/.git/info/attributes`),
      label,
      language,
    );
    if (read.refused) {
      return { ok: false, spoken: read.refused };
    }
    if (read.text !== undefined) {
      collected.push({
        label,
        base: '',
        topLevel: true,
        info: parseGitattributes(read.text, label, '', true),
      });
    }
  }

  if (collected.length === 0) {
    return { ok: false, spoken: formatNoGitattributes(language) };
  }
  // In-tree files were collected nearest-first; reverse those so
  // the root comes first and deeper files win, keeping
  // info/attributes (already last) at the top.
  const infoSource = collected.filter(
    (source) => source.label === '.git/info/attributes',
  );
  const inTree = collected
    .filter((source) => source.label !== '.git/info/attributes')
    .reverse();
  const relPath =
    activePath && containing
      ? activePath.slice(containing.length + 1)
      : activePath
        ? baseName(activePath)
        : undefined;
  return { ok: true, sources: [...inTree, ...infoSource], relPath };
}

export async function readFileAttributes(
  speak: SpeakFn,
  language: GitattributesLanguage = 'en',
): Promise<void> {
  const loaded = await loadChain(language, true);
  await speak(
    loaded.ok && loaded.relPath
      ? formatFileAttributes(loaded.relPath, loaded.sources, language)
      : loaded.ok
        ? formatGitattributesNoFile(language)
        : loaded.spoken,
  );
}

export async function explainGitattributes(
  speak: SpeakFn,
  language: GitattributesLanguage = 'en',
): Promise<void> {
  const loaded = await loadChain(language, false);
  await speak(
    loaded.ok
      ? formatExplainGitattributes(loaded.sources, language)
      : loaded.spoken,
  );
}

export async function readLfsPatterns(
  speak: SpeakFn,
  language: GitattributesLanguage = 'en',
): Promise<void> {
  const loaded = await loadChain(language, false);
  await speak(
    loaded.ok
      ? formatLfsPatterns(loaded.sources, language)
      : loaded.spoken,
  );
}
