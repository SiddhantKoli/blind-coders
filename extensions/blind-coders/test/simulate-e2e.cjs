/**
  * Scripted end-to-end check of the simulate-voice-command path.
  *
  * Loads the COMPILED extension code (run `npm run compile` first) with a
  * stubbed `vscode` module, then runs scripted phrases through the exact
  * parser + handler pipeline that live speech uses. No VS Code test host,
  * no mic, no API key needed.
  *
  * Run with: npm run test:e2e
  */

'use strict';

const assert = require('node:assert/strict');
const Module = require('module');
const path = require('node:path');

const OUT = path.join(__dirname, '..', 'out');

// ---------------------------------------------------------------------------
// Minimal `vscode` stub — records what the extension does to the editor.
// ---------------------------------------------------------------------------

const calls = {
  showTextDocument: [],
  executeCommand: [],
  executeTask: [],
  messages: [],
  terminalSendText: [],
  terminalsCreated: 0,
  applyEdit: [],
  debugStart: [],
  git: { add: [], commit: [], push: 0, checkout: [], status: 0 },
  configUpdates: [],
  webviewMessages: [],
};

class Uri {
  constructor(fsPath) {
    this.fsPath = fsPath;
    this.scheme = 'file';
    this.path = fsPath;
  }
  static file(fsPath) {
    return new Uri(fsPath);
  }
  toString() {
    return `file://${this.fsPath}`;
  }
}

class Position {
  constructor(line, character) {
    this.line = line;
    this.character = character;
  }
}

class Range {
  constructor(start, end) {
    this.start = start instanceof Position ? start : new Position(start, 0);
    this.end = end instanceof Position ? end : new Position(end, 0);
  }
  get isEmpty() {
    return (
      this.start.line === this.end.line &&
      this.start.character === this.end.character
    );
  }
  contains(position) {
    const compare = (a, b) => a.line - b.line || a.character - b.character;
    return compare(position, this.start) >= 0 && compare(position, this.end) <= 0;
  }
}

class Selection extends Range {
  constructor(anchor, active) {
    super(anchor, active);
    this.anchor = anchor;
    this.active = active;
  }
}

class Location {
  constructor(uri, rangeOrPosition) {
    this.uri = uri;
    this.range =
      rangeOrPosition instanceof Range
        ? rangeOrPosition
        : new Range(rangeOrPosition, rangeOrPosition);
  }
}

class SourceBreakpoint {
  constructor(location, enabled = true, condition, hitCondition, logMessage) {
    this.location = location;
    this.enabled = enabled;
    this.condition = condition;
    this.hitCondition = hitCondition;
    this.logMessage = logMessage;
  }
}

class TextEdit {
  constructor(range, newText) {
    this.range = range;
    this.newText = newText;
  }
}

class WorkspaceEdit {
  constructor() {
    this._entries = new Map();
  }
  set(uri, edits) {
    this._entries.set(uri.toString(), { uri, edits });
  }
  entries() {
    return [...this._entries.values()].map(({ uri, edits }) => [uri, edits]);
  }
  get size() {
    let n = 0;
    for (const { edits } of this._entries.values()) {
      n += edits.length;
    }
    return n;
  }
}

const CodeActionKind = {
  Empty: { value: '' },
  QuickFix: { value: 'quickfix' },
  Refactor: { value: 'refactor' },
  RefactorExtract: { value: 'refactor.extract' },
  RefactorInline: { value: 'refactor.inline' },
  RefactorRewrite: { value: 'refactor.rewrite' },
  Source: { value: 'source' },
  SourceOrganizeImports: { value: 'source.organizeImports' },
};

// --- Fake `git` CLI (for diff review: `git diff` / `git apply`) ----------
// The first `git diff` returns two hunks in one file; later diffs return
// nothing, as if the reverted hunk had landed. `git apply` calls are
// recorded so the test can prove the revert really ran, with the patch.
const CANNED_DIFF = [
  'diff --git a/src/auth.ts b/src/auth.ts',
  'index 1111111..2222222 100644',
  '--- a/src/auth.ts',
  '+++ b/src/auth.ts',
  '@@ -2,2 +2,4 @@ function login(user) {',
  '   const token = authenticate(user);',
  '-  if (!token) return null;',
  '+  if (!token) {',
  '+    return null;',
  '+  }',
  '@@ -10,2 +11,2 @@ function logout() {',
  '   session = null;',
  '-  clearSession();',
  '+  clearSession("user");',
  '',
].join('\n');
const gitCliCalls = { diff: 0, apply: [] };
function fakeExecFile(file, args, options, callback) {
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  if (typeof args === 'function') {
    callback = args;
    args = [];
  }
  if (file !== 'git') {
    return origLoad('node:child_process').execFile(
      file,
      args,
      options,
      callback,
    );
  }
  if (args[0] === 'diff') {
    gitCliCalls.diff += 1;
    const stdout = gitCliCalls.diff === 1 ? CANNED_DIFF : '';
    return process.nextTick(() => callback(null, { stdout, stderr: '' }));
  }
  if (args[0] === 'apply') {
    gitCliCalls.apply.push({ args, input: options?.input });
    return process.nextTick(() => callback(null, { stdout: '', stderr: '' }));
  }
  return process.nextTick(() =>
    callback(new Error(`unexpected git ${args[0]}`)),
  );
}

const DiagnosticSeverity = { Error: 0, Warning: 1, Information: 2, Hint: 3 };
const SymbolKind = { File: 0, Module: 1, Namespace: 2, Package: 3, Class: 4, Method: 5, Property: 6, Field: 7, Constructor: 8, Enum: 9, Interface: 10, Function: 11, Variable: 12, Constant: 13, String: 14, Number: 15, Boolean: 16, Array: 17, Object: 18, Key: 19, Null: 20, EnumMember: 21, Struct: 22, Event: 23, Operator: 24, TypeParameter: 25 };
const TaskGroup = { Clean: 1, Build: 2, Rebuild: 3, Test: 4 };
const TaskScope = { Global: 1, Workspace: 2 };
const ConfigurationTarget = { Global: 1, Workspace: 2, WorkspaceFolder: 3 };
const StatusBarAlignment = { Left: 1, Right: 2 };
const ViewColumn = { Active: -1, Beside: -2, One: 1, Two: 2 };

class Task {
  constructor(definition, scope, name, source, execution) {
    this.definition = definition;
    this.scope = scope;
    this.name = name;
    this.source = source;
    this.execution = execution;
    this.group = undefined;
  }
}

class ShellExecution {
  constructor(commandLine) {
    this.commandLine = commandLine;
  }
}

function makeDoc(fsPath, lines) {
  const uri = Uri.file(fsPath);
  return {
    uri,
    fileName: fsPath,
    languageId: /\.py$/i.test(fsPath) ? 'python' : 'javascript',
    lineCount: lines.length,
    _lines: lines,
    lineAt(i) {
      return { text: lines[i] ?? '', range: new Range(new Position(i, 0), new Position(i, (lines[i] ?? '').length)) };
    },
    getText(selection) {
      if (!selection || selection.isEmpty) {
        return '';
      }
      if (selection.start.line === selection.end.line) {
        return lines[selection.start.line].slice(selection.start.character, selection.end.character);
      }
      const parts = [lines[selection.start.line].slice(selection.start.character)];
      for (let i = selection.start.line + 1; i < selection.end.line; i++) {
        parts.push(lines[i]);
      }
      parts.push(lines[selection.end.line].slice(0, selection.end.character));
      return parts.join('\n');
    },
    getWordRangeAtPosition(pos) {
      const line = lines[pos.line] ?? '';
      const isWord = (c) => /[A-Za-z0-9_$]/.test(c);
      if (!isWord(line[pos.character] ?? '') && !isWord(line[pos.character - 1] ?? '')) {
        return undefined;
      }
      let start = pos.character;
      while (start > 0 && isWord(line[start - 1])) {
        start -= 1;
      }
      let end = pos.character;
      while (end < line.length && isWord(line[end])) {
        end += 1;
      }
      return new Range(new Position(pos.line, start), new Position(pos.line, end));
    },
    save: async () => true,
  };
}

const AUTH_LINES = [
  'function login(user) {',
  '  const token = authenticate(user);',
  '  if (!token) {',
  '    throw new Error("no token");',
  '  }',
  '  return token;',
  '}',
  '',
  'function logout() {',
  '  clearSession();',
  '}',
  ...Array.from({ length: 39 }, (_, i) => `// filler line ${i + 12}`),
];
const INDEX_LINES = ['import { login } from "./auth";', 'login("siddhant");'];
const FAKE_FILES = {
  '/workspace/src/auth.js': AUTH_LINES,
  '/workspace/src/auth.test.js': ['// auth tests'],
  '/workspace/src/index.ts': INDEX_LINES,
  '/workspace/package.json': ['{ "name": "demo" }'],
  '/workspace/src/scratch.js': Array.from({ length: 8 }, () => ''),
  '/workspace/src/script.py': Array.from({ length: 8 }, () => ''),
};

