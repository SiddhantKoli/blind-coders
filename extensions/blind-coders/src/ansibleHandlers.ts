/**
 * Ansible playbook reader — VS Code wiring for ansiblePure.ts.
 *
 * "Explain this playbook" reads the active file when it looks
 * like a playbook (a YAML list with hosts: keys) or a role
 * tasks file; otherwise it looks for playbook.yml, site.yml or
 * main.yml beside the active file, walking up to the workspace
 * root, so a project in a subfolder answers about its own
 * playbook first. A roles/ directory and a requirements.yml
 * beside the playbook are read for role names. Local
 * include_tasks / import_tasks / import_playbook files are
 * read one level deep (capped, each at most one megabyte,
 * never outside the workspace); templated, absolute, missing,
 * oversized or vault includes are named, not followed.
 * Vault-encrypted files are named as encrypted from their
 * header and never read further. Read-only and offline:
 * ansible is never run and nothing is connected to. Asked in
 * Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  ANSIBLE_MAX_BYTES,
  ansibleLocalIncludes,
  formatAnsibleExplain,
  formatAnsibleNoFile,
  formatAnsibleRoles,
  formatAnsibleTasks,
  formatAnsibleTooLarge,
  formatAnsibleVault,
  isAnsibleRoleTasksPath,
  isAnsibleVault,
  looksLikeAnsiblePlaybook,
  looksLikeAnsibleTasks,
} from './ansiblePure';
import type {
  AnsibleContext,
  AnsibleIncludedDoc,
  AnsibleLanguage,
} from './ansiblePure';

const PLAYBOOK_NAMES = [
  'playbook.yml',
  'playbook.yaml',
  'site.yml',
  'site.yaml',
  'main.yml',
  'main.yaml',
];
const REQUIREMENTS_NAMES = ['requirements.yml', 'requirements.yaml'];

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

/**
 * Read one candidate file. A vault header short-circuits: the
 * file is named as encrypted and its body is never parsed.
 */
async function readCandidate(
  uri: vscode.Uri,
  language: AnsibleLanguage,
): Promise<Load | undefined> {
  const fileName = baseName(uri.fsPath);
  let size: number;
  try {
    // Stat first: a missing file falls through to the next
    // name or directory, never reads as an empty playbook.
    size = (await vscode.workspace.fs.stat(uri)).size;
  } catch {
    return undefined;
  }
  if (size > ANSIBLE_MAX_BYTES) {
    return { ok: false, spoken: formatAnsibleTooLarge(fileName, language) };
  }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    const text = new TextDecoder().decode(bytes);
    if (isAnsibleVault(text)) {
      return { ok: false, spoken: formatAnsibleVault(fileName, language) };
    }
    return {
      ok: true,
      fileName,
      dir: parentPath(uri.fsPath),
      text,
    };
  } catch {
    return undefined;
  }
}

