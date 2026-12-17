/**
 * Helm chart reader — VS Code wiring for helmPure.ts.
 *
 * Discovery: Chart.yaml beside the open file, walking up
 * folder by folder to the workspace root (the open file
 * itself counts when it is Chart.yaml or values.yaml; its
 * editor text is used so unsaved changes count). With no
 * file open, the workspace root is checked. Chart.yaml,
 * values.yaml and Chart.lock are read with a 1 MB cap each,
 * refused honestly by name when over it, and the templates/
 * folder is listed recursively (names, plus literal `kind:`
 * lines where cheaply detectable). Read-only and offline:
 * helm is never run, templates are never rendered, and no
 * cluster or chart repository is contacted.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  HELM_MAX_BYTES,
  HELM_TEMPLATE_LIST_CAP,
  classifyHelmTemplates,
  formatExplainHelmChart,
  formatHelmNoWorkspace,
  formatHelmTemplates,
  formatHelmValues,
  formatNoHelmChart,
  parseHelmChart,
  parseHelmLock,
  parseHelmValues,
} from './helmPure';
import type { HelmChartData, HelmLanguage } from './helmPure';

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
    if (stat.size > HELM_MAX_BYTES) {
      return { status: 'too-large' };
    }
  } catch {
    return { status: 'missing' };
  }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    if (bytes.byteLength > HELM_MAX_BYTES) {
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
 * Find the chart folder: Chart.yaml beside the open file,
 * walking up to the workspace root (or, outside a workspace,
 * up to 20 folders). Undefined when there is nowhere to look
 * or no Chart.yaml on the way up.
 */
async function findChartDir(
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
    if (await exists(vscode.Uri.joinPath(vscode.Uri.file(dir), 'Chart.yaml'))) {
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

/** Template file names under templates/, relative, depth-capped. */
async function listTemplateNames(
  templatesUri: vscode.Uri,
): Promise<{ names: string[]; overCap: number } | undefined> {
  const names: string[] = [];
  let overCap = 0;
  async function walk(uri: vscode.Uri, prefix: string, depth: number) {
    const entries = await vscode.workspace.fs.readDirectory(uri);
    for (const [name, type] of entries) {
      const relative = prefix ? `${prefix}/${name}` : name;
      if (type & vscode.FileType.Directory) {
        if (depth < 3) {
          try {
            await walk(vscode.Uri.joinPath(uri, name), relative, depth + 1);
          } catch {
            // An unreadable subfolder is skipped, not invented.
          }
        }
      } else if (names.length < HELM_TEMPLATE_LIST_CAP) {
        names.push(relative);
      } else {
        overCap++;
      }
    }
  }
  try {
    await walk(templatesUri, '', 0);
  } catch {
    return undefined;
  }
  return { names, overCap };
}

interface Loaded {
  label: string;
  data: HelmChartData;
}

async function loadChart(
  speak: SpeakFn,
  language: HelmLanguage,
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
    await speak(formatHelmNoWorkspace(language));
    return undefined;
  }
  const chartDir = await findChartDir(startDir, workspaceRoot);
  if (!chartDir) {
    await speak(formatNoHelmChart(folderLabel(startDir), language));
    return undefined;
  }
  const label = folderLabel(chartDir);
  const dirUri = vscode.Uri.file(chartDir);

  // The open Chart.yaml / values.yaml reads from the editor,
  // so unsaved changes count; everything else from disk.
  async function readChartFile(name: string): Promise<ReadResult> {
    if (
      activeText !== undefined &&
      activePath === `${chartDir}/${name}`
    ) {
      return Buffer.byteLength(activeText, 'utf8') > HELM_MAX_BYTES
        ? { status: 'too-large' }
        : { status: 'ok', text: activeText };
    }
    return readCapped(vscode.Uri.joinPath(dirUri, name));
  }

  const data: HelmChartData = {
    templates: [],
    templatesDir: false,
    templatesOverCap: 0,
  };

  const chartFile = await readChartFile('Chart.yaml');
  if (chartFile.status === 'too-large') {
    data.chartProblem = 'too-large';
  } else if (chartFile.status === 'ok') {
    data.chart = parseHelmChart(chartFile.text);
    if (!data.chart) {
      data.chartProblem = 'malformed';
    }
  } else {
    data.chartProblem = 'malformed';
  }

  const valuesFile = await readChartFile('values.yaml');
  if (valuesFile.status === 'missing') {
    // values.yml is the other spelling Helm accepts.
    const alt = await readCapped(vscode.Uri.joinPath(dirUri, 'values.yml'));
    if (alt.status === 'ok') {
      data.values = parseHelmValues(alt.text);
      if (!data.values) {
        data.valuesProblem = 'malformed';
      }
    } else if (alt.status === 'too-large') {
      data.valuesProblem = 'too-large';
    } else {
      data.valuesProblem = 'missing';
    }
  } else if (valuesFile.status === 'too-large') {
    data.valuesProblem = 'too-large';
  } else {
    data.values = parseHelmValues(valuesFile.text);
    if (!data.values) {
      data.valuesProblem = 'malformed';
    }
  }

  const lockFile = await readCapped(
    vscode.Uri.joinPath(dirUri, 'Chart.lock'),
  );
  if (lockFile.status === 'too-large') {
    data.lockProblem = 'too-large';
  } else if (lockFile.status === 'ok') {
    data.lockDependencies = parseHelmLock(lockFile.text);
    if (!data.lockDependencies) {
      data.lockProblem = 'malformed';
    }
  }

  const templatesUri = vscode.Uri.joinPath(dirUri, 'templates');
  const listing = await listTemplateNames(templatesUri);
  if (listing) {
    data.templatesDir = true;
    data.templatesOverCap = listing.overCap;
    // Sort by role first, then read text only for the files
    // whose literal kind lines could actually be spoken.
    const sorted = classifyHelmTemplates(
      listing.names.map((name) => ({ name })),
    );
    const entries: { name: string; text?: string; tooLarge?: boolean }[] =
      [];
    let reads = 0;
    for (const template of sorted) {
      if (
        reads < 40 &&
        template.role !== 'helpers' &&
        template.role !== 'notes'
      ) {
        reads++;
        const file = await readCapped(
          vscode.Uri.joinPath(templatesUri, ...template.name.split('/')),
        );
        if (file.status === 'ok') {
          entries.push({ name: template.name, text: file.text });
          continue;
        }
        if (file.status === 'too-large') {
          entries.push({ name: template.name, tooLarge: true });
          continue;
        }
      }
      entries.push({ name: template.name });
    }
    data.templates = classifyHelmTemplates(entries);
  }

  return { label, data };
}

export async function explainHelmChart(
  speak: SpeakFn,
  language: HelmLanguage = 'en',
): Promise<void> {
  const loaded = await loadChart(speak, language);
  if (loaded) {
    await speak(
      formatExplainHelmChart(loaded.data, loaded.label, language),
    );
  }
}

export async function helmChartValues(
  speak: SpeakFn,
  language: HelmLanguage = 'en',
): Promise<void> {
  const loaded = await loadChart(speak, language);
  if (loaded) {
    await speak(formatHelmValues(loaded.data, loaded.label, language));
  }
}

export async function listHelmTemplates(
  speak: SpeakFn,
  language: HelmLanguage = 'en',
): Promise<void> {
  const loaded = await loadChart(speak, language);
  if (loaded) {
    await speak(
      formatHelmTemplates(loaded.data, loaded.label, language),
    );
  }
}
