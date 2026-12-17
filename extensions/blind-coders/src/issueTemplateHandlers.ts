/**
 * GitHub issue / pull request template reader — VS Code wiring
 * for issueTemplatePure.ts.
 *
 * Discovery walks up from beside the active file to the
 * workspace root; the nearest folder that has templates wins,
 * so a nested repository's templates are the ones spoken. In
 * that folder GitHub's locations are read: the
 * `.github/ISSUE_TEMPLATE/` directory (YAML issue forms,
 * markdown templates and `config.yml`), legacy single
 * `ISSUE_TEMPLATE.md` files, and for pull requests the
 * `PULL_REQUEST_TEMPLATE` single files and folder. A file
 * over 1 MB is refused honestly by name while the other
 * templates still list. Read-only and offline: nothing is
 * edited, fetched, or submitted.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatIssueTemplateAmbiguous,
  formatIssueTemplateAsk,
  formatIssueTemplateList,
  formatIssueTemplateNoWorkspace,
  formatIssueTemplateNotFound,
  formatNoIssueTemplates,
  formatNoPullRequestTemplate,
  formatPullRequestTemplateAsk,
  issueTemplateDir,
  legacyIssueTemplateFiles,
  matchIssueTemplates,
  parseIssueForm,
  parseIssueTemplateConfig,
  parseMarkdownIssueTemplate,
  parsePullRequestTemplate,
  pullRequestTemplateDir,
  pullRequestTemplateFiles,
  templateAncestorDirs,
  templateFileName,
} from './issueTemplatePure';
import type {
  IssueTemplate,
  IssueTemplateConfig,
  IssueTemplateLanguage,
  IssueTemplateSet,
  PullRequestTemplate,
  PullRequestTemplateSet,
} from './issueTemplatePure';

const MAX_TEMPLATE_BYTES = 1024 * 1024;
/** Templates read per folder; the rest are counted, not read. */
const MAX_TEMPLATES_READ = 20;

function workspaceFolder(): vscode.WorkspaceFolder | undefined {
  return vscode.workspace.workspaceFolders?.[0];
}

function relativeTo(folder: vscode.WorkspaceFolder, fsPath: string): string {
  const root = folder.uri.fsPath.replace(/\\/g, '/').replace(/\/$/, '');
  const path = fsPath.replace(/\\/g, '/');
  return path.startsWith(root + '/') ? path.slice(root.length + 1) : path;
}

function activeRelative(
  folder: vscode.WorkspaceFolder,
): string | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.uri.scheme !== 'file') {
    return undefined;
  }
  const rel = relativeTo(folder, editor.document.uri.fsPath);
  if (rel.startsWith('/') || rel.startsWith('..')) {
    return undefined;
  }
  return rel;
}

function uriFor(
  folder: vscode.WorkspaceFolder,
  relativePath: string,
): vscode.Uri {
  return vscode.Uri.joinPath(folder.uri, ...relativePath.split('/'));
}

type ReadResult =
  | { text: string }
  | { tooLarge: true }
  | { missing: true };

async function readTemplateFile(
  folder: vscode.WorkspaceFolder,
  relativePath: string,
): Promise<ReadResult> {
  const uri = uriFor(folder, relativePath);
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    if ((stat.type & vscode.FileType.File) === 0) {
      return { missing: true };
    }
    if (stat.size > MAX_TEMPLATE_BYTES) {
      return { tooLarge: true };
    }
    const bytes = await vscode.workspace.fs.readFile(uri);
    if (bytes.byteLength > MAX_TEMPLATE_BYTES) {
      return { tooLarge: true };
    }
    return { text: Buffer.from(bytes).toString('utf8') };
  } catch {
    return { missing: true };
  }
}

