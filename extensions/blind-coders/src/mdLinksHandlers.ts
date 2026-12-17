/**
 * Markdown link checker — VS Code wiring for mdLinksPure.ts.
 *
 * "Check links in this file" scans the open markdown file and
 * speaks the offline summary; "next broken link" re-scans (so
 * edits since the check are honoured), jumps the cursor to the
 * next problem after the cursor — wrapping to the top,
 * announced — and speaks it.
 *
 * Relative targets are resolved against the open file's folder
 * (a leading "/" against the workspace root) and checked with
 * workspace fs only: existence by stat, heading anchors by
 * reading the linked markdown file when it is small enough.
 * Both are capped so a huge README cannot fan out into hundreds
 * of reads. External links are counted and reported unchecked:
 * nothing here ever touches the network. Nothing is edited.
 * Asked in Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  checkMdLinks,
  classifyTarget,
  extractAnchorSlugs,
  extractLinks,
  formatMdLinkReport,
  formatMdLinkStep,
  formatMdLinksNoEditor,
  formatMdLinksNotMarkdown,
  formatMdNoBrokenLinks,
  isMarkdownFileName,
  normalizePosixPath,
  resolveRelativePath,
} from './mdLinksPure';
import type {
  MdLinkReport,
  MdLinksLanguage,
  MdTargetLookup,
} from './mdLinksPure';

/** Distinct relative targets stat-checked per scan. */
const MAX_TARGETS_CHECKED = 200;
/** Linked markdown files read for heading anchors per scan. */
const MAX_LINKED_FILES_READ = 50;
/** A linked file larger than this is not read for anchors. */
const MAX_LINKED_FILE_BYTES = 512 * 1024;

interface CurrentReport {
  editor: vscode.TextEditor;
  fileName: string;
  report: MdLinkReport;
}

function dirOf(fsPath: string): string {
  const normalized = fsPath.replace(/\\/g, '/');
  const slash = normalized.lastIndexOf('/');
  return slash <= 0 ? '/' : normalized.slice(0, slash);
}

async function buildReport(
  editor: vscode.TextEditor,
): Promise<MdLinkReport> {
  const document = editor.document;
  const text = document.getText();
  const isFile = document.uri.scheme === 'file';
  const baseDir = isFile ? dirOf(document.uri.fsPath) : '';
  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
    .replace(/\\/g, '/')
    .replace(/\/$/, '');

  // Collect the distinct decoded relative paths first, so each
  // target is stat-checked once however often it is linked.
  const wanted = new Map<string, boolean>(); // path -> anchor wanted
  for (const link of extractLinks(text)) {
    const classified = classifyTarget(link.target);
    if (classified.type !== 'file') {
      continue;
    }
    wanted.set(
      classified.path,
      (wanted.get(classified.path) ?? false) || Boolean(classified.slug),
    );
  }

  const lookups = new Map<string, MdTargetLookup>();
  let checked = 0;
  let read = 0;
  for (const [decodedPath, anchorWanted] of wanted) {
    if (!isFile || checked >= MAX_TARGETS_CHECKED) {
      // Unsaved buffer: relative links have nowhere to resolve
      // against, so they are reported unchecked, not broken.
      lookups.set(decodedPath, {});
      continue;
    }
    checked += 1;
    const absolute = decodedPath.startsWith('/')
      ? normalizePosixPath(
          `${workspaceRoot ?? baseDir}${decodedPath}`,
        )
      : resolveRelativePath(baseDir, decodedPath);
    const uri = vscode.Uri.file(absolute);
    let stat: vscode.FileStat;
    try {
      stat = await vscode.workspace.fs.stat(uri);
    } catch {
      lookups.set(decodedPath, { exists: false });
      continue;
    }
    const lookup: MdTargetLookup = { exists: true };
    // vscode.FileType.File === 1. Anchors are only verifiable
    // into readable markdown; anything else stays unchecked.
    if (
      anchorWanted &&
      stat.type === 1 &&
      isMarkdownFileName(absolute) &&
      stat.size <= MAX_LINKED_FILE_BYTES &&
      read < MAX_LINKED_FILES_READ
    ) {
      read += 1;
      try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        if (bytes.byteLength <= MAX_LINKED_FILE_BYTES) {
          lookup.anchorSlugs = extractAnchorSlugs(
            Buffer.from(bytes).toString('utf8'),
          );
        }
      } catch {
        // Exists but unreadable: anchor stays unchecked.
      }
    }
    lookups.set(decodedPath, lookup);
  }

  return checkMdLinks(text, (decodedPath) => lookups.get(decodedPath) ?? {});
}

async function currentReport(
  speak: SpeakFn,
  language: MdLinksLanguage,
): Promise<CurrentReport | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(formatMdLinksNoEditor(language));
    return undefined;
  }
  const fileName =
    editor.document.fileName.split(/[\\/]/).pop() ??
    editor.document.fileName;
  if (
    editor.document.languageId !== 'markdown' &&
    !isMarkdownFileName(fileName)
  ) {
    await speak(formatMdLinksNotMarkdown(fileName, language));
    return undefined;
  }
  return { editor, fileName, report: await buildReport(editor) };
}

export async function checkLinksInThisFile(
  speak: SpeakFn,
  language: MdLinksLanguage = 'en',
): Promise<void> {
  const current = await currentReport(speak, language);
  if (!current) {
    return;
  }
  await speak(
    formatMdLinkReport(current.report, current.fileName, language),
  );
}

export async function nextBrokenLink(
  speak: SpeakFn,
  language: MdLinksLanguage = 'en',
): Promise<void> {
  const current = await currentReport(speak, language);
  if (!current) {
    return;
  }
  const { editor, fileName, report } = current;
  if (report.issues.length === 0) {
    await speak(formatMdNoBrokenLinks(fileName, language));
    return;
  }
  const cursor = editor.selection.active;
  let index = report.issues.findIndex(
    (issue) =>
      issue.line - 1 > cursor.line ||
      (issue.line - 1 === cursor.line && issue.column - 1 > cursor.character),
  );
  let wrapped = false;
  if (index === -1) {
    index = 0;
    wrapped = true;
  }
  const issue = report.issues[index];
  const position = new vscode.Position(
    issue.line - 1,
    Math.max(0, issue.column - 1),
  );
  editor.selection = new vscode.Selection(position, position);
  editor.revealRange(new vscode.Range(position, position));
  await speak(
    formatMdLinkStep(issue, index, report.issues.length, wrapped, language),
  );
}
