/**
  * Voice command handlers.
  *
  * Each handler does one editor job and, where it makes sense, reads the
  * result back aloud through the supplied `speak` callback so the user hears
  * what happened. Handlers never touch the Gradium key or the SDK directly —
  * they go through GradiumVoice (gradium.ts).
  *
  * `executeIntent` is the single dispatch point: the live voice path and the
  * "Simulate voice command" path both run through it, so typed testing
  * exercises exactly the code that real speech uses.
  */

import * as vscode from 'vscode';
import type { Intent } from './parser';
import type { TerminalReaderLike } from './terminal';
import { detectLanguage, generateCode, generateSnippet, indentUnit } from './codegen';
import { parseTestOutput, formatTestSummary } from './testResults';
import * as debug from './debug';
import * as edit from './edit';
import * as git from './git';
import * as understand from './understand';
import * as display from './display';
import * as braille from './braille';
import {
  describeMacro,
  findMacro,
  findMacroCollision,
  macroActionLabel,
  normalizeActionArgs,
  normalizeMacroPhrase,
  parseSpokenActions,
  validateMacro,
} from './macros';
import type { Macro, MacroAction } from './macros';

export type SpeakFn = (text: string) => Promise<void>;

/** Hooks for intents that need the voice session (owned by extension.ts). */
export interface IntentHooks {
  onStopListening?: () => void;
  onStartTranslation?: (targetLanguage?: string) => Promise<void>;
  onStopTranslation?: () => void;
  /** Terminal output reader (owned by extension.ts); absent in keyless tests. */
  terminalReader?: TerminalReaderLike;
  onCloneVoice?: () => Promise<void>;
  museSecrets?: vscode.SecretStorage;
  /** Start the guided "teach me a command" flow (owned by extension.ts). */
  onTeachCommand?: () => Promise<void>;
  /** Macro store overrides; when absent the blindCoders.macros setting is used. */
  getMacros?: () => Macro[];
  saveMacros?: (macros: Macro[]) => Promise<void>;
}

/** How many lines of a file one spoken chunk covers. */
const READ_FILE_CHUNK_LINES = 40;

/**
  * Per-file reading position: the 0-based index of the next line to read
  * aloud, keyed by document URI. Set by `readFile` (starts at the top),
  * advanced by each chunk, deleted when the end of the file is reached —
  * so "read file" after finishing restarts from the top.
  */
const readingPositions = new Map<string, number>();

/** Score a candidate file path against the spoken query (higher is better). */
function scoreFileCandidate(uri: vscode.Uri, query: string): number {
  const path = uri.fsPath.replace(/\\/g, '/');
  const base = path.split('/').pop() ?? path;
  const q = query.toLowerCase();
  const b = base.toLowerCase();
  if (b === q) {
    return 100;
  }
  if (b.startsWith(q)) {
    return 80;
  }
  if (b.includes(q)) {
    return 60;
  }
  if (path.toLowerCase().includes(q)) {
    return 40;
  }
  return 0;
}

/** Open the best-matching file by (partial) name and read its name aloud. */
export async function openFileByName(
  query: string,
  speak: SpeakFn,
): Promise<void> {
  const trimmed = query.trim();
  if (!trimmed) {
    await speak('Which file? Say a file name.');
    return;
  }
  const files = await vscode.workspace.findFiles(
    `**/*${trimmed}*`,
    '**/node_modules/**',
    20,
  );
  if (files.length === 0) {
    await speak(`No file matching ${trimmed} found.`);
    return;
  }
  const best = files
    .map((uri) => ({ uri, score: scoreFileCandidate(uri, trimmed) }))
    .sort((a, b) => b.score - a.score || a.uri.fsPath.length - b.uri.fsPath.length)[0];
  const doc = await vscode.workspace.openTextDocument(best.uri);
  await vscode.window.showTextDocument(doc);
  const shown = files.length > 1 ? ` (${files.length} matches, opened the best one)` : '';
  await speak(`Opened ${doc.fileName.split(/[\\/]/).pop()}${shown}.`);
}

/** Go to a 1-based line number in the active editor and read that line. */
export async function goToLine(line: number, speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const lineCount = editor.document.lineCount;
  const target = Math.max(1, Math.min(line, lineCount)) - 1;
  const pos = new vscode.Position(target, 0);
  editor.selection = new vscode.Selection(pos, pos);
  editor.revealRange(new vscode.Range(pos, pos));
  const text = editor.document.lineAt(target).text || '(blank line)';
  await speak(`Line ${target + 1}: ${text}`);
}

/** Read the line under the cursor aloud. */
export async function readCurrentLine(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const line = editor.selection.active.line + 1;
  const text = editor.document.lineAt(line - 1).text || '(blank line)';
  await speak(`Line ${line}: ${text}`);
}

