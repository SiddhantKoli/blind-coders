/**
 * dbt project reader — VS Code wiring for dbtPure.ts.
 *
 * "Explain this dbt project" reads the active file itself when
 * it is a dbt_project.yml (or .yaml); otherwise it looks for
 * one beside the active file, walking up to the workspace
 * root, so a project in a subfolder answers about its own
 * project file first. The models directory (the configured
 * model-paths) is scanned for .sql model names, capped, and a
 * literal config(materialized='…') is looked at per model —
 * the SQL beyond that config segment is never parsed or
 * spoken. Seed, snapshot, test and analysis directories are
 * counted by file name only. A packages.yml beside the project
 * file is read for package names and versions, git and tarball
 * entries by host only.
 *
 * The profile credentials file is NEVER opened, statted or
 * listed here: only the profile name from dbt_project.yml is
 * spoken, and where its credentials live is named, not read.
 * Read-only and offline: dbt is never run, no warehouse is
 * connected to, and Jinja is never evaluated. Asked in Hindi,
 * answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  DBT_MAX_BYTES,
  DBT_SCAN_CAP,
  dbtModelMaterialization,
  formatDbtExplain,
  formatDbtModels,
  formatDbtNoFile,
  formatDbtPackages,
  formatDbtTooLarge,
  isDbtProjectName,
  parseDbtProject,
} from './dbtPure';
import type {
  DbtContext,
  DbtDirectoryCount,
  DbtLanguage,
  DbtModel,
  DbtProjectInfo,
} from './dbtPure';

const PROJECT_NAMES = ['dbt_project.yml', 'dbt_project.yaml'];
const PACKAGES_NAMES = ['packages.yml', 'packages.yaml'];
const COUNT_CAP = 500;
const MAX_DEPTH = 8;
const SKIP_DIRS = new Set([
  'target',
  'dbt_packages',
  'node_modules',
  '.git',
  '__pycache__',
]);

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

/** Path of a found file's folder relative to the project root. */
function relativeFolder(projectDir: string, filePath: string): string {
  const folder = parentPath(filePath);
  if (folder === projectDir) {
    return '.';
  }
  const prefix = projectDir.endsWith('/')
    ? projectDir
    : `${projectDir}/`;
  return folder.startsWith(prefix)
    ? folder.slice(prefix.length)
    : baseName(folder);
}

