/**
 * "Ask the codebase" — the AI pair programmer by voice.
 *
 * Voice commands: "ask the codebase …", "where do we handle …",
 * "walk me through this repo", "what does this file do". Answers are
 * short and navigable: the top hit is named ("found in auth.ts, line
 * 42") and a follow-up — "go there" or "yes" — actually jumps to it.
 *
 * Two answer paths, same shape:
 * - With an AI key (Gemini or Muse, SecretStorage only, never
 *   logged), the deterministic retrieval picks the relevant files and
 *   the provider answers the question from those excerpts in plain
 *   spoken language.
 * - Without a key, the deterministic retrieval answer is spoken
 *   instead. It never fails silently: no key, no match, and no
 *   workspace each get a spoken explanation of what to do next.
 *
 * The pure index, scoring and answer formatting live in codebase.ts,
 * which never imports 'vscode'; this module is the VS Code wiring
 * that reads the real workspace and moves the editor.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import { requestMuseExplanation } from './museExplain';
import { aiUnavailableMessage, resolveAiSettings } from './aiProvider';
import type { AiProblem } from './aiProvider';
import { clearPendingConfirm, setPendingConfirm } from './pendingConfirm';
import {
  buildWorkspaceIndex,
  describeHit,
  entriesForFile,
  formatFileDescription,
  formatRetrievalAnswer,
  isIndexablePath,
  MAX_FILE_CHARS,
  searchIndex,
  summarizeWorkspace,
} from './codebase';
import type { CodebaseFile, CodebaseEntry, RankedHit } from './codebase';
import { AsyncCache, mapWithConcurrency } from './indexCache';

/** How many files the index reads per question (keeps indexing quick). */
const INDEX_FILE_LIMIT = 500;
/** How many lines around a hit go to Muse as context. */
const CONTEXT_LINES_AROUND_HIT = 10;
/** Total context characters sent to Muse across all hits. */
const CONTEXT_CHAR_LIMIT = 3000;

/** The last place an answer offered to jump to ("want me to go there?"). */
interface PendingTarget {
  uri: vscode.Uri;
  /** 1-based line number. */
  line: number;
  label: string;
}

let pendingTarget: PendingTarget | undefined;

/** Clear the pending "go there" target (used by tests and dismiss). */
export function clearPendingTarget(): void {
  pendingTarget = undefined;
  clearPendingConfirm('pairTarget');
}

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).pop() ?? fsPath;
}

function relativePath(uri: vscode.Uri): string {
  const folders = vscode.workspace.workspaceFolders;
  if (folders?.length) {
    const root = folders[0].uri.fsPath.replace(/\\/g, '/');
    const full = uri.fsPath.replace(/\\/g, '/');
    if (full.startsWith(`${root}/`)) {
      return full.slice(root.length + 1);
    }
  }
  return baseName(uri.fsPath);
}

interface WorkspaceIndex {
  entries: CodebaseEntry[];
  files: CodebaseFile[];
}

/**
 * The built index, cached per workspace root. Rebuilding read up to
 * 500 files on every question; now only the first question pays, and
 * any document change, save, create, delete or rename invalidates
 * the cache so answers never come from stale text.
 */
const indexCache = new AsyncCache<WorkspaceIndex>();
let invalidationListeners: vscode.Disposable[] | undefined;

function ensureIndexInvalidation(): void {
  if (invalidationListeners) {
    return;
  }
  const invalidate = (): void => indexCache.invalidate();
  invalidationListeners = [
    vscode.workspace.onDidChangeTextDocument(invalidate),
    vscode.workspace.onDidSaveTextDocument(invalidate),
    vscode.workspace.onDidCreateFiles(invalidate),
    vscode.workspace.onDidDeleteFiles(invalidate),
    vscode.workspace.onDidRenameFiles(invalidate),
    vscode.workspace.onDidChangeWorkspaceFolders(invalidate),
  ];
}

/** Drop the cached index and its listeners (extension deactivation). */
export function disposeIndexCache(): void {
  indexCache.invalidate();
  for (const listener of invalidationListeners ?? []) {
    listener.dispose();
  }
  invalidationListeners = undefined;
}

/**
 * Read one file's text for indexing. An open document with unsaved
 * changes wins over disk; everything else is read straight from the
 * filesystem, capped before decoding — openTextDocument per file
 * created an editor model for every file in the workspace.
 */
async function readIndexableFile(uri: vscode.Uri): Promise<string> {
  const open = vscode.workspace.textDocuments.find(
    (doc) => doc.uri.toString() === uri.toString(),
  );
  if (open?.isDirty) {
    return open.getText().slice(0, MAX_FILE_CHARS);
  }
  const bytes = await vscode.workspace.fs.readFile(uri);
  return new TextDecoder('utf-8').decode(bytes.subarray(0, MAX_FILE_CHARS));
}

