/**
 * Packer template reader — VS Code wiring for packerPure.ts.
 *
 * A Packer template is a folder: the `.pkr.hcl` files beside
 * the active file are read together (the active file itself
 * from the editor, so unsaved changes count), capped at 20
 * files with any file over 1 MB refused by name. With no file
 * open, the workspace root is the folder. `.pkrvars` files
 * contribute their variable NAMES only — values are dropped
 * while parsing and never stored or spoken. A legacy JSON
 * template is named as seen but NEVER opened. Read-only and
 * offline: packer is never run and no image is built.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  PACKER_MAX_BYTES,
  PACKER_VAR_FILE_CAP,
  formatExplainPacker,
  formatListPackerProvisioners,
  formatNoPacker,
  formatPackerNoWorkspace,
  formatPackerVariables,
  isPackerFileName,
  parsePackerTemplate,
  parsePkrvarsKeys,
  selectPackerFiles,
} from './packerPure';
import type {
  PackerLanguage,
  PackerTemplate,
  PackerUnreadFile,
  PackerVarFile,
} from './packerPure';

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
  template: PackerTemplate;
}

/**
 * Load the template beside the active file (or at the
 * workspace root), speaking the refusal and returning
 * undefined when there is no folder, or no `.pkr.hcl` file and
 * no legacy JSON template in it.
 */
async function loadTemplate(
  speak: SpeakFn,
  language: PackerLanguage,
): Promise<Loaded | undefined> {
  const editor = vscode.window.activeTextEditor;
  let dirPath: string | undefined;
  let activeName: string | undefined;
  let activeText: string | undefined;
  if (editor && editor.document.uri.scheme === 'file') {
    dirPath = dirName(editor.document.uri.fsPath);
    const name = baseName(editor.document.uri.fsPath);
    if (isPackerFileName(name)) {
      activeName = name;
      activeText = editor.document.getText();
    }
  } else {
    dirPath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  }
  if (!dirPath) {
    await speak(formatPackerNoWorkspace(language));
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
  const selection = selectPackerFiles(names, activeName);
  if (selection.read.length === 0 && selection.legacyJsonFiles.length === 0) {
    await speak(formatNoPacker(label, language));
    return undefined;
  }
  const unreadFiles: PackerUnreadFile[] = selection.overCap.map((name) => ({
    name,
    reason: 'over-cap' as const,
  }));
  const files: { name: string; text: string }[] = [];
  for (const name of selection.read) {
    if (name === activeName && activeText !== undefined) {
      if (Buffer.byteLength(activeText, 'utf8') > PACKER_MAX_BYTES) {
        unreadFiles.push({ name, reason: 'too-large' });
        continue;
      }
      files.push({ name, text: activeText });
      continue;
    }
    const uri = vscode.Uri.joinPath(dirUri, name);
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      if (stat.size > PACKER_MAX_BYTES) {
        unreadFiles.push({ name, reason: 'too-large' });
        continue;
      }
      const bytes = await vscode.workspace.fs.readFile(uri);
      if (bytes.byteLength > PACKER_MAX_BYTES) {
        unreadFiles.push({ name, reason: 'too-large' });
        continue;
      }
      files.push({ name, text: Buffer.from(bytes).toString('utf8') });
    } catch {
      unreadFiles.push({ name, reason: 'unreadable' });
    }
  }
  // Variable files: names only. The text is parsed for its
  // top-level keys and discarded; values never survive.
  const varFiles: PackerVarFile[] = [];
  for (const [index, name] of selection.varFiles.entries()) {
    if (index >= PACKER_VAR_FILE_CAP) {
      varFiles.push({ name, keys: [], unread: 'over-cap' });
      continue;
    }
    const uri = vscode.Uri.joinPath(dirUri, name);
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      if (stat.size > PACKER_MAX_BYTES) {
        varFiles.push({ name, keys: [], unread: 'too-large' });
        continue;
      }
      const bytes = await vscode.workspace.fs.readFile(uri);
      if (bytes.byteLength > PACKER_MAX_BYTES) {
        varFiles.push({ name, keys: [], unread: 'too-large' });
        continue;
      }
      const parsed = parsePkrvarsKeys(
        name,
        Buffer.from(bytes).toString('utf8'),
      );
      varFiles.push({
        name,
        keys: parsed.keys,
        unread: parsed.malformed ? 'malformed' : undefined,
      });
    } catch {
      varFiles.push({ name, keys: [], unread: 'unreadable' });
    }
  }
  return {
    label,
    template: parsePackerTemplate(files, {
      unreadFiles,
      legacyJsonFiles: selection.legacyJsonFiles,
      varFiles,
    }),
  };
}

export async function explainPackerTemplate(
  speak: SpeakFn,
  language: PackerLanguage = 'en',
): Promise<void> {
  const loaded = await loadTemplate(speak, language);
  if (loaded) {
    await speak(
      formatExplainPacker(loaded.template, loaded.label, language),
    );
  }
}

export async function listPackerProvisioners(
  speak: SpeakFn,
  language: PackerLanguage = 'en',
): Promise<void> {
  const loaded = await loadTemplate(speak, language);
  if (loaded) {
    await speak(
      formatListPackerProvisioners(loaded.template, loaded.label, language),
    );
  }
}

export async function readPackerVariables(
  speak: SpeakFn,
  language: PackerLanguage = 'en',
): Promise<void> {
  const loaded = await loadTemplate(speak, language);
  if (loaded) {
    await speak(
      formatPackerVariables(loaded.template, loaded.label, language),
    );
  }
}
