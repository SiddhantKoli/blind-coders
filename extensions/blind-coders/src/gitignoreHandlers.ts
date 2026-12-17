/**
 * Gitignore checker — VS Code wiring for gitignorePure.ts.
 *
 * "Is .env ignored?" asks real git first (`git check-ignore -v
 * --non-matching --no-index`, argument array, no shell, timeout),
 * so the answer names the matching pattern, source file and line
 * and honours nested .gitignore files, .git/info/exclude and the
 * global ignore file. `--no-index` means a tracked file still
 * reports its pattern; a separate `git ls-files` check then warns
 * that tracked files are committed regardless of ignore rules.
 * When git cannot answer (not a repository, git missing), the
 * pure matcher over the workspace .gitignore files gives an
 * answer that is always labelled an estimate.
 *
 * "What does gitignore cover?" groups the workspace .gitignore
 * patterns. "Is anything secret tracked?" matches `git ls-files`
 * names against secret-path rules — names only, contents are
 * never read. Nothing here edits .gitignore or the index.
 */

import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { SpeakFn } from './commands';
import {
  findTrackedSecrets,
  formatBadTarget,
  formatCheckAnswer,
  formatGitignoreSummary,
  formatNoEditor,
  formatNoWorkspace,
  formatOutsideWorkspace,
  formatTrackedSecrets,
  formatTrackedSecretsNoGit,
  matchGitignore,
  normalizeSpokenTarget,
  parseCheckIgnoreVerbose,
  parseLsFiles,
  parseGitignore,
} from './gitignorePure';
import type { GitignoreLanguage, GitignoreRule } from './gitignorePure';

const execFileAsync = promisify(execFile);

const EXCLUDE_GLOB = '**/{node_modules,.git}/**';
/** A .gitignore larger than this is skipped rather than read whole. */
const MAX_GITIGNORE_BYTES = 256 * 1024;
const MAX_GITIGNORE_FILES = 20;
/** Folder names asked about as directories even when absent. */
const KNOWN_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  'out',
  'target',
  'vendor',
  '.next',
  'coverage',
  'logs',
  '__pycache__',
  '.venv',
]);

function workspaceFolder(): vscode.WorkspaceFolder | undefined {
  return vscode.workspace.workspaceFolders?.[0];
}

/** Run `git <args>` in the workspace folder. Throws on failure. */
async function runGit(
  args: string[],
  cwd: string,
  maxBuffer = 1024 * 1024,
): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync('git', args, {
    cwd,
    timeout: 15000,
    maxBuffer,
  });
}

function relativeTo(folder: vscode.WorkspaceFolder, fsPath: string): string {
  const root = folder.uri.fsPath.replace(/\\/g, '/').replace(/\/$/, '');
  const path = fsPath.replace(/\\/g, '/');
  return path.startsWith(root + '/') ? path.slice(root.length + 1) : path;
}

/** Every workspace .gitignore's rules, shallowest file first. */
async function loadGitignoreRules(
  folder: vscode.WorkspaceFolder,
): Promise<{ rules: GitignoreRule[]; fileCount: number }> {
  let uris: vscode.Uri[] = [];
  try {
    uris = await vscode.workspace.findFiles(
      '**/.gitignore',
      EXCLUDE_GLOB,
      MAX_GITIGNORE_FILES,
    );
  } catch {
    uris = [];
  }
  const byPath = new Map<string, vscode.Uri>();
  for (const uri of uris) {
    if (!/[\\/]node_modules[\\/]/.test(uri.fsPath)) {
      byPath.set(uri.fsPath, uri);
    }
  }
  // The root .gitignore matters most; ask for it directly too, in
  // case findFiles missed it.
  const rootUri = vscode.Uri.joinPath(folder.uri, '.gitignore');
  if (!byPath.has(rootUri.fsPath)) {
    byPath.set(rootUri.fsPath, rootUri);
  }
  const sorted = [...byPath.values()].sort(
    (a, b) =>
      a.fsPath.split(/[\\/]/).length - b.fsPath.split(/[\\/]/).length,
  );
  const rules: GitignoreRule[] = [];
  let fileCount = 0;
  for (const uri of sorted.slice(0, MAX_GITIGNORE_FILES)) {
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      if (bytes.byteLength > MAX_GITIGNORE_BYTES) {
        continue;
      }
      const source = relativeTo(folder, uri.fsPath);
      const parsed = parseGitignore(
        Buffer.from(bytes).toString('utf8'),
        source,
      );
      rules.push(...parsed);
      fileCount += 1;
    } catch {
      // Missing or unreadable candidate (e.g. no root .gitignore).
    }
  }
  return { rules, fileCount };
}

/**
 * A target from voice is already normalized; a target typed into
 * the palette prompt may be an exact path. Accept either, refuse
 * anything unsafe to hand to git as an argument.
 */