function makeEditor(doc) {
  return {
    document: doc,
    options: {
      insertSpaces: true,
      tabSize: doc.languageId === 'python' ? 4 : 2,
    },
    selection: new Selection(new Position(0, 0), new Position(0, 0)),
    selections: [new Selection(new Position(0, 0), new Position(0, 0))],
    revealRange() {},
    edit(cb) {
      const ops = [];
      cb({
        insert: (pos, text) => ops.push({ kind: 'insert', pos, text }),
        replace: (range, text) => ops.push({ kind: 'replace', range, text }),
        delete: (range) => ops.push({ kind: 'delete', range }),
      });
      // Apply last-to-first so earlier offsets stay valid.
      ops.sort((a, b) => {
        const pa = a.kind === 'insert' ? a.pos : a.range.start;
        const pb = b.kind === 'insert' ? b.pos : b.range.start;
        return pb.line - pa.line || pb.character - pa.character;
      });
      for (const op of ops) {
        if (op.kind === 'insert') {
          const line = doc._lines[op.pos.line];
          doc._lines[op.pos.line] = line.slice(0, op.pos.character) + op.text + line.slice(op.pos.character);
        } else {
          const { start, end } = op.range;
          const text = op.kind === 'replace' ? op.text : '';
          if (start.line === end.line) {
            const line = doc._lines[start.line];
            doc._lines[start.line] = line.slice(0, start.character) + text + line.slice(end.character);
          } else {
            const before = doc._lines[start.line].slice(0, start.character);
            const after = doc._lines[end.line].slice(end.character);
            const replacement = (before + text + after).split('\n');
            doc._lines.splice(start.line, end.line - start.line + 1, ...replacement);
          }
        }
      }
      return Promise.resolve(true);
    },
  };
}

let currentEditor;
let currentTerminal;

const FAKE_TASKS = [
  Object.assign(new Task({ type: 'npm', script: 'test' }, TaskScope.Workspace, 'test', 'npm'), { group: TaskGroup.Test }),
  Object.assign(new Task({ type: 'npm', script: 'build' }, TaskScope.Workspace, 'build', 'npm'), { group: TaskGroup.Build }),
];

// Shell-integration event listeners, so tests can simulate a terminal
// command starting / finishing (auto-announce) without a live terminal.
const shellExecutionListeners = { start: [], end: [] };
// --- Fake debug session + fake git API (for the debug/git handlers) ------
const debugBreakpoints = [];
let activeDebugSession;
const fakeDebugSession = {
  name: 'test',
  customRequest: async (command, args) => {
    if (command === 'evaluate') {
      return { result: args.expression === 'count' ? '42' : 'undefined' };
    }
    return {};
  },
};

const fakeGitRepo = {
  rootUri: Uri.file('/workspace'),
  state: {
    HEAD: { name: 'main' },
    workingTreeChanges: [
      { uri: Uri.file('/workspace/src/auth.js') },
      { uri: Uri.file('/workspace/src/index.ts') },
    ],
    indexChanges: [],
    mergeChanges: [],
  },
  async status() {
    calls.git.status += 1;
  },
  async add(paths) {
    calls.git.add.push(paths);
  },
  async commit(message) {
    calls.git.commit.push(message);
  },
  async push() {
    calls.git.push += 1;
  },
  async checkout(branch) {
    calls.git.checkout.push(branch);
    this.state.HEAD.name = branch;
  },
  async getBranches() {
    return [{ name: 'main' }, { name: 'feature-x' }];
  },
};
const fakeGitApi = { repositories: [fakeGitRepo] };

// Fake workspace configuration store (see workspace.getConfiguration
// below): display settings start at their defaults and change when a
// display command runs.
const configStore = {};
const configDefaults = {
  'workbench.colorTheme': 'Default Dark Modern',
  'editor.fontSize': 14,
  'editor.wordWrap': 'off',
  'editor.accessibilitySupport': 'auto',
  'blindCoders.earconsEnabled': true,
};

const vscodeStub = {
  Uri,
  Position,
  Range,
  Selection,
  Location,
  SourceBreakpoint,
  TextEdit,
  WorkspaceEdit,
  CodeActionKind,
  DiagnosticSeverity,
  SymbolKind,
  TaskGroup,
  TaskScope,
  ConfigurationTarget,
  Task,
  ShellExecution,
  StatusBarAlignment,
  ViewColumn,
  window: {
    get activeTextEditor() {
      return currentEditor;
    },
    get activeTerminal() {
      return currentTerminal;
    },
    showTextDocument(doc) {
      currentEditor = makeEditor(doc);
      calls.showTextDocument.push(doc);
      return Promise.resolve(currentEditor);
    },
    showInformationMessage: (m) => { calls.messages.push(['info', m]); return Promise.resolve(undefined); },
    showInputBox: () => Promise.resolve(undefined),
    showWarningMessage: (m) => { calls.messages.push(['warn', m]); return Promise.resolve(undefined); },
    showErrorMessage: (m) => { calls.messages.push(['error', m]); return Promise.resolve(undefined); },
    createTerminal(name) {
      calls.terminalsCreated += 1;
      currentTerminal = {
        name,
        show() {},
        sendText(t) { calls.terminalSendText.push(t); },
        dispose() {},
      };
      return currentTerminal;
    },
    createOutputChannel: () => ({ appendLine() {}, dispose() {}, show() {} }),
    createStatusBarItem: () => ({ text: '', tooltip: '', command: '', show() {}, dispose() {} }),
    createWebviewPanel: () => ({
      webview: {
        html: '',
        postMessage: (msg) => { calls.webviewMessages.push(msg); return Promise.resolve(true); },
      },
      onDidDispose: () => ({ dispose() {} }),
      dispose() {},
    }),
    onDidStartTerminalShellExecution: (fn) => {
      shellExecutionListeners.start.push(fn);
      return { dispose() {} };
    },
    onDidEndTerminalShellExecution: (fn) => {
      shellExecutionListeners.end.push(fn);
      return { dispose() {} };
    },
  },
  workspace: {
    workspaceFolders: [{ uri: Uri.file('/workspace'), name: 'workspace', index: 0 }],
    // Fake workspace configuration: a stateful store so display commands
    // (high contrast, font size, word wrap, screen reader mode) can be
    // verified end to end. Updates are recorded in calls.configUpdates.
    getConfiguration: (section) =>
      section === 'launch'
        ? { get: (key, def) => (key === 'configurations' ? [] : def) }
        : {
            get: (key, def) => {
              const full = `${section}.${key}`;
              if (full in configStore) {
                return configStore[full];
              }
              if (full in configDefaults) {
                return configDefaults[full];
              }
              return def;
            },
            update: async (key, value) => {
              configStore[`${section}.${key}`] = value;
              calls.configUpdates.push([`${section}.${key}`, value]);
            },
          },
    findFiles(pattern) {
      const query = pattern.replace(/^\*\*\/\*/, '').replace(/\*$/, '');
      return Promise.resolve(
        Object.keys(FAKE_FILES)
          .filter((p) => p.toLowerCase().includes(query.toLowerCase()))
          .map((p) => Uri.file(p)),
      );
    },
    openTextDocument(uri) {
      if (uri && typeof uri === 'object' && typeof uri.content === 'string') {
        // Untitled document from content (read for braille).
        return Promise.resolve(
          makeDoc('untitled:braille-copy', uri.content.split('\n')),
        );
      }
      return Promise.resolve(makeDoc(uri.fsPath, [...(FAKE_FILES[uri.fsPath] ?? [''])]));
    },
    async applyEdit(edit) {
      calls.applyEdit.push(edit);
      for (const [uri, edits] of edit.entries()) {
        // Edits land in the live open document when it matches, else in
        // the fake file store (so workspace replaces are observable).
        const target =
          currentEditor && currentEditor.document.uri.fsPath === uri.fsPath
            ? currentEditor.document._lines
            : FAKE_FILES[uri.fsPath];
        if (!target) {
          continue;
        }
        const sorted = [...edits].sort(
          (a, b) =>
            b.range.start.line - a.range.start.line ||
            b.range.start.character - a.range.start.character,
        );
        for (const e of sorted) {
          const { start, end } = e.range;
          if (start.line === end.line) {
            target[start.line] =
              target[start.line].slice(0, start.character) +
              e.newText +
              target[start.line].slice(end.character);
          } else {
            const before = target[start.line].slice(0, start.character);
            const after = target[end.line].slice(end.character);
            target.splice(
              start.line,
              end.line - start.line + 1,
              ...(before + e.newText + after).split('\n'),
            );
          }
        }
      }
      return true;
    },
  },
  languages: {
    getDiagnostics(uri) {
      if (uri.fsPath !== '/workspace/src/auth.js') {
        return [];
      }
      return [
        { range: new Range(new Position(4, 2), new Position(4, 10)), message: 'Missing semicolon', severity: DiagnosticSeverity.Error },
        { range: new Range(new Position(11, 0), new Position(11, 5)), message: "'user' is not defined", severity: DiagnosticSeverity.Error },
        { range: new Range(new Position(20, 4), new Position(20, 9)), message: 'Unused variable', severity: DiagnosticSeverity.Warning },
      ];
    },
  },
  commands: {
    executeCommand(command, ...args) {
      calls.executeCommand.push(command);
      if (command === 'vscode.executeDocumentSymbolProvider') {
        // Ranges match AUTH_LINES: login lines 1-7, logout lines 9-11.
        // Only auth.js has symbols in this harness; other files have none.
        if (args[0] && args[0].fsPath === '/workspace/src/auth.js') {
          return Promise.resolve([
            { name: 'login', kind: 11, range: new Range(new Position(0, 0), new Position(6, 1)), detail: '', children: [] },
            { name: 'logout', kind: 11, range: new Range(new Position(8, 0), new Position(10, 1)), detail: '', children: [] },
          ]);
        }
        return Promise.resolve([]);
      }
      if (command === 'vscode.executeHoverProvider') {
        return Promise.resolve([
          { contents: [{ value: '**Logs** a user in and `returns` a token.' }] },
        ]);
      }
      if (command === 'vscode.executeWorkspaceSymbolProvider') {
        const query = String(args[0] ?? '').toLowerCase();
        if (query === 'login') {
          return Promise.resolve([
            { name: 'login', kind: 11, location: new Location(Uri.file('/workspace/src/auth.js'), new Range(new Position(0, 0), new Position(6, 1))) },
          ]);
        }
        return Promise.resolve([]);
      }
      if (command === 'vscode.executeReferenceProvider') {
        // login is referenced at its definition (auth.js line 1, filtered
        // out by the handler) and once in index.ts line 2.
        return Promise.resolve([
          new Location(Uri.file('/workspace/src/auth.js'), new Range(new Position(0, 0), new Position(0, 5))),
          new Location(Uri.file('/workspace/src/index.ts'), new Range(new Position(1, 0), new Position(1, 5))),
        ]);
      }
      if (command === 'vscode.executeDocumentRenameProvider') {
        // Fake language server: renames every whole-word occurrence of
        // the word under the cursor in the open document.
        const [uri, position, newName] = args;
        const edit = new WorkspaceEdit();
        const doc = currentEditor?.document;
        if (doc && doc.uri.fsPath === uri.fsPath) {
          const range = doc.getWordRangeAtPosition(position);
          if (range) {
            const oldName = doc.getText(range);
            const escaped = oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const edits = [];
            doc._lines.forEach((line, i) => {
              const re = new RegExp(`\\b${escaped}\\b`, 'g');
              let m;
              while ((m = re.exec(line)) !== null) {
                edits.push(
                  new TextEdit(
                    new Range(new Position(i, m.index), new Position(i, m.index + oldName.length)),
                    newName,
                  ),
                );
              }
            });
            edit.set(uri, edits);
          }
        }
        return Promise.resolve(edit);
      }
      if (command === 'vscode.executeCodeActionProvider') {
        // Fake language server: one extract action replacing the
        // selection with a call to the extracted function.
        const edit = new WorkspaceEdit();
        const sel = currentEditor.selection;
        edit.set(currentEditor.document.uri, [
          new TextEdit(new Range(sel.start, sel.end), 'extractedFunction();'),
        ]);
        return Promise.resolve([
          { title: 'Extract to function', kind: { value: 'refactor.extract.function' }, edit },
        ]);
      }
      return Promise.resolve(undefined);
    },
  },
  tasks: {
    fetchTasks: () => Promise.resolve([...FAKE_TASKS]),
    executeTask(task) {
      calls.executeTask.push(task);
      return Promise.resolve({ terminate: () => {} });
    },
  },
  debug: {
    get breakpoints() {
      return debugBreakpoints;
    },
    get activeDebugSession() {
      return activeDebugSession;
    },
    addBreakpoints(bps) {
      debugBreakpoints.push(...bps);
    },
    removeBreakpoints(bps) {
      for (const bp of bps) {
        const i = debugBreakpoints.indexOf(bp);
        if (i >= 0) {
          debugBreakpoints.splice(i, 1);
        }
      }
    },
    async startDebugging(folder, config) {
      calls.debugStart.push({ folder, config });
      activeDebugSession = fakeDebugSession;
      return true;
    },
    async stopDebugging() {
      activeDebugSession = undefined;
      return true;
    },
  },
  extensions: {
    getExtension(id) {
      if (id === 'vscode.git') {
        return {
          isActive: true,
          exports: { getAPI: () => fakeGitApi },
          activate: async () => {},
        };
      }
      return undefined;
    },
  },
};

