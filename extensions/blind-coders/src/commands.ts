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

export type SpeakFn = (text: string) => Promise<void>;

/** Hooks for intents that need the voice session (owned by extension.ts). */
export interface IntentHooks {
  onStopListening?: () => void;
  onStartTranslation?: () => Promise<void>;
  onStopTranslation?: () => void;
}

/** How many lines `readFile` speaks before stopping (code is long to hear). */
const READ_FILE_MAX_LINES = 100;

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

/** Read the whole active file aloud (capped — code is long to listen to). */
export async function readFile(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const doc = editor.document;
  const total = doc.lineCount;
  const count = Math.min(total, READ_FILE_MAX_LINES);
  const lines: string[] = [];
  for (let i = 0; i < count; i++) {
    lines.push(doc.lineAt(i).text);
  }
  const note =
    total > READ_FILE_MAX_LINES
      ? ` Stopping at line ${READ_FILE_MAX_LINES} of ${total}.`
      : '';
  await speak(
    `Reading ${doc.fileName.split(/[\\/]/).pop()}, ${total} lines.${note} ${lines.join('\n')}`,
  );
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
    case 'stopListening':
      hooks.onStopListening?.();
      return;
    case 'startTranslation':
      if (hooks.onStartTranslation) {
        await hooks.onStartTranslation();
      } else {
        await speak('Translation needs the voice session. Say start listening first.');
      }
      return;
    case 'stopTranslation':
      hooks.onStopTranslation?.();
      return;
    case 'unknown':
      await speak(
        `I heard "${intent.raw}" but I don't know that command yet.`,
      );
      return;
  }
}
