/**
 * Workspace-wide voice search handlers.
 *
 * "Search the project for login" scans workspace text files with
 * the pure matcher (workspaceSearchPure.ts), speaks the total and
 * per-file counts, and remembers the result list so "go to search
 * result 3" / "next search result" can jump by number. Jumping
 * re-scans first, like match walking in edit.ts, so an edit
 * between the list and the jump cannot land the cursor on a stale
 * line — the number always refers to the current list.
 *
 * Safety: candidate paths are refused by name (secret, binary,
 * dependency/generated) before anything is opened, oversized
 * files are refused by stat size before opening and again by
 * content length, and binary-looking content is skipped. The
 * scan caps files and matches and the spoken answer says when
 * it stopped early. Read-only: searching never edits.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import type { SearchMatch } from './searchPure';
import {
  formatSearchResultLanding,
  formatWorkspaceSearchResults,
  isWorkspaceSearchablePath,
  looksBinaryText,
  resolveSearchResultStep,
  searchWorkspaceFiles,
  WS_SEARCH_MAX_FILE_CHARS,
  WS_SEARCH_MAX_FILES,
  type SearchResultTarget,
  type WsSearchFile,
  type WsSearchLanguage,
  type WsSearchResult,
} from './workspaceSearchPure';

/** Candidates listed before filtering; the scan cap is far lower. */
const CANDIDATE_LIMIT = 1000;

const EXCLUDE_GLOB =
  '{**/node_modules/**,**/.git/**,**/out/**,**/dist/**,**/build/**}';

interface LocatedResult extends SearchMatch {
  uri: vscode.Uri;
}

interface LastWorkspaceSearch {
  query: string;
  language: WsSearchLanguage;
  matches: LocatedResult[];
  index?: number;
}

let lastSearch: LastWorkspaceSearch | undefined;

function relativeName(uri: vscode.Uri): string {
  try {
    return vscode.workspace.asRelativePath(uri, false) || uri.fsPath;
  } catch {
    return uri.fsPath;
  }
}

interface ScanOutcome {
  result: WsSearchResult;
  matches: LocatedResult[];
}

/**
 * List, filter, read and search. Files are read in path order and
 * collection stops at the scan cap, so a huge workspace costs at
 * most WS_SEARCH_MAX_FILES document opens; leftover searchable
 * candidates (or a candidate list that hit its own cap) mark the
 * result partial instead of letting it sound complete.
 */
async function scanWorkspace(query: string): Promise<ScanOutcome> {
  const candidates = await vscode.workspace.findFiles(
    '**/*',
    EXCLUDE_GLOB,
    CANDIDATE_LIMIT,
  );
  const ordered = [...candidates].sort((a, b) =>
    relativeName(a).localeCompare(relativeName(b)),
  );
  const files: WsSearchFile[] = [];
  const uriByKey = new Map<string, vscode.Uri>();
  let skipped = 0;
  let moreSearchable = candidates.length >= CANDIDATE_LIMIT;
  for (const uri of ordered) {
    const path = relativeName(uri);
    if (!isWorkspaceSearchablePath(path)) {
      skipped += 1;
      continue;
    }
    if (files.length >= WS_SEARCH_MAX_FILES) {
      moreSearchable = true;
      break;
    }
    // Prefer the live document when open, so unsaved edits are
    // searched as they really are; otherwise refuse oversized
    // files by size before opening them at all.
    const open = vscode.workspace.textDocuments?.find(
      (d) => d.uri.fsPath === uri.fsPath,
    );
    let doc: vscode.TextDocument;
    try {
      if (!open) {
        const stat = await vscode.workspace.fs.stat(uri);
        if (stat.size > WS_SEARCH_MAX_FILE_CHARS) {
          skipped += 1;
          continue;
        }
      }
      doc = open ?? (await vscode.workspace.openTextDocument(uri));
    } catch {
      skipped += 1;
      continue;
    }
    const text = doc.getText();
    if (text.length > WS_SEARCH_MAX_FILE_CHARS || looksBinaryText(text)) {
      skipped += 1;
      continue;
    }
    const lines: string[] = [];
    for (let i = 0; i < doc.lineCount; i++) {
      lines.push(doc.lineAt(i).text);
    }
    uriByKey.set(uri.fsPath, uri);
    files.push({ path, fileKey: uri.fsPath, lines });
  }
  const result = searchWorkspaceFiles(files, query);
  result.filesSkipped += skipped;
  if (moreSearchable && files.length >= WS_SEARCH_MAX_FILES) {
    result.truncatedFiles = true;
  } else if (moreSearchable && candidates.length >= CANDIDATE_LIMIT) {
    // The candidate list itself was capped: files beyond it were
    // never even considered, so the answer is partial.
    result.truncatedFiles = true;
  }
  const matches = result.matches.map((match) => ({
    ...match,
    uri: uriByKey.get(match.fileKey ?? '') as vscode.Uri,
  }));
  return { result, matches };
}

