/**
 * Hover / definition / references handlers — VS Code wiring for
 * hoverPure.ts (loop 12, FEATURE AA).
 *
 * The spoken F12 family: "what type is this" reads the hover tooltip
 * (type + docs), "go to definition" jumps like F12, "find
 * references" lists every use with its line like Shift+F12, and
 * "peek definition" reads the definition in place like Alt+F12
 * without moving the cursor. All answers come from the language
 * server already in the editor — no network, no API key. A language
 * with no provider says so plainly instead of failing silently.
 * Asked in Hindi, answers are spoken back in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  PEEK_LINE_LIMIT,
  formatDefinitionJump,
  formatHover,
  formatPeek,
  formatReferences,
  hoverFailure,
  parseHoverContents,
} from './hoverPure';
import type { CodePlace, HoverLanguage, PeekLine } from './hoverPure';

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).pop() ?? fsPath;
}

interface Target {
  word: string;
  uri: vscode.Uri;
  position: vscode.Position;
}

/**
 * What the command acts on: a named symbol (workspace symbol index)
 * or the word under the cursor. Speaks the failure itself and
 * returns undefined when there is nothing to act on.
 */
async function resolveTarget(
  name: string | undefined,
  language: HoverLanguage,
  speak: SpeakFn,
): Promise<Target | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(hoverFailure('noFile', language));
    return undefined;
  }
  const wanted = name?.trim();
  if (wanted) {
    let found: vscode.SymbolInformation[] | undefined;
    try {
      found = await vscode.commands.executeCommand<
        vscode.SymbolInformation[]
      >('vscode.executeWorkspaceSymbolProvider', wanted);
    } catch {
      found = undefined;
    }
    const exact =
      found?.find((s) => s.name.toLowerCase() === wanted.toLowerCase()) ??
      found?.[0];
    if (!exact) {
      await speak(hoverFailure('notFound', language, wanted));
      return undefined;
    }
    return {
      word: exact.name,
      uri: exact.location.uri,
      position: exact.location.range.start,
    };
  }
  const position = editor.selection.active;
  const wordRange = editor.document.getWordRangeAtPosition(position);
  if (!wordRange) {
    await speak(hoverFailure('noWord', language));
    return undefined;
  }
  return {
    word: editor.document.getText(wordRange),
    uri: editor.document.uri,
    position,
  };
}

interface DefinitionPlace extends CodePlace {
  uri: vscode.Uri;
  position: vscode.Position;
}

