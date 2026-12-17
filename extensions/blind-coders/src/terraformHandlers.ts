/**
 * Terraform reader — VS Code wiring for terraformPure.ts.
 *
 * A Terraform module is a folder: the `.tf` files beside the
 * active file are read together (the active file itself from the
 * editor, so unsaved changes count), capped at 20 files with any
 * file over 1 MB refused by name. With no file open, the
 * workspace root is the folder. `.tfvars` and `.tfstate` files
 * are named as seen but NEVER opened — tfvars can hold secrets
 * and state is not read. Read-only and offline: terraform is
 * never run and nothing is edited.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  TERRAFORM_MAX_BYTES,
  formatExplainTerraform,
  formatListTerraformResources,
  formatNoTerraform,
  formatTerraformNoWorkspace,
  formatTerraformVariables,
  isTerraformFileName,
  parseTerraformModule,
  selectTerraformFiles,
} from './terraformPure';
import type {
  TerraformLanguage,
  TerraformModule,
  TerraformUnreadFile,
} from './terraformPure';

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
  module: TerraformModule;
}

/**
 * Load the module beside the active file (or at the workspace
 * root), speaking the refusal and returning undefined when there
 * is no folder or no `.tf` file in it.
 */
async function loadModule(
  speak: SpeakFn,
  language: TerraformLanguage,
): Promise<Loaded | undefined> {
  const editor = vscode.window.activeTextEditor;
  let dirPath: string | undefined;
  let activeName: string | undefined;
  let activeText: string | undefined;
  if (editor && editor.document.uri.scheme === 'file') {
    dirPath = dirName(editor.document.uri.fsPath);
    const name = baseName(editor.document.uri.fsPath);
    if (isTerraformFileName(name)) {
      activeName = name;
      activeText = editor.document.getText();
    }
  } else {
    dirPath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  }
  if (!dirPath) {
    await speak(formatTerraformNoWorkspace(language));
    return undefined;
  }
  const label = folderLabel(dirPath);
  const dirUri = vscode.Uri.file(dirPath);
  let names: string[] = [];
  try {
    const entries = await vscode.workspace.fs.readDirectory(dirUri);
    names = entries
      .filter(([, type]) => !(type & vscode.FileType.Directory))
      .map(([name]) => name);
  } catch {
    names = activeName ? [activeName] : [];
  }
  const selection = selectTerraformFiles(names, activeName);
  if (selection.read.length === 0) {
    await speak(formatNoTerraform(label, language));
    return undefined;
  }
  const unreadFiles: TerraformUnreadFile[] = selection.overCap.map(
    (name) => ({ name, reason: 'over-cap' as const }),
  );
  const files: { name: string; text: string }[] = [];
  for (const name of selection.read) {
    if (name === activeName && activeText !== undefined) {
      if (Buffer.byteLength(activeText, 'utf8') > TERRAFORM_MAX_BYTES) {
        unreadFiles.push({ name, reason: 'too-large' });
        continue;
      }
      files.push({ name, text: activeText });
      continue;
    }
    const uri = vscode.Uri.joinPath(dirUri, name);
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      if (stat.size > TERRAFORM_MAX_BYTES) {
        unreadFiles.push({ name, reason: 'too-large' });
        continue;
      }
      const bytes = await vscode.workspace.fs.readFile(uri);
      if (bytes.byteLength > TERRAFORM_MAX_BYTES) {
        unreadFiles.push({ name, reason: 'too-large' });
        continue;
      }
      files.push({ name, text: Buffer.from(bytes).toString('utf8') });
    } catch {
      unreadFiles.push({ name, reason: 'unreadable' });
    }
  }
  if (files.length === 0) {
    // Every .tf file was refused; say so through the summary of
    // an empty module so the refusals are named.
    const module = parseTerraformModule([], {
      unreadFiles,
      skippedSecretFiles: selection.skippedSecretFiles,
    });
    return { label, module };
  }
  return {
    label,
    module: parseTerraformModule(files, {
      unreadFiles,
      skippedSecretFiles: selection.skippedSecretFiles,
    }),
  };
}

export async function explainTerraform(
  speak: SpeakFn,
  language: TerraformLanguage = 'en',
): Promise<void> {
  const loaded = await loadModule(speak, language);
  if (loaded) {
    await speak(
      formatExplainTerraform(loaded.module, loaded.label, language),
    );
  }
}

export async function listTerraformResources(
  speak: SpeakFn,
  language: TerraformLanguage = 'en',
): Promise<void> {
  const loaded = await loadModule(speak, language);
  if (loaded) {
    await speak(
      formatListTerraformResources(loaded.module, loaded.label, language),
    );
  }
}

export async function readTerraformVariables(
  speak: SpeakFn,
  language: TerraformLanguage = 'en',
): Promise<void> {
  const loaded = await loadModule(speak, language);
  if (loaded) {
    await speak(
      formatTerraformVariables(loaded.module, loaded.label, language),
    );
  }
}
