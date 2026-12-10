/**
  * "Understand" handlers — Phase 3 stream.
  *
  * Spoken file outlines, deterministic function explanations, workspace
  * usage search, and plain-language error explanations. The deterministic
  * path uses only VS Code's own providers
  * (document symbols, hover, references, workspace symbols, diagnostics)
  * plus local text rules. No LLM, no network, no API key is involved —
  * the function explanation says so aloud, because a listener cannot
  * tell from the words alone whether an answer came from an AI. The Muse
  * commands use the same editor context and readback to request AI explanations.
  *
  * Pure helpers (outline formatting, code-structure counting, markdown
  * stripping, usage formatting) live in understandPure.ts, which never
  * imports 'vscode', so they are unit-testable with plain node; this
  * module is the VS Code wiring that calls them.
  */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import { explainErrorMessage, formatExplanation } from './errorExplanations';
import { MUSE_KEY_NEEDED, requestMuseExplanation } from './museExplain';
import {
  formatOutline,
  formatStructureSummary,
  formatUsages,
  stripMarkdown,
  summarizeCodeStructure,
} from './understandPure';
import type { OutlineEntry, UsageLocation } from './understandPure';

export const MUSE_API_KEY_SECRET = 'blindCoders.museApiKey';

// ---------------------------------------------------------------------------
// VS Code wiring
// ---------------------------------------------------------------------------

const SYMBOL_KIND_LABELS: Record<number, string> = {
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
  return SYMBOL_KIND_LABELS[kind] ?? 'symbol';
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

async function documentSymbols(
  uri: vscode.Uri,
): Promise<(vscode.DocumentSymbol | vscode.SymbolInformation)[] | undefined> {
  return vscode.commands.executeCommand<
    (vscode.DocumentSymbol | vscode.SymbolInformation)[]
  >('vscode.executeDocumentSymbolProvider', uri);
}

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).pop() ?? fsPath;
}

/** "What's in this file?" — list the file's symbols with line numbers. */
export async function fileOutline(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const symbols = await documentSymbols(editor.document.uri);
  if (!symbols || symbols.length === 0) {
    await speak(`No symbols found in ${baseName(editor.document.fileName)}.`);
    return;
  }
  await speak(
    formatOutline(symbols.map(toOutlineEntry), baseName(editor.document.fileName)),
  );
}

/**
  * Smallest symbol whose range contains `position`, preferring functions
  * and methods when several nest at the same spot.
  */
function enclosingSymbol(
  symbols: (vscode.DocumentSymbol | vscode.SymbolInformation)[],
  position: vscode.Position,
  functionsOnly = false,
): vscode.DocumentSymbol | undefined {
  let best: vscode.DocumentSymbol | undefined;
  let bestSpan = Number.POSITIVE_INFINITY;
  const visit = (symbol: vscode.DocumentSymbol): void => {
    if (
      symbol.range.start.line <= position.line &&
      position.line <= symbol.range.end.line
    ) {
      if (!functionsOnly || (isFunctionLike(symbol) && symbol.range.contains(position))) {
        const span = symbol.range.end.line - symbol.range.start.line;
        if (
          span < bestSpan ||
          (span === bestSpan && isFunctionLike(symbol) && (!best || !isFunctionLike(best)))
        ) {
          best = symbol;
          bestSpan = span;
        }
      }
      for (const child of symbol.children) {
        visit(child);
      }
    }
  };
  for (const symbol of symbols) {
    if ('children' in symbol) {
      visit(symbol);
    }
  }
  return best;
}

function isFunctionLike(symbol: vscode.DocumentSymbol): boolean {
  return symbol.kind === vscode.SymbolKind.Function ||
    symbol.kind === vscode.SymbolKind.Method ||
    symbol.kind === vscode.SymbolKind.Constructor;
}

/** Pull the plain text out of hover contents (MarkdownString or string). */
function hoverText(hovers: vscode.Hover[] | undefined): string {
  if (!hovers) {
    return '';
  }
  const parts: string[] = [];
  for (const hover of hovers) {
    for (const content of hover.contents) {
      if (typeof content === 'string') {
        parts.push(content);
      } else if ('value' in content && typeof content.value === 'string') {
        parts.push(content.value);
      }
    }
  }
  return stripMarkdown(parts.join(' ').trim());
}

/** "Explain this function" — signature, hover docs and local structure. */
export async function explainFunction(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const doc = editor.document;
  const position = editor.selection.active;
  const symbols = await documentSymbols(doc.uri);
  const symbol = symbols ? enclosingSymbol(symbols, position) : undefined;
  if (!symbol) {
    await speak(
      'Move the cursor inside a function, then ask again — I could not find a function here.',
    );
    return;
  }
  const startLine = symbol.range.start.line;
  const endLine = symbol.range.end.line;
  // Signature: first non-empty line, plus continuations until the body
  // opens (or three lines, whichever comes first).
  const signatureLines: string[] = [];
  for (let i = startLine; i <= endLine && signatureLines.length < 3; i++) {
    const text = doc.lineAt(i).text.trim();
    if (!text) {
      continue;
    }
    signatureLines.push(text);
    if (text.includes('{') || text.endsWith(':')) {
      break;
    }
  }
  const signature = signatureLines.join(' ').slice(0, 140);
  // Structure scan is capped so a very long function stays quick.
  const scanned: string[] = [];
  for (let i = startLine; i <= endLine && scanned.length < 500; i++) {
    scanned.push(doc.lineAt(i).text);
  }
  const structure = summarizeCodeStructure(scanned);
  const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
    'vscode.executeHoverProvider',
    doc.uri,
    position,
  );
  const docs = hoverText(hovers);
  const docsPart = docs
    ? `Documentation says: ${docs}.`
    : 'No documentation found for this function.';
  await speak(
    `${kindLabel(symbol.kind)} ${symbol.name}, lines ${startLine + 1} to ${endLine + 1}. ` +
      `Signature: ${signature}. ${docsPart} ` +
      `${formatStructureSummary(structure)} ` +
      `This explanation is built from the code and documentation on your machine — no AI or network was used.`,
  );
}