/** Definition locations, normalising Location and LocationLink. */
async function definitionPlaces(target: Target): Promise<DefinitionPlace[]> {
  let results:
    | (vscode.Location | vscode.LocationLink)[]
    | undefined;
  try {
    results = await vscode.commands.executeCommand<
      (vscode.Location | vscode.LocationLink)[]
    >('vscode.executeDefinitionProvider', target.uri, target.position);
  } catch {
    return [];
  }
  if (!results) {
    return [];
  }
  const places: DefinitionPlace[] = [];
  const seen = new Set<string>();
  for (const result of results) {
    const uri = 'targetUri' in result ? result.targetUri : result.uri;
    const range =
      'targetUri' in result
        ? (result.targetSelectionRange ?? result.targetRange)
        : result.range;
    const key = `${uri.toString()}:${range.start.line}:${range.start.character}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    places.push({
      file: baseName(uri.fsPath),
      line: range.start.line + 1,
      uri,
      position: range.start,
    });
  }
  return places;
}

/** "What type is this" / "read hover" — the tooltip, spoken. */
export async function readHover(
  speak: SpeakFn,
  language: HoverLanguage = 'en',
): Promise<void> {
  const target = await resolveTarget(undefined, language, speak);
  if (!target) {
    return;
  }
  let hovers: vscode.Hover[] | undefined;
  try {
    hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      target.uri,
      target.position,
    );
  } catch {
    hovers = undefined;
  }
  const contents: string[] = [];
  for (const hover of hovers ?? []) {
    for (const content of hover.contents) {
      if (typeof content === 'string') {
        contents.push(content);
      } else if ('value' in content && typeof content.value === 'string') {
        contents.push(content.value);
      }
    }
  }
  await speak(formatHover(target.word, parseHoverContents(contents), language));
}

/** "Go to definition" — F12, with the landing place spoken. */
export async function goToDefinition(
  name: string | undefined,
  speak: SpeakFn,
  language: HoverLanguage = 'en',
): Promise<void> {
  const target = await resolveTarget(name, language, speak);
  if (!target) {
    return;
  }
  const places = await definitionPlaces(target);
  if (places.length === 0) {
    await speak(hoverFailure('noDefinition', language, target.word));
    return;
  }
  const place = places[0];
  const doc = await vscode.workspace.openTextDocument(place.uri);
  const editor = await vscode.window.showTextDocument(doc);
  editor.selection = new vscode.Selection(place.position, place.position);
  editor.revealRange(new vscode.Range(place.position, place.position));
  await speak(formatDefinitionJump(target.word, place, places.length, language));
}

/**
 * "Peek definition" — Alt+F12 by ear: the definition's first lines
 * read aloud, cursor and file left exactly where they were.
 */
export async function peekDefinition(
  name: string | undefined,
  speak: SpeakFn,
  language: HoverLanguage = 'en',
): Promise<void> {
  const target = await resolveTarget(name, language, speak);
  if (!target) {
    return;
  }
  const places = await definitionPlaces(target);
  if (places.length === 0) {
    await speak(hoverFailure('noDefinition', language, target.word));
    return;
  }
  const place = places[0];
  const doc = await vscode.workspace.openTextDocument(place.uri);
  const lines: PeekLine[] = [];
  const start = place.position.line;
  for (
    let i = start;
    i < doc.lineCount && lines.length < PEEK_LINE_LIMIT;
    i++
  ) {
    const text = doc.lineAt(i).text;
    if (lines.length > 0 && text.trim() === '') {
      break;
    }
    lines.push({ line: i + 1, text });
  }
  await speak(formatPeek(target.word, place, lines, language));
}

/** Most documents opened to read reference preview lines. */
const REFERENCE_DOC_LIMIT = 20;

/**
 * "Find references" — Shift+F12 by ear: count, files, the definition
 * named apart, and each use with its line read. Richer than "where
 * is this used" (places only): previews let the listener judge a
 * use without jumping to it.
 */
export async function findReferences(
  name: string | undefined,
  speak: SpeakFn,
  language: HoverLanguage = 'en',
): Promise<void> {
  const target = await resolveTarget(name, language, speak);
  if (!target) {
    return;
  }
  let references: vscode.Location[] | undefined;
  try {
    references = await vscode.commands.executeCommand<vscode.Location[]>(
      'vscode.executeReferenceProvider',
      target.uri,
      target.position,
    );
  } catch {
    references = undefined;
  }
  if (!references || references.length === 0) {
    await speak(hoverFailure('noReferences', language, target.word));
    return;
  }
  const definitions = await definitionPlaces(target);
  const definitionKeys = new Set(
    definitions.map((d) => `${d.uri.toString()}:${d.position.line}`),
  );
  const docs = new Map<string, vscode.TextDocument>();
  const places: CodePlace[] = [];
  for (const ref of references) {
    const key = ref.uri.toString();
    let preview: string | undefined;
    try {
      let doc = docs.get(key);
      if (!doc && docs.size < REFERENCE_DOC_LIMIT) {
        doc = await vscode.workspace.openTextDocument(ref.uri);
        docs.set(key, doc);
      }
      if (doc && ref.range.start.line < doc.lineCount) {
        preview = doc.lineAt(ref.range.start.line).text.trim();
      }
    } catch {
      preview = undefined;
    }
    places.push({
      file: baseName(ref.uri.fsPath),
      line: ref.range.start.line + 1,
      preview,
      isDefinition: definitionKeys.has(`${key}:${ref.range.start.line}`),
    });
  }
  await speak(formatReferences(target.word, places, language));
}
