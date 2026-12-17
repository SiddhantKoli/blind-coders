/**
 * Kustomize reader — VS Code wiring for kustomizePure.ts.
 *
 * Discovery: kustomization.yaml, kustomization.yml or
 * Kustomization beside the open file, walking up folder by
 * folder to the workspace root (the open file itself counts
 * when it is one of those names; its editor text is used so
 * unsaved changes count). With no file open, the workspace
 * root is checked. The file is read with a 1 MB cap, refused
 * honestly by name when over it. Read-only and offline:
 * kustomize and kubectl are never run, nothing is rendered
 * (the rendered output is not produced here), no remote base
 * is fetched, and no cluster is contacted. Only the
 * kustomization file itself is opened — resources, bases,
 * components and patch files are named, never read.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  KUSTOMIZATION_FILE_NAMES,
  KUSTOMIZE_MAX_BYTES,
  formatExplainKustomization,
  formatKustomizeImages,
  formatKustomizeNoWorkspace,
  formatKustomizePatches,
  formatNoKustomization,
  parseKustomization,
} from './kustomizePure';
import type {
  KustomizeFileData,
  KustomizeLanguage,
} from './kustomizePure';

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function dirName(path: string): string {
  const flat = path.replace(/\\/g, '/');
  const cut = flat.lastIndexOf('/');
  return cut <= 0 ? '/' : flat.slice(0, cut);
}

function parentDir(path: string): string {
  const flat = path.replace(/\\/g, '/').replace(/\/$/, '');
  const cut = flat.lastIndexOf('/');
  return cut <= 0 ? '/' : flat.slice(0, cut);
}

/** Path label for speech: workspace-relative when inside it. */
function pathLabel(filePath: string): string {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (folder) {
    const root = folder.uri.fsPath.replace(/\\/g, '/').replace(/\/$/, '');
    const flat = filePath.replace(/\\/g, '/');
    if (flat.startsWith(root + '/')) {
      return flat.slice(root.length + 1);
    }
  }
  return `${baseName(dirName(filePath))}/${baseName(filePath)}`;
}

/** Folder label for speech: workspace-relative when inside it. */
function folderLabel(dirPath: string): string {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (folder) {
    const root = folder.uri.fsPath.replace(/\\/g, '/').replace(/\/$/, '');
    const flat = dirPath.replace(/\\/g, '/');
    if (flat === root) {
      return baseName(root) || 'the workspace root';
    }
    if (flat.startsWith(root + '/')) {
      return flat.slice(root.length + 1);
    }
  }
  return baseName(dirPath) || dirPath;
}

type ReadResult =
  | { status: 'ok'; text: string }
  | { status: 'missing' }
  | { status: 'too-large' };

async function readCapped(uri: vscode.Uri): Promise<ReadResult> {
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.type & vscode.FileType.Directory) {
      return { status: 'missing' };
    }
    if (stat.size > KUSTOMIZE_MAX_BYTES) {
      return { status: 'too-large' };
    }
  } catch {
    return { status: 'missing' };
  }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    if (bytes.byteLength > KUSTOMIZE_MAX_BYTES) {
      return { status: 'too-large' };
    }
    return { status: 'ok', text: Buffer.from(bytes).toString('utf8') };
  } catch {
    return { status: 'missing' };
  }
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    return !(stat.type & vscode.FileType.Directory);
  } catch {
    return false;
  }
}

/**
 * Find the kustomization file: beside the open file, walking
 * up to the workspace root (or, outside a workspace, up to
 * 20 folders). In each folder the names are tried in
 * kustomize's own order. Undefined when there is nowhere to
 * look or no kustomization file on the way up.
 */
async function findKustomizationFile(
  startDir: string,
  workspaceRoot: string | undefined,
): Promise<string | undefined> {
  let dir = startDir.replace(/\\/g, '/').replace(/\/$/, '') || '/';
  const root = workspaceRoot
    ?.replace(/\\/g, '/')
    .replace(/\/$/, '');
  const insideWorkspace =
    root !== undefined && (dir === root || dir.startsWith(root + '/'));
  for (let depth = 0; depth < 20; depth++) {
    for (const name of KUSTOMIZATION_FILE_NAMES) {
      if (
        await exists(vscode.Uri.joinPath(vscode.Uri.file(dir), name))
      ) {
        return `${dir}/${name}`;
      }
    }
    if (insideWorkspace && dir === root) {
      return undefined;
    }
    const parent = parentDir(dir);
    if (parent === dir) {
      return undefined;
    }
    dir = parent;
  }
  return undefined;
}

interface Loaded {
  label: string;
  data: KustomizeFileData;
}

async function loadKustomization(
  speak: SpeakFn,
  language: KustomizeLanguage,
): Promise<Loaded | undefined> {
  const editor = vscode.window.activeTextEditor;
  const workspaceRoot =
    vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  let startDir: string | undefined;
  let activePath: string | undefined;
  let activeText: string | undefined;
  if (editor && editor.document.uri.scheme === 'file') {
    activePath = editor.document.uri.fsPath.replace(/\\/g, '/');
    startDir = dirName(activePath);
    activeText = editor.document.getText();
  } else {
    startDir = workspaceRoot;
  }
  if (!startDir) {
    await speak(formatKustomizeNoWorkspace(language));
    return undefined;
  }
  // The open file itself counts when it is a kustomization
  // file, even before it exists on disk; its editor text is
  // used so unsaved changes count.
  const activeIsKustomization =
    activePath !== undefined &&
    (KUSTOMIZATION_FILE_NAMES as readonly string[]).includes(
      baseName(activePath),
    );
  const filePath = activeIsKustomization
    ? activePath
    : await findKustomizationFile(startDir, workspaceRoot);
  if (!filePath) {
    await speak(formatNoKustomization(folderLabel(startDir), language));
    return undefined;
  }
  const label = pathLabel(filePath);
  const file: ReadResult =
    activeText !== undefined && activePath === filePath
      ? Buffer.byteLength(activeText, 'utf8') > KUSTOMIZE_MAX_BYTES
        ? { status: 'too-large' }
        : { status: 'ok', text: activeText }
      : await readCapped(vscode.Uri.file(filePath));
  if (file.status === 'too-large') {
    return { label, data: { problem: 'too-large' } };
  }
  if (file.status !== 'ok') {
    return { label, data: { problem: 'malformed' } };
  }
  const kustomization = parseKustomization(file.text);
  return {
    label,
    data: kustomization
      ? { kustomization }
      : { problem: 'malformed' },
  };
}

export async function explainKustomization(
  speak: SpeakFn,
  language: KustomizeLanguage = 'en',
): Promise<void> {
  const loaded = await loadKustomization(speak, language);
  if (loaded) {
    await speak(
      formatExplainKustomization(loaded.data, loaded.label, language),
    );
  }
}

export async function kustomizationImages(
  speak: SpeakFn,
  language: KustomizeLanguage = 'en',
): Promise<void> {
  const loaded = await loadKustomization(speak, language);
  if (loaded) {
    await speak(
      formatKustomizeImages(loaded.data, loaded.label, language),
    );
  }
}

export async function kustomizationPatches(
  speak: SpeakFn,
  language: KustomizeLanguage = 'en',
): Promise<void> {
  const loaded = await loadKustomization(speak, language);
  if (loaded) {
    await speak(
      formatKustomizePatches(loaded.data, loaded.label, language),
    );
  }
}
