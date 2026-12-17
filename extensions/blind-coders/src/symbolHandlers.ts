/**
 * Symbol navigation handlers — VS Code wiring for symbolNavPure.ts.
 *
 * "List functions", "list classes", "go to function fetch user",
 * "next / previous function", and the spoken file outline. Symbols
 * come from VS Code's document-symbol provider (the language server
 * already in the editor); when a language has no provider, a small
 * regex scan of the file's lines stands in so navigation still works
 * offline and in plain files. No network, no API key.
 *
 * "Next function" prefers the active sonified map when one is playing
 * for this file (that walk has its own position); with no map it
 * steps directly from the cursor, so the command never refuses.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import { documentSymbols } from './understand';
import { formatOutline } from './understandPure';
import type { OutlineEntry } from './understandPure';
import * as sonify from './sonifyHandlers';
import {
  describeNavSymbol,
  findSymbolMatches,
  formatSymbolList,
  nextSymbolAfter,
  prevSymbolBefore,
  scanSymbolsFromLines,
  scoreSymbolMatch,
  symbolsInGroup,
} from './symbolNavPure';
import type { NavSymbol, SymbolGroup } from './symbolNavPure';

const KIND_LABELS: Record<number, string> = {
  [vscode.SymbolKind.File]: 'file',
  [vscode.SymbolKind.Module]: 'module',
  [vscode.SymbolKind.Namespace]: 'namespace',
  [vscode.SymbolKind.Package]: 'package',
  [vscode.SymbolKind.Class]: 'class',
  [vscode.SymbolKind.Method]: 'method',
  [vscode.SymbolKind.Property]: 'property',
  [vscode.SymbolKind.Field]: 'field',
  [vscode.SymbolKind.Constructor]: 'constructor',
  [vscode.SymbolKind.Enum]: 'enum',
  [vscode.SymbolKind.Interface]: 'interface',
  [vscode.SymbolKind.Function]: 'function',
  [vscode.SymbolKind.Variable]: 'variable',
  [vscode.SymbolKind.Constant]: 'constant',
  [vscode.SymbolKind.String]: 'string',
  [vscode.SymbolKind.Number]: 'number',
  [vscode.SymbolKind.Boolean]: 'boolean',
  [vscode.SymbolKind.Array]: 'array',
  [vscode.SymbolKind.Object]: 'object',
  [vscode.SymbolKind.Key]: 'key',
  [vscode.SymbolKind.Null]: 'null',
  [vscode.SymbolKind.EnumMember]: 'enum member',
  [vscode.SymbolKind.Struct]: 'struct',
  [vscode.SymbolKind.Event]: 'event',
  [vscode.SymbolKind.Operator]: 'operator',
  [vscode.SymbolKind.TypeParameter]: 'type parameter',
};

function kindLabel(kind: vscode.SymbolKind): string {
  return KIND_LABELS[kind] ?? 'symbol';
}

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).pop() ?? fsPath;
}

function editorLines(editor: vscode.TextEditor): string[] {
  const lines: string[] = [];
  for (let i = 0; i < editor.document.lineCount; i++) {
    lines.push(editor.document.lineAt(i).text);
  }
  return lines;
}

function flattenProviderSymbols(
  symbols: (vscode.DocumentSymbol | vscode.SymbolInformation)[],
  container: string | undefined,
  out: NavSymbol[],
): void {
  for (const symbol of symbols) {
    if ('children' in symbol) {
      out.push({
        name: symbol.name,
        kindLabel: kindLabel(symbol.kind),
        line: symbol.range.start.line + 1,
        container,
      });
      flattenProviderSymbols(symbol.children, symbol.name, out);
    } else {
      out.push({
        name: symbol.name,
        kindLabel: kindLabel(symbol.kind),
        line: symbol.location.range.start.line + 1,
        container: symbol.containerName || container,
      });
    }
  }
}

/**
 * Every navigable symbol in the editor's file: provider symbols when
 * the language offers them, otherwise the line scan. Sorted by line.
 */
export async function collectNavSymbols(
  editor: vscode.TextEditor,
): Promise<NavSymbol[]> {
  const provided = await documentSymbols(editor.document.uri);
  const flat: NavSymbol[] = [];
  if (provided && provided.length > 0) {
    flattenProviderSymbols(provided, undefined, flat);
  }
  const symbols = flat.length > 0 ? flat : scanSymbolsFromLines(editorLines(editor));
  return symbols.sort((a, b) => a.line - b.line || a.name.localeCompare(b.name));
}

function toOutlineEntry(
  symbol: vscode.DocumentSymbol | vscode.SymbolInformation,
): OutlineEntry {
  if ('children' in symbol) {
    return {
      name: symbol.name,
      kindLabel: kindLabel(symbol.kind),
      line: symbol.range.start.line + 1,
      children: symbol.children.map(toOutlineEntry),
    };
  }
  return {
    name: symbol.name,
    kindLabel: kindLabel(symbol.kind),
    line: symbol.location.range.start.line + 1,
    children: [],
  };
}

/**
 * "What's in this file?" / "file outline" — the whole outline spoken,
 * nested kinds and line numbers, with the scan as fallback when the
 * language has no symbol provider.
 */
