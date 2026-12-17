/**
 * Pulumi project reader — VS Code wiring for pulumiPure.ts.
 *
 * Discovery: Pulumi.yaml beside the open file, walking up
 * folder by folder to the workspace root (the open file
 * itself counts when it is Pulumi.yaml or a
 * Pulumi.<stack>.yaml stack file; its editor text is used so
 * unsaved changes count). With no file open, the workspace
 * root is checked. Pulumi.yaml and the stack files beside it
 * are read with a 1 MB cap each, refused honestly by name
 * when over it. Stack files contribute config key names
 * only; `secure:` values are scrubbed before parsing and
 * never spoken. Read-only and offline: pulumi is never run,
 * no backend is contacted, and the program code is never
 * evaluated.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  PULUMI_MAX_BYTES,
  PULUMI_STACK_READ_CAP,
  formatExplainPulumiProject,
  formatListPulumiStacks,
  formatNoPulumiProject,
  formatPulumiConfig,
  formatPulumiNoWorkspace,
  isPulumiFileName,
  parsePulumiProject,
  parsePulumiStack,
  pulumiStackNameFromFileName,
} from './pulumiPure';
import type {
  PulumiLanguage,
  PulumiProjectData,
  PulumiStack,
} from './pulumiPure';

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
    if (stat.size > PULUMI_MAX_BYTES) {
      return { status: 'too-large' };
    }
  } catch {
    return { status: 'missing' };
  }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    if (bytes.byteLength > PULUMI_MAX_BYTES) {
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
 * Find the project folder: Pulumi.yaml beside the open file,
 * walking up to the workspace root (or, outside a workspace,
 * up to 20 folders). Undefined when there is nowhere to look
 * or no Pulumi.yaml on the way up.
 */
async function findProjectDir(
  startDir: string,
  workspaceRoot: string | undefined,
): Promise<string | undefined> {
  let dir = startDir.replace(/\\/g, '/').replace(/\/$/, '') || '/';
  const root = workspaceRoot?.replace(/\\/g, '/').replace(/\/$/, '');
  const insideWorkspace =
    root !== undefined && (dir === root || dir.startsWith(root + '/'));
  for (let depth = 0; depth < 20; depth++) {
    if (
      await exists(vscode.Uri.joinPath(vscode.Uri.file(dir), 'Pulumi.yaml'))
    ) {
      return dir;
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
  data: PulumiProjectData;
}

async function loadProject(
  speak: SpeakFn,
  language: PulumiLanguage,
): Promise<Loaded | undefined> {
  const editor = vscode.window.activeTextEditor;
  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  let startDir: string | undefined;
  let activePath: string | undefined;
  let activeText: string | undefined;
  if (editor && editor.document.uri.scheme === 'file') {
    activePath = editor.document.uri.fsPath.replace(/\\/g, '/');
    startDir = dirName(activePath);
    if (isPulumiFileName(baseName(activePath))) {
      activeText = editor.document.getText();
    }
  } else {
    startDir = workspaceRoot;
  }
  if (!startDir) {
    await speak(formatPulumiNoWorkspace(language));
    return undefined;
  }
  const projectDir = await findProjectDir(startDir, workspaceRoot);
  if (!projectDir) {
    await speak(formatNoPulumiProject(folderLabel(startDir), language));
    return undefined;
  }
  const label = folderLabel(projectDir);
  const dirUri = vscode.Uri.file(projectDir);

  // The open Pulumi.yaml / stack file reads from the editor,
  // so unsaved changes count; everything else from disk.
  async function readProjectFile(name: string): Promise<ReadResult> {
    if (activeText !== undefined && activePath === `${projectDir}/${name}`) {
      return Buffer.byteLength(activeText, 'utf8') > PULUMI_MAX_BYTES
        ? { status: 'too-large' }
        : { status: 'ok', text: activeText };
    }
    return readCapped(vscode.Uri.joinPath(dirUri, name));
  }

  const data: PulumiProjectData = { stacks: [], stacksOverCap: 0 };

  const projectFile = await readProjectFile('Pulumi.yaml');
  if (projectFile.status === 'too-large') {
    data.projectProblem = 'too-large';
  } else if (projectFile.status === 'ok') {
    data.project = parsePulumiProject(projectFile.text);
    if (!data.project) {
      data.projectProblem = 'malformed';
    }
  } else {
    data.projectProblem = 'malformed';
  }

  let stackNames: string[] = [];
  try {
    const entries = await vscode.workspace.fs.readDirectory(dirUri);
    stackNames = entries
      .filter(([, type]) => !(type & vscode.FileType.Directory))
      .map(([name]) => name)
      .filter((name) => pulumiStackNameFromFileName(name) !== undefined)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    stackNames =
      activePath && activePath.startsWith(projectDir + '/')
        ? [baseName(activePath)].filter(
            (name) => pulumiStackNameFromFileName(name) !== undefined,
          )
        : [];
  }
  data.stacksOverCap = Math.max(
    0,
    stackNames.length - PULUMI_STACK_READ_CAP,
  );
  for (const name of stackNames.slice(0, PULUMI_STACK_READ_CAP)) {
    const stackName = pulumiStackNameFromFileName(name) ?? name;
    const file = await readProjectFile(name);
    if (file.status === 'too-large') {
      const stack: PulumiStack = {
        name: stackName,
        fileName: name,
        configKeys: [],
        secretKeys: [],
        problem: 'too-large',
      };
      data.stacks.push(stack);
      continue;
    }
    if (file.status !== 'ok') {
      continue;
    }
    const stack = parsePulumiStack(file.text, name);
    data.stacks.push(
      stack ?? {
        name: stackName,
        fileName: name,
        configKeys: [],
        secretKeys: [],
        problem: 'malformed' as const,
      },
    );
  }

  return { label, data };
}

export async function explainPulumiProject(
  speak: SpeakFn,
  language: PulumiLanguage = 'en',
): Promise<void> {
  const loaded = await loadProject(speak, language);
  if (loaded) {
    await speak(
      formatExplainPulumiProject(loaded.data, loaded.label, language),
    );
  }
}

export async function listPulumiStacks(
  speak: SpeakFn,
  language: PulumiLanguage = 'en',
): Promise<void> {
  const loaded = await loadProject(speak, language);
  if (loaded) {
    await speak(
      formatListPulumiStacks(loaded.data, loaded.label, language),
    );
  }
}

export async function readPulumiConfig(
  speak: SpeakFn,
  language: PulumiLanguage = 'en',
): Promise<void> {
  const loaded = await loadProject(speak, language);
  if (loaded) {
    await speak(formatPulumiConfig(loaded.data, loaded.label, language));
  }
}
