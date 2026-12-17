/**
 * Azure Pipelines reader — VS Code wiring for azurePure.ts.
 *
 * "Explain this azure pipeline" reads the active file when
 * it is an azure-pipelines.yml/.yaml; otherwise it looks for
 * one beside the active file, walking up to the workspace
 * root, so a package in a subfolder answers about its own
 * pipeline first. Local template files are read one level
 * deep (capped, each at most one megabyte, never outside the
 * workspace); templates in another repository are named, not
 * fetched — this is offline. Read-only: a pipeline is never
 * triggered and variable values are never spoken. Asked in
 * Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  azureLocalTemplates,
  formatAzureExplain,
  formatAzureJob,
  formatAzureJobs,
  formatAzureNoFile,
  formatAzureTooLarge,
  isAzurePipelinesName,
} from './azurePure';
import type { AzureLanguage, AzureTemplateDoc } from './azurePure';

const MAX_AZURE_BYTES = 1024 * 1024;
const PIPELINE_NAMES = ['azure-pipelines.yml', 'azure-pipelines.yaml'];

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).at(-1) ?? fsPath;
}

function parentPath(fsPath: string): string {
  const cut = Math.max(fsPath.lastIndexOf('/'), fsPath.lastIndexOf('\\'));
  return cut > 0 ? fsPath.slice(0, cut) : fsPath;
}

type Load =
  | {
      ok: true;
      fileName: string;
      dir: string;
      root?: string;
      text: string;
    }
  | { ok: false; spoken: string };

async function readCandidate(
  uri: vscode.Uri,
  language: AzureLanguage,
): Promise<Load | undefined> {
  const fileName = baseName(uri.fsPath);
  let size: number;
  try {
    // Stat first: a missing file falls through to the next
    // directory, never reads as an empty pipeline.
    size = (await vscode.workspace.fs.stat(uri)).size;
  } catch {
    return undefined;
  }
  if (size > MAX_AZURE_BYTES) {
    return { ok: false, spoken: formatAzureTooLarge(fileName, language) };
  }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    return {
      ok: true,
      fileName,
      dir: parentPath(uri.fsPath),
      text: new TextDecoder().decode(bytes),
    };
  } catch {
    return undefined;
  }
}

function containingRoot(fsPath: string | undefined): string | undefined {
  if (!fsPath) {
    return undefined;
  }
  const folders = vscode.workspace.workspaceFolders ?? [];
  return folders.find(
    (folder) =>
      fsPath === folder.uri.fsPath ||
      fsPath.startsWith(`${folder.uri.fsPath}/`) ||
      fsPath.startsWith(`${folder.uri.fsPath}\\`),
  )?.uri.fsPath;
}

async function loadAzurePipeline(language: AzureLanguage): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const openName = activePath ? baseName(activePath) : undefined;
  if (editor && openName && isAzurePipelinesName(openName)) {
    // The open file itself, unsaved edits included.
    const text = editor.document.getText();
    if (text.length > MAX_AZURE_BYTES) {
      return {
        ok: false,
        spoken: formatAzureTooLarge(openName, language),
      };
    }
    return {
      ok: true,
      fileName: openName,
      dir: activePath ? parentPath(activePath) : '',
      root: containingRoot(activePath),
      text,
    };
  }

  const folders = vscode.workspace.workspaceFolders ?? [];

  // Directories to try, nearest first: from the active file's
  // folder up to its workspace root, else every workspace root.
  const directories: string[] = [];
  const root =
    editor?.document.uri.scheme === 'file'
      ? containingRoot(activePath)
      : undefined;
  if (root && activePath) {
    let dir = parentPath(activePath);
    for (;;) {
      directories.push(dir);
      if (dir === root) {
        break;
      }
      const parent = parentPath(dir);
      if (parent === dir) {
        break;
      }
      dir = parent;
    }
  } else {
    directories.push(...folders.map((folder) => folder.uri.fsPath));
  }

  for (const dir of directories) {
    for (const name of PIPELINE_NAMES) {
      const loaded = await readCandidate(
        vscode.Uri.file(`${dir}/${name}`),
        language,
      );
      if (loaded) {
        return loaded.ok ? { ...loaded, root: containingRoot(dir) } : loaded;
      }
    }
  }
  return { ok: false, spoken: formatAzureNoFile(openName, language) };
}

/** Join and normalize a path, resolving . and .. segments. */
function resolvePath(base: string, relative: string): string {
  const separator = base.includes('\\') && !base.includes('/') ? '\\' : '/';
  const parts = base.split(/[\\/]/).filter(Boolean);
  const absolute = base.startsWith('/') || base.startsWith('\\');
  for (const part of relative.split(/[\\/]/)) {
    if (!part || part === '.') {
      continue;
    }
    if (part === '..') {
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return `${absolute ? separator : ''}${parts.join(separator)}`;
}

function isInside(path: string, root: string): boolean {
  return (
    path === root ||
    path.startsWith(`${root}/`) ||
    path.startsWith(`${root}\\`)
  );
}

/** Local templates, one level deep, capped and size-checked. */
async function loadTemplates(loaded: {
  dir: string;
  root?: string;
  text: string;
}): Promise<AzureTemplateDoc[]> {
  const docs: AzureTemplateDoc[] = [];
  for (const name of azureLocalTemplates(loaded.text)) {
    // A leading slash is relative to the repository root in
    // Azure; the workspace root is the closest honest stand-in.
    const resolved = name.startsWith('/')
      ? resolvePath(loaded.root ?? loaded.dir, name.slice(1))
      : resolvePath(loaded.dir, name);
    if (loaded.root && !isInside(resolved, loaded.root)) {
      docs.push({ name, problem: 'outside' });
      continue;
    }
    const uri = vscode.Uri.file(resolved);
    let size: number;
    try {
      size = (await vscode.workspace.fs.stat(uri)).size;
    } catch {
      docs.push({ name, problem: 'missing' });
      continue;
    }
    if (size > MAX_AZURE_BYTES) {
      docs.push({ name, problem: 'tooLarge' });
      continue;
    }
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      docs.push({ name, text: new TextDecoder().decode(bytes) });
    } catch {
      docs.push({ name, problem: 'missing' });
    }
  }
  return docs;
}

export async function explainAzurePipeline(
  speak: SpeakFn,
  language: AzureLanguage = 'en',
): Promise<void> {
  const loaded = await loadAzurePipeline(language);
  await speak(
    loaded.ok
      ? formatAzureExplain(
          loaded.text,
          language,
          loaded.fileName,
          await loadTemplates(loaded),
        )
      : loaded.spoken,
  );
}

export async function listAzureJobs(
  speak: SpeakFn,
  language: AzureLanguage = 'en',
): Promise<void> {
  const loaded = await loadAzurePipeline(language);
  await speak(
    loaded.ok
      ? formatAzureJobs(
          loaded.text,
          language,
          loaded.fileName,
          await loadTemplates(loaded),
        )
      : loaded.spoken,
  );
}

export async function explainAzureJob(
  speak: SpeakFn,
  job: string | undefined,
  language: AzureLanguage = 'en',
): Promise<void> {
  const loaded = await loadAzurePipeline(language);
  await speak(
    loaded.ok
      ? formatAzureJob(
          loaded.text,
          job ?? '',
          language,
          loaded.fileName,
          await loadTemplates(loaded),
        )
      : loaded.spoken,
  );
}