export async function spokenFileOutline(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const fileName = baseName(editor.document.fileName);
  const provided = await documentSymbols(editor.document.uri);
  if (provided && provided.length > 0) {
    await speak(formatOutline(provided.map(toOutlineEntry), fileName));
    return;
  }
  const scanned = scanSymbolsFromLines(editorLines(editor));
  if (scanned.length === 0) {
    await speak(`No symbols found in ${fileName}.`);
    return;
  }
  await speak(
    formatOutline(
      scanned.map((s) => ({
        name: s.name,
        kindLabel: s.kindLabel,
        line: s.line,
        children: [],
      })),
      fileName,
    ),
  );
}

/** "List functions" / "list classes" — one group only, with lines. */
export async function listSymbols(
  group: SymbolGroup,
  speak: SpeakFn,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const symbols = await collectNavSymbols(editor);
  await speak(
    formatSymbolList(symbols, group, baseName(editor.document.fileName)),
  );
}

function jumpTo(editor: vscode.TextEditor, symbol: NavSymbol): void {
  const pos = new vscode.Position(symbol.line - 1, 0);
  editor.selection = new vscode.Selection(pos, pos);
  editor.revealRange(new vscode.Range(pos, pos));
}

/**
 * "Go to function fetch user" / "go to class User" / "go to symbol X".
 * Spoken names match camelCase and snake_case names; a kind word
 * restricts the search to that group. When the name exists only in
 * the other group, say so instead of a bare "not found".
 */
export async function goToNamedSymbol(
  name: string,
  group: SymbolGroup | undefined,
  speak: SpeakFn,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const fileName = baseName(editor.document.fileName);
  const symbols = await collectNavSymbols(editor);
  if (symbols.length === 0) {
    await speak(`No symbols found in ${fileName}.`);
    return;
  }
  const matches = findSymbolMatches(symbols, name, group);
  if (matches.length === 0) {
    if (group) {
      const other = findSymbolMatches(symbols, name);
      if (other.length > 0) {
        const found = other[0];
        await speak(
          `No ${group} named ${name} in ${fileName}. There is a ` +
            `${describeNavSymbol(found)}. Say go to ${found.kindLabel} ` +
            `${found.name} to jump to it.`,
        );
        return;
      }
      await speak(
        `No ${group} named ${name} found in ${fileName}. ` +
          `Say list ${group === 'class' ? 'classes' : 'functions'} to hear them.`,
      );
      return;
    }
    await speak(`No symbol named ${name} found in ${fileName}.`);
    return;
  }
  const target = matches[0];
  jumpTo(editor, target);
  const topScore = scoreSymbolMatch(name, target.name);
  const tied = matches.filter(
    (m) => scoreSymbolMatch(name, m.name) === topScore,
  );
  if (tied.length > 1) {
    const others = tied
      .slice(1, 4)
      .map((m) => `${m.name}, line ${m.line}`)
      .join('; ');
    await speak(
      `Jumped to ${target.name}, line ${target.line}. ` +
        `${tied.length} symbols match ${name}; the others are ${others}. ` +
        `Say next function to move through them.`,
    );
    return;
  }
  await speak(`Jumped to ${target.name}, line ${target.line}.`);
}

/**
 * "Next / previous function" — walk the sonified map when one is
 * active for this file, otherwise step from the cursor through the
 * file's functions and methods.
 */
export async function stepSymbol(
  group: SymbolGroup,
  direction: 1 | -1,
  speak: SpeakFn,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  if (group === 'function' && sonify.hasActiveMapFor(editor.document.uri.toString())) {
    if (direction === 1) {
      await sonify.nextSonifiedFunction(speak);
    } else {
      await sonify.prevSonifiedFunction(speak);
    }
    return;
  }
  const fileName = baseName(editor.document.fileName);
  const symbols = await collectNavSymbols(editor);
  const functions = symbolsInGroup(symbols, group);
  if (functions.length === 0) {
    await speak(`No ${group === 'class' ? 'classes' : 'functions'} found in ${fileName}.`);
    return;
  }
  const cursorLine = editor.selection.active.line + 1;
  const step =
    direction === 1
      ? nextSymbolAfter(symbols, group, cursorLine)
      : prevSymbolBefore(symbols, group, cursorLine);
  if (!step) {
    if (direction === 1) {
      const last = functions[functions.length - 1];
      await speak(`Already at the last ${group}: ${last.name}, line ${last.line}.`);
    } else if (cursorLine <= functions[0].line) {
      const first = functions[0];
      await speak(
        cursorLine === first.line
          ? `Already at the first ${group}: ${first.name}, line ${first.line}.`
          : `No ${group} above the cursor. The first ${group} is ` +
              `${first.name}, line ${first.line}. Say next ${group} to go to it.`,
      );
    }
    return;
  }
  jumpTo(editor, step.symbol);
  const kind =
    step.symbol.kindLabel.charAt(0).toUpperCase() +
    step.symbol.kindLabel.slice(1);
  const where = step.symbol.container ? ` in ${step.symbol.container}` : '';
  await speak(
    `${kind} ${step.position} of ${step.total}: ${step.symbol.name}${where}, ` +
      `line ${step.symbol.line}.`,
  );
}
