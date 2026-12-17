/**
 * Fold/unfold by voice — VS Code handler (loop 12, FEATURE Z).
 *
 * "Fold this function / this block / all", the unfold twins, toggle,
 * and "what is folded?" spoken back. Folding itself is VS Code's own
 * (editor.fold / editor.unfold / editor.foldAll / editor.unfoldAll),
 * so the visual state, keyboard shortcuts and screen-reader folding
 * announcements all agree with what voice did. The foldable ranges
 * come from the language's folding-range provider when it answers,
 * else the brace/indentation/#region scan in foldPure.ts — the same
 * fallback honesty as select-this-function: the spoken span is the
 * span that folded, never a guess.
 *
 * The cursor lands on the folded header line, so "where am i" and
 * read-line agree with the confirmation. Folding a region voice
 * already folded says so instead of running editor.fold again (in
 * VS Code a second fold at a folded header folds the parent — the
 * opposite of what was asked). What voice folded is remembered in
 * foldTracker because the API cannot report folded state; see
 * foldPure.ts for what that list can and cannot claim.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  FoldTracker,
  foldLabelForHeader,
  foldRegionStartingAt,
  formatFoldAllResult,
  formatFoldResult,
  formatFoldedList,
  innermostFoldRegion,
  isFoldable,
  normalizeFoldRegions,
  scanFoldableRegions,
} from './foldPure';
import type { FoldLanguage, FoldRegion, FoldScope } from './foldPure';
import {
  findBlockRange,
  findFunctionRange,
  functionNameOnLine,
} from './selectEditPure';
import { findSymbolMatches, normalizeSpokenName } from './symbolNavPure';
import type { NavSymbol } from './symbolNavPure';
import { documentSymbols, enclosingSymbol } from './understand';

/** Regions this extension folded, per document (see foldPure.ts). */
export const foldTracker = new FoldTracker();

function allLines(doc: vscode.TextDocument): string[] {
  const lines: string[] = [];
  for (let i = 0; i < doc.lineCount; i++) {
    lines.push(doc.lineAt(i).text);
  }
  return lines;
}

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).pop() ?? fsPath;
}

async function editorOrSpeak(
  speak: SpeakFn,
  language: FoldLanguage,
): Promise<vscode.TextEditor | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(
      language === 'hi' ? 'कोई फ़ाइल खुली नहीं है।' : 'No file is open.',
    );
    return undefined;
  }
  return editor;
}

/**
 * Foldable regions for this document: the language provider's ranges
 * when it returns any, else the text scan. Provider ranges win
 * because they are exactly what editor.fold will hide.
 */
async function foldableRegions(
  editor: vscode.TextEditor,
  lines: string[],
): Promise<FoldRegion[]> {
  try {
    const provided = await vscode.commands.executeCommand<
      vscode.FoldingRange[] | undefined
    >('vscode.executeFoldingRangeProvider', editor.document.uri);
    if (provided && provided.length > 0) {
      const regions = normalizeFoldRegions(
        provided.map((range) => ({ start: range.start, end: range.end })),
        lines,
      );
      if (regions.length > 0) {
        return regions;
      }
    }
  } catch {
    // No provider for this language: the scan below is the answer.
  }
  return scanFoldableRegions(lines);
}

/** Prefer the provider region headed at `start`; else build one. */
function regionAt(
  regions: FoldRegion[],
  start: number,
  end: number,
  label?: string,
): FoldRegion {
  const provided = foldRegionStartingAt(regions, start);
  if (provided) {
    return label ? { ...provided, label } : provided;
  }
  return { start, end, label };
}

interface FunctionTarget {
  region: FoldRegion;
  name: string;
}

function flattenFunctionSymbols(
  symbols: (vscode.DocumentSymbol | vscode.SymbolInformation)[],
): { name: string; start: number; end: number }[] {
  const found: { name: string; start: number; end: number }[] = [];
  const visit = (symbol: vscode.DocumentSymbol): void => {
    if (
      symbol.kind === vscode.SymbolKind.Function ||
      symbol.kind === vscode.SymbolKind.Method ||
      symbol.kind === vscode.SymbolKind.Constructor
    ) {
      found.push({
        name: symbol.name,
        start: symbol.range.start.line,
        end: symbol.range.end.line,
      });
    }
    for (const child of symbol.children) {
      visit(child);
    }
  };
  for (const symbol of symbols) {
    if ('children' in symbol) {
      visit(symbol);
    }
  }
  return found;
}

/**
 * The named function ("fold function login", "fold the fetch user
 * function"): symbol provider first, signature scan as fallback.
 * Several equally good matches are named back, never guessed between.
 */
