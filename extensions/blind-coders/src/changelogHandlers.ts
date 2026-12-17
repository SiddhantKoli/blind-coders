/**
 * Changelog reader — VS Code wiring for changelogPure.ts.
 *
 * "Read the changelog" / "what changed in the latest version"
 * speaks the newest release, "what changed in version 1.2.0"
 * speaks that version (or names the versions available), and
 * "list versions in the changelog" lists the version headings.
 * The file read is the open file when it is itself a changelog,
 * otherwise CHANGELOG.md / HISTORY.md / CHANGES.md / NEWS.md
 * beside the active file, walking up to the workspace root —
 * nearest folder first, so a package in a subfolder answers
 * about itself. A file over 1 MB is refused by name, never
 * half-read. Read-only and offline: nothing is edited and
 * nothing is fetched. Asked in Hindi, answers are spoken in
 * Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  CHANGELOG_FILE_NAMES,
  formatChangelogNotFound,
  formatChangelogTooLarge,
  formatChangelogVersion,
  formatChangelogVersions,
  formatLatestChangelog,
  isChangelogFileName,
} from './changelogPure';
import type { ChangelogLanguage } from './changelogPure';

const MAX_CHANGELOG_BYTES = 1024 * 1024;

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).at(-1) ?? fsPath;
}

function parentPath(fsPath: string): string {
  const cut = Math.max(fsPath.lastIndexOf('/'), fsPath.lastIndexOf('\\'));
  if (cut < 0) {
    return fsPath;
  }
  return cut === 0 ? fsPath.slice(0, 1) : fsPath.slice(0, cut);
}

type Load =
  | { ok: true; fileName: string; text: string }
  | { ok: false; spoken: string };

function checkedText(
  fileName: string,
  text: string,
  language: ChangelogLanguage,
): Load {
  if (Buffer.byteLength(text, 'utf8') > MAX_CHANGELOG_BYTES) {
    return { ok: false, spoken: formatChangelogTooLarge(fileName, language) };
  }
  return { ok: true, fileName, text };
}

async function readCandidate(
  uri: vscode.Uri,
  language: ChangelogLanguage,
): Promise<Load | undefined> {
  let stat: vscode.FileStat;
  try {
    stat = await vscode.workspace.fs.stat(uri);
  } catch {
    return undefined;
  }
  // vscode.FileType.File === 1; a folder with a changelog's
  // name is not a changelog.
  if (stat.type !== 1) {
    return undefined;
  }
  const fileName = baseName(uri.fsPath);
  if (stat.size > MAX_CHANGELOG_BYTES) {
    return { ok: false, spoken: formatChangelogTooLarge(fileName, language) };
  }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    if (bytes.byteLength > MAX_CHANGELOG_BYTES) {
      return {
        ok: false,
        spoken: formatChangelogTooLarge(fileName, language),
      };
    }
    return checkedText(fileName, new TextDecoder().decode(bytes), language);
  } catch {
    return undefined;
  }
}

async function loadChangelog(
  language: ChangelogLanguage,
): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  if (editor && activePath && isChangelogFileName(baseName(activePath))) {
    // The open file itself, unsaved edits included.
    return checkedText(
      baseName(activePath),
      editor.document.getText(),
      language,
    );
  }

  const folders = vscode.workspace.workspaceFolders ?? [];
  // Directories to try, nearest first: from the active file's
  // folder up to its workspace root. With no active file inside
  // a workspace, every workspace root; with no workspace at
  // all, just beside the active file.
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
  } else if (activePath && editor?.document.uri.scheme === 'file') {
    directories.push(parentPath(activePath));
    directories.push(...folders.map((folder) => folder.uri.fsPath));
  } else {
    directories.push(...folders.map((folder) => folder.uri.fsPath));
  }

  for (const dir of directories) {
    for (const candidate of CHANGELOG_FILE_NAMES) {
      const loaded = await readCandidate(
        vscode.Uri.file(`${dir}/${candidate}`),
        language,
      );
      if (loaded) {
        return loaded;
      }
    }
  }
  return { ok: false, spoken: formatChangelogNotFound(language) };
}

export async function readLatestChangelog(
  speak: SpeakFn,
  language: ChangelogLanguage = 'en',
): Promise<void> {
  const loaded = await loadChangelog(language);
  await speak(
    loaded.ok
      ? formatLatestChangelog(loaded.text, loaded.fileName, language)
      : loaded.spoken,
  );
}

export async function readChangelogVersion(
  speak: SpeakFn,
  version: string,
  language: ChangelogLanguage = 'en',
): Promise<void> {
  const loaded = await loadChangelog(language);
  await speak(
    loaded.ok
      ? formatChangelogVersion(
          loaded.text,
          loaded.fileName,
          version,
          language,
        )
      : loaded.spoken,
  );
}

export async function listChangelogVersions(
  speak: SpeakFn,
  language: ChangelogLanguage = 'en',
): Promise<void> {
  const loaded = await loadChangelog(language);
  await speak(
    loaded.ok
      ? formatChangelogVersions(loaded.text, loaded.fileName, language)
      : loaded.spoken,
  );
}
