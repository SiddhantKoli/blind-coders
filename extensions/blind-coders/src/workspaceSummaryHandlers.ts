/**
 * Workspace / project summary — VS Code handler (loop 11, FEATURE X).
 *
 * "Project summary" scans the workspace once and speaks languages,
 * files, lines, TODOs, errors, git branch, test files and declared
 * dependencies (counting/formatting is pure, in
 * workspaceSummaryPure.ts). Read-only: it opens nothing, edits
 * nothing, runs no project code. The only process it may start is a
 * fixed-argument `git rev-parse` when the built-in git extension
 * has no branch to report — never spoken input.
 *
 * Scan discipline, so a huge tree cannot hang the voice loop: at
 * most SUMMARY_FILE_LIMIT files are read, each capped at
 * SUMMARY_BYTE_LIMIT, in small concurrent batches; generated,
 * dependency, lockfile, binary and secret-bearing paths are skipped
 * before reading (isScannableSummaryPath), and a capped scan is
 * spoken as partial. An open document with unsaved changes wins
 * over disk, so the counts match what the user is editing.
 */

import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { SpeakFn } from './commands';
import {
  SUMMARY_MANIFESTS,
  formatWorkspaceSummary,
  isScannableSummaryPath,
  parseDependencyManifest,
} from './workspaceSummaryPure';
import type {
  BranchState,
  DependencySummary,
  SummaryFile,
} from './workspaceSummaryPure';

const execFileAsync = promisify(execFile);

/** Files read in one summary scan before it stops and says so. */
export const SUMMARY_FILE_LIMIT = 1000;
/** Largest file the summary scan will read, in bytes. */
export const SUMMARY_BYTE_LIMIT = 512 * 1024;

const EXCLUDE_GLOB =
  '**/{node_modules,.git,out,dist,build,.vscode-test,coverage,.next,target,vendor}/**';

function relativePath(uri: vscode.Uri, root: string): string {
  const full = uri.fsPath.replace(/\\/g, '/');
  const base = root.replace(/\\/g, '/').replace(/\/$/, '');
  return full.startsWith(`${base}/`) ? full.slice(base.length + 1) : full;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) {
        const index = next;
        next += 1;
        results[index] = await fn(items[index]);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

/** Read one file for the scan; undefined when unreadable or binary. */
async function readSummaryFile(
  uri: vscode.Uri,
  path: string,
): Promise<SummaryFile | undefined> {
  const open = vscode.workspace.textDocuments.find(
    (doc) => doc.uri.toString() === uri.toString(),
  );
  if (open?.isDirty) {
    return { path, content: open.getText().slice(0, SUMMARY_BYTE_LIMIT) };
  }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    if (bytes.length > SUMMARY_BYTE_LIMIT || bytes.includes(0)) {
      return undefined;
    }
    return { path, content: new TextDecoder('utf-8').decode(bytes) };
  } catch {
    return undefined;
  }
}

/** Root dependency manifest, from the scan or read directly. */
async function loadDependencies(
  root: vscode.WorkspaceFolder,
  scanned: SummaryFile[],
): Promise<DependencySummary | undefined> {
  for (const manifest of SUMMARY_MANIFESTS) {
    const fromScan = scanned.find(
      (file) => file.path.toLowerCase() === manifest.toLowerCase(),
    );
    if (fromScan) {
      const parsed = parseDependencyManifest(manifest, fromScan.content);
      if (parsed) {
        return parsed;
      }
      continue;
    }
    // Not in the scan (capped, or filtered): try the root file
    // directly before claiming there is no manifest.
    try {
      const uri = vscode.Uri.joinPath(root.uri, manifest);
      const bytes = await vscode.workspace.fs.readFile(uri);
      if (bytes.length <= SUMMARY_BYTE_LIMIT && !bytes.includes(0)) {
        const parsed = parseDependencyManifest(
          manifest,
          new TextDecoder('utf-8').decode(bytes),
        );
        if (parsed) {
          return parsed;
        }
      }
    } catch {
      // No such manifest; try the next one.
    }
  }
  return undefined;
}