/** Read the current selection aloud, or the current line if nothing is selected. */
export async function readSelection(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const selected = editor.document.getText(editor.selection);
  if (selected.trim()) {
    await speak(selected);
  } else {
    await readCurrentLine(speak);
  }
}

/**
  * Read the next chunk of the active file aloud (about 40 lines).
  * `readFile` resets the position to the top first; `continueReading`
  * resumes where the last chunk stopped. Reaching the end announces
  * "end of file" and clears the position, so the next read restarts.
  */
async function readFileChunk(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const doc = editor.document;
  const total = doc.lineCount;
  const name = doc.fileName.split(/[\\/]/).pop();
  const key = doc.uri.toString();
  if (total === 0) {
    readingPositions.delete(key);
    await speak(`${name} is empty.`);
    return;
  }
  const start = Math.min(readingPositions.get(key) ?? 0, total);
  if (start >= total) {
    readingPositions.delete(key);
    await speak(`End of file. ${name} has ${total} lines.`);
    return;
  }
  const end = Math.min(start + READ_FILE_CHUNK_LINES, total);
  const lines: string[] = [];
  for (let i = start; i < end; i++) {
    lines.push(doc.lineAt(i).text);
  }
  const done = end >= total;
  if (done) {
    readingPositions.delete(key);
  } else {
    readingPositions.set(key, end);
  }
  const footer = done
    ? ' End of file.'
    : ` Line ${end} of ${total} — say continue reading for more.`;
  await speak(
    `Reading ${name}, lines ${start + 1} to ${end} of ${total}. ${lines.join('\n')}${footer}`,
  );
}

/** Read the active file aloud from the top, in ~40-line chunks. */
export async function readFile(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  readingPositions.set(editor.document.uri.toString(), 0);
  await readFileChunk(speak);
}

/**
  * Read the next chunk of the active file aloud. With no reading in
  * progress for this file, starts from the top instead of failing.
  */
export async function continueReading(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  if (!readingPositions.has(editor.document.uri.toString())) {
    await readFile(speak);
    return;
  }
  await readFileChunk(speak);
}

/** Read new terminal output aloud (or say there is none / none captured). */
export async function readTerminal(
  speak: SpeakFn,
  reader?: TerminalReaderLike,
): Promise<void> {
  if (!reader) {
    await speak(
      'No terminal output captured yet. Run a command in the terminal first.',
    );
    return;
  }
  await reader.readNew(speak);
}

/** Read all buffered terminal output aloud, verbatim. */
export async function readTerminalAll(
  speak: SpeakFn,
  reader?: TerminalReaderLike,
): Promise<void> {
  if (!reader) {
    await speak(
      'No terminal output captured yet. Run a command in the terminal first.',
    );
    return;
  }
  await reader.readAll(speak);
}

/**
  * "which tests failed and why?" — parse the captured terminal output
  * as test-runner output and speak a structured summary (counts, failing
  * tests, first reason per failure), not a raw dump. Prefers output not
  * yet read aloud; falls back to everything buffered. Marks it read
  * afterwards, so a second ask does not repeat the same run.
  */
export async function readTestResults(
  speak: SpeakFn,
  reader?: TerminalReaderLike,
): Promise<void> {
  if (!reader) {
    await speak(
      'No terminal output captured yet. Run the tests first, then ask which tests failed.',
    );
    return;
  }
  const unread = reader.unreadLines();
  const lines = unread.length > 0 ? unread : reader.getLines();
  if (lines.length === 0) {
    await speak(
      'No terminal output captured yet. Run the tests first, then ask which tests failed.',
    );
    return;
  }
  await speak(formatTestSummary(parseTestOutput(lines)));
  reader.markAllRead();
}

/** Read the problems (errors/warnings) in the active file aloud. */
export async function readProblems(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const diagnostics = vscode.languages.getDiagnostics(editor.document.uri);
  if (diagnostics.length === 0) {
    await speak('No problems in this file.');
    return;
  }
  const errors = diagnostics.filter(
    (d) => d.severity === vscode.DiagnosticSeverity.Error,
  ).length;
  const warnings = diagnostics.length - errors;
  const first = diagnostics
    .slice(0, 3)
    .map((d) => `line ${d.range.start.line + 1}: ${d.message}`)
    .join('. ');
  await speak(
    `${diagnostics.length} problems: ${errors} errors, ${warnings} warnings. ${first}`,
  );
}

/** Error-navigation state: which diagnostic we are on, per file. */
const errorNav = new Map<string, number>();