/** Read and index the workspace (the cache miss path). */
async function loadIndex(): Promise<WorkspaceIndex> {
  const uris = await vscode.workspace.findFiles(
    '**/*',
    '**/{node_modules,.git,out,dist,build}/**',
    INDEX_FILE_LIMIT,
  );
  const candidates = uris
    .map((uri) => ({ uri, path: relativePath(uri) }))
    .filter(({ path }) => isIndexablePath(path));
  const read = await mapWithConcurrency(candidates, 16, async ({ uri, path }) => {
    try {
      return { path, content: await readIndexableFile(uri) };
    } catch {
      // An unreadable file (binary, locked) is skipped, not fatal.
      return undefined;
    }
  });
  const files = read.filter(
    (file): file is CodebaseFile => file !== undefined,
  );
  return { entries: buildWorkspaceIndex(files), files };
}

/**
 * The workspace index: every indexable file under the first workspace
 * folder, excluding node_modules, .git, out, dist and build. Cached
 * until something changes; returns entries plus file contents, so
 * excerpts for the AI provider can be cut from the same read.
 */
async function buildIndex(): Promise<WorkspaceIndex> {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return { entries: [], files: [] };
  }
  ensureIndexInvalidation();
  const root = folders[0].uri.fsPath;
  return indexCache.get(root, loadIndex);
}

/** Cut the lines around a hit out of its file, for Muse context. */
function hitExcerpt(files: CodebaseFile[], hit: RankedHit): string {
  const file = files.find((f) => f.path === hit.entry.path);
  if (!file) {
    return '';
  }
  const lines = file.content.split('\n');
  const start = Math.max(0, hit.entry.line - 1 - CONTEXT_LINES_AROUND_HIT);
  const end = Math.min(lines.length, hit.entry.line + CONTEXT_LINES_AROUND_HIT);
  const excerpt = lines.slice(start, end).join('\n');
  return `${hit.entry.path}, line ${hit.entry.line}:\n${excerpt}`;
}

/**
 * Why the deterministic local answer was used, for the spoken suffix.
 * An unreadable keyring is also spoken on its own first, as before.
 */
async function localAnswerSuffix(
  problem: AiProblem,
  speak: SpeakFn,
): Promise<string> {
  if (problem === 'unreadable') {
    await speak(aiUnavailableMessage('unreadable'));
    return 'because the AI API key could not be read from secure storage.';
  }
  if (problem === 'off') {
    return 'because AI explanations are turned off in settings.';
  }
  return 'because no AI key is set.';
}

/** Offer the top hit as the "go there" target, if there is one. */
function offerTarget(hit: RankedHit | undefined, folders: readonly vscode.WorkspaceFolder[] | undefined): void {
  pendingTarget = undefined;
  clearPendingConfirm('pairTarget');
  if (!hit || !folders || folders.length === 0) {
    return;
  }
  setPendingConfirm('pairTarget');
  pendingTarget = {
    uri: vscode.Uri.file(`${folders[0].uri.fsPath}/${hit.entry.path}`),
    line: hit.entry.line,
    label: describeHit(hit),
  };
}

/**
 * "Ask the codebase …" / "where do we handle …" — retrieve the
 * relevant files, then answer with Muse when a key exists, or with
 * the deterministic retrieval answer when it does not.
 */
export async function askCodebase(
  question: string,
  speak: SpeakFn,
  secrets?: vscode.SecretStorage,
): Promise<void> {
  const trimmed = question.trim();
  if (!trimmed) {
    await speak('What do you want to ask the codebase?');
    return;
  }
  if (!vscode.workspace.workspaceFolders?.length) {
    await speak('Open a folder first, then ask the codebase.');
    return;
  }
  let entries: CodebaseEntry[];
  let files: CodebaseFile[];
  try {
    ({ entries, files } = await buildIndex());
  } catch {
    await speak('I could not read this workspace to search it. Try again in a moment.');
    return;
  }
  if (entries.length === 0) {
    await speak('This workspace has no files I can search yet.');
    return;
  }
  const hits = searchIndex(entries, trimmed);
  if (hits.length === 0) {
    await speak(formatRetrievalAnswer(trimmed, hits));
    return;
  }
  offerTarget(hits[0], vscode.workspace.workspaceFolders);
  const resolution = await resolveAiSettings(
    secrets,
    vscode.workspace.getConfiguration('blindCoders'),
  );
  if ('problem' in resolution) {
    const why = await localAnswerSuffix(resolution.problem, speak);
    await speak(
      `${formatRetrievalAnswer(trimmed, hits)} ` +
        `This answer is from the code on your machine — no AI was used, ${why}`,
    );
    return;
  }
  const context = hits
    .map((hit) => hitExcerpt(files, hit))
    .filter(Boolean)
    .join('\n\n')
    .slice(0, CONTEXT_CHAR_LIMIT);
  let answer: string;
  try {
    answer = await requestMuseExplanation(
      resolution.settings,
      { code: context, question: trimmed },
    );
  } catch {
    await speak(
      `${formatRetrievalAnswer(trimmed, hits)} The AI could not answer just now, so that is from the code on your machine.`,
    );
    return;
  }
  await speak(`${answer} Found in ${describeHit(hits[0])} — want me to go there?`);
}