async function loadAnsible(language: AnsibleLanguage): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const openName = activePath ? baseName(activePath) : undefined;
  if (editor && openName && /\.ya?ml$/i.test(openName)) {
    // The open file itself, unsaved edits included, when it is
    // vault-encrypted or looks like a playbook / tasks file.
    const text = editor.document.getText();
    if (isAnsibleVault(text)) {
      return { ok: false, spoken: formatAnsibleVault(openName, language) };
    }
    if (
      looksLikeAnsiblePlaybook(text) ||
      looksLikeAnsibleTasks(text) ||
      (activePath && isAnsibleRoleTasksPath(activePath))
    ) {
      if (text.length > ANSIBLE_MAX_BYTES) {
        return {
          ok: false,
          spoken: formatAnsibleTooLarge(openName, language),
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
    for (const name of PLAYBOOK_NAMES) {
      const loaded = await readCandidate(
        vscode.Uri.file(`${dir}/${name}`),
        language,
      );
      if (!loaded) {
        continue;
      }
      if (!loaded.ok) {
        // Too large or vault: named honestly, never skipped
        // past for a different playbook.
        return loaded;
      }
      // A main.yml that is not Ansible at all does not stop
      // the search; playbook.yml/site.yml are taken as meant.
      if (
        looksLikeAnsiblePlaybook(loaded.text) ||
        looksLikeAnsibleTasks(loaded.text) ||
        /^(?:playbook|site)\.ya?ml$/i.test(loaded.fileName)
      ) {
        return { ...loaded, root: containingRoot(dir) };
      }
    }
  }
  return { ok: false, spoken: formatAnsibleNoFile(openName, language) };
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

/** Local includes, one level deep, capped and size-checked. */
async function loadIncludes(loaded: {
  dir: string;
  root?: string;
  text: string;
}): Promise<AnsibleIncludedDoc[]> {
  const docs: AnsibleIncludedDoc[] = [];
  for (const entry of ansibleLocalIncludes(loaded.text)) {
    if (entry.templated) {
      docs.push({ name: entry.name, kind: entry.kind, problem: 'templated' });
      continue;
    }
    if (entry.name.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(entry.name)) {
      docs.push({ name: entry.name, kind: entry.kind, problem: 'outside' });
      continue;
    }
    const resolved = resolvePath(loaded.dir, entry.name);
    if (loaded.root && !isInside(resolved, loaded.root)) {
      docs.push({ name: entry.name, kind: entry.kind, problem: 'outside' });
      continue;
    }
    const uri = vscode.Uri.file(resolved);
    let size: number;
    try {
      size = (await vscode.workspace.fs.stat(uri)).size;
    } catch {
      docs.push({ name: entry.name, kind: entry.kind, problem: 'missing' });
      continue;
    }
    if (size > ANSIBLE_MAX_BYTES) {
      docs.push({ name: entry.name, kind: entry.kind, problem: 'tooLarge' });
      continue;
    }
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      const text = new TextDecoder().decode(bytes);
      if (isAnsibleVault(text)) {
        docs.push({ name: entry.name, kind: entry.kind, problem: 'vault' });
      } else {
        docs.push({ name: entry.name, kind: entry.kind, text });
      }
    } catch {
      docs.push({ name: entry.name, kind: entry.kind, problem: 'missing' });
    }
  }
  return docs;
}

/** requirements.yml and roles/ beside the playbook, names only. */
async function loadContext(loaded: {
  dir: string;
  root?: string;
  text: string;
}): Promise<AnsibleContext> {
  const context: AnsibleContext = {
    included: await loadIncludes(loaded),
  };
  for (const name of REQUIREMENTS_NAMES) {
    const uri = vscode.Uri.file(`${loaded.dir}/${name}`);
    let size: number;
    try {
      size = (await vscode.workspace.fs.stat(uri)).size;
    } catch {
      continue;
    }
    if (size > ANSIBLE_MAX_BYTES) {
      continue;
    }
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      const text = new TextDecoder().decode(bytes);
      context.requirementsName = name;
      if (isAnsibleVault(text)) {
        context.requirementsVault = true;
      } else {
        context.requirementsText = text;
      }
    } catch {
      // Unreadable requirements: roles still answer from the
      // playbook itself.
    }
    break;
  }
  try {
    const entries = await vscode.workspace.fs.readDirectory(
      vscode.Uri.file(`${loaded.dir}/roles`),
    );
    context.localRoles = entries
      .filter(([, type]) => type === vscode.FileType.Directory)
      .map(([name]) => name)
      .sort();
  } catch {
    // No roles/ folder beside the playbook.
  }
  return context;
}

export async function explainAnsiblePlaybook(
  speak: SpeakFn,
  language: AnsibleLanguage = 'en',
): Promise<void> {
  const loaded = await loadAnsible(language);
  await speak(
    loaded.ok
      ? formatAnsibleExplain(
          loaded.text,
          language,
          loaded.fileName,
          await loadContext(loaded),
        )
      : loaded.spoken,
  );
}

export async function listAnsibleTasks(
  speak: SpeakFn,
  language: AnsibleLanguage = 'en',
): Promise<void> {
  const loaded = await loadAnsible(language);
  await speak(
    loaded.ok
      ? formatAnsibleTasks(
          loaded.text,
          language,
          loaded.fileName,
          await loadContext(loaded),
        )
      : loaded.spoken,
  );
}

export async function listAnsibleRoles(
  speak: SpeakFn,
  language: AnsibleLanguage = 'en',
): Promise<void> {
  const loaded = await loadAnsible(language);
  await speak(
    loaded.ok
      ? formatAnsibleRoles(
          loaded.text,
          language,
          loaded.fileName,
          await loadContext(loaded),
        )
      : loaded.spoken,
  );
}