// Intercept every `require('vscode')` — and `node:child_process`'s
// execFile, so diff review's `git diff` / `git apply` run against the
// fake CLI above instead of the real repo — before loading the
// extension code.
const origLoad = Module._load;
Module._load = function (request, ...args) {
  if (request === 'vscode') {
    return vscodeStub;
  }
  if (request === 'node:child_process') {
    return { ...origLoad.call(this, request, ...args), execFile: fakeExecFile };
  }
  return origLoad.call(this, request, ...args);
};

delete process.env.GRADIUM_API_KEY;

const { parseVoiceCommand } = require(path.join(OUT, 'parser.js'));
const commands = require(path.join(OUT, 'commands.js'));
const { TerminalReader } = require(path.join(OUT, 'terminalReader.js'));
const audio = require(path.join(OUT, 'audio.js'));
const sidebarModule = require(path.join(OUT, 'sidebar.js'));
const voiceclone = require(path.join(OUT, 'voiceclone.js'));
const { GradiumVoice, NoApiKeyError, readVoiceSettings } = require(path.join(OUT, 'gradium.js'));
const macrosModule = require(path.join(OUT, 'macros.js'));
const offlineVoice = require(path.join(OUT, 'offlineVoice.js'));
const os = require('node:os');
const fs = require('node:fs');

// ---------------------------------------------------------------------------
// Tiny test runner.
// ---------------------------------------------------------------------------

const spoken = [];
async function speak(text) {
  spoken.push(text);
}