/** "Walk me through this repo" — a spoken tour from the index. */
export async function walkRepo(speak: SpeakFn): Promise<void> {
  if (!vscode.workspace.workspaceFolders?.length) {
    await speak('Open a folder first, then ask for a tour of the repo.');
    return;
  }
  try {
    const { entries } = await buildIndex();
    await speak(summarizeWorkspace(entries));
  } catch {
    await speak('I could not read this workspace for a tour. Try again in a moment.');
  }
}

/**
 * "What does this file do?" — the current file's summary and symbols,
 * or a Muse answer from the file's text when a key exists.
 */
export async function describeFile(
  speak: SpeakFn,
  secrets?: vscode.SecretStorage,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const path = relativePath(editor.document.uri);
  // Describe this file from this file only: indexing the whole
  // workspace to answer "what does this file do" read up to 500
  // files for one file's summary.
  const entries = buildWorkspaceIndex([
    {
      path,
      content: editor.document.getText().slice(0, MAX_FILE_CHARS),
    },
  ]);
  const { fileEntry, symbols } = entriesForFile(entries, path);
  if (!fileEntry) {
    await speak(
      `${baseName(editor.document.fileName)} is not a file I can describe — ` +
        `it may be a binary or generated file.`,
    );
    return;
  }
  const resolution = await resolveAiSettings(
    secrets,
    vscode.workspace.getConfiguration('blindCoders'),
  );
  if ('problem' in resolution) {
    const why = await localAnswerSuffix(resolution.problem, speak);
    await speak(
      `${formatFileDescription(fileEntry, symbols)} ` +
        `This answer is from the code on your machine — no AI was used, ${why}`,
    );
    return;
  }
  const doc = editor.document;
  const lines: string[] = [];
  let chars = 0;
  for (let i = 0; i < doc.lineCount && chars < CONTEXT_CHAR_LIMIT; i++) {
    const text = doc.lineAt(i).text;
    lines.push(text);
    chars += text.length + 1;
  }
  try {
    const answer = await requestMuseExplanation(resolution.settings, {
      code: lines.join('\n'),
      question: `What does the file ${baseName(editor.document.fileName)} do?`,
    });
    await speak(answer);
  } catch {
    await speak(
      `${formatFileDescription(fileEntry, symbols)} The AI could not answer just now, so that is from the code on your machine.`,
    );
  }
}

/**
 * "Go there" / "yes" after an answer — jump to the offered file and
 * line and read that line aloud. With no pending target, says so
 * instead of guessing.
 */
export async function goToPendingTarget(speak: SpeakFn): Promise<void> {
  if (!pendingTarget) {
    await speak(
      'There is nowhere to go to yet. Ask the codebase something first.',
    );
    return;
  }
  const { uri, line, label } = pendingTarget;
  pendingTarget = undefined;
  clearPendingConfirm('pairTarget');
  let doc: vscode.TextDocument;
  try {
    doc = await vscode.workspace.openTextDocument(uri);
  } catch {
    await speak('That file could not be opened — it may have moved.');
    return;
  }
  await vscode.window.showTextDocument(doc);
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('Could not open the file to jump to.');
    return;
  }
  const target = Math.max(1, Math.min(line, doc.lineCount)) - 1;
  const pos = new vscode.Position(target, 0);
  editor.selection = new vscode.Selection(pos, pos);
  editor.revealRange(new vscode.Range(pos, pos));
  const text = doc.lineAt(target).text || '(blank line)';
  await speak(`Jumped to ${label}: ${text}`);
}

/** "No" / "never mind" after an answer — drop the pending target. */
export async function dismissPendingTarget(speak: SpeakFn): Promise<void> {
  pendingTarget = undefined;
  clearPendingConfirm('pairTarget');
  await speak('Okay, never mind.');
}