function sortedDiagnostics(
  uri: vscode.Uri,
): vscode.Diagnostic[] {
  return [...vscode.languages.getDiagnostics(uri)].sort(
    (a, b) =>
      a.range.start.line - b.range.start.line ||
      a.range.start.character - b.range.start.character,
  );
}

async function moveToDiagnostic(
  step: 1 | -1,
  speak: SpeakFn,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const diagnostics = sortedDiagnostics(editor.document.uri);
  if (diagnostics.length === 0) {
    await speak('No problems in this file.');
    return;
  }
  const key = editor.document.uri.toString();
  const current = errorNav.get(key) ?? (step === 1 ? -1 : 0);
  const next =
    step === 1
      ? (current + 1) % diagnostics.length
      : (current - 1 + diagnostics.length) % diagnostics.length;
  errorNav.set(key, next);
  const d = diagnostics[next];
  const pos = d.range.start;
  editor.selection = new vscode.Selection(pos, pos);
  editor.revealRange(d.range);
  const kind =
    d.severity === vscode.DiagnosticSeverity.Error ? 'Error' : 'Warning';
  await speak(
    `Problem ${next + 1} of ${diagnostics.length}. ${kind}, line ${pos.line + 1}: ${d.message}`,
  );
}

/** Jump to the next problem in the active file and read it aloud. */
export async function nextError(speak: SpeakFn): Promise<void> {
  await moveToDiagnostic(1, speak);
}

/** Jump to the previous problem in the active file and read it aloud. */
export async function prevError(speak: SpeakFn): Promise<void> {
  await moveToDiagnostic(-1, speak);
}

interface FlatSymbol {
  name: string;
  line: number;
  detail: string;
}

function flattenSymbols(
  symbols: (vscode.DocumentSymbol | vscode.SymbolInformation)[],
  out: FlatSymbol[],
): void {
  for (const s of symbols) {
    if ('children' in s) {
      out.push({
        name: s.name,
        line: s.range.start.line,
        detail: s.detail || s.kind.toString(),
      });
      flattenSymbols(s.children, out);
    } else {
      out.push({
        name: s.name,
        line: s.location.range.start.line,
        detail: s.containerName || '',
      });
    }
  }
}

