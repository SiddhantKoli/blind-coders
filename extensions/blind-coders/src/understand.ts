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
import {
  nearestError,
  pickCurrentError,
  severityFromVscode,
  severityLabel,
} from './errorNavPure';
import type { ErrorItem } from './errorNavPure';
import { requestMuseExplanation, requestMuseFollowUp } from './museExplain';
import { MUSE_API_KEY_SECRET, aiUnavailableMessage, resolveAiSettings } from './aiProvider';

export { MUSE_API_KEY_SECRET };
import {
  extractErrorSymbol,
  extractLeadingComment,
  findSymbolOccurrences,
  formatRetrievalHits,
  formatSymbolOccurrences,
  retrieve,
} from './retrieval';
import type { RetrievalDoc } from './retrieval';
import {
  formatOutline,
  formatStructureSummary,
  formatUsages,
  stripMarkdown,
  summarizeCodeStructure,
} from './understandPure';
import type { OutlineEntry, UsageLocation } from './understandPure';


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

export async function documentSymbols(
  uri: vscode.Uri,
): Promise<(vscode.DocumentSymbol | vscode.SymbolInformation)[] | undefined> {
  return vscode.commands.executeCommand<
    (vscode.DocumentSymbol | vscode.SymbolInformation)[]
  >('vscode.executeDocumentSymbolProvider', uri);
}

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).pop() ?? fsPath;
}

// ---------------------------------------------------------------------------
// Offline retrieval — grounds explanations in the workspace itself.
// ---------------------------------------------------------------------------

/** Read a whole document as text (full-range getText). */
async function readDocText(uri: vscode.Uri): Promise<string> {
  const doc = await vscode.workspace.openTextDocument(uri);
  const last = doc.lineAt(doc.lineCount - 1);
  return doc.getText(
    new vscode.Range(new vscode.Position(0, 0), last.range.end),
  );
}

/**
 * README files as retrieval docs, one paragraph per doc, so a hit can
 * name the file and roughly the line. Capped at 3 READMEs / 20
 * paragraphs — this runs on every explain, so it must stay quick.
 */
async function readmeDocs(): Promise<RetrievalDoc[]> {
  const out: RetrievalDoc[] = [];
  let uris: vscode.Uri[] = [];
  try {
    uris = await vscode.workspace.findFiles(
      '**/README.md',
      '**/node_modules/**',
      3,
    );
  } catch {
    return out;
  }
  for (const uri of uris) {
    let text: string;
    try {
      text = await readDocText(uri);
    } catch {
      continue;
    }
    const lines = text.split('\n');
    let paragraph: string[] = [];
    let paragraphStart = 1;
    const flush = (): void => {
      const joined = paragraph.join(' ').trim();
      if (joined.length >= 20) {
        out.push({
          id: `${uri.fsPath}:${paragraphStart}`,
          kind: 'readme',
          title: baseName(uri.fsPath),
          text: joined.slice(0, 2000),
          line: paragraphStart,
        });
      }
      paragraph = [];
    };
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].trim() === '') {
        flush();
        paragraphStart = i + 2;
      } else {
        if (paragraph.length === 0) {
          paragraphStart = i + 1;
        }
        paragraph.push(lines[i].trim());
      }
    }
    flush();
    if (out.length >= 20) {
      break;
    }
  }
  return out.slice(0, 20);
}

/**
 * Reference locations for a symbol, excluding the definition itself.
 * Shared by findUsages and the function explainer's caller list.
 */
