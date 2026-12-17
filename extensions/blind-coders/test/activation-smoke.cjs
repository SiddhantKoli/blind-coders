/**
 * Activation smoke test — the regression test for the real-Windows
 * failure where activation died in the TerminalReader constructor:
 * accessing the proposed `window.onDidWriteTerminalData` API throws
 * when the proposal is not granted, so no command and no view
 * provider ever registered ("command 'blindCoders.toggleVoice' not
 * found", "no data provider registered", orphan status bar).
 *
 * Loads the COMPILED extension with a stubbed `vscode` module whose
 * window.onDidWriteTerminalData is a THROWING getter (exactly like a
 * host without the terminalDataWriteEvent grant), runs activate(),
 * and asserts the voice view provider + commands registered and the
 * first-run sidebar auto-open fired.
 *
 * Run with: npm run compile && node test/activation-smoke.cjs
 * (wired into npm run test:e2e)
 */

'use strict';

const assert = require('node:assert/strict');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

const OUT = path.join(__dirname, '..', 'out');

const registeredCommands = new Map();
const viewProviders = [];
const executedCommands = [];
let statusBarItem;

class Uri {
  constructor(fsPath) {
    this.fsPath = fsPath;
    this.scheme = 'file';
    this.path = fsPath;
  }
  static file(fsPath) {
    return new Uri(fsPath);
  }
  static parse(value) {
    return new Uri(value.replace(/^file:\/\//, ''));
  }
  static joinPath(uri, ...parts) {
    return new Uri([uri.fsPath, ...parts].join('/').replace(/\/+/g, '/'));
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
    this.start = start;
    this.end = end;
  }
}
class Selection extends Range {}
class WorkspaceEdit {
  set() {}
  entries() {
    return [];
  }
}
class TextEdit {
  constructor(range, newText) {
    this.range = range;
    this.newText = newText;
  }
}

// Enum-ish stub: every property is a distinct stable number.
function enumStub() {
  const cache = new Map();
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop !== 'string') return undefined;
        if (!cache.has(prop)) cache.set(prop, cache.size + 1);
        return cache.get(prop);
      },
    },
  );
}
const disposable = () => ({ dispose() {} });
const eventStub = () => disposable();

const windowStub = {
  activeTextEditor: undefined,
  activeTerminal: undefined,
  terminals: [],
  tabGroups: { all: [], activeTabGroup: undefined },
  showInformationMessage: async () => undefined,
  showWarningMessage: async () => undefined,
  showErrorMessage: async () => undefined,
  showInputBox: async () => undefined,
  showTextDocument: async () => undefined,
  createTerminal: () => ({
    name: 'stub',
    show() {},
    sendText() {},
    dispose() {},
  }),
  createOutputChannel: () => ({
    appendLine() {},
    append() {},
    show() {},
    dispose() {},
  }),
  createStatusBarItem: () => {
    statusBarItem = {
      text: '',
      tooltip: '',
      command: '',
      name: '',
      show() {},
      hide() {},
      dispose() {},
    };
    return statusBarItem;
  },
  createWebviewPanel: () => ({
    webview: { html: '', postMessage: async () => true },
    onDidDispose: eventStub,
    dispose() {},
  }),
  registerWebviewViewProvider: (viewId, provider) => {
    viewProviders.push({ viewId, provider });
    return disposable();
  },
  onDidChangeActiveTextEditor: eventStub,
  onDidStartTerminalShellExecution: eventStub,
  onDidEndTerminalShellExecution: eventStub,
  onDidOpenTerminal: eventStub,
  onDidCloseTerminal: eventStub,
  onDidChangeTerminalState: eventStub,
};
// The whole point: proposed API access throws when not granted.
Object.defineProperty(windowStub, 'onDidWriteTerminalData', {
  get() {
    throw new Error(
      "Extension 'SiddhantKoli.blind-coders' CANNOT use API proposal: terminalDataWriteEvent.",
    );
  },
});

const configStub = () => ({
  get: (_key, def) => def,
  update: async () => {},
  inspect: (key) => ({ key }),
});