/** Jump to a function / symbol by name and read where you landed. */
export async function goToSymbol(
  name: string,
  speak: SpeakFn,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const symbols = await vscode.commands.executeCommand<
    (vscode.DocumentSymbol | vscode.SymbolInformation)[]
  >('vscode.executeDocumentSymbolProvider', editor.document.uri);
  if (!symbols || symbols.length === 0) {
    await speak('No symbols found in this file.');
    return;
  }
  const flat: FlatSymbol[] = [];
  flattenSymbols(symbols, flat);
  const q = name.toLowerCase();
  const scored = flat
    .map((s) => {
      const n = s.name.toLowerCase();
      const score =
        n === q ? 100 : n.startsWith(q) ? 80 : n.includes(q) ? 60 : -1;
      return { s, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (scored.length === 0) {
    await speak(`No symbol named ${name} found.`);
    return;
  }
  const target = scored[0].s;
  const pos = new vscode.Position(target.line, 0);
  editor.selection = new vscode.Selection(pos, pos);
  editor.revealRange(new vscode.Range(pos, pos));
  await speak(`Jumped to ${target.name}, line ${target.line + 1}.`);
}

/** Save the active file. */
export async function saveFile(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  await editor.document.save();
  await speak(`Saved ${editor.document.fileName.split(/[\\/]/).pop()}.`);
}

/** Close the active editor. */
export async function closeEditor(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const name = editor.document.fileName.split(/[\\/]/).pop();
  await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  await speak(`Closed ${name}.`);
}

/** Show the integrated terminal (creating one if needed). */
export async function showTerminal(speak: SpeakFn): Promise<void> {
  const terminal =
    vscode.window.activeTerminal ?? vscode.window.createTerminal('Blind Coders');
  terminal.show();
  await speak('Terminal open.');
}

/** Toggle the sidebar (file explorer) visibility. */
export async function toggleSidebar(speak: SpeakFn): Promise<void> {
  await vscode.commands.executeCommand(
    'workbench.action.toggleSidebarVisibility',
  );
  await speak('Sidebar toggled.');
}

/** Toggle the bottom panel visibility. */
export async function togglePanel(speak: SpeakFn): Promise<void> {
  await vscode.commands.executeCommand('workbench.action.togglePanel');
  await speak('Panel toggled.');
}

type TaskKind = 'run' | 'test' | 'build';

async function findTask(kind: TaskKind): Promise<vscode.Task | undefined> {
  const tasks = await vscode.tasks.fetchTasks();
  const byName = (re: RegExp) => tasks.find((t) => re.test(t.name));
  if (kind === 'build') {
    return (
      tasks.find((t) => t.group === vscode.TaskGroup.Build) ??
      byName(/build/i)
    );
  }
  if (kind === 'test') {
    return (
      tasks.find((t) => t.group === vscode.TaskGroup.Test) ??
      byName(/test/i)
    );
  }
  return byName(/^(start|dev|run|serve)$/i) ?? byName(/start|dev|serve/i);
}

function shellTask(name: string, command: string): vscode.Task {
  return new vscode.Task(
    { type: 'shell' },
    vscode.TaskScope.Workspace,
    name,
    'blind-coders',
    new vscode.ShellExecution(command),
  );
}

/** Run / test / build the workspace, announcing what started. */
export async function runTask(kind: TaskKind, speak: SpeakFn): Promise<void> {
  const label = kind === 'run' ? 'run' : kind === 'test' ? 'test' : 'build';
  const existing = await findTask(kind);
  if (existing) {
    await vscode.tasks.executeTask(existing);
    await speak(`Started ${label} task: ${existing.name}.`);
    return;
  }
  if (kind === 'test') {
    await vscode.tasks.executeTask(shellTask('test', 'npm test'));
    await speak('No test task found. Running npm test.');
    return;
  }
  if (kind === 'build') {
    await vscode.tasks.executeTask(shellTask('build', 'npm run build'));
    await speak('No build task found. Running npm run build.');
    return;
  }
  // "run": fall back to executing the active file in the terminal.
  const editor = vscode.window.activeTextEditor;
  const file = editor?.document.fileName ?? '';
  const runner = /\.py$/i.test(file)
    ? 'python'
    : /\.(mjs|cjs|js|ts)$/i.test(file)
      ? 'node'
      : undefined;
  if (editor && runner) {
    const terminal =
      vscode.window.activeTerminal ?? vscode.window.createTerminal('Blind Coders');
    terminal.show();
    terminal.sendText(`${runner} "${file}"`);
    await speak(`Running ${file.split(/[\\/]/).pop()} with ${runner}.`);
    return;
  }
  await speak('No run task found for this workspace.');
}

/**
  * Insert dictated text at the cursor.
  */
export async function dictateText(text: string, speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return;
  }
  await editor.edit((edit) => {
    edit.insert(editor.selection.active, trimmed);
  });
  await speak(`Inserted: ${trimmed}`);
}

/** Leading whitespace of a line (the base indent generated code aligns to). */
function leadingWhitespace(text: string): string {
  const match = text.match(/^\s*/);
  return match ? match[0] : '';
}

/**
  * Prefix every generated line after the first with the current line's
  * base indent (truly empty lines stay empty), and shift the cursor
  * offset past the indent added on or before the cursor's line.
  */
function applyBaseIndent(
  text: string,
  cursorOffset: number,
  baseIndent: string,
): { text: string; cursorOffset: number } {
  if (!baseIndent) {
    return { text, cursorOffset };
  }
  const lines = text.split('\n');
  const cursorLine = text.slice(0, cursorOffset).split('\n').length - 1;
  let shift = 0;
  const out = lines.map((line, i) => {
    if (i === 0 || line === '') {
      return line;
    }
    if (i <= cursorLine) {
      shift += baseIndent.length;
    }
    return baseIndent + line;
  });
  return { text: out.join('\n'), cursorOffset: cursorOffset + shift };
}

/** Cursor position after inserting `text` at `start`, landing at `cursorOffset`. */
function positionAfterInsert(
  start: vscode.Position,
  text: string,
  cursorOffset: number,
): vscode.Position {
  const before = text.slice(0, cursorOffset);
  const parts = before.split('\n');
  if (parts.length === 1) {
    return new vscode.Position(start.line, start.character + parts[0].length);
  }
  return new vscode.Position(
    start.line + parts.length - 1,
    parts[parts.length - 1].length,
  );
}

/**
  * Generate code from a spoken request and insert it at the cursor.
  * Language comes from the active file (JS/TS first, Python second),
  * indentation matches the current line and the editor's insertSpaces /
  * tabSize settings, and the cursor lands inside the generated body so
  * the user can keep dictating there. The result is read back aloud.
  * When the request cannot be turned into code, it falls back to raw
  * dictation instead of inserting garbage.
  */
export async function generateCodeAtCursor(
  request: string,
  speak: SpeakFn,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const doc = editor.document;
  const language = detectLanguage(
    doc.fileName,
    (doc as { languageId?: string }).languageId,
  );
  const options = editor.options ?? {};
  const unit = indentUnit(
    options.insertSpaces !== false,
    typeof options.tabSize === 'number' ? options.tabSize : 2,
  );
  const cursor = editor.selection.active;
  const generated = generateCode(request, language, unit);
  if (!generated) {
    await editor.edit((edit) => {
      edit.insert(cursor, request);
    });
    await speak(
      `I couldn't turn that into code, so I dictated it instead: ${request}`,
    );
    return;
  }
  const baseIndent = leadingWhitespace(doc.lineAt(cursor.line).text);
  const placed = applyBaseIndent(
    generated.text,
    generated.cursorOffset,
    baseIndent,
  );
  await editor.edit((edit) => {
    edit.insert(cursor, placed.text);
  });
  const newCursor = positionAfterInsert(cursor, placed.text, placed.cursorOffset);
  editor.selection = new vscode.Selection(newCursor, newCursor);
  await speak(`${generated.spoken}. ${placed.text}`);
}

/**
  * Insert a deterministic snippet ("insert a for loop", "insert a React
  * component called user card") at the cursor, indent-aware, with the
  * cursor landing inside the generated body. React components only exist
  * in JavaScript/TypeScript files — in Python the user is told so
  * instead of getting the wrong code.
  */
export async function insertSnippetAtCursor(
  kind: 'forLoop' | 'reactComponent' | 'function' | 'class',
  name: string | undefined,
  speak: SpeakFn,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const doc = editor.document;
  const language = detectLanguage(
    doc.fileName,
    (doc as { languageId?: string }).languageId,
  );
  if (kind === 'reactComponent' && language !== 'javascript') {
    await speak(
      'React components are only available in JavaScript or TypeScript files.',
    );
    return;
  }
  const options = editor.options ?? {};
  const unit = indentUnit(
    options.insertSpaces !== false,
    typeof options.tabSize === 'number' ? options.tabSize : 2,
  );
  const cursor = editor.selection.active;
  const generated = generateSnippet(kind, name, language, unit);
  if (!generated) {
    await speak("I don't have a snippet for that here.");
    return;
  }
  const baseIndent = leadingWhitespace(doc.lineAt(cursor.line).text);
  const placed = applyBaseIndent(
    generated.text,
    generated.cursorOffset,
    baseIndent,
  );
  await editor.edit((edit) => {
    edit.insert(cursor, placed.text);
  });
  const newCursor = positionAfterInsert(cursor, placed.text, placed.cursorOffset);
  editor.selection = new vscode.Selection(newCursor, newCursor);
  await speak(`${generated.spoken}. ${placed.text}`);
}

/**
  * User-defined voice commands (macros), persisted in the
  * `blindCoders.macros` setting as JSON so they are editable without voice
  * too. Only macros that pass validation are returned — a hand-edited
  * setting with junk in it is read as if the junk were not there.
  */
export function loadMacros(): Macro[] {
  const raw = vscode.workspace
    .getConfiguration('blindCoders')
    .get<unknown>('macros', []);
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((m): m is Macro => validateMacro(m).ok);
}

/** Persist the whole macro list to the `blindCoders.macros` setting. */
export async function saveMacros(macros: Macro[]): Promise<void> {
  await vscode.workspace
    .getConfiguration('blindCoders')
    .update('macros', macros, vscode.ConfigurationTarget.Global);
}

function getMacros(hooks: IntentHooks): Macro[] {
  return hooks.getMacros?.() ?? loadMacros();
}

async function setMacros(macros: Macro[], hooks: IntentHooks): Promise<void> {
  if (hooks.saveMacros) {
    await hooks.saveMacros(macros);
  } else {
    await saveMacros(macros);
  }
}

/** Run one macro step: a validated command ID plus its fixed arguments. */
export async function runMacroAction(
  action: MacroAction,
  speak: SpeakFn,
  hooks: IntentHooks,
): Promise<void> {
  const args = normalizeActionArgs(action.command, action.args) ?? {};
  const arg = (key: string): string => String(args[key] ?? '');
  switch (action.command) {
    case 'blindCoders.gitCommit':
      await git.gitCommit(arg('message'), speak);
      return;
    case 'blindCoders.gitPush':
      await git.gitPush(speak);
      return;
    case 'blindCoders.gitStatus':
      await git.gitStatus(speak);
      return;
    case 'blindCoders.gitBranch':
      await git.gitBranch(speak);
      return;
    case 'blindCoders.gitCheckout':
      await git.gitCheckout(arg('branch'), speak);
      return;
    case 'blindCoders.openFile':
      await openFileByName(arg('name'), speak);
      return;
    case 'blindCoders.runTests':
      await runTask('test', speak);
      return;
    case 'blindCoders.build':
      await runTask('build', speak);
      return;
    case 'blindCoders.run':
      await runTask('run', speak);
      return;
    case 'blindCoders.readSelection':
      await readSelection(speak);
      return;
    case 'blindCoders.readErrors':
      await readProblems(speak);
      return;
    case 'blindCoders.readTerminal':
      await readTerminal(speak, hooks.terminalReader);
      return;
    case 'blindCoders.readTerminalAll':
      await readTerminalAll(speak, hooks.terminalReader);
      return;
    case 'blindCoders.setBreakpoint':
      await debug.setBreakpointAtCursor(speak);
      return;
    case 'blindCoders.removeBreakpoint':
      await debug.removeBreakpointAtCursor(speak);
      return;
    case 'blindCoders.listBreakpoints':
      await debug.listBreakpoints(speak);
      return;
    case 'blindCoders.startDebugging':
      await debug.startDebugging(speak);
      return;
    case 'blindCoders.stopDebugging':
      await debug.stopDebugging(speak);
      return;
    case 'blindCoders.stepOver':
      await debug.debugStep('over', speak);
      return;
    case 'blindCoders.stepInto':
      await debug.debugStep('into', speak);
      return;
    case 'blindCoders.stepOut':
      await debug.debugStep('out', speak);
      return;
    case 'blindCoders.continueDebugging':
      await debug.debugContinue(speak);
      return;
    case 'blindCoders.evaluateVariable':
      await debug.debugValue(arg('name'), speak);
      return;
    case 'workbench.action.files.save':
      await vscode.commands.executeCommand('workbench.action.files.save');
      await speak('Saved.');
      return;
    case 'workbench.action.closeActiveEditor':
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
      await speak('Closed.');
      return;
    case 'workbench.action.terminal.toggleTerminal':
      await vscode.commands.executeCommand(
        'workbench.action.terminal.toggleTerminal',
      );
      await speak('Terminal open.');
      return;
    case 'workbench.action.toggleSidebarVisibility':
      await vscode.commands.executeCommand(
        'workbench.action.toggleSidebarVisibility',
      );
      await speak('Sidebar toggled.');
      return;
    case 'workbench.action.togglePanel':
      await vscode.commands.executeCommand('workbench.action.togglePanel');
      await speak('Panel toggled.');
      return;
    case 'workbench.action.tasks.test':
      await vscode.commands.executeCommand('workbench.action.tasks.test');
      await speak('Started the test task.');
      return;
    case 'workbench.action.tasks.build':
      await vscode.commands.executeCommand('workbench.action.tasks.build');
      await speak('Started the build task.');
      return;
    case 'workbench.action.terminal.sendSequence':
      await vscode.commands.executeCommand(
        'workbench.action.terminal.sendSequence',
        { text: arg('text') },
      );
      return;
    default:
      throw new Error(`"${action.command}" is not a command a macro can run`);
  }
}

/**
  * Run a taught macro's steps in order, with spoken progress
  * ("ship it: committing… pushing… done"). A failing step stops the
  * macro and says which step failed; later steps do not run.
  */
export async function runMacro(
  phrase: string,
  speak: SpeakFn,
  hooks: IntentHooks,
): Promise<void> {
  const macro = findMacro(phrase, getMacros(hooks));
  if (!macro) {
    await speak(
      `I don't have a command called "${phrase}". Say "teach me a command" to teach me one.`,
    );
    return;
  }
  const validation = validateMacro(macro);
  if (!validation.ok) {
    await speak(`I can't run "${macro.phrase}": ${validation.error}.`);
    return;
  }
  const steps = macro.actions.length;
  for (let i = 0; i < steps; i++) {
    const action = macro.actions[i];
    await speak(`${macro.phrase}: ${macroActionLabel(action)}…`);
    try {
      await runMacroAction(action, speak, hooks);
    } catch (err) {
      await speak(
        `Stopped at step ${i + 1} of ${steps} (${macroActionLabel(action)}): ${err instanceof Error ? err.message : String(err)}`,
      );
      return;
    }
  }
  await speak(`Done — ${macro.phrase}.`);
}

/** Teach a macro in one utterance ("when I say X, do Y"). */
export async function teachMacroFromVoice(
  phrase: string,
  actionsText: string,
  speak: SpeakFn,
  hooks: IntentHooks,
): Promise<void> {
  const collision = findMacroCollision(phrase);
  if (collision) {
    await speak(`I can't teach that: ${collision}.`);
    return;
  }
  const macros = getMacros(hooks);
  if (findMacro(phrase, macros)) {
    await speak(
      `You already have a command called "${normalizeMacroPhrase(phrase)}". Say "forget my command ${normalizeMacroPhrase(phrase)}" first.`,
    );
    return;
  }
  const parsed = parseSpokenActions(actionsText);
  if ('error' in parsed) {
    await speak(`I can't teach that: ${parsed.error}.`);
    return;
  }
  const macro: Macro = {
    phrase: normalizeMacroPhrase(phrase),
    actions: parsed.actions,
  };
  const validation = validateMacro(macro);
  if (!validation.ok) {
    await speak(`I can't teach that: ${validation.error}.`);
    return;
  }
  await setMacros([...macros, macro], hooks);
  await speak(
    `Saved. When you say "${macro.phrase}", I will ${describeMacro(macro)}.`,
  );
}

/** Read every saved macro aloud. */
export async function listMacros(speak: SpeakFn, hooks: IntentHooks): Promise<void> {
  const macros = getMacros(hooks);
  if (macros.length === 0) {
    await speak(
      'You have no custom commands yet. Say "teach me a command" to teach me one.',
    );
    return;
  }
  const lines = macros.map((m) => `"${m.phrase}": ${describeMacro(m)}`);
  await speak(
    `You have ${macros.length} custom command${macros.length === 1 ? '' : 's'}: ${lines.join('; ')}.`,
  );
}

/** Remove a taught macro, with spoken confirmation. */
export async function forgetMacro(
  phrase: string,
  speak: SpeakFn,
  hooks: IntentHooks,
): Promise<void> {
  const macros = getMacros(hooks);
  const normalized = normalizeMacroPhrase(phrase);
  const index = macros.findIndex(
    (m) => normalizeMacroPhrase(m.phrase) === normalized,
  );
  if (index < 0) {
    await speak(`I don't have a command called "${normalized}".`);
    return;
  }
  const removed = macros[index];
  await setMacros(macros.filter((_, i) => i !== index), hooks);
  await speak(`Forgot "${removed.phrase}".`);
}

/**
  * Execute a parsed intent. Session-level intents (stop listening,
  * translation) are delegated to hooks owned by extension.ts; everything
  * else runs here.
  */
export async function executeIntent(
  intent: Intent,
  speak: SpeakFn,
  hooks: IntentHooks = {},
): Promise<void> {
  switch (intent.type) {
    case 'openFile':
      await openFileByName(intent.name, speak);
      return;
    case 'goToLine':
      await goToLine(intent.line, speak);
      return;
    case 'goToSymbol':
      await goToSymbol(intent.name, speak);
      return;
    case 'readLine':
      await readCurrentLine(speak);
      return;
    case 'readSelection':
      await readSelection(speak);
      return;
    case 'readFile':
      await readFile(speak);
      return;
    case 'continueReading':
      await continueReading(speak);
      return;
    case 'readTerminal':
      await readTerminal(speak, hooks.terminalReader);
      return;
    case 'readTerminalAll':
      await readTerminalAll(speak, hooks.terminalReader);
      return;
    case 'readTestResults':
      await readTestResults(speak, hooks.terminalReader);
      return;
    case 'readProblems':
      await readProblems(speak);
      return;
    case 'nextError':
      await nextError(speak);
      return;
    case 'prevError':
      await prevError(speak);
      return;
    case 'run':
      await runTask('run', speak);
      return;
    case 'runTests':
      await runTask('test', speak);
      return;
    case 'build':
      await runTask('build', speak);
      return;
    case 'save':
      await saveFile(speak);
      return;
    case 'closeEditor':
      await closeEditor(speak);
      return;
    case 'showTerminal':
      await showTerminal(speak);
      return;
    case 'toggleSidebar':
      await toggleSidebar(speak);
      return;
    case 'togglePanel':
      await togglePanel(speak);
      return;
    case 'dictate':
      await dictateText(intent.text, speak);
      return;
    case 'generateCode':
      await generateCodeAtCursor(intent.request, speak);
      return;
    case 'renameSymbol':
      await edit.renameSymbol(intent.newName, speak, intent.expectedOldName);
      return;
    case 'extractFunction':
      await edit.extractFunction(speak, intent.name);
      return;
    case 'findAll':
      await edit.findAll(intent.text, intent.scope, speak);
      return;
    case 'replace':
      if (intent.scope === 'workspace') {
        await edit.replaceInWorkspace(intent.from, intent.to, speak);
      } else {
        await edit.replaceInFile(intent.from, intent.to, speak);
      }
      return;
    case 'confirmReplace':
      await edit.confirmReplace(speak);
      return;
    case 'cancelReplace':
      await edit.cancelReplace(speak);
      return;
    case 'selectLines':
      await edit.selectLines(intent.direction, intent.count, speak);
      return;
    case 'selectOccurrences':
      await edit.selectAllOccurrences(intent.text, speak);
      return;
    case 'insertSnippet':
      await insertSnippetAtCursor(intent.kind, intent.name, speak);
      return;
    case 'setBreakpoint':
      await debug.setBreakpointAtCursor(speak);
      return;
    case 'removeBreakpoint':
      await debug.removeBreakpointAtCursor(speak);
      return;
    case 'listBreakpoints':
      await debug.listBreakpoints(speak);
      return;
    case 'setConditionalBreakpoint':
      await debug.setConditionalBreakpointAtCursor(intent.condition, speak);
      return;
    case 'listConditionalBreakpoints':
      await debug.listConditionalBreakpoints(speak);
      return;
    case 'removeBreakpointCondition':
      await debug.removeBreakpointConditionAtCursor(speak);
      return;
    case 'startDebugging':
      await debug.startDebugging(speak);
      return;
    case 'debugStep':
      await debug.debugStep(intent.step, speak);
      return;
    case 'debugContinue':
      await debug.debugContinue(speak);
      return;
    case 'debugValue':
      await debug.debugValue(intent.name, speak);
      return;
    case 'stopDebugging':
      await debug.stopDebugging(speak);
      return;
    case 'gitStatus':
      await git.gitStatus(speak);
      return;
    case 'gitCommit':
      await git.gitCommit(intent.message, speak);
      return;
    case 'gitPush':
      await git.gitPush(speak);
      return;
    case 'gitCheckout':
      await git.gitCheckout(intent.branch, speak);
      return;
    case 'gitBranch':
      await git.gitBranch(speak);
      return;
    case 'fileOutline':
      await understand.fileOutline(speak);
      return;
    case 'explainFunction':
      await understand.explainFunction(speak);
      return;
    case 'findUsages':
      await understand.findUsages(intent.name, speak);
      return;
    case 'explainError':
      await understand.explainError(speak);
      return;
    case 'explainWithMuse':
      await understand.explainWithMuse('code', speak, hooks.museSecrets);
      return;
    case 'askMuseAboutError':
      await understand.explainWithMuse('error', speak, hooks.museSecrets);
      return;
    case 'reviewDiff':
      await git.reviewDiff(speak);
      return;
    case 'nextDiffHunk':
      await git.nextDiffHunk(speak);
      return;
    case 'prevDiffHunk':
      await git.prevDiffHunk(speak);
      return;
    case 'approveDiffHunk':
      await git.approveDiffHunk(speak);
      return;
    case 'undoDiffHunk':
      await git.undoDiffHunk(speak);
      return;
    case 'highContrastOn':
      await display.setHighContrast(true, speak);
      return;
    case 'highContrastOff':
      await display.setHighContrast(false, speak);
      return;
    case 'fontSizeBigger':
      await display.adjustFontSize('bigger', speak);
      return;
    case 'fontSizeSmaller':
      await display.adjustFontSize('smaller', speak);
      return;
    case 'wordWrapOn':
      await display.setWordWrap(true, speak);
      return;
    case 'wordWrapOff':
      await display.setWordWrap(false, speak);
      return;
    case 'screenReaderOn':
      await display.setScreenReaderMode(true, speak);
      return;
    case 'screenReaderOff':
      await display.setScreenReaderMode(false, speak);
      return;
    case 'readForBraille':
      await braille.readForBraille(speak);
      return;
    case 'stopListening':
      hooks.onStopListening?.();
      return;
    case 'startTranslation':
      if (hooks.onStartTranslation) {
        await hooks.onStartTranslation(intent.targetLanguage);
      } else {
        await speak('Translation needs the voice session. Say start listening first.');
      }
      return;
    case 'stopTranslation':
      hooks.onStopTranslation?.();
      return;
    case 'cloneVoice':
      if (hooks.onCloneVoice) {
        await hooks.onCloneVoice();
      } else {
        await speak('Voice cloning needs the voice session. Say start listening first.');
      }
      return;
    case 'teachCommand':
      if (hooks.onTeachCommand) {
        await hooks.onTeachCommand();
      } else {
        await speak(
          'To teach a command, say "when I say ship it, do commit with message tidy up then push".',
        );
      }
      return;
    case 'teachMacro':
      await teachMacroFromVoice(intent.phrase, intent.actionsText, speak, hooks);
      return;
    case 'listMacros':
      await listMacros(speak, hooks);
      return;
    case 'forgetMacro':
      await forgetMacro(intent.phrase, speak, hooks);
      return;
    case 'runMacro':
      await runMacro(intent.phrase, speak, hooks);
      return;
    case 'unknown':
      await speak(
        `I heard "${intent.raw}" but I don't know that command yet.`,
      );
      return;
  }
}