/** File names directly inside a folder, sorted; [] when absent. */
async function listFolder(
  folder: vscode.WorkspaceFolder,
  relativeDir: string,
): Promise<string[]> {
  try {
    const entries = await vscode.workspace.fs.readDirectory(
      uriFor(folder, relativeDir),
    );
    return entries
      .filter(([, type]) => (type & vscode.FileType.File) !== 0)
      .map(([name]) => name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

function tooLargeIssueTemplate(source: string): IssueTemplate {
  return {
    source,
    kind: source.toLowerCase().endsWith('.md') ? 'markdown' : 'form',
    name: templateFileName(source),
    labels: [],
    fields: [],
    headings: [],
    checklist: [],
    unreadable: 'too-large',
    unreadableValues: [],
  };
}

/**
 * Issue templates of one repo root, or undefined when the
 * folder has neither templates nor a config.yml (the walk
 * then continues upward).
 */
async function loadIssueTemplatesAt(
  folder: vscode.WorkspaceFolder,
  dir: string,
): Promise<IssueTemplateSet | undefined> {
  const templates: IssueTemplate[] = [];
  let config: IssueTemplateConfig | undefined;
  let truncated = 0;

  const templateDir = issueTemplateDir(dir);
  for (const name of await listFolder(folder, templateDir)) {
    const source = `${templateDir}/${name}`;
    const lower = name.toLowerCase();
    if (lower === 'config.yml' || lower === 'config.yaml') {
      const read = await readTemplateFile(folder, source);
      if ('text' in read) {
        config = parseIssueTemplateConfig(source, read.text);
      } else if ('tooLarge' in read) {
        config = {
          source,
          contactLinks: [],
          unreadable: 'too-large',
          unreadableValues: [],
        };
      }
      continue;
    }
    const isForm = lower.endsWith('.yml') || lower.endsWith('.yaml');
    const isMarkdown = lower.endsWith('.md') || lower.endsWith('.markdown');
    if (!isForm && !isMarkdown) {
      continue;
    }
    if (templates.length >= MAX_TEMPLATES_READ) {
      truncated += 1;
      continue;
    }
    const read = await readTemplateFile(folder, source);
    if ('tooLarge' in read) {
      templates.push(tooLargeIssueTemplate(source));
    } else if ('text' in read) {
      templates.push(
        isForm
          ? parseIssueForm(source, read.text)
          : parseMarkdownIssueTemplate(source, read.text),
      );
    }
  }

  // Legacy single files. Spellings that differ only by case
  // are one file on a case-insensitive disk, so only the
  // first spelling that exists is read per location.
  const seenLocations = new Set<string>();
  for (const candidate of legacyIssueTemplateFiles(dir)) {
    const location = candidate.toLowerCase();
    if (seenLocations.has(location)) {
      continue;
    }
    if (templates.length >= MAX_TEMPLATES_READ) {
      const read = await readTemplateFile(folder, candidate);
      if (!('missing' in read)) {
        truncated += 1;
        seenLocations.add(location);
      }
      continue;
    }
    const read = await readTemplateFile(folder, candidate);
    if ('missing' in read) {
      continue;
    }
    seenLocations.add(location);
    templates.push(
      'tooLarge' in read
        ? tooLargeIssueTemplate(candidate)
        : parseMarkdownIssueTemplate(candidate, read.text),
    );
  }

  if (templates.length === 0 && !config && truncated === 0) {
    return undefined;
  }
  return { templates, config, truncated };
}

async function loadIssueTemplates(
  folder: vscode.WorkspaceFolder,
): Promise<IssueTemplateSet | undefined> {
  for (const dir of templateAncestorDirs(activeRelative(folder))) {
    const set = await loadIssueTemplatesAt(folder, dir);
    if (set) {
      return set;
    }
  }
  return undefined;
}

/** Pull request templates of one repo root, or undefined. */
async function loadPullRequestTemplatesAt(
  folder: vscode.WorkspaceFolder,
  dir: string,
): Promise<PullRequestTemplateSet | undefined> {
  const templates: PullRequestTemplate[] = [];
  let truncated = 0;

  const add = async (source: string): Promise<boolean> => {
    const read = await readTemplateFile(folder, source);
    if ('missing' in read) {
      return false;
    }
    if (templates.length >= MAX_TEMPLATES_READ) {
      truncated += 1;
      return true;
    }
    if ('tooLarge' in read) {
      templates.push({
        source,
        name: templateFileName(source),
        headings: [],
        checklist: [],
        unreadable: 'too-large',
      });
    } else {
      templates.push(parsePullRequestTemplate(source, read.text));
    }
    return true;
  };

  const templateDir = pullRequestTemplateDir(dir);
  for (const name of await listFolder(folder, templateDir)) {
    const lower = name.toLowerCase();
    if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
      await add(`${templateDir}/${name}`);
    }
  }
  const seenLocations = new Set<string>();
  for (const candidate of pullRequestTemplateFiles(dir)) {
    const location = candidate.toLowerCase();
    if (seenLocations.has(location)) {
      continue;
    }
    if (await add(candidate)) {
      seenLocations.add(location);
    }
  }

  if (templates.length === 0 && truncated === 0) {
    return undefined;
  }
  return { templates, truncated };
}

async function loadPullRequestTemplates(
  folder: vscode.WorkspaceFolder,
): Promise<PullRequestTemplateSet | undefined> {
  for (const dir of templateAncestorDirs(activeRelative(folder))) {
    const set = await loadPullRequestTemplatesAt(folder, dir);
    if (set) {
      return set;
    }
  }
  return undefined;
}

export async function listIssueTemplates(
  speak: SpeakFn,
  language: IssueTemplateLanguage = 'en',
): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak(formatIssueTemplateNoWorkspace(language));
    return;
  }
  const set = await loadIssueTemplates(folder);
  if (!set) {
    await speak(formatNoIssueTemplates(language));
    return;
  }
  await speak(formatIssueTemplateList(set, language));
}

export async function readIssueTemplateAsk(
  speak: SpeakFn,
  name?: string,
  language: IssueTemplateLanguage = 'en',
): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak(formatIssueTemplateNoWorkspace(language));
    return;
  }
  const set = await loadIssueTemplates(folder);
  if (!set) {
    await speak(formatNoIssueTemplates(language));
    return;
  }
  if (!name?.trim()) {
    // The generic "what does the issue template ask": speak
    // the only template, or list them to pick from.
    const readable = set.templates.filter((t) => !t.unreadable);
    if (readable.length === 1 && set.templates.length === 1) {
      await speak(formatIssueTemplateAsk(readable[0], language));
    } else {
      await speak(formatIssueTemplateList(set, language));
    }
    return;
  }
  const matches = matchIssueTemplates(set.templates, name);
  if (matches.length === 0) {
    await speak(formatIssueTemplateNotFound(name, set, language));
    return;
  }
  if (matches.length > 1) {
    await speak(formatIssueTemplateAmbiguous(name, matches, language));
    return;
  }
  await speak(formatIssueTemplateAsk(matches[0], language));
}

export async function readPullRequestTemplateAsk(
  speak: SpeakFn,
  language: IssueTemplateLanguage = 'en',
): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak(formatIssueTemplateNoWorkspace(language));
    return;
  }
  const set = await loadPullRequestTemplates(folder);
  if (!set) {
    await speak(formatNoPullRequestTemplate(language));
    return;
  }
  await speak(formatPullRequestTemplateAsk(set, language));
}