async function readCandidate(
  uri: vscode.Uri,
  language: DbtLanguage,
): Promise<Load | undefined> {
  const fileName = baseName(uri.fsPath);
  let size: number;
  try {
    // Stat first: a missing file falls through to the next
    // name or directory, never reads as an empty project.
    size = (await vscode.workspace.fs.stat(uri)).size;
  } catch {
    return undefined;
  }
  if (size > DBT_MAX_BYTES) {
    return { ok: false, spoken: formatDbtTooLarge(fileName, language) };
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

async function loadDbt(language: DbtLanguage): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const openName = activePath ? baseName(activePath) : undefined;
  if (editor && openName && isDbtProjectName(openName)) {
    // The open project file itself, unsaved edits included.
    const text = editor.document.getText();
    if (text.length > DBT_MAX_BYTES) {
      return {
        ok: false,
        spoken: formatDbtTooLarge(openName, language),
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
    for (const name of PROJECT_NAMES) {
      const loaded = await readCandidate(
        vscode.Uri.file(`${dir}/${name}`),
        language,
      );
      if (!loaded) {
        continue;
      }
      if (!loaded.ok) {
        // Too large: named honestly, never skipped past for a
        // different project file further up.
        return loaded;
      }
      return { ...loaded, root: containingRoot(dir) };
    }
  }
  return { ok: false, spoken: formatDbtNoFile(openName, language) };
}

interface ScanResult {
  /** Matching file paths, capped at the scan cap. */
  files: string[];
  /** At least one matching file exists past the cap. */
  truncated: boolean;
  /** No such directory could be listed at all. */
  missing: boolean;
}

/**
 * Recursively list files with the given extensions under one
 * directory, names only, capped and depth-limited. Hidden and
 * build-output folders are skipped.
 */
async function scanDirectory(
  dirPath: string,
  extensions: string[],
  cap: number,
): Promise<ScanResult> {
  const files: string[] = [];
  let truncated = false;
  let listed = false;
  const stack: { path: string; depth: number }[] = [
    { path: dirPath, depth: 0 },
  ];
  while (stack.length > 0) {
    const current = stack.pop() as { path: string; depth: number };
    let entries: [string, vscode.FileType][];
    try {
      entries = await vscode.workspace.fs.readDirectory(
        vscode.Uri.file(current.path),
      );
      listed = true;
    } catch {
      continue;
    }
    entries.sort((a, b) => a[0].localeCompare(b[0]));
    for (const [name, type] of entries) {
      if (type === vscode.FileType.Directory) {
        if (
          current.depth < MAX_DEPTH &&
          !name.startsWith('.') &&
          !SKIP_DIRS.has(name)
        ) {
          stack.push({
            path: `${current.path}/${name}`,
            depth: current.depth + 1,
          });
        }
        continue;
      }
      const lower = name.toLowerCase();
      if (!extensions.some((ext) => lower.endsWith(ext))) {
        continue;
      }
      if (files.length >= cap) {
        truncated = true;
        continue;
      }
      files.push(`${current.path}/${name}`);
    }
  }
  return { files, truncated, missing: !listed };
}

/**
 * Resolve one configured path against the project folder.
 * Absolute paths and paths escaping the workspace (or, with no
 * workspace root, the project folder) are named not scanned.
 */
function resolveConfigured(
  loaded: { dir: string; root?: string },
  configured: string,
  context: DbtContext,
): string | undefined {
  if (
    configured.startsWith('/') ||
    configured.startsWith('\\') ||
    /^[a-zA-Z]:[\\/]/.test(configured) ||
    /\{\{|\{%/.test(configured)
  ) {
    context.unscannedPaths = [
      ...(context.unscannedPaths ?? []),
      configured,
    ];
    return undefined;
  }
  const resolved = resolvePath(loaded.dir, configured);
  const boundary = loaded.root ?? loaded.dir;
  if (!isInside(resolved, boundary)) {
    context.unscannedPaths = [
      ...(context.unscannedPaths ?? []),
      configured,
    ];
    return undefined;
  }
  return resolved;
}

/** Model names under the configured model-paths, capped. */
async function scanModels(
  loaded: { dir: string; root?: string },
  info: DbtProjectInfo,
  context: DbtContext,
  withMaterialization: boolean,
): Promise<void> {
  const models: DbtModel[] = [];
  let truncated = false;
  for (const configured of info.modelPaths.slice(0, 5)) {
    const dirPath = resolveConfigured(loaded, configured, context);
    if (!dirPath) {
      continue;
    }
    const scan = await scanDirectory(
      dirPath,
      ['.sql'],
      DBT_SCAN_CAP - models.length,
    );
    truncated = truncated || scan.truncated;
    for (const filePath of scan.files) {
      const model: DbtModel = {
        name: baseName(filePath).replace(/\.sql$/i, ''),
        folder: relativeFolder(loaded.dir, filePath),
      };
      if (withMaterialization) {
        model.materialized = await modelMaterialization(filePath);
      }
      models.push(model);
    }
    if (models.length >= DBT_SCAN_CAP) {
      break;
    }
  }
  models.sort(
    (a, b) =>
      a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name),
  );
  context.models = models;
  context.modelsTotal = models.length;
  context.modelsTruncated = truncated;
}

/**
 * A model's literal config materialization, when the file is
 * small enough to look at. Only the config segment is
 * inspected by the pure extractor; the SQL itself is never
 * parsed or spoken.
 */
async function modelMaterialization(
  filePath: string,
): Promise<string | undefined> {
  const uri = vscode.Uri.file(filePath);
  try {
    const size = (await vscode.workspace.fs.stat(uri)).size;
    if (size > DBT_MAX_BYTES) {
      return undefined;
    }
    const bytes = await vscode.workspace.fs.readFile(uri);
    return dbtModelMaterialization(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
}

/** Seed/snapshot/test/analysis file counts, by directory. */
async function countDirectories(
  loaded: { dir: string; root?: string },
  info: DbtProjectInfo,
  context: DbtContext,
): Promise<void> {
  const kinds: {
    kind: DbtDirectoryCount['kind'];
    paths: string[];
    extensions: string[];
  }[] = [
    { kind: 'seeds', paths: info.seedPaths, extensions: ['.csv'] },
    {
      kind: 'snapshots',
      paths: info.snapshotPaths,
      extensions: ['.sql'],
    },
    {
      kind: 'tests',
      paths: info.testPaths,
      extensions: ['.sql', '.yml', '.yaml'],
    },
    {
      kind: 'analyses',
      paths: info.analysisPaths,
      extensions: ['.sql'],
    },
  ];
  const counts: DbtDirectoryCount[] = [];
  for (const { kind, paths, extensions } of kinds) {
    let count = 0;
    let found = false;
    let truncated = false;
    for (const configured of paths.slice(0, 3)) {
      const dirPath = resolveConfigured(loaded, configured, context);
      if (!dirPath) {
        continue;
      }
      const scan = await scanDirectory(
        dirPath,
        extensions,
        COUNT_CAP - count,
      );
      if (!scan.missing) {
        found = true;
      }
      count += scan.files.length;
      truncated = truncated || scan.truncated;
    }
    counts.push({
      kind,
      paths,
      count: found ? count : undefined,
      truncated: truncated || undefined,
    });
  }
  context.counts = counts;
}

/** packages.yml beside the project file, names and versions. */
async function loadPackages(
  loaded: { dir: string },
  context: DbtContext,
): Promise<void> {
  for (const name of PACKAGES_NAMES) {
    const uri = vscode.Uri.file(`${loaded.dir}/${name}`);
    let size: number;
    try {
      size = (await vscode.workspace.fs.stat(uri)).size;
    } catch {
      continue;
    }
    context.packagesName = name;
    if (size > DBT_MAX_BYTES) {
      context.packagesTooLarge = true;
      return;
    }
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      context.packagesText = new TextDecoder().decode(bytes);
    } catch {
      context.packagesMissing = true;
    }
    return;
  }
  context.packagesMissing = true;
}

async function gather(
  loaded: { dir: string; root?: string; text: string },
  intent: 'explain' | 'models' | 'packages',
): Promise<DbtContext> {
  const context: DbtContext = {};
  const parsed = parseDbtProject(loaded.text);
  if (!parsed.ok) {
    // Malformed project file: the format functions name it
    // unreadable; nothing beside it is scanned.
    return context;
  }
  if (intent === 'explain') {
    await scanModels(loaded, parsed.info, context, false);
    await countDirectories(loaded, parsed.info, context);
  } else if (intent === 'models') {
    await scanModels(loaded, parsed.info, context, true);
  } else {
    await loadPackages(loaded, context);
  }
  return context;
}

export async function explainDbtProject(
  speak: SpeakFn,
  language: DbtLanguage = 'en',
): Promise<void> {
  const loaded = await loadDbt(language);
  await speak(
    loaded.ok
      ? formatDbtExplain(
          loaded.text,
          language,
          loaded.fileName,
          await gather(loaded, 'explain'),
        )
      : loaded.spoken,
  );
}

export async function listDbtModels(
  speak: SpeakFn,
  language: DbtLanguage = 'en',
): Promise<void> {
  const loaded = await loadDbt(language);
  await speak(
    loaded.ok
      ? formatDbtModels(
          loaded.text,
          language,
          loaded.fileName,
          await gather(loaded, 'models'),
        )
      : loaded.spoken,
  );
}

export async function listDbtPackages(
  speak: SpeakFn,
  language: DbtLanguage = 'en',
): Promise<void> {
  const loaded = await loadDbt(language);
  await speak(
    loaded.ok
      ? formatDbtPackages(
          loaded.text,
          language,
          loaded.fileName,
          await gather(loaded, 'packages'),
        )
      : loaded.spoken,
  );
}
