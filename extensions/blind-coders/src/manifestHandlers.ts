/**
 * Go / Rust manifest reader — VS Code wiring for manifestPure.ts.
 *
 * "Explain this go module" / "explain this cargo file" read the
 * open go.mod / Cargo.toml, or that file in the workspace root
 * when another file is open, and speak the module/package name,
 * Go version + toolchain or Rust edition + version, direct
 * dependencies capped with versions, replace directives (Go) or
 * features + workspace members (Cargo), with dev/build counted.
 * "What go version does this need", "what rust version does
 * this need", "list go dependencies" and "list rust
 * dependencies" answer narrowly. Asked in Hindi, answers are
 * spoken in Hindi. Static reading only: no build, no download,
 * no network, nothing edited.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatCargoDependencies,
  formatCargoExplain,
  formatCargoVersion,
  formatGoDependencies,
  formatGoExplain,
  formatGoVersion,
  formatManifestNoFile,
  isCargoTomlName,
  isGoModName,
} from './manifestPure';
import type { ManifestLanguage } from './manifestPure';

const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/**
 * The manifest text the user means: the open file when it is
 * that manifest, else the same name in a workspace root (the
 * active file's folder first). Speaks the refusal and returns
 * undefined when neither exists.
 */
async function manifestText(
  kind: 'go' | 'cargo',
  speak: SpeakFn,
  language: ManifestLanguage,
): Promise<string | undefined> {
  const wanted = kind === 'go' ? 'go.mod' : 'Cargo.toml';
  const matches = kind === 'go' ? isGoModName : isCargoTomlName;
  const editor = vscode.window.activeTextEditor;
  const openName = editor ? baseName(editor.document.fileName) : undefined;
  if (editor && openName && matches(openName)) {
    return editor.document.getText().slice(0, MAX_MANIFEST_BYTES);
  }
  const folders = vscode.workspace.workspaceFolders ?? [];
  const activePath = editor?.document.uri.fsPath;
  const ordered = [...folders].sort((a, b) => {
    const contains = (folder: vscode.WorkspaceFolder) =>
      activePath !== undefined &&
      (activePath === folder.uri.fsPath ||
        activePath.startsWith(`${folder.uri.fsPath}/`) ||
        activePath.startsWith(`${folder.uri.fsPath}\\`));
    return Number(contains(b)) - Number(contains(a));
  });
  for (const folder of ordered) {
    const uri = vscode.Uri.joinPath(folder.uri, wanted);
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      if (stat.size > MAX_MANIFEST_BYTES) {
        continue;
      }
      const bytes = await vscode.workspace.fs.readFile(uri);
      return new TextDecoder().decode(bytes);
    } catch {
      // Not in this root; try the next, then refuse by name.
    }
  }
  await speak(formatManifestNoFile(kind, openName, language));
  return undefined;
}

export async function explainGoModule(
  speak: SpeakFn,
  language: ManifestLanguage = 'en',
): Promise<void> {
  const text = await manifestText('go', speak, language);
  if (text !== undefined) {
    await speak(formatGoExplain(text, language));
  }
}

export async function goVersionNeeded(
  speak: SpeakFn,
  language: ManifestLanguage = 'en',
): Promise<void> {
  const text = await manifestText('go', speak, language);
  if (text !== undefined) {
    await speak(formatGoVersion(text, language));
  }
}

export async function listGoDependencies(
  speak: SpeakFn,
  language: ManifestLanguage = 'en',
): Promise<void> {
  const text = await manifestText('go', speak, language);
  if (text !== undefined) {
    await speak(formatGoDependencies(text, language));
  }
}

export async function explainCargoFile(
  speak: SpeakFn,
  language: ManifestLanguage = 'en',
): Promise<void> {
  const text = await manifestText('cargo', speak, language);
  if (text !== undefined) {
    await speak(formatCargoExplain(text, language));
  }
}

export async function cargoVersionNeeded(
  speak: SpeakFn,
  language: ManifestLanguage = 'en',
): Promise<void> {
  const text = await manifestText('cargo', speak, language);
  if (text !== undefined) {
    await speak(formatCargoVersion(text, language));
  }
}

export async function listRustDependencies(
  speak: SpeakFn,
  language: ManifestLanguage = 'en',
): Promise<void> {
  const text = await manifestText('cargo', speak, language);
  if (text !== undefined) {
    await speak(formatCargoDependencies(text, language));
  }
}
