/**
 * Dagger module reader — VS Code wiring for daggerPure.ts.
 *
 * Discovery: dagger.json beside the open file, walking up
 * folder by folder to the workspace root (the open file
 * itself counts when it is dagger.json; its editor text is
 * used so unsaved changes count). With no file open, the
 * workspace root is checked. The file is read with a 1 MB
 * cap, refused honestly by name when over it. The module
 * source folder (the "source" setting, or the module root)
 * is then scanned statically for function definitions —
 * capped in depth, files and names, each file under the
 * same 1 MB cap, folders like node_modules skipped, and
 * never outside the workspace. Only file names and function
 * names are kept; code is never evaluated or run.
 * Read-only and offline: dagger is never run, no engine is
 * started, and no dependency is fetched.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  DAGGER_FILE_NAME,
  DAGGER_MAX_BYTES,
  DAGGER_SOURCE_EXTENSIONS,
  formatDaggerDependencies,
  formatDaggerFunctions,
  formatDaggerNoWorkspace,
  formatExplainDaggerModule,
  formatNoDaggerModule,
  parseDaggerModule,
  scanDaggerFunctions,
} from './daggerPure';
import type {
  DaggerFileData,
  DaggerFunction,
  DaggerLanguage,
  DaggerModule,
} from './daggerPure';

const SCAN_MAX_DEPTH = 4;
const SCAN_MAX_FILES = 50;
const SCAN_MAX_FUNCTIONS = 100;
const SKIPPED_FOLDERS = new Set([
  'node_modules',
  '.git',
  'vendor',
  '__pycache__',
  '.venv',
  'venv',
  'dist',
  'out',
]);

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

/** Resolve "." and ".." segments without touching the disk. */
function normalizePath(path: string): string {
  const flat = path.replace(/\\/g, '/');
  const absolute = flat.startsWith('/');
  const parts: string[] = [];
  for (const segment of flat.split('/')) {
    if (!segment || segment === '.') {
      continue;
    }
    if (segment === '..') {
      parts.pop();
      continue;
    }
    parts.push(segment);
  }
  return (absolute ? '/' : '') + parts.join('/');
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
    if (stat.size > DAGGER_MAX_BYTES) {
      return { status: 'too-large' };
    }
  } catch {
    return { status: 'missing' };
  }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    if (bytes.byteLength > DAGGER_MAX_BYTES) {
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
 * Find dagger.json: beside the open file, walking up to the
 * workspace root (or, outside a workspace, up to 20
 * folders). Undefined when there is nowhere to look or no
 * dagger.json on the way up.
 */
async function findDaggerFile(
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
    if (
      await exists(vscode.Uri.joinPath(vscode.Uri.file(dir), DAGGER_FILE_NAME))
    ) {
      return `${dir}/${DAGGER_FILE_NAME}`;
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

interface ScanResult {
  functions: DaggerFunction[];
  capped: boolean;
}

/**
 * Scan the module source folder statically for function
 * definitions: capped depth, files and names; only known
 * source extensions are opened, each under the 1 MB cap;
 * dependency/build folders are skipped. File names are
 * spoken relative to the source folder. Undefined when the
 * folder cannot be listed at all.
 */
async function scanSourceFolder(
  sourceDir: string,
): Promise<ScanResult | undefined> {
  const functions: DaggerFunction[] = [];
  let filesOpened = 0;
  let capped = false;

  async function walk(dir: string, depth: number): Promise<boolean> {
    let entries: [string, vscode.FileType][];
    try {
      entries = await vscode.workspace.fs.readDirectory(
        vscode.Uri.file(dir),
      );
    } catch {
      return false;
    }
    const sorted = [...entries].sort(([a], [b]) => a.localeCompare(b));
    for (const [name, type] of sorted) {
      if (capped) {
        return true;
      }
      const child = `${dir}/${name}`;
      if (type & vscode.FileType.Directory) {
        if (depth < SCAN_MAX_DEPTH && !SKIPPED_FOLDERS.has(name)) {
          await walk(child, depth + 1);
        }
        continue;
      }
      const lower = name.toLowerCase();
      if (
        !DAGGER_SOURCE_EXTENSIONS.some((extension) =>
          lower.endsWith(extension),
        )
      ) {
        continue;
      }
      if (filesOpened >= SCAN_MAX_FILES) {
        capped = true;
        return true;
      }
      filesOpened++;
      const file = await readCapped(vscode.Uri.file(child));
      if (file.status !== 'ok') {
        continue;
      }
      const relative = child.slice(sourceDir.length + 1);
      for (const fnName of scanDaggerFunctions(name, file.text)) {
        if (functions.length >= SCAN_MAX_FUNCTIONS) {
          capped = true;
          return true;
        }
        functions.push({ name: fnName, file: relative });
      }
    }
    return true;
  }

  const listed = await walk(sourceDir, 0);
  return listed ? { functions, capped } : undefined;
}

interface Loaded {
  label: string;
  data: DaggerFileData;
}

async function loadDaggerModule(
  speak: SpeakFn,
  language: DaggerLanguage,
  scan: boolean,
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
    await speak(formatDaggerNoWorkspace(language));
    return undefined;
  }
  // The open file itself counts when it is dagger.json,
  // even before it exists on disk; its editor text is used
  // so unsaved changes count.
  const activeIsDagger =
    activePath !== undefined && baseName(activePath) === DAGGER_FILE_NAME;
  const filePath = activeIsDagger
    ? activePath
    : await findDaggerFile(startDir, workspaceRoot);
  if (!filePath) {
    await speak(formatNoDaggerModule(folderLabel(startDir), language));
    return undefined;
  }
  const label = pathLabel(filePath);
  const file: ReadResult =
    activeText !== undefined && activePath === filePath
      ? Buffer.byteLength(activeText, 'utf8') > DAGGER_MAX_BYTES
        ? { status: 'too-large' }
        : { status: 'ok', text: activeText }
      : await readCapped(vscode.Uri.file(filePath));
  if (file.status === 'too-large') {
    return { label, data: { problem: 'too-large' } };
  }
  if (file.status !== 'ok') {
    return { label, data: { problem: 'malformed' } };
  }
  const module: DaggerModule | undefined = parseDaggerModule(file.text);
  if (!module) {
    return { label, data: { problem: 'malformed' } };
  }
  if (!scan) {
    return { label, data: { module } };
  }
  // The source folder is scanned only inside the workspace:
  // a source pointing outside it is named, never opened.
  const moduleDir = dirName(filePath);
  const sourceDir = normalizePath(
    module.source && !module.source.startsWith('/')
      ? `${moduleDir}/${module.source}`
      : (module.source ?? moduleDir),
  );
  const root = workspaceRoot
    ?.replace(/\\/g, '/')
    .replace(/\/$/, '');
  const insideWorkspace =
    root === undefined ||
    sourceDir === root ||
    sourceDir.startsWith(root + '/');
  const scanned = insideWorkspace
    ? await scanSourceFolder(sourceDir)
    : undefined;
  if (!scanned) {
    return { label, data: { module, sourceNotScanned: true } };
  }
  return {
    label,
    data: {
      module,
      functions: scanned.functions,
      functionsCapped: scanned.capped,
    },
  };
}

export async function explainDaggerModule(
  speak: SpeakFn,
  language: DaggerLanguage = 'en',
): Promise<void> {
  const loaded = await loadDaggerModule(speak, language, true);
  if (loaded) {
    await speak(
      formatExplainDaggerModule(loaded.data, loaded.label, language),
    );
  }
}

export async function listDaggerFunctions(
  speak: SpeakFn,
  language: DaggerLanguage = 'en',
): Promise<void> {
  const loaded = await loadDaggerModule(speak, language, true);
  if (loaded) {
    await speak(
      formatDaggerFunctions(loaded.data, loaded.label, language),
    );
  }
}

export async function daggerModuleDependencies(
  speak: SpeakFn,
  language: DaggerLanguage = 'en',
): Promise<void> {
  const loaded = await loadDaggerModule(speak, language, false);
  if (loaded) {
    await speak(
      formatDaggerDependencies(loaded.data, loaded.label, language),
    );
  }
}
