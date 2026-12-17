/**
 * Kubernetes manifest reader — VS Code wiring for k8sPure.ts.
 *
 * If the open file is itself a Kubernetes manifest (a document
 * with `apiVersion` + `kind`), only it is read, from the editor
 * so unsaved changes count. Otherwise the `.yaml` / `.yml`
 * files beside the open file are read together (the workspace
 * root when nothing is open), capped at 20 files with any file
 * over 1 MB refused by name. Read-only and offline: kubectl is
 * never run, no cluster is contacted, and nothing is edited.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  K8S_MAX_BYTES,
  formatExplainK8s,
  formatK8sContainers,
  formatK8sNoWorkspace,
  formatListK8sResources,
  formatNoK8sFiles,
  isK8sYamlFileName,
  looksLikeK8sManifest,
  parseK8sManifests,
  selectK8sFiles,
} from './k8sPure';
import type { K8sLanguage, K8sManifestSet, K8sUnreadFile } from './k8sPure';

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function dirName(path: string): string {
  const flat = path.replace(/\\/g, '/');
  const cut = flat.lastIndexOf('/');
  return cut <= 0 ? '/' : flat.slice(0, cut);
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

interface Loaded {
  label: string;
  set: K8sManifestSet;
}

/**
 * Load the open manifest, or the YAML files beside the open
 * file (or at the workspace root), speaking the refusal and
 * returning undefined when there is no folder or no YAML file.
 */
async function loadManifests(
  speak: SpeakFn,
  language: K8sLanguage,
): Promise<Loaded | undefined> {
  const editor = vscode.window.activeTextEditor;
  let dirPath: string | undefined;
  let activeName: string | undefined;
  let activeText: string | undefined;
  if (editor && editor.document.uri.scheme === 'file') {
    dirPath = dirName(editor.document.uri.fsPath);
    activeName = baseName(editor.document.uri.fsPath);
    activeText = editor.document.getText();
  } else {
    dirPath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  }
  if (!dirPath) {
    await speak(formatK8sNoWorkspace(language));
    return undefined;
  }
  const label = folderLabel(dirPath);
  // The open file is itself a manifest: read only it.
  if (activeName && activeText !== undefined && looksLikeK8sManifest(activeText)) {
    if (Buffer.byteLength(activeText, 'utf8') > K8S_MAX_BYTES) {
      return {
        label,
        set: parseK8sManifests([], {
          unreadFiles: [{ name: activeName, reason: 'too-large' }],
        }),
      };
    }
    return {
      label,
      set: parseK8sManifests([{ name: activeName, text: activeText }], {
        singleFile: true,
      }),
    };
  }
  const dirUri = vscode.Uri.file(dirPath);
  let names: string[] = [];
  try {
    const entries = await vscode.workspace.fs.readDirectory(dirUri);
    names = entries
      .filter(([, type]) => !(type & vscode.FileType.Directory))
      .map(([name]) => name);
  } catch {
    names =
      activeName && isK8sYamlFileName(activeName) ? [activeName] : [];
  }
  const selection = selectK8sFiles(
    names,
    activeName && isK8sYamlFileName(activeName) ? activeName : undefined,
  );
  if (selection.read.length === 0) {
    await speak(formatNoK8sFiles(label, language));
    return undefined;
  }
  const unreadFiles: K8sUnreadFile[] = selection.overCap.map((name) => ({
    name,
    reason: 'over-cap' as const,
  }));
  const files: { name: string; text: string }[] = [];
  for (const name of selection.read) {
    if (name === activeName && activeText !== undefined) {
      if (Buffer.byteLength(activeText, 'utf8') > K8S_MAX_BYTES) {
        unreadFiles.push({ name, reason: 'too-large' });
        continue;
      }
      files.push({ name, text: activeText });
      continue;
    }
    const uri = vscode.Uri.joinPath(dirUri, name);
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      if (stat.size > K8S_MAX_BYTES) {
        unreadFiles.push({ name, reason: 'too-large' });
        continue;
      }
      const bytes = await vscode.workspace.fs.readFile(uri);
      if (bytes.byteLength > K8S_MAX_BYTES) {
        unreadFiles.push({ name, reason: 'too-large' });
        continue;
      }
      files.push({ name, text: Buffer.from(bytes).toString('utf8') });
    } catch {
      unreadFiles.push({ name, reason: 'unreadable' });
    }
  }
  return { label, set: parseK8sManifests(files, { unreadFiles }) };
}

export async function explainKubernetesManifest(
  speak: SpeakFn,
  language: K8sLanguage = 'en',
): Promise<void> {
  const loaded = await loadManifests(speak, language);
  if (loaded) {
    await speak(formatExplainK8s(loaded.set, loaded.label, language));
  }
}

export async function kubernetesContainers(
  speak: SpeakFn,
  language: K8sLanguage = 'en',
): Promise<void> {
  const loaded = await loadManifests(speak, language);
  if (loaded) {
    await speak(formatK8sContainers(loaded.set, loaded.label, language));
  }
}

export async function listKubernetesResources(
  speak: SpeakFn,
  language: K8sLanguage = 'en',
): Promise<void> {
  const loaded = await loadManifests(speak, language);
  if (loaded) {
    await speak(formatListK8sResources(loaded.set, loaded.label, language));
  }
}