const vscodeStub = {
  Uri,
  Position,
  Range,
  Selection,
  WorkspaceEdit,
  TextEdit,
  StatusBarAlignment: { Left: 1, Right: 2 },
  ViewColumn: enumStub(),
  DiagnosticSeverity: enumStub(),
  TaskGroup: enumStub(),
  TaskScope: enumStub(),
  ConfigurationTarget: enumStub(),
  SymbolKind: enumStub(),
  CodeActionKind: { QuickFix: { value: 'quickfix' } },
  FileType: { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 },
  EndOfLine: { LF: 1, CRLF: 2 },
  window: windowStub,
  workspace: {
    workspaceFolders: [],
    textDocuments: [],
    getConfiguration: configStub,
    onDidChangeTextDocument: eventStub,
    onDidSaveTextDocument: eventStub,
    onDidChangeConfiguration: eventStub,
    onDidCreateFiles: eventStub,
    onDidDeleteFiles: eventStub,
    onDidRenameFiles: eventStub,
    onDidChangeWorkspaceFolders: eventStub,
    asRelativePath: (uri) => uri.fsPath,
    fs: {
      stat: async () => ({ type: 1, size: 0, ctime: 0, mtime: 0 }),
      readFile: async () => new Uint8Array(),
      writeFile: async () => {},
      createDirectory: async () => {},
      readDirectory: async () => [],
      delete: async () => {},
      rename: async () => {},
    },
    findFiles: async () => [],
    openTextDocument: async () => {
      throw new Error('no documents in activation smoke');
    },
    applyEdit: async () => true,
  },
  commands: {
    registerCommand: (id, handler) => {
      registeredCommands.set(id, handler);
      return disposable();
    },
    executeCommand: async (id, ...args) => {
      executedCommands.push([id, ...args]);
      return undefined;
    },
    getCommands: async () => [...registeredCommands.keys()],
  },
  languages: {
    onDidChangeDiagnostics: eventStub,
    getDiagnostics: () => [],
    registerCodeActionsProvider: eventStub,
  },
  tasks: {
    onDidEndTaskProcess: eventStub,
    onDidStartTaskProcess: eventStub,
    taskExecutions: [],
    fetchTasks: async () => [],
  },
  debug: {
    onDidStartDebugSession: eventStub,
    onDidTerminateDebugSession: eventStub,
    activeDebugSession: undefined,
    breakpoints: [],
  },
  extensions: {
    getExtension: () => undefined,
    all: [],
  },
  env: {
    clipboard: { readText: async () => '', writeText: async () => {} },
    openExternal: async () => true,
  },
  authentication: { getSession: async () => undefined },
};

const origLoad = Module._load;
Module._load = function (request, ...args) {
  if (request === 'vscode') {
    return vscodeStub;
  }
  return origLoad.call(this, request, ...args);
};

delete process.env.GRADIUM_API_KEY;

function memento() {
  const store = new Map();
  return {
    get: (key, def) => (store.has(key) ? store.get(key) : def),
    update: async (key, value) => {
      store.set(key, value);
    },
    keys: () => [...store.keys()],
  };
}

(async () => {
  const extension = require(path.join(OUT, 'extension.js'));
  const context = {
    subscriptions: [],
    secrets: {
      get: async () => undefined,
      store: async () => {},
      delete: async () => {},
      onDidChange: eventStub,
    },
    globalState: memento(),
    workspaceState: memento(),
    globalStorageUri: Uri.file(path.join(os.tmpdir(), 'blind-coders-smoke')),
    storageUri: Uri.file(path.join(os.tmpdir(), 'blind-coders-smoke-ws')),
    extensionUri: Uri.file(path.join(__dirname, '..')),
    extensionPath: path.join(__dirname, '..'),
    extensionMode: 1,
    asAbsolutePath: (p) => path.join(__dirname, '..', p),
  };

  // Must not throw even though onDidWriteTerminalData access throws.
  extension.activate(context);

  assert.ok(
    registeredCommands.has('blindCoders.toggleVoice'),
    'toggleVoice command registered despite proposed-API throw',
  );
  assert.ok(
    registeredCommands.size > 100,
    `expected 100+ commands, got ${registeredCommands.size}`,
  );
  assert.deepEqual(
    viewProviders.map((v) => v.viewId),
    ['blindCoders.voiceView'],
    'voice view provider registered',
  );
  assert.ok(statusBarItem, 'status bar created');
  assert.ok(
    context.subscriptions.includes(statusBarItem),
    'status bar owned by subscriptions (no orphan)',
  );
  assert.equal(statusBarItem.command, 'blindCoders.toggleVoice');

  // First run (welcome unseen): sidebar auto-opens once the async
  // key-migration/TTS probe settles.
  const deadline = Date.now() + 10000;
  while (
    !executedCommands.some(
      ([id]) => id === 'workbench.view.extension.blindCodersVoice',
    ) &&
    Date.now() < deadline
  ) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(
    executedCommands.some(
      ([id]) => id === 'workbench.view.extension.blindCodersVoice',
    ),
    'first run auto-opens the voice sidebar',
  );

  console.log(
    `ok - activation smoke: ${registeredCommands.size} commands, view provider, ` +
      'status bar owned, first-run sidebar opened, proposed-API throw survived',
  );
  process.exit(0);
})().catch((err) => {
  console.error(`FAIL - activation smoke\n  ${err.stack || err.message}`);
  process.exit(1);
});
