/**
 * Dependency lockfile health reader — VS Code wiring for
 * lockHealthPure.ts.
 *
 * Reads the active file when it is a lockfile, otherwise
 * the first of package-lock.json, yarn.lock and
 * pnpm-lock.yaml in a workspace root (bounded candidate
 * list, no searching the tree). A lockfile over the 5 MB
 * cap is refused by name. Read-only and fully offline:
 * nothing is installed, fetched or audited, and only
 * package names, versions, counts and download hosts are
 * ever spoken — never a URL, and never credentials.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  LOCKFILE_NAMES,
  MAX_LOCK_BYTES,
  analyseLockfile,
  formatDuplicatePackages,
  formatInstallScripts,
  formatLockFailure,
  formatLockHealth,
  formatNoLockfile,
  isLockfileName,
} from './lockHealthPure';
import type { LockAnalysis, LockLanguage } from './lockHealthPure';

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

interface FoundLockfile {
  fileName: string;
  analysis: LockAnalysis;
}

async function findLockfile(): Promise<FoundLockfile | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (editor) {
    const fileName = baseName(editor.document.uri.fsPath);
    if (isLockfileName(fileName)) {
      return {
        fileName,
        analysis: analyseLockfile(editor.document.getText(), fileName),
      };
    }
  }
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    for (const name of LOCKFILE_NAMES) {
      const uri = vscode.Uri.joinPath(folder.uri, name);
      try {
        const stat = await vscode.workspace.fs.stat(uri);
        if (stat.size > MAX_LOCK_BYTES) {
          return {
            fileName: name,
            analysis: { ok: false, reason: 'oversize' },
          };
        }
        const bytes = await vscode.workspace.fs.readFile(uri);
        if (bytes.byteLength > MAX_LOCK_BYTES) {
          return {
            fileName: name,
            analysis: { ok: false, reason: 'oversize' },
          };
        }
        return {
          fileName: name,
          analysis: analyseLockfile(
            Buffer.from(bytes).toString('utf8'),
            name,
          ),
        };
      } catch {
        // Not present in this root; try the next candidate.
      }
    }
  }
  return undefined;
}

async function speakLockfile(
  speak: SpeakFn,
  language: LockLanguage,
  format: (
    health: Extract<LockAnalysis, { ok: true }>['health'],
    fileName: string,
    language: LockLanguage,
  ) => string,
): Promise<void> {
  const found = await findLockfile();
  if (!found) {
    await speak(formatNoLockfile(language));
    return;
  }
  if (!found.analysis.ok) {
    await speak(
      formatLockFailure(found.analysis.reason, found.fileName, language),
    );
    return;
  }
  await speak(format(found.analysis.health, found.fileName, language));
}

export async function explainLockfileHealth(
  speak: SpeakFn,
  language: LockLanguage = 'en',
): Promise<void> {
  await speakLockfile(speak, language, formatLockHealth);
}

export async function duplicateLockPackages(
  speak: SpeakFn,
  language: LockLanguage = 'en',
): Promise<void> {
  await speakLockfile(speak, language, formatDuplicatePackages);
}

export async function installScriptPackages(
  speak: SpeakFn,
  language: LockLanguage = 'en',
): Promise<void> {
  await speakLockfile(speak, language, formatInstallScripts);
}
