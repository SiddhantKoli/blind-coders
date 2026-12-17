/**
 * Git blame by voice — VS Code / git wiring for blamePure.ts
 * (loop 13, FEATURE AC).
 *
 * "Who wrote this line", "when was this line last changed" and
 * "who wrote this function" run read-only `git blame --porcelain`
 * for exactly the cursor line or the enclosing function's range,
 * and speak the author (never the email), the date, the short hash
 * and the commit summary. Git runs through execFile with an
 * argument array — no shell, no string interpolation, a timeout,
 * and the path after `--` — the same exec safety as git.ts. An
 * unsaved buffer is blamed via `--contents -` on stdin so the
 * cursor line still maps to the right history; a saved file is
 * blamed from disk, where uncommitted lines read as
 * "Not Committed Yet". Untracked files, non-repositories and a
 * missing editor are refused aloud, never guessed at.
 * Asked in Hindi, answers are spoken back in Hindi.
 */

import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as path from 'node:path';
import type { SpeakFn } from './commands';
import {
  blameFailure,
  buildBlameArgs,
  classifyBlameError,
  formatBlameLine,
  formatBlameRange,
  parseBlamePorcelain,
} from './blamePure';
import type { BlameLanguage } from './blamePure';
import { findFunctionRange } from './selectEditPure';
import { documentSymbols, enclosingSymbol } from './understand';

const execFileAsync = promisify(execFile);

interface GitRunError {
  code?: string;
  stderr?: string;
  stdout?: string;
}

/** Run `git <args>` in `cwd`. Throws on failure. Argument array only. */
async function runGit(
  args: string[],
  cwd: string,
  input?: string,
): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    timeout: 15000,
    maxBuffer: 8 * 1024 * 1024,
    ...(input !== undefined ? { input } : {}),
  });
  return stdout;
}

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).pop() ?? fsPath;
}

interface BlameTarget {
  editor: vscode.TextEditor;
  /** Path relative to the repository root, forward slashes. */
  relativePath: string;
  repoRoot: string;
}

/**
 * The editor, its repository root and repo-relative path — or the
 * spoken refusal (no editor, unsaved file, not a repository) and
 * undefined. The root comes from git itself, so nested repositories
 * and files outside the workspace folder blame correctly.
 */
async function resolveTarget(
  language: BlameLanguage,
  speak: SpeakFn,
): Promise<BlameTarget | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(blameFailure('noEditor', language));
    return undefined;
  }
  const doc = editor.document;
  if (doc.isUntitled || doc.uri.scheme !== 'file') {
    await speak(blameFailure('untitled', language));
    return undefined;
  }
  const filePath = doc.uri.fsPath;
  let repoRoot: string;
  try {
    repoRoot = (await runGit(['rev-parse', '--show-toplevel'], path.dirname(filePath))).trim();
  } catch (err) {
    const e = err as GitRunError;
    await speak(
      blameFailure(
        e.code === 'ENOENT' ? 'gitMissing' : classifyBlameError(e.stderr ?? ''),
        language,
        baseName(filePath),
      ),
    );
    return undefined;
  }
  const relativePath = path
    .relative(repoRoot, filePath)
    .split(path.sep)
    .join('/');
  if (!relativePath || relativePath.startsWith('../')) {
    await speak(blameFailure('notRepo', language, baseName(filePath)));
    return undefined;
  }
  return { editor, relativePath, repoRoot };
}

/** Blame one 1-based inclusive range; speaks the refusal on failure. */
async function blameRange(
  target: BlameTarget,
  startLine: number,
  endLine: number,
  language: BlameLanguage,
  speak: SpeakFn,
) {
  const doc = target.editor.document;
  // Unsaved edits: blame the buffer itself so line numbers match
  // what the user hears. Saved: blame the file on disk, where an
  // uncommitted line is honestly "Not Committed Yet".
  const fromBuffer = doc.isDirty;
  let stdout: string;
  try {
    stdout = await runGit(
      buildBlameArgs(target.relativePath, startLine, endLine, fromBuffer),
      target.repoRoot,
      fromBuffer ? doc.getText() : undefined,
    );
  } catch (err) {
    const e = err as GitRunError;
    await speak(
      blameFailure(
        e.code === 'ENOENT' ? 'gitMissing' : classifyBlameError(e.stderr ?? ''),
        language,
        baseName(doc.uri.fsPath),
      ),
    );
    return undefined;
  }
  const entries = parseBlamePorcelain(stdout);
  if (entries.length === 0) {
    await speak(blameFailure('failed', language, baseName(doc.uri.fsPath)));
    return undefined;
  }
  return entries;
}

/** "Who wrote this line" / "when was this line last changed". */
export async function blameThisLine(
  speak: SpeakFn,
  language: BlameLanguage = 'en',
  when = false,
): Promise<void> {
  const target = await resolveTarget(language, speak);
  if (!target) {
    return;
  }
  const line = target.editor.selection.active.line + 1;
  const entries = await blameRange(target, line, line, language, speak);
  if (!entries) {
    return;
  }
  const entry = entries.find((e) => e.line === line) ?? entries[0];
  await speak(formatBlameLine(entry, Date.now(), language, when));
}

/**
 * "Who wrote this function" — the enclosing function's range (the
 * language server's symbols first, the brace/indent scan as the
 * fallback, same as fold/select), summarised by main authors and
 * most recent change. No enclosing function is said plainly.
 */
export async function blameThisFunction(
  speak: SpeakFn,
  language: BlameLanguage = 'en',
): Promise<void> {
  const target = await resolveTarget(language, speak);
  if (!target) {
    return;
  }
  const editor = target.editor;
  const doc = editor.document;
  const cursor = editor.selection.active;

  let name: string | undefined;
  let start: number | undefined;
  let end: number | undefined;
  try {
    const symbols = await documentSymbols(doc.uri);
    const enclosing = symbols
      ? enclosingSymbol(symbols, cursor, true)
      : undefined;
    if (enclosing) {
      name = enclosing.name;
      start = enclosing.range.start.line;
      end = enclosing.range.end.line;
    }
  } catch {
    // No symbol provider for this language: the scan below answers.
  }
  if (start === undefined || end === undefined) {
    const lines: string[] = [];
    for (let i = 0; i < doc.lineCount; i++) {
      lines.push(doc.lineAt(i).text);
    }
    const found = findFunctionRange(lines, cursor.line);
    if (found) {
      name = found.name;
      start = found.range.start;
      end = found.range.end;
    }
  }
  if (start === undefined || end === undefined) {
    await speak(blameFailure('noFunction', language));
    return;
  }
  const entries = await blameRange(target, start + 1, end + 1, language, speak);
  if (!entries) {
    return;
  }
  await speak(
    formatBlameRange(
      entries,
      name ? `function ${name}` : 'this function',
      start + 1,
      end + 1,
      Date.now(),
      language,
    ),
  );
}