function resolveTarget(raw: string): string | undefined {
  const text = raw.trim();
  if (/^[A-Za-z0-9._][A-Za-z0-9._/-]*$/.test(text) && !text.includes('..')) {
    return text.replace(/\/$/, '');
  }
  return normalizeSpokenTarget(text);
}

async function isDirectoryTarget(
  folder: vscode.WorkspaceFolder,
  target: string,
): Promise<boolean> {
  try {
    const stat = await vscode.workspace.fs.stat(
      vscode.Uri.joinPath(folder.uri, ...target.split('/')),
    );
    // vscode.FileType.Directory === 2.
    return stat.type === 2;
  } catch {
    return KNOWN_DIRS.has(target.split('/').pop() ?? target);
  }
}

function estimateReason(
  err: unknown,
  language: GitignoreLanguage,
): string {
  const e = err as NodeJS.ErrnoException & { stderr?: string };
  if (e.code === 'ENOENT') {
    return language === 'hi'
      ? 'yahan git available nahi hai'
      : 'git is not available here';
  }
  if (/not a git repository/i.test(e.stderr ?? '')) {
    return language === 'hi'
      ? 'yeh folder git repository nahi hai'
      : 'this folder is not a git repository';
  }
  return language === 'hi'
    ? 'git yahan jawab nahi de paya'
    : 'git could not answer here';
}

export async function checkFileIgnored(
  speak: SpeakFn,
  target?: string,
  language: GitignoreLanguage = 'en',
): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak(formatNoWorkspace(language));
    return;
  }
  let name = target?.trim();
  if (!name) {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.uri.scheme !== 'file') {
      await speak(formatNoEditor(language));
      return;
    }
    name = relativeTo(folder, editor.document.uri.fsPath);
    if (name.startsWith('/') || name.startsWith('..')) {
      await speak(formatOutsideWorkspace(language));
      return;
    }
  }
  const resolved = resolveTarget(name);
  if (!resolved) {
    await speak(formatBadTarget(name, language));
    return;
  }
  const isDir = await isDirectoryTarget(folder, resolved);
  const query = isDir ? `${resolved}/` : resolved;
  const cwd = folder.uri.fsPath;
  try {
    let stdout: string;
    try {
      ({ stdout } = await runGit(
        ['check-ignore', '-v', '--non-matching', '--no-index', '--', query],
        cwd,
      ));
    } catch (err) {
      // git exits 1 when the path is not ignored; the verbose
      // output on stdout still carries the answer.
      const out = (err as { stdout?: string }).stdout ?? '';
      if (!parseCheckIgnoreVerbose(out)) {
        throw err;
      }
      stdout = out;
    }
    const result = parseCheckIgnoreVerbose(stdout);
    if (!result) {
      throw new Error('unparseable check-ignore output');
    }
    // A tracked file is committed whatever the ignore rules say.
    let tracked = false;
    try {
      const listed = await runGit(['ls-files', '--', resolved], cwd);
      tracked = parseLsFiles(listed.stdout).length > 0;
    } catch {
      tracked = false;
    }
    await speak(
      formatCheckAnswer(
        {
          target: resolved,
          ignored: result.ignored,
          negated: result.negated,
          pattern: result.pattern,
          source: result.source,
          line: result.line,
          tracked,
        },
        language,
      ),
    );
  } catch (err) {
    // No git answer: estimate from the workspace .gitignore files,
    // and say that is what it is.
    const { rules } = await loadGitignoreRules(folder);
    const match = matchGitignore(rules, resolved, isDir);
    await speak(
      formatCheckAnswer(
        {
          target: resolved,
          ignored: match.ignored,
          negated: match.rule?.negated,
          pattern: match.rule?.pattern,
          source: match.rule?.source,
          line: match.rule?.line,
          estimate: true,
          estimateReason: estimateReason(err, language),
        },
        language,
      ),
    );
  }
}

export async function readGitignoreSummary(
  speak: SpeakFn,
  language: GitignoreLanguage = 'en',
): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak(formatNoWorkspace(language));
    return;
  }
  const { rules, fileCount } = await loadGitignoreRules(folder);
  await speak(formatGitignoreSummary(rules, fileCount, language));
}

export async function checkTrackedSecrets(
  speak: SpeakFn,
  language: GitignoreLanguage = 'en',
): Promise<void> {
  const folder = workspaceFolder();
  if (!folder) {
    await speak(formatNoWorkspace(language));
    return;
  }
  try {
    const { stdout } = await runGit(
      ['ls-files'],
      folder.uri.fsPath,
      8 * 1024 * 1024,
    );
    await speak(
      formatTrackedSecrets(
        findTrackedSecrets(parseLsFiles(stdout)),
        language,
      ),
    );
  } catch {
    await speak(formatTrackedSecretsNoGit(language));
  }
}