/** "Where is this used?" — references for the symbol at the cursor or named. */
export async function findUsages(name: string | undefined, speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const doc = editor.document;
  let uri = doc.uri;
  let position = editor.selection.active;
  let symbolName = name?.trim() ?? '';
  if (symbolName) {
    const found = await vscode.commands.executeCommand<
      vscode.SymbolInformation[]
    >('vscode.executeWorkspaceSymbolProvider', symbolName);
    const exact =
      found?.find((s) => s.name.toLowerCase() === symbolName.toLowerCase()) ??
      found?.[0];
    if (!exact) {
      await speak(`No symbol named ${symbolName} found in the workspace.`);
      return;
    }
    symbolName = exact.name;
    uri = exact.location.uri;
    position = exact.location.range.start;
  } else {
    const wordRange = doc.getWordRangeAtPosition(position);
    if (!wordRange) {
      await speak(
        'Put the cursor on a symbol, or say where is, then the name.',
      );
      return;
    }
    symbolName = doc.getText(wordRange);
  }
  const references = await vscode.commands.executeCommand<vscode.Location[]>(
    'vscode.executeReferenceProvider',
    uri,
    position,
  );
  if (!references || references.length === 0) {
    await speak(`${symbolName} is not used anywhere else in the workspace.`);
    return;
  }
  const seen = new Set<string>();
  const locations: UsageLocation[] = [];
  for (const ref of references) {
    // The definition itself is a reference too; the question is where
    // the symbol is *used*, so leave it out.
    if (
      ref.uri.toString() === uri.toString() &&
      ref.range.start.line === position.line
    ) {
      continue;
    }
    const key = `${ref.uri.toString()}:${ref.range.start.line}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    locations.push({
      file: baseName(ref.uri.fsPath),
      line: ref.range.start.line + 1,
    });
  }
  locations.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  await speak(formatUsages(symbolName, locations));
}

/**
  * "What does this error mean?" — plain-language explanation of the
  * diagnostic at the cursor (or the first one in the file).
  */
export async function explainError(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const diagnostic = currentDiagnostic(editor);
  if (!diagnostic) {
    await speak(NO_DIAGNOSTIC);
    return;
  }
  const line = diagnostic.range.start.line + 1;
  const explanation = explainErrorMessage(diagnostic.message);
  if (!explanation) {
    await speak(
      `I don't have a plain-language explanation for this error yet. ` +
        `The error says, line ${line}: ${diagnostic.message}`,
    );
    return;
  }
  await speak(`Line ${line}. ${formatExplanation(explanation, diagnostic.message)}`);
}

const NO_DIAGNOSTIC = 'No problems in this file, so there is no error to explain.';

function currentDiagnostic(editor: vscode.TextEditor): vscode.Diagnostic | undefined {
  const diagnostics = [...vscode.languages.getDiagnostics(editor.document.uri)].sort(
    (a, b) =>
      a.range.start.line - b.range.start.line ||
      a.range.start.character - b.range.start.character,
  );
  const line = editor.selection.active.line;
  return diagnostics.find(
    (d) => d.range.start.line <= line && line <= d.range.end.line,
  ) ?? diagnostics[0];
}

export async function explainWithMuse(
  kind: 'code' | 'error',
  speak: SpeakFn,
  secrets?: vscode.SecretStorage,
): Promise<void> {
  let apiKey: string | undefined;
  try {
    apiKey = (await secrets?.get(MUSE_API_KEY_SECRET))?.trim();
  } catch {
    await speak('Could not read the Muse API key from secure storage.');
    return;
  }
  if (!apiKey) {
    const fallback = kind === 'error' ? explainError : explainFunction;
    await fallback((text) => speak(`${MUSE_KEY_NEEDED} ${text}`));
    return;
  }

  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const { document, selection } = editor;
  let code: string;
  let diagnosticMessage: string | undefined;
  if (kind === 'error') {
    const diagnostic = currentDiagnostic(editor);
    if (!diagnostic) {
      await speak(NO_DIAGNOSTIC);
      return;
    }
    const startLine = Math.max(0, diagnostic.range.start.line - 5);
    const endLine = Math.min(document.lineCount - 1, diagnostic.range.start.line + 5);
    code = document.getText(new vscode.Range(
      new vscode.Position(startLine, 0),
      document.lineAt(endLine).range.end,
    ));
    diagnosticMessage = diagnostic.message;
  } else if (!selection.isEmpty) {
    code = document.getText(selection);
  } else {
    const symbols = await documentSymbols(document.uri);
    const symbol = enclosingSymbol(symbols ?? [], selection.active, true);
    if (!symbol) {
      await speak('Select code or move the cursor inside a function to ask Muse.');
      return;
    }
    code = document.getText(symbol.range);
  }

  const config = vscode.workspace.getConfiguration('blindCoders');
  await speak(await requestMuseExplanation({
    apiKey,
    model: config.get<string>('museModel'),
    baseUrl: config.get<string>('museBaseUrl'),
  }, { code, diagnostic: diagnosticMessage }));
}