/** Current branch via the git extension, else fixed-argument CLI. */
async function readBranch(
  root: vscode.WorkspaceFolder,
): Promise<{ branch?: string; branchState: BranchState }> {
  try {
    const ext = vscode.extensions.getExtension<{
      getAPI(version: number): {
        repositories: { state: { HEAD?: { name?: string } } }[];
      };
    }>('vscode.git');
    if (ext) {
      if (!ext.isActive) {
        await ext.activate();
      }
      const repo = ext.exports.getAPI(1).repositories?.[0];
      const name = repo?.state.HEAD?.name;
      if (name) {
        return { branch: name, branchState: 'branch' };
      }
      if (repo) {
        // A repository with no named HEAD is detached (or unborn);
        // the CLI below tells the two apart.
      }
    }
  } catch {
    // Fall through to the CLI.
  }
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['rev-parse', '--abbrev-ref', 'HEAD'],
      { cwd: root.uri.fsPath, timeout: 10000, maxBuffer: 64 * 1024 },
    );
    const name = stdout.trim();
    if (name && name !== 'HEAD') {
      return { branch: name, branchState: 'branch' };
    }
    return { branchState: 'detached' };
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { stderr?: string };
    if (/not a git repository/i.test(e.stderr ?? '')) {
      return { branchState: 'none' };
    }
    return { branchState: 'unknown' };
  }
}

/** "Project summary" / "प्रोजेक्ट का सारांश" — one spoken report. */
export async function workspaceSummary(
  speak: SpeakFn,
  language: 'en' | 'hi' = 'en',
): Promise<void> {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    await speak(
      language === 'hi'
        ? 'पहले कोई project folder खोलो, फिर सारांश पूछो।'
        : 'Open a project folder first, then ask for its summary.',
    );
    return;
  }
  const root = folders[0];
  let uris: vscode.Uri[];
  try {
    uris = await vscode.workspace.findFiles(
      '**/*',
      EXCLUDE_GLOB,
      SUMMARY_FILE_LIMIT + 1,
    );
  } catch {
    await speak(
      language === 'hi'
        ? 'मैं इस workspace को पढ़ नहीं सका। थोड़ी देर में फिर कोशिश करो।'
        : 'I could not read this workspace for a summary. Try again in a moment.',
    );
    return;
  }
  const capped = uris.length > SUMMARY_FILE_LIMIT;
  const candidates = uris
    .slice(0, SUMMARY_FILE_LIMIT)
    .map((uri) => ({ uri, path: relativePath(uri, root.uri.fsPath) }))
    .filter(({ path }) => isScannableSummaryPath(path));
  const read = await mapWithConcurrency(candidates, 16, ({ uri, path }) =>
    readSummaryFile(uri, path),
  );
  const files = read.filter(
    (file): file is SummaryFile => file !== undefined,
  );

  let errors = 0;
  let warnings = 0;
  let filesWithErrors = 0;
  try {
    for (const [, diagnostics] of vscode.languages.getDiagnostics()) {
      let fileErrors = 0;
      for (const diagnostic of diagnostics) {
        if (diagnostic.severity === vscode.DiagnosticSeverity.Error) {
          errors += 1;
          fileErrors += 1;
        } else if (
          diagnostic.severity === vscode.DiagnosticSeverity.Warning
        ) {
          warnings += 1;
        }
      }
      if (fileErrors > 0) {
        filesWithErrors += 1;
      }
    }
  } catch {
    // Diagnostics unavailable: errors stay at zero rather than
    // failing the whole summary.
  }

  const [dependencies, branch] = await Promise.all([
    loadDependencies(root, files),
    readBranch(root),
  ]);
  await speak(
    formatWorkspaceSummary(
      {
        folderName: root.name,
        files,
        // When capped, the true total is unknown — do not invent one.
        totalFilesFound: capped ? undefined : uris.length,
        capped,
        errors,
        warnings,
        filesWithErrors,
        branch: branch.branch,
        branchState: branch.branchState,
        dependencies,
      },
      language,
    ),
  );
}
