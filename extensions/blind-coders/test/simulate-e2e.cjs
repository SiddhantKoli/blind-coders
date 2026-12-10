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
}

class Selection extends Range {
  constructor(anchor, active) {
    super(anchor, active);
    this.anchor = anchor;
    this.active = active;
  }
}

const DiagnosticSeverity = { Error: 0, Warning: 1, Information: 2, Hint: 3 };
const TaskGroup = { Clean: 1, Build: 2, Rebuild: 3, Test: 4 };
const TaskScope = { Global: 1, Workspace: 2 };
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
};

function makeEditor(doc) {
  return {
    document: doc,
    selection: new Selection(new Position(0, 0), new Position(0, 0)),
    revealRange() {},
    edit(cb) {
      const ops = [];
      cb({ insert: (pos, text) => ops.push({ pos, text }) });
      for (const { pos, text } of ops) {
        const line = doc._lines[pos.line];
        doc._lines[pos.line] = line.slice(0, pos.character) + text + line.slice(pos.character);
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

const vscodeStub = {
  Uri,
  Position,
  Range,
  Selection,
  DiagnosticSeverity,
  TaskGroup,
  TaskScope,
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
      webview: { html: '', postMessage: () => Promise.resolve(true) },
      onDidDispose: () => ({ dispose() {} }),
      dispose() {},
    }),
  },
  workspace: {
    getConfiguration: () => ({ get: (_key, def) => def }),
    findFiles(pattern) {
      const query = pattern.replace(/^\*\*\/\*/, '').replace(/\*$/, '');
      return Promise.resolve(
        Object.keys(FAKE_FILES)
          .filter((p) => p.toLowerCase().includes(query.toLowerCase()))
          .map((p) => Uri.file(p)),
      );
    },
    openTextDocument(uri) {
      return Promise.resolve(makeDoc(uri.fsPath, [...(FAKE_FILES[uri.fsPath] ?? [''])]));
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
        return Promise.resolve([
          { name: 'login', kind: 11, range: new Range(new Position(2, 0), new Position(9, 1)), detail: '', children: [] },
          { name: 'logout', kind: 11, range: new Range(new Position(12, 0), new Position(14, 1)), detail: '', children: [] },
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
};

// Intercept every `require('vscode')` before loading the extension code.
const origLoad = Module._load;
Module._load = function (request, ...args) {
  if (request === 'vscode') {
    return vscodeStub;
  }
  return origLoad.call(this, request, ...args);
};

delete process.env.GRADIUM_API_KEY;

const { parseVoiceCommand } = require(path.join(OUT, 'parser.js'));
const commands = require(path.join(OUT, 'commands.js'));
const audio = require(path.join(OUT, 'audio.js'));
const { GradiumVoice, NoApiKeyError } = require(path.join(OUT, 'gradium.js'));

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

async function dispatch(phrase) {
  await commands.executeIntent(parseVoiceCommand(phrase), speak, {
    onStopListening: () => { calls.messages.push(['info', 'STOPPED']); },
    onStartTranslation: async () => { calls.messages.push(['info', 'TRANSLATE-START']); },
    onStopTranslation: () => { calls.messages.push(['info', 'TRANSLATE-STOP']); },
  });
}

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
    assert.equal(currentEditor.selection.active.line, 2);
    assert.match(spoken.at(-1), /Jumped to login, line 3/);
  });

  await check('read selection speaks the selected text', async () => {
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 5));
    await dispatch('read selection');
    assert.equal(spoken.at(-1), 'funct');
  });

  await check('dictate inserts text at the cursor', async () => {
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('dictate hello world');
    assert.ok(currentEditor.document._lines[0].startsWith('hello world'));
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