async function namedFunction(
  editor: vscode.TextEditor,
  lines: string[],
  regions: FoldRegion[],
  query: string,
  speak: SpeakFn,
  language: FoldLanguage,
): Promise<FunctionTarget | undefined> {
  const symbols = await documentSymbols(editor.document.uri);
  const functions = symbols ? flattenFunctionSymbols(symbols) : [];
  if (functions.length > 0) {
    const nav: NavSymbol[] = functions.map((fn) => ({
      name: fn.name,
      kindLabel: 'function',
      line: fn.start + 1,
    }));
    const matches = findSymbolMatches(nav, query, 'function');
    const exact = matches.filter(
      (match) => normalizeSpokenName(match.name) === normalizeSpokenName(query),
    );
    const pool = exact.length > 0 ? exact : matches;
    if (pool.length > 1 && pool[0].name === pool[1].name) {
      const places = pool
        .slice(0, 4)
        .map((match) => `${match.name} at line ${match.line}`)
        .join(', ');
      await speak(
        language === 'hi'
          ? `कई फंक्शन मिले: ${places}। कर्सर उस फंक्शन में ले जाकर "इस फंक्शन को फोल्ड करो" कहो।`
          : `Several functions match: ${places}. Move the cursor into one and say "fold this function".`,
      );
      return undefined;
    }
    if (pool.length > 0) {
      const chosen = functions.find(
        (fn) => fn.name === pool[0].name && fn.start + 1 === pool[0].line,
      );
      if (chosen) {
        return {
          name: chosen.name,
          region: regionAt(regions, chosen.start, chosen.end, `function ${chosen.name}`),
        };
      }
    }
  }
  // Signature scan fallback (no provider, or it knew no such name).
  const wanted = normalizeSpokenName(query);
  for (let i = 0; i < lines.length; i++) {
    const name = functionNameOnLine(lines[i]);
    if (name && normalizeSpokenName(name) === wanted) {
      const found = findFunctionRange(lines, i);
      if (found) {
        return {
          name,
          region: regionAt(regions, found.range.start, found.range.end, `function ${name}`),
        };
      }
    }
  }
  await speak(
    language === 'hi'
      ? `${baseName(editor.document.fileName)} में "${query}" नाम का फंक्शन नहीं मिला।`
      : `No function matching "${query}" in ${baseName(editor.document.fileName)}.`,
  );
  return undefined;
}

/** The function at the cursor: symbol provider, else signature scan. */
async function functionAtCursor(
  editor: vscode.TextEditor,
  lines: string[],
  regions: FoldRegion[],
): Promise<FunctionTarget | undefined> {
  const cursor = editor.selection.active;
  const symbols = await documentSymbols(editor.document.uri);
  const symbol = symbols ? enclosingSymbol(symbols, cursor, true) : undefined;
  if (symbol) {
    return {
      name: symbol.name,
      region: regionAt(
        regions,
        symbol.range.start.line,
        symbol.range.end.line,
        `function ${symbol.name}`,
      ),
    };
  }
  const found = findFunctionRange(lines, cursor.line);
  if (!found) {
    return undefined;
  }
  return {
    name: found.name,
    region: regionAt(regions, found.range.start, found.range.end, `function ${found.name}`),
  };
}

function moveCursorToHeader(editor: vscode.TextEditor, line: number): void {
  const position = new vscode.Position(line, 0);
  editor.selection = new vscode.Selection(position, position);
  editor.revealRange(new vscode.Range(position, position));
}

/** Fold or unfold one region and speak exactly what happened. */
async function applyFold(
  editor: vscode.TextEditor,
  lines: string[],
  action: 'fold' | 'unfold',
  region: FoldRegion,
  speak: SpeakFn,
  language: FoldLanguage,
): Promise<void> {
  const uri = editor.document.uri.toString();
  const labelled: FoldRegion = {
    ...region,
    label: region.label ?? foldLabelForHeader(lines[region.start] ?? ''),
  };
  if (!isFoldable(labelled)) {
    await speak(
      language === 'hi'
        ? `${labelled.label} एक ही लाइन का है, फोल्ड करने को कुछ नहीं है।`
        : `${labelled.label} is one line — there is nothing to fold.`,
    );
    return;
  }
  if (action === 'fold' && foldTracker.isFolded(uri, labelled.start)) {
    moveCursorToHeader(editor, labelled.start);
    await speak(formatFoldResult('fold', labelled, language, true));
    return;
  }
  moveCursorToHeader(editor, labelled.start);
  await vscode.commands.executeCommand(
    action === 'fold' ? 'editor.fold' : 'editor.unfold',
  );
  if (action === 'fold') {
    foldTracker.record(uri, [labelled], lines);
  } else {
    foldTracker.remove(uri, labelled.start);
  }
  await speak(formatFoldResult(action, labelled, language));
}

/**
 * "Fold/unfold this function / this block / all / here", with an
 * optional function name. The one entry point voice and the Command
 * Palette share.
 */