let passed = 0;
let failed = 0;
async function check(name, fn) {
  spoken.length = 0;
  try {
    await fn();
    passed += 1;
    console.log(`ok - ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`FAIL - ${name}\n  ${err.message}`);
  }
}

async function dispatch(phrase, extraHooks = {}) {
  // While teaching a command, every transcript belongs to the teach flow,
  // exactly as extension.ts routes it.
  if (teachSession.active) {
    await teachSession.handle(phrase);
    return;
  }
  await commands.executeIntent(parseVoiceCommand(phrase, macroStore), speak, {
    onStopListening: () => { calls.messages.push(['info', 'STOPPED']); },
    onStartTranslation: async (targetLanguage) => { calls.messages.push(['info', 'TRANSLATE-START']); translateTargets.push(targetLanguage); },
    onStopTranslation: () => { calls.messages.push(['info', 'TRANSLATE-STOP']); },
    getMacros: () => macroStore,
    saveMacros: async (macros) => { macroStore = macros; },
    onTeachCommand: async () => { await teachSession.start(); },
    ...extraHooks,
    onCloneVoice: async () => {
      // No API key in this harness: the flow must explain and stop.
      await voiceclone.cloneVoiceFlow({ hasKey: () => false }, speak);
    },
  });
}

// In-memory macro store for the macro checks (stands in for the
// blindCoders.macros setting, which the stub returns as empty).
let macroStore = [];
let teachSession = new macrosModule.TeachSession({
  speak,
  getMacros: () => macroStore,
  saveMacro: async (macro) => { macroStore = [...macroStore, macro]; },
});
function resetMacros() {
  macroStore = [];
  teachSession = new macrosModule.TeachSession({
    speak,
    getMacros: () => macroStore,
    saveMacro: async (macro) => { macroStore = [...macroStore, macro]; },
  });
}

const translateTargets = [];

(async () => {
  await check('open file picks the best match and speaks it', async () => {
    await dispatch('open file auth');
    assert.equal(calls.showTextDocument.at(-1).fileName, '/workspace/src/auth.js');
    assert.match(spoken.at(-1), /Opened auth\.js/);
  });

  await check('go to line understands number words', async () => {
    await dispatch('go to line forty two');
    assert.equal(currentEditor.selection.active.line, 41);
    assert.match(spoken.at(-1), /^Line 42:/);
  });

  await check('read errors summarizes diagnostics', async () => {
    await dispatch('read errors');
    assert.match(spoken.at(-1), /3 problems: 2 errors, 1 warnings/);
  });

  await check('next / previous error walks diagnostics', async () => {
    await dispatch('next error');
    assert.equal(currentEditor.selection.active.line, 4);
    assert.match(spoken.at(-1), /Problem 1 of 3/);
    await dispatch('next error');
    assert.equal(currentEditor.selection.active.line, 11);
    assert.match(spoken.at(-1), /Problem 2 of 3/);
    await dispatch('previous error');
    assert.equal(currentEditor.selection.active.line, 4);
    assert.match(spoken.at(-1), /Problem 1 of 3/);
  });

  await check('go to function jumps to the symbol', async () => {
    await dispatch('go to function login');
    assert.equal(currentEditor.selection.active.line, 0);
    assert.match(spoken.at(-1), /Jumped to login, line 1/);
  });

  await check("what's in this file lists symbols with line numbers", async () => {
    await dispatch('open file auth');
    await dispatch("what's in this file");
    assert.match(spoken.at(-1), /auth\.js has 2 symbols/);
    assert.match(spoken.at(-1), /function login, line 1/);
    assert.match(spoken.at(-1), /function logout, line 9/);
    assert.match(spoken.at(-1), /Say go to, then a name, to jump to it/);
    await dispatch('list functions');
    assert.match(spoken.at(-1), /function login, line 1/);
  });

  await check('explain this function uses hover docs and local structure counts', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(2, 0), new Position(2, 0));
    await dispatch('explain this function');
    assert.match(spoken.at(-1), /function login, lines 1 to 7/);
    assert.match(spoken.at(-1), /Signature: function login\(user\) \{/);
    assert.match(spoken.at(-1), /Documentation says: Logs a user in and returns a token/);
    assert.match(spoken.at(-1), /It has 7 lines, 0 loops, 1 branch, 2 function calls, and 1 return/);
    assert.match(spoken.at(-1), /no AI or network was used/);
  });

  await check('explain function with the cursor outside any function asks to move', async () => {
    await dispatch('open file index.ts');
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('explain this function');
    assert.match(spoken.at(-1), /Move the cursor inside a function/);
  });

  await check('where is this used finds references for the symbol at the cursor', async () => {
    await dispatch('open file auth');
    // Cursor on the word "login" in "function login(user) {".
    currentEditor.selection = new Selection(new Position(0, 10), new Position(0, 10));
    await dispatch('where is this used');
    assert.match(spoken.at(-1), /login is used in 1 place: index\.ts, line 2/);
  });

  await check('where is a named symbol used resolves it workspace-wide', async () => {
    await dispatch('open file auth');
    await dispatch('where is login used');
    assert.match(spoken.at(-1), /login is used in 1 place: index\.ts, line 2/);
    await dispatch('find usages of nope');
    assert.match(spoken.at(-1), /No symbol named nope found/);
  });

  await check('what does this error mean explains the diagnostic at the cursor', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(4, 0), new Position(4, 0));
    await dispatch('what does this error mean');
    assert.match(spoken.at(-1), /Line 5\. The error says: Missing semicolon/);
    assert.match(spoken.at(-1), /In plain language:/);
    assert.match(spoken.at(-1), /semicolon/);
    assert.match(spoken.at(-1), /What to check:/);
    currentEditor.selection = new Selection(new Position(11, 0), new Position(11, 0));
    await dispatch('explain this error');
    assert.match(spoken.at(-1), /Line 12/);
    assert.match(spoken.at(-1), /'user' is not defined/);
    assert.match(spoken.at(-1), /never declared/);
  });

  await check('explain error says so when the knowledge base has no entry', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(20, 0), new Position(20, 0));
    await dispatch('what does this error mean');
    assert.match(spoken.at(-1), /don't have a plain-language explanation/);
    assert.match(spoken.at(-1), /Unused variable/);
  });

  await check('both Muse voice commands explain the missing key and fall back locally', async () => {
    const secretReads = [];
    const museSecrets = { get: async (name) => { secretReads.push(name); } };
    const originalFetch = globalThis.fetch;
    let requests = 0;
    globalThis.fetch = async () => {
      requests += 1;
      throw new Error('Unexpected Muse request without a key');
    };
    try {
      await dispatch('open file auth');
      currentEditor.selection = new Selection(new Position(4, 0), new Position(4, 0));
      await dispatch('Explain with Muse.', { museSecrets });
      assert.match(spoken.at(-1), /Muse API key is needed for AI explanations/);
      assert.match(spoken.at(-1), /function login, lines 1 to 7/);
      assert.match(spoken.at(-1), /no AI or network was used/);

      await dispatch('Ask Muse about this error.', { museSecrets });
      assert.match(spoken.at(-1), /Muse API key is needed for AI explanations/);
      assert.match(spoken.at(-1), /Line 5\. The error says: Missing semicolon/);
      assert.deepEqual(secretReads, ['blindCoders.museApiKey', 'blindCoders.museApiKey']);
      assert.equal(requests, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('Muse voice commands read the model response for a selection, function, and diagnostic', async () => {
    const museSecrets = { get: async () => 'test-muse-key' };
    const originalFetch = globalThis.fetch;
    const requests = [];
    const answer = 'The code signs in a user.';
    globalThis.fetch = async (_url, init) => {
      requests.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ output_text: answer }));
    };
    try {
      await dispatch('open file auth');
      currentEditor.selection = new Selection(new Position(0, 9), new Position(0, 14));
      await dispatch('explain with Muse', { museSecrets });
      assert.equal(requests[0].input, 'login');
      assert.equal(spoken.at(-1), answer);

      currentEditor.selection = new Selection(new Position(4, 0), new Position(4, 0));
      await dispatch('explain with Muse', { museSecrets });
      assert.match(requests[1].input, /^function login\(user\)/);
      assert.doesNotMatch(requests[1].input, /function logout/);
      assert.equal(spoken.at(-1), answer);

      currentEditor.selection = new Selection(new Position(11, 0), new Position(11, 0));
      await dispatch('ask Muse about this error', { museSecrets });
      assert.match(requests[2].input, /^Diagnostic: .*'user' is not defined/);
      assert.match(requests[2].input, /function logout/);
      assert.match(requests[2].instructions, /suggest a fix/);
      assert.equal(spoken.at(-1), answer);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('read selection speaks the selected text', async () => {
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 5));
    await dispatch('read selection');
    assert.equal(spoken.at(-1), 'funct');
  });

  await check('read file speaks the first 40-line chunk, then continues', async () => {
    await dispatch('open file auth');
    await dispatch('read file');
    assert.match(spoken.at(-1), /Reading auth\.js, lines 1 to 40 of 50/);
    assert.match(spoken.at(-1), /Line 40 of 50 — say continue reading for more/);
    assert.match(spoken.at(-1), /function login/);
    assert.doesNotMatch(spoken.at(-1), /filler line 50/);
    await dispatch('continue reading');
    assert.match(spoken.at(-1), /Reading auth\.js, lines 41 to 50 of 50/);
    assert.match(spoken.at(-1), /filler line 50/);
    assert.match(spoken.at(-1), /End of file/);
    // After the end, reading restarts from the top.
    await dispatch('continue reading');
    assert.match(spoken.at(-1), /Reading auth\.js, lines 1 to 40 of 50/);
  });

  await check('read file on a short file reads it whole and ends', async () => {
    await dispatch('open file index.ts');
    await dispatch('read file');
    assert.match(spoken.at(-1), /Reading index\.ts, lines 1 to 2 of 2/);
    assert.match(spoken.at(-1), /End of file/);
  });

  await check('dictate inserts text at the cursor', async () => {
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('dictate hello world');
    assert.ok(currentEditor.document._lines[0].startsWith('hello world'));
    assert.match(spoken.at(-1), /Inserted: hello world/);
  });

  await check('codegen inserts JS function, variable, if and for at the cursor', async () => {
    await dispatch('open file scratch.js');
    assert.equal(currentEditor.document.fileName, '/workspace/src/scratch.js');
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('make a function called login that takes username and password');
    assert.equal(
      currentEditor.document._lines[0],
      'function login(username, password) {\n  \n}',
    );
    assert.equal(currentEditor.selection.active.line, 1);
    assert.equal(currentEditor.selection.active.character, 2);
    assert.match(spoken.at(-1), /Created function login/);
    assert.match(spoken.at(-1), /function login\(username, password\)/);

    currentEditor.selection = new Selection(new Position(1, 0), new Position(1, 0));
    await dispatch('create a variable called count set to zero');
    assert.equal(currentEditor.document._lines[1], 'const count = 0;');
    assert.match(spoken.at(-1), /Created variable count/);

    currentEditor.selection = new Selection(new Position(2, 0), new Position(2, 0));
    await dispatch('add an if statement checking user is logged in');
    assert.equal(
      currentEditor.document._lines[2],
      'if (user.isLoggedIn) {\n  \n}',
    );
    assert.equal(currentEditor.selection.active.line, 3);
    assert.equal(currentEditor.selection.active.character, 2);

    currentEditor.selection = new Selection(new Position(3, 0), new Position(3, 0));
    await dispatch('add a for loop over users');
    assert.equal(
      currentEditor.document._lines[3],
      'for (const user of users) {\n  \n}',
    );
    assert.equal(currentEditor.selection.active.line, 4);
    assert.equal(currentEditor.selection.active.character, 2);
  });

  await check('codegen inserts JS log, comment, class and return at the cursor', async () => {
    currentEditor.selection = new Selection(new Position(4, 0), new Position(4, 0));
    await dispatch('add a console log saying hello');
    assert.equal(currentEditor.document._lines[4], 'console.log("hello");');
    assert.equal(currentEditor.selection.active.line, 4);
    assert.equal(currentEditor.selection.active.character, 'console.log("hello");'.length);

    currentEditor.selection = new Selection(new Position(5, 0), new Position(5, 0));
    await dispatch('add a comment saying fix this later');
    assert.equal(currentEditor.document._lines[5], '// fix this later');

    currentEditor.selection = new Selection(new Position(6, 0), new Position(6, 0));
    await dispatch('create a class called user');
    assert.equal(currentEditor.document._lines[6], 'class User {\n  \n}');
    assert.equal(currentEditor.selection.active.line, 7);
    assert.equal(currentEditor.selection.active.character, 2);

    currentEditor.selection = new Selection(new Position(7, 0), new Position(7, 0));
    await dispatch('return user');
    assert.equal(currentEditor.document._lines[7], 'return user;');
    assert.match(spoken.at(-1), /Returned user/);
  });

  await check('codegen inserts Python constructs at the cursor', async () => {
    await dispatch('open file script.py');
    assert.equal(currentEditor.document.fileName, '/workspace/src/script.py');
    assert.equal(currentEditor.document.languageId, 'python');
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('make a function called login that takes username and password');
    assert.equal(
      currentEditor.document._lines[0],
      'def login(username, password):\n    pass',
    );
    assert.equal(currentEditor.selection.active.line, 1);
    assert.equal(currentEditor.selection.active.character, 8);

    currentEditor.selection = new Selection(new Position(1, 0), new Position(1, 0));
    await dispatch('create a variable called count set to zero');
    assert.equal(currentEditor.document._lines[1], 'count = 0');

    currentEditor.selection = new Selection(new Position(2, 0), new Position(2, 0));
    await dispatch('add a for loop over users');
    assert.equal(
      currentEditor.document._lines[2],
      'for user in users:\n    pass',
    );
    assert.equal(currentEditor.selection.active.line, 3);
    assert.equal(currentEditor.selection.active.character, 8);

    currentEditor.selection = new Selection(new Position(3, 0), new Position(3, 0));
    await dispatch('add a console log saying hello');
    assert.equal(currentEditor.document._lines[3], 'print("hello")');

    currentEditor.selection = new Selection(new Position(4, 0), new Position(4, 0));
    await dispatch('add an if statement checking user is logged in');
    assert.equal(
      currentEditor.document._lines[4],
      'if user.is_logged_in:\n    pass',
    );

    currentEditor.selection = new Selection(new Position(5, 0), new Position(5, 0));
    await dispatch('create a class called user');
    assert.equal(currentEditor.document._lines[5], 'class User:\n    pass');

    currentEditor.selection = new Selection(new Position(6, 0), new Position(6, 0));
    await dispatch('return user');
    assert.equal(currentEditor.document._lines[6], 'return user');
  });

  await check('codegen honours base indent and falls back to dictation', async () => {
    await dispatch('open file scratch.js');
    currentEditor.document._lines[0] = '  ';
    currentEditor.selection = new Selection(new Position(0, 2), new Position(0, 2));
    await dispatch('make a function called login that takes username and password');
    assert.equal(
      currentEditor.document._lines[0],
      '  function login(username, password) {\n    \n  }',
    );
    assert.equal(currentEditor.selection.active.line, 1);
    assert.equal(currentEditor.selection.active.character, 4);

    // Unparseable code request is dictated verbatim, never garbage.
    currentEditor.selection = new Selection(new Position(1, 0), new Position(1, 0));
    await dispatch('create a function called 42');
    assert.equal(currentEditor.document._lines[1], 'create a function called 42');
    assert.match(spoken.at(-1), /dictated it instead/);

    // Raw dictate still works unchanged after codegen.
    currentEditor.selection = new Selection(new Position(2, 0), new Position(2, 0));
    await dispatch('dictate hello world');
    assert.ok(currentEditor.document._lines[2].startsWith('hello world'));
    assert.match(spoken.at(-1), /Inserted: hello world/);
  });

  await check('run tests executes the test task', async () => {
    await dispatch('run tests');
    assert.equal(calls.executeTask.at(-1).name, 'test');
    assert.match(spoken.at(-1), /Started test task: test/);
  });

  await check('open terminal creates and shows a terminal', async () => {
    await dispatch('open terminal');
    assert.equal(calls.terminalsCreated, 1);
    assert.match(spoken.at(-1), /Terminal open/);
  });

  await check('read terminal with nothing captured says so', async () => {
    const reader = new TerminalReader(() => {});
    await dispatch('read terminal', { terminalReader: reader });
    assert.match(spoken.at(-1), /No terminal output captured yet/);
  });

  await check('read terminal speaks only new output since the last read', async () => {
    const reader = new TerminalReader(() => {});
    reader.feedForTest('first line\nsecond line\nthird line\n');
    await dispatch('read terminal', { terminalReader: reader });
    assert.match(spoken.at(-1), /Terminal output, 3 lines/);
    assert.match(spoken.at(-1), /first line/);
    await dispatch('read terminal', { terminalReader: reader });
    assert.match(spoken.at(-1), /No new terminal output since the last read/);
    assert.match(spoken.at(-1), /Last line: third line/);
    reader.feedForTest('fourth line\n');
    await dispatch('read terminal', { terminalReader: reader });
    assert.match(spoken.at(-1), /Terminal output, 1 line/);
    assert.match(spoken.at(-1), /fourth line/);
  });

  await check('read terminal summarizes long output and read it all reads it', async () => {
    const reader = new TerminalReader(() => {});
    reader.feedForTest(
      Array.from({ length: 12 }, (_, i) => `output line ${i + 1}`).join('\n'),
    );
    await dispatch('read terminal', { terminalReader: reader });
    assert.match(spoken.at(-1), /12 lines/);
    assert.match(spoken.at(-1), /Last line: output line 12/);
    assert.match(spoken.at(-1), /read it all/);
    assert.doesNotMatch(spoken.at(-1), /output line 5/);
    // Feeding again so "read it all" has unread lines to speak verbatim.
    reader.feedForTest('output line 13\n');
    await dispatch('read it all', { terminalReader: reader });
    assert.match(spoken.at(-1), /Terminal output, 13 lines/);
    assert.match(spoken.at(-1), /output line 1/);
    assert.match(spoken.at(-1), /output line 13/);
  });

  await check('read test results parses jest output from the terminal', async () => {
    const reader = new TerminalReader(() => {});
    reader.feedForTest(
      [
        'FAIL src/auth.test.ts',
        '  ● auth › rejects a bad password',
        '    Expected: false',
        '    Received: true',
        '    at Object.<anonymous> (src/auth.test.ts:12:15)',
        '  ✕ rejects a bad password (5 ms)',
        '  ✓ accepts a good password',
        'Tests:       1 failed, 1 passed, 2 total',
        '',
      ].join('\n'),
    );
    await dispatch('which tests failed', { terminalReader: reader });
    assert.match(spoken.at(-1), /1 failed, 1 passed, 2 total/);
    assert.match(spoken.at(-1), /rejects a bad password/);
    assert.match(spoken.at(-1), /auth\.test\.ts line 12/);
    assert.match(spoken.at(-1), /Expected: false/);
  });

  await check('read test results with nothing captured says so', async () => {
    const reader = new TerminalReader(() => {});
    await dispatch('which tests failed', { terminalReader: reader });
    assert.match(spoken.at(-1), /No terminal output captured yet/);
  });

  await check('terminal auto-announce speaks a one-line summary on command end', async () => {
    const announced = [];
    const reader = new TerminalReader((text) => { announced.push(text); });
    reader.start({ subscriptions: [] });
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    const runCommand = async (commandLine, output, exitCode) => {
      const execution = {
        commandLine: { value: commandLine, isTrusted: true, confidence: 2 },
        async *read() { yield output; },
      };
      for (const fn of shellExecutionListeners.start) {
        fn({ terminal: currentTerminal, shellIntegration: {}, execution });
      }
      await tick();
      for (const fn of shellExecutionListeners.end) {
        fn({ terminal: currentTerminal, shellIntegration: {}, execution, exitCode });
      }
      await tick();
    };
    await runCommand('npm test', 'all tests passed\n', 0);
    assert.match(announced.at(-1), /npm test finished successfully/);
    assert.match(announced.at(-1), /Last line: all tests passed/);
    await runCommand('npm run build', 'error: missing script\n', 1);
    assert.match(announced.at(-1), /finished with exit code 1/);
    assert.match(announced.at(-1), /Last line: error: missing script/);
    // Output from the finished commands is also buffered for read-aloud.
    await dispatch('read terminal', { terminalReader: reader });
    assert.match(spoken.at(-1), /all tests passed/);
    reader.dispose();
  });

  await check('toggle sidebar runs the workbench command', async () => {
    await dispatch('toggle sidebar');
    assert.ok(calls.executeCommand.includes('workbench.action.toggleSidebarVisibility'));
  });

  await check('unknown command says so instead of crashing', async () => {
    await dispatch('make me a sandwich');
    assert.match(spoken.at(-1), /don't know that command/);
  });

  await check('stop listening and translation hooks fire', async () => {
    await dispatch('stop listening');
    assert.ok(calls.messages.some(([, m]) => m === 'STOPPED'));
    await dispatch('start translating');
    assert.ok(calls.messages.some(([, m]) => m === 'TRANSLATE-START'));
    await dispatch('stop translating');
    assert.ok(calls.messages.some(([, m]) => m === 'TRANSLATE-STOP'));
  });

  await check('translate to hindi passes the target language to the hook', async () => {
    translateTargets.length = 0;
    await dispatch('translate to hindi');
    assert.equal(translateTargets.at(-1), 'hi');
    assert.ok(calls.messages.some(([, m]) => m === 'TRANSLATE-START'));
    await dispatch('translate');
    assert.equal(translateTargets.at(-1), undefined);
  });

  await check('clone my voice with no key explains and stops', async () => {
    await dispatch('clone my voice');
    assert.match(spoken.at(-1), /need a Gradium API key/i);
  });

  await check('voice clone flow validates the sample before any upload', async () => {
    const saved = [];
    const callsMade = [];
    const fakeClient = {
      hasKey: () => true,
      cloneVoice: async (audioBytes, options) => {
        callsMade.push(options);
        return { uid: 'voice-123', name: 'My voice' };
      },
    };
    const goodBytes = new Uint8Array(500_000);
    const baseDeps = {
      pickSampleFile: async () => ({ fsPath: '/tmp/my-voice.wav' }),
      readSampleFile: async () => goodBytes,
      saveVoiceId: async (uid) => { saved.push(uid); },
      pickLanguage: async () => 'hi',
    };
    await voiceclone.cloneVoiceFlow(fakeClient, speak, baseDeps);
    assert.deepEqual(saved, ['voice-123']);
    assert.equal(callsMade[0].filename, 'my-voice.wav');
    assert.equal(callsMade[0].language, 'hi');
    assert.equal(callsMade[0].inputFormat, 'wav');
    assert.match(spoken.at(-1), /cloned and saved/);

    // A bad format never reaches the SDK.
    callsMade.length = 0;
    saved.length = 0;
    await voiceclone.cloneVoiceFlow(fakeClient, speak, {
      ...baseDeps,
      pickSampleFile: async () => ({ fsPath: '/tmp/voice.ogg' }),
    });
    assert.equal(callsMade.length, 0);
    assert.equal(saved.length, 0);
    assert.match(spoken.at(-1), /\.wav or \.mp3/);

    // Cancelling the picker stops cleanly.
    await voiceclone.cloneVoiceFlow(fakeClient, speak, {
      ...baseDeps,
      pickSampleFile: async () => undefined,
    });
    assert.match(spoken.at(-1), /cancelled/);
  });

  await check('voice settings default to auto source and en target', async () => {
    const settings = readVoiceSettings();
    assert.equal(settings.sourceLanguage, 'auto');
    assert.equal(settings.targetLanguage, 'en');
  });

  await check('voice sidebar tracks status, transcript, pair and history', async () => {
    const posted = [];
    let messageHandler;
    const fakeView = {
      webview: {
        options: {},
        _html: '',
        set html(v) { this._html = v; },
        get html() { return this._html; },
        postMessage: (msg) => { posted.push(msg); return Promise.resolve(true); },
        onDidReceiveMessage: (cb) => { messageHandler = cb; return { dispose() {} }; },
      },
      onDidDispose: () => ({ dispose() {} }),
    };
    const actions = [];
    const provider = new sidebarModule.VoiceSidebarProvider((a) => actions.push(a));
    // State before the view resolves is kept, not lost.
    provider.addCommand('open file auth', 'Opened auth.js.');
    provider.resolveWebviewView(fakeView, {}, {});
    assert.ok(fakeView.webview.html.includes('Transcript'));
    assert.equal(provider.getState().history.length, 1);
    provider.setStatus('listening');
    assert.equal(posted.at(-1).state.status, 'listening');
    provider.setTranscript('open file', false);
    assert.equal(provider.getState().partial, 'open file');
    provider.setTranscript('open file auth', true);
    assert.equal(provider.getState().lastFinal, 'open file auth');
    assert.equal(provider.getState().partial, '');
    provider.setTranslationPair('hi', 'en');
    assert.deepEqual(provider.getState().pair, { source: 'hi', target: 'en' });
    provider.clearTranslationPair();
    assert.equal(provider.getState().pair, undefined);
    for (let i = 0; i < 12; i++) {
      provider.addCommand(`command ${i}`, 'ok');
    }
    assert.equal(provider.getState().history.length, 10);
    assert.equal(provider.getState().history[0].command, 'command 11');
    // Sidebar buttons dispatch actions back to the extension.
    messageHandler({ command: 'cloneVoice' });
    assert.deepEqual(actions, ['cloneVoice']);
  });

  await check('Gradium voice fails gracefully with no API key', async () => {
    const voice = new GradiumVoice();
    assert.equal(voice.hasKey(), false);
    await assert.rejects(
      voice.speak('hello', () => {}),
      (err) => err instanceof NoApiKeyError,
    );
  });

  await check('PCM chunker emits exact 80 ms frames from odd-sized writes', async () => {
    const input = Buffer.alloc(48000);
    for (let i = 0; i < 24000; i++) {
      input.writeInt16LE(Math.floor(12000 * Math.sin((2 * Math.PI * 440 * i) / 24000)), i * 2);
    }
    const frames = [];
    const chunker = audio.createPcmChunker((c) => frames.push(Buffer.from(c)));
    // Feed in awkward pieces, as a recorder process would.
    let pos = 0;
    for (const size of [1000, 3333, 7, 4096, 8192, 12345, 5000, 9000, 4027]) {
      chunker.push(new Uint8Array(input.subarray(pos, pos + size)));
      pos += size;
    }
    chunker.push(new Uint8Array(input.subarray(pos)));
    chunker.flush();
    assert.equal(frames.length, 13); // 48000 bytes = 12.5 frames -> 12 full + 1 padded
    for (const f of frames) {
      assert.equal(f.length, 3840);
    }
    const reassembled = Buffer.concat(frames).subarray(0, 48000);
    assert.ok(reassembled.equals(input), 'reassembled PCM must match the input');
  });

  await check('voice debugging: set, list and remove breakpoints', async () => {
    debugBreakpoints.length = 0;
    currentEditor.selection = new Selection(new Position(4, 0), new Position(4, 0));
    await dispatch('set a breakpoint on this line');
    assert.equal(debugBreakpoints.length, 1);
    assert.equal(debugBreakpoints[0].location.range.start.line, 4);
    assert.match(spoken.at(-1), /Breakpoint set on line 5/);
    await dispatch('set a breakpoint on this line');
    assert.equal(debugBreakpoints.length, 1);
    assert.match(spoken.at(-1), /already a breakpoint/);
    currentEditor.selection = new Selection(new Position(9, 0), new Position(9, 0));
    await dispatch('add breakpoint here');
    assert.equal(debugBreakpoints.length, 2);
    await dispatch('list breakpoints');
    assert.match(spoken.at(-1), /2 breakpoints/);
    assert.match(spoken.at(-1), /line 5/);
    assert.match(spoken.at(-1), /line 10/);
    await dispatch('remove breakpoint');
    assert.equal(debugBreakpoints.length, 1);
    assert.match(spoken.at(-1), /removed/);
    await dispatch('remove breakpoint');
    assert.match(spoken.at(-1), /No breakpoint on line 10/);
  });

  await check('voice debugging: conditional breakpoints', async () => {
    debugBreakpoints.length = 0;
    currentEditor.selection = new Selection(new Position(4, 0), new Position(4, 0));
    await dispatch('break when count is over 10');
    assert.equal(debugBreakpoints.length, 1);
    assert.equal(debugBreakpoints[0].condition, 'count > 10');
    assert.match(spoken.at(-1), /breaks only when count > 10/);
    await dispatch('break when count is over ten');
    assert.equal(debugBreakpoints.length, 1);
    assert.match(spoken.at(-1), /already breaks only when count > 10/);
    await dispatch('list conditional breakpoints');
    assert.match(spoken.at(-1), /1 conditional breakpoint/);
    assert.match(spoken.at(-1), /when count > 10/);
    await dispatch('remove the condition');
    assert.equal(debugBreakpoints.length, 1);
    assert.equal(debugBreakpoints[0].condition, undefined);
    assert.match(spoken.at(-1), /Condition removed/);
    await dispatch('list conditional breakpoints');
    assert.match(spoken.at(-1), /No conditional breakpoints/);
  });

  await check('voice debugging: start, step, evaluate, continue, stop', async () => {
    await dispatch('stop debugging');
    assert.match(spoken.at(-1), /Not debugging/);
    await dispatch('what is the value of count');
    assert.match(spoken.at(-1), /Not debugging/);
    await dispatch('start debugging');
    assert.equal(calls.debugStart.length, 1);
    assert.equal(calls.debugStart[0].config.type, 'node');
    assert.match(spoken.at(-1), /Debugging started/);
    await dispatch('step over');
    assert.ok(calls.executeCommand.includes('workbench.action.debug.stepOver'));
    assert.match(spoken.at(-1), /Stepped over/);
    await dispatch('step into');
    assert.ok(calls.executeCommand.includes('workbench.action.debug.stepInto'));
    await dispatch('step out');
    assert.ok(calls.executeCommand.includes('workbench.action.debug.stepOut'));
    await dispatch('what is the value of count');
    assert.match(spoken.at(-1), /count is 42/);
    await dispatch('continue');
    assert.ok(calls.executeCommand.includes('workbench.action.debug.continue'));
    assert.match(spoken.at(-1), /Continuing/);
    await dispatch('stop debugging');
    assert.match(spoken.at(-1), /Debugging stopped/);
    await dispatch('step over');
    assert.match(spoken.at(-1), /Not debugging/);
  });

  await check('git by voice: status, branch, checkout, commit, push', async () => {
    fakeGitRepo.state.HEAD.name = 'main';
    await dispatch('what changed');
    assert.match(spoken.at(-1), /On branch main/);
    assert.match(spoken.at(-1), /2 changed files/);
    assert.match(spoken.at(-1), /src\/auth\.js/);
    await dispatch('what branch am i on');
    assert.match(spoken.at(-1), /You are on branch main/);
    await dispatch('switch to branch feature-x');
    assert.equal(fakeGitRepo.state.HEAD.name, 'feature-x');
    assert.match(spoken.at(-1), /Switched to branch feature-x/);
    await dispatch('checkout branch nope');
    assert.match(spoken.at(-1), /No branch named nope/);
    assert.equal(fakeGitRepo.state.HEAD.name, 'feature-x');
    await dispatch('switch to branch main');
    assert.equal(fakeGitRepo.state.HEAD.name, 'main');
    await dispatch('commit this with message fix login bug');
    assert.deepEqual(calls.git.add.at(-1), ['src/auth.js', 'src/index.ts']);
    assert.equal(calls.git.commit.at(-1), 'fix login bug');
    assert.match(spoken.at(-1), /Committed: fix login bug/);
    await dispatch('push');
    assert.equal(calls.git.push, 1);
    assert.match(spoken.at(-1), /Pushed/);
  });

  await check('rename by voice renames the symbol at the cursor', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(0, 10), new Position(0, 10));
    await dispatch('rename this to sign in');
    assert.equal(currentEditor.document._lines[0], 'function signIn(user) {');
    assert.match(spoken.at(-1), /Renamed login to signIn/);
    // "rename X to Y" refuses when the cursor is not on X.
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(1, 10), new Position(1, 10));
    await dispatch('rename login to signin');
    assert.match(spoken.at(-1), /cursor is on token, not login/);
    assert.equal(currentEditor.document._lines[0], 'function login(user) {');
    // A cursor on blank space has nothing to rename.
    currentEditor.selection = new Selection(new Position(7, 0), new Position(7, 0));
    await dispatch('rename this to whatever');
    assert.match(spoken.at(-1), /Put the cursor on the name to rename/);
  });

  await check('extract function uses the refactor code action', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(1, 2), new Position(2, 0));
    await dispatch('extract function');
    assert.match(spoken.at(-1), /Extracted into a function/);
    assert.ok(calls.executeCommand.includes('vscode.executeCodeActionProvider'));
    assert.ok(currentEditor.document._lines.join('\n').includes('extractedFunction();'));
    // With no selection there is nothing to extract.
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('extract function');
    assert.match(spoken.at(-1), /Select the code to extract first/);
  });

  await check('find all reads counts and locations, file and workspace', async () => {
    await dispatch('open file auth');
    await dispatch('find all login');
    assert.match(spoken.at(-1), /3 matches for login in 2 files: auth\.js \(1\), index\.ts \(2\)/);
    await dispatch('find all token in this file');
    assert.match(spoken.at(-1), /4 matches for token in this file: line 2, line 3, line 4, line 6/);
    assert.equal(currentEditor.selection.active.line, 1);
    assert.equal(currentEditor.selection.active.character, 8);
    await dispatch('find all zzz');
    assert.match(spoken.at(-1), /No matches for zzz in the workspace/);
    await dispatch('find all zzz in this file');
    assert.match(spoken.at(-1), /No matches for zzz in this file/);
  });

  await check('replace in file replaces every occurrence and reports the count', async () => {
    await dispatch('open file auth');
    await dispatch('replace token with authtoken');
    assert.match(spoken.at(-1), /Replaced 4 occurrences of token with authtoken/);
    assert.equal(currentEditor.document._lines[1], '  const authtoken = authenticate(user);');
    assert.equal(currentEditor.document._lines[5], '  return authtoken;');
    await dispatch('replace zzz with yyy');
    assert.match(spoken.at(-1), /nothing replaced/);
  });

  await check('workspace replace asks first and only applies on confirm', async () => {
    await dispatch('open file auth');
    await dispatch('replace login with signin in workspace');
    assert.match(spoken.at(-1), /Found 3 matches of login in 2 files/);
    assert.match(spoken.at(-1), /Say confirm replace/);
    // Nothing changed yet: the search was read-only.
    assert.equal(currentEditor.document._lines[0], 'function login(user) {');
    await dispatch('confirm replace');
    assert.match(spoken.at(-1), /Replaced 3 occurrences of login with signin across 2 files/);
    assert.equal(currentEditor.document._lines[0], 'function signin(user) {');
    assert.ok(FAKE_FILES['/workspace/src/index.ts'].join('\n').includes('signin'));
    // Confirming again, with nothing pending, says so.
    await dispatch('confirm replace');
    assert.match(spoken.at(-1), /Nothing to confirm/);
    // Cancel drops the pending replace without changing anything.
    await dispatch('replace signin with login in workspace');
    assert.match(spoken.at(-1), /Say confirm replace/);
    await dispatch('cancel replace');
    assert.match(spoken.at(-1), /Replace cancelled/);
    assert.equal(currentEditor.document._lines[0], 'function signin(user) {');
    await dispatch('confirm replace');
    assert.match(spoken.at(-1), /Nothing to confirm/);
  });

  await check('select lines by voice selects whole lines', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(3, 0), new Position(3, 0));
    await dispatch('select the next 3 lines');
    assert.equal(currentEditor.selection.start.line, 3);
    assert.equal(currentEditor.selection.end.line, 5);
    assert.equal(currentEditor.selection.end.character, '  return token;'.length);
    assert.match(spoken.at(-1), /Selected lines 4 to 6/);
    currentEditor.selection = new Selection(new Position(3, 0), new Position(3, 0));
    await dispatch('select previous 2 lines');
    assert.equal(currentEditor.selection.start.line, 2);
    assert.equal(currentEditor.selection.end.line, 3);
    assert.match(spoken.at(-1), /Selected lines 3 to 4/);
    // Past the end of the file the selection clamps, not errors.
    currentEditor.selection = new Selection(new Position(49, 0), new Position(49, 0));
    await dispatch('select the next 5 lines');
    assert.equal(currentEditor.selection.start.line, 49);
    assert.equal(currentEditor.selection.end.line, 49);
    assert.match(spoken.at(-1), /Selected line 50/);
  });

  await check('select all occurrences puts a cursor on each match', async () => {
    await dispatch('open file auth');
    await dispatch('select all occurrences of token');
    assert.equal(currentEditor.selections.length, 4);
    assert.equal(currentEditor.selections[0].start.line, 1);
    assert.match(spoken.at(-1), /Selected 4 occurrences of token/);
    await dispatch('select all occurrences of zzz');
    assert.match(spoken.at(-1), /No matches for zzz in this file/);
  });

  await check('snippets insert for loop, react component, function and class', async () => {
    await dispatch('open file scratch.js');
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('insert a for loop');
    assert.equal(
      currentEditor.document._lines[0],
      'for (let i = 0; i < 10; i++) {\n  \n}',
    );
    assert.equal(currentEditor.selection.active.line, 1);
    assert.equal(currentEditor.selection.active.character, 2);
    assert.match(spoken.at(-1), /Inserted a for loop/);

    currentEditor.selection = new Selection(new Position(1, 0), new Position(1, 0));
    await dispatch('insert a react component called user card');
    assert.match(currentEditor.document._lines[1], /^function UserCard\(\) \{/);
    assert.match(currentEditor.document._lines[1], /export default UserCard;/);
    assert.equal(currentEditor.selection.active.line, 4);
    assert.equal(currentEditor.selection.active.character, 6);
    assert.match(spoken.at(-1), /Inserted a React component called UserCard/);

    currentEditor.selection = new Selection(new Position(2, 0), new Position(2, 0));
    await dispatch('insert a function');
    assert.equal(
      currentEditor.document._lines[2],
      'function myFunction() {\n  \n}',
    );

    currentEditor.selection = new Selection(new Position(3, 0), new Position(3, 0));
    await dispatch('insert a class');
    assert.equal(currentEditor.document._lines[3], 'class MyClass {\n  \n}');

    // React components are JavaScript only: Python gets an explanation.
    await dispatch('open file script.py');
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('insert a react component');
    assert.match(spoken.at(-1), /only available in JavaScript or TypeScript/);
    assert.equal(currentEditor.document._lines[0], '');
  });
  await check('diff review by voice: review, walk, approve, undo reverts one hunk', async () => {
    gitCliCalls.diff = 0;
    gitCliCalls.apply.length = 0;
    await dispatch('review changes');
    assert.match(spoken.at(-1), /2 changes across 1 file/);
    assert.match(spoken.at(-1), /Change 1 of 2, file auth\.ts/);
    assert.match(spoken.at(-1), /Added 3, removed 1/);
    await dispatch('next change');
    assert.match(spoken.at(-1), /Change 2 of 2/);
    assert.match(spoken.at(-1), /Added 1, removed 1/);
    await dispatch('previous change');
    assert.match(spoken.at(-1), /Change 1 of 2/);
    await dispatch('approve this change');
    assert.match(spoken.at(-1), /^Kept\. Change 2 of 2/);
    await dispatch('undo this change');
    assert.equal(gitCliCalls.apply.length, 1);
    assert.deepEqual(gitCliCalls.apply[0].args, ['apply', '--reverse', '-']);
    assert.match(gitCliCalls.apply[0].input, /@@ -10,2 \+11,2 @@/);
    assert.match(gitCliCalls.apply[0].input, /clearSession\("user"\)/);
    assert.match(spoken.at(-1), /Reverted change 2 in auth\.ts\. No changes left/);
  });

  await check('diff review with no review in progress says so', async () => {
    // The previous check's undo emptied the diff, so there is no review.
    await dispatch('next change');
    assert.match(spoken.at(-1), /No diff review in progress/);
  });
  await check('display: high contrast on/off restores the previous theme', async () => {
    calls.configUpdates.length = 0;
    await dispatch('turn on high contrast');
    assert.deepEqual(calls.configUpdates.at(-1), ['workbench.colorTheme', 'Default High Contrast']);
    assert.match(spoken.at(-1), /High contrast on/);
    await dispatch('turn off high contrast');
    assert.deepEqual(calls.configUpdates.at(-1), ['workbench.colorTheme', 'Default Dark Modern']);
    assert.match(spoken.at(-1), /High contrast off/);
  });

  await check('display: text bigger/smaller steps by 2 and clamps at the limits', async () => {
    await dispatch('make the text bigger');
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.fontSize', 16]);
    assert.match(spoken.at(-1), /Text size is now 16/);
    await dispatch('make the text smaller');
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.fontSize', 14]);
    assert.match(spoken.at(-1), /Text size is now 14/);
    // Clamp at the maximum: at 72, bigger stays 72 and says so.
    configStore['editor.fontSize'] = 72;
    await dispatch('make the text bigger');
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.fontSize', 72]);
    assert.match(spoken.at(-1), /already at the maximum, 72/);
    configStore['editor.fontSize'] = 6;
    await dispatch('make the text smaller');
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.fontSize', 6]);
    assert.match(spoken.at(-1), /already at the minimum, 6/);
    delete configStore['editor.fontSize'];
  });

  await check('display: word wrap and screen reader mode toggle', async () => {
    await dispatch('turn on word wrap');
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.wordWrap', 'on']);
    assert.match(spoken.at(-1), /Word wrap on/);
    await dispatch('turn off word wrap');
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.wordWrap', 'off']);
    assert.match(spoken.at(-1), /Word wrap off/);
    await dispatch('turn on screen reader mode');
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.accessibilitySupport', 'on']);
    assert.match(spoken.at(-1), /Screen reader mode on/);
    await dispatch('turn off screen reader mode');
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.accessibilitySupport', 'off']);
    assert.match(spoken.at(-1), /Screen reader mode off/);
  });

  await check('hindi display commands drive the same handlers', async () => {
    await dispatch('हाई कंट्रास्ट चालू करो');
    assert.deepEqual(calls.configUpdates.at(-1), ['workbench.colorTheme', 'Default High Contrast']);
    await dispatch('हाई कंट्रास्ट बंद करो');
    assert.deepEqual(calls.configUpdates.at(-1), ['workbench.colorTheme', 'Default Dark Modern']);
    await dispatch('टेक्स्ट बड़ा करो');
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.fontSize', 16]);
    assert.match(spoken.at(-1), /Text size is now 16/);
    await dispatch('टेक्स्ट छोटा करो');
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.fontSize', 14]);
    await dispatch('वर्ड रैप चालू करो');
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.wordWrap', 'on']);
  });

  await check('earcons play through the audio panel with distinct PCM', async () => {
    calls.webviewMessages.length = 0;
    const player = new audio.AudioPlayer({ subscriptions: [] });
    player.playEarcon('buildPassed');
    player.playEarcon('testFailed');
    player.playEarcon('errorFound');
    assert.equal(calls.webviewMessages.length, 3);
    const pcms = calls.webviewMessages.map((m) => {
      assert.equal(m.type, 'play');
      return Buffer.from(m.pcm, 'base64');
    });
    for (const pcm of pcms) {
      assert.ok(pcm.length > 0, 'earcon PCM must not be empty');
    }
    assert.ok(!pcms[0].equals(pcms[1]), 'build and test cues must differ');
    assert.ok(!pcms[0].equals(pcms[2]), 'build and error cues must differ');
    assert.ok(!pcms[1].equals(pcms[2]), 'test and error cues must differ');
    player.dispose();
  });

  await check('read for braille makes a clean numbered text copy', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(0, 0), new Position(1, 0));
    await dispatch('read for braille');
    const doc = calls.showTextDocument.at(-1);
    assert.equal(doc.fileName, 'untitled:braille-copy');
    const text = doc._lines.join('\n');
    assert.match(text, /auth\.js — lines 1 to 2 of 50/);
    assert.match(text, /^1: function login\(user\) \{$/m);
    assert.match(text, /^2:   const token = authenticate\(user\);$/m);
    assert.match(spoken.at(-1), /Braille copy ready: 2 lines from auth\.js/);
  });

  await check('read for braille with no selection copies the current line', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(3, 0), new Position(3, 0));
    await dispatch('read for braille');
    const doc = calls.showTextDocument.at(-1);
    const text = doc._lines.join('\n');
    assert.match(text, /auth\.js — lines 4 to 4 of 50/);
    assert.match(text, /^4:     throw new Error\("no token"\);$/m);
    assert.match(spoken.at(-1), /Braille copy ready: 1 line/);
  });
  await check('macros: teach in one utterance, then run it end to end', async () => {
    resetMacros();
    const commitsBefore = calls.git.commit.length;
    const pushesBefore = calls.git.push;
    await dispatch('when I say ship it, do commit with message tidy up then push');
    assert.match(spoken.at(-1), /Saved\. When you say "ship it", I will commit with message "tidy up" then push/);
    assert.equal(macroStore.length, 1);
    assert.equal(macroStore[0].phrase, 'ship it');

    await dispatch('ship it');
    assert.ok(calls.git.commit.includes('tidy up'));
    assert.equal(calls.git.commit.length, commitsBefore + 1);
    assert.equal(calls.git.push, pushesBefore + 1);
    assert.ok(spoken.some((s) => s === 'ship it: committing tidy up…'));
    assert.ok(spoken.some((s) => s === 'ship it: pushing…'));
    assert.equal(spoken.at(-1), 'Done — ship it.');
  });

  await check('macros: list and forget by voice', async () => {
    resetMacros();
    await dispatch('what are my commands?');
    assert.match(spoken.at(-1), /no custom commands yet/);
    await dispatch('when I say ship it, do push');
    await dispatch('what are my commands?');
    assert.match(spoken.at(-1), /You have 1 custom command: "ship it": push/);
    await dispatch('forget my command ship it');
    assert.match(spoken.at(-1), /Forgot "ship it"/);
    assert.equal(macroStore.length, 0);
    await dispatch('ship it');
    assert.match(spoken.at(-1), /don't know that command yet/);
    await dispatch('forget my command ship it');
    assert.match(spoken.at(-1), /don't have a command called "ship it"/);
  });

  await check('macros: colliding phrases and duplicates are refused', async () => {
    resetMacros();
    await dispatch('when I say save, do push');
    assert.match(spoken.at(-1), /already means "save"/);
    assert.equal(macroStore.length, 0);
    await dispatch('when I say ship it, do push');
    assert.equal(macroStore.length, 1);
    await dispatch('when I say ship it, do push');
    assert.match(spoken.at(-1), /already have a command called "ship it"/);
    assert.equal(macroStore.length, 1);
    await dispatch('when I say flip it, do do a backflip');
    assert.match(spoken.at(-1), /don't know a step called "do a backflip"/);
    assert.equal(macroStore.length, 1);
  });

  await check('macros: guided teach flow, then run the taught command', async () => {
    resetMacros();
    await dispatch('teach me a command');
    assert.match(spoken.at(-1), /What phrase should trigger it/);
    await dispatch('wrap up');
    assert.match(spoken.at(-1), /When you say "wrap up", what should I do/);
    await dispatch('save');
    assert.match(spoken.at(-1), /Added saving/);
    await dispatch('open file package.json');
    assert.match(spoken.at(-1), /Added opening the file package\.json/);
    await dispatch('done');
    assert.match(spoken.at(-1), /Saved\. When you say "wrap up", I will save the file then open package\.json/);
    assert.equal(macroStore.length, 1);

    await dispatch('wrap up');
    assert.equal(calls.showTextDocument.at(-1).fileName, '/workspace/package.json');
    assert.equal(spoken.at(-1), 'Done — wrap up.');
  });

  await check('macros: a macro runs tests and opens a file in order', async () => {
    resetMacros();
    const tasksBefore = calls.executeTask.length;
    await dispatch('when I say check it, do run tests then open file index.ts');
    await dispatch('check it');
    assert.equal(calls.executeTask.length, tasksBefore + 1);
    assert.equal(calls.executeTask.at(-1).name, 'test');
    assert.equal(calls.showTextDocument.at(-1).fileName, '/workspace/src/index.ts');
    assert.equal(spoken.at(-1), 'Done — check it.');
  });

  await check('macros: an invalid macro in settings is refused at run time', async () => {
    resetMacros();
    macroStore = [
      { phrase: 'boom', actions: [{ command: 'workbench.action.terminal.kill' }] },
    ];
    await dispatch('boom');
    assert.match(spoken.at(-1), /can't run "boom": step 1: "workbench\.action\.terminal\.kill" is not a command a macro can run/);
    macroStore = [
      {
        phrase: 'boom',
        actions: Array.from({ length: 11 }, () => ({ command: 'blindCoders.gitPush' })),
      },
    ];
    await dispatch('boom');
    assert.match(spoken.at(-1), /at most 10 steps/);
  });
  await check('offline TTS probe is consistent with what is installed', async () => {
    const probe = offlineVoice.probeTts(process.platform);
    assert.equal(typeof probe.available, 'boolean');
    if (probe.available) {
      assert.match(probe.detail, /espeak-ng|SAPI|say/);
    } else {
      assert.match(probe.detail, /espeak-ng|SAPI|say|no offline TTS/);
    }
  });

  await check('offline TTS speaks a fixed string through the real OS binary', async () => {
    const probe = offlineVoice.probeTts(process.platform);
    if (!probe.available) {
      console.log(`  (note: no OS TTS here (${probe.detail}), skipping real-speak check)`);
      return;
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-e2e-offline-'));
    try {
      const played = [];
      const voice = new offlineVoice.OfflineVoice({
        storageDir: dir,
        play: (c) => played.push(Buffer.from(c)),
      });
      const result = await voice.speak('Opened readme. Line forty two.', 'en');
      assert.equal(result, 'ok');
      // 48 kHz 16-bit mono: >1 s of audio is >96000 bytes; the fixed
      // string takes ~2-3 s through espeak-ng.
      const total = played.reduce((n, c) => n + c.length, 0);
      assert.ok(total > 48000, `expected >1s of 48kHz audio, got ${total} bytes`);
      assert.equal(total % 2, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  await check('offline STT reports missing binary/model with empty storage', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-e2e-offline-'));
    try {
      const voice = new offlineVoice.OfflineVoice({ storageDir: dir, play: () => {} });
      const status = voice.sttStatus();
      if (status.unsupported) {
        assert.match(status.unsupported, /no prebuilt whisper/);
      } else {
        assert.equal(status.binary, false);
        assert.equal(status.model, false);
      }
      // Whisper transcripts parse the same way live output does.
      assert.equal(
        offlineVoice.parseWhisperOutput('[00:00:00.000 --> 00:00:01.440]   go to line 4-2.\n'),
        'go to line 42.',
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  await check('mic capture reports a clear install message when no recorder exists', async () => {
    const recorder = audio.findRecorderBinary();
    if (recorder) {
      console.log(`  (note: ${recorder} is installed here, skipping no-binary check)`);
      return;
    }
    let errorMessage;
    const handle = audio.startMicCapture(
      () => {},
      (msg) => { errorMessage = msg; },
    );
    assert.match(errorMessage ?? '', /sox/);
    handle.stop(); // must not throw
    handle.stop(); // idempotent
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