async function referenceLocations(
  uri: vscode.Uri,
  position: vscode.Position,
): Promise<UsageLocation[]> {
  const references = await vscode.commands.executeCommand<vscode.Location[]>(
    'vscode.executeReferenceProvider',
    uri,
    position,
  );
  if (!references) {
    return [];
  }
  const seen = new Set<string>();
  const locations: UsageLocation[] = [];
  for (const ref of references) {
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
  return locations;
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
  * and methods when several nest at the same spot. Exported for the
  * test-generation handler, which needs the same function-under-cursor
  * lookup as "explain this function".
  */
export function enclosingSymbol(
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
  // Retrieval: what the workspace itself says about this function.
  // Each source is optional and failure-proof — a missing README or a
  // provider that throws must never take down the base explanation.
  const grounded: string[] = [];
  try {
    const linesBefore: string[] = [];
    for (let i = 0; i < startLine; i++) {
      linesBefore.push(doc.lineAt(i).text);
    }
    const comment = extractLeadingComment(linesBefore, startLine);
    if (comment) {
      grounded.push(`The comment above it says: ${comment}.`);
    }
    const readmeHits = retrieve(
      `${symbol.name} ${docs.slice(0, 120)}`,
      await readmeDocs(),
      2,
    );
    const readmeSpoken = formatRetrievalHits(readmeHits);
    if (readmeSpoken) {
      grounded.push(readmeSpoken);
    }
    const callers = await referenceLocations(
      doc.uri,
      new vscode.Position(startLine, 0),
    );
    if (callers.length > 0) {
      grounded.push(formatUsages(symbol.name, callers));
    }
  } catch {
    // Retrieval is a bonus; the deterministic explanation stands alone.
  }
  await speak(
    `${kindLabel(symbol.kind)} ${symbol.name}, lines ${startLine + 1} to ${endLine + 1}. ` +
      `Signature: ${signature}. ${docsPart} ` +
      (grounded.length > 0 ? `${grounded.join(' ')} ` : '') +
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
  const references = await referenceLocations(uri, position);
  if (references.length === 0) {
    await speak(`${symbolName} is not used anywhere else in the workspace.`);
    return;
  }
  await speak(formatUsages(symbolName, references));
}

/**
 * Where a symbol named in an error actually lives in the workspace.
 * Prefers the language server's symbol index; falls back to a
 * whole-word text scan of workspace files (capped, so it stays quick
 * and never touches node_modules). The current file is included, but
 * the error's own line is skipped — that line is already being read.
 */
async function searchWorkspaceSymbol(
  symbol: string,
  currentDoc: vscode.TextDocument,
  errorLine: number,
): Promise<{ file: string; line: number; text: string }[]> {
  try {
    const found = await vscode.commands.executeCommand<
      vscode.SymbolInformation[]
    >('vscode.executeWorkspaceSymbolProvider', symbol);
    const exact = found?.find(
      (s) => s.name.toLowerCase() === symbol.toLowerCase(),
    );
    if (exact) {
      return [
        {
          file: baseName(exact.location.uri.fsPath),
          line: exact.location.range.start.line + 1,
          text: '',
        },
      ];
    }
  } catch {
    // Fall through to the text scan.
  }
  const occurrences: { file: string; line: number; text: string }[] = [];
  let uris: vscode.Uri[] = [];
  try {
    uris = await vscode.workspace.findFiles(
      '**/*',
      '**/node_modules/**',
      50,
    );
  } catch {
    return occurrences;
  }
  const codeFile = /\.(ts|tsx|js|jsx|py|md)$/i;
  let scanned = 0;
  for (const uri of uris) {
    if (occurrences.length >= 5 || scanned >= 30) {
      break;
    }
    if (!codeFile.test(uri.fsPath) || /\.min\.js$/i.test(uri.fsPath)) {
      continue;
    }
    scanned += 1;
    try {
      const doc = await vscode.workspace.openTextDocument(uri);
      const lines: string[] = [];
      for (let i = 0; i < doc.lineCount && i < 500; i++) {
        lines.push(doc.lineAt(i).text);
      }
      const skip =
        uri.toString() === currentDoc.uri.toString() ? errorLine : -1;
      occurrences.push(
        ...findSymbolOccurrences(symbol, lines, baseName(uri.fsPath), skip, 5),
      );
    } catch {
      continue;
    }
  }
  return occurrences.slice(0, 5);
}

/**
  * "What does this error mean?" — deterministic, offline, plain-language
  * explanation of the diagnostic at the cursor. When the cursor is not
  * on a diagnostic, the nearest one is explained and labelled as such
  * (never silently passed off as "this error"). The AI version is a
  * separate opt-in phrase: "explain this error with AI".
  */
export async function explainError(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const resolved = currentDiagnostic(editor);
  if (!resolved) {
    await speak(NO_DIAGNOSTIC);
    return;
  }
  const { diagnostic, atCursor } = resolved;
  const line = diagnostic.range.start.line + 1;
  const where = atCursor
    ? `Line ${line}. `
    : `No problem at the cursor. The nearest one is ` +
      `${severityLabel(severityFromVscode(diagnostic.severity)).toLowerCase()}, ` +
      `line ${line}. `;
  const explanation = explainErrorMessage(diagnostic.message);
  // Retrieval: where the named symbol lives, and — when the knowledge
  // base has no entry — what the workspace docs say about the error.
  const grounded: string[] = [];
  try {
    const symbol = extractErrorSymbol(diagnostic.message);
    if (symbol) {
      const occurrences = await searchWorkspaceSymbol(
        symbol,
        editor.document,
        diagnostic.range.start.line,
      );
      const spoken = formatSymbolOccurrences(symbol, occurrences);
      if (spoken) {
        grounded.push(spoken);
      }
    }
    if (!explanation) {
      const readmeHits = retrieve(diagnostic.message, await readmeDocs(), 2);
      const readmeSpoken = formatRetrievalHits(readmeHits);
      if (readmeSpoken) {
        grounded.push(readmeSpoken);
      }
    }
  } catch {
    // Retrieval is a bonus; the error explanation stands alone.
  }
  const extra = grounded.length > 0 ? ` ${grounded.join(' ')}` : '';
  if (!explanation) {
    await speak(
      `${where}I don't have a plain-language explanation for this error yet. ` +
        `The error says: ${diagnostic.message}${extra} ` +
        `Say explain this error with AI to ask the AI provider instead.`,
    );
    return;
  }
  await speak(`${where}${formatExplanation(explanation, diagnostic.message)}${extra}`);
}

const NO_DIAGNOSTIC = 'No problems in this file, so there is no error to explain.';

interface ResolvedDiagnostic {
  diagnostic: vscode.Diagnostic;
  /** False when the cursor was not on a diagnostic and this is the nearest. */
  atCursor: boolean;
}

/**
 * The diagnostic "explain this error" refers to: the one containing
 * the cursor (or on its line), else the nearest one, flagged so the
 * spoken answer can say so honestly.
 */
function currentDiagnostic(
  editor: vscode.TextEditor,
): ResolvedDiagnostic | undefined {
  const diagnostics = vscode.languages.getDiagnostics(editor.document.uri);
  if (diagnostics.length === 0) {
    return undefined;
  }
  const items: ErrorItem[] = diagnostics.map((d) => ({
    line: d.range.start.line,
    character: d.range.start.character,
    endLine: d.range.end.line,
    endCharacter: d.range.end.character,
    severity: severityFromVscode(d.severity),
    message: d.message,
    source: d.source,
  }));
  const cursor = {
    line: editor.selection.active.line,
    character: editor.selection.active.character,
  };
  const atCursor = pickCurrentError(items, cursor);
  const picked = atCursor ?? nearestError(items, cursor);
  if (!picked) {
    return undefined;
  }
  return {
    diagnostic: diagnostics[items.indexOf(picked)],
    atCursor: atCursor !== undefined,
  };
}

export async function explainWithMuse(
  kind: 'code' | 'error',
  speak: SpeakFn,
  secrets?: vscode.SecretStorage,
): Promise<void> {
  const resolution = await resolveAiSettings(
    secrets,
    vscode.workspace.getConfiguration('blindCoders'),
  );
  if ('problem' in resolution) {
    if (resolution.problem === 'unreadable') {
      await speak(aiUnavailableMessage('unreadable'));
      return;
    }
    const fallback = kind === 'error' ? explainError : explainFunction;
    await fallback((text) => speak(`${aiUnavailableMessage(resolution.problem)} ${text}`));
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
    const resolved = currentDiagnostic(editor);
    if (!resolved) {
      await speak(NO_DIAGNOSTIC);
      return;
    }
    const { diagnostic, atCursor } = resolved;
    if (!atCursor) {
      await speak(
        `No problem at the cursor, so I will ask about the nearest one, ` +
          `line ${diagnostic.range.start.line + 1}: ${diagnostic.message}`,
      );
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

  await speak(await requestMuseExplanation(
    resolution.settings,
    { code, diagnostic: diagnosticMessage },
  ));
}

/**
  * Follow up on the last Muse explanation: the follow-up question plus
  * that explanation (and its code) go back to Muse as context, and the
  * new answer becomes the explanation a further follow-up refers to.
  * An empty question (bare "ask a follow-up") prompts for one instead.
  * The key is read from SecretStorage, as in explainWithMuse; with no
  * key, there is no local fallback — a follow-up only makes sense
  * against a Muse answer.
  */
export async function askMuseFollowUp(
  question: string,
  speak: SpeakFn,
  secrets?: vscode.SecretStorage,
): Promise<void> {
  if (!question.trim()) {
    await speak(
      'Say a follow-up question after "ask a follow-up" — for example, ' +
        '"ask a follow-up, why is it slow?" Or say "explain more".',
    );
    return;
  }
  const resolution = await resolveAiSettings(
    secrets,
    vscode.workspace.getConfiguration('blindCoders'),
  );
  if ('problem' in resolution) {
    await speak(aiUnavailableMessage(resolution.problem));
    return;
  }
  await speak(await requestMuseFollowUp(resolution.settings, question));
}