export async function foldOrUnfold(
  action: 'fold' | 'unfold',
  scope: FoldScope,
  speak: SpeakFn,
  options: { name?: string; language?: FoldLanguage } = {},
): Promise<void> {
  const language = options.language ?? 'en';
  const editor = await editorOrSpeak(speak, language);
  if (!editor) {
    return;
  }
  const lines = allLines(editor.document);
  const fileName = baseName(editor.document.fileName);
  const regions = await foldableRegions(editor, lines);

  if (scope === 'all') {
    if (action === 'fold') {
      if (regions.length === 0) {
        await speak(
          language === 'hi'
            ? `${fileName} में फोल्ड करने लायक कोई हिस्सा नहीं है।`
            : `Nothing foldable in ${fileName}.`,
        );
        return;
      }
      await vscode.commands.executeCommand('editor.foldAll');
      foldTracker.record(editor.document.uri.toString(), regions, lines);
      await speak(formatFoldAllResult('fold', regions.length, fileName, language));
      return;
    }
    const tracked = foldTracker.list(editor.document.uri.toString()).length;
    await vscode.commands.executeCommand('editor.unfoldAll');
    foldTracker.clear(editor.document.uri.toString());
    if (tracked === 0) {
      await speak(
        language === 'hi'
          ? `${fileName} में सब खोला।`
          : `Unfolded everything in ${fileName}.`,
      );
      return;
    }
    await speak(formatFoldAllResult('unfold', tracked, fileName, language));
    return;
  }

  let region: FoldRegion | undefined;
  if (scope === 'function') {
    const target = options.name
      ? await namedFunction(editor, lines, regions, options.name, speak, language)
      : await functionAtCursor(editor, lines, regions);
    if (!target) {
      if (!options.name) {
        await speak(
          language === 'hi'
            ? 'कर्सर किसी फंक्शन में नहीं है। कर्सर फंक्शन के अंदर ले जाकर फिर कहो।'
            : 'The cursor is not inside a function. Move into one, then ask again.',
        );
      }
      return;
    }
    region = target.region;
  } else if (scope === 'block') {
    const block = findBlockRange(lines, editor.selection.active.line);
    if (!block) {
      await speak(
        language === 'hi'
          ? 'कर्सर के आसपास कोई ब्लॉक नहीं मिला। किसी फंक्शन, इफ या लूप के अंदर जाकर फिर कहो।'
          : 'I could not find a block around the cursor. Move inside a function, an if, or a loop, then ask again.',
      );
      return;
    }
    region = regionAt(regions, block.start, block.end);
  } else {
    // Here: the innermost foldable region at the cursor. When
    // unfolding, a tracked fold headed at the cursor wins — its body
    // is hidden, so the cursor sits on its header, inside whatever
    // region encloses that too.
    const cursorLine = editor.selection.active.line;
    const trackedHere = foldTracker
      .list(editor.document.uri.toString())
      .find((fold) => fold.start === cursorLine);
    region =
      (action === 'unfold' ? trackedHere : undefined) ??
      innermostFoldRegion(regions, cursorLine) ??
      trackedHere;
    if (!region) {
      await speak(
        language === 'hi'
          ? 'यहाँ फोल्ड करने लायक कुछ नहीं है। कर्सर किसी फंक्शन या ब्लॉक में ले जाओ।'
          : 'Nothing foldable here. Move the cursor into a function or block first.',
      );
      return;
    }
  }

  await applyFold(editor, lines, action, region, speak, language);
}

/** "Toggle fold" — fold the region here, or unfold it if voice folded it. */
export async function toggleFoldHere(
  speak: SpeakFn,
  language: FoldLanguage = 'en',
): Promise<void> {
  const editor = await editorOrSpeak(speak, language);
  if (!editor) {
    return;
  }
  const lines = allLines(editor.document);
  const regions = await foldableRegions(editor, lines);
  const cursorLine = editor.selection.active.line;
  const trackedHere = foldTracker
    .list(editor.document.uri.toString())
    .find((fold) => fold.start === cursorLine);
  const region = trackedHere ?? innermostFoldRegion(regions, cursorLine);
  if (!region) {
    await speak(
      language === 'hi'
        ? 'यहाँ फोल्ड करने लायक कुछ नहीं है। कर्सर किसी फंक्शन या ब्लॉक में ले जाओ।'
        : 'Nothing foldable here. Move the cursor into a function or block first.',
    );
    return;
  }
  const action = foldTracker.isFolded(
    editor.document.uri.toString(),
    region.start,
  )
    ? 'unfold'
    : 'fold';
  await applyFold(editor, lines, action, region, speak, language);
}

/** "What is folded?" — the spoken list of voice-folded regions. */
export async function listFoldedRegions(
  speak: SpeakFn,
  language: FoldLanguage = 'en',
): Promise<void> {
  const editor = await editorOrSpeak(speak, language);
  if (!editor) {
    return;
  }
  const lines = allLines(editor.document);
  const uri = editor.document.uri.toString();
  const dropped = foldTracker.prune(uri, lines);
  const regions = foldTracker.list(uri);
  const spoken = formatFoldedList(
    regions,
    baseName(editor.document.fileName),
    language,
  );
  if (dropped > 0) {
    await speak(
      spoken +
        (language === 'hi'
          ? ` ${dropped} पुराने फोल्ड अब इस फ़ाइल से मेल नहीं खाते, इसलिए सूची से हटाए।`
          : ` ${dropped} older ${dropped === 1 ? 'fold' : 'folds'} no longer matched this file and ${dropped === 1 ? 'was' : 'were'} dropped from the list.`),
    );
    return;
  }
  await speak(spoken);
}
