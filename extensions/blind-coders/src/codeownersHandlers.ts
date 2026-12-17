/**
 * CODEOWNERS reader — VS Code wiring for codeownersPure.ts.
 *
 * Finds the CODEOWNERS file GitHub would read: `.github/CODEOWNERS`
 * first, then `CODEOWNERS` at the root, then `docs/CODEOWNERS`,
 * walking up from beside the active file to the workspace root so
 * a nested repository's file is found too. A file over 1 MB is
 * refused honestly (GitHub ignores one that large). Read-only and
 * offline: nothing is edited, fetched, or guessed.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  codeownersCandidates,
  codeownersRoot,
  formatCodeownersNoEditor,
  formatCodeownersNoWorkspace,
  formatCodeownersOutsideWorkspace,
  formatCodeownersTooLarge,
  formatExplainCodeowners,
  formatListOwners,
  formatNoCodeowners,
  formatWhoOwns,
  matchCodeowners,
  parseCodeowners,
} from './codeownersPure';
import type { CodeownersFile, CodeownersLanguage } from './codeownersPure';

const MAX_CODEOWNERS_BYTES = 1024 * 1024;

interface Found {
  source: string;
  file: CodeownersFile;
}

function workspaceFolder(): vscode.WorkspaceFolder | undefined {
  return vscode.workspace.workspaceFolders?.[0];
}

function relativeTo(folder: vscode.WorkspaceFolder, fsPath: string): string {
  const root = folder.uri.fsPath.replace(/\\/g, '/').replace(/\/$/, '');
  const path = fsPath.replace(/\\/g, '/');
  return path.startsWith(root + '/') ? path.slice(root.length + 1) : path;
}

function activeRelative(
  folder: vscode.WorkspaceFolder,
): string | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.uri.scheme !== 'file') {
    return undefined;
  }
  const rel = relativeTo(folder, editor.document.uri.fsPath);
  if (rel.startsWith('/') || rel.startsWith('..')) {
    return undefined;
  }
  return rel;
}

/**
 * Load the first existing candidate. Returns the spoken refusal
 * instead when the found file is too large — falling through to a
 * lower-priority file would answer from the wrong CODEOWNERS.
 */
async function loadCodeowners(
  folder: vscode.WorkspaceFolder,
  activeRel: string | undefined,
  language: CodeownersLanguage,
): Promise<{ found?: Found; refusal?: string }> {
  for (const candidate of codeownersCandidates(activeRel)) {
    const uri = vscode.Uri.joinPath(folder.uri, ...candidate.split('/'));
    let bytes: Uint8Array;
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      if (stat.size > MAX_CODEOWNERS_BYTES) {
        return { refusal: formatCodeownersTooLarge(candidate, language) };
      }
      bytes = await vscode.workspace.fs.readFile(uri);
    } catch {
      continue; // Missing or unreadable candidate: try the next.
    }
    if (bytes.byteLength > MAX_CODEOWNERS_BYTES) {
      return { refusal: formatCodeownersTooLarge(candidate, language) };
    }
    return {
      found: {
        source: candidate,
        file: parseCodeowners(Buffer.from(bytes).toString('utf8')),
      },
    };
  }
  return { refusal: formatNoCodeowners(language) };
}

export async function whoOwnsThisFile(
  speak: SpeakFn,
  language: CodeownersLanguage = 'en',
): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak(formatCodeownersNoWorkspace(language));
    return;
  }
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.uri.scheme !== 'file') {
    await speak(formatCodeownersNoEditor(language));
    return;
  }
  const rel = activeRelative(folder);
  if (!rel) {
    await speak(formatCodeownersOutsideWorkspace(language));
    return;
  }
  const { found, refusal } = await loadCodeowners(folder, rel, language);
  if (!found) {
    await speak(refusal ?? formatNoCodeowners(language));
    return;
  }
  // Patterns are relative to the repository root the CODEOWNERS
  // file belongs to, which may be a folder above the active file.
  const root = codeownersRoot(found.source);
  const inRepo =
    root === '' ? rel : rel.startsWith(root + '/') ? rel.slice(root.length + 1) : rel;
  const rule = matchCodeowners(found.file, inRepo);
  await speak(formatWhoOwns(rel, found.source, found.file, rule, language));
}

export async function listCodeOwners(
  speak: SpeakFn,
  language: CodeownersLanguage = 'en',
): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak(formatCodeownersNoWorkspace(language));
    return;
  }
  const { found, refusal } = await loadCodeowners(
    folder,
    activeRelative(folder),
    language,
  );
  if (!found) {
    await speak(refusal ?? formatNoCodeowners(language));
    return;
  }
  await speak(formatListOwners(found.source, found.file, language));
}

export async function explainCodeowners(
  speak: SpeakFn,
  language: CodeownersLanguage = 'en',
): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak(formatCodeownersNoWorkspace(language));
    return;
  }
  const { found, refusal } = await loadCodeowners(
    folder,
    activeRelative(folder),
    language,
  );
  if (!found) {
    await speak(refusal ?? formatNoCodeowners(language));
    return;
  }
  await speak(formatExplainCodeowners(found.source, found.file, language));
}
