/**
 * License reader — VS Code wiring for licensePure.ts.
 *
 * "What license is this project" reads the current file when it
 * is a license file, otherwise a LICENSE / LICENCE / COPYING file
 * in a workspace root. "What licenses do my dependencies use"
 * reads only license fields already declared in a local
 * package-lock.json / package.json — no network, ever. Nothing
 * here edits anything.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  collectDeclaredDependencyLicenses,
  formatDeclaredDependencyLicenses,
  formatLicenseSummary,
  formatNoLicenseFile,
  isLicenseFileName,
} from './licensePure';
import type { LicenseLanguage } from './licensePure';

/** Root license basenames in priority order. */
const LICENSE_NAMES = [
  'LICENSE',
  'LICENSE.md',
  'LICENSE.txt',
  'LICENCE',
  'LICENCE.md',
  'LICENCE.txt',
  'COPYING',
  'COPYING.md',
  'COPYING.txt',
  'LICENSE-MIT',
  'LICENSE-APACHE',
];
const MAX_LICENSE_BYTES = 2 * 1024 * 1024;
const MAX_LOCK_BYTES = 32 * 1024 * 1024;

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

async function readIfPresent(
  uri: vscode.Uri,
  maxBytes: number,
): Promise<string | undefined> {
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.size > maxBytes) {
      return undefined;
    }
    const bytes = await vscode.workspace.fs.readFile(uri);
    if (bytes.byteLength > maxBytes) {
      return undefined;
    }
    return Buffer.from(bytes).toString('utf8');
  } catch {
    return undefined;
  }
}

export async function readLicenseSummary(
  speak: SpeakFn,
  language: LicenseLanguage = 'en',
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (editor && isLicenseFileName(baseName(editor.document.uri.fsPath))) {
    await speak(
      formatLicenseSummary(
        editor.document.getText(),
        language,
        baseName(editor.document.uri.fsPath),
      ),
    );
    return;
  }
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    for (const name of LICENSE_NAMES) {
      const text = await readIfPresent(
        vscode.Uri.joinPath(folder.uri, name),
        MAX_LICENSE_BYTES,
      );
      if (text !== undefined && text.trim()) {
        await speak(formatLicenseSummary(text, language, name));
        return;
      }
    }
  }
  await speak(formatNoLicenseFile(language));
}

export async function readDependencyLicenses(
  speak: SpeakFn,
  language: LicenseLanguage = 'en',
): Promise<void> {
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    const lockText = await readIfPresent(
      vscode.Uri.joinPath(folder.uri, 'package-lock.json'),
      MAX_LOCK_BYTES,
    );
    const packageText = await readIfPresent(
      vscode.Uri.joinPath(folder.uri, 'package.json'),
      MAX_LICENSE_BYTES,
    );
    const declared = collectDeclaredDependencyLicenses(lockText, packageText);
    if (declared) {
      await speak(formatDeclaredDependencyLicenses(declared, language));
      return;
    }
  }
  // Monorepo fallback: the shallowest lockfile outside
  // node_modules, still a local declared field, still no network.
  try {
    const uris = await vscode.workspace.findFiles(
      '**/package-lock.json',
      '**/node_modules/**',
      20,
    );
    const candidates = uris
      .filter((uri) => !/[\\/]node_modules[\\/]/.test(uri.fsPath))
      .sort(
        (a, b) =>
          a.fsPath.split(/[\\/]/).length - b.fsPath.split(/[\\/]/).length,
      );
    for (const uri of candidates) {
      const lockText = await readIfPresent(uri, MAX_LOCK_BYTES);
      const declared = collectDeclaredDependencyLicenses(lockText);
      if (declared) {
        await speak(formatDeclaredDependencyLicenses(declared, language));
        return;
      }
    }
  } catch {
    // No search available: fall through to the honest answer.
  }
  await speak(formatDeclaredDependencyLicenses(undefined, language));
}