function noWorkspaceMessage(language: WsSearchLanguage): string {
  return language === 'hi'
    ? 'कोई workspace folder खुला नहीं है, इसलिए पूरे प्रोजेक्ट में खोज नहीं हो सकती। पहले एक folder खोलिए।'
    : 'No workspace folder is open, so there is no project to search. Open a folder first.';
}

/**
 * "search the project for <text>": speak the total and per-file
 * counts and remember the list for result navigation.
 */
export async function searchWorkspace(
  text: string,
  speak: SpeakFn,
  language: WsSearchLanguage = 'en',
): Promise<void> {
  const query = text.trim();
  if (!query) {
    await speak(
      language === 'hi'
        ? 'क्या खोजूँ? खोजने वाला शब्द बोलिए।'
        : 'Search the project for what? Say the text to search for.',
    );
    return;
  }
  if (!vscode.workspace.workspaceFolders?.length) {
    await speak(noWorkspaceMessage(language));
    return;
  }
  const { result, matches } = await scanWorkspace(query);
  lastSearch = { query, language, matches };
  await speak(formatWorkspaceSearchResults({ query, result, language }));
}

/** Select a result in its editor, opening the file when needed. */
async function landOnResult(match: LocatedResult): Promise<void> {
  const active = vscode.window.activeTextEditor;
  let editor: vscode.TextEditor;
  if (!active || active.document.uri.fsPath !== match.uri.fsPath) {
    const doc = await vscode.workspace.openTextDocument(match.uri);
    editor = await vscode.window.showTextDocument(doc);
  } else {
    editor = active;
  }
  const start = new vscode.Position(match.line, match.character);
  const end = new vscode.Position(match.line, match.character + match.length);
  // Reversed selection, like match walking: the result is selected
  // and the cursor sits at its start.
  editor.selection = new vscode.Selection(end, start);
  editor.revealRange(new vscode.Range(start, end));
}

/**
 * "go to search result 3" / "next search result": re-scan the
 * remembered query, resolve the target against the fresh list,
 * jump and speak file, line and preview. A number past the end
 * jumps nowhere and says how many results there are.
 */
export async function goToSearchResult(
  target: SearchResultTarget,
  speak: SpeakFn,
  language: WsSearchLanguage = 'en',
): Promise<void> {
  if (!lastSearch) {
    await speak(
      language === 'hi'
        ? 'अभी कोई खोज नहीं हुई। पहले बोलिए: पूरे प्रोजेक्ट में login ढूंढो।'
        : 'No workspace search yet. Say search the project for, then the text, first.',
    );
    return;
  }
  const { query } = lastSearch;
  const { matches } = await scanWorkspace(query);
  const step = resolveSearchResultStep(matches.length, lastSearch.index, target);
  if (!step) {
    lastSearch = { query, language, matches };
    if (matches.length === 0) {
      await speak(
        language === 'hi'
          ? `पूरे प्रोजेक्ट में ${query} का अब कोई match नहीं है।`
          : `No matches for ${query} in the project anymore.`,
      );
    } else if (target.kind === 'number') {
      await speak(
        language === 'hi'
          ? `${query} के सिर्फ़ ${matches.length} search results हैं, इसलिए result ${target.number} पर नहीं जा सकता।`
          : `There are only ${matches.length} search results for ${query}, so there is no result ${target.number}. Say go to search result 1.`,
      );
    }
    return;
  }
  lastSearch = { query, language, matches, index: step.index };
  const match = matches[step.index];
  await landOnResult(match);
  await speak(
    formatSearchResultLanding({
      query,
      match,
      index: step.index,
      total: step.total,
      wrapped: step.wrapped,
      language,
    }),
  );
}

export async function nextSearchResult(
  speak: SpeakFn,
  language: WsSearchLanguage = 'en',
): Promise<void> {
  await goToSearchResult({ kind: 'next' }, speak, language);
}

export async function prevSearchResult(
  speak: SpeakFn,
  language: WsSearchLanguage = 'en',
): Promise<void> {
  await goToSearchResult({ kind: 'previous' }, speak, language);
}
