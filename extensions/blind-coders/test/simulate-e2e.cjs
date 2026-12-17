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
  terminalsDisposed: [],
  applyEdit: [],
  debugStart: [],
  git: { add: [], commit: [], push: 0, checkout: [], status: 0 },
  configUpdates: [],
  webviewMessages: [],
  clipboardWrites: [],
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
  static parse(value) {
    const match = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/i.exec(value);
    if (!match) {
      return new Uri(value);
    }
    const uri = new Uri(match[2].startsWith('/') ? match[2] : `/${match[2]}`);
    uri.scheme = match[1];
    return uri;
  }
  static joinPath(uri, ...parts) {
    const joined = [uri.fsPath, ...parts].join('/').replace(/\/+/g, '/');
    return new Uri(joined);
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
const gitCliCalls = { diff: 0, apply: [], add: [], blame: [], stash: [], checkIgnore: [], lsFiles: [] };
/** Stash reader fixture: list output + show output per ref/kind. */
let stashListFixture = '';
let stashNotRepo = false;
const STASH_SHOW_FIXTURE = {
  'stash@{0}': {
    'name-status': 'M\0src/auth.ts\0A\0.env\0',
    numstat: '3\t1\tsrc/auth.ts\0' + '2\t0\t.env\0',
    stat: ' .env        | 2 ++\n src/auth.ts | 4 +++-\n 2 files changed, 5 insertions(+), 1 deletion(-)\n',
  },
  'stash@{1}': {
    'name-status': 'M\0README.md\0',
    numstat: '1\t1\tREADME.md\0',
    stat: ' README.md | 2 +-\n 1 file changed, 1 insertion(+), 1 deletion(-)\n',
  },
};
// Gitignore checker stub: a tiny fake repo whose .gitignore is
// node_modules/ (1), *.log (2), !keep.log (3), .env (4), /dist (5).
// `mode: 'norepo'` makes check-ignore/ls-files fail like git
// outside a repository, exercising the estimate fallback.
const gitignoreStub = { mode: 'repo', tracked: ['src/auth.js'] };
// Diff risk review stub: when enabled, rev-parse succeeds,
// `git diff HEAD` returns the fixture, and status reports
// one untracked file. Disabled, rev-parse fails like git
// outside a repository (the honest no-repo answer).
const diffRiskStub = { enabled: false, diff: '', untracked: [] };
// Where-was-I stub: when enabled, `git status --porcelain=v2
// --branch` returns the fixture; disabled, it fails like git
// outside a repository (the honest not-a-repo answer).
const whereWasIStub = { enabled: false, status: '' };
// Release-notes drafter stub: when enabled, rev-parse
// succeeds, `git describe --tags` returns the fixture tag
// (or fails when tag is null, the no-tag fallback), and
// `git log` returns unit/record-separated fixture commits.
// Disabled, rev-parse fails like git outside a repository.
const releaseNotesStub = { enabled: false, tag: 'v0.2.0', log: '' };
// Hot-files stub: when enabled, rev-parse succeeds and
// `git log --numstat` returns the fixture; disabled,
// rev-parse fails like git outside a repository.
const hotFilesStub = { enabled: false, log: '' };
/** Files `git diff --name-only --diff-filter=U` reports; set by the GitHub checks. */
const conflictedFiles = [];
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
  if (args[0] === 'status' && args.includes('--porcelain=v2')) {
    if (whereWasIStub.enabled) {
      return process.nextTick(() =>
        callback(null, { stdout: whereWasIStub.status, stderr: '' }),
      );
    }
    const err = new Error('fatal: not a git repository');
    err.stderr = 'fatal: not a git repository (or any of the parent directories): .git\n';
    return process.nextTick(() => callback(err));
  }
  if (releaseNotesStub.enabled && args[0] === 'rev-parse') {
    return process.nextTick(() =>
      callback(null, { stdout: 'true\n', stderr: '' }),
    );
  }
  if (releaseNotesStub.enabled && args[0] === 'describe') {
    if (releaseNotesStub.tag === null) {
      return process.nextTick(() =>
        callback(new Error('fatal: No names found, cannot describe anything.')),
      );
    }
    return process.nextTick(() =>
      callback(null, { stdout: releaseNotesStub.tag + '\n', stderr: '' }),
    );
  }
  if (releaseNotesStub.enabled && args[0] === 'log') {
    return process.nextTick(() =>
      callback(null, { stdout: releaseNotesStub.log, stderr: '' }),
    );
  }
  if (hotFilesStub.enabled && args[0] === 'rev-parse') {
    return process.nextTick(() =>
      callback(null, { stdout: 'true\n', stderr: '' }),
    );
  }
  if (hotFilesStub.enabled && args[0] === 'log') {
    return process.nextTick(() =>
      callback(null, { stdout: hotFilesStub.log, stderr: '' }),
    );
  }
  if (diffRiskStub.enabled && args[0] === 'rev-parse') {
    return process.nextTick(() =>
      callback(null, { stdout: 'true\n', stderr: '' }),
    );
  }
  if (diffRiskStub.enabled && args[0] === 'diff' && args.includes('HEAD')) {
    return process.nextTick(() =>
      callback(null, { stdout: diffRiskStub.diff, stderr: '' }),
    );
  }
  if (diffRiskStub.enabled && args[0] === 'status') {
    const stdout = diffRiskStub.untracked
      .map((name) => `?? ${name}\0`)
      .join('');
    return process.nextTick(() => callback(null, { stdout, stderr: '' }));
  }
  if (args[0] === 'diff' && args.includes('--name-only')) {
    const stdout =
      conflictedFiles.length > 0 ? conflictedFiles.join('\n') + '\n' : '';
    return process.nextTick(() => callback(null, { stdout, stderr: '' }));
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
  if (args[0] === 'add') {
    gitCliCalls.add.push(args.slice(1));
    return process.nextTick(() => callback(null, { stdout: '', stderr: '' }));
  }
  if (args[0] === 'branch') {
    return process.nextTick(() =>
      callback(null, { stdout: 'feature-voice-github\n', stderr: '' }),
    );
  }
  if (args[0] === 'remote') {
    return process.nextTick(() =>
      callback(null, {
        stdout: 'https://github.com/SiddhantKoli/blind-coders.git\n',
        stderr: '',
      }),
    );
  }
  if (args[0] === 'symbolic-ref') {
    return process.nextTick(() =>
      callback(null, { stdout: 'origin/main\n', stderr: '' }),
    );
  }
  if (args[0] === 'rev-parse' && args[1] === '--show-toplevel') {
    // Blame's repo-root lookup: /workspace is the repo, elsewhere is not.
    if ((options?.cwd ?? '').startsWith('/workspace')) {
      return process.nextTick(() =>
        callback(null, { stdout: '/workspace\n', stderr: '' }),
      );
    }
    const err = new Error('fatal: not a git repository');
    err.stderr = 'fatal: not a git repository (or any of the parent directories): .git\n';
    return process.nextTick(() => callback(err));
  }
  if (args[0] === 'blame') {
    gitCliCalls.blame.push({ args, cwd: options?.cwd, input: options?.input });
    const blamePath = args[args.length - 1];
    if (blamePath === 'src/scratch.js') {
      const err = new Error('fatal: no such path');
      err.stderr = "fatal: no such path 'src/scratch.js' in HEAD\n";
      return process.nextTick(() => callback(err));
    }
    // Canned porcelain for src/auth.js: lines 1-5 Siddhant (3 days
    // ago), line 6 Ridhima (yesterday), line 7 uncommitted, the
    // rest Siddhant. Emails are in the fixture on purpose: the
    // spoken answer must never contain one.
    const range = args[args.indexOf('-L') + 1].split(',').map(Number);
    const nowSec = Math.floor(Date.now() / 1000);
    const block = (hash, line, author, time, summary) =>
      [
        `${hash} ${line} ${line}`,
        `author ${author}`,
        `author-mail <${author.toLowerCase().replace(/ /g, '.')}@example.com>`,
        `author-time ${time}`,
        'author-tz +0530',
        `summary ${summary}`,
        `filename ${blamePath}`,
        `\tline ${line}`,
      ].join('\n');
    const out = [];
    for (let line = range[0]; line <= range[1]; line++) {
      if (line === 6) {
        out.push(block('b'.repeat(40), line, 'Ridhima Chavan', nowSec - 90000, 'fix token expiry'));
      } else if (line === 7) {
        out.push(block('0'.repeat(40), line, 'Not Committed Yet', nowSec, 'Version of src/auth.js from standard input'));
      } else {
        out.push(block('a'.repeat(40), line, 'Siddhant Koli', nowSec - 3 * 86400 - 3600, 'add login'));
      }
    }
    return process.nextTick(() =>
      callback(null, { stdout: out.join('\n') + '\n', stderr: '' }),
    );
  }
  if (args[0] === 'stash') {
    gitCliCalls.stash.push({ args, cwd: options?.cwd });
    if (stashNotRepo) {
      const err = new Error('fatal: not a git repository');
      err.stderr =
        'fatal: not a git repository (or any of the parent directories): .git\n';
      return process.nextTick(() => callback(err));
    }
    if (args[1] === 'list') {
      return process.nextTick(() =>
        callback(null, { stdout: stashListFixture, stderr: '' }),
      );
    }
    if (args[1] === 'show') {
      const ref = args[args.length - 1];
      const kind = args.includes('--name-status')
        ? 'name-status'
        : args.includes('--numstat')
          ? 'numstat'
          : 'stat';
      const stdout = STASH_SHOW_FIXTURE[ref]?.[kind];
      if (stdout === undefined) {
        const err = new Error(`error: ${ref} is not a valid reference`);
        err.stderr = `error: ${ref} is not a valid reference\n`;
        return process.nextTick(() => callback(err));
      }
      return process.nextTick(() => callback(null, { stdout, stderr: '' }));
    }
    return process.nextTick(() =>
      callback(new Error(`unexpected git stash ${args[1]}`)),
    );
  }
  if (args[0] === 'check-ignore') {
    gitCliCalls.checkIgnore.push(args);
    if (gitignoreStub.mode === 'norepo') {
      const err = new Error('fatal: not a git repository');
      err.stderr = 'fatal: not a git repository (or any of the parent directories): .git\n';
      return process.nextTick(() => callback(err));
    }
    const query = args[args.length - 1];
    const name = query.replace(/\/$/, '');
    const base = name.split('/').pop();
    let line;
    if (name === '.env') line = `.gitignore:4:.env\t${query}`;
    else if (name === 'node_modules' || name.startsWith('node_modules/')) line = `.gitignore:1:node_modules/\t${query}`;
    else if (base === 'keep.log') line = `.gitignore:3:!keep.log\t${query}`;
    else if (base.endsWith('.log')) line = `.gitignore:2:*.log\t${query}`;
    else if (name === 'dist' || name.startsWith('dist/')) line = `.gitignore:5:/dist\t${query}`;
    if (line) {
      return process.nextTick(() => callback(null, { stdout: line + '\n', stderr: '' }));
    }
    // Not ignored: git exits 1 but --non-matching still prints.
    const err = new Error('exit 1');
    err.stdout = `::\t${query}\n`;
    err.stderr = '';
    return process.nextTick(() => callback(err));
  }
  if (args[0] === 'ls-files') {
    gitCliCalls.lsFiles.push(args);
    if (gitignoreStub.mode === 'norepo') {
      const err = new Error('fatal: not a git repository');
      err.stderr = 'fatal: not a git repository (or any of the parent directories): .git\n';
      return process.nextTick(() => callback(err));
    }
    const target = args[1] === '--' ? args[2] : undefined;
    const listed = target
      ? gitignoreStub.tracked.filter((f) => f === target || f.startsWith(target + '/'))
      : gitignoreStub.tracked;
    return process.nextTick(() =>
      callback(null, { stdout: listed.length ? listed.join('\n') + '\n' : '', stderr: '' }),
    );
  }
  if (args[0] === 'log') {
    return process.nextTick(() =>
      callback(null, {
        stdout: 'Add voice GitHub\nFix hunk parser edge case\n',
        stderr: '',
      }),
    );
  }
  return process.nextTick(() =>
    callback(new Error(`unexpected git ${args[0]}`)),
  );
}

const DiagnosticSeverity = { Error: 0, Warning: 1, Information: 2, Hint: 3 };
const EndOfLine = { LF: 1, CRLF: 2 };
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
    version: 1,
    eol: EndOfLine.LF,
    lineCount: lines.length,
    _lines: lines,
    lineAt(i) {
      return { text: lines[i] ?? '', range: new Range(new Position(i, 0), new Position(i, (lines[i] ?? '').length)) };
    },
    getText(selection) {
      const eol = this.eol === EndOfLine.CRLF ? '\r\n' : '\n';
      if (!selection) {
        return lines.join(eol);
      }
      if (selection.isEmpty) {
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
      return parts.join(eol);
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
  '// Logs the user out and clears the session.',
  'function logout() {',
  '  clearSession();',
  '}',
  ...Array.from({ length: 39 }, (_, i) => `// filler line ${i + 12}`),
];
const INDEX_LINES = ['import { login } from "./auth";', 'login("siddhant");'];
const MATH_LINES = [
  'function add(a, b) {',
  '  return a + b;',
  '}',
];
const CONFLICTED_LINES = [
  'const a = 1;',
  '<<<<<<< HEAD',
  'const b = 2;',
  'const c = 3;',
  '=======',
  'const b = 20;',
  '>>>>>>> feature',
  'const d = 4;',
  '<<<<<<< HEAD',
  'return a;',
  '=======',
  'return b;',
  '>>>>>>> feature',
];const FAKE_FILES = {
  '/workspace/src/auth.js': AUTH_LINES,
  '/workspace/src/auth.test.js': ['// auth tests'],
  '/workspace/src/index.ts': INDEX_LINES,
  '/workspace/src/math.js': MATH_LINES,
  '/workspace/src/conflicted.ts': [...CONFLICTED_LINES],
  '/workspace/package.json': ['{ "name": "demo" }'],
  '/workspace/README.md': [
    '# Demo workspace',
    '',
    'Login signs the user in and returns a session token.',
    'Call login after the user types their password.',
  ],
  '/workspace/src/scratch.js': Array.from({ length: 8 }, () => ''),
  '/workspace/src/script.py': Array.from({ length: 8 }, () => ''),
};

// Explicitly created folders (empty ones FAKE_FILES cannot imply).
const FAKE_DIRS = new Set();
const fileDeleteCalls = [];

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
        setEndOfLine: (eol) => ops.push({ kind: 'setEndOfLine', eol }),
      });
      // Apply last-to-first so earlier offsets stay valid.
      const opPos = (op) =>
        op.kind === 'insert'
          ? op.pos
          : op.kind === 'setEndOfLine'
            ? { line: -1, character: 0 }
            : op.range.start;
      ops.sort((a, b) => {
        const pa = opPos(a);
        const pb = opPos(b);
        return pb.line - pa.line || pb.character - pa.character;
      });
      for (const op of ops) {
        if (op.kind === 'setEndOfLine') {
          doc.eol = op.eol;
        } else if (op.kind === 'insert') {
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
      doc.version += 1;
      doc.lineCount = doc._lines.length;
      return Promise.resolve(true);
    },
  };
}

let currentEditor;
let currentTerminal;
const openTerminals = [];
// Fake system clipboard (vscode.env.clipboard).
let clipboardText = '';

// Running task executions the stop-task checks control directly.
const fakeTaskExecutions = [];
const FAKE_TASKS = [
  Object.assign(new Task({ type: 'npm', script: 'test' }, TaskScope.Workspace, 'test', 'npm'), { group: TaskGroup.Test }),
  Object.assign(new Task({ type: 'npm', script: 'build' }, TaskScope.Workspace, 'build', 'npm'), { group: TaskGroup.Build }),
];

// Shell-integration event listeners, so tests can simulate a terminal
// command starting / finishing (auto-announce) without a live terminal.
const shellExecutionListeners = { start: [], end: [] };
// Workspace document/file change listeners (index-cache invalidation).
const workspaceChangeListeners = [];
function fireWorkspaceChange() {
  for (const fn of workspaceChangeListeners) fn({});
}
function onWorkspaceChange(fn) {
  workspaceChangeListeners.push(fn);
  return { dispose() {} };
}
// --- Fake debug session + fake git API (for the debug/git handlers) ------
const debugBreakpoints = [];
let activeDebugSession;
const fakeDebugSession = {
  name: 'test',
  customRequest: async (command, args) => {
    if (command === 'evaluate') {
      if (args.expression === 'boom') {
        throw new Error('not in scope');
      }
      return { result: args.expression === 'count' ? '42' : 'undefined' };
    }
    if (command === 'threads') {
      return { threads: [{ id: 1, name: 'main' }] };
    }
    if (command === 'stackTrace') {
      return {
        stackFrames: [
          { id: 11, name: 'login', line: 42, source: { path: '/workspace/src/auth.js' } },
          { id: 12, name: 'main', line: 7, source: { path: '/workspace/src/app.js' } },
        ],
      };
    }
    if (command === 'scopes') {
      return {
        scopes: [
          { name: 'Global', variablesReference: 2, expensive: true },
          { name: 'Locals', variablesReference: 1, expensive: false },
        ],
      };
    }
    if (command === 'variables') {
      return {
        variables: [
          { name: 'count', value: '42', type: 'number' },
          { name: 'user', value: 'siddhant', type: 'string' },
        ],
      };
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

// --- Fake tab groups (tabs/windows by voice) ---------------------------
// Mirrors vscode.window.tabGroups closely enough for the handlers:
// groups in order, one active group, one active tab per group, and
// showTextDocument / split / focus-next / revert-and-close moving
// that state the way the real workbench does.
class TabInputText {
  constructor(uri) { this.uri = uri; }
}
class TabInputTextDiff {
  constructor(original, modified) { this.original = original; this.modified = modified; }
}
class TabInputCustom {
  constructor(uri, viewType) { this.uri = uri; this.viewType = viewType; }
}
class TabInputWebview {
  constructor(viewType) { this.viewType = viewType; }
}
class TabInputNotebook {
  constructor(uri, notebookType) { this.uri = uri; this.notebookType = notebookType; }
}
class TabInputNotebookDiff {
  constructor(original, modified, notebookType) {
    this.original = original; this.modified = modified; this.notebookType = notebookType;
  }
}
class TabInputTerminal {}

let fakeTabGroups = [];

function makeFakeTab(fsPath, group, dirty = false) {
  return {
    label: fsPath.split('/').pop(),
    group,
    input: new TabInputText(Uri.file(fsPath)),
    isActive: false,
    isDirty: dirty,
    isPinned: false,
    isPreview: false,
  };
}

function activateFakeTab(group, tab) {
  for (const g of fakeTabGroups) g.isActive = g === group;
  for (const t of group.tabs) t.isActive = t === tab;
  group.activeTab = tab;
  if (tab) {
    const fsPath = tab.input.uri.fsPath;
    currentEditor = makeEditor(makeDoc(fsPath, [...(FAKE_FILES[fsPath] ?? [''])]));
  }
}

/** Seed the tab state for a scenario: [{path, dirty, group}], 1-based. */
function resetTabGroups(specs, activeNumber = 1) {
  fakeTabGroups = [];
  const flat = [];
  for (const spec of specs) {
    const groupIndex = (spec.group ?? 1) - 1;
    while (fakeTabGroups.length <= groupIndex) {
      const group = {
        isActive: false,
        viewColumn: fakeTabGroups.length + 1,
        activeTab: undefined,
        tabs: [],
      };
      fakeTabGroups.push(group);
    }
    const tab = makeFakeTab(spec.path, fakeTabGroups[groupIndex], spec.dirty);
    fakeTabGroups[groupIndex].tabs.push(tab);
    flat.push(tab);
  }
  for (const group of fakeTabGroups) {
    group.activeTab = group.tabs[0];
    if (group.tabs[0]) group.tabs[0].isActive = true;
  }
  const active = flat[activeNumber - 1];
  if (active) activateFakeTab(active.group, active);
  return flat;
}

function removeFakeTab(tab) {
  const group = tab.group;
  const at = group.tabs.indexOf(tab);
  if (at < 0) return false;
  group.tabs.splice(at, 1);
  if (group.activeTab === tab) {
    const next = group.tabs[Math.min(at, group.tabs.length - 1)];
    group.activeTab = next;
    for (const t of group.tabs) t.isActive = t === next;
    if (group.isActive && next) activateFakeTab(group, next);
  }
  return true;
}

const fakeTabGroupsApi = {
  get all() { return fakeTabGroups; },
  get activeTabGroup() {
    return fakeTabGroups.find((g) => g.isActive) ?? fakeTabGroups[0];
  },
  close(tab) {
    return Promise.resolve(removeFakeTab(tab));
  },
};

const vscodeStub = {
  Uri,
  FileType: { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 },
  Position,
  Range,
  Selection,
  Location,
  SourceBreakpoint,
  TextEdit,
  WorkspaceEdit,
  CodeActionKind,
  DiagnosticSeverity,
  EndOfLine,
  SymbolKind,
  TaskGroup,
  TaskScope,
  ConfigurationTarget,
  Task,
  ShellExecution,
  StatusBarAlignment,
  ViewColumn,
  TabInputText,
  TabInputTextDiff,
  TabInputCustom,
  TabInputWebview,
  TabInputNotebook,
  TabInputNotebookDiff,
  TabInputTerminal,
  window: {
    get activeTextEditor() {
      return currentEditor;
    },
    get activeTerminal() {
      return currentTerminal;
    },
    get terminals() {
      return [...openTerminals];
    },
    tabGroups: fakeTabGroupsApi,
    showTextDocument(docOrUri, options) {
      const doc = docOrUri && docOrUri._lines
        ? docOrUri
        : makeDoc(docOrUri.fsPath, [...(FAKE_FILES[docOrUri.fsPath] ?? [''])]);
      currentEditor = makeEditor(doc);
      calls.showTextDocument.push(doc);
      // Keep the fake tab groups in sync, like the real workbench:
      // showing a document selects (or opens) its tab in the group.
      const wantedColumn = options && options.viewColumn > 0
        ? options.viewColumn
        : undefined;
      let group = wantedColumn
        ? fakeTabGroups.find((g) => g.viewColumn === wantedColumn)
        : fakeTabGroups.find((g) => g.isActive) ?? fakeTabGroups[0];
      if (!group) {
        group = { isActive: true, viewColumn: 1, activeTab: undefined, tabs: [] };
        fakeTabGroups.push(group);
      }
      let tab = group.tabs.find(
        (t) => t.input.uri && t.input.uri.fsPath === doc.uri.fsPath,
      );
      if (!tab) {
        tab = makeFakeTab(doc.uri.fsPath, group);
        group.tabs.push(tab);
      }
      for (const g of fakeTabGroups) g.isActive = g === group;
      for (const t of group.tabs) t.isActive = t === tab;
      group.activeTab = tab;
      return Promise.resolve(currentEditor);
    },
    showInformationMessage: (m) => { calls.messages.push(['info', m]); return Promise.resolve(undefined); },
    showInputBox: () => Promise.resolve(undefined),
    showWarningMessage: (m) => { calls.messages.push(['warn', m]); return Promise.resolve(undefined); },
    showErrorMessage: (m) => { calls.messages.push(['error', m]); return Promise.resolve(undefined); },
    createTerminal(name) {
      calls.terminalsCreated += 1;
      const terminal = {
        name: typeof name === 'string' ? name : name?.name,
        show() { currentTerminal = terminal; },
        sendText(t) { calls.terminalSendText.push(t); },
        dispose() {
          calls.terminalsDisposed.push(terminal.name);
          const at = openTerminals.indexOf(terminal);
          if (at >= 0) openTerminals.splice(at, 1);
          if (currentTerminal === terminal) {
            currentTerminal = openTerminals.at(-1);
          }
        },
      };
      openTerminals.push(terminal);
      currentTerminal = terminal;
      return terminal;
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
    // Proposed API (terminalDataWriteEvent): accessing it throws on
    // a host that has not granted the proposal — exactly what killed
    // activation on real Windows. TerminalReader must probe guarded.
    get onDidWriteTerminalData() {
      throw new Error(
        "Extension 'SiddhantKoli.blind-coders' CANNOT use API proposal: terminalDataWriteEvent.",
      );
    },
  },
  workspace: {
    asRelativePath(uri) {
      return uri.fsPath.startsWith('/workspace/')
        ? uri.fsPath.slice('/workspace/'.length)
        : uri.fsPath;
    },
    workspaceFolders: [{ uri: Uri.file('/workspace'), name: 'workspace', index: 0 }],
    get textDocuments() {
      return currentEditor ? [currentEditor.document] : [];
    },
    onDidChangeTextDocument: onWorkspaceChange,
    onDidSaveTextDocument: onWorkspaceChange,
    onDidCreateFiles: onWorkspaceChange,
    onDidDeleteFiles: onWorkspaceChange,
    onDidRenameFiles: onWorkspaceChange,
    onDidChangeWorkspaceFolders: onWorkspaceChange,
    // Fake workspace file system for the app builder and conflict
    // resolution (operates on FAKE_FILES, the same store the editor
    // stub reads from): stat throws when a file is missing (like
    // vscode.FileSystemError.FileNotFound); readFile/writeFile move
    // content in and out of the fake file store.
    fs: {
      async stat(uri) {
        if (uri.fsPath in FAKE_FILES) {
          return { type: 1, size: 0, ctime: 0, mtime: 0 };
        }
        const prefix = `${uri.fsPath}/`;
        if (
          FAKE_DIRS.has(uri.fsPath) ||
          Object.keys(FAKE_FILES).some((p) => p.startsWith(prefix))
        ) {
          return { type: 2, size: 0, ctime: 0, mtime: 0 };
        }
        const err = new Error(`File not found: ${uri.fsPath}`);
        err.code = 'FileNotFound';
        throw err;
      },
      // Directory listing derived from FAKE_FILES paths, the same
      // store the editor stub reads from: [name, FileType] pairs.
      async readDirectory(uri) {
        const prefix = `${uri.fsPath}/`;
        const entries = new Map();
        for (const filePath of Object.keys(FAKE_FILES)) {
          if (!filePath.startsWith(prefix)) continue;
          const rest = filePath.slice(prefix.length);
          const [head, ...tail] = rest.split('/');
          entries.set(head, tail.length > 0 ? 2 : 1);
        }
        for (const dir of FAKE_DIRS) {
          if (dir.startsWith(prefix)) {
            entries.set(dir.slice(prefix.length).split('/')[0], 2);
          }
        }
        if (
          entries.size === 0 &&
          uri.fsPath !== '/workspace' &&
          !FAKE_DIRS.has(uri.fsPath)
        ) {
          const err = new Error(`File not found: ${uri.fsPath}`);
          err.code = 'FileNotFound';
          throw err;
        }
        return [...entries.entries()];
      },
      async readFile(uri) {
        return new TextEncoder().encode(
          (FAKE_FILES[uri.fsPath] ?? ['']).join('\n'),
        );
      },
      async createDirectory(uri) {
        FAKE_DIRS.add(uri.fsPath);
        fireWorkspaceChange();
      },
      async rename(source, target, options) {
        if (!options?.overwrite && target.fsPath in FAKE_FILES) {
          throw new Error(`File exists: ${target.fsPath}`);
        }
        if (!(source.fsPath in FAKE_FILES)) {
          const err = new Error(`File not found: ${source.fsPath}`);
          err.code = 'FileNotFound';
          throw err;
        }
        FAKE_FILES[target.fsPath] = FAKE_FILES[source.fsPath];
        delete FAKE_FILES[source.fsPath];
        fireWorkspaceChange();
      },
      async delete(uri, options) {
        fileDeleteCalls.push({ fsPath: uri.fsPath, options });
        if (!(uri.fsPath in FAKE_FILES)) {
          const err = new Error(`File not found: ${uri.fsPath}`);
          err.code = 'FileNotFound';
          throw err;
        }
        delete FAKE_FILES[uri.fsPath];
        fireWorkspaceChange();
      },
      async writeFile(uri, content) {
        // Callers pass either a string or a Uint8Array/Buffer.
        const text = typeof content === 'string'
          ? content
          : Buffer.from(content).toString('utf8');
        FAKE_FILES[uri.fsPath] = text.split('\n');
        fireWorkspaceChange();
      },
    },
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
            // inspect(): user (global) value only, like the real API
            // for an application-scoped setting.
            inspect: (key) => ({
              key: `${section}.${key}`,
              globalValue: configStore[`${section}.${key}`],
            }),
          },
    findFiles(pattern) {
      // Strip a leading "**/" (and a leading "*" from "**/*name*"
      // patterns) plus a trailing "*", leaving the literal substring
      // to match against fake file paths.
      const query = pattern
        .replace(/^\*\*\//, '')
        .replace(/^\*/, '')
        .replace(/\*$/, '');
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
          if (start.line === end.line && !e.newText.includes('\n')) {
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
      fireWorkspaceChange();
      return true;
    },

  },
  languages: {
    getDiagnostics(uri) {
      const byFile = {
        '/workspace/src/auth.js': [
          { range: new Range(new Position(4, 2), new Position(4, 10)), message: 'Missing semicolon', severity: DiagnosticSeverity.Error },
          { range: new Range(new Position(11, 0), new Position(11, 5)), message: "'user' is not defined", severity: DiagnosticSeverity.Error },
          { range: new Range(new Position(20, 4), new Position(20, 9)), message: 'Unused variable', severity: DiagnosticSeverity.Warning },
        ],
        '/workspace/src/math.js': [
          { range: new Range(new Position(2, 0), new Position(2, 6)), message: 'Division by zero', severity: DiagnosticSeverity.Error, source: 'lint', code: 'no-div-zero' },
        ],
      };
      if (!uri) {
        // Workspace form: [uri, diagnostics] pairs.
        return Object.entries(byFile).map(([fsPath, diagnostics]) => [
          Uri.file(fsPath),
          diagnostics,
        ]);
      }
      return byFile[uri.fsPath] ?? globalThis.__extraDiagnostics?.[uri.fsPath] ?? [];
    },
  },
  commands: {
    executeCommand(command, ...args) {
      calls.executeCommand.push(command);
      if (
        command === 'workbench.action.splitEditorRight' ||
        command === 'workbench.action.splitEditorDown'
      ) {
        const source = fakeTabGroupsApi.activeTabGroup;
        const active = source && source.activeTab;
        if (active) {
          const group = {
            isActive: false,
            viewColumn: fakeTabGroups.length + 1,
            activeTab: undefined,
            tabs: [],
          };
          const copy = makeFakeTab(active.input.uri.fsPath, group, active.isDirty);
          group.tabs.push(copy);
          fakeTabGroups.push(group);
          activateFakeTab(group, copy);
        }
        return Promise.resolve(undefined);
      }
      if (command === 'workbench.action.focusNextGroup') {
        if (fakeTabGroups.length > 1) {
          const at = fakeTabGroups.findIndex((g) => g.isActive);
          const next = fakeTabGroups[(at + 1) % fakeTabGroups.length];
          activateFakeTab(next, next.activeTab);
        }
        return Promise.resolve(undefined);
      }
      if (command === 'workbench.action.revertAndCloseActiveEditor') {
        const group = fakeTabGroupsApi.activeTabGroup;
        if (group && group.activeTab) removeFakeTab(group.activeTab);
        return Promise.resolve(undefined);
      }
      if (command === 'vscode.executeDocumentSymbolProvider') {
        // Ranges match AUTH_LINES: login lines 1-7, logout lines 9-11.
        // Only auth.js has symbols in this harness; other files have none.
        if (args[0] && args[0].fsPath === '/workspace/src/auth.js') {
          return Promise.resolve([
            { name: 'login', kind: 11, range: new Range(new Position(0, 0), new Position(6, 1)), detail: '', children: [] },
            { name: 'logout', kind: 11, range: new Range(new Position(8, 0), new Position(10, 1)), detail: '', children: [] },
          ]);
        }
        if (args[0] && args[0].fsPath === '/workspace/src/math.js') {
          return Promise.resolve([
            { name: 'add', kind: 11, range: new Range(new Position(0, 0), new Position(2, 1)), detail: '', children: [] },
          ]);
        }
        return Promise.resolve([]);
      }
      if (command === 'vscode.executeFoldingRangeProvider') {
        // Ranges match AUTH_LINES the way a language provider reports
        // them: folding hides up to the line before the closing brace.
        // Other files have no provider, so the scan fallback answers.
        if (args[0] && args[0].fsPath === '/workspace/src/auth.js') {
          return Promise.resolve([
            { start: 0, end: 5 },
            { start: 2, end: 3 },
            { start: 8, end: 9 },
          ]);
        }
        return Promise.resolve([]);
      }
      if (command === 'vscode.executeHoverProvider') {
        // On the word "login" (auth.js line 1) the hover carries a
        // fenced type signature plus docs, like the TS server;
        // elsewhere docs only (explain-this-function relies on it).
        const position = args[1];
        if (position && position.line === 0 && position.character >= 9) {
          return Promise.resolve([
            {
              contents: [
                { value: '```typescript\nfunction login(user: string): string\n```' },
                { value: '**Logs** a user in and `returns` a token.' },
              ],
            },
          ]);
        }
        return Promise.resolve([
          { contents: [{ value: '**Logs** a user in and `returns` a token.' }] },
        ]);
      }
      if (command === 'vscode.executeDefinitionProvider') {
        // login is defined at auth.js line 1, as a LocationLink
        // (the shape TS servers return) to exercise normalisation.
        return Promise.resolve([
          {
            targetUri: Uri.file('/workspace/src/auth.js'),
            targetRange: new Range(new Position(0, 0), new Position(6, 1)),
            targetSelectionRange: new Range(new Position(0, 9), new Position(0, 14)),
          },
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
      if (
        command === 'vscode.executeDocumentFormatProvider' ||
        command === 'vscode.executeDocumentRangeFormatProvider'
      ) {
        // Fake formatter: strips trailing whitespace, in the whole
        // document or only inside the requested range.
        const doc = currentEditor?.document;
        if (!doc) {
          return Promise.resolve(undefined);
        }
        const range =
          command === 'vscode.executeDocumentRangeFormatProvider'
            ? args[1]
            : undefined;
        const first = range ? range.start.line : 0;
        const last = range ? range.end.line : doc._lines.length - 1;
        const edits = [];
        for (let i = first; i <= last && i < doc._lines.length; i++) {
          const line = doc._lines[i];
          const trimmed = line.replace(/[ \t]+$/, '');
          if (trimmed !== line) {
            edits.push(
              new TextEdit(
                new Range(new Position(i, trimmed.length), new Position(i, line.length)),
                '',
              ),
            );
          }
        }
        return Promise.resolve(edits);
      }
      if (command === 'vscode.executeCodeActionProvider') {
        const kind = args[2];
        const doc = currentEditor.document;
        if (kind === 'source.organizeImports') {
          // Fake server: sorts the leading import block.
          let count = 0;
          while (
            count < doc._lines.length &&
            doc._lines[count].startsWith('import ')
          ) {
            count += 1;
          }
          const edit = new WorkspaceEdit();
          if (count > 1) {
            const sorted = [...doc._lines.slice(0, count)].sort();
            if (sorted.join('\n') !== doc._lines.slice(0, count).join('\n')) {
              edit.set(doc.uri, [
                new TextEdit(
                  new Range(
                    new Position(0, 0),
                    new Position(count - 1, doc._lines[count - 1].length),
                  ),
                  sorted.join('\n'),
                ),
              ]);
            }
          }
          return Promise.resolve([
            { title: 'Organize Imports', kind: { value: 'source.organizeImports' }, edit },
          ]);
        }
        if (kind === 'quickfix') {
          // Fake server: two real fixes plus a refactor that must
          // never be offered as a quick fix.
          const importEdit = new WorkspaceEdit();
          importEdit.set(doc.uri, [
            new TextEdit(
              new Range(new Position(0, 0), new Position(0, 0)),
              'import { authenticate } from "./auth";\n',
            ),
          ]);
          const semicolonEdit = new WorkspaceEdit();
          const line = doc._lines[4] ?? '';
          semicolonEdit.set(doc.uri, [
            new TextEdit(
              new Range(new Position(4, line.length), new Position(4, line.length)),
              ';',
            ),
          ]);
          const extractEdit = new WorkspaceEdit();
          extractEdit.set(doc.uri, [
            new TextEdit(new Range(new Position(0, 0), new Position(0, 0)), '// extracted\n'),
          ]);
          return Promise.resolve([
            { title: 'Add missing import', kind: { value: 'quickfix' }, edit: importEdit },
            { title: 'Add missing semicolon', kind: { value: 'quickfix' }, edit: semicolonEdit },
            { title: 'Extract to function', kind: { value: 'refactor.extract.function' }, edit: extractEdit },
          ]);
        }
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
    get taskExecutions() {
      return fakeTaskExecutions;
    },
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
      if (id === 'SiddhantKoli.blind-coders') {
        // The real manifest, so the shortcut reader's runtime
        // keybinding overlay reads the shipped push-to-talk binding.
        return { isActive: true, packageJSON: require('../package.json') };
      }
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
  env: {
    clipboard: {
      async readText() {
        return clipboardText;
      },
      async writeText(text) {
        clipboardText = text;
        calls.clipboardWrites.push(text);
      },
    },
  },
  authentication: {
    // No VS Code GitHub session in this harness: token comes from the
    // fake SecretStorage the GitHub checks pass in.
    async getSession() {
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
const { APP_TEMPLATES, validateScaffoldFile } = require(path.join(OUT, 'appTemplates.js'));
const { TerminalReader } = require(path.join(OUT, 'terminalReader.js'));
const audio = require(path.join(OUT, 'audio.js'));
const sidebarModule = require(path.join(OUT, 'sidebar.js'));
const voiceclone = require(path.join(OUT, 'voiceclone.js'));
const { GradiumVoice, NoApiKeyError, readVoiceSettings } = require(path.join(OUT, 'gradium.js'));
const gradiumKey = require(path.join(OUT, 'gradiumKey.js'));
const sonify = require(path.join(OUT, 'sonify.js'));
const macrosModule = require(path.join(OUT, 'macros.js'));
const offlineVoice = require(path.join(OUT, 'offlineVoice.js'));
const localModel = require(path.join(OUT, 'localModel.js'));
const os = require('node:os');
const fs = require('node:fs');
const http = require('node:http');
const previewReader = require(path.join(OUT, 'previewReader.js'));
const { sessionTracker } = require(path.join(OUT, 'sessionRecap.js'));

// ---------------------------------------------------------------------------
// Tiny test runner.
// ---------------------------------------------------------------------------

const spoken = [];
const playedTones = [];
async function speak(text) {
  spoken.push(text);
}

let passed = 0;
let failed = 0;
async function check(name, fn) {
  spoken.length = 0;
  playedTones.length = 0;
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
    onStopSpeaking: () => { stopSpeakingCalls.push(1); return stopSpeakingCancelled; },
    onStartTranslation: async (targetLanguage) => { calls.messages.push(['info', 'TRANSLATE-START']); translateTargets.push(targetLanguage); },
    onStopTranslation: () => { calls.messages.push(['info', 'TRANSLATE-STOP']); },
    getMacros: () => macroStore,
    saveMacros: async (macros) => { macroStore = macros; },
    onTeachCommand: async () => { await teachSession.start(); },
    onPlaySonify: (pcm) => { playedTones.push(pcm); },
    bookmarkStore,
    tutorialStore,
    ...extraHooks,
    onCloneVoice: async () => {
      // No API key in this harness: the flow must explain and stop.
      await voiceclone.cloneVoiceFlow({ hasKey: () => false }, speak);
    },
  });
}

// Fake workspaceState for the bookmark checks: a Map behind the
// Memento get/update shape, so persistence is observable across
// dispatches exactly as workspaceState would keep it.
const bookmarkState = new Map();
const bookmarkStore = {
  get: (key) => bookmarkState.get(key),
  update: async (key, value) => { bookmarkState.set(key, value); },
};
// Fake globalState for the tutorial checks: progress must persist
// across dispatches exactly as globalState would keep it.
const tutorialState = new Map();
const tutorialStore = {
  get: (key) => tutorialState.get(key),
  update: async (key, value) => { tutorialState.set(key, value); },
};
function resetTutorial() {
  tutorialState.clear();
}

function resetBookmarks() {
  bookmarkState.clear();
  clipboardText = '';
  calls.clipboardWrites.length = 0;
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
// Stop-speaking hook state for the dispatch harness above.
const stopSpeakingCalls = [];
let stopSpeakingCancelled = 0;

(async () => {
  await check('open file picks the best match and speaks it', async () => {
    await dispatch('open file auth');
    assert.equal(calls.showTextDocument.at(-1).fileName, '/workspace/src/auth.js');
    assert.match(spoken.at(-1), /Opened src\/auth\.js\./);
  });

  await check('go to line understands number words', async () => {
    await dispatch('go to line forty two');
    assert.equal(currentEditor.selection.active.line, 41);
    assert.match(spoken.at(-1), /^Line 42:/);
  });

  await check('read errors summarizes diagnostics', async () => {
    await dispatch('read errors');
    assert.match(spoken.at(-1), /3 problems in auth\.js: 2 errors, 1 warning/);
  });

  await check('list errors in file and workspace', async () => {
    await dispatch('list errors');
    assert.match(spoken.at(-1), /Problem 1 of 3\. Error, line 5, column 3: Missing semicolon/);
    assert.match(spoken.at(-1), /Problem 3 of 3\. Warning, line 21, column 5: Unused variable/);
    await dispatch('list errors in the workspace');
    assert.match(spoken.at(-1), /4 problems in the workspace: 3 errors, 1 warning, across 2 files/);
    assert.match(spoken.at(-1), /src\/math\.js, line 3, column 1, from lint, code no-div-zero: Division by zero/);
    await dispatch('पूरे प्रोजेक्ट की गलतियाँ बताओ');
    assert.match(spoken.at(-1), /4 problems in the workspace/);
  });

  await check('next / previous error walks diagnostics', async () => {
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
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

  await check('error stepping is cursor-relative and wraps aloud', async () => {
    // Hand-move below problem 2: next must be problem 3, not wherever
    // the last jump left an index.
    currentEditor.selection = new Selection(new Position(15, 0), new Position(15, 0));
    await dispatch('next error');
    assert.equal(currentEditor.selection.active.line, 20);
    assert.match(spoken.at(-1), /Problem 3 of 3\. Warning, line 21/);
    await dispatch('next error');
    assert.equal(currentEditor.selection.active.line, 4);
    assert.match(spoken.at(-1), /^Wrapped back to the first problem\. Problem 1 of 3/);
    await dispatch('previous error');
    assert.equal(currentEditor.selection.active.line, 20);
    assert.match(spoken.at(-1), /^Wrapped to the last problem\. Problem 3 of 3/);
    await dispatch('first error');
    assert.equal(currentEditor.selection.active.line, 4);
    await dispatch('आखिरी गलती');
    assert.equal(currentEditor.selection.active.line, 20);
    assert.match(spoken.at(-1), /Problem 3 of 3/);
  });

  await check('explain this error off a diagnostic labels the nearest', async () => {
    currentEditor.selection = new Selection(new Position(7, 0), new Position(7, 0));
    await dispatch('explain this error');
    assert.match(spoken.at(-1), /^No problem at the cursor\. The nearest one is error, line 5\./);
    assert.match(spoken.at(-1), /Missing semicolon/);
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

  await check('symbol navigation: list, step and go-to without a sonified map', async () => {
    await dispatch('open file auth');
    await dispatch('list functions');
    assert.match(spoken.at(-1), /auth\.js has 2 functions/);
    assert.match(spoken.at(-1), /function login, line 1; function logout, line 9/);
    await dispatch('list classes');
    assert.match(spoken.at(-1), /No classes found in auth\.js/);
    // Cursor is on login (line 1): next steps to logout, then stops.
    await dispatch('next function');
    assert.equal(currentEditor.selection.active.line, 8);
    assert.match(spoken.at(-1), /Function 2 of 2: logout, line 9/);
    await dispatch('next function');
    assert.match(spoken.at(-1), /Already at the last function: logout, line 9/);
    await dispatch('previous function');
    assert.equal(currentEditor.selection.active.line, 0);
    assert.match(spoken.at(-1), /Function 1 of 2: login, line 1/);
    await dispatch('previous function');
    assert.match(spoken.at(-1), /Already at the first function: login, line 1/);
    // Wrong kind: login exists, but not as a class.
    await dispatch('go to class login');
    assert.match(spoken.at(-1), /No class named login in auth\.js/);
    assert.match(spoken.at(-1), /function login, line 1/);
    // Hindi stepping works the same way.
    await dispatch('अगला फंक्शन');
    assert.equal(currentEditor.selection.active.line, 8);
    assert.match(spoken.at(-1), /Function 2 of 2: logout, line 9/);
    assert.equal(playedTones.length, 0, 'no tones without a map');
  });

  await check('what does this file look like speaks the structural summary without tones', async () => {
    await dispatch('open file auth');
    await dispatch('what does this file look like');
    assert.match(spoken.at(-1), /auth\.js has 2 functions, deepest nesting 2 levels, 50 lines/);
    assert.equal(playedTones.length, 0, 'the summary alone plays no tones');
  });

  await check('play the structure of this file speaks the summary then plays one tone per line', async () => {
    await dispatch('open file auth');
    await dispatch('play the structure of this file');
    assert.match(spoken[1], /auth\.js has 2 functions, deepest nesting 2 levels, 50 lines/);
    assert.match(spoken.at(-1), /Playing sonified walkthrough: 50 tones/);
    assert.match(spoken.at(-1), /Say next function to move through the map/);
    assert.equal(playedTones.length, 1, 'exactly one PCM chunk for the walkthrough');
    // The played chunk is exactly the deterministic PCM for these lines.
    const expected = sonify.sonifyPcm(sonify.sonifyFile(AUTH_LINES));
    assert.equal(playedTones[0].length, expected.length);
    assert.ok(Buffer.from(playedTones[0]).equals(Buffer.from(expected)));
  });

  await check('sonify this file is the same command', async () => {
    await dispatch('open file auth');
    await dispatch('sonify this file');
    assert.match(spoken[1], /auth\.js has 2 functions, deepest nesting 2 levels, 50 lines/);
    assert.equal(playedTones.length, 1);
  });

  await check('next / previous function walks the sonified map', async () => {
    await dispatch('open file auth');
    await dispatch('play the structure of this file');
    await dispatch('next function');
    assert.equal(currentEditor.selection.active.line, 0);
    assert.match(spoken.at(-1), /Function 1 of 2: login, line 1/);
    await dispatch('next function');
    assert.equal(currentEditor.selection.active.line, 8);
    assert.match(spoken.at(-1), /Function 2 of 2: logout, line 9/);
    await dispatch('next function');
    assert.match(spoken.at(-1), /Already at the last function: logout, line 9/);
    assert.equal(currentEditor.selection.active.line, 8, 'cursor stays on the last function');
    await dispatch('previous function');
    assert.equal(currentEditor.selection.active.line, 0);
    assert.match(spoken.at(-1), /Function 1 of 2: login, line 1/);
    await dispatch('previous function');
    assert.match(spoken.at(-1), /Already at the first function: login, line 1/);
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

  await check('explain this function is grounded in the workspace: README, comment, callers', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(2, 0), new Position(2, 0));
    await dispatch('explain this function');
    // README mentions login; the references provider finds the caller.
    assert.match(spoken.at(-1), /From the README/);
    assert.match(spoken.at(-1), /signs the user in/);
    assert.match(spoken.at(-1), /login is used in 1 place: index\.ts, line 2/);
    // logout has a comment directly above it; login does not.
    currentEditor.selection = new Selection(new Position(9, 0), new Position(9, 0));
    await dispatch('explain this function');
    assert.match(spoken.at(-1), /function logout, lines 9 to 11/);
    assert.match(spoken.at(-1), /The comment above it says: Logs the user out and clears the session/);
  });

  await check('explain function with the cursor outside any function asks to move', async () => {
    await dispatch('open file index.ts');
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('explain this function');
    assert.match(spoken.at(-1), /Move the cursor inside a function/);
  });

  await check('generate tests writes a deterministic sketch next to the source', async () => {
    await dispatch('open file math');
    currentEditor.selection = new Selection(new Position(1, 0), new Position(1, 0));
    await dispatch('generate tests for this function');
    assert.equal(calls.showTextDocument.at(-1).fileName, '/workspace/src/math.test.js');
    assert.match(spoken.at(-1), /test sketch for add in math\.test\.js: 3 cases/);
    assert.match(spoken.at(-1), /Fill in the expected values marked TODO/);
    const created = FAKE_FILES['/workspace/src/math.test.js'].join('\n');
    assert.match(created, /import \{ add \} from '\.\/math\.js';/);
    assert.match(created, /test\('add returns the expected result'/);
    assert.match(created, /assert\.equal\(add\(1, 1\), 0\);/);
    assert.match(created, /TODO: replace 0 with the value add\(1, 1\) should return/);
  });

  await check('generate tests opens the existing test file instead of overwriting', async () => {
    await dispatch('open file math');
    currentEditor.selection = new Selection(new Position(1, 0), new Position(1, 0));
    await dispatch('generate tests for this function');
    assert.equal(calls.showTextDocument.at(-1).fileName, '/workspace/src/math.test.js');
    assert.match(spoken.at(-1), /Tests for add already exist in math\.test\.js/);
    assert.match(FAKE_FILES['/workspace/src/math.test.js'].join('\n'), /add returns the expected result/);
  });

  await check('generate tests with the cursor outside any function asks to move', async () => {
    await dispatch('open file auth');
    // A filler comment line, outside login and logout.
    currentEditor.selection = new Selection(new Position(20, 0), new Position(20, 0));
    await dispatch('generate tests for this function');
    assert.match(spoken.at(-1), /Move the cursor inside a function/);
  });

  await check('generate tests with Muse writes the Muse tests when a key is present', async () => {
    delete FAKE_FILES['/workspace/src/math.test.js'];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), 'https://api.meta.ai/v1/responses');
      const body = JSON.parse(init.body);
      assert.match(body.instructions, /Generate tests for the function add/);
      return new Response(JSON.stringify({
        output_text: "import test from 'node:test';\ntest('add adds', () => {});",
      }));
    };
    try {
      await dispatch('open file math');
      currentEditor.selection = new Selection(new Position(1, 0), new Position(1, 0));
      await dispatch('generate tests for this function with muse', {
        museSecrets: { get: async (name) => (name === 'blindCoders.museApiKey' ? 'fake-muse-key' : undefined) },
      });
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.equal(calls.showTextDocument.at(-1).fileName, '/workspace/src/math.test.js');
    assert.match(spoken.at(-1), /Muse generated tests for add in math\.test\.js/);
    assert.match(
      FAKE_FILES['/workspace/src/math.test.js'].join('\n'),
      /test\('add adds'/,
    );
  });

  await check('generate tests with Muse falls back to the sketch without a key', async () => {
    delete FAKE_FILES['/workspace/src/math.test.js'];
    await dispatch('open file math');
    currentEditor.selection = new Selection(new Position(1, 0), new Position(1, 0));
    await dispatch('generate tests for this function with muse', {
      museSecrets: { get: async () => undefined },
    });
    assert.equal(calls.showTextDocument.at(-1).fileName, '/workspace/src/math.test.js');
    assert.match(spoken.at(-1), /An AI key is needed/);
    assert.match(spoken.at(-1), /free Gemini API key/);
    assert.match(spoken.at(-1), /deterministic test sketch instead/);
    assert.match(
      FAKE_FILES['/workspace/src/math.test.js'].join('\n'),
      /add returns the expected result/,
    );
    delete FAKE_FILES['/workspace/src/math.test.js'];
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

  await check('explain this error grounds the named symbol in the workspace', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(11, 0), new Position(11, 0));
    await dispatch('explain this error');
    assert.match(spoken.at(-1), /'user' is not defined/);
    // 'user' appears in auth.js (the login parameter) and the README.
    assert.match(spoken.at(-1), /The name user appears in \d+ places/);
    assert.match(spoken.at(-1), /auth\.js, line 1/);
  });

  await check('what works offline reads the capability matrix aloud', async () => {
    await dispatch('what works offline');
    assert.match(spoken.at(-1), /Offline, 4 of 10 work fully, 3 partly, 3 need the internet\./);
    assert.match(spoken.at(-1), /Explain this function \/ explain this error: works offline/);
    assert.match(spoken.at(-1), /Translation \(speak Hindi, hear English\): needs the internet/);
    assert.match(spoken.at(-1), /Local small language model: partly works offline/);
    // With a live voice hook, the spoken answer starts with the live
    // TTS/STT state, then the same matrix.
    await dispatch('what works offline', {
      offlineStatus: async () =>
        'Readback is available (Windows SAPI via PowerShell). Offline commands are downloaded and ready.',
    });
    assert.match(spoken.at(-1), /^Readback is available/);
    assert.match(spoken.at(-1), /Offline, 4 of 10 work fully/);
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
      assert.match(spoken.at(-1), /An AI key is needed for AI explanations/);
      assert.match(spoken.at(-1), /function login, lines 1 to 7/);
      assert.match(spoken.at(-1), /no AI or network was used/);

      await dispatch('Ask Muse about this error.', { museSecrets });
      assert.match(spoken.at(-1), /An AI key is needed for AI explanations/);
      assert.match(spoken.at(-1), /Line 5\. The error says: Missing semicolon/);
      assert.deepEqual(secretReads, [
        'blindCoders.geminiApiKey', 'blindCoders.museApiKey',
        'blindCoders.geminiApiKey', 'blindCoders.museApiKey',
      ]);
      assert.equal(requests, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('Muse voice commands read the model response for a selection, function, and diagnostic', async () => {
    const museSecrets = { get: async (name) => (name === 'blindCoders.museApiKey' ? 'test-muse-key' : undefined) };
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

  await check('Muse follow-ups send the last explanation as context and chain', async () => {
    const museSecrets = { get: async (name) => (name === 'blindCoders.museApiKey' ? 'test-muse-key' : undefined) };
    const originalFetch = globalThis.fetch;
    const requests = [];
    const answers = [
      'The code signs in a user.',
      'It is one lookup, so it is fast.',
      'It checks the password hash too.',
    ];
    globalThis.fetch = async (_url, init) => {
      requests.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ output_text: answers[requests.length - 1] }));
    };
    try {
      require(path.join(OUT, 'museExplain.js')).clearMuseFollowUpContext();
      await dispatch('ask a follow-up, why is it slow?', { museSecrets });
      assert.match(spoken.at(-1), /no Muse explanation to follow up on yet/);
      assert.equal(requests.length, 0);

      await dispatch('open file auth');
      currentEditor.selection = new Selection(new Position(0, 9), new Position(0, 14));
      await dispatch('explain with Muse', { museSecrets });
      assert.equal(spoken.at(-1), answers[0]);

      await dispatch('ask a follow-up, why is it slow?', { museSecrets });
      assert.match(requests[1].input, /Previous explanation: The code signs in a user\./);
      assert.match(requests[1].input, /Code:\nlogin/);
      assert.match(requests[1].input, /Follow-up question: why is it slow/);
      assert.equal(spoken.at(-1), answers[1]);

      await dispatch('explain more', { museSecrets });
      assert.match(requests[2].input, /Previous explanation: It is one lookup, so it is fast\./);
      assert.match(requests[2].input, /Follow-up question: Explain this in more detail\./);
      assert.equal(spoken.at(-1), answers[2]);

      await dispatch('ask a follow-up', { museSecrets });
      assert.match(spoken.at(-1), /Say a follow-up question after "ask a follow-up"/);
      assert.equal(requests.length, 3);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('explain with only a Gemini key routes to Gemini and speaks the answer', async () => {
    const museSecrets = {
      get: async (name) => (name === 'blindCoders.geminiApiKey' ? 'test-gemini-key' : undefined),
    };
    const originalFetch = globalThis.fetch;
    const requests = [];
    globalThis.fetch = async (url, init) => {
      requests.push({ url: String(url), init });
      return new Response(JSON.stringify({
        candidates: [{
          content: { parts: [{ text: 'Gemini says the code signs in a user.' }] },
          finishReason: 'STOP',
        }],
      }));
    };
    try {
      await dispatch('open file auth');
      currentEditor.selection = new Selection(new Position(0, 9), new Position(0, 14));
      await dispatch('explain with Muse', { museSecrets });
      assert.equal(requests.length, 1);
      assert.equal(
        requests[0].url,
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent',
      );
      assert.equal(
        new Headers(requests[0].init.headers).get('x-goog-api-key'),
        'test-gemini-key',
      );
      const body = JSON.parse(requests[0].init.body);
      assert.equal(body.contents[0].parts[0].text, 'login');
      assert.equal(spoken.at(-1), 'Gemini says the code signs in a user.');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('with both keys set, auto prefers Gemini', async () => {
    const museSecrets = {
      get: async (name) => (name === 'blindCoders.geminiApiKey' ? 'test-gemini-key' : 'test-muse-key'),
    };
    const originalFetch = globalThis.fetch;
    const urls = [];
    globalThis.fetch = async (url) => {
      urls.push(String(url));
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'From Gemini.' }] }, finishReason: 'STOP' }],
      }));
    };
    try {
      await dispatch('open file auth');
      currentEditor.selection = new Selection(new Position(0, 9), new Position(0, 14));
      await dispatch('explain with Muse', { museSecrets });
      assert.deepEqual(urls, [
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent',
      ]);
      assert.equal(spoken.at(-1), 'From Gemini.');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('Gemini free-tier limit is spoken plainly', async () => {
    const museSecrets = {
      get: async (name) => (name === 'blindCoders.geminiApiKey' ? 'test-gemini-key' : undefined),
    };
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response('quota', { status: 429 });
    try {
      await dispatch('open file auth');
      currentEditor.selection = new Selection(new Position(0, 9), new Position(0, 14));
      await dispatch('explain with Muse', { museSecrets });
      assert.match(spoken.at(-1), /Gemini free-tier limit reached/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('help speaks topics, then examples, and survives a bad topic', async () => {
    await dispatch('help');
    assert.match(spoken.at(-1), /I can help with:/);
    assert.match(spoken.at(-1), /help with git/);
    await dispatch('help with git');
    assert.match(spoken.at(-1), /Help with git and GitHub/);
    assert.match(spoken.at(-1), /"what changed"/);
    await dispatch('help with banana');
    assert.match(spoken.at(-1), /I don't have help on "banana"/);
    assert.match(spoken.at(-1), /help with one of: reading, errors/);
    assert.ok(spoken.at(-1).length < 500, 'bad-topic help is one utterance');
    await dispatch('madad');
    assert.match(spoken.at(-1), /I can help with:/);
    await dispatch('मदद');
    assert.match(spoken.at(-1), /I can help with:/);
  });

  await check('getting started replays the welcome by voice', async () => {
    await dispatch('getting started');
    assert.match(spoken.at(-1), /Welcome to Blind Coders/);
    assert.match(spoken.at(-1), /Control Alt Space/);
    assert.match(spoken.at(-1), /Say help/);
    assert.match(spoken.at(-1), /Free Gemini key/);
  });

  await check('an unknown prototype word is spoken as unknown, not a crash', async () => {
    // Regression: "constructor" used to parse to the Object
    // constructor itself, an intent with no type for the handler.
    await dispatch('constructor');
    assert.match(spoken.at(-1), /I heard "constructor" but I don't know that command/);
    assert.match(spoken.at(-1), /Say help/);
    await dispatch('build me a constructor');
    assert.match(spoken.at(-1), /don't know that command/);
  });

  await check('Gemini 503 on Flash-Lite falls back to Flash once and speaks its answer', async () => {
    const museSecrets = {
      get: async (name) => (name === 'blindCoders.geminiApiKey' ? 'test-gemini-key' : undefined),
    };
    const originalFetch = globalThis.fetch;
    const urls = [];
    globalThis.fetch = async (url) => {
      urls.push(String(url));
      if (urls.length === 1) {
        return new Response('busy', { status: 503 });
      }
      return new Response(JSON.stringify({
        candidates: [{
          content: { parts: [{ text: 'Flash says login checks a token.' }] },
          finishReason: 'STOP',
        }],
      }));
    };
    try {
      await dispatch('open file auth');
      currentEditor.selection = new Selection(new Position(0, 9), new Position(0, 14));
      await dispatch('explain with Muse', { museSecrets });
      assert.deepEqual(urls, [
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent',
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent',
      ]);
      assert.equal(spoken.at(-1), 'Flash says login checks a token.');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('Gemini busy through the fallback speaks the busy message once', async () => {
    const museSecrets = {
      get: async (name) => (name === 'blindCoders.geminiApiKey' ? 'test-gemini-key' : undefined),
    };
    const originalFetch = globalThis.fetch;
    let requests = 0;
    globalThis.fetch = async () => {
      requests += 1;
      return new Response('busy', { status: 503 });
    };
    try {
      await dispatch('open file auth');
      currentEditor.selection = new Selection(new Position(0, 9), new Position(0, 14));
      await dispatch('explain with Muse', { museSecrets });
      assert.equal(requests, 2, 'configured model plus exactly one fallback');
      assert.match(spoken.at(-1), /Gemini is busy right now/);
      assert.match(spoken.at(-1), /Offline commands still work/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('aiProvider off explains locally and sends nothing', async () => {
    const museSecrets = {
      get: async (name) => (name === 'blindCoders.geminiApiKey' ? 'test-gemini-key' : undefined),
    };
    const originalFetch = globalThis.fetch;
    let requests = 0;
    globalThis.fetch = async () => {
      requests += 1;
      throw new Error('Unexpected AI request while off');
    };
    configStore['blindCoders.aiProvider'] = 'off';
    try {
      await dispatch('open file auth');
      currentEditor.selection = new Selection(new Position(4, 0), new Position(4, 0));
      await dispatch('explain with Muse', { museSecrets });
      assert.match(spoken.at(-1), /AI explanations are turned off/);
      assert.match(spoken.at(-1), /function login, lines 1 to 7/);
      assert.equal(requests, 0);
    } finally {
      delete configStore['blindCoders.aiProvider'];
      globalThis.fetch = originalFetch;
    }
  });

  await check('review this file with Muse needs a key and sends nothing', async () => {
    const museSecrets = { get: async () => undefined };
    const originalFetch = globalThis.fetch;
    let requests = 0;
    globalThis.fetch = async () => {
      requests += 1;
      throw new Error('Unexpected Muse request without a key');
    };
    try {
      await dispatch('open file auth');
      await dispatch('Review this file with Muse.', { museSecrets });
      assert.match(spoken.at(-1), /An AI key is needed for AI explanations/);
      assert.equal(requests, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('review this file with Muse sends the whole file and reads the findings', async () => {
    const museSecrets = { get: async (name) => (name === 'blindCoders.museApiKey' ? 'test-muse-key' : undefined) };
    const originalFetch = globalThis.fetch;
    const requests = [];
    const answer = 'I found 1 finding. The logout function never checks the session.';
    globalThis.fetch = async (_url, init) => {
      requests.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ output_text: answer }));
    };
    try {
      await dispatch('open file auth');
      await dispatch('review this file with Muse', { museSecrets });
      assert.match(requests[0].input, /function login\(user\)/);
      assert.match(requests[0].input, /function logout/);
      assert.match(requests[0].input, /filler line 50/);
      assert.match(requests[0].instructions, /Review this code for bugs/);
      assert.match(requests[0].instructions, /how many findings you found/);
      assert.equal(spoken.at(-1), answer);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('confirm fix with nothing waiting says so', async () => {
    await dispatch('confirm fix');
    assert.match(spoken.at(-1), /Nothing to confirm — no fix is waiting/);
    await dispatch('cancel fix');
    assert.match(spoken.at(-1), /Nothing to cancel — no fix is waiting/);
  });

  // The fix used by the propose/confirm/cancel checks below: the throw
  // line in auth.js (line 4, under the "Missing semicolon" diagnostic).
  const FIX = {
    summary: 'Add a trailing comment to the throw line.',
    oldText: '    throw new Error("no token");',
    newText: '    throw new Error("no token"); // reviewed',
  };

  await check('suggest a fix proposes without changing anything, confirm fix applies it', async () => {
    const museSecrets = { get: async (name) => (name === 'blindCoders.museApiKey' ? 'test-muse-key' : undefined) };
    const originalFetch = globalThis.fetch;
    const requests = [];
    globalThis.fetch = async (_url, init) => {
      requests.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ output_text: JSON.stringify(FIX) }));
    };
    try {
      await dispatch('open file auth');
      currentEditor.selection = new Selection(new Position(4, 0), new Position(4, 0));
      await dispatch('suggest a fix', { museSecrets });
      assert.match(requests[0].input, /^Diagnostic: Missing semicolon/);
      assert.match(requests[0].instructions, /only a JSON object/);
      assert.match(spoken.at(-1), /Proposed fix: Add a trailing comment to the throw line/);
      assert.match(spoken.at(-1), /Say confirm fix to apply it, or cancel fix to drop it/);
      // Proposed, not applied: the file is untouched until confirmation.
      assert.equal(currentEditor.document._lines[3], FIX.oldText);

      await dispatch('confirm fix', { museSecrets });
      assert.match(spoken.at(-1), /Fix applied\. Add a trailing comment to the throw line/);
      assert.equal(currentEditor.document._lines[3], FIX.newText);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('suggest a fix then cancel fix changes nothing, and confirm afterwards is safe', async () => {
    const museSecrets = { get: async (name) => (name === 'blindCoders.museApiKey' ? 'test-muse-key' : undefined) };
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ output_text: JSON.stringify(FIX) }));
    try {
      await dispatch('open file auth');
      currentEditor.selection = new Selection(new Position(4, 0), new Position(4, 0));
      await dispatch('suggest a fix', { museSecrets });
      assert.match(spoken.at(-1), /Proposed fix:/);
      await dispatch('cancel fix', { museSecrets });
      assert.match(spoken.at(-1), /Fix cancelled\. Nothing was changed/);
      assert.equal(currentEditor.document._lines[3], FIX.oldText);
      await dispatch('confirm fix', { museSecrets });
      assert.match(spoken.at(-1), /Nothing to confirm — no fix is waiting/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('suggest a fix with an unusable reply keeps nothing pending', async () => {
    const museSecrets = { get: async (name) => (name === 'blindCoders.museApiKey' ? 'test-muse-key' : undefined) };
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ output_text: 'You should add a comment to the throw line.' }));
    try {
      await dispatch('open file auth');
      currentEditor.selection = new Selection(new Position(4, 0), new Position(4, 0));
      await dispatch('suggest a fix', { museSecrets });
      assert.match(spoken.at(-1), /Muse did not return a fix I can apply/);
      await dispatch('confirm fix', { museSecrets });
      assert.match(spoken.at(-1), /Nothing to confirm — no fix is waiting/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('confirm fix drops a proposal whose code changed since it was made', async () => {
    const museSecrets = { get: async (name) => (name === 'blindCoders.museApiKey' ? 'test-muse-key' : undefined) };
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ output_text: JSON.stringify(FIX) }));
    try {
      await dispatch('open file auth');
      currentEditor.selection = new Selection(new Position(4, 0), new Position(4, 0));
      await dispatch('suggest a fix', { museSecrets });
      assert.match(spoken.at(-1), /Proposed fix:/);
      // The user edits the line by hand before confirming.
      currentEditor.document._lines[3] = '    throw new Error("changed");';
      await dispatch('confirm fix', { museSecrets });
      assert.match(spoken.at(-1), /has changed or appears more than once now/);
      assert.match(spoken.at(-1), /dropped without changing anything/);
      assert.equal(currentEditor.document._lines[3], '    throw new Error("changed");');    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('ask the codebase answers deterministically without a key and go there jumps', async () => {
    const originalFetch = globalThis.fetch;
    let requests = 0;
    globalThis.fetch = async () => {
      requests += 1;
      throw new Error('Unexpected Muse request without a key');
    };
    try {
      await dispatch('open file index.ts');
      await dispatch('where do we handle login');
      assert.match(spoken.at(-1), /Found in auth\.js, line 1 — function login\./);
      assert.match(spoken.at(-1), /Say go there to jump to it\./);
      assert.match(spoken.at(-1), /no AI was used, because no AI key is set/);
      assert.equal(requests, 0);

      await dispatch('go there');
      assert.equal(calls.showTextDocument.at(-1).fileName, '/workspace/src/auth.js');
      assert.equal(currentEditor.selection.active.line, 0);
      assert.match(spoken.at(-1), /^Jumped to auth\.js, line 1: function login\(user\) \{/);

      // A second "go there" has nothing left to jump to.
      await dispatch('go there');
      assert.match(spoken.at(-1), /nowhere to go to yet/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('ask the codebase says plainly when nothing matches, and no dismisses the offer', async () => {
    await dispatch('where do we handle quantum flux capacitors');
    assert.match(spoken.at(-1), /couldn't find anything about where do we handle quantum flux capacitors/);
    await dispatch('where do we handle login');
    assert.match(spoken.at(-1), /Found in auth\.js, line 1/);
    await dispatch('no');
    assert.match(spoken.at(-1), /never mind/);
    await dispatch('go there');
    assert.match(spoken.at(-1), /nowhere to go to yet/);
  });

  await check('ask the codebase with a key answers from Muse, then yes jumps to the hit', async () => {
    const museSecrets = { get: async (name) => (name === 'blindCoders.museApiKey' ? 'test-muse-key' : undefined) };
    const originalFetch = globalThis.fetch;
    const requests = [];
    globalThis.fetch = async (_url, init) => {
      requests.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ output_text: 'Login lives in auth.js.' }));
    };
    try {
      await dispatch('open file index.ts');
      await dispatch('ask the codebase where do we handle login', { museSecrets });
      assert.match(requests[0].input, /^Question: where do we handle login\n/);
      assert.match(requests[0].input, /function login\(user\) \{/);
      assert.equal(
        spoken.at(-1),
        'Login lives in auth.js. Found in auth.js, line 1 — want me to go there?',
      );
      await dispatch('yes');
      assert.equal(calls.showTextDocument.at(-1).fileName, '/workspace/src/auth.js');
      assert.equal(currentEditor.selection.active.line, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('walk me through this repo tours the fake workspace', async () => {
    await dispatch('walk me through this repo');
    // 9 files now: the offline merge added README.md to the fixture,
    // and the tour reads its first line aloud.
    assert.match(spoken.at(-1), /This repo has 9 files and 3 symbols\./);
    assert.match(spoken.at(-1), /src \(7 files\)/);
    assert.match(spoken.at(-1), /\(root\) \(2 files\)/);
    assert.match(spoken.at(-1), /The readme says: Demo workspace/);
    assert.match(spoken.at(-1), /where do we handle login/);
  });

  await check('what does this file do describes the open file deterministically', async () => {
    await dispatch('open file auth');
    await dispatch('what does this file do');
    assert.match(spoken.at(-1), /^auth\.js — function login\(user\) \{/);
    assert.match(spoken.at(-1), /function login, line 1/);
    assert.match(spoken.at(-1), /function logout, line 9/);
    assert.match(spoken.at(-1), /no AI was used, because no AI key is set/);
  });

  await check('read selection speaks the selected text', async () => {
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 5));
    await dispatch('read selection');
    assert.equal(spoken.at(-1), 'funct');
  });

  await check('where am i speaks file, function, line, indent and problems', async () => {
    await dispatch('open file auth');
    // Line 2: "  const token = authenticate(user);" — inside login,
    // one indent level (2 spaces, tab size 2), cursor on "token".
    currentEditor.selection = new Selection(new Position(1, 8), new Position(1, 8));
    await dispatch('where am i');
    assert.match(
      spoken.at(-1),
      /^You are in src\/auth\.js, in function login\. Line 2 of \d+, column 9, indent level 1\./,
    );
    // Diagnostics stub: 2 errors + 1 warning in auth.js, none on line 2.
    assert.match(spoken.at(-1), /2 errors and 1 warning in this file\.$/);
    // Hindi asks the same question and gets the same answer.
    await dispatch('main kahan hoon');
    assert.match(spoken.at(-1), /in function login/);
    // On the error line (diagnostic at 0-based line 4) it is called out.
    currentEditor.selection = new Selection(new Position(4, 2), new Position(4, 2));
    await dispatch('where am i');
    assert.match(spoken.at(-1), /This line has 1 error\./);
  });

  await check('spell this word and read character by character check exact letters', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(1, 8), new Position(1, 8));
    await dispatch('spell this word');
    assert.equal(spoken.at(-1), 'token: t, o, k, e, n — 5 characters.');
    // Selection wins over the cursor word.
    currentEditor.selection = new Selection(new Position(1, 16), new Position(1, 28));
    await dispatch('spell this word');
    assert.match(spoken.at(-1), /^authenticate: a, u, t, h/);
    // Whole-line character read names punctuation and spaces.
    currentEditor.selection = new Selection(new Position(2, 0), new Position(2, 0));
    await dispatch('read character by character');
    assert.match(
      spoken.at(-1),
      /^Line 3: space, space, i, f, space, open paren, exclamation mark, t, o, k, e, n, close paren, space, open brace/,
    );
  });

  await check('what is selected states extent, or the cursor word when empty', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(1, 8), new Position(1, 13));
    await dispatch('what is selected');
    assert.equal(spoken.at(-1), 'Selected 5 characters on line 2: token');
    currentEditor.selection = new Selection(new Position(1, 8), new Position(1, 8));
    await dispatch('kya chuna hai');
    assert.equal(
      spoken.at(-1),
      'Nothing is selected. Cursor is on line 2. The word at the cursor is token.',
    );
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

  await check('dictation code speak: punctuation, case, spell mode, Hindi', async () => {
    await dispatch(
      'dictate console dot log open paren double quote hi double quote close paren semicolon',
    );
    assert.match(spoken.at(-1), /Inserted: console\.log\("hi"\);/);
    await dispatch('camel case user name');
    assert.match(spoken.at(-1), /Inserted: userName/);
    await dispatch('snake case user name');
    assert.match(spoken.at(-1), /Inserted: user_name/);
    await dispatch('dictate spell a u t h capital t o k e n');
    assert.match(spoken.at(-1), /Inserted: authToken/);
    await dispatch('spell mode on');
    assert.match(spoken.at(-1), /Spell mode on/);
    await dispatch('dictate x y z');
    assert.match(spoken.at(-1), /Inserted: xyz/);
    await dispatch('spell mode off');
    assert.match(spoken.at(-1), /Spell mode off/);
    await dispatch('dictate hello world');
    assert.match(spoken.at(-1), /Inserted: hello world/);
    await dispatch('लिखो नमस्ते अल्पविराम दुनिया पूर्ण विराम');
    assert.match(spoken.at(-1), /Inserted: नमस्ते, दुनिया\./);
    await dispatch('user name camel case mein');
    assert.match(spoken.at(-1), /Inserted: userName/);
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

  await check('terminal voice: list, safe run, denylist refusal', async () => {
    await dispatch('list terminals');
    assert.match(spoken.at(-1), /1 terminal open: 1, Blind Coders, active/);
    await dispatch('run command npm test');
    assert.equal(calls.terminalSendText.at(-1), 'npm test');
    assert.match(spoken.at(-1), /Running in terminal Blind Coders: npm test/);
    const sentBefore = calls.terminalSendText.length;
    await dispatch('run command rm -rf /');
    assert.equal(calls.terminalSendText.length, sentBefore);
    assert.match(spoken.at(-1), /I will not run that by voice/);
    assert.match(spoken.at(-1), /Nothing was typed/);
    await dispatch('run command format c:');
    assert.equal(calls.terminalSendText.length, sentBefore);
    assert.match(spoken.at(-1), /erases a whole drive/);
    // Hindi run phrase reaches the same handler.
    await dispatch('terminal mein git status chalao');
    assert.equal(calls.terminalSendText.at(-1), 'git status');
    await dispatch('टर्मिनलों की सूची');
    assert.match(spoken.at(-1), /terminal open/);
  });

  await check('terminal voice: destructive run waits for a spoken yes', async () => {
    const sentBefore = calls.terminalSendText.length;
    await dispatch('run command rm old-notes.txt');
    assert.equal(calls.terminalSendText.length, sentBefore);
    assert.match(spoken.at(-1), /That is destructive: it deletes files/);
    assert.match(spoken.at(-1), /Say yes to run it, or no to cancel/);
    await dispatch('no');
    assert.equal(calls.terminalSendText.length, sentBefore);
    assert.match(spoken.at(-1), /Cancelled/);
    await dispatch('run command rm old-notes.txt');
    await dispatch('yes');
    assert.equal(calls.terminalSendText.at(-1), 'rm old-notes.txt');
    // A Hindi yes confirms too.
    await dispatch('run command git reset --hard');
    assert.match(spoken.at(-1), /throws away uncommitted work/);
    await dispatch('हाँ');
    assert.equal(calls.terminalSendText.at(-1), 'git reset --hard');
  });

  await check('terminal voice: read last output speaks the bounded tail', async () => {
    const reader = new TerminalReader(() => {});
    reader.feedForTest(
      Array.from({ length: 12 }, (_, i) => `output line ${i + 1}`).join('\n') + '\n',
    );
    await dispatch('read last terminal output', { terminalReader: reader });
    assert.match(spoken.at(-1), /Last terminal output, 10 lines/);
    assert.match(spoken.at(-1), /output line 12/);
    assert.doesNotMatch(spoken.at(-1), /output line 2\n/);
    await dispatch('आखिरी आउटपुट क्या था', { terminalReader: reader });
    assert.match(spoken.at(-1), /Last terminal output/);
  });

  await check('terminal voice: kill asks first, ambiguous names refused', async () => {
    vscodeStub.window.createTerminal('powershell');
    await dispatch('list terminals');
    assert.match(spoken.at(-1), /2 terminals open/);
    assert.match(spoken.at(-1), /2, powershell, active/);
    await dispatch('kill terminal 2');
    assert.match(spoken.at(-1), /Kill terminal 2, powershell\?/);
    assert.equal(openTerminals.length, 2);
    await dispatch('no');
    assert.match(spoken.at(-1), /stays open/);
    assert.equal(openTerminals.length, 2);
    await dispatch('kill the powershell terminal');
    await dispatch('yes');
    assert.match(spoken.at(-1), /Killed terminal 2, powershell/);
    assert.equal(openTerminals.length, 1);
    assert.equal(calls.terminalsDisposed.at(-1), 'powershell');
    // Two terminals with one name: never guess which one dies.
    vscodeStub.window.createTerminal('bash');
    vscodeStub.window.createTerminal('bash');
    await dispatch('kill terminal bash');
    assert.match(spoken.at(-1), /More than one terminal matches/);
    assert.equal(openTerminals.length, 3);
    await dispatch('kill terminal 3');
    await dispatch('haan band karo');
    assert.equal(openTerminals.length, 2);
    await dispatch('kill terminal 2');
    await dispatch('yes');
    assert.equal(openTerminals.length, 1);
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
      Array.from({ length: 12 }, (_, i) => `output line ${i + 1}`).join('\n') + '\n',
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

  await check('read test results parses pytest output from the terminal', async () => {
    const reader = new TerminalReader(() => {});
    reader.feedForTest(
      [
        'test_auth.py .F.                                                           [100%]',
        '',
        '_________________________ test_rejects_bad_password _________________________',
        '',
        'E       AssertionError: assert False',
        '',
        'test_auth.py:12: AssertionError',
        'FAILED test_auth.py::test_rejects_bad_password - AssertionError: assert False',
        '========================= 1 failed, 2 passed in 0.42s =========================',
        '',
      ].join('\n'),
    );
    await dispatch('which tests failed', { terminalReader: reader });
    assert.match(spoken.at(-1), /1 failed, 2 passed, 3 total/);
    assert.match(spoken.at(-1), /test_rejects_bad_password/);
    assert.match(spoken.at(-1), /test_auth\.py line 12/);
    assert.match(spoken.at(-1), /AssertionError: assert False/);
  });

  await check('read test results parses go test output from the terminal', async () => {
    const reader = new TerminalReader(() => {});
    reader.feedForTest(
      [
        '--- PASS: TestAcceptsGoodPassword (0.00s)',
        '--- FAIL: TestRejectsBadPassword (0.00s)',
        '    auth_test.go:12: expected false, got true',
        '--- SKIP: TestSlow (0.00s)',
        'FAIL',
        'FAIL\texample.com/auth\t0.123s',
        '',
      ].join('\n'),
    );
    await dispatch('which tests failed', { terminalReader: reader });
    assert.match(spoken.at(-1), /1 failed, 1 passed, 1 skipped, 3 total/);
    assert.match(spoken.at(-1), /TestRejectsBadPassword/);
    assert.match(spoken.at(-1), /auth_test\.go line 12/);
    assert.match(spoken.at(-1), /expected false, got true/);
  });

  await check('read test results parses cargo test output from the terminal', async () => {
    const reader = new TerminalReader(() => {});
    reader.feedForTest(
      [
        'running 3 tests',
        'test auth::accepts_good_password ... ok',
        'test auth::rejects_bad_password ... FAILED',
        'test auth::slow_test ... ignored',
        '',
        '---- auth::rejects_bad_password stdout ----',
        "thread 'auth::rejects_bad_password' panicked at src/auth.rs:12:5:",
        'assertion `left == right` failed',
        '',
        'test result: FAILED. 1 passed; 1 failed; 1 ignored; 0 measured; 0 filtered out; finished in 0.01s',
        '',
      ].join('\n'),
    );
    await dispatch('which tests failed', { terminalReader: reader });
    assert.match(spoken.at(-1), /1 failed, 1 passed, 1 skipped, 3 total/);
    assert.match(spoken.at(-1), /auth::rejects_bad_password/);
    assert.match(spoken.at(-1), /auth\.rs line 12/);
    assert.match(spoken.at(-1), /assertion `left == right` failed/);
  });

  await check('read test results with nothing captured says so', async () => {
    const reader = new TerminalReader(() => {});
    await dispatch('which tests failed', { terminalReader: reader });
    assert.match(spoken.at(-1), /No terminal output captured yet/);
  });

  await check('read test results watermark: output arriving during speech stays unread', async () => {
    const reader = new TerminalReader(() => {});
    reader.feedForTest('Tests:       1 failed, 1 passed, 2 total\n');
    const heard = [];
    await commands.readTestResults(async (text) => {
      heard.push(text);
      // A new run finishes while the summary is being spoken.
      reader.feedForTest('Tests:       0 failed, 3 passed, 3 total\n');
    }, reader);
    assert.match(heard.at(-1), /1 failed, 1 passed, 2 total/);
    await dispatch('which tests failed', { terminalReader: reader });
    assert.match(spoken.at(-1), /0 failed, 3 passed, 3 total/);
    assert.doesNotMatch(spoken.at(-1), /1 failed/);
  });

  // --- Test runner by voice ------------------------------------------------
  // Scoped runs against the fake workspace: a known runner (jest in
  // package.json) runs at once; an unknown runner is only proposed
  // and waits for a spoken yes; rerun/history read the captured
  // terminal output and the persisted workspaceState history.
  const testRunnerHandlers = require(path.join(OUT, 'testRunnerHandlers.js'));
  const freshTestStore = () => {
    const state = new Map();
    return {
      state,
      get: (key) => state.get(key),
      update: async (key, value) => { state.set(key, value); },
    };
  };
  const setFakePackageJson = (pkg) => {
    FAKE_FILES['/workspace/package.json'] = [JSON.stringify(pkg)];
  };
  const restoreFakePackageJson = () => {
    FAKE_FILES['/workspace/package.json'] = ['{ "name": "demo" }'];
  };

  await check('test runner: known runner runs a file and one named test', async () => {
    testRunnerHandlers.resetTestRunnerStateForTests();
    setFakePackageJson({
      scripts: { test: 'jest' },
      devDependencies: { jest: '^29.0.0' },
    });
    const store = freshTestStore();
    // "auth" prefers the test file over the source file.
    await dispatch('run tests in auth', { testHistoryStore: store });
    assert.equal(
      calls.terminalSendText.at(-1),
      "npx --no-install jest './src/auth.test.js'",
    );
    assert.match(spoken.at(-1), /Running tests in src\/auth\.test\.js/);
    await dispatch('open file auth.test.js');
    await dispatch('run the test named rejects a bad password', {
      testHistoryStore: store,
    });
    assert.equal(
      calls.terminalSendText.at(-1),
      "npx --no-install jest './src/auth.test.js' -t 'rejects a bad password'",
    );
    // Hindi forms run the same scoped commands.
    await dispatch('is file mein test chalao', { testHistoryStore: store });
    assert.equal(
      calls.terminalSendText.at(-1),
      "npx --no-install jest './src/auth.test.js'",
    );
    await dispatch('login naam ka test chalao', { testHistoryStore: store });
    assert.match(calls.terminalSendText.at(-1), /-t 'login'/);
    // Every started run is in the persisted history, awaiting a summary.
    const history = store.state.get('blindCoders.testHistory');
    assert.equal(history.length, 4);
    assert.equal(history[0].label, 'tests in src/auth.test.js');
    restoreFakePackageJson();
  });

  await check('test runner: unknown runner asks first, Hindi yes runs it', async () => {
    testRunnerHandlers.resetTestRunnerStateForTests();
    setFakePackageJson({ scripts: { test: 'npm run test:unit && npm run test:e2e' } });
    const store = freshTestStore();
    await dispatch('open file auth.test.js');
    const sentBefore = calls.terminalSendText.length;
    await dispatch('run tests in this file', { testHistoryStore: store });
    assert.equal(calls.terminalSendText.length, sentBefore);
    assert.match(spoken.at(-1), /could not tell which test runner/);
    assert.match(spoken.at(-1), /npm test -- '\.\/src\/auth\.test\.js'/);
    assert.match(spoken.at(-1), /Say yes to run it, or no to cancel/);
    await dispatch('no', { testHistoryStore: store });
    assert.equal(calls.terminalSendText.length, sentBefore);
    assert.match(spoken.at(-1), /Cancelled/);
    await dispatch('run tests in this file', { testHistoryStore: store });
    await dispatch('haan', { testHistoryStore: store });
    assert.equal(
      calls.terminalSendText.at(-1),
      "npm test -- './src/auth.test.js'",
    );
    assert.match(spoken.at(-1), /Running tests in src\/auth\.test\.js/);
    restoreFakePackageJson();
  });

  await check('test runner: rerun failed and summary history agree', async () => {
    testRunnerHandlers.resetTestRunnerStateForTests();
    setFakePackageJson({
      scripts: { test: 'jest' },
      devDependencies: { jest: '^29.0.0' },
    });
    const store = freshTestStore();
    const reader = new TerminalReader(() => {});
    reader.feedForTest(
      [
        'FAIL src/auth.test.js',
        '  ● auth › rejects a bad password',
        '    Expected: false',
        '  ✕ rejects a bad password (5 ms)',
        '  ✓ accepts a good password',
        'Tests:       1 failed, 1 passed, 2 total',
        '',
      ].join('\n'),
    );
    const deps = { terminalReader: reader, testHistoryStore: store };
    await dispatch('which tests failed', deps);
    assert.match(spoken.at(-1), /1 failed, 1 passed, 2 total/);
    await dispatch('test summary history', deps);
    assert.match(spoken.at(-1), /Test summary history, 1 run remembered/);
    assert.match(spoken.at(-1), /1 failed, 1 passed, 2 total/);
    assert.match(spoken.at(-1), /rejects a bad password/);
    // Asking again about the same output records nothing new.
    await dispatch('test summary history', deps);
    assert.match(spoken.at(-1), /1 run remembered/);
    await dispatch('rerun the failed tests', deps);
    assert.match(
      calls.terminalSendText.at(-1),
      /^npx --no-install jest -t '.*rejects a bad password'$/,
    );
    assert.match(spoken.at(-1), /Running the 1 failed test/);
    // The rerun is a second history entry once its summary is read.
    await dispatch('टेस्ट इतिहास बताओ', deps);
    assert.match(spoken.at(-1), /2 runs remembered/);
    restoreFakePackageJson();
  });

  await check('test runner: missing and ambiguous files run nothing', async () => {
    testRunnerHandlers.resetTestRunnerStateForTests();
    setFakePackageJson({ scripts: { test: 'jest' } });
    const store = freshTestStore();
    const sentBefore = calls.terminalSendText.length;
    await dispatch('run tests in zzznope', { testHistoryStore: store });
    assert.equal(calls.terminalSendText.length, sentBefore);
    assert.match(spoken.at(-1), /could not find a test file/);
    FAKE_FILES['/workspace/src/index.test.js'] = ['// src index tests'];
    FAKE_FILES['/workspace/lib/index.test.js'] = ['// lib index tests'];
    await dispatch('run tests in index', { testHistoryStore: store });
    assert.equal(calls.terminalSendText.length, sentBefore);
    assert.match(spoken.at(-1), /More than one file matches "index"/);
    delete FAKE_FILES['/workspace/src/index.test.js'];
    delete FAKE_FILES['/workspace/lib/index.test.js'];
    // Rerun with no failures anywhere explains instead of guessing.
    const reader = new TerminalReader(() => {});
    await dispatch('rerun the failed tests', {
      terminalReader: reader,
      testHistoryStore: freshTestStore(),
    });
    assert.equal(calls.terminalSendText.length, sentBefore);
    assert.match(spoken.at(-1), /no failed tests to rerun/);
    restoreFakePackageJson();
  });

  // --- Spoken TDD loop -----------------------------------------------------
  // The loop is turn-based (a test run is async): "test this function"
  // generates + starts the run, "fix this failure" reads the failure
  // and proposes a fix, two yeses apply it and re-run, and the next
  // "fix this failure" is the verdict on that fix.
  const MATH_FAIL = (expected, received) => [
    'FAIL src/math.test.js',
    '  ● math › add returns the expected result',
    `    Expected: ${expected}`,
    `    Received: ${received}`,
    '    at Object.<anonymous> (src/math.test.js:7:3)',
    '  ✕ add returns the expected result (4 ms)',
    '  ✓ add handles empty input',
    'Tests:       1 failed, 1 passed, 2 total',
    '',
  ].join('\n');
  const MATH_PASS = [
    'PASS src/math.test.js',
    '  ✓ add returns the expected result',
    '  ✓ add handles empty input',
    'Tests:       0 failed, 2 passed, 2 total',
    '',
  ].join('\n');

  await check('TDD loop: test this function, propose fix, two yeses, passing re-run', async () => {
    delete FAKE_FILES['/workspace/src/math.test.js'];
    const reader = new TerminalReader(() => {});
    await dispatch('open file math');
    currentEditor.selection = new Selection(new Position(1, 0), new Position(1, 0));
    await dispatch('test this function', { terminalReader: reader });
    assert.equal(calls.showTextDocument.at(-1).fileName, '/workspace/src/math.test.js');
    assert.match(spoken.at(-1), /Tests started/);
    assert.equal(calls.executeTask.at(-1).name, 'test');

    reader.feedForTest(MATH_FAIL(0, 2));
    await dispatch('fix this failure', { terminalReader: reader });
    assert.match(spoken.at(-2), /1 failed, 1 passed, 2 total/);
    assert.match(spoken.at(-2), /add returns the expected result/);
    assert.match(spoken.at(-1), /expects 0 but the function returned 2/);
    assert.match(spoken.at(-1), /Say yes if that sounds right/);

    await dispatch('yes', { terminalReader: reader });
    assert.match(spoken.at(-1), /Say yes again/);
    const editsBefore = calls.applyEdit.length;
    await dispatch('yes', { terminalReader: reader });
    assert.equal(calls.applyEdit.length, editsBefore + 1);
    assert.match(spoken.at(-1), /Fix applied. Running the tests again/);
    assert.equal(calls.executeTask.at(-1).name, 'test');
    assert.match(
      currentEditor.document._lines.join('\n'),
      /assert\.equal\(add\(1, 1\), 2\);/,
    );

    reader.feedForTest(MATH_PASS);
    await dispatch('fix this failure', { terminalReader: reader });
    assert.match(spoken.at(-2), /All tests passed/);
    assert.match(spoken.at(-1), /All tests pass now. The fix worked./);
  });

  await check('TDD loop: a fix is not applied on one yes, and no cancels it', async () => {
    delete FAKE_FILES['/workspace/src/math.test.js'];
    const reader = new TerminalReader(() => {});
    await dispatch('open file math');
    currentEditor.selection = new Selection(new Position(1, 0), new Position(1, 0));
    await dispatch('test this function', { terminalReader: reader });
    reader.feedForTest(MATH_FAIL(0, 2));
    await dispatch('fix this failure', { terminalReader: reader });
    assert.match(spoken.at(-1), /Say yes if that sounds right/);
    const editsBefore = calls.applyEdit.length;
    await dispatch('yes', { terminalReader: reader });
    assert.match(spoken.at(-1), /Say yes again/);
    assert.equal(calls.applyEdit.length, editsBefore);
    await dispatch('no', { terminalReader: reader });
    assert.match(spoken.at(-1), /Cancelled. Nothing was changed/);
    assert.equal(calls.applyEdit.length, editsBefore);
    assert.match(
      currentEditor.document._lines.join('\n'),
      /assert\.equal\(add\(1, 1\), 0\);/,
    );
  });

  await check('TDD loop: stops after two failed fixes and says the count', async () => {
    // The previous check left math.test.js with the 0 placeholder.
    const reader = new TerminalReader(() => {});
    await dispatch('run the tests and fix what fails', { terminalReader: reader });
    assert.match(spoken.at(-1), /Tests started/);

    reader.feedForTest(MATH_FAIL(0, 2));
    await dispatch('fix this failure', { terminalReader: reader });
    await dispatch('yes', { terminalReader: reader });
    await dispatch('yes', { terminalReader: reader });
    assert.match(spoken.at(-1), /Fix applied. Running the tests again/);

    // First fix did not hold: the runner still fails, with a new value.
    reader.feedForTest(MATH_FAIL(2, 3));
    await dispatch('fix this failure', { terminalReader: reader });
    assert.match(spoken.at(-2), /That fix did not work — 1 of 2 failed fixes/);
    assert.match(spoken.at(-1), /expects 2 but the function returned 3/);
    await dispatch('yes', { terminalReader: reader });
    await dispatch('yes', { terminalReader: reader });
    assert.match(spoken.at(-1), /Fix applied. Running the tests again/);
    assert.match(
      currentEditor.document._lines.join('\n'),
      /assert\.equal\(add\(1, 1\), 3\);/,
    );

    // Second fix also failed: the loop stops instead of looping forever.
    reader.feedForTest(MATH_FAIL(3, 4));
    await dispatch('fix this failure', { terminalReader: reader });
    assert.match(spoken.at(-2), /1 failed, 1 passed, 2 total/);
    assert.match(spoken.at(-1), /Stopped: I tried 2 fixes and the tests still fail/);
  });

  await check('TDD loop: passing tests have nothing to fix, yes with nothing pending says so', async () => {
    const reader = new TerminalReader(() => {});
    await dispatch('run the tests and fix what fails', { terminalReader: reader });
    reader.feedForTest(MATH_PASS);
    await dispatch('fix this failure', { terminalReader: reader });
    assert.match(spoken.at(-1), /All tests pass — nothing to fix/);
    await dispatch('yes apply it', { terminalReader: reader });
    assert.match(spoken.at(-1), /There is no fix waiting for confirmation/);
  });

  await check('TDD loop: an undefined name gets an explanation, not an edit', async () => {
    const reader = new TerminalReader(() => {});
    await dispatch('run the tests and fix what fails', { terminalReader: reader });
    reader.feedForTest(
      [
        'FAIL src/math.test.js',
        '  ● math › uses the helper',
        '    ReferenceError: helper is not defined',
        '    at Object.<anonymous> (src/math.test.js:4:3)',
        '  ✕ uses the helper (3 ms)',
        'Tests:       1 failed, 1 passed, 2 total',
        '',
      ].join('\n'),
    );
    const editsBefore = calls.applyEdit.length;
    await dispatch('fix this failure', { terminalReader: reader });
    assert.match(spoken.at(-1), /helper is not defined/);
    assert.match(spoken.at(-1), /no safe automatic fix/);
    await dispatch('yes apply it', { terminalReader: reader });
    assert.match(spoken.at(-1), /There is no fix waiting for confirmation/);
    assert.equal(calls.applyEdit.length, editsBefore);
  });

  await check('TDD loop: Muse suggests a fix when the template cannot', async () => {
    const reader = new TerminalReader(() => {});
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), 'https://api.meta.ai/v1/responses');
      const body = JSON.parse(init.body);
      assert.match(body.instructions, /suggest a fix/);
      assert.match(body.input, /ReferenceError: helper is not defined/);
      return new Response(JSON.stringify({
        output_text: 'Declare helper before using it.',
      }));
    };
    try {
      await dispatch('run the tests and fix what fails', { terminalReader: reader });
      reader.feedForTest(
        [
          'FAIL src/math.test.js',
          '  ● math › uses the helper',
          '    ReferenceError: helper is not defined',
          '    at Object.<anonymous> (src/math.test.js:4:3)',
          '  ✕ uses the helper (3 ms)',
          'Tests:       1 failed, 1 passed, 2 total',
          '',
        ].join('\n'),
      );
      await dispatch('fix this failure', {
        terminalReader: reader,
        museSecrets: { get: async (name) => (name === 'blindCoders.museApiKey' ? 'fake-muse-key' : undefined) },
      });
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.match(spoken.at(-1), /Declare helper before using it/);
  });

  // --- Web preview reader: a local HTTP server stands in for the user's
  // local preview (e.g. http://localhost:3000). No network, no browser.
  const previewPage = `<!doctype html><html><head><title>Demo App</title></head><body>
<header><nav><a href="/home">Home</a><a href="/docs">Docs</a></nav></header>
<main><h1>Welcome</h1><h2>Getting started</h2><h2>Features</h2>
<h3>Voice control</h3><h3>Shortcuts</h3>
<p>Text with a <a href="/more">learn more</a> link.</p>
<button>Save</button><button aria-label="Close dialog">×</button>
<input type="submit" value="Send">
<img src="/logo.png" alt="Logo"><img src="/hero.jpg" alt="">
<img src="/banner.jpg"><img src="/photo.png"></main>
<footer><a href="/privacy">Privacy</a></footer></body></html>`;
  const previewServer = http.createServer((req, res) => {
    if (req.url === '/page') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(previewPage);
    } else if (req.url === '/json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"ok":true}');
    } else {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end('<h1>Not found</h1>');
    }
  });
  await new Promise((resolve) => previewServer.listen(0, '127.0.0.1', resolve));
  const previewBase = `http://127.0.0.1:${previewServer.address().port}`;

  await check('read this page speaks the accessibility summary', async () => {
    await dispatch(`read this page ${previewBase}/page`);
    assert.match(spoken.at(-1), /Page: Demo App\./);
    assert.match(spoken.at(-1), /5 headings, 3 buttons, 4 links, 4 images, 2 images missing alt text\./);
    assert.match(spoken.at(-1), /Landmarks: header, navigation, main, footer\./);
  });

  await check('preview navigation reads headings, buttons, links, missing alt', async () => {
    await dispatch(`preview ${previewBase}/page`);
    await dispatch('read the headings');
    assert.match(spoken.at(-1), /Headings: 1\. level 1: Welcome/);
    assert.match(spoken.at(-1), /level 3: Shortcuts\./);
    await dispatch('what buttons are there');
    assert.equal(spoken.at(-1), 'Buttons: 1. Save, 2. Close dialog, 3. Send.');
    await dispatch('read the links');
    assert.match(spoken.at(-1), /Links: 1\. Home, 2\. Docs, 3\. learn more, 4\. Privacy\./);
    await dispatch('which images are missing alt text');
    assert.equal(spoken.at(-1), '2 images missing alt text: 1. banner.jpg, 2. photo.png.');
  });

  await check('read this page reports fetch failures aloud', async () => {
    await dispatch(`read this page ${previewBase}/json`);
    assert.match(spoken.at(-1), /didn't return a web page/);
    await dispatch(`read this page ${previewBase}/missing`);
    assert.match(spoken.at(-1), /returned error 404/);
    const closed = http.createServer(() => {});
    await new Promise((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const deadPort = closed.address().port;
    await new Promise((resolve) => closed.close(resolve));
    await dispatch(`read this page http://127.0.0.1:${deadPort}/page`);
    assert.match(spoken.at(-1), /couldn't reach/);
  });

  await check('page navigation with no page read yet says so', async () => {
    previewReader.clearLastPage();
    await dispatch('read the headings');
    assert.match(spoken.at(-1), /No page read yet/);
    await dispatch('which images are missing alt text');
    assert.match(spoken.at(-1), /No page read yet/);
  });
  previewServer.close();

  await check('terminal auto-announce speaks a one-line summary on command end', async () => {
    const announced = [];
    const priorities = [];
    const reader = new TerminalReader((text, priority) => {
      announced.push(text);
      priorities.push(priority);
    });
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
    assert.equal(priorities.at(-1), 'normal', 'success queues normally');
    await runCommand('npm run build', 'error: missing script\n', 1);
    assert.equal(priorities.at(-1), 'error', 'failure preempts readback');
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

  await check('stop speaking hook fires; silence confirms, words only when idle', async () => {
    stopSpeakingCalls.length = 0;
    stopSpeakingCancelled = 2; // a readback + a queued reply were cut off
    await dispatch('stop speaking');
    assert.equal(stopSpeakingCalls.length, 1);
    assert.deepEqual(spoken, [], 'no spoken confirmation after stop speaking');
    stopSpeakingCancelled = 0; // nothing was speaking
    await dispatch('be quiet');
    assert.equal(stopSpeakingCalls.length, 2);
    assert.match(spoken.at(-1), /Nothing is speaking/);
    stopSpeakingCancelled = 1;
    await dispatch('चुप करो');
    assert.equal(stopSpeakingCalls.length, 3);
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

  await check('legacy Gradium setting migrates to SecretStorage and is cleared', async () => {
    const entries = new Map();
    const fakeSecrets = {
      get: async (k) => entries.get(k),
      store: async (k, v) => { entries.set(k, v); },
      delete: async (k) => { entries.delete(k); },
    };
    configStore['blindCoders.apiKey'] = 'e2e-legacy-gradium-key';
    try {
      const voice = new GradiumVoice(fakeSecrets);
      assert.equal(voice.hasKey(), false, 'no key before migration runs');
      const migration = await voice.initialize();
      assert.equal(migration.status, 'migrated');
      assert.ok(!JSON.stringify(migration).includes('e2e-legacy-gradium-key'));
      assert.equal(
        entries.get(gradiumKey.GRADIUM_API_KEY_SECRET),
        'e2e-legacy-gradium-key',
      );
      assert.equal(
        configStore['blindCoders.apiKey'],
        undefined,
        'plain setting cleared after migration',
      );
      assert.equal(voice.hasKey(), true);
      assert.ok(
        !voice.redact('oops e2e-legacy-gradium-key leaked').includes(
          'e2e-legacy-gradium-key',
        ),
        'log redaction hides the migrated key',
      );
      // Clear command path: delete + refresh drops the cached key.
      assert.equal(await gradiumKey.clearGradiumKey(fakeSecrets), true);
      await voice.refreshKey();
      assert.equal(voice.hasKey(), false);
    } finally {
      delete configStore['blindCoders.apiKey'];
    }
  });

  await check('stored Gradium key wins over a leftover plain setting', async () => {
    const entries = new Map([
      [gradiumKey.GRADIUM_API_KEY_SECRET, 'e2e-stored-gradium-key'],
    ]);
    const fakeSecrets = {
      get: async (k) => entries.get(k),
      store: async (k, v) => { entries.set(k, v); },
      delete: async (k) => { entries.delete(k); },
    };
    configStore['blindCoders.apiKey'] = 'e2e-legacy-gradium-key';
    try {
      const voice = new GradiumVoice(fakeSecrets);
      const migration = await voice.initialize();
      assert.equal(migration.status, 'already-stored');
      assert.equal(
        entries.get(gradiumKey.GRADIUM_API_KEY_SECRET),
        'e2e-stored-gradium-key',
        'plain copy never overwrites the stored key',
      );
      assert.equal(configStore['blindCoders.apiKey'], undefined);
      assert.equal(voice.hasKey(), true);
    } finally {
      delete configStore['blindCoders.apiKey'];
    }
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

  await check('voice debugging expanded: line breakpoints, toggle, enable/disable, remove all', async () => {
    debugBreakpoints.length = 0;
    await dispatch('set breakpoint on line 12');
    assert.equal(debugBreakpoints.length, 1);
    assert.equal(debugBreakpoints[0].location.range.start.line, 11);
    assert.match(spoken.at(-1), /Breakpoint set on line 12/);
    await dispatch('set breakpoint on line 9999');
    assert.equal(debugBreakpoints.length, 1);
    assert.match(spoken.at(-1), /does not exist/);
    await dispatch('लाइन 3 पर ब्रेकपॉइंट लगाओ');
    assert.equal(debugBreakpoints.length, 2);
    currentEditor.selection = new Selection(new Position(11, 0), new Position(11, 0));
    await dispatch('disable breakpoint');
    assert.equal(debugBreakpoints.find((bp) => bp.location.range.start.line === 11).enabled, false);
    assert.match(spoken.at(-1), /disabled/);
    await dispatch('enable breakpoint');
    assert.equal(debugBreakpoints.find((bp) => bp.location.range.start.line === 11).enabled, true);
    await dispatch('toggle breakpoint');
    assert.equal(debugBreakpoints.length, 1);
    await dispatch('toggle breakpoint');
    assert.equal(debugBreakpoints.length, 2);
    await dispatch('remove breakpoint on line 3');
    assert.equal(debugBreakpoints.length, 1);
    // Remove-all needs the phrase twice; the first only warns.
    await dispatch('remove all breakpoints');
    assert.equal(debugBreakpoints.length, 1);
    assert.match(spoken.at(-1), /again within 30 seconds/);
    await dispatch('सारे ब्रेकपॉइंट हटाओ');
    assert.equal(debugBreakpoints.length, 0);
    assert.match(spoken.at(-1), /Removed all 1 breakpoint/);
  });

  await check('voice debugging expanded: pause, restart, call stack, variables, watch', async () => {
    await dispatch('call stack');
    assert.match(spoken.at(-1), /Not debugging/);
    await dispatch('watch count');
    assert.match(spoken.at(-1), /Watching count/);
    await dispatch('watch count');
    assert.match(spoken.at(-1), /already on your watch list/);
    await dispatch('watch boom');
    await dispatch('read my watch list');
    assert.match(spoken.at(-1), /1\. count/);
    assert.match(spoken.at(-1), /Not debugging, so there are no values/);
    await dispatch('start debugging');
    await dispatch('pause debugging');
    assert.ok(calls.executeCommand.includes('workbench.action.debug.pause'));
    assert.match(spoken.at(-1), /Paused/);
    await dispatch('कॉल स्टैक दिखाओ');
    assert.match(spoken.at(-1), /Call stack, 2 frames/);
    assert.match(spoken.at(-1), /1\. login in auth\.js line 42/);
    await dispatch('list variables');
    assert.match(spoken.at(-1), /Locals, 2 variables/);
    assert.match(spoken.at(-1), /count is 42/);
    await dispatch('वॉच लिस्ट दिखाओ');
    assert.match(spoken.at(-1), /1\. count is 42/);
    assert.match(spoken.at(-1), /2\. boom: could not be read/);
    await dispatch('remove watch 2');
    assert.match(spoken.at(-1), /Stopped watching boom/);
    await dispatch('restart debugging');
    assert.ok(calls.executeCommand.includes('workbench.action.debug.restart'));
    assert.match(spoken.at(-1), /restarted/);
    await dispatch('clear watch list');
    assert.match(spoken.at(-1), /Cleared 1 watch expression/);
    await dispatch('stop debugging');
  });

  await check('git by voice: status, branch, checkout, commit, push', async () => {
    fakeGitRepo.state.HEAD.name = 'main';
    await dispatch('what changed');
    assert.match(spoken.at(-1), /On branch main/);
    assert.match(spoken.at(-1), /2 changed files/);
    assert.match(spoken.at(-1), /src\/auth\.js/);
    // Detailed status and branch list fall back to the git API when
    // the CLI cannot run in the (fake) workspace folder.
    await dispatch('detailed git status');
    assert.match(spoken.at(-1), /On branch main/);
    assert.match(spoken.at(-1), /Unstaged: 2 files/);
    assert.match(spoken.at(-1), /src\/auth\.js/);
    await dispatch('list branches');
    assert.match(spoken.at(-1), /2 local branches, you are on main/);
    assert.match(spoken.at(-1), /feature-x/);
    // Diff/commits/stash need the CLI: they fail gracefully, spoken.
    await dispatch('diff summary');
    assert.match(spoken.at(-1), /Git/);
    await dispatch('last commits');
    assert.match(spoken.at(-1), /Git|No commits/);
    await dispatch('list stashes');
    assert.match(spoken.at(-1), /Git|No stashes/);
    await dispatch('what branch am i on');
    assert.match(spoken.at(-1), /You are on branch main/);
    // Dirty tree: the switch waits for a spoken yes, nothing moves yet.
    await dispatch('switch to branch feature-x');
    assert.equal(fakeGitRepo.state.HEAD.name, 'main');
    assert.match(spoken.at(-1), /2 uncommitted changed files/);
    assert.match(spoken.at(-1), /Nothing switched yet/);
    await dispatch('no, stay here');
    assert.equal(fakeGitRepo.state.HEAD.name, 'main');
    assert.match(spoken.at(-1), /Staying on branch main/);
    await dispatch('switch to branch feature-x');
    assert.equal(fakeGitRepo.state.HEAD.name, 'main');
    await dispatch('yes switch');
    assert.equal(fakeGitRepo.state.HEAD.name, 'feature-x');
    assert.match(spoken.at(-1), /Switched to branch feature-x/);
    await dispatch('checkout branch nope');
    assert.match(spoken.at(-1), /No branch named nope/);
    assert.equal(fakeGitRepo.state.HEAD.name, 'feature-x');
    await dispatch('switch to branch main');
    assert.equal(fakeGitRepo.state.HEAD.name, 'feature-x');
    await dispatch('yes');
    assert.equal(fakeGitRepo.state.HEAD.name, 'main');
    assert.match(spoken.at(-1), /Switched to branch main/);
    await dispatch('commit this with message fix login bug');
    assert.deepEqual(calls.git.add.at(-1), ['src/auth.js', 'src/index.ts']);
    assert.equal(calls.git.commit.at(-1), 'fix login bug');
    assert.match(spoken.at(-1), /Committed: fix login bug/);
    await dispatch('push');
    assert.equal(calls.git.push, 1);
    assert.match(spoken.at(-1), /Pushed/);
  });

  await check('rename by voice previews, then renames on yes', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(0, 10), new Position(0, 10));
    await dispatch('rename this to sign in');
    // Preview only: places read back, nothing renamed yet.
    assert.equal(currentEditor.document._lines[0], 'function login(user) {');
    assert.match(spoken.at(-1), /Rename login to signIn: 1 place in 1 file: src\/auth\.js line 1/);
    assert.match(spoken.at(-1), /Nothing is renamed yet/);
    await dispatch('yes');
    assert.equal(currentEditor.document._lines[0], 'function signIn(user) {');
    assert.match(spoken.at(-1), /Renamed login to signIn/);
    // Cancel leaves the name alone.
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(0, 10), new Position(0, 10));
    await dispatch('rename this to sign in');
    await dispatch('no');
    assert.equal(currentEditor.document._lines[0], 'function login(user) {');
    assert.match(spoken.at(-1), /Rename cancelled/);
    // A preview made stale by an edit applies nothing.
    await dispatch('rename this to sign in');
    currentEditor.document._lines[7] = '// login again';
    await dispatch('confirm rename');
    assert.equal(currentEditor.document._lines[0], 'function login(user) {');
    assert.match(spoken.at(-1), /changed since that preview, so nothing was renamed/);
    // Hindi rename previews and confirms the same way.
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(0, 10), new Position(0, 10));
    await dispatch('इसका नाम signin रखो');
    assert.match(spoken.at(-1), /Rename login to signin/);
    assert.equal(currentEditor.document._lines[0], 'function login(user) {');
    await dispatch('हाँ');
    assert.equal(currentEditor.document._lines[0], 'function signin(user) {');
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

  await check('format document and selection by voice, honestly', async () => {
    await dispatch('open file auth');
    currentEditor.document._lines[1] = '  const token = authenticate(user);   ';
    currentEditor.document._lines[2] = '  if (!token) {  ';
    await dispatch('format document');
    assert.equal(currentEditor.document._lines[1], '  const token = authenticate(user);');
    assert.equal(currentEditor.document._lines[2], '  if (!token) {');
    assert.match(spoken.at(-1), /Formatted auth\.js: 2 changes/);
    // Already formatted is said, not claimed as a fresh format.
    await dispatch('format this file');
    assert.match(spoken.at(-1), /already formatted/);
    // Selection format touches only the selection.
    currentEditor.document._lines[1] = '  const token = authenticate(user);   ';
    currentEditor.document._lines[2] = '  if (!token) {  ';
    currentEditor.selection = new Selection(new Position(1, 0), new Position(1, 10));
    await dispatch('format selection');
    assert.equal(currentEditor.document._lines[1], '  const token = authenticate(user);');
    assert.equal(currentEditor.document._lines[2], '  if (!token) {  ');
    assert.match(spoken.at(-1), /Formatted the selection: 1 change/);
    // Empty selection asks instead of formatting the file.
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('format selection');
    assert.match(spoken.at(-1), /Nothing is selected/);
    // Hindi format works too.
    await dispatch('फाइल फॉर्मेट करो');
    assert.equal(currentEditor.document._lines[2], '  if (!token) {');
    assert.match(spoken.at(-1), /Formatted auth\.js/);
  });

  await check('organize imports by voice sorts and reports', async () => {
    await dispatch('open file auth');
    currentEditor.document._lines = [
      'import { b } from "./b";',
      'import { a } from "./a";',
      'const x = 1;',
    ];
    currentEditor.document.lineCount = 3;
    await dispatch('organize imports');
    assert.deepEqual(currentEditor.document._lines.slice(0, 2), [
      'import { a } from "./a";',
      'import { b } from "./b";',
    ]);
    assert.match(spoken.at(-1), /Organized imports in auth\.js/);
    // Already organized is said plainly.
    await dispatch('import theek karo');
    assert.match(spoken.at(-1), /already organized/);
  });

  await check('quick fixes: list, choose, preview, confirm or cancel', async () => {
    await dispatch('open file auth');
    // Cursor on the line-5 diagnostic.
    currentEditor.selection = new Selection(new Position(4, 3), new Position(4, 3));
    await dispatch('list quick fixes');
    assert.match(spoken.at(-1), /2 quick fixes for the problem on line 5/);
    assert.match(spoken.at(-1), /1: Add missing import\. 2: Add missing semicolon/);
    // The refactor action is never offered as a quick fix.
    assert.doesNotMatch(spoken.at(-1), /Extract to function/);
    // Choosing previews only; nothing is applied until yes.
    await dispatch('apply quick fix 1');
    assert.match(spoken.at(-1), /Quick fix: Add missing import/);
    assert.match(spoken.at(-1), /Nothing is applied yet/);
    assert.equal(currentEditor.document._lines[0], 'function login(user) {');
    await dispatch('yes');
    assert.equal(
      currentEditor.document._lines[0],
      'import { authenticate } from "./auth";',
    );
    assert.match(spoken.at(-1), /Applied quick fix: Add missing import/);
    // Ambiguous title words are refused, then a bare number chooses.
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(4, 3), new Position(4, 3));
    await dispatch('क्विक फिक्स बताओ');
    assert.match(spoken.at(-1), /2 quick fixes/);
    await dispatch('apply quick fix add missing');
    assert.match(spoken.at(-1), /more than one quick fix/);
    assert.match(spoken.at(-1), /Nothing was applied/);
    await dispatch('two');
    assert.match(spoken.at(-1), /Quick fix: Add missing semicolon/);
    const before = currentEditor.document._lines[4];
    await dispatch('cancel quick fix');
    assert.equal(currentEditor.document._lines[4], before);
    assert.match(spoken.at(-1), /was not applied/);
    // Hindi choice and confirm.
    await dispatch('दूसरा क्विक फिक्स लगाओ');
    assert.match(spoken.at(-1), /Quick fix: Add missing semicolon/);
    await dispatch('हाँ फिक्स लगाओ');
    assert.ok(currentEditor.document._lines[4].endsWith(';;') || currentEditor.document._lines[4].endsWith(';'));
    assert.match(spoken.at(-1), /Applied quick fix: Add missing semicolon/);
  });

  await check('find all reads counts and locations, file and workspace', async () => {
    await dispatch('open file auth');
    // Walking before any search says so instead of jumping somewhere.
    await dispatch('next match');
    assert.match(spoken.at(-1), /No search yet/);
    await dispatch('find all login');
    assert.match(spoken.at(-1), /5 matches for login in 3 files/);
    assert.match(spoken.at(-1), /auth\.js \(1\)/);
    assert.match(spoken.at(-1), /Say next match/);
    await dispatch('find all token in this file');
    assert.match(spoken.at(-1), /4 matches for token in this file: line 2, line 3, line 4, line 6/);
    assert.match(spoken.at(-1), /Match 1 of 4 for token/);
    assert.equal(currentEditor.selection.active.line, 1);
    assert.equal(currentEditor.selection.active.character, 8);
    // The match itself is selected, cursor at its start.
    assert.equal(currentEditor.selection.active.character, 8);
    assert.equal(currentEditor.selection.anchor.character, 13);
    await dispatch('find all zzz');
    assert.match(spoken.at(-1), /No matches for zzz in the workspace/);
    await dispatch('find all zzz in this file');
    assert.match(spoken.at(-1), /No matches for zzz in this file/);
  });

  await check('next/previous match walk the remembered search, count recounts', async () => {
    await dispatch('open file auth');
    await dispatch('find token in this file');
    assert.match(spoken.at(-1), /Match 1 of 4/);
    await dispatch('next match');
    assert.match(spoken.at(-1), /Match 2 of 4 for token, src\/auth\.js, line 3/);
    assert.equal(currentEditor.selection.active.line, 2);
    await dispatch('next match');
    assert.match(spoken.at(-1), /Match 3 of 4/);
    await dispatch('previous match');
    assert.match(spoken.at(-1), /Match 2 of 4/);
    await dispatch('last match');
    assert.match(spoken.at(-1), /Match 4 of 4/);
    // Past the end wraps, and the wrap is announced.
    await dispatch('next match');
    assert.match(spoken.at(-1), /Wrapped back to the first match\. Match 1 of 4/);
    await dispatch('first match');
    assert.match(spoken.at(-1), /Match 1 of 4/);
    await dispatch('how many matches');
    assert.match(spoken.at(-1), /^4 matches for token in this file\./);
    await dispatch('how many matches for login in the workspace');
    assert.match(spoken.at(-1), /^5 matches for login in the workspace in 3 files\./);
    // Workspace walking crosses files, opening the match's file.
    await dispatch('find all login');
    await dispatch('next match');
    assert.match(spoken.at(-1), /Match \d of 5 for login/);
    await dispatch('previous match');
    assert.match(spoken.at(-1), /Match \d of 5 for login/);
    // Hindi walking and counting use the same remembered search.
    await dispatch('open file auth');
    await dispatch('इस फ़ाइल में login ढूंढो');
    assert.match(spoken.at(-1), /1 match for login in this file/);
    await dispatch('कितने मैच हैं');
    assert.match(spoken.at(-1), /^1 match for login in this file\./);
  });

  await check('replace in file previews first and only applies on confirm', async () => {
    await dispatch('open file auth');
    await dispatch('replace token with authtoken');
    assert.match(spoken.at(-1), /Replace preview: 4 matches of token in this file, to become authtoken/);
    assert.match(spoken.at(-1), /const token = authenticate\(user\); becomes const authtoken = authenticate\(user\);/);
    assert.match(spoken.at(-1), /Nothing has changed yet\. Say confirm replace, or yes/);
    // Preview alone changed nothing.
    assert.equal(currentEditor.document._lines[1], '  const token = authenticate(user);');
    await dispatch('confirm replace');
    assert.match(spoken.at(-1), /Replaced 4 occurrences of token with authtoken/);
    assert.equal(currentEditor.document._lines[1], '  const authtoken = authenticate(user);');
    assert.equal(currentEditor.document._lines[5], '  return authtoken;');
    await dispatch('replace zzz with yyy');
    assert.match(spoken.at(-1), /nothing to replace/);
    // Cancel drops the preview; a later confirm has nothing to apply.
    await dispatch('replace authtoken with token');
    assert.match(spoken.at(-1), /Replace preview: 4 matches/);
    await dispatch('cancel replace');
    assert.match(spoken.at(-1), /Replace cancelled\. Nothing was changed\./);
    assert.equal(currentEditor.document._lines[1], '  const authtoken = authenticate(user);');
    await dispatch('confirm replace');
    assert.match(spoken.at(-1), /Nothing to confirm/);
    // A stale preview (code changed after it) applies nothing.
    await dispatch('replace authtoken with sessiontoken');
    assert.match(spoken.at(-1), /Replace preview: 4 matches/);
    const originalLine = currentEditor.document._lines[1];
    currentEditor.document._lines[1] = '  const changedtoken = authenticate(user);';
    await dispatch('confirm replace');
    assert.match(spoken.at(-1), /changed since that preview, so nothing was replaced/);
    assert.equal(currentEditor.document._lines[5], '  return authtoken;');
    currentEditor.document._lines[1] = originalLine;
    // Bare yes confirms a fresh preview (and restores token).
    await dispatch('replace authtoken with token');
    assert.match(spoken.at(-1), /Replace preview: 4 matches/);
    await dispatch('yes');
    assert.match(spoken.at(-1), /Replaced 4 occurrences of authtoken with token/);
    assert.equal(currentEditor.document._lines[1], '  const token = authenticate(user);');
    // Replacing text with itself is refused, not previewed.
    await dispatch('replace token with token');
    assert.match(spoken.at(-1), /would change nothing/);
  });

  await check('workspace replace asks first and only applies on confirm', async () => {
    await dispatch('open file auth');
    await dispatch('replace login with signin in workspace');
    assert.match(spoken.at(-1), /Replace preview: 5 matches of login in 3 files in the workspace, to become signin/);
    assert.match(spoken.at(-1), /becomes/);
    assert.match(spoken.at(-1), /Nothing has changed yet\. Say confirm replace, or yes/);
    // Nothing changed yet: the search was read-only.
    assert.equal(currentEditor.document._lines[0], 'function login(user) {');
    await dispatch('confirm replace');
    assert.match(spoken.at(-1), /Replaced 5 occurrences of login with signin across 3 files/);
    assert.equal(currentEditor.document._lines[0], 'function signin(user) {');
    assert.ok(FAKE_FILES['/workspace/src/index.ts'].join('\n').includes('signin'));
    // Confirming again, with nothing pending, says so.
    await dispatch('confirm replace');
    assert.match(spoken.at(-1), /Nothing to confirm/);
    // Cancel drops the pending replace without changing anything.
    await dispatch('replace signin with login in workspace');
    assert.match(spoken.at(-1), /Replace preview: 5 matches of signin/);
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

  await check('snippets list, if and try by voice, Hindi included', async () => {
    await dispatch('open file scratch.js');
    await dispatch('list snippets');
    assert.match(spoken.at(-1), /7 snippets for JavaScript/);
    assert.match(spoken.at(-1), /try catch/);
    assert.match(spoken.at(-1), /React component/);

    currentEditor.selection = new Selection(new Position(4, 0), new Position(4, 0));
    await dispatch('insert an if statement');
    assert.equal(currentEditor.document._lines[4], 'if () {\n  \n}');
    // Cursor sits in the empty condition, ready for dictation.
    assert.equal(currentEditor.selection.active.line, 4);
    assert.equal(currentEditor.selection.active.character, 4);
    assert.match(spoken.at(-1), /Inserted an if statement/);

    currentEditor.selection = new Selection(new Position(5, 0), new Position(5, 0));
    await dispatch('insert a try catch');
    assert.equal(
      currentEditor.document._lines[5],
      'try {\n  \n} catch (error) {\n  \n}',
    );
    assert.match(spoken.at(-1), /Inserted a try catch/);

    // Python: try except, no React in the list, Hindi inserts too.
    await dispatch('open file script.py');
    await dispatch('snippets ki suchi');
    assert.match(spoken.at(-1), /6 snippets for Python/);
    assert.match(spoken.at(-1), /try except/);
    assert.doesNotMatch(spoken.at(-1), /React/);

    currentEditor.selection = new Selection(new Position(1, 0), new Position(1, 0));
    await dispatch('ट्राई डालो');
    assert.equal(
      currentEditor.document._lines[1],
      'try:\n    pass\nexcept Exception as error:\n    pass',
    );
    assert.match(spoken.at(-1), /Inserted a try except/);

    currentEditor.selection = new Selection(new Position(2, 0), new Position(2, 0));
    await dispatch('login naam ka function dalo');
    assert.equal(currentEditor.document._lines[2], 'def login():\n    pass');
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

  // --- Voice GitHub checks (MOCKED GitHub API — no network, no real token) ---
  // A fake token string and canned GitHub responses stand in for the live
  // API. The extension never sees a real token here, and nothing here
  // contacts github.com. The mock is installed for these checks only and
  // restored afterwards, like the Muse fetch mocks above.
  const MOCK_GITHUB_TOKEN = 'mock-token-for-tests-only';
  const mockFetchCalls = [];
  const fakeSecretsStore = new Map();
  const fakeSecrets = {
    get: async (key) => fakeSecretsStore.get(key),
    store: async (key, value) => {
      fakeSecretsStore.set(key, value);
    },
    delete: async (key) => {
      fakeSecretsStore.delete(key);
    },
  };
  const realFetchForGitHub = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const headers = new Headers(init.headers);
    mockFetchCalls.push({
      url,
      method: init.method || 'GET',
      body: init.body,
      auth: headers.get('Authorization'),
    });
    const json = (body, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    if (
      url === 'https://api.github.com/repos/SiddhantKoli/blind-coders/pulls' &&
      init.method === 'POST'
    ) {
      const body = JSON.parse(init.body);
      return json(
        {
          number: 42,
          title: body.title,
          html_url: 'https://github.com/SiddhantKoli/blind-coders/pull/42',
        },
        201,
      );
    }
    if (
      url === 'https://api.github.com/repos/SiddhantKoli/blind-coders/pulls/42' &&
      init.method === 'GET'
    ) {
      return json({
        number: 42,
        title: 'Voice GitHub end to end',
        state: 'open',
        merged: false,
        mergeable: true,
        head: { ref: 'feature-voice-github' },
        base: { ref: 'main' },
        html_url: 'https://github.com/SiddhantKoli/blind-coders/pull/42',
      });
    }
    if (
      url.startsWith(
        'https://api.github.com/repos/SiddhantKoli/blind-coders/pulls/42/files',
      )
    ) {
      return json([
        {
          filename: 'src/auth.ts',
          patch:
            '@@ -10,2 +10,3 @@ function login(user) {\n' +
            '   const token = authenticate(user);\n' +
            '-  throw new Error("bad login");\n' +
            '+  log("bad login");\n' +
            '+  return null;\n',
        },
        {
          filename: 'src/index.ts',
          patch:
            '@@ -1,2 +1,2 @@\n' +
            ' import { login } from "./auth";\n' +
            '-login("siddhant");\n' +
            '+login("sid");\n',
        },
      ]);
    }
    if (
      url ===
        'https://api.github.com/repos/SiddhantKoli/blind-coders/pulls/42/reviews' &&
      init.method === 'POST'
    ) {
      const body = JSON.parse(init.body);
      return json({
        id: 9,
        state: body.event === 'APPROVE' ? 'APPROVED' : 'CHANGES_REQUESTED',
      });
    }
    if (
      url ===
        'https://api.github.com/repos/SiddhantKoli/blind-coders/pulls/42/merge' &&
      init.method === 'PUT'
    ) {
      return json({ merged: true, sha: 'abc123', message: 'Merged' });
    }
    throw new Error(`unexpected mocked fetch ${init.method || 'GET'} ${url}`);
  };
  const githubHooks = {
    githubSecrets: fakeSecrets,
    githubFetch: globalThis.fetch,
    onSetGitHubToken: async () => {
      await fakeSecrets.store('blindCoders.githubToken', MOCK_GITHUB_TOKEN);
    },
  };

  await check('voice GitHub: PR draft speaks title/body, confirm without a token sends nothing', async () => {
    mockFetchCalls.length = 0;
    await dispatch('create a pull request', githubHooks);
    assert.match(spoken.at(-1), /Draft pull request from feature-voice-github into main/);
    assert.match(spoken.at(-1), /Title: Add voice GitHub/);
    await dispatch('confirm pull request', githubHooks);
    assert.match(spoken.at(-1), /need a GitHub token/);
    assert.equal(mockFetchCalls.length, 0);
  });

  await check('voice GitHub: set token stores it without ever speaking it', async () => {
    await dispatch('set github token', githubHooks);
    assert.equal(
      fakeSecretsStore.get('blindCoders.githubToken'),
      MOCK_GITHUB_TOKEN,
    );
    assert.ok(!spoken.join(' ').includes(MOCK_GITHUB_TOKEN));
  });

  await check('voice Gradium key: set/clear route to the masked-box hooks, key never spoken', async () => {
    const callsSeen = [];
    const gradiumHooks = {
      onSetGradiumApiKey: async () => { callsSeen.push('set'); },
      onClearGradiumApiKey: async () => { callsSeen.push('clear'); },
    };
    await dispatch('set gradium api key', gradiumHooks);
    await dispatch('clear gradium api key', gradiumHooks);
    assert.deepEqual(callsSeen, ['set', 'clear']);
    // Without hooks (keyless harness) the fallback names the palette
    // command instead of asking the user to speak a key aloud.
    await dispatch('set gradium api key');
    assert.match(spoken.at(-1), /Set Gradium API Key from the Command Palette/);
  });

  await check('voice GitHub: title it, then confirm creates the PR (mocked)', async () => {
    mockFetchCalls.length = 0;
    await dispatch('title it voice github end to end', githubHooks);
    assert.match(spoken.at(-1), /Title is now: voice github end to end/);
    await dispatch('confirm pull request', githubHooks);
    assert.equal(mockFetchCalls.length, 1);
    assert.equal(
      mockFetchCalls[0].url,
      'https://api.github.com/repos/SiddhantKoli/blind-coders/pulls',
    );
    assert.equal(mockFetchCalls[0].method, 'POST');
    assert.equal(mockFetchCalls[0].auth, `Bearer ${MOCK_GITHUB_TOKEN}`);
    const body = JSON.parse(mockFetchCalls[0].body);
    assert.equal(body.title, 'voice github end to end');
    assert.equal(body.head, 'feature-voice-github');
    assert.equal(body.base, 'main');
    assert.match(body.body, /Add voice GitHub/);
    assert.match(
      spoken.at(-1),
      /Created pull request 42, titled voice github end to end/,
    );
  });

  await check('voice GitHub: review PR walks hunks, approve/undo submits changes-requested (mocked)', async () => {
    mockFetchCalls.length = 0;
    await dispatch('review pull request 42', githubHooks);
    assert.match(
      spoken.at(-1),
      /Pull request 42, Voice GitHub end to end\. open and mergeable/,
    );
    assert.match(spoken.at(-1), /2 changes across 2 files/);
    assert.match(spoken.at(-1), /Change 1 of 2, file auth\.ts/);
    await dispatch('next hunk', githubHooks);
    assert.match(spoken.at(-1), /Change 2 of 2, file index\.ts/);
    await dispatch('approve this hunk', githubHooks);
    assert.match(spoken.at(-1), /^Approved change 2 of 2\. Change 1 of 2/);
    await dispatch('undo this hunk', githubHooks);
    const reviewCall = mockFetchCalls.find((c) =>
      c.url.endsWith('/pulls/42/reviews'),
    );
    assert.ok(reviewCall, 'review POST was sent');
    const reviewBody = JSON.parse(reviewCall.body);
    assert.equal(reviewBody.event, 'REQUEST_CHANGES');
    assert.match(reviewBody.body, /Change 1 of 2/);
    assert.match(
      spoken.at(-1),
      /Review submitted: changes requested on 1 change/,
    );
  });

  await check('voice GitHub: merge the pull request merges via the API (mocked)', async () => {
    mockFetchCalls.length = 0;
    await dispatch('merge the pull request', githubHooks);
    const mergeCall = mockFetchCalls.find((c) =>
      c.url.endsWith('/pulls/42/merge'),
    );
    assert.ok(mergeCall, 'merge PUT was sent');
    assert.equal(mergeCall.method, 'PUT');
    assert.equal(JSON.parse(mergeCall.body).merge_method, 'merge');
    assert.match(spoken.at(-1), /Merged pull request 42/);
  });

  await check('voice GitHub: resolve the conflict keep ours resolves the whole file', async () => {
    conflictedFiles.length = 0;
    conflictedFiles.push('src/conflicted.ts');
    gitCliCalls.add.length = 0;
    FAKE_FILES['/workspace/src/conflicted.ts'] = [...CONFLICTED_LINES];
    await dispatch('resolve the conflict keep ours', githubHooks);
    assert.deepEqual(gitCliCalls.add.at(-1), ['--', 'src/conflicted.ts']);
    const text = FAKE_FILES['/workspace/src/conflicted.ts'].join('\n');
    assert.doesNotMatch(text, /<<<<<<<|=======|>>>>>>>/);
    assert.match(text, /const b = 2;/);
    assert.doesNotMatch(text, /const b = 20;/);
    assert.match(
      spoken.at(-1),
      /Resolved the conflicts in conflicted\.ts, keeping ours/,
    );
  });

  await check('voice GitHub: resolve the conflict walks blocks one at a time', async () => {
    conflictedFiles.length = 0;
    conflictedFiles.push('src/conflicted.ts');
    gitCliCalls.add.length = 0;
    FAKE_FILES['/workspace/src/conflicted.ts'] = [...CONFLICTED_LINES];
    await dispatch('resolve the conflict', githubHooks);
    assert.match(
      spoken.at(-1),
      /1 file has conflicts, starting with conflicted\.ts\. Conflict 1 of 2 in conflicted\.ts/,
    );
    assert.match(spoken.at(-1), /Ours: const b = 2;/);
    await dispatch('keep ours', githubHooks);
    assert.match(spoken.at(-1), /Kept ours for conflict 1 of 2\. Conflict 2 of 2/);
    await dispatch('keep both', githubHooks);
    assert.match(
      spoken.at(-1),
      /Resolved the conflicts in conflicted\.ts\. All conflicts resolved/,
    );
    const text = FAKE_FILES['/workspace/src/conflicted.ts'].join('\n');
    assert.doesNotMatch(text, /<<<<<<<|=======|>>>>>>>/);
    assert.match(text, /const b = 2;/);
    assert.match(text, /return a;\nreturn b;/);
    assert.deepEqual(gitCliCalls.add.at(-1), ['--', 'src/conflicted.ts']);
  });

  globalThis.fetch = realFetchForGitHub;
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

  await check('settings by voice: verbosity, rate, theme, font, language, readback', async () => {
    calls.configUpdates.length = 0;
    await dispatch('be brief');
    assert.deepEqual(calls.configUpdates.at(-1), ['blindCoders.verbosity', 'brief']);
    assert.match(spoken.at(-1), /Verbosity brief/);
    await dispatch('be brief');
    assert.match(spoken.at(-1), /already brief/);
    await dispatch('verbosity normal');
    assert.deepEqual(calls.configUpdates.at(-1), ['blindCoders.verbosity', 'normal']);
    await dispatch('speak faster');
    assert.deepEqual(calls.configUpdates.at(-1), ['blindCoders.speechRate', 175]);
    assert.match(spoken.at(-1), /175 words per minute for the on-device voice/);
    await dispatch('set speech rate to 200');
    assert.deepEqual(calls.configUpdates.at(-1), ['blindCoders.speechRate', 200]);
    await dispatch('speak slower');
    assert.deepEqual(calls.configUpdates.at(-1), ['blindCoders.speechRate', 175]);
    await dispatch('set speech rate to 999');
    assert.deepEqual(calls.configUpdates.at(-1), ['blindCoders.speechRate', 400]);
    assert.match(spoken.at(-1), /400 words per minute, the fastest/);
    await dispatch('speak faster');
    assert.match(spoken.at(-1), /already at the maximum, 400/);
    delete configStore['blindCoders.speechRate'];
    await dispatch('light theme');
    assert.deepEqual(calls.configUpdates.at(-3), ['workbench.colorTheme', 'Blind Coders Light']);
    assert.deepEqual(calls.configUpdates.at(-2), ['editor.cursorStyle', 'block']);
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.cursorWidth', 4]);
    assert.match(spoken.at(-1), /Light theme on/);
    assert.match(spoken.at(-1), /Big purple cursor on/);
    await dispatch('large text on');
    assert.deepEqual(calls.configUpdates.at(-5), ['blindCoders.largeText', true]);
    assert.deepEqual(calls.configUpdates.at(-4), ['editor.fontSize', 22]);
    assert.deepEqual(calls.configUpdates.at(-3), ['editor.lineHeight', 1.6]);
    assert.deepEqual(calls.configUpdates.at(-2), ['editor.cursorStyle', 'block']);
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.cursorWidth', 4]);
    assert.match(spoken.at(-1), /Large text on\. Editor text size is 22\./);
    await dispatch('large text off');
    assert.deepEqual(calls.configUpdates.at(-3), ['blindCoders.largeText', false]);
    assert.deepEqual(calls.configUpdates.at(-2), ['editor.fontSize', 14]);
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.lineHeight', 0]);
    assert.match(spoken.at(-1), /Large text off/);
    await dispatch('dark theme');
    assert.deepEqual(calls.configUpdates.at(-3), ['workbench.colorTheme', 'Default Dark Modern']);
    assert.deepEqual(calls.configUpdates.at(-2), ['editor.cursorStyle', undefined]);
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.cursorWidth', undefined]);
    await dispatch('high contrast theme');
    assert.deepEqual(calls.configUpdates.at(-1), ['workbench.colorTheme', 'Default High Contrast']);
    await dispatch('turn off high contrast');
    assert.deepEqual(calls.configUpdates.at(-1), ['workbench.colorTheme', 'Default Dark Modern']);
    await dispatch('set font size to 18');
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.fontSize', 18]);
    assert.match(spoken.at(-1), /Text size is now 18/);
    await dispatch('set font size to 200');
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.fontSize', 72]);
    assert.match(spoken.at(-1), /72, the maximum/);
    delete configStore['editor.fontSize'];
    await dispatch('set language to hindi');
    assert.deepEqual(calls.configUpdates.at(-1), ['blindCoders.sourceLanguage', 'hi']);
    assert.match(spoken.at(-1), /भाषा हिंदी/);
    await dispatch('read my settings');
    assert.match(spoken.at(-1), /Your settings\. Verbosity normal\./);
    assert.match(spoken.at(-1), /Language Hindi/);
    assert.match(spoken.at(-1), /high contrast off/);
    await dispatch('set language to english');
    assert.deepEqual(calls.configUpdates.at(-1), ['blindCoders.sourceLanguage', 'en']);
    assert.match(spoken.at(-1), /Language is now English/);
    delete configStore['blindCoders.sourceLanguage'];
    delete configStore['blindCoders.verbosity'];
  });

  await check('settings by voice in hindi and hinglish', async () => {
    await dispatch('कम बोलो');
    assert.deepEqual(calls.configUpdates.at(-1), ['blindCoders.verbosity', 'brief']);
    await dispatch('तेज़ बोलो');
    assert.deepEqual(calls.configUpdates.at(-1), ['blindCoders.speechRate', 175]);
    await dispatch('धीरे बोलो');
    assert.deepEqual(calls.configUpdates.at(-1), ['blindCoders.speechRate', 150]);
    await dispatch('डार्क थीम');
    assert.deepEqual(calls.configUpdates.at(-3), ['workbench.colorTheme', 'Default Dark Modern']);
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.cursorWidth', undefined]);
    await dispatch('फ़ॉन्ट साइज़ अठारह करो');
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.fontSize', 18]);
    await dispatch('मेरी सेटिंग्स पढ़ो');
    assert.match(spoken.at(-1), /Your settings/);
    await dispatch('bhasha hindi karo');
    assert.deepEqual(calls.configUpdates.at(-1), ['blindCoders.sourceLanguage', 'hi']);
    await dispatch('bhasha english karo');
    assert.deepEqual(calls.configUpdates.at(-1), ['blindCoders.sourceLanguage', 'en']);
    await dispatch('font size atharah karo');
    assert.deepEqual(calls.configUpdates.at(-1), ['editor.fontSize', 18]);
    delete configStore['blindCoders.verbosity'];
    delete configStore['blindCoders.speechRate'];
    delete configStore['blindCoders.sourceLanguage'];
    delete configStore['editor.fontSize'];
  });

  // --- Packages by voice ---------------------------------------------------
  // Lists read the fake package.json; installs are proposals that read
  // the exact command back and type nothing until a spoken yes; the
  // denylist refuses outright; outdated speaks a fake CLI report.
  const setFakePackages = () => {
    setFakePackageJson({
      name: 'demo',
      dependencies: { react: '^18.2.0', lodash: '^4.17.21' },
      devDependencies: { typescript: '^5.4.0' },
      scripts: { dev: 'vite', test: 'node --test' },
    });
    FAKE_FILES['/workspace/package-lock.json'] = ['{}'];
  };
  const restoreFakePackages = () => {
    delete FAKE_FILES['/workspace/package-lock.json'];
    restoreFakePackageJson();
  };

  await check('packages by voice: list dependencies and scripts', async () => {
    setFakePackages();
    await dispatch('list dependencies');
    assert.match(spoken.at(-1), /2 dependencies and 1 dev dependencies in demo/);
    assert.match(spoken.at(-1), /lodash \^4\.17\.21/);
    await dispatch('list dev dependencies');
    assert.match(spoken.at(-1), /1 dev dependency in demo: typescript/);
    await dispatch('list scripts');
    assert.match(spoken.at(-1), /2 scripts in demo/);
    assert.match(spoken.at(-1), /dev: vite/);
    await dispatch('डिपेंडेंसी दिखाओ');
    assert.match(spoken.at(-1), /2 dependencies/);
    await dispatch('scripts dikhao');
    assert.match(spoken.at(-1), /2 scripts/);
    restoreFakePackages();
  });

  await check('packages by voice: install reads exact command, yes runs it', async () => {
    setFakePackages();
    const sentBefore = calls.terminalSendText.length;
    await dispatch('install package axios');
    assert.equal(calls.terminalSendText.length, sentBefore);
    assert.match(spoken.at(-1), /The command is: npm install axios\./);
    assert.match(spoken.at(-1), /Say yes to install it, or no to cancel/);
    assert.match(spoken.at(-1), /Nothing has been installed yet/);
    await dispatch('yes');
    assert.equal(calls.terminalSendText.at(-1), 'npm install axios');
    assert.match(spoken.at(-1), /Installing axios: npm install axios/);
    // Dev install, confirmed in Hindi.
    await dispatch('install vite as a dev dependency');
    assert.match(
      spoken.at(-1),
      /The command is: npm install vite --save-dev\./,
    );
    await dispatch('हाँ');
    assert.equal(
      calls.terminalSendText.at(-1),
      'npm install vite --save-dev',
    );
    // Already-declared packages say so in the proposal.
    await dispatch('lodash install karo');
    assert.match(spoken.at(-1), /already declared in dependencies/);
    await dispatch('no');
    assert.match(spoken.at(-1), /Cancelled\. lodash was not installed/);
    restoreFakePackages();
  });

  await check('packages by voice: denylist refuses, no yes can run it', async () => {
    setFakePackages();
    const sentBefore = calls.terminalSendText.length;
    await dispatch('install axios globally');
    assert.match(spoken.at(-1), /will not install that by voice/);
    assert.match(spoken.at(-1), /project-local only, never global/);
    await dispatch('install https://example.com/evil.tgz');
    assert.match(spoken.at(-1), /only registry package names/);
    await dispatch('install npm');
    assert.match(spoken.at(-1), /denylist/);
    await dispatch('yes');
    assert.equal(calls.terminalSendText.length, sentBefore);
    restoreFakePackages();
  });

  await check('packages by voice: outdated report is spoken, nothing updates', async () => {
    setFakePackages();
    const sentBefore = calls.terminalSendText.length;
    let seenManager;
    await dispatch('check for outdated packages', {
      packageOutdatedRunner: async (manager) => {
        seenManager = manager;
        return {
          stdout: JSON.stringify({
            react: {
              current: '17.0.2',
              wanted: '17.0.2',
              latest: '18.2.0',
              type: 'dependencies',
            },
          }),
          exitCode: 1,
        };
      },
    });
    assert.equal(seenManager, 'npm');
    assert.match(spoken.at(-1), /1 package is outdated/);
    assert.match(spoken.at(-1), /react 17\.0\.2 to 18\.2\.0/);
    assert.match(spoken.at(-1), /major version jump/);
    assert.match(spoken.at(-1), /Nothing was updated/);
    assert.equal(calls.terminalSendText.length, sentBefore);
    await dispatch('पुराने पैकेज चेक करो', {
      packageOutdatedRunner: async () => ({ stdout: '{}', exitCode: 0 }),
    });
    assert.match(spoken.at(-1), /up to date/);
    // A failed check is never reported as up to date.
    await dispatch('check for outdated packages', {
      packageOutdatedRunner: async () => ({ stdout: '', exitCode: 1 }),
    });
    assert.match(spoken.at(-1), /could not read an outdated report/);
    assert.doesNotMatch(spoken.at(-1), /All packages are up to date/);
    restoreFakePackages();
  });


  // --- Tasks and scripts by voice ----------------------------------------
  // List tasks+scripts together, run a known name directly, an
  // unknown name only as a confirmed closest-match proposal, build
  // with a confirmed fallback when no build task exists, and stop
  // running tasks without ever stopping the wrong one.
  await check('tasks by voice: list tasks and scripts together', async () => {
    setFakePackages();
    await dispatch('list tasks');
    assert.match(spoken.at(-1), /2 tasks: test \(test group\)\. build \(build group\)/);
    // The test script is covered by the test task, listed once.
    assert.match(spoken.at(-1), /1 script: dev \(runs vite\)/);
    await dispatch('task dikhao');
    assert.match(spoken.at(-1), /2 tasks/);
    await dispatch('टास्क और स्क्रिप्ट दिखाओ');
    assert.match(spoken.at(-1), /1 script/);
    restoreFakePackages();
  });

  await check('tasks by voice: known task and script run directly', async () => {
    setFakePackages();
    await dispatch('run task build');
    assert.equal(calls.executeTask.at(-1).name, 'build');
    assert.match(spoken.at(-1), /Started task build \(build group\)/);
    await dispatch('run the dev script');
    assert.equal(calls.executeTask.at(-1).name, 'dev');
    assert.equal(calls.executeTask.at(-1).execution.commandLine, 'npm run dev');
    assert.match(spoken.at(-1), /Started script dev: npm run dev/);
    await dispatch('build');
    assert.equal(calls.executeTask.at(-1).name, 'build');
    await dispatch('build task chalao');
    assert.equal(calls.executeTask.at(-1).name, 'build');
    restoreFakePackages();
  });

  await check('tasks by voice: unknown name confirms closest, or nothing', async () => {
    setFakePackages();
    const before = calls.executeTask.length;
    await dispatch('run task biuld');
    assert.equal(calls.executeTask.length, before);
    assert.match(spoken.at(-1), /no task called "biuld"\. The closest is the build task/);
    assert.match(spoken.at(-1), /Say yes to run build/);
    await dispatch('yes');
    assert.equal(calls.executeTask.at(-1).name, 'build');
    // No cancels the proposal; a far-off name proposes nothing.
    await dispatch('run task biuld');
    await dispatch('no');
    assert.match(spoken.at(-1), /Cancelled\. build was not run/);
    const beforeFar = calls.executeTask.length;
    await dispatch('run task deployeverything');
    assert.equal(calls.executeTask.length, beforeFar);
    assert.match(spoken.at(-1), /nothing close to it\. Nothing ran/);
    await dispatch('yes');
    assert.equal(calls.executeTask.length, beforeFar);
    restoreFakePackages();
  });

  await check('tasks by voice: build fallback needs a yes', async () => {
    setFakePackages();
    const buildTask = FAKE_TASKS.find((task) => task.name === 'build');
    FAKE_TASKS.splice(FAKE_TASKS.indexOf(buildTask), 1);
    try {
      const before = calls.executeTask.length;
      await dispatch('build');
      assert.equal(calls.executeTask.length, before);
      assert.match(spoken.at(-1), /No build task or build script is defined/);
      assert.match(spoken.at(-1), /Say yes to run npm run build/);
      await dispatch('हाँ');
      assert.equal(calls.executeTask.at(-1).name, 'build');
      assert.equal(
        calls.executeTask.at(-1).execution.commandLine,
        'npm run build',
      );
    } finally {
      FAKE_TASKS.push(buildTask);
      restoreFakePackages();
    }
  });

  await check('tasks by voice: stop task stops only the right one', async () => {
    const terminated = [];
    const execution = (name) => ({
      task: { name },
      terminate() {
        terminated.push(name);
        const i = fakeTaskExecutions.findIndex((e) => e.task.name === name);
        if (i >= 0) fakeTaskExecutions.splice(i, 1);
      },
    });
    await dispatch('stop task');
    assert.match(spoken.at(-1), /No task is running/);
    fakeTaskExecutions.push(execution('build'), execution('dev'));
    // Already-running tasks are not started twice.
    const before = calls.executeTask.length;
    await dispatch('run task build');
    assert.equal(calls.executeTask.length, before);
    assert.match(spoken.at(-1), /already running/);
    // No name with several running stops none.
    await dispatch('stop task');
    assert.deepEqual(terminated, []);
    assert.match(spoken.at(-1), /2 tasks are running: build, dev/);
    // Unknown name stops none.
    await dispatch('stop task nope');
    assert.deepEqual(terminated, []);
    assert.match(spoken.at(-1), /stopped nothing/);
    await dispatch('stop the build task');
    assert.deepEqual(terminated, ['build']);
    assert.match(spoken.at(-1), /Stopped task build/);
    // The last one stops by bare "stop task", Hindi included.
    await dispatch('task band karo');
    assert.deepEqual(terminated, ['build', 'dev']);
    assert.match(spoken.at(-1), /Stopped task dev/);
    fakeTaskExecutions.length = 0;
  });

  await check('hindi commands drive the same handlers (devanagari + transliterated)', async () => {
    await dispatch('फ़ाइल खोलो auth');
    assert.equal(calls.showTextDocument.at(-1).fileName, '/workspace/src/auth.js');
    await dispatch('file kholo auth');
    assert.equal(calls.showTextDocument.at(-1).fileName, '/workspace/src/auth.js');
    await dispatch('लाइन बयालीस पर जाओ');
    assert.equal(currentEditor.selection.active.line, 41);
    assert.match(spoken.at(-1), /^Line 42:/);
    await dispatch('line bayalees par jao');
    assert.equal(currentEditor.selection.active.line, 41);
    assert.match(spoken.at(-1), /^Line 42:/);
    await dispatch('सहेजो');
    assert.match(spoken.at(-1), /Saved /);
    await dispatch('save karo');
    assert.match(spoken.at(-1), /Saved /);
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('likho hello hindi');
    assert.ok(currentEditor.document._lines[0].startsWith('hello hindi'));
    assert.match(spoken.at(-1), /Inserted: hello hindi/);
    await dispatch('गलतियाँ पढ़ो');
    assert.match(spoken.at(-1), /3 problems in auth\.js: 2 errors, 1 warning/);
    await dispatch('galtiyan padho');
    assert.match(spoken.at(-1), /3 problems in auth\.js: 2 errors, 1 warning/);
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

  await check('audio player stop recalls scheduled PCM', async () => {
    calls.webviewMessages.length = 0;
    const player = new audio.AudioPlayer({ subscriptions: [] });
    player.stop(); // no panel yet: safe no-op, nothing posted
    assert.deepEqual(calls.webviewMessages, []);
    player.playEarcon('buildPassed');
    player.stop();
    assert.deepEqual(
      calls.webviewMessages.map((m) => m.type),
      ['play', 'stop'],
      'stop is posted after the scheduled chunk it recalls',
    );
    player.dispose();
  });

  await check('read for braille makes a clean numbered text copy', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(0, 0), new Position(1, 10));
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

  await check('pan braille with no view open says to show braille first', async () => {
    await dispatch('pan braille forward');
    assert.match(spoken.at(-1), /No braille view open/);
  });

  await check('show braille renders the current line as computer braille cells', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('show braille');
    const doc = calls.showTextDocument.at(-1);
    assert.match(doc._lines[0], /auth\.js — braille view/);
    assert.equal(
      doc._lines[1],
      '⠋⠥⠝⠉⠞⠊⠕⠝⠀⠇⠕⠛⠊⠝⠷⠥⠎⠑⠗⠾⠀⠸⠪',
    );
    assert.match(doc._lines[2], /cells 1–23 of 23 · computer braille/);
    assert.match(
      spoken.at(-1),
      /Braille view ready: 23 cells from auth\.js, computer braille/,
    );
  });

  await check('pan braille forward and back move the window one display-width at a time', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(0, 0), new Position(4, 10));
    await dispatch('show braille');
    const doc = calls.showTextDocument.at(-1);
    assert.match(doc._lines[2], /cells 1–40 of 115 · computer braille/);
    const firstWindow = doc._lines[1];
    await dispatch('pan braille forward');
    assert.match(doc._lines[2], /cells 41–80 of 115 · computer braille/);
    assert.notEqual(doc._lines[1], firstWindow);
    assert.match(spoken.at(-1), /Braille: cells 41–80 of 115/);
    await dispatch('pan braille forward');
    assert.match(doc._lines[2], /cells 76–115 of 115 · computer braille/);
    await dispatch('pan braille forward');
    assert.match(spoken.at(-1), /Already at the end of the braille text/);
    await dispatch('pan braille back');
    assert.match(doc._lines[2], /cells 36–75 of 115 · computer braille/);
    await dispatch('pan braille back');
    assert.match(doc._lines[2], /cells 1–40 of 115 · computer braille/);
    await dispatch('pan braille back');
    assert.match(spoken.at(-1), /Already at the start of the braille text/);
  });

  await check('route to braille cell moves the cursor to the source character', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('show braille');
    // Cell 10 of "function login(user) {" is the "l" of login: line 1, column 10.
    await dispatch('route to braille cell 10');
    assert.equal(currentEditor.document.fileName, '/workspace/src/auth.js');
    assert.equal(currentEditor.selection.active.line, 0);
    assert.equal(currentEditor.selection.active.character, 9);
    assert.match(spoken.at(-1), /Cursor at line 1, column 10/);
    await dispatch('route to braille cell 99');
    assert.match(spoken.at(-1), /Cell 99 is past the end of the braille text/);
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
  await check('settings sync: export then import round-trips macros and voice settings', async () => {
    resetMacros();
    await dispatch('when I say ship it, do push');
    assert.equal(macroStore.length, 1);
    let writtenPath = '';
    let writtenText = '';
    await dispatch('export my settings', {
      pickSavePath: async () => '/tmp/blind-coders-settings.json',
      writeFileText: async (p, text) => { writtenPath = p; writtenText = text; },
    });
    assert.equal(writtenPath, '/tmp/blind-coders-settings.json');
    assert.match(spoken.at(-1), /Exported 1 custom command and your voice settings to blind-coders-settings\.json\. Your API keys were not included/);
    const exported = JSON.parse(writtenText);
    assert.equal(exported.schemaVersion, 1);
    assert.equal(exported.app, 'blind-coders');
    assert.equal(exported.macros[0].phrase, 'ship it');
    assert.doesNotMatch(writtenText, /apiKey/i);

    // Import it back with a changed language: macros return and the
    // setting lands in the config store.
    exported.settings.sourceLanguage = 'hi';
    resetMacros();
    await dispatch('import my settings', {
      pickOpenPath: async () => '/tmp/blind-coders-settings.json',
      readFileText: async () => JSON.stringify(exported),
    });
    assert.match(spoken.at(-1), /Imported 1 custom command and your voice settings from blind-coders-settings\.json/);
    assert.equal(macroStore.length, 1);
    assert.equal(macroStore[0].phrase, 'ship it');
    assert.equal(configStore['blindCoders.sourceLanguage'], 'hi');
  });

  await check('settings sync: a bad or missing import file is spoken, nothing changes', async () => {
    resetMacros();
    await dispatch('when I say ship it, do push');
    const before = JSON.stringify(macroStore);
    await dispatch('import my settings', {
      pickOpenPath: async () => '/tmp/broken.json',
      readFileText: async () => 'this is not json',
    });
    assert.match(spoken.at(-1), /I could not import that file: that file is not a Blind Coders settings file/);
    assert.equal(JSON.stringify(macroStore), before);

    await dispatch('import my settings', {
      pickOpenPath: async () => '/tmp/gone.json',
      readFileText: async () => { throw new Error('ENOENT'); },
    });
    assert.match(spoken.at(-1), /I could not read gone\.json/);
    assert.equal(JSON.stringify(macroStore), before);

    const newer = {
      schemaVersion: 99, app: 'blind-coders', macros: [], settings: {},
    };
    await dispatch('import my settings', {
      pickOpenPath: async () => '/tmp/newer.json',
      readFileText: async () => JSON.stringify(newer),
    });
    assert.match(spoken.at(-1), /version 99/);
    assert.equal(JSON.stringify(macroStore), before);
  });

  await check('settings sync: cancelling the file picker cancels cleanly', async () => {
    resetMacros();
    await dispatch('export my settings', {
      pickSavePath: async () => undefined,
    });
    assert.match(spoken.at(-1), /Cancelled — nothing was exported/);
    await dispatch('import my settings', {
      pickOpenPath: async () => undefined,
    });
    assert.match(spoken.at(-1), /Cancelled — nothing was imported/);
  await check('local small model reports not-downloaded and never claims proven', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-e2e-local-model-'));
    try {
      const model = new localModel.LocalModel({ storageDir: dir });
      const status = model.status();
      assert.equal(status.runtime, false);
      assert.equal(status.model, false);
      assert.equal(status.proven, false);
      const spokenStatus = localModel.formatLocalModelStatus(status);
      assert.match(spokenStatus, /not downloaded/);
      assert.match(spokenStatus, /not proven on the platform this extension targets/);
      // Download info is real and platform-shaped; the model URL is
      // the Qwen2.5-Coder GGUF, and a run with nothing downloaded is
      // a clean undefined, not a crash or a fake answer.
      const info = localModel.llamaDownloadInfo(process.platform, process.arch);
      assert.ok(!('unsupported' in info) || process.platform === 'darwin');
      if (!('unsupported' in info)) {
        assert.match(info.runtimeUrl, /llama-b\d+-bin-/);
      }
      assert.match(localModel.MODEL_URL, /Qwen2\.5-Coder-0\.5B-Instruct-GGUF/);
      assert.equal(await model.runPrompt('Explain login.'), undefined);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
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

  await check('offline STT streaming merges window partials through the compiled code', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-e2e-offline-'));
    const counterFile = path.join(dir, 'count.txt');
    fs.writeFileSync(counterFile, '0');
    try {
      const whisperDir = path.join(dir, 'whisper');
      fs.mkdirSync(whisperDir, { recursive: true });
      // Fake whisper-cli: each call prints the next canned window text.
      const stub = path.join(whisperDir, 'whisper-cli');
      fs.writeFileSync(
        stub,
        '#!/bin/sh\n' +
          'n=$(cat "$STUB_COUNTER"); echo $((n + 1)) > "$STUB_COUNTER"\n' +
          'case $n in\n' +
          "  0) echo '[00:00:00.000 --> 00:00:01.000]   open file.';;\n" +
          "  1) echo '[00:00:00.000 --> 00:00:01.000]   file readme.';;\n" +
          "  *) echo '[00:00:00.000 --> 00:00:01.000]   readme.';;\n" +
          'esac\n',
      );
      fs.chmodSync(stub, 0o755);
      fs.writeFileSync(path.join(whisperDir, 'ggml-tiny.bin'), Buffer.alloc(8));
      const voice = new offlineVoice.OfflineVoice({
        storageDir: dir,
        play: () => {},
        whisperDirOverride: whisperDir,
      });
      // 10 s of 24 kHz sine PCM -> 3 windows of 4 s / 1 s overlap.
      const samples = 10 * 24000;
      const pcm = new Uint8Array(samples * 2);
      for (let i = 0; i < samples; i++) {
        const v = Math.floor(12000 * Math.sin((2 * Math.PI * 440 * i) / 24000));
        pcm[i * 2] = v & 0xff;
        pcm[i * 2 + 1] = (v >> 8) & 0xff;
      }
      const partials = [];
      process.env.STUB_COUNTER = counterFile;
      try {
        const result = await voice.transcribePcmStreaming([pcm], 'en', (text, isFinal) =>
          partials.push({ text, isFinal }),
        );
        assert.equal(result, 'open file readme');
        assert.equal(fs.readFileSync(counterFile, 'utf8').trim(), '3');
        assert.ok(partials.length >= 2);
        assert.equal(partials[0].text, 'open file');
        assert.equal(partials[partials.length - 1].isFinal, true);
      } finally {
        delete process.env.STUB_COUNTER;
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  await check('offline STT prefers the base model for Hindi when both are present', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-e2e-offline-'));
    try {
      const whisperDir = path.join(dir, 'whisper');
      fs.mkdirSync(whisperDir, { recursive: true });
      fs.writeFileSync(path.join(whisperDir, 'whisper-cli'), '');
      fs.writeFileSync(path.join(whisperDir, 'ggml-tiny.bin'), Buffer.alloc(8));
      fs.writeFileSync(path.join(whisperDir, 'ggml-base.bin'), Buffer.alloc(8));
      const voice = new offlineVoice.OfflineVoice({
        storageDir: dir,
        play: () => {},
        whisperDirOverride: whisperDir,
      });
      const status = voice.sttStatus();
      assert.equal(status.binary, true);
      assert.equal(status.model, true);
      assert.equal(status.baseModel, true);
      assert.equal(voice.selectModel('hi').model, 'base');
      assert.equal(voice.selectModel('en').model, 'tiny');
      assert.equal(voice.selectModel('auto').model, 'tiny');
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

  // --- Voice app builder -------------------------------------------------
  // The fake file store (FAKE_FILES) is the workspace: written files
  // land there, and reading a file back proves the write really
  // happened. Template contents are checked with the same validator
  // the builder uses before writing.
  const readFake = (name) => (FAKE_FILES[`/workspace/${name}`] ?? []).join('\n');
  const assertTemplateWritten = (id) => {
    for (const file of APP_TEMPLATES[id].files) {
      const content = readFake(file.path);
      assert.ok(content.length > 0, `${file.path} should have been written`);
      assert.equal(validateScaffoldFile(file.path, content), undefined, file.path);
      assert.equal(content, file.content, `${file.path} should match the template`);
    }
  };

  await check('app builder: what did you just build says so before anything is built', async () => {
    await dispatch('what did you just build');
    assert.match(spoken.at(-1), /have not built anything yet/);
  });

  await check('app builder: build me a login page writes three working files and walks through them', async () => {
    await dispatch('build me a login page');
    assertTemplateWritten('login');
    assert.match(readFake('login.html'), /<form[^>]*id="login-form"/);
    assert.match(readFake('login.html'), /role="alert"/);
    // The generated JavaScript really parses.
    new Function(readFake('login.js'));
    // The page opens in the editor and the walkthrough names every file.
    assert.equal(currentEditor.document.fileName, '/workspace/login.html');
    assert.match(spoken.at(-1), /^I built a login page: 3 files\./);
    for (const file of APP_TEMPLATES.login.files) {
      assert.ok(spoken.at(-1).includes(file.path), `walkthrough should name ${file.path}`);
      assert.ok(spoken.at(-1).includes(file.editHint), `walkthrough should say where to edit ${file.path}`);
    }
  });

  await check('app builder: what did you just build repeats the walkthrough', async () => {
    await dispatch('what did you just build');
    assert.match(spoken.at(-1), /^I built a login page: 3 files\./);
    assert.match(spoken.at(-1), /login\.html/);
  });

  await check('app builder: rebuilding asks first, no keeps the files, yes replaces them', async () => {
    await dispatch('build me a login page');
    assert.match(spoken.at(-1), /already exist/);
    assert.match(spoken.at(-1), /yes, replace it/);
    assert.match(spoken.at(-1), /no, keep it/);
    const before = readFake('login.html');
    await dispatch('no, keep it');
    assert.match(spoken.at(-1), /Kept the existing files/);
    assert.equal(readFake('login.html'), before);
    // Prove the replace really writes: corrupt the file, then confirm.
    FAKE_FILES['/workspace/login.html'] = ['OLD'];
    await dispatch('build me a login page');
    assert.match(spoken.at(-1), /already exist/);
    await dispatch('yes, replace it');
    assert.match(spoken.at(-1), /^Replaced login\.html, login\.css, and login\.js\./);
    assert.match(spoken.at(-1), /I built a login page: 3 files\./);
    assertTemplateWritten('login');
  });

  await check('app builder: with a Muse key, valid Muse files are written', async () => {
    const originalFetch = globalThis.fetch;
    try {
      const museFiles = Object.fromEntries(
        APP_TEMPLATES.form.files.map((file) => [
          file.path,
          file.path === 'form.html'
            ? file.content.replace('</head>', '<!-- built by Muse --></head>')
            : file.content,
        ]),
      );
      globalThis.fetch = async () => ({
        ok: true,
        json: async () => ({ output_text: JSON.stringify(museFiles) }),
      });
      await dispatch('build a contact form', { museSecrets: { get: async (name) => (name === 'blindCoders.museApiKey' ? 'test-muse-key' : undefined) } });
      assert.match(readFake('form.html'), /built by Muse/);
      assert.match(spoken.at(-1), /Built with a little help from Muse\./);
      assert.match(spoken.at(-1), /I built a form: 3 files\./);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('app builder: an unusable Muse answer falls back to the template', async () => {
    const originalFetch = globalThis.fetch;
    let requests = 0;
    try {
      globalThis.fetch = async () => {
        requests += 1;
        return { ok: true, json: async () => ({ output_text: '{"navbar.html": "not a page' }) };
      };
      await dispatch('build a navbar', { museSecrets: { get: async (name) => (name === 'blindCoders.museApiKey' ? 'test-muse-key' : undefined) } });
      assert.equal(requests, 1);
      assert.match(spoken.join(' '), /built-in template/);
      assertTemplateWritten('navbar');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await check('app builder: signup and dashboard scaffold three files each', async () => {
    await dispatch('build a signup form');
    assertTemplateWritten('signup');
    assert.match(spoken.at(-1), /^I built a signup form: 3 files\./);
    await dispatch('build a dashboard');
    assertTemplateWritten('dashboard');
    assert.match(spoken.at(-1), /^I built a dashboard: 3 files\./);
    assert.match(readFake('dashboard.js'), /stats\.map/);
  });

  await check('app builder: confirm and cancel with nothing pending say so', async () => {
    await dispatch('yes, replace it');
    assert.match(spoken.at(-1), /Nothing is waiting to be replaced/);
    await dispatch('no, keep it');
    assert.match(spoken.at(-1), /Nothing is waiting to be replaced/);
  });


  await check('bookmarks: add named, persist, list, go to from another file, delete', async () => {
    resetBookmarks();
    await dispatch('open file auth');
    await dispatch('go to line 2');
    await dispatch('bookmark this line named login start');
    assert.match(spoken.at(-1), /Bookmarked "login start" at src\/auth\.js line 2/);
    // Persisted in the fake workspaceState, not just spoken.
    const stored = bookmarkState.get('blindCoders.bookmarks');
    assert.equal(stored.length, 1);
    assert.equal(stored[0].name, 'login start');
    assert.equal(stored[0].line, 2);
    await dispatch('list bookmarks');
    assert.match(spoken.at(-1), /1 bookmark: login start, src\/auth\.js line 2/);
    await dispatch('open file math');
    assert.equal(currentEditor.document.fileName, '/workspace/src/math.js');
    // A unique partial name still finds it.
    await dispatch('go to bookmark login');
    assert.equal(currentEditor.document.fileName, '/workspace/src/auth.js');
    assert.equal(currentEditor.selection.active.line, 1);
    assert.match(spoken.at(-1), /Bookmark "login start", src\/auth\.js line 2: const token/);
    await dispatch('delete bookmark login start');
    assert.match(spoken.at(-1), /Deleted bookmark "login start"/);
    assert.equal(bookmarkState.get('blindCoders.bookmarks').length, 0);
    await dispatch('list bookmarks');
    assert.match(spoken.at(-1), /No bookmarks yet/);
    await dispatch('go to bookmark login');
    assert.match(spoken.at(-1), /No bookmarks yet/);
  });

  await check('bookmarks: unnamed auto-name, ambiguous partial, delete on this line', async () => {
    resetBookmarks();
    await dispatch('open file auth');
    await dispatch('go to line 9');
    await dispatch('bookmark this line');
    assert.match(spoken.at(-1), /Bookmarked "auth line 9" at src\/auth\.js line 9/);
    await dispatch('bookmark this line named login start');
    await dispatch('go to line 10');
    await dispatch('bookmark this line named login end');
    await dispatch('go to bookmark login');
    assert.match(spoken.at(-1), /matches 2 bookmarks: "login start", "login end"/);
    // Cursor is still on line 10, which holds "login end".
    await dispatch('delete this bookmark');
    assert.match(spoken.at(-1), /Deleted bookmark "login end"/);
    await dispatch('delete this bookmark');
    assert.match(spoken.at(-1), /No bookmark on line 10/);
    // Re-bookmarking the same name moves it instead of duplicating.
    await dispatch('go to line 3');
    await dispatch('bookmark this line named login start');
    assert.match(spoken.at(-1), /Moved bookmark "login start" to src\/auth\.js line 3/);
    assert.equal(bookmarkState.get('blindCoders.bookmarks').length, 2);
  });

  await check('notes: add anchored, persist, list, read by number/keyword, delete', async () => {
    resetBookmarks();
    await dispatch('open file auth');
    await dispatch('go to line 2');
    await dispatch('add note check the token expiry before friday');
    assert.match(spoken.at(-1), /Note 1 saved, src\/auth\.js line 2: check the token expiry/);
    // Persisted in the fake workspaceState, not just spoken.
    const stored = bookmarkState.get('blindCoders.notes');
    assert.equal(stored.length, 1);
    assert.equal(stored[0].text, 'check the token expiry before friday');
    assert.equal(stored[0].pathLabel, 'src/auth.js');
    assert.equal(stored[0].line, 2);
    await dispatch('go to line 9');
    await dispatch('add note logout should clear the session');
    assert.match(spoken.at(-1), /Note 2 saved, src\/auth\.js line 9/);
    await dispatch('list notes');
    assert.match(spoken.at(-1), /2 notes: Note 1, src\/auth\.js line 2: check the token/);
    await dispatch('notes for this file');
    assert.match(spoken.at(-1), /2 notes for src\/auth\.js/);
    await dispatch('notes on this line');
    assert.match(spoken.at(-1), /1 note on src\/auth\.js line 9: Note 2/);
    await dispatch('read note 1');
    assert.match(spoken.at(-1), /Note 1, taken \d{4}-\d{2}-\d{2}, src\/auth\.js line 2: check the token expiry before friday/);
    await dispatch('read latest note');
    assert.match(spoken.at(-1), /Note 2.*logout should clear the session/);
    await dispatch('read note about expiry');
    assert.match(spoken.at(-1), /Note 1.*check the token expiry/);
    await dispatch('delete note 1');
    assert.match(spoken.at(-1), /Deleted note 1: check the token expiry.*1 note left/);
    assert.equal(bookmarkState.get('blindCoders.notes').length, 1);
    // The survivor renumbered to note 1.
    await dispatch('read note 1');
    assert.match(spoken.at(-1), /Note 1.*logout should clear the session/);
    await dispatch('read note 5');
    assert.match(spoken.at(-1), /There is no note 5\. You have 1 note/);
  });

  await check('notes: Hindi add/list/read/delete, ambiguous keyword, empty journal', async () => {
    resetBookmarks();
    await dispatch('list notes');
    assert.match(spoken.at(-1), /No notes yet\. Say, add note/);
    await dispatch('open file auth');
    await dispatch('go to line 2');
    await dispatch('नोट जोड़ो टोकन की expiry देखनी है');
    assert.match(spoken.at(-1), /Note 1 saved, src\/auth\.js line 2/);
    await dispatch('note jodo token refresh slow hai');
    assert.match(spoken.at(-1), /Note 2 saved/);
    await dispatch('मेरे नोट');
    assert.match(spoken.at(-1), /2 notes:/);
    await dispatch('is file ke notes');
    assert.match(spoken.at(-1), /2 notes for src\/auth\.js/);
    // Both notes mention token (one in Devanagari text, one Roman):
    // a keyword matching several names them instead of guessing.
    await dispatch('add note token cache idea');
    await dispatch('read note about token');
    assert.match(spoken.at(-1), /"token" matches 2 notes/);
    await dispatch('नोट तीन पढ़ो');
    assert.match(spoken.at(-1), /Note 3.*token cache idea/);
    await dispatch('note teen hatao');
    assert.match(spoken.at(-1), /Deleted note 3: token cache idea\. 2 notes left/);
    await dispatch('note mat hatao');
    assert.match(spoken.at(-1), /don't know that command/);
    assert.equal(bookmarkState.get('blindCoders.notes').length, 2);
    // Bare add teaches the form and journals nothing.
    await dispatch('add a note');
    assert.match(spoken.at(-1), /Say, add note, then your thought/);
    assert.equal(bookmarkState.get('blindCoders.notes').length, 2);
  });

  await check('clipboard: copy line and selection, read back, blank line keeps clipboard', async () => {
    resetBookmarks();
    await dispatch('open file auth');
    await dispatch('go to line 2');
    await dispatch('copy this line');
    assert.equal(clipboardText, '  const token = authenticate(user);');
    assert.match(spoken.at(-1), /Copied line 2:/);
    await dispatch('read clipboard');
    assert.match(spoken.at(-1), /Clipboard, 1 line, 35 characters: const token/);
    currentEditor.selection = new Selection(new Position(0, 9), new Position(0, 14));
    await dispatch('copy selection');
    assert.equal(clipboardText, 'login');
    assert.match(spoken.at(-1), /Copied selection, 1 line, 5 characters: login/);
    // Nothing selected: falls back to the current line, and says so.
    currentEditor.selection = new Selection(new Position(8, 0), new Position(8, 0));
    await dispatch('copy selection');
    assert.equal(clipboardText, 'function logout() {');
    assert.match(spoken.join(' '), /Nothing is selected, so I will copy line 9 instead/);
    // A blank line must not wipe the clipboard.
    FAKE_FILES['/workspace/src/scratch.js'] = Array.from({ length: 8 }, () => '');
    await dispatch('open file scratch');
    await dispatch('copy this line');
    assert.equal(clipboardText, 'function logout() {');
    assert.match(spoken.at(-1), /blank, so I copied nothing/);
  });

  await check('paste: proposes first, no cancels, yes inserts at the cursor', async () => {
    resetBookmarks();
    FAKE_FILES['/workspace/src/scratch.js'] = Array.from({ length: 8 }, () => '');
    clipboardText = 'const pasted = true;';
    await dispatch('open file scratch');
    await dispatch('paste clipboard');
    assert.match(spoken.at(-1), /Clipboard has 1 line, 20 characters: const pasted = true;/);
    assert.match(spoken.at(-1), /Paste it in src\/scratch\.js at line 1\? Say yes to paste, or no to cancel/);
    assert.equal(currentEditor.document._lines[0], '', 'nothing inserted before yes');
    await dispatch('no');
    assert.match(spoken.at(-1), /Paste cancelled/);
    assert.equal(currentEditor.document._lines[0], '');
    await dispatch('paste clipboard');
    await dispatch('yes');
    assert.match(spoken.at(-1), /Pasted 1 line, 20 characters in src\/scratch\.js at line 1/);
    assert.equal(currentEditor.document._lines[0], 'const pasted = true;');
    assert.equal(currentEditor.selection.active.character, 20);
    await dispatch('confirm paste');
    assert.match(spoken.at(-1), /Nothing is waiting to be pasted/);
  });

  await check('paste: stale proposal (file or clipboard changed) inserts nothing', async () => {
    resetBookmarks();
    FAKE_FILES['/workspace/src/scratch.js'] = Array.from({ length: 8 }, () => '');
    clipboardText = 'const stale = 1;';
    await dispatch('open file scratch');
    await dispatch('paste clipboard');
    // The file changes under the proposal.
    await currentEditor.edit((b) => b.insert(new Position(0, 0), '// typed meanwhile\n'));
    await dispatch('yes');
    assert.match(spoken.at(-1), /file changed since I proposed that paste, so I pasted nothing/);
    assert.ok(!currentEditor.document._lines.join('\n').includes('const stale'));
    // The clipboard changes under the proposal.
    await dispatch('paste clipboard');
    clipboardText = 'something else entirely';
    await dispatch('yes');
    assert.match(spoken.at(-1), /clipboard changed since I proposed that paste, so I pasted nothing/);
    assert.ok(!currentEditor.document._lines.join('\n').includes('something else'));
    // Empty clipboard proposes nothing.
    clipboardText = '';
    await dispatch('paste clipboard');
    assert.match(spoken.at(-1), /clipboard is empty/);
    await dispatch('read clipboard');
    assert.match(spoken.at(-1), /clipboard is empty/i);
  });

  await check('bookmarks and clipboard work in hindi and hinglish', async () => {
    resetBookmarks();
    FAKE_FILES['/workspace/src/scratch.js'] = Array.from({ length: 8 }, () => '');
    await dispatch('open file auth');
    await dispatch('go to line 2');
    await dispatch('bookmark lagao naam login');
    assert.match(spoken.at(-1), /Bookmarked "login"/);
    await dispatch('open file math');
    await dispatch('bookmark login par jao');
    assert.equal(currentEditor.document.fileName, '/workspace/src/auth.js');
    assert.equal(currentEditor.selection.active.line, 1);
    await dispatch('yeh line copy karo');
    assert.equal(clipboardText, '  const token = authenticate(user);');
    await dispatch('clipboard mein kya hai');
    assert.match(spoken.at(-1), /Clipboard, 1 line/);
    await dispatch('open file scratch');
    await dispatch('paste karo');
    assert.match(spoken.at(-1), /Say yes to paste/);
    await dispatch('हाँ');
    assert.match(spoken.at(-1), /Pasted 1 line/);
    assert.equal(currentEditor.document._lines[0], '  const token = authenticate(user);');
    await dispatch('बुकमार्क login हटाओ');
    assert.match(spoken.at(-1), /Deleted bookmark "login"/);
  });

  await check('file explorer: list files and folders by voice', async () => {
    await dispatch('list files');
    assert.match(spoken.at(-1), /the project root has 1 folder and \d+ files: folder src, .*package\.json, README\.md/);
    await dispatch('list folders');
    assert.match(spoken.at(-1), /the project root has 1 folder: folder src/);
    await dispatch('list files in src');
    assert.match(spoken.at(-1), /src has 0 folders and \d+ files: auth\.js, auth\.test\.js/);
    await dispatch('list files in nowhere');
    assert.match(spoken.at(-1), /No folder matching "nowhere"/);
    await dispatch('open file auth');
    await dispatch('list files here');
    assert.match(spoken.at(-1), /^src has /);
    // Hindi and Hinglish list the same way.
    await dispatch('फ़ाइलें दिखाओ');
    assert.match(spoken.at(-1), /the project root has/);
    await dispatch('src folder mein files dikhao');
    assert.match(spoken.at(-1), /^src has /);
  });

  await check('file explorer: fuzzy open, ambiguity refused, recent files', async () => {
    resetBookmarks();
    await dispatch('open file read me');
    assert.equal(currentEditor.document.fileName, '/workspace/README.md');
    assert.match(spoken.at(-1), /Opened README\.md/);
    await dispatch('open file auht');
    assert.equal(currentEditor.document.fileName, '/workspace/src/auth.js');
    await dispatch('open file math');
    assert.equal(currentEditor.document.fileName, '/workspace/src/math.js');
    await dispatch('recent files');
    assert.match(spoken.at(-1), /Recent files, most recent first: 1\. src\/math\.js; 2\. src\/auth\.js; 3\. README\.md/);
    await dispatch('open most recent file');
    assert.equal(currentEditor.document.fileName, '/workspace/src/auth.js');
    await dispatch('haal ki files dikhao');
    assert.match(spoken.at(-1), /Recent files/);
    // Two files with the same name: candidates spoken, nothing opened.
    FAKE_FILES['/workspace/lib/index.ts'] = ['export {};'];
    try {
      await dispatch('open file index');
      assert.match(spoken.at(-1), /More than one file matches "index": lib\/index\.ts, src\/index\.ts/);
      assert.equal(currentEditor.document.fileName, '/workspace/src/auth.js');
      await dispatch('open file lib slash index');
      assert.equal(currentEditor.document.fileName, '/workspace/lib/index.ts');
    } finally {
      delete FAKE_FILES['/workspace/lib/index.ts'];
    }
    await dispatch('open file zzzzzz');
    assert.match(spoken.at(-1), /No file matching "zzzzzz"/);
  });

  await check('file explorer: create proposes first, yes creates, no cancels', async () => {
    await dispatch('open file read me');
    await dispatch('create file notes dot md');
    assert.match(spoken.at(-1), /Create notes\.md\? Say yes to create it/);
    assert.equal(FAKE_FILES['/workspace/notes.md'], undefined);
    await dispatch('no');
    assert.match(spoken.at(-1), /Cancelled — creating notes\.md will not happen/);
    assert.equal(FAKE_FILES['/workspace/notes.md'], undefined);
    await dispatch('create file notes dot md');
    await dispatch('yes');
    assert.deepEqual(FAKE_FILES['/workspace/notes.md'], ['']);
    assert.equal(currentEditor.document.fileName, '/workspace/notes.md');
    assert.match(spoken.at(-1), /Opened notes\.md/);
    // Existing files are never overwritten, and no proposal is left.
    await dispatch('create file notes dot md');
    assert.match(spoken.at(-1), /notes\.md already exists, so nothing was created/);
    await dispatch('confirm delete');
    assert.match(spoken.at(-1), /Nothing is waiting for a yes/);
    // A bare name lands beside the active file; the path is read back.
    await dispatch('open file auth');
    await dispatch('create file beside dot md');
    assert.match(spoken.at(-1), /Create src\/beside\.md\?/);
    await dispatch('cancel delete');
    assert.equal(FAKE_FILES['/workspace/src/beside.md'], undefined);
    // Nested create makes its folder too, confirmed in Hindi.
    await dispatch('create file src slash utils slash helper dot ts');
    assert.match(spoken.at(-1), /Create src\/utils\/helper\.ts and its folder src\/utils\?/);
    await dispatch('हाँ');
    assert.ok(FAKE_FILES['/workspace/src/utils/helper.ts']);
    // Escapes are refused before any proposal.
    await dispatch('create file .. slash secret dot txt');
    assert.match(spoken.at(-1), /could leave this project/);
    await dispatch('confirm delete');
    assert.match(spoken.at(-1), /Nothing is waiting/);
    delete FAKE_FILES['/workspace/src/utils/helper.ts'];
  });

  await check('file explorer: rename proposes, keeps extension, refuses clashes', async () => {
    await dispatch('open file math');
    await dispatch('rename this file to arithmetic');
    assert.match(spoken.at(-1), /Rename src\/math\.js to src\/arithmetic\.js\?/);
    assert.ok(FAKE_FILES['/workspace/src/math.js']);
    await dispatch('no');
    assert.ok(FAKE_FILES['/workspace/src/math.js']);
    assert.equal(FAKE_FILES['/workspace/src/arithmetic.js'], undefined);
    await dispatch('rename file math to arithmetic');
    await dispatch('yes');
    assert.equal(FAKE_FILES['/workspace/src/math.js'], undefined);
    assert.ok(FAKE_FILES['/workspace/src/arithmetic.js']);
    assert.equal(currentEditor.document.fileName, '/workspace/src/arithmetic.js');
    // Renaming onto an existing file is refused, nothing moves.
    await dispatch('rename file arithmetic to auth');
    assert.match(spoken.at(-1), /src\/auth\.js already exists, so src\/arithmetic\.js was not renamed/);
    assert.ok(FAKE_FILES['/workspace/src/arithmetic.js']);
    // Restore the fixture name for later checks.
    await dispatch('rename file arithmetic to math');
    await dispatch('yes');
    assert.ok(FAKE_FILES['/workspace/src/math.js']);
  });

  await check('file explorer: delete goes to trash only after yes, folders refused', async () => {
    fileDeleteCalls.length = 0;
    await dispatch('delete folder src');
    assert.match(spoken.at(-1), /will not delete the folder src by voice/);
    await dispatch('delete file notes');
    assert.match(spoken.at(-1), /Delete notes\.md\? It will move to the trash/);
    assert.ok(FAKE_FILES['/workspace/notes.md']);
    await dispatch('mat hatao');
    assert.match(spoken.at(-1), /Cancelled — deleting notes\.md/);
    assert.ok(FAKE_FILES['/workspace/notes.md']);
    await dispatch('delete file notes');
    await dispatch('haan hatao');
    assert.equal(FAKE_FILES['/workspace/notes.md'], undefined);
    assert.match(spoken.at(-1), /Deleted notes\.md\. It is in the trash/);
    assert.equal(fileDeleteCalls.at(-1).options.useTrash, true);
    assert.equal(fileDeleteCalls.at(-1).options.recursive, false);
    // Ambiguous delete targets are never guessed.
    FAKE_FILES['/workspace/lib/index.ts'] = ['export {};'];
    try {
      await dispatch('delete file index');
      assert.match(spoken.at(-1), /More than one file matches "index"/);
      await dispatch('confirm delete');
      assert.match(spoken.at(-1), /Nothing is waiting/);
      assert.ok(FAKE_FILES['/workspace/src/index.ts']);
      assert.ok(FAKE_FILES['/workspace/lib/index.ts']);
    } finally {
      delete FAKE_FILES['/workspace/lib/index.ts'];
    }
    // Unsaved changes block a delete proposal.
    await dispatch('open file auth');
    currentEditor.document.isDirty = true;
    await dispatch('delete this file');
    assert.match(spoken.at(-1), /has unsaved changes/);
    delete currentEditor.document.isDirty;
    assert.ok(FAKE_FILES['/workspace/src/auth.js']);
  });

  await check('file explorer: create and delete in hindi and hinglish', async () => {
    await dispatch('open file read me');
    await dispatch('file banao hindi-notes dot md');
    assert.match(spoken.at(-1), /Create hindi-notes\.md\?/);
    await dispatch('haan banao');
    assert.ok(FAKE_FILES['/workspace/hindi-notes.md']);
    assert.equal(currentEditor.document.fileName, '/workspace/hindi-notes.md');
    await dispatch('yeh file hatao');
    assert.match(spoken.at(-1), /Delete hindi-notes\.md\?/);
    await dispatch('हाँ हटाओ');
    assert.equal(FAKE_FILES['/workspace/hindi-notes.md'], undefined);
    assert.match(spoken.at(-1), /Deleted hindi-notes\.md/);
  });

  await check('session recap: what did i do speaks commands, edits, tests, commits', async () => {
    sessionTracker.reset();
    await dispatch('what did i do');
    assert.match(spoken.at(-1), /nothing yet this session/);
    await dispatch('open file auth');
    await dispatch('dictate hello world');
    await dispatch('save');
    await dispatch('run tests');
    await dispatch('commit this with message recap test');
    assert.match(spoken.at(-1), /Committed: recap test/);
    await dispatch('what did i do');
    const recap = spoken.at(-1);
    assert.match(recap, /Session recap/);
    assert.match(recap, /ran 5 commands/);
    assert.match(recap, /edited 1 file: auth\.js/);
    assert.match(recap, /Saved auth\.js/);
    assert.match(recap, /started tests 1 time/);
    assert.match(recap, /made 1 commit: "recap test"/);
    // Hindi asks the same question.
    await dispatch('maine kya kiya');
    assert.match(spoken.at(-1), /Session recap/);
  });

  await check('repeat that re-speaks the last announcement', async () => {
    sessionTracker.reset();
    await dispatch('repeat that');
    assert.match(spoken.at(-1), /Nothing to repeat yet/);
    await dispatch('open file auth');
    await dispatch('save');
    assert.match(spoken.at(-1), /Saved auth\.js/);
    await dispatch('repeat that');
    assert.equal(spoken.at(-1), 'Saved auth.js.');
    await dispatch('phir se bolo');
    assert.equal(spoken.at(-1), 'Saved auth.js.');
  });

  await check('undo and redo by voice speak where they landed; history lists them', async () => {
    sessionTracker.reset();
    await dispatch('open file auth');
    // A document version that undo does not change = nothing to undo.
    currentEditor.document.version = 5;
    await dispatch('undo');
    assert.ok(calls.executeCommand.includes('undo'));
    assert.match(spoken.at(-1), /Nothing to undo in auth\.js/);
    delete currentEditor.document.version;
    await dispatch('undo');
    assert.match(spoken.at(-1), /Undid the last change in auth\.js, line 1/);
    await dispatch('redo');
    assert.ok(calls.executeCommand.includes('redo'));
    assert.match(spoken.at(-1), /Redid the last change in auth\.js, line 1/);
    await dispatch('undo history');
    assert.match(spoken.at(-1), /Undo history this session, most recent first: redid/);
    assert.match(spoken.at(-1), /undid a change in auth\.js/);
    // Hindi undo is the same editor undo, not diff-hunk undo.
    await dispatch('wapas lo');
    assert.match(spoken.at(-1), /Undid the last change in auth\.js/);
  });

  await check('comments, TODOs and docstrings by voice (english + hindi)', async () => {
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(1, 2), new Position(1, 2));
    await dispatch('add a comment above this line saying fix this later');
    assert.match(spoken.at(-1), /Comment added above, on line 2: fix this later/);
    assert.ok(
      currentEditor.document._lines.join('\n').includes('  // fix this later'),
      'comment landed at the line indent, in JS syntax',
    );
    await dispatch('add a todo fix the token check');
    assert.match(spoken.at(-1), /TODO added above, on line 3: fix the token check/);
    assert.ok(
      currentEditor.document._lines.join('\n').includes('// TODO: fix the token check'),
    );
    const flatAuth = currentEditor.document._lines.join('\n').split('\n');
    currentEditor.document._lines.splice(0, currentEditor.document._lines.length, ...flatAuth);
    currentEditor.document.lineCount = flatAuth.length;
    await dispatch('list todos');
    assert.match(spoken.at(-1), /TODOs? in auth\.js/);
    assert.match(spoken.at(-1), /TODO: fix the token check/);
    // Workspace scope reads the files on disk, with file and line.
    FAKE_FILES['/workspace/src/math.js'].push('// TODO: handle negatives');
    await dispatch('list todos in the workspace');
    assert.match(spoken.at(-1), /TODOs in the workspace/);
    assert.match(spoken.at(-1), /src\/math\.js, line 4: TODO: handle negatives/);
    // JSDoc skeleton for the function under the cursor, real params.
    await dispatch('open file math');
    currentEditor.selection = new Selection(new Position(1, 2), new Position(1, 2));
    await dispatch('add a docstring for this function');
    assert.match(spoken.at(-1), /Docstring skeleton added for add on line 1/);
    assert.match(spoken.at(-1), /2 parameters: a, b/);
    const mathText = currentEditor.document._lines.join('\n');
    assert.ok(mathText.includes('@param a TODO.'));
    assert.ok(mathText.includes('@returns TODO.'));
    // Python docstring goes inside the function; a second is refused.
    await dispatch('open file script');
    currentEditor.document._lines.splice(
      0,
      currentEditor.document._lines.length,
      'def login(user):',
      '    return user',
    );
    currentEditor.document.lineCount = 2;
    currentEditor.selection = new Selection(new Position(1, 4), new Position(1, 4));
    await dispatch('इस फ़ंक्शन के लिए डॉकस्ट्रिंग जोड़ो');
    assert.match(spoken.at(-1), /Docstring skeleton added for login on line 2/);
    const pyText = currentEditor.document._lines.join('\n');
    assert.ok(pyText.includes('"""TODO: describe login.'));
    assert.ok(pyText.includes('user: TODO.'));
    await dispatch('docstring jodo');
    assert.match(spoken.at(-1), /login already has a docstring/);
    // Hindi TODO add + list drive the same handlers.
    await dispatch('टूडू जोड़ो टोकन जाँच ठीक करो');
    assert.match(spoken.at(-1), /TODO added above/);
    assert.ok(
      currentEditor.document._lines.join('\n').includes('# TODO: टोकन जाँच ठीक करो'),
      'python TODO uses # syntax',
    );
    const flatPy = currentEditor.document._lines.join('\n').split('\n');
    currentEditor.document._lines.splice(0, currentEditor.document._lines.length, ...flatPy);
    currentEditor.document.lineCount = flatPy.length;
    await dispatch('mere todo padho');
    assert.match(spoken.at(-1), /TODOs? in script\.py/);
  });

  await check('selection and line editing by voice (english + hindi)', async () => {
    await dispatch('open file auth');
    const resetAuth = () => {
      currentEditor.document._lines.splice(
        0,
        currentEditor.document._lines.length,
        'function login(user) {',
        '  const token = authenticate(user);',
        '  if (!token) {',
        '    throw new Error("no token");',
        '  }',
        '  return token;',
        '}',
      );
      currentEditor.document.lineCount = 7;
    };
    resetAuth();
    // Select line / function (symbol provider) / block (brace scan).
    currentEditor.selection = new Selection(new Position(1, 2), new Position(1, 2));
    await dispatch('select this line');
    assert.match(spoken.at(-1), /Selected line 2: const token/);
    assert.equal(currentEditor.selection.start.line, 1);
    assert.equal(currentEditor.selection.end.line, 1);
    await dispatch('select this function');
    assert.match(spoken.at(-1), /Selected function login, lines 1 to 7, 7 lines/);
    currentEditor.selection = new Selection(new Position(3, 4), new Position(3, 4));
    await dispatch('select this block');
    assert.match(spoken.at(-1), /Selected the block, lines 3 to 5, 3 lines/);
    // Duplicate selects the copy; delete reads it back and waits.
    currentEditor.selection = new Selection(new Position(1, 2), new Position(1, 2));
    await dispatch('duplicate this line');
    assert.match(spoken.at(-1), /Duplicated line 2\. The copy is on line 3 and is selected/);
    // The fake editor keeps an inserted newline inside one _lines
    // entry; flatten it the way the real editor stores the lines.
    const flatDup = currentEditor.document._lines.join('\n').split('\n');
    currentEditor.document._lines.splice(0, currentEditor.document._lines.length, ...flatDup);
    currentEditor.document.lineCount = flatDup.length;
    assert.equal(currentEditor.document._lines[2], '  const token = authenticate(user);');
    assert.equal(currentEditor.document.lineCount, 8);
    await dispatch('delete this line');
    assert.match(spoken.at(-1), /Delete line 3: const token = authenticate\(user\);.*Say yes/);
    assert.equal(currentEditor.document.lineCount, 8, 'nothing deleted before yes');
    await dispatch('no');
    assert.match(spoken.at(-1), /Kept line 3\. Nothing was deleted/);
    assert.equal(currentEditor.document.lineCount, 8);
    await dispatch('delete this line');
    await dispatch('yes');
    assert.match(spoken.at(-1), /Deleted line 3: const token/);
    assert.equal(currentEditor.document.lineCount, 7);
    // Move down, then back up; selection follows the line.
    currentEditor.selection = new Selection(new Position(1, 2), new Position(1, 2));
    await dispatch('move this line down');
    assert.match(spoken.at(-1), /Moved line 2 down\. Now on line 3/);
    assert.equal(currentEditor.document._lines[2], '  const token = authenticate(user);');
    await dispatch('move this line up');
    assert.match(spoken.at(-1), /Moved line 3 up\. Now on line 2/);
    assert.equal(currentEditor.document._lines[1], '  const token = authenticate(user);');
    // Edge of file: nowhere to move.
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('move this line up');
    assert.match(spoken.at(-1), /Already at the top of the file/);
    // Comment toggle in JS syntax, Hindi toggles it back.
    currentEditor.selection = new Selection(new Position(1, 2), new Position(1, 2));
    await dispatch('toggle comment');
    assert.match(spoken.at(-1), /Commented out line 2/);
    assert.equal(currentEditor.document._lines[1], '  // const token = authenticate(user);');
    await dispatch('कमेंट टॉगल करो');
    assert.match(spoken.at(-1), /Uncommented line 2/);
    assert.equal(currentEditor.document._lines[1], '  const token = authenticate(user);');
    // Indent / outdent in Hindi.
    await dispatch('इंडेंट करो');
    assert.match(spoken.at(-1), /Indented line 2 by one level/);
    assert.equal(currentEditor.document._lines[1], '    const token = authenticate(user);');
    await dispatch('इंडेंट घटाओ');
    assert.match(spoken.at(-1), /Outdented line 2 by one level/);
    assert.equal(currentEditor.document._lines[1], '  const token = authenticate(user);');
    // Hindi select + delete, confirmed with a bare Hindi yes.
    currentEditor.selection = new Selection(new Position(5, 2), new Position(5, 2));
    await dispatch('यह लाइन चुनो');
    assert.match(spoken.at(-1), /Selected line 6: return token;/);
    await dispatch('यह लाइन हटाओ');
    assert.match(spoken.at(-1), /Delete line 6: return token;/);
    await dispatch('हाँ');
    assert.match(spoken.at(-1), /Deleted line 6: return token;/);
    assert.equal(currentEditor.document.lineCount, 6);
    // Python: indentation block, and function fallback (no symbols).
    await dispatch('open file script');
    currentEditor.document._lines.splice(
      0,
      currentEditor.document._lines.length,
      'def login(user):',
      '    token = authenticate(user)',
      '    if not token:',
      '        raise ValueError("no token")',
      '    return token',
    );
    currentEditor.document.lineCount = 5;
    currentEditor.selection = new Selection(new Position(3, 8), new Position(3, 8));
    await dispatch('yeh block chuno');
    assert.match(spoken.at(-1), /Selected the block, lines 3 to 4, 2 lines/);
    await dispatch('select this function');
    assert.match(spoken.at(-1), /Selected function login, lines 1 to 5, 5 lines/);
    // Comment toggle uses # in Python.
    currentEditor.selection = new Selection(new Position(1, 4), new Position(1, 4));
    await dispatch('comment out this line');
    assert.equal(currentEditor.document._lines[1], '    # token = authenticate(user)');
  });

  await check('tabs and windows by voice: list, switch, close, split (english + hindi)', async () => {
    resetTabGroups([
      { path: '/workspace/src/auth.js' },
      { path: '/workspace/src/index.ts', dirty: true },
      { path: '/workspace/README.md' },
    ], 1);
    await dispatch('list open tabs');
    assert.match(spoken.at(-1), /3 tabs open\. Tab 1: auth\.js, active/);
    assert.match(spoken.at(-1), /Tab 2: index\.ts, unsaved changes/);
    assert.match(spoken.at(-1), /Tab 3: README\.md/);
    // Switch by name and by number, landing read back each time.
    await dispatch('switch to tab index');
    assert.match(spoken.at(-1), /index\.ts, tab 2 of 3, unsaved changes\./);
    assert.equal(currentEditor.document.fileName, '/workspace/src/index.ts');
    await dispatch('switch to tab 3');
    assert.match(spoken.at(-1), /README\.md, tab 3 of 3\./);
    await dispatch('next tab');
    assert.match(spoken.at(-1), /auth\.js, tab 1 of 3\./, 'next wraps');
    await dispatch('previous tab');
    assert.match(spoken.at(-1), /README\.md, tab 3 of 3\./, 'previous wraps');
    await dispatch('switch to tab 9');
    assert.match(spoken.at(-1), /There is no tab 9\. 3 tabs are open/);
    await dispatch('switch to tab nope');
    assert.match(spoken.at(-1), /No open tab matches "nope"/);
    // Closing a clean tab is immediate.
    await dispatch('close tab readme');
    assert.match(spoken.at(-1), /Closed README\.md\. 2 tabs left/);
    // Closing the unsaved tab asks first; no keeps it, yes discards.
    await dispatch('close tab index');
    assert.match(spoken.at(-1), /index\.ts has unsaved changes/);
    assert.match(spoken.at(-1), /Say yes to close without saving, or no/);
    await dispatch('no');
    assert.match(spoken.at(-1), /Kept index\.ts open/);
    await dispatch('list open tabs');
    assert.match(spoken.at(-1), /2 tabs open/);
    await dispatch('close tab 2');
    assert.match(spoken.at(-1), /index\.ts has unsaved changes/);
    await dispatch('yes');
    assert.match(spoken.at(-1), /Closed index\.ts without saving\. 1 tab left, now on auth\.js\./);
    assert.ok(
      calls.executeCommand.includes('workbench.action.revertAndCloseActiveEditor'),
      'discard went through revert-and-close, not the visual dialog',
    );
    // The old close-editor phrase gets the same unsaved guard.
    resetTabGroups([
      { path: '/workspace/src/auth.js', dirty: true },
      { path: '/workspace/src/math.js' },
    ], 1);
    await dispatch('close editor');
    assert.match(spoken.at(-1), /auth\.js has unsaved changes/);
    await dispatch('cancel close tab');
    assert.match(spoken.at(-1), /Kept auth\.js open/);
    // Split, list across groups, focus the other group.
    await dispatch('split editor');
    assert.match(spoken.at(-1), /Split the editor to the right\. 2 editor groups now, auth\.js active in group 2/);
    await dispatch('list open tabs');
    assert.match(spoken.at(-1), /3 tabs open in 2 editor groups/);
    assert.match(spoken.at(-1), /Tab 3: src\/auth\.js, group 2, active, unsaved changes/);
    await dispatch('focus the other editor group');
    assert.match(spoken.at(-1), /Group 1 of 2: auth\.js, tab 1 of 3, group 1/);
    await dispatch('split editor down');
    assert.match(spoken.at(-1), /Split the editor down\. 3 editor groups now/);
    // Hindi drives the same handlers.
    resetTabGroups([
      { path: '/workspace/src/auth.js' },
      { path: '/workspace/src/math.js' },
    ], 1);
    await dispatch('खुली फ़ाइलें दिखाओ');
    assert.match(spoken.at(-1), /2 tabs open/);
    await dispatch('टैब 2 पर जाओ');
    assert.match(spoken.at(-1), /math\.js, tab 2 of 2\./);
    await dispatch('agla tab');
    assert.match(spoken.at(-1), /auth\.js, tab 1 of 2\./);
    await dispatch('editor baanto');
    assert.match(spoken.at(-1), /Split the editor to the right/);
    await dispatch('dusre editor par jao');
    assert.match(spoken.at(-1), /Group 1 of 2/);
    await dispatch('math tab band karo');
    assert.match(spoken.at(-1), /Closed math\.js/);
  });

  await check('AI selection explain and preview-confirm flows (mocked provider, english + hindi)', async () => {
    // Fresh copies: earlier checks edited these files in place.
    FAKE_FILES['/workspace/src/auth.js'] = [
      'function login(user) {',
      '  const token = authenticate(user);',
      '  if (!token) {',
      '    throw new Error("no token");',
      '  }',
      '  return token;',
      '}',
    ];
    FAKE_FILES['/workspace/src/math.js'] = [
      'function add(a, b) {',
      '  return a + b;',
      '}',
    ];
    delete FAKE_FILES['/workspace/src/math.test.js'];
    const museSecrets = { get: async (name) => (name === 'blindCoders.museApiKey' ? 'test-muse-key' : undefined) };
    const originalFetch = globalThis.fetch;
    let requests = 0;
    globalThis.fetch = async (_url, init) => {
      requests += 1;
      const body = JSON.parse(init.body);
      if (/^Explain what this code does/.test(body.instructions)) {
        assert.equal(body.input, 'const token = authenticate(user);');
        return new Response(JSON.stringify({
          output_text: 'It asks authenticate for a token and saves it.',
        }));
      }
      if (/^Simplify this code/.test(body.instructions)) {
        return new Response(JSON.stringify({
          output_text: JSON.stringify({
            summary: 'Throws in one line when there is no token.',
            newText: '  if (!token) throw new Error("no token");',
          }),
        }));
      }
      if (/^Add error handling/.test(body.instructions)) {
        return new Response(JSON.stringify({
          output_text: JSON.stringify({
            summary: 'Wrapped login in try catch and rethrows.',
            newText: [
              'function login(user) {',
              '  try {',
              '    const token = authenticate(user);',
              '    if (!token) {',
              '      throw new Error("no token");',
              '    }',
              '    return token;',
              '  } catch (err) {',
              '    console.error(err);',
              '    throw err;',
              '  }',
              '}',
            ].join('\n'),
          }),
        }));
      }
      if (/^Generate tests for the function add/.test(body.instructions)) {
        return new Response(JSON.stringify({
          output_text: "import test from 'node:test';\ntest('add adds', () => {});\ntest('add handles zero', () => {});",
        }));
      }
      throw new Error(`Unexpected mocked request: ${body.instructions}`);
    };
    try {
      await dispatch('open file auth');
      // Explain needs a selection; without one nothing is sent.
      currentEditor.selection = new Selection(new Position(1, 2), new Position(1, 2));
      await dispatch('explain the selection', { museSecrets });
      assert.match(spoken.at(-1), /Nothing is selected/);
      assert.equal(requests, 0);
      // Explain the selection, named by line.
      currentEditor.selection = new Selection(new Position(1, 2), new Position(1, 37));
      await dispatch('explain the selection', { museSecrets });
      assert.match(spoken.at(-1), /Selected code, line 2\. It asks authenticate/);

      // Simplify previews only; a bare yes applies it.
      currentEditor.selection = new Selection(new Position(2, 0), new Position(4, 3));
      await dispatch('simplify the selection', { museSecrets });
      assert.match(spoken.at(-1), /Preview, simplified code: Throws in one line/);
      assert.match(spoken.at(-1), /3 lines become 1 line/);
      assert.match(spoken.at(-1), /Nothing is changed yet/);
      assert.equal(currentEditor.document._lines[2], '  if (!token) {');
      await dispatch('yes', { museSecrets });
      assert.match(spoken.at(-1), /Applied the simplified code preview/);
      assert.equal(
        currentEditor.document._lines[2],
        '  if (!token) throw new Error("no token");',
      );

      // Hindi simplify previews the same way; Hindi no cancels it.
      currentEditor.selection = new Selection(new Position(2, 0), new Position(2, 41));
      await dispatch('सेलेक्शन आसान करो', { museSecrets });
      assert.match(spoken.at(-1), /Preview, simplified code/);
      await dispatch('नहीं', { museSecrets });
      assert.match(spoken.at(-1), /AI preview cancelled \(simplified code\)/);
      assert.equal(
        currentEditor.document._lines[2],
        '  if (!token) throw new Error("no token");',
      );

      // Error handling targets the function at the cursor; cancel
      // changes nothing, a fresh preview plus confirm applies.
      await dispatch('open file auth');
      currentEditor.selection = new Selection(new Position(1, 2), new Position(1, 2));
      await dispatch('add error handling', { museSecrets });
      assert.match(spoken.at(-1), /Preview, error handling: Wrapped login/);
      assert.equal(currentEditor.document._lines[1], '  const token = authenticate(user);');
      await dispatch('cancel preview', { museSecrets });
      assert.match(spoken.at(-1), /AI preview cancelled \(error handling\)/);
      await dispatch('add error handling', { museSecrets });
      assert.match(spoken.at(-1), /Preview, error handling/);
      // Editing the previewed code drops the preview at confirm.
      currentEditor.document._lines[1] = '  const token = authenticate(other);';
      await dispatch('confirm preview', { museSecrets });
      assert.match(spoken.at(-1), /has changed since it was made/);
      assert.match(spoken.at(-1), /dropped without changing anything/);
      currentEditor.document._lines[1] = '  const token = authenticate(user);';
      await dispatch('add error handling', { museSecrets });
      await dispatch('confirm preview', { museSecrets });
      assert.match(spoken.at(-1), /Applied the error handling preview/);
      assert.ok(currentEditor.document._lines.join('\n').includes('} catch (err) {'));

      // Generated tests preview writes nothing until confirm.
      await dispatch('open file math');
      currentEditor.selection = new Selection(new Position(1, 2), new Position(1, 2));
      await dispatch('preview tests for this function', { museSecrets });
      assert.match(spoken.at(-1), /Preview, generated tests: Muse wrote tests for add, 2 test cases/);
      assert.match(spoken.at(-1), /Nothing is written yet/);
      assert.equal(FAKE_FILES['/workspace/src/math.test.js'], undefined);
      await dispatch('confirm preview', { museSecrets });
      assert.match(spoken.at(-1), /Tests for add written to math\.test\.js/);
      assert.match(FAKE_FILES['/workspace/src/math.test.js'].join('\n'), /add handles zero/);
      // An existing test file is never previewed over or overwritten.
      await dispatch('open file math');
      currentEditor.selection = new Selection(new Position(1, 2), new Position(1, 2));
      await dispatch('preview tests for this function', { museSecrets });
      assert.match(spoken.at(-1), /already exist in math\.test\.js, so there is nothing to preview/);
      await dispatch('confirm preview', { museSecrets });
      assert.match(spoken.at(-1), /Nothing to confirm — no AI preview is waiting/);
      delete FAKE_FILES['/workspace/src/math.test.js'];
    } finally {
      globalThis.fetch = originalFetch;
    }
  });


  await check('guided tutorial: start, step, practice, progress, restart', async () => {
    resetTutorial();
    resetBookmarks();
    await dispatch('next lesson');
    assert.match(spoken.at(-1), /No tutorial is in progress/);
    await dispatch('tutorial progress');
    assert.match(spoken.at(-1), /9 short lessons: talking to Blind Coders, light mode and large text/);

    await dispatch('start tutorial');
    assert.match(spoken.at(-1), /Starting the guided tutorial/);
    assert.match(spoken.at(-1), /Lesson 1 of 9: talking to Blind Coders/);
    assert.match(spoken.at(-1), /Practice: say "help"/);

    // Saying the practice phrase counts, after its own readback.
    await dispatch('help');
    assert.match(spoken.at(-2), /I can help with:/);
    assert.match(spoken.at(-1), /Practice done for lesson 1, talking to Blind Coders/);

    await dispatch('next lesson');
    assert.match(spoken.at(-1), /Lesson 2 of 9: light mode and large text/);
    const saved = tutorialState.get('blindCoders.tutorial.v1');
    assert.equal(saved.currentIndex, 1);
    assert.deepEqual(saved.completed, ['talking']);
    assert.deepEqual(saved.practiced, ['talking']);

    // Resuming speaks the current lesson, not lesson 1.
    await dispatch('start tutorial');
    assert.match(spoken.at(-1), /Resuming the guided tutorial/);
    assert.match(spoken.at(-1), /Lesson 2 of 9/);

    await dispatch('light mode');
    assert.match(spoken.at(-1), /Practice done for lesson 2, light mode and large text/);

    await dispatch('previous lesson');
    assert.match(spoken.at(-1), /Lesson 1 of 9/);
    await dispatch('previous lesson');
    assert.match(spoken.at(-1), /first lesson already/);
    await dispatch('repeat lesson');
    assert.match(spoken.at(-1), /Lesson 1 of 9: talking to Blind Coders/);
    await dispatch('tutorial practice');
    assert.match(spoken.at(-1), /^Practice: say "help"\./);
    await dispatch('tutorial progress');
    assert.match(spoken.at(-1), /lesson 1 of 9, talking to Blind Coders/);
    assert.match(spoken.at(-1), /1 of 9 lessons completed, 2 practice prompts done/);

    await dispatch('restart tutorial');
    assert.match(spoken.at(-1), /Restarting the guided tutorial/);
    assert.match(spoken.at(-1), /Lesson 1 of 9/);
    await dispatch('tutorial progress');
    assert.match(spoken.at(-1), /0 of 9 lessons completed, 0 practice prompts done/);
  });

  await check('guided tutorial: bookmarks, errors, git lessons finish it', async () => {
    resetTutorial();
    resetBookmarks();
    await dispatch('open file auth');
    await dispatch('start tutorial');
    for (let i = 0; i < 5; i++) await dispatch('next lesson');
    assert.match(spoken.at(-1), /Lesson 6 of 9: bookmarks/);
    await dispatch('bookmark this line named practice');
    assert.match(spoken.at(-1), /Practice done for lesson 6, bookmarks/);
    assert.equal(bookmarkState.get('blindCoders.bookmarks').length, 1);
    await dispatch('delete bookmark practice');
    assert.match(spoken.at(-1), /Deleted bookmark "practice"/);

    await dispatch('next lesson');
    assert.match(spoken.at(-1), /Lesson 7 of 9: errors/);
    await dispatch('list errors');
    assert.match(spoken.at(-1), /Practice done for lesson 7, errors/);

    await dispatch('next lesson');
    assert.match(spoken.at(-1), /Lesson 8 of 9: git/);
    await dispatch('what changed');
    assert.match(spoken.at(-1), /Practice done for lesson 8, git/);

    await dispatch('next lesson');
    assert.match(spoken.at(-1), /Lesson 9 of 9: Hindi and stopping/);
    assert.match(spoken.at(-1), /next lesson" to finish/);
    await dispatch('stop speaking');
    assert.match(spoken.at(-1), /Practice done for lesson 9, Hindi and stopping/);
    await dispatch('next lesson');
    assert.match(spoken.at(-1), /Tutorial finished/);
    assert.match(spoken.at(-1), /did 4 of 9 practice prompts/);
    await dispatch('start tutorial');
    assert.match(spoken.at(-1), /finished all 9 tutorial lessons/);
    resetTutorial();
  });

  await check('guided tutorial works in hindi and hinglish', async () => {
    resetTutorial();
    await dispatch('ट्यूटोरियल शुरू करो');
    assert.match(spoken.at(-1), /Lesson 1 of 9: talking to Blind Coders/);
    await dispatch('अगला पाठ');
    assert.match(spoken.at(-1), /Lesson 2 of 9: light mode and large text/);
    await dispatch('pichla lesson');
    assert.match(spoken.at(-1), /Lesson 1 of 9/);
    await dispatch('practice batao');
    assert.match(spoken.at(-1), /^Practice: say "help"\./);
    await dispatch('tutorial ki pragati');
    assert.match(spoken.at(-1), /lesson 1 of 9/);
    await dispatch('ट्यूटोरियल फिर से शुरू करो');
    assert.match(spoken.at(-1), /Restarting the guided tutorial/);
    resetTutorial();
  });

  await check('multi-cursor by voice: add above/below, occurrences, count, collapse (english + hindi)', async () => {
    await dispatch('open file auth');
    currentEditor.document._lines.splice(
      0,
      currentEditor.document._lines.length,
      'function login(user) {',
      '  const token = authenticate(user);',
      '  if (!token) {',
      '    throw new Error("no token");',
      '  }',
      '  return token;',
      '}',
    );
    currentEditor.document.lineCount = 7;
    // Bare occurrences: the word at the cursor, whole-word match.
    currentEditor.selection = new Selection(new Position(1, 10), new Position(1, 10));
    currentEditor.selections = [currentEditor.selection];
    await dispatch('select all occurrences');
    assert.equal(currentEditor.selections.length, 4);
    assert.match(spoken.at(-1), /Selected 4 occurrences of token, one cursor on each/);
    await dispatch('how many cursors');
    assert.match(spoken.at(-1), /4 cursors, on lines 2, 3, 4 and 6\. Each one has text selected/);
    await dispatch('collapse cursors');
    assert.equal(currentEditor.selections.length, 1);
    assert.match(spoken.at(-1), /Collapsed 4 cursors to one, on line 2/);
    // Add below copies the selection span and keeps extending.
    await dispatch('add cursor below');
    assert.equal(currentEditor.selections.length, 2);
    assert.match(spoken.at(-1), /Added a cursor below, on line 3.*2 cursors now/);
    await dispatch('add cursor below');
    assert.equal(currentEditor.selections.length, 3);
    assert.match(spoken.at(-1), /Added a cursor below, on line 4.*3 cursors now/);
    await dispatch('कितने कर्सर हैं');
    assert.match(spoken.at(-1), /3 cursors, on lines 2, 3 and 4/);
    // Add above stacks past the topmost; the file edge refuses aloud.
    await dispatch('add cursor above');
    assert.equal(currentEditor.selections.length, 4);
    assert.match(spoken.at(-1), /Added a cursor above, on line 1.*4 cursors now/);
    await dispatch('add cursor above');
    assert.equal(currentEditor.selections.length, 4);
    assert.match(spoken.at(-1), /Already at the top of the file/);
    await dispatch('कर्सर एक करो');
    assert.equal(currentEditor.selections.length, 1);
    assert.match(spoken.at(-1), /Collapsed 4 cursors to one, on line 2/);
    // No word at the cursor: honest refusal, selections untouched.
    currentEditor.selection = new Selection(new Position(6, 0), new Position(6, 0));
    currentEditor.selections = [currentEditor.selection];
    await dispatch('select all occurrences');
    assert.match(spoken.at(-1), /No word at the cursor/);
    assert.equal(currentEditor.selections.length, 1);
    // A selection with a single occurrence says so.
    currentEditor.selection = new Selection(new Position(0, 9), new Position(0, 14));
    currentEditor.selections = [currentEditor.selection];
    await dispatch('select all occurrences');
    assert.match(spoken.at(-1), /Only one occurrence of login, on line 1/);
    // Hinglish add + collapse.
    await dispatch('neeche cursor jodo');
    assert.equal(currentEditor.selections.length, 2);
    await dispatch('baaki cursor hatao');
    assert.equal(currentEditor.selections.length, 1);
    assert.match(spoken.at(-1), /Collapsed 2 cursors to one, on line 1/);
  });

  await check('project summary: languages, lines, TODOs, errors, branch, tests, dependencies (english + hindi)', async () => {
    fakeGitRepo.state.HEAD.name = 'main';
    FAKE_FILES['/workspace/src/summary-todo.ts'] = [
      '// TODO: summary fixture',
      'export const summaryFixture = 1;',
    ];
    FAKE_FILES['/workspace/package.json'] = [
      JSON.stringify({
        name: 'demo-app',
        dependencies: { react: '^19.0.0' },
        devDependencies: { typescript: '^5.0.0' },
        scripts: { test: 'node --test' },
      }),
    ];
    await dispatch('project summary');
    const english = spoken.at(-1);
    assert.match(english, /Project summary for demo-app\./);
    assert.match(english, /\d+ files, \d+ lines in total/);
    assert.match(english, /Languages: .*TypeScript \d+ files?, \d+ lines? \(\d+%\)/);
    assert.match(english, /[1-9]\d* TODO/);
    // The diagnostics stub is fixed: 3 errors in 2 files, 1 warning.
    assert.match(english, /3 errors in 2 files and 1 warning\./);
    assert.match(english, /On git branch main\./);
    assert.match(english, /\d+ test files?, and package\.json has a test script\./);
    assert.match(english, /1 dependency declared in package\.json: react, plus 1 dev dependency\./);
    assert.match(english, /largest file is \S+ at \d+ lines/);
    // Asked in Hindi, the same report is spoken back in Hindi.
    await dispatch('प्रोजेक्ट का सारांश');
    assert.match(spoken.at(-1), /प्रोजेक्ट demo-app का सारांश।/);
    assert.match(spoken.at(-1), /भाषाएँ: .*TypeScript/);
    assert.match(spoken.at(-1), /Git branch main है।/);
    assert.match(spoken.at(-1), /package\.json में 1 dependencies: react/);
    await dispatch('project summary sunao');
    assert.match(spoken.at(-1), /प्रोजेक्ट demo-app का सारांश।/);
    // Neighbouring asks are not hijacked.
    await dispatch('summarize this file');
    assert.doesNotMatch(spoken.at(-1), /Project summary for/);
  });

  await check('folding: function/block/all, spoken list, hindi (english + hindi)', async () => {
    const foldCalls = () =>
      calls.executeCommand.filter((c) => c === 'editor.fold').length;
    // Earlier checks edit auth.js; folding ranges are line-exact, so
    // start from the pristine fixture the provider stub describes.
    FAKE_FILES['/workspace/src/auth.js'] = [...AUTH_LINES];
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(1, 0), new Position(1, 0));
    await dispatch('fold this function');
    assert.match(spoken.at(-1), /^Folded function login, lines 1 to 6, 5 lines hidden\.$/);
    assert.equal(currentEditor.selection.active.line, 0);
    assert.ok(calls.executeCommand.includes('editor.fold'));
    // Folding again says so instead of folding the parent region.
    const before = foldCalls();
    await dispatch('fold this function');
    assert.match(spoken.at(-1), /already folded/);
    assert.equal(foldCalls(), before);
    await dispatch('what is folded');
    assert.match(spoken.at(-1), /^1 region folded by voice in auth\.js: function login/);
    await dispatch('unfold this function');
    assert.match(spoken.at(-1), /^Unfolded function login/);
    assert.ok(calls.executeCommand.includes('editor.unfold'));

    // Block at the cursor, then toggle it back open from its header.
    currentEditor.selection = new Selection(new Position(3, 0), new Position(3, 0));
    await dispatch('fold this block');
    assert.match(spoken.at(-1), /^Folded if \(!token\), lines 3 to 4, 1 line hidden\.$/);
    await dispatch('toggle fold');
    assert.match(spoken.at(-1), /^Unfolded if \(!token\)/);

    // Named function from elsewhere in the file.
    await dispatch('fold function logout');
    assert.match(spoken.at(-1), /^Folded function logout, lines 9 to 10, 1 line hidden\.$/);
    assert.equal(currentEditor.selection.active.line, 8);

    await dispatch('fold all');
    assert.match(spoken.at(-1), /^Folded all 3 regions in auth\.js\./);
    assert.ok(calls.executeCommand.includes('editor.foldAll'));
    await dispatch('क्या फोल्ड है');
    assert.match(spoken.at(-1), /auth\.js में आवाज़ से 3 हिस्से फोल्ड हैं/);
    assert.match(spoken.at(-1), /function login, लाइन 1 से 6/);
    await dispatch('सब खोलो');
    assert.match(spoken.at(-1), /auth\.js में सब खोला: 3 हिस्से खुले।/);
    assert.ok(calls.executeCommand.includes('editor.unfoldAll'));
    await dispatch('what is folded');
    assert.match(spoken.at(-1), /Nothing is folded by voice in auth\.js/);

    // Hinglish asks are answered in Hindi.
    currentEditor.selection = new Selection(new Position(1, 0), new Position(1, 0));
    await dispatch('is function ko fold karo');
    assert.match(spoken.at(-1), /^फोल्ड किया: function login, लाइन 1 से 6/);
    await dispatch('sab unfold karo');
    assert.match(spoken.at(-1), /सब खोला: 1 हिस्सा खुला।/);

    // A negated ask never folds, and help teaches the phrases.
    const foldsBeforeNegation = foldCalls();
    await dispatch('do not fold this function');
    assert.equal(foldCalls(), foldsBeforeNegation);
    await dispatch('help with folding');
    assert.match(spoken.at(-1), /fold this function/);
    assert.match(spoken.at(-1), /what is folded/);
  });
  await check('hover/definition/references: spoken F12 family (english + hindi)', async () => {
    // An earlier rename check rewrote login -> signin in this fixture.
    FAKE_FILES['/workspace/src/index.ts'] = [
      'import { login } from "./auth";',
      'login("siddhant");',
    ];
    await dispatch('open file auth');
    // Cursor on the word "login" in "function login(user) {".
    currentEditor.selection = new Selection(new Position(0, 10), new Position(0, 10));
    await dispatch('what type is this');
    assert.match(
      spoken.at(-1),
      /login\. Type: function login\(user: string\): string\. Docs: Logs a user in and returns a token\./,
    );
    // Peek reads the definition in place: cursor and file unmoved.
    await dispatch('peek definition');
    assert.match(spoken.at(-1), /Peek at the definition of login, auth\.js line 1/);
    assert.match(spoken.at(-1), /Line 1: function login\(user\) \{/);
    assert.match(spoken.at(-1), /still where you were/);
    assert.equal(currentEditor.selection.active.line, 0);
    assert.equal(currentEditor.selection.active.character, 10);
    // References: definition named apart, each use with its line.
    await dispatch('find references');
    assert.match(spoken.at(-1), /login has 1 reference in 1 file/);
    assert.match(spoken.at(-1), /plus its definition in auth\.js, line 1/);
    assert.match(spoken.at(-1), /index\.ts, line 2: login\("siddhant"\);/);
    // Go to definition jumps and speaks the landing place.
    currentEditor.selection = new Selection(new Position(8, 10), new Position(8, 10));
    await dispatch('go to definition of login');
    assert.match(spoken.at(-1), /Jumped to the definition of login: auth\.js, line 1\./);
    assert.equal(currentEditor.document.fileName, '/workspace/src/auth.js');
    assert.equal(currentEditor.selection.active.line, 0);
    // Hindi asks get Hindi answers.
    currentEditor.selection = new Selection(new Position(0, 10), new Position(0, 10));
    await dispatch('होवर बताओ');
    assert.match(spoken.at(-1), /login। Type: function login/);
    await dispatch('references dikhao');
    assert.match(spoken.at(-1), /login के 1 references हैं/);
    await dispatch('definition ki jhalak dikhao');
    assert.match(spoken.at(-1), /झलक/);
    await dispatch('डेफिनिशन पर जाओ');
    assert.match(spoken.at(-1), /definition पर पहुँच गए: auth\.js, line 1/);
    // Neighbours keep their intents.
    await dispatch('where is this used');
    assert.match(spoken.at(-1), /login is used in 1 place/);
  });


  await check('structural selection: matching bracket, inside/including, expand/shrink (english + hindi)', async () => {
    FAKE_FILES['/workspace/src/auth.js'] = [...AUTH_LINES];
    await dispatch('open file auth');
    // Inside the authenticate(user) parentheses on line 2.
    currentEditor.selection = new Selection(new Position(1, 30), new Position(1, 30));
    await dispatch('select inside parentheses');
    assert.match(spoken.at(-1), /^Selected inside the parentheses, line 2, 4 characters: user\.$/);
    assert.equal(currentEditor.selection.start.character, 29);
    assert.equal(currentEditor.selection.end.character, 33);
    await dispatch('select including brackets');
    assert.match(spoken.at(-1), /^Selected including the parentheses, line 2, 6 characters: \(user\)\.$/);
    // The enclosing braces are the function body.
    await dispatch('select inside braces');
    assert.match(spoken.at(-1), /^Selected inside the braces, lines 1 to 6, \d+ characters:/);
    // Quotes are a pair of their own; parentheses around them still answer.
    currentEditor.selection = new Selection(new Position(3, 23), new Position(3, 23));
    await dispatch('select inside quotes');
    assert.match(spoken.at(-1), /^Selected inside the quotes, line 4, 8 characters: no token\.$/);
    await dispatch('select inside parentheses');
    assert.match(spoken.at(-1), /^Selected inside the parentheses, line 4, 10 characters: "no token"\.$/);
    // Matching bracket jumps both ways and speaks the landing.
    currentEditor.selection = new Selection(new Position(0, 14), new Position(0, 14));
    await dispatch('go to matching bracket');
    assert.match(spoken.at(-1), /^Matching closing parenthesis, line 1, column 20: function login\(user\) \{$/);
    assert.equal(currentEditor.selection.active.character, 19);
    await dispatch('go to matching bracket');
    assert.match(spoken.at(-1), /^Matching opening parenthesis, line 1, column 15:/);
    assert.equal(currentEditor.selection.active.character, 14);
    // Honest refusals: not on a bracket, and no pair around the cursor.
    currentEditor.selection = new Selection(new Position(0, 10), new Position(0, 10));
    await dispatch('go to matching bracket');
    assert.match(spoken.at(-1), /not on a bracket/);
    assert.equal(currentEditor.selection.active.character, 10);
    currentEditor.selection = new Selection(new Position(7, 3), new Position(7, 3));
    await dispatch('select inside brackets');
    assert.match(spoken.at(-1), /no brackets or quotes around the cursor/);
    // Expand walks the ladder rung by rung, each spoken; shrink retraces.
    currentEditor.selection = new Selection(new Position(1, 30), new Position(1, 30));
    const rungs = [
      /Expanded selection to inside the parentheses, line 2, 4 characters: user\./,
      /Expanded selection to including the parentheses, line 2, 6 characters: \(user\)\./,
      /Expanded selection to this line, line 2, \d+ characters:/,
      /Expanded selection to inside the braces, lines 1 to 6,/,
      /Expanded selection to including the braces, lines 1 to 7,/,
      /Expanded selection to function login, lines 1 to 7,/,
    ];
    for (const rung of rungs) {
      await dispatch('expand selection');
      assert.match(spoken.at(-1), rung);
    }
    await dispatch('expand selection');
    assert.match(spoken.at(-1), /Nothing larger to expand to/);
    await dispatch('shrink selection');
    assert.match(spoken.at(-1), /Shrank selection to including the braces, lines 1 to 7,/);
    for (let i = 0; i < 5; i++) {
      await dispatch('shrink selection');
    }
    assert.match(spoken.at(-1), /Shrank selection to the cursor, line 2, 0 characters/);
    assert.equal(currentEditor.selection.active.line, 1);
    assert.equal(currentEditor.selection.active.character, 30);
    await dispatch('shrink selection');
    assert.match(spoken.at(-1), /Nothing smaller to shrink to/);
    // Hindi asks get Hindi answers.
    await dispatch('brackets ke andar select karo');
    assert.match(spoken.at(-1), /^चुना: parentheses के अंदर, लाइन 2, 4 characters: user।$/);
    await dispatch('selection badhao');
    assert.match(spoken.at(-1), /^Selection बढ़ाया: parentheses समेत, लाइन 2, 6 characters: \(user\)।$/);
    await dispatch('सिलेक्शन घटाओ');
    assert.match(spoken.at(-1), /^Selection घटाया: parentheses के अंदर, लाइन 2, 4 characters: user।$/);
    await dispatch('मैचिंग ब्रैकेट पर जाओ');
    assert.match(spoken.at(-1), /^मिलता हुआ खुला parenthesis, लाइन 2, column 29:/);
    // A negated ask never expands; neighbours keep their intents.
    const beforeNegation = currentEditor.selection.start.character;
    await dispatch('do not expand selection');
    assert.doesNotMatch(spoken.at(-1), /Expanded selection/);
    assert.equal(currentEditor.selection.start.character, beforeNegation);
    await dispatch('select this function');
    assert.match(spoken.at(-1), /^Selected function login, lines 1 to 7, 7 lines\.$/);
    await dispatch('go to line 2');
    assert.equal(currentEditor.selection.active.line, 1);
    await dispatch('help with brackets');
    assert.match(spoken.at(-1), /expand selection/);
  });
  await check('document reading: paragraph/sentence stepping, counts, hindi (markdown + code)', async () => {
    FAKE_FILES['/workspace/guide.md'] = [
      '# Guide',
      '',
      'Dr. Rao paid 3.14 lakh, e.g. in cash. See [the docs](https://example.com/a.b) now!',
      '',
      '- first item',
      '- [ ] ship it',
      '',
      '```ts',
      'const x = 1;',
      '```',
      '',
      '## Next section',
      '',
      'यह पहला वाक्य है। यह दूसरा वाक्य है।',
    ];
    await dispatch('open file guide');
    assert.equal(currentEditor.document.fileName, '/workspace/guide.md');
    // Counts first: 7 paragraphs (heading/list/fence included),
    // 2 headings, 9 sentences; the heading list itself stays
    // with the outline, and the answer points at it.
    await dispatch('how many paragraphs in this document');
    assert.match(
      spoken.at(-1),
      /^This document has 7 paragraphs, 2 headings, 9 sentences and about \d+ words\. Say what's in this file to hear the headings\.$/,
    );
    // Paragraph stepping moves the cursor and cleans markdown.
    currentEditor.selection = new Selection(new Position(2, 5), new Position(2, 5));
    await dispatch('read this paragraph');
    assert.match(
      spoken.at(-1),
      /^Paragraph 2 of 7, line 3: Dr\. Rao paid 3\.14 lakh, e\.g\. in cash\. See the docs now!$/,
    );
    assert.equal(currentEditor.selection.active.line, 2);
    assert.equal(currentEditor.selection.active.character, 0);
    await dispatch('next paragraph');
    assert.match(spoken.at(-1), /^Paragraph 3 of 7, line 5: List item: first item$/);
    await dispatch('next paragraph');
    assert.match(spoken.at(-1), /^Paragraph 4 of 7, line 6: Unchecked item: ship it$/);
    // The code fence is announced, never dumped.
    await dispatch('next paragraph');
    assert.match(
      spoken.at(-1),
      /^Paragraph 5 of 7, lines 8 to 10: Code block, ts, 3 lines, not read aloud\.$/,
    );
    assert.equal(currentEditor.selection.active.line, 7);
    await dispatch('previous paragraph');
    assert.match(spoken.at(-1), /^Paragraph 4 of 7/);
    // Sentence stepping: abbreviations/decimals do not split,
    // and the Hindi paragraph splits on the danda.
    currentEditor.selection = new Selection(new Position(2, 0), new Position(2, 0));
    await dispatch('read this sentence');
    assert.match(spoken.at(-1), /^Sentence 2 of 9, line 3: Dr\. Rao paid 3\.14 lakh, e\.g\. in cash\.$/);
    await dispatch('next sentence');
    assert.match(spoken.at(-1), /^Sentence 3 of 9, line 3: See the docs now!$/);
    assert.ok(currentEditor.selection.active.character > 0);
    currentEditor.selection = new Selection(new Position(13, 0), new Position(13, 0));
    await dispatch('read this sentence');
    assert.match(spoken.at(-1), /^Sentence 8 of 9, line 14: यह पहला वाक्य है।$/);
    await dispatch('next sentence');
    assert.match(spoken.at(-1), /^Sentence 9 of 9, line 14: यह दूसरा वाक्य है।$/);
    // Past the end: said plainly, cursor stays.
    const endLine = currentEditor.selection.active.line;
    await dispatch('next sentence');
    assert.match(spoken.at(-1), /^That was the last sentence, 9 of 9\./);
    assert.equal(currentEditor.selection.active.line, endLine);
    // Hindi asks get Hindi answers.
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('agla paragraph padho');
    assert.match(spoken.at(-1), /^पैराग्राफ़ 2 \/ 7, लाइन 3: Dr\. Rao/);
    await dispatch('अगला वाक्य पढ़ो');
    assert.match(spoken.at(-1), /^वाक्य 3 \/ 9, लाइन 3: See the docs now!$/);
    await dispatch('kitne paragraph hain');
    assert.match(spoken.at(-1), /7 पैराग्राफ़, 2 हेडिंग, 9 वाक्य/);
    // A negated ask never moves the cursor; neighbours keep
    // their intents (the preview page keeps "list headings").
    const beforeNegation = currentEditor.selection.active.line;
    await dispatch('do not read the next paragraph');
    assert.doesNotMatch(spoken.at(-1), /^Paragraph \d+ of/);
    assert.equal(currentEditor.selection.active.line, beforeNegation);
    await dispatch('list headings');
    assert.doesNotMatch(spoken.at(-1), /paragraphs, 2 headings/);
    await dispatch('help with paragraph');
    assert.match(spoken.at(-1), /read this paragraph/);
    assert.match(spoken.at(-1), /how many paragraphs in this document/);
    // In a code file the units are blank-line blocks, said so.
    FAKE_FILES['/workspace/src/auth.js'] = [...AUTH_LINES];
    await dispatch('open file auth');
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('read this paragraph');
    assert.match(spoken.at(-1), /^Block 1 of \d+, lines 1 to \d+: function login/);
    await dispatch('how many headings in this document');
    assert.match(spoken.at(-1), /^This is a code file: \d+ blank-line blocks?/);
  });
  await check('git blame: who wrote this line/function, when, hindi, refusals', async () => {
    FAKE_FILES['/workspace/src/auth.js'] = [...AUTH_LINES];
    await dispatch('open file auth');
    gitCliCalls.blame.length = 0;
    // Line blame: author, relative + absolute date, hash, summary.
    currentEditor.selection = new Selection(new Position(1, 0), new Position(1, 0));
    await dispatch('who wrote this line');
    assert.match(spoken.at(-1), /^Line 2 was written by Siddhant Koli, 3 days ago, on \d+ \w+ \d{4}\. Commit aaaaaaa: add login\.$/);
    assert.doesNotMatch(spoken.at(-1), /@example\.com/);
    // The exact argument array: porcelain, range, path after --.
    assert.deepEqual(gitCliCalls.blame.at(-1).args, [
      'blame', '--porcelain', '-L', '2,2', '--', 'src/auth.js',
    ]);
    assert.equal(gitCliCalls.blame.at(-1).cwd, '/workspace');
    // When-ask leads with the date.
    currentEditor.selection = new Selection(new Position(5, 0), new Position(5, 0));
    await dispatch('when was this line last changed');
    assert.match(spoken.at(-1), /^Line 6 was last changed yesterday, on .* by Ridhima Chavan\. Commit bbbbbbb: fix token expiry\.$/);
    // Uncommitted line: honest, no invented author.
    currentEditor.selection = new Selection(new Position(6, 0), new Position(6, 0));
    await dispatch('blame this line');
    assert.match(spoken.at(-1), /^Line 7 is not committed yet/);
    // Function blame: main authors + most recent change.
    currentEditor.selection = new Selection(new Position(1, 0), new Position(1, 0));
    await dispatch('who wrote this function');
    assert.match(spoken.at(-1), /^function login, lines 1 to 7: mostly written by Siddhant Koli \(5 of 7 lines\), Ridhima Chavan \(1 of 7 lines\)\./);
    assert.match(spoken.at(-1), /Most recent change by Ridhima Chavan, yesterday/);
    assert.match(spoken.at(-1), /1 line is not committed yet\.$/);
    assert.doesNotMatch(spoken.at(-1), /@example\.com/);
    // Hindi ask, Hindi answer.
    await dispatch('यह लाइन किसने लिखी');
    assert.match(spoken.at(-1), /^लाइन 2 Siddhant Koli ने लिखी थी, 3 दिन पहले/);
    await dispatch('yeh function kisne likha');
    assert.match(spoken.at(-1), /function login, लाइन 1 से 7: ज़्यादातर Siddhant Koli/);
    // Untracked file and no editor are refused aloud.
    await dispatch('open file scratch.js');
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('who wrote this line');
    assert.match(spoken.at(-1), /scratch\.js is not tracked by git yet/);
    currentEditor = undefined;
    await dispatch('who wrote this line');
    assert.match(spoken.at(-1), /No file is open/);
    await dispatch('open file auth');
    // Negation never blames; neighbours keep their intents.
    const blameCalls = gitCliCalls.blame.length;
    await dispatch('do not blame this line');
    assert.equal(gitCliCalls.blame.length, blameCalls);
    await dispatch('git status');
    assert.match(spoken.at(-1), /On branch/);
    await dispatch('help with blame');
    assert.match(spoken.at(-1), /who wrote this line/);
  });
  await check('workspace search: project search, result jumps, safety, hindi', async () => {
    // A unique token in two temp files; secret, dependency, binary
    // and oversized files holding it must never be counted/spoken.
    FAKE_FILES['/workspace/src/ws-a.txt'] = ['zebratoken one', 'x zebratoken'];
    FAKE_FILES['/workspace/src/ws-b.txt'] = ['zebratoken'];
    FAKE_FILES['/workspace/.env'] = ['zebratoken=secretvalue'];
    FAKE_FILES['/workspace/node_modules/pkg/index.js'] = ['zebratoken'];
    FAKE_FILES['/workspace/media/icon.png'] = ['zebratoken'];
    FAKE_FILES['/workspace/big.txt'] = ['x'.repeat(100001), 'zebratoken'];
    try {
      await dispatch('next search result');
      assert.match(spoken.at(-1), /No workspace search yet/);
      await dispatch('search the project for zebratoken');
      assert.match(spoken.at(-1), /^3 matches for zebratoken in 2 files: src\/ws-a\.txt \(2\), src\/ws-b\.txt \(1\)\./);
      assert.doesNotMatch(spoken.at(-1), /secretvalue|\.env|node_modules/);
      // Jump by number: result 2 is ws-a line 2.
      await dispatch('go to search result 2');
      assert.match(spoken.at(-1), /^Search result 2 of 3 for zebratoken, src\/ws-a\.txt, line 2, column 3: x zebratoken/);
      assert.equal(currentEditor.document.fileName, '/workspace/src/ws-a.txt');
      assert.equal(currentEditor.selection.active.line, 1);
      await dispatch('next search result');
      assert.match(spoken.at(-1), /^Search result 3 of 3 for zebratoken, src\/ws-b\.txt, line 1/);
      assert.equal(currentEditor.document.fileName, '/workspace/src/ws-b.txt');
      await dispatch('previous search result');
      assert.match(spoken.at(-1), /^Search result 2 of 3/);
      // Past the end: no jump, and the count is said plainly.
      await dispatch('go to search result 9');
      assert.match(spoken.at(-1), /only 3 search results for zebratoken, so there is no result 9/);
      assert.equal(currentEditor.document.fileName, '/workspace/src/ws-a.txt');
      // The all-files wording is the same search; the in-file
      // wording stays in this file.
      await dispatch('find zebratoken in all files');
      assert.match(spoken.at(-1), /^3 matches for zebratoken in 2 files/);
      await dispatch('open file auth');
      await dispatch('find login in this file');
      assert.match(spoken.at(-1), /1 match for login in this file/);
      // Hindi ask, Hindi answer, Hindi stepping.
      await dispatch('pure project mein zebratoken dhundho');
      assert.match(spoken.at(-1), /पूरे प्रोजेक्ट में zebratoken के 3 matches 2 files में मिले/);
      await dispatch('agla search result');
      assert.match(spoken.at(-1), /zebratoken का search result 1 \/ 3, src\/ws-a\.txt, लाइन 1/);
      // A negated ask searches nothing.
      await dispatch('do not search the project for zebratoken');
      assert.doesNotMatch(spoken.at(-1), /^3 matches/);
    } finally {
      delete FAKE_FILES['/workspace/src/ws-a.txt'];
      delete FAKE_FILES['/workspace/src/ws-b.txt'];
      delete FAKE_FILES['/workspace/.env'];
      delete FAKE_FILES['/workspace/node_modules/pkg/index.js'];
      delete FAKE_FILES['/workspace/media/icon.png'];
      delete FAKE_FILES['/workspace/big.txt'];
    }
  });

  await check('json/yaml keys: list, jump, value, breadcrumb, stepping, hindi, refusals', async () => {
    FAKE_FILES['/workspace/package.json'] = [
      '{',
      '  "name": "demo",',
      '  "version": "1.0.0",',
      '  "scripts": {',
      '    "build": "tsc",',
      '    "test": "node --test"',
      '  },',
      '  "apiKey": "sk-secretvalue123456"',
      '}',
    ];
    FAKE_FILES['/workspace/ci.yaml'] = [
      'name: CI',
      'jobs:',
      '  build:',
      '    steps:',
      '      - name: Checkout',
      '      - name: Test',
    ];
    FAKE_FILES['/workspace/bad.json'] = ['{"a": }'];
    try {
      await dispatch('open file package.json');
      currentEditor.selection = new Selection(new Position(1, 4), new Position(1, 4));
      await dispatch('what keys are here');
      assert.match(spoken.at(-1), /^Here there are 4 keys: name \(string\), version \(string\), scripts \(object with 2 keys\), apiKey \(string\)\.$/);
      await dispatch('go to key scripts');
      assert.match(spoken.at(-1), /^Key scripts, line 4\. It is an object with 2 keys\. Path: scripts\.$/);
      assert.equal(currentEditor.selection.active.line, 3);
      await dispatch('list keys in this object');
      assert.match(spoken.at(-1), /^scripts has 2 keys: build \(string\), test \(string\)\.$/);
      await dispatch('what is the value of version');
      assert.match(spoken.at(-1), /^The value of version is "1\.0\.0"\.$/);
      // Secret values are hidden, never spoken.
      await dispatch('what is the value of api key');
      assert.match(spoken.at(-1), /value of apiKey is hidden/);
      assert.doesNotMatch(spoken.at(-1), /sk-secret/);
      // Breadcrumb and same-level stepping inside scripts.
      currentEditor.selection = new Selection(new Position(4, 6), new Position(4, 6));
      await dispatch('where am i in this json');
      assert.match(spoken.at(-1), /^You are at scripts > build, line 5\./);
      await dispatch('next key');
      assert.match(spoken.at(-1), /^Next key test, line 6\./);
      assert.equal(currentEditor.selection.active.line, 5);
      await dispatch('next key');
      assert.match(spoken.at(-1), /test is the last key at this level/);
      await dispatch('previous key');
      assert.match(spoken.at(-1), /^Previous key build, line 5\./);
      // Hindi ask, Hindi answer.
      await dispatch('यहाँ कौन सी keys हैं');
      assert.match(spoken.at(-1), /^scripts में 2 keys हैं: build/);
      await dispatch('version की value क्या है');
      assert.match(spoken.at(-1), /^version की value "1\.0\.0" है।$/);
      // A negated ask jumps nowhere.
      const beforeLine = currentEditor.selection.active.line;
      await dispatch('do not go to key name');
      assert.equal(currentEditor.selection.active.line, beforeLine);
      // YAML nested maps and lists of maps.
      await dispatch('open file ci.yaml');
      currentEditor.selection = new Selection(new Position(4, 10), new Position(4, 10));
      await dispatch('where am i in this yaml');
      assert.match(spoken.at(-1), /jobs > build > steps > \[0\] > name, line 5/);
      await dispatch('go to key jobs');
      assert.match(spoken.at(-1), /^Key jobs, line 2\./);
      // Malformed JSON is refused with its line.
      await dispatch('open file bad.json');
      await dispatch('what keys are here');
      assert.match(spoken.at(-1), /does not parse/);
      // Code files are refused honestly; neighbours keep working.
      await dispatch('open file auth');
      await dispatch('what keys are here');
      assert.match(spoken.at(-1), /auth\.js is not JSON or YAML/);
      await dispatch('where am i');
      assert.doesNotMatch(spoken.at(-1), /not JSON or YAML/);
      // In a code file the value ask is still the debugger's.
      await dispatch('what is the value of count');
      assert.match(spoken.at(-1), /Not debugging/);
      await dispatch('count ki value kya hai');
      assert.match(spoken.at(-1), /Not debugging/);
      await dispatch('help with json');
      assert.match(spoken.at(-1), /what keys are here/);
    } finally {
      FAKE_FILES['/workspace/package.json'] = ['{ "name": "demo" }'];
      delete FAKE_FILES['/workspace/ci.yaml'];
      delete FAKE_FILES['/workspace/bad.json'];
    }
  });
  await check('imports by voice: list grouped, go to one, unused (diagnostics + scan, english + hindi)', async () => {
    FAKE_FILES['/workspace/src/imports.js'] = [
      "import React, { useState } from 'react';",
      "import * as fs from 'node:fs';",
      "import _ from 'lodash';",
      "import { login } from './auth';",
      "import './setup';",
      'export function App() { return login(useState, fs); }',
    ];
    try {
      await dispatch('open file imports.js');
      // Grouped: built-in, external packages, local files.
      await dispatch('list imports');
      assert.match(spoken.at(-1), /^imports\.js imports 5 things\./);
      assert.match(spoken.at(-1), /Built-in: node:fs \(fs; line 2\)/);
      assert.match(spoken.at(-1), /External packages: react \(React, useState; line 1\), lodash \(_; line 3\)/);
      assert.match(spoken.at(-1), /Local files: \.\/auth \(login; line 4\), \.\/setup \(line 5\)/);
      await dispatch('what does this file import');
      assert.match(spoken.at(-1), /^imports\.js imports 5 things\./);
      // Jump by name and by the fs wording; the line is read aloud.
      await dispatch('go to import react');
      assert.match(spoken.at(-1), /^Import react, line 1: import React, \{ useState \} from 'react';$/);
      assert.equal(currentEditor.selection.active.line, 0);
      await dispatch('go to the fs import');
      assert.match(spoken.at(-1), /^Import node:fs, line 2:/);
      assert.equal(currentEditor.selection.active.line, 1);
      // A missing import moves nothing and lists what there is.
      await dispatch('go to import vue');
      assert.match(spoken.at(-1), /No import matches vue/);
      assert.equal(currentEditor.selection.active.line, 1);
      // No diagnostics yet: the labelled name scan answers.
      await dispatch('any unused imports');
      assert.match(spoken.at(-1), /editor flagged no unused imports, so I scanned/);
      assert.match(spoken.at(-1), /React \(from react\), line 1/);
      assert.match(spoken.at(-1), /_ \(lodash\), line 3/);
      assert.match(spoken.at(-1), /I have not removed anything\. Say organize imports/);
      // With an editor hint, diagnostics lead and the scan's extra
      // suspicion is labelled unconfirmed. Nothing is deleted.
      globalThis.__extraDiagnostics = {
        '/workspace/src/imports.js': [
          {
            range: new Range(new Position(2, 7), new Position(2, 8)),
            message: "'_' is declared but its value is never read.",
            severity: DiagnosticSeverity.Hint,
            tags: [1],
            code: 6133,
          },
        ],
      };
      const linesBefore = [...FAKE_FILES['/workspace/src/imports.js']];
      await dispatch('any unused imports');
      assert.match(spoken.at(-1), /editor's diagnostics flag 1 unused import in imports\.js: _ \(lodash\), line 3/);
      assert.match(spoken.at(-1), /name scan also suspects 1 more, unconfirmed: React/);
      assert.deepEqual(currentEditor.document._lines, linesBefore);
      // Hindi asks get Hindi answers.
      await dispatch('imports batao');
      assert.match(spoken.at(-1), /^imports\.js में 5 imports हैं।/);
      await dispatch('react import par jao');
      assert.match(spoken.at(-1), /^react import, लाइन 1:/);
      assert.equal(currentEditor.selection.active.line, 0);
      await dispatch('koi unused import hai');
      assert.match(spoken.at(-1), /diagnostics के अनुसार/);
      assert.match(spoken.at(-1), /मैंने कुछ हटाया नहीं है/);
      // Negation never lists; help teaches the phrases.
      await dispatch('do not list imports');
      assert.doesNotMatch(spoken.at(-1), /imports 5 things/);
      await dispatch('help with imports');
      assert.match(spoken.at(-1), /list imports/);
      assert.match(spoken.at(-1), /any unused imports/);
    } finally {
      delete globalThis.__extraDiagnostics;
      delete FAKE_FILES['/workspace/src/imports.js'];
    }
  });

  await check('csv/tsv table: rows, columns, find, hindi, refusals', async () => {
    FAKE_FILES['/workspace/people.csv'] = [
      'name,age,city',
      'Asha,30,Mumbai',
      '"Rao, Dev",25,Pune',
      'Meera,,Mumbai',
      'Kiran,40',
    ];
    try {
      await dispatch('open file people.csv');
      assert.equal(currentEditor.document.fileName, '/workspace/people.csv');
      await dispatch('how many rows and columns');
      assert.match(spoken.at(-1), /^This table has 4 data rows plus a header row, 3 columns, comma-separated\. Columns: name, age, city\. 1 row is ragged/);
      // Row stepping moves the cursor to the row start; quoted
      // commas stay inside their cell; empty cells are spoken.
      currentEditor.selection = new Selection(new Position(1, 5), new Position(1, 5));
      await dispatch('read this row');
      assert.match(spoken.at(-1), /^Row 1 of 4, line 2: name: Asha; age: 30; city: Mumbai\.$/);
      assert.equal(currentEditor.selection.active.line, 1);
      assert.equal(currentEditor.selection.active.character, 0);
      await dispatch('next row');
      assert.match(spoken.at(-1), /^Row 2 of 4, line 3: name: Rao, Dev; age: 25; city: Pune\.$/);
      await dispatch('next row');
      assert.match(spoken.at(-1), /age: empty; city: Mumbai/);
      await dispatch('previous row');
      assert.match(spoken.at(-1), /^Row 2 of 4/);
      await dispatch('go to row 4');
      assert.match(spoken.at(-1), /^Row 4 of 4, line 5: name: Kiran; age: 40; city: empty\. This row is ragged: 2 cells for 3 columns\.$/);
      assert.equal(currentEditor.selection.active.line, 4);
      // Past the end: said plainly, cursor stays.
      await dispatch('next row');
      assert.match(spoken.at(-1), /^That was the last row, 4 of 4\./);
      assert.equal(currentEditor.selection.active.line, 4);
      await dispatch('go to row 9');
      assert.match(spoken.at(-1), /^There is no row 9; this table has 4 data rows\.$/);
      assert.equal(currentEditor.selection.active.line, 4);
      // Column values capped with count; no stats with an empty cell.
      await dispatch('read column age');
      assert.match(spoken.at(-1), /^Column age, 4 values: 30, 25, empty, 40\. 1 is empty\.$/);
      await dispatch('what is in column name');
      assert.match(spoken.at(-1), /^Column name, 4 values: Asha, Rao, Dev, Meera, Kiran\.$/);
      await dispatch('read column salary');
      assert.match(spoken.at(-1), /no column named "salary"\. Columns are: name, age, city/);
      // Exact-match find lands on the first match and reads it.
      await dispatch('find row where city is Mumbai');
      assert.match(spoken.at(-1), /^2 rows where city is mumbai: rows 1, 3\. Row 1 of 4, line 2:/);
      assert.equal(currentEditor.selection.active.line, 1);
      await dispatch('find row where city is Delhi');
      assert.match(spoken.at(-1), /^No row where city is delhi\.$/);
      assert.equal(currentEditor.selection.active.line, 1);
      // Hindi asks get Hindi answers.
      await dispatch('agli row padho');
      assert.match(spoken.at(-1), /^Row 2 \/ 4, लाइन 3: name: Rao, Dev/);
      await dispatch('kitni rows hain');
      assert.match(spoken.at(-1), /4 data rows और 3 columns/);
      await dispatch('age column padho');
      assert.match(spoken.at(-1), /^Column age, 4 values:/);
      // Negation never moves; neighbours keep their intents.
      const beforeNegation = currentEditor.selection.active.line;
      await dispatch('do not read the next row');
      assert.doesNotMatch(spoken.at(-1), /^Row \d+ of/);
      assert.equal(currentEditor.selection.active.line, beforeNegation);
      await dispatch('help with csv');
      assert.match(spoken.at(-1), /read this row/);
      assert.match(spoken.at(-1), /how many rows and columns/);
      // A TSV file sniffs its tabs.
      FAKE_FILES['/workspace/scores.tsv'] = ['name\tscore', 'Asha\t30', 'Dev\t25'];
      await dispatch('open file scores.tsv');
      await dispatch('how many rows and columns');
      assert.match(spoken.at(-1), /2 data rows plus a header row, 2 columns, tab-separated/);
      await dispatch('read column score');
      assert.match(spoken.at(-1), /Smallest 25, largest 30, average 27\.5/);
      // A code file is refused by name; bare neighbours still work.
      FAKE_FILES['/workspace/src/auth.js'] = [...AUTH_LINES];
      await dispatch('open file auth');
      await dispatch('read this row');
      assert.match(spoken.at(-1), /^auth\.js is not a CSV or TSV file\./);
      await dispatch('read this line');
      assert.doesNotMatch(spoken.at(-1), /not a CSV/);
    } finally {
      delete FAKE_FILES['/workspace/people.csv'];
      delete FAKE_FILES['/workspace/scores.tsv'];
    }
  });

  await check('file format: info spoken, conversions preview-confirm yes/no (english + hindi)', async () => {
    FAKE_FILES['/workspace/src/format.js'] = [
      'function a() {',
      '\treturn 1;  ',
      '\t\treturn 2;',
      '}',
    ];
    FAKE_FILES['/workspace/notes.md'] = ['hard break  ', 'soft ', 'plain'];
    try {
      await dispatch('open file format.js');
      // Info questions read the document itself.
      await dispatch('what indentation does this file use');
      assert.match(spoken.at(-1), /^format\.js uses tab indentation, 2 lines\.$/);
      await dispatch('what line endings');
      assert.match(spoken.at(-1), /^format\.js uses LF line endings, 3 lines\.$/);
      await dispatch('file info');
      assert.match(spoken.at(-1), /language javascript, 4 lines/);
      assert.match(spoken.at(-1), /encoding unknown/);
      assert.match(spoken.at(-1), /final newline no/);
      assert.match(spoken.at(-1), /1 line with trailing whitespace/);
      // Conversion previews first; no cancels and changes nothing.
      await dispatch('convert indentation to spaces');
      assert.match(spoken.at(-1), /^Preview: convert indentation to spaces, width 2 in format\.js\. 2 lines would change\./);
      assert.match(spoken.at(-1), /Nothing has changed yet\. Say yes to apply, or no to cancel/);
      assert.equal(currentEditor.document._lines[1], '\treturn 1;  ');
      await dispatch('no');
      assert.match(spoken.at(-1), /Conversion cancelled\. Nothing was changed\./);
      assert.equal(currentEditor.document._lines[1], '\treturn 1;  ');
      // Yes applies one edit; trailing whitespace is not indentation.
      await dispatch('convert indentation to spaces');
      await dispatch('yes');
      assert.match(spoken.at(-1), /^Done: converted indentation to spaces, width 2 in format\.js, 2 lines changed\./);
      assert.equal(currentEditor.document._lines[1], '  return 1;  ');
      assert.equal(currentEditor.document._lines[2], '    return 2;');
      await dispatch('convert indentation to spaces');
      assert.match(spoken.at(-1), /Nothing to change in format\.js/);
      // Trim trailing whitespace via the named confirm.
      await dispatch('trim trailing whitespace');
      assert.match(spoken.at(-1), /Preview: convert trim trailing whitespace in format\.js\. 1 line would change\./);
      await dispatch('confirm conversion');
      assert.match(spoken.at(-1), /Done: converted trim trailing whitespace/);
      assert.equal(currentEditor.document._lines[1], '  return 1;');
      // A preview whose file changed underneath applies nothing.
      await dispatch('convert indentation to tabs');
      assert.match(spoken.at(-1), /Preview: convert indentation to tabs, width 2/);
      currentEditor.document._lines[0] = 'function b() {';
      await dispatch('yes');
      assert.match(spoken.at(-1), /changed since the preview, so I applied nothing/);
      assert.equal(currentEditor.document._lines[1], '  return 1;');
      currentEditor.document._lines[0] = 'function a() {';
      // Line endings convert through setEndOfLine, and back.
      await dispatch('convert line endings to crlf');
      assert.match(spoken.at(-1), /Preview: convert line endings to CRLF in format\.js\. 3 lines would change\./);
      await dispatch('yes');
      assert.match(spoken.at(-1), /Done: converted line endings to CRLF/);
      assert.equal(currentEditor.document.eol, EndOfLine.CRLF);
      await dispatch('what line endings');
      assert.match(spoken.at(-1), /CRLF line endings, 3 lines/);
      await dispatch('convert line endings to lf');
      await dispatch('yes');
      assert.equal(currentEditor.document.eol, EndOfLine.LF);
      // Hindi asks get Hindi answers and Hindi yes/no.
      await dispatch('indentation batao');
      assert.match(spoken.at(-1), /2 स्पेस का इंडेंटेशन/);
      await dispatch('spaces ko tabs mein badlo');
      assert.match(spoken.at(-1), /^प्रीव्यू:/);
      await dispatch('nahi');
      assert.match(spoken.at(-1), /रूपांतरण रद्द कर दिया/);
      assert.equal(currentEditor.document._lines[1], '  return 1;');
      await dispatch('spaces ko tabs mein badlo');
      await dispatch('haan');
      assert.match(spoken.at(-1), /^हो गया:/);
      assert.equal(currentEditor.document._lines[1], '\treturn 1;');
      // Negation never previews; help teaches the phrases.
      await dispatch('do not convert indentation to spaces');
      assert.doesNotMatch(spoken.at(-1), /Preview:/);
      await dispatch('help with indentation');
      assert.match(spoken.at(-1), /what indentation does this file use/);
      assert.match(spoken.at(-1), /trim trailing whitespace/);
      // Markdown hard breaks are warned about and kept.
      await dispatch('open file notes.md');
      await dispatch('trim trailing whitespace');
      assert.match(spoken.at(-1), /1 line would change\. 1 markdown hard-break line will be kept\./);
      await dispatch('yes');
      assert.equal(currentEditor.document._lines[0], 'hard break  ');
      assert.equal(currentEditor.document._lines[1], 'soft');
    } finally {
      delete FAKE_FILES['/workspace/src/format.js'];
      delete FAKE_FILES['/workspace/notes.md'];
    }
  });


  await check('compare files by voice: clipboard, open file, difference steps (english + hindi)', async () => {
    FAKE_FILES['/workspace/src/cmp-main.js'] = [
      'const a = 1;', 'const b = 2;', 'const c = 3;', 'const d = 4;', 'const e = 5;',
    ];
    FAKE_FILES['/workspace/src/cmp-other.js'] = [
      'const a = 1;', 'const b = 20;', 'const c = 3;', 'const d = 4;', 'const e = 50;',
    ];
    FAKE_FILES['/workspace/src/auth.ts'] = ['export const auth = true;'];
    FAKE_FILES['/workspace/.env'] = ['SECRET_TOKEN=do-not-speak'];
    try {
      resetTabGroups([
        { path: '/workspace/src/cmp-main.js' },
        { path: '/workspace/src/cmp-other.js' },
        { path: '/workspace/src/auth.js' },
        { path: '/workspace/src/auth.ts' },
        { path: '/workspace/.env' },
      ], 1);
      // Ambiguous and missing names are named back.
      await dispatch('compare with auth');
      assert.match(spoken.at(-1), /auth matches more than one open file: src\/auth\.js, src\/auth\.ts/);
      await dispatch('compare with missing');
      assert.match(spoken.at(-1), /No open file matches missing\. Open files:/);
      assert.match(spoken.at(-1), /cmp-other\.js/);
      // A secret open file is refused by name, content never spoken.
      await dispatch('compare with .env');
      assert.match(spoken.at(-1), /\.env looks like a secret file/);
      assert.doesNotMatch(spoken.at(-1), /do-not-speak/);
      // Compare with the other open file by stem.
      currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
      await dispatch('compare with cmp-other');
      assert.match(spoken.at(-1), /cmp-main\.js and cmp-other\.js differ in 2 lines, in 2 places/);
      assert.match(spoken.at(-1), /First difference at line 2: in cmp-main\.js: const b = 2;; in cmp-other\.js: const b = 20;/);
      // Walk the differences; cursor lands on each hunk, then wraps.
      await dispatch('next difference');
      assert.match(spoken.at(-1), /^Difference 1 of 2, line 2\./);
      assert.equal(currentEditor.selection.active.line, 1);
      await dispatch('next difference');
      assert.match(spoken.at(-1), /^Difference 2 of 2, line 5\./);
      assert.equal(currentEditor.selection.active.line, 4);
      await dispatch('next difference');
      assert.match(spoken.at(-1), /^Difference 1 of 2, line 2\..*Wrapped back to the start\./);
      await dispatch('previous difference');
      assert.match(spoken.at(-1), /^Difference 2 of 2, line 5\..*Wrapped to the last difference\./);
      // Clipboard: identical first.
      clipboardText = FAKE_FILES['/workspace/src/cmp-main.js'].join('\n') + '\n';
      await dispatch('compare this file with clipboard');
      assert.match(spoken.at(-1), /cmp-main\.js and the clipboard are identical, 5 lines\./);
      // Then differing, with a credential shape redacted, never spoken.
      clipboardText = [
        'const a = 1;', 'const key = "ghp_1234567890abcdefghij";',
        'const c = 3;', 'const d = 4;', 'const e = 5;',
      ].join('\n');
      await dispatch('compare this file with clipboard');
      assert.match(spoken.at(-1), /differ in 1 line, in 1 place/);
      assert.doesNotMatch(spoken.at(-1), /ghp_/);
      assert.match(spoken.at(-1), /\[redacted\]/);
      currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
      await dispatch('next difference');
      assert.match(spoken.at(-1), /In the clipboard: const key = "\[redacted\]";/);
      assert.doesNotMatch(spoken.at(-1), /ghp_/);
      // Empty clipboard compares nothing.
      clipboardText = '';
      await dispatch('compare with clipboard');
      assert.match(spoken.at(-1), /clipboard is empty/);
      // Hindi ask, Hindi answer; Hindi step too.
      clipboardText = FAKE_FILES['/workspace/src/cmp-other.js'].join('\n');
      await dispatch('clipboard se compare karo');
      assert.match(spoken.at(-1), /लाइनें अलग हैं/);
      currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
      await dispatch('agla farak');
      assert.match(spoken.at(-1), /अंतर 2 में से 1, लाइन 2/);
      // Negation compares nothing; git diff neighbours keep meanings.
      await dispatch('do not compare with cmp-other');
      assert.doesNotMatch(spoken.at(-1), /differ in/);
      await dispatch('next change');
      assert.match(spoken.at(-1), /No diff review in progress\. Say review changes first\./);
      await dispatch('help with compare');
      assert.match(spoken.at(-1), /compare this file with clipboard/);
      assert.match(spoken.at(-1), /next difference/);
      // A secret current file is refused before the clipboard is read.
      resetTabGroups([{ path: '/workspace/.env' }], 1);
      clipboardText = 'anything';
      await dispatch('compare this file with clipboard');
      assert.match(spoken.at(-1), /\.env looks like a secret file/);
      assert.doesNotMatch(spoken.at(-1), /do-not-speak/);
    } finally {
      clipboardText = '';
      delete FAKE_FILES['/workspace/src/cmp-main.js'];
      delete FAKE_FILES['/workspace/src/cmp-other.js'];
      delete FAKE_FILES['/workspace/src/auth.ts'];
      delete FAKE_FILES['/workspace/.env'];
    }
  });
  await check('regex: explain at cursor, dictated, test safely (english + hindi)', async () => {
    FAKE_FILES['/workspace/src/validate.js'] = [
      'const nameRe = /^[a-z]+[0-9]*$/i;',
      'const ratio = total / count / 2;',
      'const badRe = /(a+)+$/;',
    ];
    try {
      await dispatch('open file validate.js');
      // Cursor on the literal: deterministic spoken breakdown.
      currentEditor.selection = new Selection(new Position(0, 18), new Position(0, 18));
      await dispatch('explain this regex');
      assert.match(spoken.at(-1), /regex literal \^\[a-z\]\+\[0-9\]\*\$ with flags i/);
      assert.match(spoken.at(-1), /start of the line \(anchor \^\)/);
      assert.match(spoken.at(-1), /case-insensitive/);
      // Test against a dictated sample, case preserved.
      await dispatch('test this regex against AbC123');
      assert.match(spoken.at(-1), /Match: "AbC123" at position 1/);
      await dispatch('test this regex against 123abc');
      assert.match(spoken.at(-1), /No match/);
      // A division line has no regex; nothing is invented.
      currentEditor.selection = new Selection(new Position(1, 18), new Position(1, 18));
      await dispatch('explain this regex');
      assert.match(spoken.at(-1), /found no regex near the cursor/);
      // Dictated pattern, case preserved from the raw transcript.
      await dispatch('explain regex ^[A-Z]+$');
      assert.match(spoken.at(-1), /dictated pattern \^\[A-Z\]\+\$/);
      assert.match(spoken.at(-1), /the letter A through the letter Z/);
      // The catastrophic shape explains but refuses to test.
      currentEditor.selection = new Selection(new Position(2, 18), new Position(2, 18));
      await dispatch('explain this regex');
      assert.match(spoken.at(-1), /capturing group 1/);
      await dispatch('test this regex against aaaaaaaaaaaaaaaaaaaa!');
      assert.match(spoken.at(-1), /will not test that regex: it has a nested quantifier/);
      assert.match(spoken.at(-1), /cannot be interrupted/);
      // Hindi ask, Hindi answer; negation explains nothing.
      currentEditor.selection = new Selection(new Position(0, 18), new Position(0, 18));
      await dispatch('regex samjhao');
      assert.match(spoken.at(-1), /यह match करता है/);
      await dispatch('is regex ko AbC9 par test karo');
      assert.match(spoken.at(-1), /Match हुआ: "AbC9"/);
      await dispatch('do not explain this regex');
      assert.doesNotMatch(spoken.at(-1), /It matches:/);
      // Neighbours keep their intents; help teaches the phrases.
      await dispatch('explain this function');
      assert.doesNotMatch(spoken.at(-1), /regex literal/);
      await dispatch('help with regex');
      assert.match(spoken.at(-1), /explain this regex/);
      assert.match(spoken.at(-1), /test this regex against abc123/);
    } finally {
      delete FAKE_FILES['/workspace/src/validate.js'];
    }
  });
  await check('colour reader: name, contrast, list (english + hindi)', async () => {
    FAKE_FILES['/workspace/theme.css'] = [
      '.btn { color: #1e90ff; background: #ffffff; }',
      '.err { color: rgb(255, 0, 0); }',
      '.warn { color: red; border-color: rgba(0, 0, 0, 0.5); }',
      '.plain { margin: 0; }',
    ];
    try {
      await dispatch('open file theme.css');
      // Colour at the cursor, both spellings.
      const hexAt = FAKE_FILES['/workspace/theme.css'][0].indexOf('#1e90ff');
      currentEditor.selection = new Selection(
        new Position(0, hexAt + 2),
        new Position(0, hexAt + 2),
      );
      await dispatch('what colour is this');
      assert.match(spoken.at(-1), /^Dodger blue\. Hex 1E90FF, medium\. Red 30, green 144, blue 255\.$/);
      await dispatch('what color is this');
      assert.match(spoken.at(-1), /^Dodger blue\./);
      // Contrast against white, with WCAG verdicts.
      await dispatch('contrast of this colour with white');
      assert.match(spoken.at(-1), /^Contrast between dodger blue and white is 3\.\d+ to 1\./);
      assert.match(spoken.at(-1), /AA normal text fail, AA large text pass/);
      // Contrast between two spoken colours; black/white is 21.
      await dispatch('contrast between black and white');
      assert.match(spoken.at(-1), /is 21 to 1\. AA normal text pass/);
      assert.match(spoken.at(-1), /AAA large text pass\.$/);
      // Unknown colour word is refused by name.
      await dispatch('contrast between button and white');
      assert.match(spoken.at(-1), /I don't know the colour "button"/);
      // Selection wins over cursor position.
      const redAt = FAKE_FILES['/workspace/theme.css'][2].indexOf('red');
      currentEditor.selection = new Selection(
        new Position(2, redAt),
        new Position(2, redAt + 3),
      );
      await dispatch('what colour is this');
      assert.match(spoken.at(-1), /^Red\. Hex FF0000, medium\./);
      // Alpha is spoken.
      const rgbaAt = FAKE_FILES['/workspace/theme.css'][2].indexOf('rgba');
      currentEditor.selection = new Selection(
        new Position(2, rgbaAt + 2),
        new Position(2, rgbaAt + 2),
      );
      await dispatch('what colour is this');
      assert.match(spoken.at(-1), /Alpha 50 percent, 50 percent transparent\./);
      // Whole file: duplicates grouped across formats.
      await dispatch('list colours in this file');
      assert.match(spoken.at(-1), /^5 colours in theme\.css, 4 distinct\./);
      assert.match(spoken.at(-1), /red, hex FF0000, 2 times, first on line 2/);
      // Hindi ask, Hindi answer; Hinglish contrast between.
      currentEditor.selection = new Selection(
        new Position(0, hexAt + 2),
        new Position(0, hexAt + 2),
      );
      await dispatch('yeh kaunsa rang hai');
      assert.match(spoken.at(-1), /dodger blue/);
      assert.match(spoken.at(-1), /मध्यम/);
      await dispatch('laal aur safed ka contrast');
      assert.match(spoken.at(-1), /लाल और सफेद का कंट्रास्ट 4 अनुपात 1 है/);
      await dispatch('is file ke rang batao');
      assert.match(spoken.at(-1), /कुल 5 रंग हैं, 4 अलग-अलग/);
      // A line with no colour says so; negation describes nothing.
      currentEditor.selection = new Selection(
        new Position(3, 2),
        new Position(3, 2),
      );
      await dispatch('what colour is this');
      assert.match(spoken.at(-1), /^No colour found on this line\./);
      await dispatch('do not describe this colour');
      assert.doesNotMatch(spoken.at(-1), /Dodger|Hex/);
      // Help teaches the phrases; high contrast stays the theme.
      await dispatch('help with colour');
      assert.match(spoken.at(-1), /what colour is this/);
      assert.match(spoken.at(-1), /list colours in this file/);
      await dispatch('turn on high contrast');
      assert.doesNotMatch(spoken.at(-1), /Contrast between/);
    } finally {
      delete FAKE_FILES['/workspace/theme.css'];
    }
  });

  await check('cron explainer: explain, next runs, dictated (english + hindi)', async () => {
    FAKE_FILES['/workspace/.github/workflows/nightly.yml'] = [
      'name: Nightly',
      'on:',
      '  schedule:',
      "    - cron: '0 9 * * 1-5'",
      'jobs: {}',
    ];
    FAKE_FILES['/workspace/crontab.txt'] = [
      '0 9 * * 1-5 /usr/bin/backup.sh --full',
      'const total = a + b;',
      "    - cron: '99 9 * * *'",
      'const other = c + d;',
      'const last = e + f;',
    ];
    try {
      await dispatch('open file nightly.yml');
      // Cursor on "schedule:" finds the cron line below, UTC noted.
      currentEditor.selection = new Selection(new Position(2, 3), new Position(2, 3));
      await dispatch('explain this cron');
      assert.match(spoken.at(-1), /runs at 9:00 AM, on Monday to Friday/);
      assert.match(spoken.at(-1), /GitHub Actions this time is UTC/);
      // Next three runs spoken in local time, converted from UTC.
      await dispatch('when does this cron run next');
      assert.match(spoken.at(-1), /next runs, in your local time \(converted from the GitHub Actions UTC schedule\): (Monday|Tuesday|Wednesday|Thursday|Friday) \d+ \w+ \d{4} at/);
      // Dictated expression needs no cursor; words work too.
      await dispatch('explain cron */15 * * * *');
      assert.match(spoken.at(-1), /every 15 minutes, every day/);
      await dispatch('explain cron zero nine star star monday to friday');
      assert.match(spoken.at(-1), /Monday to Friday/);
      // Invalid dictated field refused by name.
      await dispatch('explain cron 99 9 * * *');
      assert.match(spoken.at(-1), /not valid: the minute field has 99/);
      // Crontab line: schedule plus its command.
      await dispatch('open file crontab.txt');
      currentEditor.selection = new Selection(new Position(0, 2), new Position(0, 2));
      await dispatch('explain this cron');
      assert.match(spoken.at(-1), /Command: \/usr\/bin\/backup\.sh --full/);
      await dispatch('when does this cron run next');
      assert.match(spoken.at(-1), /next runs, in your local time: (Monday|Tuesday|Wednesday|Thursday|Friday)/);
      // No cron on the line says so; invalid line cron refused by field.
      currentEditor.selection = new Selection(new Position(4, 2), new Position(4, 2));
      await dispatch('explain this cron');
      assert.match(spoken.at(-1), /found no cron near the cursor/);
      currentEditor.selection = new Selection(new Position(2, 12), new Position(2, 12));
      await dispatch('explain this cron');
      assert.match(spoken.at(-1), /minute field has 99/);
      // Hindi ask, Hindi answer; negation explains nothing.
      currentEditor.selection = new Selection(new Position(0, 2), new Position(0, 2));
      await dispatch('cron samjhao');
      assert.match(spoken.at(-1), /सोमवार से शुक्रवार तक/);
      await dispatch('yeh cron agli baar kab chalega');
      assert.match(spoken.at(-1), /अगले run/);
      await dispatch('do not explain this cron');
      assert.doesNotMatch(spoken.at(-1), /runs at/);
      // Neighbours and help.
      await dispatch('explain this function');
      assert.doesNotMatch(spoken.at(-1), /Cron "/);
      await dispatch('help with cron');
      assert.match(spoken.at(-1), /explain this cron/);
      assert.match(spoken.at(-1), /when does this cron run next/);
    } finally {
      delete FAKE_FILES['/workspace/.github/workflows/nightly.yml'];
      delete FAKE_FILES['/workspace/crontab.txt'];
    }
  });
  await check('semver range reader: explain, check, latest (english + hindi)', async () => {
    FAKE_FILES['/workspace/deps.json'] = [
      '{',
      '  "dependencies": {',
      '    "react": "^18.2.0",',
      '    "lodash": "latest",',
      '    "left-pad": "1.2.3 - 2.3.4"',
      '  }',
      '}',
    ];
    try {
      await dispatch('open file deps.json');
      // Cursor on the dependency name finds its range value.
      currentEditor.selection = new Selection(new Position(2, 6), new Position(2, 6));
      await dispatch('explain this version range');
      assert.match(spoken.at(-1), /18\.2\.0 or higher, and below 19\.0\.0/);
      assert.match(spoken.at(-1), /For example, 18\.2\.0 and 18\.9\.0 are allowed/);
      // Dictated version against the cursor range, both ways.
      await dispatch('does version 18.3.1 satisfy this range');
      assert.match(spoken.at(-1), /^Yes, version 18\.3\.1 is allowed/);
      await dispatch('does version 19.0.0 satisfy this range');
      assert.match(spoken.at(-1), /^No,.*not below 19\.0\.0/);
      // Latest allowed is an honest bound, never a registry claim.
      await dispatch('what is the latest allowed version');
      assert.match(spoken.at(-1), /anything below 19\.0\.0 can qualify/);
      assert.match(spoken.at(-1), /no single latest version/);
      assert.match(spoken.at(-1), /registry lookup, which I am not doing/);
      // Dictated version against a dictated range needs no cursor.
      await dispatch('is 2.0.0 allowed by ^1.2.3');
      assert.match(spoken.at(-1), /^No, version 2\.0\.0 is not allowed/);
      await dispatch('explain version range caret 1.2.3');
      assert.match(spoken.at(-1), /below 2\.0\.0/);
      // A tag is refused by name, not explained as versions.
      currentEditor.selection = new Selection(new Position(3, 6), new Position(3, 6));
      await dispatch('explain this version range');
      assert.match(spoken.at(-1), /not a valid version range/);
      assert.match(spoken.at(-1), /tag, a local path or a URL/);
      // Hyphen range top is inclusive.
      currentEditor.selection = new Selection(new Position(4, 6), new Position(4, 6));
      await dispatch('what is the latest allowed version');
      assert.match(spoken.at(-1), /highest allowed version is 2\.3\.4/);
      // Hindi ask, Hindi answer; negation explains nothing.
      currentEditor.selection = new Selection(new Position(2, 6), new Position(2, 6));
      await dispatch('version range samjhao');
      assert.match(spoken.at(-1), /मतलब है/);
      await dispatch('kya version 18.3.1 is range mein chalega');
      assert.match(spoken.at(-1), /^हाँ,/);
      await dispatch('do not explain this version range');
      assert.doesNotMatch(spoken.at(-1), /or higher, and below/);
      // Neighbours and help keep their intents.
      await dispatch('list dependencies');
      assert.doesNotMatch(spoken.at(-1), /version range "\^/);
      await dispatch('help with semver');
      assert.match(spoken.at(-1), /explain this version range/);
    } finally {
      delete FAKE_FILES['/workspace/deps.json'];
    }
  });
  await check('go/rust manifest reader: explain, version, dependencies (english + hindi)', async () => {
    FAKE_FILES['/workspace/go.mod'] = [
      'module github.com/example/myapp',
      '',
      'go 1.22',
      '',
      'toolchain go1.22.5',
      '',
      'require github.com/gin-gonic/gin v1.10.0',
      '',
      'require (',
      '\tgithub.com/spf13/cobra v1.8.1',
      '\tgolang.org/x/text v0.16.0 // indirect',
      ')',
      '',
      'replace github.com/old/lib => ../local/lib',
    ];
    FAKE_FILES['/workspace/Cargo.toml'] = [
      '[package]',
      'name = "myapp"',
      'version = "0.3.1"',
      'edition = "2021"',
      'rust-version = "1.74"',
      '',
      '[dependencies]',
      'serde = { version = "1.0", features = ["derive"] }',
      'tokio = "1.38"',
      '',
      '[dev-dependencies]',
      'criterion = "0.5"',
      '',
      '[features]',
      'default = ["serde"]',
      'full = ["serde", "tokio"]',
    ];
    try {
      await dispatch('open file go.mod');
      await dispatch('explain this go module');
      assert.match(spoken.at(-1), /Go module github\.com\/example\/myapp, for Go 1\.22, toolchain go1\.22\.5/);
      assert.match(spoken.at(-1), /2 direct dependencies: github\.com\/gin-gonic\/gin v1\.10\.0/);
      assert.match(spoken.at(-1), /Plus 1 indirect dependency/);
      assert.match(spoken.at(-1), /1 replace directive: github\.com\/old\/lib replaced by \.\.\/local\/lib/);
      await dispatch('what go version does this need');
      assert.match(spoken.at(-1), /needs Go 1\.22 or newer/);
      await dispatch('list go dependencies');
      assert.match(spoken.at(-1), /2 direct Go dependencies/);
      assert.match(spoken.at(-1), /1 indirect: golang\.org\/x\/text v0\.16\.0/);
      // Hindi ask, Hindi answer; negation explains nothing.
      await dispatch('go module samjhao');
      assert.match(spoken.at(-1), /यह Go module/);
      await dispatch('do not explain this go module');
      assert.doesNotMatch(spoken.at(-1), /direct dependencies:/);
      // Cargo from the workspace root while go.mod is open.
      await dispatch('explain this cargo file');
      assert.match(spoken.at(-1), /Rust package myapp 0\.3\.1, Rust edition 2021, needs Rust 1\.74 or newer/);
      assert.match(spoken.at(-1), /2 direct dependencies: serde 1\.0, tokio 1\.38/);
      assert.match(spoken.at(-1), /Plus 1 dev dependency/);
      assert.match(spoken.at(-1), /2 features: default, full; default turns on serde/);
      await dispatch('open file Cargo.toml');
      await dispatch('what rust version does this need');
      assert.match(spoken.at(-1), /needs Rust 1\.74 or newer; the edition is 2021/);
      await dispatch('list rust dependencies');
      assert.match(spoken.at(-1), /2 direct Rust dependencies: serde 1\.0, tokio 1\.38/);
      assert.match(spoken.at(-1), /1 dev dependencies: criterion 0\.5/);
      await dispatch('cargo file samjhao');
      assert.match(spoken.at(-1), /यह Rust package myapp/);
      await dispatch('never explain this cargo file');
      assert.doesNotMatch(spoken.at(-1), /direct dependencies:/);
      // Neighbours and help keep their intents.
      await dispatch('list dependencies');
      assert.doesNotMatch(spoken.at(-1), /Rust package myapp/);
      await dispatch('help with cargo');
      assert.match(spoken.at(-1), /explain this cargo file/);
      assert.match(spoken.at(-1), /explain this go module/);
    } finally {
      delete FAKE_FILES['/workspace/go.mod'];
      delete FAKE_FILES['/workspace/Cargo.toml'];
    }
  });
  await check('pyproject reader: explain, python version, dependencies (english + hindi)', async () => {
    FAKE_FILES['/workspace/pyproject.toml'] = [
      '[build-system]',
      'requires = ["hatchling"]',
      'build-backend = "hatchling.build"',
      '',
      '[project]',
      'name = "demo-app"',
      'version = "1.2.3"',
      'description = "A demo app"',
      'requires-python = ">=3.11"',
      'dependencies = [',
      '  "requests>=2.31", # http',
      '  "click~=8.1",',
      ']',
      '',
      '[project.optional-dependencies]',
      'dev = ["pytest>=8"]',
      '',
      '[project.scripts]',
      'demo = "demo.cli:main"',
      '',
      '[tool.pytest.ini_options]',
      'testpaths = ["tests"]',
      '',
      '[tool.ruff]',
      'line-length = 88',
    ];
    try {
      // Found from a Python file in a subfolder, walking up.
      await dispatch('open file script.py');
      await dispatch('explain this pyproject');
      assert.match(spoken.at(-1), /project demo-app, version 1\.2\.3/);
      assert.match(spoken.at(-1), /Requires Python >=3\.11/);
      assert.match(spoken.at(-1), /2 dependencies: requests>=2\.31, click~=8\.1/);
      assert.match(spoken.at(-1), /optional group.*dev \(1: pytest>=8\)/);
      assert.match(spoken.at(-1), /Scripts: demo/);
      assert.match(spoken.at(-1), /Build backend hatchling\.build/);
      assert.match(spoken.at(-1), /Tool sections: pytest, ruff/);
      assert.match(spoken.at(-1), /Nothing was installed/);
      await dispatch('what python version does this need');
      assert.match(spoken.at(-1), /requires Python >=3\.11/);
      await dispatch('list python dependencies');
      assert.match(spoken.at(-1), /2 Python dependencies for demo-app/);
      // The open pyproject itself is read too.
      await dispatch('open file pyproject.toml');
      await dispatch('explain this pyproject');
      assert.match(spoken.at(-1), /project demo-app/);
      // Hindi ask, Hindi answer; negation explains nothing.
      await dispatch('pyproject samjhao');
      assert.match(spoken.at(-1), /में project demo-app है/);
      await dispatch('python ka kaunsa version chahiye');
      assert.match(spoken.at(-1), /Python >=3\.11 चाहिए/);
      await dispatch('do not explain this pyproject');
      assert.doesNotMatch(spoken.at(-1), /project demo-app, version/);
      // Neighbours keep their intents: bare list dependencies is
      // still package.json, project summary is still the workspace.
      await dispatch('list dependencies');
      assert.doesNotMatch(spoken.at(-1), /Python dependencies for demo-app/);
      await dispatch('help with pyproject');
      assert.match(spoken.at(-1), /explain this pyproject/);
      assert.match(spoken.at(-1), /list python dependencies/);
      // requirements.txt fallback when there is no pyproject.
      delete FAKE_FILES['/workspace/pyproject.toml'];
      FAKE_FILES['/workspace/requirements.txt'] = [
        'requests>=2.31',
        '-r base.txt',
        'click',
      ];
      await dispatch('open file script.py');
      await dispatch('list python dependencies');
      assert.match(spoken.at(-1), /2 Python dependencies.*requirements\.txt/);
      assert.match(spoken.at(-1), /1 option line was not followed/);
      await dispatch('what python version does this need');
      assert.match(spoken.at(-1), /does not declare a Python version/);
    } finally {
      delete FAKE_FILES['/workspace/pyproject.toml'];
      delete FAKE_FILES['/workspace/requirements.txt'];
    }
  });
  await check('makefile reader: explain, targets, target (english + hindi)', async () => {
    FAKE_FILES['/workspace/Makefile'] = [
      'CC = gcc',
      'API_TOKEN = e2e-secret-value',
      'include common.mk',
      '.PHONY: all clean',
      'all: build test',
      'build: CFLAGS = -O3',
      'build: main.o util.o | dist',
      '\t$(CC) -o app main.o util.o',
      '\tAPI_TOKEN=xyzsecret ./deploy.sh --flag',
      'test: build',
      '\t./run-tests.sh',
      '%.o: %.c',
      '\t$(CC) -c $<',
      'clean::',
      '\trm -rf dist',
    ];
    try {
      // Found from a file in a subfolder, walking up; make not run,
      // secret values never spoken.
      await dispatch('open file script.py');
      await dispatch('explain this makefile');
      assert.match(spoken.at(-1), /did not run make; this is read-only/);
      assert.match(spoken.at(-1), /default target is all/);
      assert.match(spoken.at(-1), /5 targets: all \(default, \.PHONY\), build/);
      assert.match(spoken.at(-1), /API_TOKEN \(value hidden\)/);
      assert.doesNotMatch(spoken.at(-1), /e2e-secret-value/);
      assert.match(spoken.at(-1), /includes common\.mk — named only, not followed/);
      await dispatch('what targets does this makefile have');
      assert.match(spoken.at(-1), /has 5 targets:/);
      assert.match(spoken.at(-1), /%\.o \(pattern rule\)/);
      await dispatch('what does the build target do');
      assert.match(spoken.at(-1), /build is a target/);
      assert.match(spoken.at(-1), /depends on: main\.o, util\.o/);
      assert.match(spoken.at(-1), /Order-only prerequisites: dist/);
      assert.match(spoken.at(-1), /recipe has 2 commands, starting with: variable CC, deploy\.sh/);
      assert.doesNotMatch(spoken.at(-1), /xyzsecret|--flag/);
      // The open Makefile itself is read too.
      await dispatch('open file Makefile');
      await dispatch('explain this makefile');
      assert.match(spoken.at(-1), /default target is all/);
      // Hindi ask, Hindi answer; negations explain nothing.
      await dispatch('makefile samjhao');
      assert.match(spoken.at(-1), /यह Makefile है। मैंने make नहीं चलाया/);
      await dispatch('makefile ke targets batao');
      assert.match(spoken.at(-1), /targets हैं/);
      await dispatch('do not explain this makefile');
      assert.doesNotMatch(spoken.at(-1), /default target is all/);
      await dispatch('makefile mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /default target/);
      // Neighbours keep their intents.
      await dispatch('list tasks');
      assert.doesNotMatch(spoken.at(-1), /targets: all/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /default target is all/);
      await dispatch('help with makefile');
      assert.match(spoken.at(-1), /explain this makefile/);
    } finally {
      delete FAKE_FILES['/workspace/Makefile'];
    }
  });
  await check('cmake reader: explain, targets, links (english + hindi)', async () => {
    FAKE_FILES['/workspace/CMakeLists.txt'] = [
      'cmake_minimum_required(VERSION 3.20)',
      'project(demo VERSION 1.2.3 LANGUAGES CXX)',
      'set(CMAKE_CXX_STANDARD 17)',
      'set(API_TOKEN e2e-secret-value)',
      'option(BUILD_TESTS "Build tests" ON)',
      'find_package(Boost REQUIRED COMPONENTS system)',
      'add_library(core STATIC src/core.cpp src/util.cpp)',
      'add_executable(app src/main.cpp)',
      'target_link_libraries(app PRIVATE core Boost::system $<CONFIG:Debug>)',
      'target_include_directories(app PUBLIC include)',
      'add_subdirectory(lib)',
      'install(TARGETS app)',
      'enable_testing()',
      'add_test(NAME smoke COMMAND app)',
    ];
    FAKE_FILES['/workspace/lib/CMakeLists.txt'] = [
      'add_library(widget SHARED widget.cpp)',
      'target_link_libraries(widget PUBLIC core)',
    ];
    try {
      // Found from a file in the workspace root; cmake not run,
      // secret values and generator expressions never spoken raw,
      // subdirectory targets named as such.
      await dispatch('open file script.py');
      await dispatch('explain this cmake');
      assert.match(spoken.at(-1), /did not run cmake; this is read-only/);
      assert.match(spoken.at(-1), /project is demo, version 1\.2\.3/);
      assert.match(spoken.at(-1), /2 targets \(1 executable, 1 library\)/);
      assert.match(spoken.at(-1), /API_TOKEN \(value hidden\)/);
      assert.doesNotMatch(spoken.at(-1), /e2e-secret-value/);
      assert.match(spoken.at(-1), /Subdirectory lib defines 1 target: widget/);
      assert.match(spoken.at(-1), /Testing is enabled/);
      await dispatch('what targets does this cmake have');
      assert.match(spoken.at(-1), /has 3 targets:/);
      assert.match(spoken.at(-1), /widget \(shared library, 1 source file\) in subdirectory lib/);
      await dispatch('what does the app target link');
      assert.match(spoken.at(-1), /It links: private: core, Boost::system, generator expression/);
      assert.doesNotMatch(spoken.at(-1), /\$</);
      assert.match(spoken.at(-1), /Include directories: public: include/);
      await dispatch('what libraries does the widget target use');
      assert.match(spoken.at(-1), /in subdirectory lib/);
      assert.match(spoken.at(-1), /It links: public: core/);
      // The open CMakeLists.txt itself is read too.
      await dispatch('open file CMakeLists.txt');
      await dispatch('explain this cmakelists');
      assert.match(spoken.at(-1), /project is demo/);
      // Hindi ask, Hindi answer; negations explain nothing.
      await dispatch('cmake samjhao');
      assert.match(spoken.at(-1), /यह CMakeLists\.txt है। मैंने cmake नहीं चलाया/);
      await dispatch('cmake ke targets batao');
      assert.match(spoken.at(-1), /targets हैं/);
      await dispatch('do not explain this cmake');
      assert.doesNotMatch(spoken.at(-1), /project is demo/);
      await dispatch('cmake mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /project demo/);
      // Neighbours keep their intents.
      await dispatch('list tasks');
      assert.doesNotMatch(spoken.at(-1), /targets:/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /project is demo/);
      await dispatch('help with cmake');
      assert.match(spoken.at(-1), /explain this makefile/);
    } finally {
      delete FAKE_FILES['/workspace/CMakeLists.txt'];
      delete FAKE_FILES['/workspace/lib/CMakeLists.txt'];
    }
  });
  await check('conan and vcpkg reader: explain, deps (english + hindi)', async () => {
    FAKE_FILES['/workspace/conanfile.txt'] = [
      '[requires]',
      'fmt/10.2.1',
      'spdlog/1.12.0',
      '[tool_requires]',
      'cmake/3.27.0',
      '[generators]',
      'CMakeDeps',
      '[options]',
      'fmt:shared=True',
      'fmt:api_key=e2e-secret-value',
    ];
    FAKE_FILES['/workspace/vcpkg.json'] = [
      JSON.stringify({
        name: 'demo',
        version: '1.0.0',
        'builtin-baseline': 'e2e-full-baseline-hash',
        dependencies: [
          'fmt',
          { name: 'boost-asio', features: ['ssl'], platform: 'windows' },
        ],
        overrides: [{ name: 'fmt', version: '10.2.1' }],
      }),
    ];
    FAKE_FILES['/workspace/vcpkg-configuration.json'] = [
      JSON.stringify({
        'default-registry': {
          kind: 'git',
          repository: 'https://github.com/microsoft/vcpkg',
        },
      }),
    ];
    try {
      // Discovered beside a file in the workspace root; conan
      // and vcpkg are not run, secret option values hidden.
      await dispatch('open file script.py');
      await dispatch('explain this conanfile');
      assert.match(spoken.at(-1), /did not run conan or vcpkg or download anything; this is read-only/);
      assert.match(spoken.at(-1), /requires 2 packages: fmt version 10\.2\.1, spdlog version 1\.12\.0/);
      assert.match(spoken.at(-1), /tool requirements \(1\) are separate: cmake version 3\.27\.0/);
      assert.match(spoken.at(-1), /fmt:api_key \(value hidden\)/);
      assert.doesNotMatch(spoken.at(-1), /e2e-secret-value/);
      await dispatch('list conan dependencies');
      assert.match(spoken.at(-1), /Conan dependencies from conanfile\.txt/);
      // vcpkg manifest plus neighbouring registry config, host
      // only, baseline never read out in full.
      await dispatch('explain this vcpkg manifest');
      assert.match(spoken.at(-1), /vcpkg manifest for package demo, version 1\.0\.0/);
      assert.match(spoken.at(-1), /boost-asio \(with features ssl; on platform windows\)/);
      assert.match(spoken.at(-1), /Overrides: fmt pinned to version 10\.2\.1/);
      assert.match(spoken.at(-1), /builtin-baseline is pinned/);
      assert.doesNotMatch(spoken.at(-1), /e2e-full-baseline-hash/);
      assert.match(spoken.at(-1), /Registries \(host only\): default git registry at host github\.com/);
      assert.doesNotMatch(spoken.at(-1), /microsoft\/vcpkg/);
      // The open conanfile itself is read too.
      await dispatch('open file conanfile.txt');
      await dispatch('explain this conanfile');
      assert.match(spoken.at(-1), /requires 2 packages/);
      // Hindi ask, Hindi answer; negations explain nothing.
      await dispatch('conanfile samjhao');
      assert.match(spoken.at(-1), /यह conanfile\.txt है/);
      await dispatch('conan dependencies batao');
      assert.match(spoken.at(-1), /packages चाहिए/);
      await dispatch('यह vcpkg समझाओ');
      assert.match(spoken.at(-1), /यह vcpkg\.json है/);
      await dispatch('do not explain this conanfile');
      assert.doesNotMatch(spoken.at(-1), /requires 2 packages/);
      await dispatch('conanfile mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /packages चाहिए/);
      // Neighbours keep their intents.
      await dispatch('list dependencies');
      assert.doesNotMatch(spoken.at(-1), /Conan dependencies/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /requires 2 packages/);
      await dispatch('help with conan');
      assert.match(spoken.at(-1), /list dependencies/);
      await dispatch('help with vcpkg');
      assert.match(spoken.at(-1), /list dependencies/);
    } finally {
      delete FAKE_FILES['/workspace/conanfile.txt'];
      delete FAKE_FILES['/workspace/vcpkg.json'];
      delete FAKE_FILES['/workspace/vcpkg-configuration.json'];
    }
  });
  await check('maven pom reader: explain, deps, plugins (english + hindi)', async () => {
    FAKE_FILES['/workspace/pom.xml'] = [
      '<project>',
      '  <parent><groupId>org.springframework.boot</groupId>',
      '  <artifactId>spring-boot-starter-parent</artifactId><version>3.2.0</version></parent>',
      '  <artifactId>demo</artifactId>',
      '  <properties><java.version>17</java.version>',
      '  <junit.version>5.10.2</junit.version>',
      '  <sonar.token>e2e-secret-value</sonar.token></properties>',
      '  <modules><module>core</module></modules>',
      '  <dependencies><dependency><groupId>org.junit.jupiter</groupId>',
      '  <artifactId>junit-jupiter</artifactId><version>${junit.version}</version>',
      '  <scope>test</scope></dependency></dependencies>',
      '  <repositories><repository><id>corp</id>',
      '  <url>https://deploy:e2e-pass@maven.corp.example/releases</url>',
      '  </repository></repositories>',
      '  <build><plugins><plugin><artifactId>maven-compiler-plugin</artifactId>',
      '  <version>3.11.0</version><executions><execution><phase>compile</phase>',
      '  <goals><goal>compile</goal></goals></execution></executions>',
      '  </plugin></plugins></build>',
      '</project>',
    ];
    FAKE_FILES['/workspace/settings.xml'] = [
      '<settings><servers><server><password>e2e-settings-secret</password>',
      '</server></servers></settings>',
    ];
    try {
      // Discovered beside a file in the workspace root; mvn is
      // not run, settings.xml is not read, secrets hidden and
      // repository credentials stripped to the host.
      await dispatch('open file script.py');
      await dispatch('explain this pom');
      assert.match(spoken.at(-1), /did not run mvn or download anything; this is read-only/);
      assert.match(spoken.at(-1), /settings\.xml was not read/);
      assert.match(spoken.at(-1), /artifactId demo, version 3\.2\.0 \(inherited from the parent\)/);
      assert.match(spoken.at(-1), /java\.version = 17/);
      assert.match(spoken.at(-1), /sonar\.token \(value hidden\)/);
      assert.doesNotMatch(spoken.at(-1), /e2e-secret-value/);
      assert.doesNotMatch(spoken.at(-1), /e2e-pass/);
      assert.doesNotMatch(spoken.at(-1), /e2e-settings-secret/);
      assert.match(spoken.at(-1), /corp at host maven\.corp\.example/);
      await dispatch('list maven dependencies');
      assert.match(spoken.at(-1), /Maven dependencies from pom\.xml \(1\): org\.junit\.jupiter:junit-jupiter, version 5\.10\.2, scope test/);
      await dispatch('what plugins does this build use');
      assert.match(spoken.at(-1), /Build plugins from pom\.xml \(1\): maven-compiler-plugin, version 3\.11\.0, executions: compile at phase compile/);
      // The open pom itself is read too.
      await dispatch('open file pom.xml');
      await dispatch('explain this pom');
      assert.match(spoken.at(-1), /artifactId demo/);
      // Hindi ask, Hindi answer; negations explain nothing.
      await dispatch('pom samjhao');
      assert.match(spoken.at(-1), /यह pom\.xml है/);
      await dispatch('maven dependencies batao');
      assert.match(spoken.at(-1), /Maven dependencies/);
      await dispatch('do not explain this pom');
      assert.doesNotMatch(spoken.at(-1), /artifactId demo/);
      await dispatch('pom mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /यह pom\.xml है/);
      // Neighbours keep their intents.
      await dispatch('list dependencies');
      assert.doesNotMatch(spoken.at(-1), /Maven dependencies/);
      await dispatch('explain this gradle build');
      assert.doesNotMatch(spoken.at(-1), /Maven project/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /artifactId demo/);
      await dispatch('help with maven');
      assert.match(spoken.at(-1), /list dependencies/);
      await dispatch('help with pom');
      assert.match(spoken.at(-1), /list dependencies/);
    } finally {
      delete FAKE_FILES['/workspace/pom.xml'];
      delete FAKE_FILES['/workspace/settings.xml'];
    }
  });
  await check('airflow DAG reader: explain, tasks, deps (english + hindi)', async () => {
    FAKE_FILES['/workspace/dags/etl.py'] = [
      'from airflow import DAG',
      'from airflow.operators.bash import BashOperator',
      'from airflow.operators.python import PythonOperator',
      "default_args = {'owner': 'data-team', 'retries': 2}",
      'with DAG(',
      "    dag_id='etl_daily',",
      "    schedule='@daily',",
      '    catchup=False,',
      "    tags=['etl', 'prod'],",
      '    default_args=default_args,',
      ') as dag:',
      "    extract = BashOperator(task_id='extract',",
      "        bash_command='python /opt/etl/extract.py --token e2e-secret-value')",
      "    transform = PythonOperator(task_id='transform',",
      '        python_callable=run_transform)',
      "    load = BashOperator(task_id='load',",
      "        bash_command='psql -h db.internal',",
      "        postgres_conn_id='warehouse_pg', password='e2e-password')",
      '    extract >> transform >> load',
    ];
    try {
      // Discovered in the dags folder beside the open file;
      // Airflow and Python are not run, the bash command is
      // summarized and secret values are hidden.
      await dispatch('open file package.json');
      await dispatch('explain this dag');
      assert.match(spoken.at(-1), /Airflow DAG etl_daily, defined with with DAG/);
      assert.match(spoken.at(-1), /did not run Airflow or Python or import this file; this is read-only/);
      assert.match(spoken.at(-1), /scheduled daily, at midnight \(@daily\)/);
      assert.match(spoken.at(-1), /Catchup is off/);
      assert.match(spoken.at(-1), /It has 3 tasks/);
      await dispatch('list dag tasks');
      assert.match(spoken.at(-1), /There are 3 tasks, in file order: extract \(BashOperator/);
      assert.match(spoken.at(-1), /runs the bash program python/);
      assert.match(spoken.at(-1), /transform \(PythonOperator; calls run_transform\)/);
      assert.match(spoken.at(-1), /connection warehouse_pg/);
      assert.match(spoken.at(-1), /password value hidden/);
      assert.doesNotMatch(spoken.at(-1), /extract\.py|e2e-secret-value|e2e-password|db\.internal/);
      await dispatch('what runs after the extract task');
      assert.match(spoken.at(-1), /After extract runs: transform/);
      await dispatch('what runs before load');
      assert.match(spoken.at(-1), /Before load runs: transform/);
      // A second DAG file in dags/ is listed, not guessed at.
      FAKE_FILES['/workspace/dags/other.py'] = [
        "with DAG(dag_id='other_dag') as dag:",
        '    pass',
      ];
      await dispatch('explain this dag');
      assert.match(spoken.at(-1), /2 DAG files in the dags folder: etl\.py, other\.py/);
      delete FAKE_FILES['/workspace/dags/other.py'];
      // The open DAG file itself is read too.
      await dispatch('open file etl.py');
      await dispatch('explain this airflow dag');
      assert.match(spoken.at(-1), /Airflow DAG etl_daily/);
      // Hindi ask, Hindi answer; negations explain nothing.
      await dispatch('dag samjhao');
      assert.match(spoken.at(-1), /यह etl\.py है, Airflow DAG etl_daily/);
      await dispatch('dag ke tasks batao');
      assert.match(spoken.at(-1), /3 tasks हैं/);
      await dispatch('extract task ke baad kya chalta hai');
      assert.match(spoken.at(-1), /extract के बाद चलता है: transform/);
      await dispatch('do not explain this dag');
      assert.doesNotMatch(spoken.at(-1), /Airflow DAG etl_daily/);
      await dispatch('dag mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /etl_daily/);
      // Neighbours keep their intents.
      await dispatch('list tasks');
      assert.doesNotMatch(spoken.at(-1), /There are 3 tasks/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /Airflow DAG etl_daily/);
      await dispatch('help with airflow');
      assert.match(spoken.at(-1), /list dependencies/);
      await dispatch('help with dag');
      assert.match(spoken.at(-1), /list dependencies/);
    } finally {
      delete FAKE_FILES['/workspace/dags/etl.py'];
      delete FAKE_FILES['/workspace/dags/other.py'];
    }
  });
  await check('bazel reader: explain, targets, deps (english + hindi)', async () => {
    FAKE_FILES['/workspace/src/BUILD.bazel'] = [
      'load("@rules_cc//cc:defs.bzl", "cc_binary", "cc_library")',
      'package(default_visibility = ["//visibility:public"])',
      'cc_library(name = "core", srcs = ["core.cpp"], tags = ["manual"])',
      'cc_binary(',
      '    name = "app",',
      '    srcs = glob(["*.cpp"]),',
      '    deps = [":core"] + select({"//conditions:default": [":core"]}),',
      '    api_token = "e2e-secret-value",',
      ')',
      'cc_test(name = "core_test", srcs = ["core_test.cpp"], deps = [":core"])',
    ];
    FAKE_FILES['/workspace/MODULE.bazel'] = [
      'module(name = "demo", version = "1.2.3")',
      'bazel_dep(name = "abseil-cpp", version = "20240116.0")',
    ];
    try {
      // Found beside the open file in src/, with the module
      // walking up to the root; bazel not run, secrets hidden,
      // select()/glob() noted rather than evaluated.
      await dispatch('open file script.py');
      await dispatch('explain this bazel build');
      assert.match(spoken.at(-1), /did not run bazel; this is read-only/);
      assert.match(spoken.at(-1), /3 targets \(1 binary, 1 library, 1 test\)/);
      assert.match(spoken.at(-1), /app \(cc_binary, binary\)/);
      assert.match(spoken.at(-1), /package default visibility is: \/\/visibility:public/);
      assert.match(spoken.at(-1), /module is demo, version 1\.2\.3/);
      assert.match(spoken.at(-1), /api_token/);
      assert.doesNotMatch(spoken.at(-1), /e2e-secret-value/);
      await dispatch('what targets does this bazel file have');
      assert.match(spoken.at(-1), /has 3 targets \(/);
      assert.match(spoken.at(-1), /core_test \(cc_test, test\)/);
      await dispatch('what does the app target depend on');
      assert.match(spoken.at(-1), /It depends on: :core, :core/);
      assert.match(spoken.at(-1), /select\(\), so they are conditional/);
      assert.match(spoken.at(-1), /srcs come from glob\(\)/);
      assert.doesNotMatch(spoken.at(-1), /e2e-secret-value/);
      // The open BUILD.bazel itself is read too.
      await dispatch('open file BUILD.bazel');
      await dispatch('explain this bazel build');
      assert.match(spoken.at(-1), /This is BUILD\.bazel/);
      // Hindi ask, Hindi answer; negations explain nothing.
      await dispatch('bazel build samjhao');
      assert.match(spoken.at(-1), /यह BUILD\.bazel है। मैंने bazel नहीं चलाया/);
      await dispatch('bazel targets batao');
      assert.match(spoken.at(-1), /targets हैं/);
      await dispatch('do not explain this bazel build');
      assert.doesNotMatch(spoken.at(-1), /module is demo/);
      await dispatch('bazel mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /targets हैं/);
      // Neighbours keep their intents.
      await dispatch('what targets does this makefile have');
      assert.doesNotMatch(spoken.at(-1), /cc_binary/);
      await dispatch('what targets does this cmake have');
      assert.doesNotMatch(spoken.at(-1), /cc_binary/);
      await dispatch('explain this gradle build');
      assert.doesNotMatch(spoken.at(-1), /cc_binary/);
      await dispatch('list tasks');
      assert.doesNotMatch(spoken.at(-1), /targets:/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /module is demo/);
      await dispatch('help with bazel');
      assert.match(spoken.at(-1), /explain this makefile/);
    } finally {
      delete FAKE_FILES['/workspace/src/BUILD.bazel'];
      delete FAKE_FILES['/workspace/MODULE.bazel'];
    }
  });
  await check('gitlab ci reader: explain, jobs, job (english + hindi)', async () => {
    FAKE_FILES['/workspace/.gitlab-ci.yml'] = [
      'stages: [build, test, deploy]',
      'image: node:20',
      'workflow:',
      '  rules:',
      "    - if: $CI_PIPELINE_SOURCE == 'merge_request_event'",
      'include:',
      "  - local: 'ci/templates.yml'",
      "  - template: 'Security/SAST.gitlab-ci.yml'",
      'variables:',
      '  GLOBAL_TOKEN: e2e-secret-value',
      '.base:',
      '  image: alpine:3.19',
      'build:',
      '  extends: .base',
      '  stage: build',
      '  script:',
      '    - npm ci',
      '    - TOKEN=e2e-script-secret npm run build',
      '  artifacts:',
      '    paths: [dist/]',
      'deploy:',
      '  stage: deploy',
      '  when: manual',
      '  only: [main]',
      '  needs: [build]',
      '  script: ./deploy.sh',
    ];
    FAKE_FILES['/workspace/ci/templates.yml'] = [
      'lint:',
      '  stage: test',
      '  script: [npm run lint]',
    ];
    try {
      // Found walking up from src/script.py; local include read
      // one level, template include named not fetched, secrets
      // never spoken, no pipeline triggered.
      await dispatch('open file script.py');
      await dispatch('explain this gitlab ci');
      assert.match(spoken.at(-1), /3 stages, in order: build \(1 job\), test \(1 job\), deploy \(1 job\)/);
      assert.match(spoken.at(-1), /local include ci\/templates\.yml, read, 1 job from it/);
      assert.match(spoken.at(-1), /template include Security\/SAST\.gitlab-ci\.yml, named only, not fetched/);
      assert.match(spoken.at(-1), /Workflow rules are present \(1 rule\)/);
      assert.match(spoken.at(-1), /I did not trigger a pipeline; this is read-only and offline/);
      assert.doesNotMatch(spoken.at(-1), /e2e-secret-value/);
      await dispatch('list gitlab jobs');
      assert.match(spoken.at(-1), /Job lint, stage test, from include ci\/templates\.yml/);
      assert.match(spoken.at(-1), /Job deploy, stage deploy, when: manual, only on main/);
      assert.match(spoken.at(-1), /Hidden template jobs/);
      await dispatch('what does the build job do');
      assert.match(spoken.at(-1), /It extends \.base; inherited keys: image/);
      assert.match(spoken.at(-1), /script has 2 commands, starting with: npm and npm/);
      assert.doesNotMatch(spoken.at(-1), /e2e-script-secret/);
      // The open .gitlab-ci.yml itself is read too, and YAML key
      // navigation on it keeps its own intent.
      await dispatch('open file .gitlab-ci.yml');
      await dispatch('explain this gitlab ci');
      assert.match(spoken.at(-1), /default image is node:20/);
      await dispatch('what keys are here');
      assert.match(spoken.at(-1), /keys: stages/);
      // Hindi ask, Hindi answer; negations explain nothing.
      await dispatch('gitlab ci samjhao');
      assert.match(spoken.at(-1), /यह \.gitlab-ci\.yml है, एक GitLab CI pipeline।/);
      assert.match(spoken.at(-1), /मैंने कोई pipeline नहीं चलाया/);
      await dispatch('gitlab jobs batao');
      assert.match(spoken.at(-1), /jobs हैं।/);
      await dispatch('do not explain this gitlab ci');
      assert.doesNotMatch(spoken.at(-1), /stages, in order/);
      await dispatch('gitlab ci mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /stages/);
      // Neighbours keep their intents.
      await dispatch('explain this workflow');
      assert.match(spoken.at(-1), /does not look like a GitHub Actions workflow/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /GitLab CI pipeline/);
      await dispatch('help with gitlab');
      assert.match(spoken.at(-1), /explain this workflow/);
    } finally {
      delete FAKE_FILES['/workspace/.gitlab-ci.yml'];
      delete FAKE_FILES['/workspace/ci/templates.yml'];
    }
  });
  await check('pre-commit reader: explain, hooks, commit (english + hindi)', async () => {
    FAKE_FILES['/workspace/.pre-commit-config.yaml'] = [
      'default_stages: [commit, push]',
      'default_language_version:',
      '  python: python3.11',
      "exclude: '^docs/'",
      'ci:',
      '  autofix_prs: true',
      '  skip: [check-yaml]',
      'repos:',
      '  - repo: https://user:e2e-secret-value@github.com/pre-commit/pre-commit-hooks',
      '    rev: v4.5.0',
      '    hooks:',
      '      - id: trailing-whitespace',
      '      - id: check-yaml',
      '        stages: [commit]',
      '        args: [--unsafe]',
      '      - id: manual-thing',
      '        stages: [manual]',
      '  - repo: local',
      '    hooks:',
      '      - id: my-check',
      '        entry: python scripts/check.py --token e2e-entry-secret',
      '        language: python',
      '        stages: [push]',
    ];
    try {
      // Found walking up from src/script.py; repo spoken as host
      // only, credentials and full entry never spoken, no hook run.
      await dispatch('open file script.py');
      await dispatch('explain this pre-commit config');
      assert.match(spoken.at(-1), /2 repos and 4 hooks in total, 1 of them local/);
      assert.match(spoken.at(-1), /default stages are set to commit and push/);
      assert.match(spoken.at(-1), /A ci section is present: autofix_prs is on, hooks skipped in ci: check-yaml/);
      assert.match(spoken.at(-1), /top-level exclude pattern is present/);
      assert.match(spoken.at(-1), /I did not install or run any hooks; this is read-only and offline/);
      assert.doesNotMatch(spoken.at(-1), /e2e-secret-value/);
      await dispatch('list pre-commit hooks');
      assert.match(spoken.at(-1), /Repo 1, a repo from github\.com, rev v4\.5\.0, 3 hooks:/);
      assert.match(spoken.at(-1), /check-yaml \(stages commit; 1 arg\)/);
      assert.match(spoken.at(-1), /my-check \(stages push; language python; entry starts with python\)/);
      assert.doesNotMatch(spoken.at(-1), /e2e-secret-value|e2e-entry-secret|pre-commit\/pre-commit-hooks/);
      await dispatch('what hooks run on commit');
      assert.match(spoken.at(-1), /^2 hooks run on commit\./);
      assert.match(spoken.at(-1), /With commit in their stages: check-yaml\./);
      assert.match(spoken.at(-1), /default_stages \(commit and push\) applies and includes commit: trailing-whitespace\./);
      assert.match(spoken.at(-1), /Manual-only hooks, which do not run on commit by themselves: manual-thing\./);
      // The open config itself is read too, and YAML key
      // navigation on it keeps its own intent.
      await dispatch('open file .pre-commit-config.yaml');
      await dispatch('explain this pre-commit config');
      assert.match(spoken.at(-1), /Default language versions: python python3\.11/);
      await dispatch('what keys are here');
      assert.match(spoken.at(-1), /keys: default_stages/);
      // Hindi ask, Hindi answer; negations explain nothing.
      await dispatch('pre-commit config samjhao');
      assert.match(spoken.at(-1), /यह \.pre-commit-config\.yaml है, एक pre-commit config।/);
      assert.match(spoken.at(-1), /मैंने कोई hook install या run नहीं किया/);
      await dispatch('pre-commit hooks batao');
      assert.match(spoken.at(-1), /hooks हैं।/);
      await dispatch('do not explain this pre-commit config');
      assert.doesNotMatch(spoken.at(-1), /repos and .* hooks in total/);
      await dispatch('pre-commit hooks mat batao');
      assert.doesNotMatch(spoken.at(-1), /Repo 1/);
      // Neighbours keep their intents.
      await dispatch('what changed');
      assert.doesNotMatch(spoken.at(-1), /pre-commit config/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /a pre-commit config/);
      await dispatch('help with pre-commit');
      assert.match(spoken.at(-1), /explain this workflow/);
      await dispatch('help with hooks');
      assert.match(spoken.at(-1), /explain this workflow/);
    } finally {
      delete FAKE_FILES['/workspace/.pre-commit-config.yaml'];
    }
  });
  await check('circleci reader: explain, jobs, job (english + hindi)', async () => {
    FAKE_FILES['/workspace/.circleci/config.yml'] = [
      'version: 2.1',
      'orbs:',
      '  node: circleci/node@7.1.0',
      'parameters:',
      '  run_tests:',
      '    type: boolean',
      '    default: true',
      'executors:',
      '  node-exec:',
      '    docker:',
      '      - image: cimg/node:20.11',
      '    resource_class: medium',
      'jobs:',
      '  build:',
      '    docker:',
      '      - image: cimg/node:20.11',
      '    parallelism: 4',
      '    resource_class: large',
      '    environment:',
      '      API_KEY: e2e-secret-value',
      '    steps:',
      '      - checkout',
      '      - run: npm ci',
      '      - run:',
      '          name: Run tests',
      '          command: TOKEN=e2e-token-secret npm test',
      '      - restore_cache:',
      '          keys:',
      '            - v1-deps-{{ checksum "package-lock.json" }}',
      '      - store_artifacts:',
      '          path: /tmp/artifacts',
      '  test:',
      '    executor: node-exec',
      '    steps:',
      '      - attach_workspace:',
      '          at: /tmp/workspace',
      'workflows:',
      '  build_and_test:',
      '    jobs:',
      '      - build',
      '      - test:',
      '          requires: [build]',
      '    triggers:',
      '      - schedule:',
      '          cron: "0 0 * * *"',
      '          filters:',
      '            branches:',
      '              only: main',
    ];
    try {
      // Found walking up from src/script.py to
      // .circleci/config.yml; orbs named not fetched, secrets
      // never spoken, no pipeline triggered.
      await dispatch('open file script.py');
      await dispatch('explain this circleci config');
      assert.match(spoken.at(-1), /a CircleCI config, version 2\.1/);
      assert.match(spoken.at(-1), /node is circleci\/node version 7\.1\.0/);
      assert.match(spoken.at(-1), /build_and_test \(2 jobs, a schedule trigger, cron 0 0 \* \* \*, only on main\)/);
      assert.match(spoken.at(-1), /Pipeline parameters: run_tests \(boolean\)/);
      assert.match(spoken.at(-1), /I did not trigger a pipeline; this is read-only and offline/);
      assert.doesNotMatch(spoken.at(-1), /e2e-secret-value/);
      await dispatch('list circleci jobs');
      assert.match(spoken.at(-1), /Job build, docker image cimg\/node:20\.11, resource class large, parallelism 4, in workflow build_and_test/);
      assert.match(spoken.at(-1), /Job test, on executor node-exec, docker image cimg\/node:20\.11, resource class medium, in workflow build_and_test, requires build/);
      await dispatch('what does the build job do in circleci');
      assert.match(spoken.at(-1), /Environment variables set, names only: API_KEY/);
      assert.match(spoken.at(-1), /run named "Run tests": 1 command, starting with npm/);
      assert.match(spoken.at(-1), /restore_cache, keys: v1-deps-\(checksum of package-lock\.json\)/);
      assert.match(spoken.at(-1), /store_artifacts, path \/tmp\/artifacts/);
      assert.doesNotMatch(spoken.at(-1), /e2e-secret-value|e2e-token-secret/);
      // The open .circleci/config.yml itself is read too, and
      // YAML key navigation on it keeps its own intent.
      await dispatch('open file config.yml');
      await dispatch('explain this circleci config');
      assert.match(spoken.at(-1), /There are 2 jobs in total: build and test/);
      await dispatch('what keys are here');
      assert.match(spoken.at(-1), /keys: version/);
      // Hindi ask, Hindi answer; negations explain nothing.
      await dispatch('circleci config samjhao');
      assert.match(spoken.at(-1), /यह config\.yml है, एक CircleCI config, version 2\.1।/);
      assert.match(spoken.at(-1), /मैंने कोई pipeline नहीं चलाया/);
      await dispatch('circleci jobs batao');
      assert.match(spoken.at(-1), /jobs हैं।/);
      await dispatch('do not explain this circleci config');
      assert.doesNotMatch(spoken.at(-1), /a CircleCI config, version/);
      await dispatch('circleci config mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /version 2\.1/);
      // Neighbours keep their intents: the bare job form is
      // still GitLab's, and the other CI readers keep theirs.
      await dispatch('what does the build job do');
      assert.doesNotMatch(spoken.at(-1), /CircleCI config has/);
      await dispatch('list gitlab jobs');
      assert.doesNotMatch(spoken.at(-1), /CircleCI/);
      await dispatch('list azure jobs');
      assert.doesNotMatch(spoken.at(-1), /CircleCI/);
      await dispatch('list jenkins stages');
      assert.doesNotMatch(spoken.at(-1), /CircleCI/);
      await dispatch('explain this workflow');
      assert.match(spoken.at(-1), /does not look like a GitHub Actions workflow/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /a CircleCI config, version/);
      await dispatch('help with circleci');
      assert.match(spoken.at(-1), /explain this workflow/);
    } finally {
      delete FAKE_FILES['/workspace/.circleci/config.yml'];
    }
  });
  await check('ansible reader: explain, tasks, roles (english + hindi)', async () => {
    FAKE_FILES['/workspace/site.yml'] = [
      '- name: Deploy web',
      '  hosts: webservers',
      '  become: true',
      '  vars:',
      '    db_password: e2e-secret-value',
      '  roles:',
      '    - common',
      '  tasks:',
      '    - name: Copy config',
      '      ansible.builtin.copy:',
      '        src: app.conf',
      '        dest: /etc/app.conf',
      '      tags: [config]',
      '    - name: Extra tasks',
      '      ansible.builtin.include_tasks: tasks/extra.yml',
      '  handlers:',
      '    - name: Restart app',
      '      ansible.builtin.service:',
      '        name: app',
      '        state: restarted',
    ];
    FAKE_FILES['/workspace/tasks/extra.yml'] = [
      '- name: Extra one',
      '  ansible.builtin.debug:',
      '    msg: extra',
    ];
    FAKE_FILES['/workspace/requirements.yml'] = [
      'roles:',
      '  - name: geerlingguy.docker',
      'collections:',
      '  - name: community.general',
    ];
    FAKE_FILES['/workspace/roles/common/tasks/main.yml'] = [
      '- name: Common task',
      '  ansible.builtin.debug:',
      '    msg: common',
    ];
    FAKE_FILES['/workspace/secrets.yml'] = [
      '$ANSIBLE_VAULT;1.1;AES256',
      'e2e-vault-body-secret',
    ];
    try {
      // Found walking up from src/script.py; include read one
      // level, secrets never spoken, ansible never run.
      await dispatch('open file script.py');
      await dispatch('explain this playbook');
      assert.match(spoken.at(-1), /site\.yml is an Ansible playbook with 1 play/);
      assert.match(spoken.at(-1), /Play 1, "Deploy web" runs on hosts webservers; become is on \(sudo\)/);
      assert.match(spoken.at(-1), /include_tasks tasks\/extra\.yml read, with 1 task/);
      assert.match(spoken.at(-1), /I did not run Ansible or connect anywhere; this is read-only and offline/);
      assert.doesNotMatch(spoken.at(-1), /e2e-secret-value/);
      await dispatch('list ansible tasks');
      assert.match(spoken.at(-1), /1\. Copy config \(module copy\)/);
      assert.match(spoken.at(-1), /Restart app \(module service, a handler\)/);
      assert.match(spoken.at(-1), /From tasks\/extra\.yml, 1 task: 1\. Extra one \(module debug\)/);
      await dispatch('what roles does this use');
      assert.match(spoken.at(-1), /Roles from site\.yml: common/);
      assert.match(spoken.at(-1), /Roles from requirements\.yml: geerlingguy\.docker/);
      assert.match(spoken.at(-1), /Collections from requirements\.yml: community\.general/);
      assert.match(spoken.at(-1), /Local roles folder: common/);
      // The open playbook itself is read too, YAML key
      // navigation on it keeps its own intent, and a vault
      // file is named encrypted, never read further.
      await dispatch('open file site.yml');
      await dispatch('explain this playbook');
      assert.match(spoken.at(-1), /roles applied: common/);
      await dispatch('what keys are here');
      assert.doesNotMatch(spoken.at(-1), /Ansible playbook/);
      await dispatch('open file secrets.yml');
      await dispatch('explain this playbook');
      assert.match(spoken.at(-1), /secrets\.yml is Ansible Vault encrypted, so I did not read it further/);
      assert.doesNotMatch(spoken.at(-1), /e2e-vault-body-secret/);
      // Hindi ask, Hindi answer; negations explain nothing.
      await dispatch('open file site.yml');
      await dispatch('playbook samjhao');
      assert.match(spoken.at(-1), /site\.yml एक Ansible playbook है, जिसमें 1 play हैं।/);
      assert.match(spoken.at(-1), /मैंने Ansible नहीं चलाया/);
      await dispatch('ansible tasks batao');
      assert.match(spoken.at(-1), /tasks हैं, क्रम से:/);
      await dispatch('do not explain this playbook');
      assert.doesNotMatch(spoken.at(-1), /runs on hosts/);
      await dispatch('playbook mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /hosts webservers/);
      // Neighbours keep their intents.
      await dispatch('list tasks');
      assert.doesNotMatch(spoken.at(-1), /Copy config/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /Ansible playbook/);
      await dispatch('explain this gitlab ci');
      assert.doesNotMatch(spoken.at(-1), /Ansible playbook/);
      await dispatch('help with ansible');
      assert.match(spoken.at(-1), /list dependencies/);
    } finally {
      delete FAKE_FILES['/workspace/site.yml'];
      delete FAKE_FILES['/workspace/tasks/extra.yml'];
      delete FAKE_FILES['/workspace/requirements.yml'];
      delete FAKE_FILES['/workspace/roles/common/tasks/main.yml'];
      delete FAKE_FILES['/workspace/secrets.yml'];
    }
  });
  await check('azure pipelines reader: explain, jobs, job (english + hindi)', async () => {
    FAKE_FILES['/workspace/azure-pipelines.yml'] = [
      'trigger:',
      '  branches:',
      '    include: [main]',
      '  paths:',
      '    include: [src/*]',
      'pr: none',
      'pool:',
      '  vmImage: ubuntu-latest',
      'variables:',
      '- name: buildConfiguration',
      '  value: e2e-secret-value',
      '- group: prod-secrets',
      'stages:',
      '- stage: Build',
      '  jobs:',
      '  - job: BuildJob',
      '    steps:',
      '    - task: UseDotNet@2',
      '      displayName: Install .NET',
      '      inputs:',
      '        password: e2e-input-secret',
      '    - script: |',
      '        npm ci',
      '        TOKEN=e2e-script-secret npm test',
      '      displayName: Run tests',
      '    - template: templates/steps.yml',
      '- stage: Deploy',
      '  dependsOn: Build',
      '  jobs:',
      '  - deployment: DeployWeb',
      '    environment: production',
      '    strategy:',
      '      runOnce:',
      '        deploy:',
      '          steps:',
      '          - task: AzureWebApp@1',
    ];
    FAKE_FILES['/workspace/templates/steps.yml'] = [
      'steps:',
      '- script: echo hi',
      '- task: Npm@1',
    ];
    try {
      // Found walking up from src/script.py; local template read
      // one level, secrets never spoken, no pipeline triggered.
      await dispatch('open file script.py');
      await dispatch('explain this azure pipeline');
      assert.match(spoken.at(-1), /CI trigger runs on branches main, for paths src\/\*/);
      assert.match(spoken.at(-1), /pull request trigger is off \(none\)/);
      assert.match(spoken.at(-1), /default pool: vmImage ubuntu-latest/);
      assert.match(spoken.at(-1), /2 stages, in order: Build \(1 job\), Deploy \(1 job\)/);
      assert.match(spoken.at(-1), /variable groups: prod-secrets/);
      assert.match(spoken.at(-1), /local template templates\/steps\.yml, read, holding 2 steps/);
      assert.match(spoken.at(-1), /I did not trigger a pipeline; this is read-only and offline/);
      assert.doesNotMatch(spoken.at(-1), /e2e-secret-value/);
      await dispatch('list azure jobs');
      assert.match(spoken.at(-1), /Job BuildJob, stage Build\./);
      assert.match(spoken.at(-1), /Deployment job DeployWeb, stage Deploy, for environment production/);
      await dispatch('what does the azure build job do');
      assert.match(spoken.at(-1), /could not find a job called build/);
      await dispatch('explain the azure BuildJob job');
      assert.match(spoken.at(-1), /'Install \.NET' \(task Use Dot Net version 2\)/);
      assert.match(spoken.at(-1), /'Run tests' \(a script step with 2 commands, starting with: npm and npm\)/);
      assert.doesNotMatch(spoken.at(-1), /e2e-input-secret|e2e-script-secret/);
      // The open azure-pipelines.yml itself is read too, and YAML
      // key navigation on it keeps its own intent.
      await dispatch('open file azure-pipelines.yml');
      await dispatch('explain this azure pipeline');
      assert.match(spoken.at(-1), /default pool: vmImage ubuntu-latest/);
      await dispatch('what keys are here');
      assert.match(spoken.at(-1), /trigger has 2 keys: branches/);
      // Hindi ask, Hindi answer; negations explain nothing.
      await dispatch('azure pipeline samjhao');
      assert.match(spoken.at(-1), /यह azure-pipelines\.yml है, एक Azure Pipelines pipeline।/);
      assert.match(spoken.at(-1), /मैंने कोई pipeline नहीं चलाया/);
      await dispatch('azure jobs batao');
      assert.match(spoken.at(-1), /jobs हैं/);
      await dispatch('do not explain this azure pipeline');
      assert.doesNotMatch(spoken.at(-1), /stages, in order/);
      await dispatch('azure pipeline mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /stages/);
      // Neighbours keep their intents: the bare pipeline forms
      // stay GitLab's, workflow stays Actions.
      await dispatch('explain this pipeline');
      assert.match(spoken.at(-1), /could not find a \.gitlab-ci\.yml/);
      await dispatch('explain this workflow');
      assert.match(spoken.at(-1), /does not look like a GitHub Actions workflow/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /Azure Pipelines pipeline/);
      await dispatch('help with azure');
      assert.match(spoken.at(-1), /explain this workflow/);
    } finally {
      delete FAKE_FILES['/workspace/azure-pipelines.yml'];
      delete FAKE_FILES['/workspace/templates/steps.yml'];
    }
  });
  await check('gradle reader: explain, dependencies, tasks (english + hindi)', async () => {
    FAKE_FILES['/workspace/build.gradle.kts'] = [
      'plugins {',
      '    alias(libs.plugins.android.application) apply false',
      '    kotlin("android") version "1.9.24"',
      '}',
      'android {',
      '    namespace = "com.example.app"',
      '    compileSdk = 34',
      '    defaultConfig {',
      '        applicationId = "com.example.app"',
      '        minSdk = 24',
      '        targetSdk = 34',
      '        versionName = "1.2"',
      '    }',
      '    compileOptions { sourceCompatibility = JavaVersion.VERSION_17 }',
      '    kotlinOptions { jvmTarget = "17" }',
      '}',
      'repositories { google(); mavenCentral() }',
      'dependencies {',
      '    implementation(libs.androidx.core.ktx)',
      '    implementation("com.squareup.okhttp3:okhttp:4.12.0")',
      '    implementation(project(":core"))',
      '}',
      'tasks.register<Copy>("copyDocs") { from("docs") }',
    ];
    FAKE_FILES['/workspace/settings.gradle.kts'] = [
      'rootProject.name = "Demo"',
      'include(":app", ":core")',
    ];
    FAKE_FILES['/workspace/gradle/libs.versions.toml'] = [
      '[versions]',
      'agp = "8.5.2"',
      '[libraries]',
      'androidx-core-ktx = { module = "androidx.core:core-ktx", version.ref = "agp" }',
      '[plugins]',
      'android-application = { id = "com.android.application", version.ref = "agp" }',
    ];
    FAKE_FILES['/workspace/gradle/wrapper/gradle-wrapper.properties'] = [
      'distributionUrl=https\\://services.gradle.org/distributions/gradle-8.7-bin.zip',
    ];
    FAKE_FILES['/workspace/gradle.properties'] = [
      'org.gradle.parallel=true',
      'android.useAndroidX=true',
      'signing.storePassword=e2e-secret-value',
    ];
    try {
      // Found from a file in the workspace root; gradle not run,
      // secret property values never spoken, settings modules,
      // catalog and wrapper version included.
      await dispatch('open file script.py');
      await dispatch('explain this gradle build');
      assert.match(spoken.at(-1), /did not run gradle or download anything; this is read-only/);
      assert.match(spoken.at(-1), /kotlin android \(version 1\.9\.24\)/);
      assert.match(spoken.at(-1), /compileSdk 34, minSdk 24, targetSdk 34/);
      assert.match(spoken.at(-1), /applicationId com\.example\.app, versionName 1\.2/);
      assert.match(spoken.at(-1), /2 modules are included in the settings file: :app, :core/);
      assert.match(spoken.at(-1), /version catalog gradle\/libs\.versions\.toml/);
      assert.match(spoken.at(-1), /gradle wrapper is version 8\.7 \(bin\)/);
      assert.match(spoken.at(-1), /signing\.storePassword \(value hidden\)/);
      assert.doesNotMatch(spoken.at(-1), /e2e-secret-value/);
      await dispatch('list gradle dependencies');
      assert.match(spoken.at(-1), /declares 3 dependencies:/);
      assert.match(spoken.at(-1), /libs\.androidx\.core\.ktx \(version catalog reference\)/);
      assert.match(spoken.at(-1), /:core \(project dependency\)/);
      await dispatch('what gradle tasks are defined');
      assert.match(spoken.at(-1), /defines 1 task: copyDocs \(Copy type\)/);
      assert.match(spoken.at(-1), /Standard lifecycle tasks are not listed/);
      // The open build file itself is read too.
      await dispatch('open file build.gradle.kts');
      await dispatch('explain this gradle');
      assert.match(spoken.at(-1), /This is build\.gradle\.kts/);
      // Hindi ask, Hindi answer; negations explain nothing.
      await dispatch('gradle build samjhao');
      assert.match(spoken.at(-1), /यह build\.gradle\.kts है। मैंने gradle नहीं चलाया/);
      await dispatch('gradle dependencies batao');
      assert.match(spoken.at(-1), /dependencies हैं/);
      await dispatch('do not explain this gradle build');
      assert.doesNotMatch(spoken.at(-1), /compileSdk 34/);
      await dispatch('gradle build mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /compileSdk 34/);
      // Neighbours keep their intents.
      await dispatch('list dependencies');
      assert.doesNotMatch(spoken.at(-1), /declares 3 dependencies/);
      await dispatch('list tasks');
      assert.doesNotMatch(spoken.at(-1), /copyDocs/);
      await dispatch('what targets does this makefile have');
      assert.doesNotMatch(spoken.at(-1), /copyDocs/);
      await dispatch('what targets does this cmake have');
      assert.doesNotMatch(spoken.at(-1), /copyDocs/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /compileSdk 34/);
      await dispatch('help with gradle');
      assert.match(spoken.at(-1), /explain this makefile/);
    } finally {
      delete FAKE_FILES['/workspace/build.gradle.kts'];
      delete FAKE_FILES['/workspace/settings.gradle.kts'];
      delete FAKE_FILES['/workspace/gradle/libs.versions.toml'];
      delete FAKE_FILES['/workspace/gradle/wrapper/gradle-wrapper.properties'];
      delete FAKE_FILES['/workspace/gradle.properties'];
    }
  });
  await check('sbt reader: explain, dependencies, scala version (english + hindi)', async () => {
    FAKE_FILES['/workspace/build.sbt'] = [
      'ThisBuild / scalaVersion := "2.13.12"',
      'ThisBuild / organization := "com.example"',
      'name := "demo"',
      'version := "0.1.0"',
      'crossScalaVersions := Seq("2.13.12", "3.3.1")',
      'libraryDependencies ++= Seq(',
      '  "org.typelevel" %% "cats-core" % "2.10.0",',
      '  "org.scalatest" %% "scalatest" % "3.2.17" % Test,',
      '  "com.google.guava" % "guava" % "32.1" exclude("com.google.code.findbugs", "jsr305")',
      ')',
      'lazy val core = (project in file("core"))',
      'lazy val root = (project in file(".")).aggregate(core)',
      'resolvers += "Sonatype" at "https://user:pass@oss.sonatype.org/content?token=abc"',
      'sonatypePassword := "e2e-secret-value"',
    ];
    FAKE_FILES['/workspace/project/plugins.sbt'] = [
      'addSbtPlugin("org.scalameta" % "sbt-scalafmt" % "2.5.2")',
    ];
    FAKE_FILES['/workspace/project/build.properties'] = [
      'sbt.version=1.9.8',
    ];
    try {
      // Found from a file in the workspace root; sbt not run,
      // secret values never spoken, resolver host only,
      // plugins and sbt version included.
      await dispatch('open file script.py');
      await dispatch('explain this sbt build');
      assert.match(spoken.at(-1), /did not run sbt or download anything; this is read-only/);
      assert.match(spoken.at(-1), /name demo, organization com\.example, version 0\.1\.0/);
      assert.match(spoken.at(-1), /Scala version is 2\.13\.12/);
      assert.match(spoken.at(-1), /sbt version is 1\.9\.8/);
      assert.match(spoken.at(-1), /2 projects are defined: core \(in core\), root \(aggregates core\)/);
      assert.match(spoken.at(-1), /1 sbt plugin \(from project\/plugins\.sbt\): org\.scalameta % sbt-scalafmt % 2\.5\.2/);
      assert.match(spoken.at(-1), /Resolvers \(host only\): Sonatype at oss\.sonatype\.org/);
      assert.doesNotMatch(spoken.at(-1), /e2e-secret-value|user:pass|token=abc/);
      await dispatch('list sbt dependencies');
      assert.match(spoken.at(-1), /declares 3 library dependencies:/);
      assert.match(spoken.at(-1), /org\.typelevel %% cats-core % 2\.10\.0 \(cross-versioned, %%\)/);
      assert.match(spoken.at(-1), /Test scope/);
      assert.match(spoken.at(-1), /plain %, not cross-versioned; 1 exclusion/);
      await dispatch('what scala version does this use');
      assert.match(spoken.at(-1), /This uses Scala 2\.13\.12/);
      assert.match(spoken.at(-1), /Cross Scala versions: 2\.13\.12, 3\.3\.1/);
      // The open build file itself is read too.
      await dispatch('open file build.sbt');
      await dispatch('explain this sbt');
      assert.match(spoken.at(-1), /This is build\.sbt/);
      // Hindi ask, Hindi answer; negations explain nothing.
      await dispatch('sbt build samjhao');
      assert.match(spoken.at(-1), /यह build\.sbt है। मैंने sbt नहीं चलाया/);
      await dispatch('sbt dependencies batao');
      assert.match(spoken.at(-1), /library dependencies हैं/);
      await dispatch('do not explain this sbt build');
      assert.doesNotMatch(spoken.at(-1), /Scala version is 2\.13\.12/);
      await dispatch('sbt build mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /Scala version is 2\.13\.12/);
      // Neighbours keep their intents.
      await dispatch('list dependencies');
      assert.doesNotMatch(spoken.at(-1), /declares 3 library dependencies/);
      await dispatch('explain this gradle build');
      assert.doesNotMatch(spoken.at(-1), /This is build\.sbt/);
      await dispatch('explain this maven build');
      assert.doesNotMatch(spoken.at(-1), /This is build\.sbt/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /Scala version is 2\.13\.12/);
      await dispatch('help with sbt');
      assert.match(spoken.at(-1), /explain this makefile/);
    } finally {
      delete FAKE_FILES['/workspace/build.sbt'];
      delete FAKE_FILES['/workspace/project/plugins.sbt'];
      delete FAKE_FILES['/workspace/project/build.properties'];
    }
  });
  await check('tsconfig reader: explain, strict, target (english + hindi)', async () => {
    FAKE_FILES['/workspace/tsconfig.base.json'] = [
      '{',
      '  // shared base',
      '  "compilerOptions": {',
      '    "target": "ES2022",',
      '    "module": "NodeNext",',
      '    "moduleResolution": "NodeNext",',
      '    "strict": true,',
      '    "outDir": "dist",',
      '    "sourceMap": true,',
      '  },',
      '}',
    ];
    FAKE_FILES['/workspace/tsconfig.json'] = [
      '{',
      '  "extends": "./tsconfig.base.json",',
      '  "compilerOptions": {',
      '    "strictNullChecks": false,',
      '    "allowJs": true,',
      '    "paths": { "@/*": ["src/*"] }',
      '  },',
      '  "include": ["src", "test"]',
      '}',
    ];
    try {
      await dispatch('open file tsconfig.json');
      await dispatch('explain this tsconfig');
      assert.match(spoken.at(-1), /tsconfig\.json is a TypeScript config/);
      assert.match(spoken.at(-1), /extends \.\/tsconfig\.base\.json, resolved as tsconfig\.base\.json/);
      assert.match(spoken.at(-1), /target ES2022 \(inherited from tsconfig\.base\.json\)/);
      assert.match(spoken.at(-1), /strictNullChecks off \(set explicitly\)/);
      assert.match(spoken.at(-1), /noImplicitAny on/);
      assert.match(spoken.at(-1), /outDir dist/);
      assert.match(spoken.at(-1), /1 path alias: @\/\* to src\/\*/);
      assert.match(spoken.at(-1), /include has 2 entries: src, test/);
      assert.match(spoken.at(-1), /allowJs on/);
      // Focused asks.
      await dispatch('is strict mode on');
      assert.match(spoken.at(-1), /^Yes, strict mode is on/);
      assert.match(spoken.at(-1), /strictNullChecks .*turned off explicitly/);
      await dispatch('what target does this compile to');
      assert.match(spoken.at(-1), /compiles to ES2022/);
      // Hindi ask, Hindi answer; negation explains nothing.
      await dispatch('tsconfig samjhao');
      assert.match(spoken.at(-1), /TypeScript config है/);
      await dispatch('kya strict mode on hai');
      assert.match(spoken.at(-1), /^हाँ,/);
      await dispatch('do not explain this tsconfig');
      assert.doesNotMatch(spoken.at(-1), /is a TypeScript config/);
      // Neighbours keep their intents.
      await dispatch('what keys are here');
      assert.match(spoken.at(-1), /keys/);
      assert.doesNotMatch(spoken.at(-1), /TypeScript config/);
      await dispatch('file info');
      assert.doesNotMatch(spoken.at(-1), /TypeScript config/);
      await dispatch('read my settings');
      assert.doesNotMatch(spoken.at(-1), /TypeScript config/);
      await dispatch('help with tsconfig');
      assert.match(spoken.at(-1), /explain this tsconfig/);
      // Unresolved base: named, inherited settings unknown.
      FAKE_FILES['/workspace/tsconfig.json'] = [
        '{ "extends": "@tsconfig/node20", "compilerOptions": {} }',
      ];
      await dispatch('open file tsconfig.json');
      await dispatch('is strict mode on');
      assert.match(spoken.at(-1), /cannot tell whether strict mode is on/);
      await dispatch('explain this tsconfig');
      assert.match(spoken.at(-1), /@tsconfig\/node20, which could not be found/);
      assert.match(spoken.at(-1), /reported as unknown, not guessed/);
    } finally {
      delete FAKE_FILES['/workspace/tsconfig.json'];
      delete FAKE_FILES['/workspace/tsconfig.base.json'];
    }
  });
  await check('safe env reader: names only, values never spoken (english + hindi)', async () => {
    const secret = 'e2e-fake-secret-abc123';
    FAKE_FILES['/workspace/.env'] = [
      '# app settings',
      `DATABASE_URL=postgres://user:${secret}@host/db`,
      `API_KEY=${secret}`,
      'EMPTY_ONE=',
      `DATABASE_URL=postgres://user:${secret}@other/db`,
      'not an assignment line',
    ];
    FAKE_FILES['/workspace/.env.example'] = [
      'DATABASE_URL=',
      'API_KEY=',
      'ONLY_IN_EXAMPLE=',
      'EMPTY_ONE=',
    ];
    FAKE_FILES['/workspace/apps/api/.env.local'] = [`LOCAL_ONLY=${secret}`];
    const spokenFrom = spoken.length;
    try {
      await dispatch('open file .env');
      // Key names only: grouped duplicate, empty named, malformed by line.
      await dispatch('what variables are in this env file');
      assert.match(spoken.at(-1), /^\.env has 4 variables, 3 distinct\./);
      assert.match(spoken.at(-1), /DATABASE_URL \(2 times, lines 2, 5\)/);
      assert.match(spoken.at(-1), /Empty value: EMPTY_ONE\./);
      assert.match(spoken.at(-1), /1 malformed line, on line 6;/);
      // Is-set checks: yes/empty/no, never the value or its length.
      await dispatch('is DATABASE_URL set in this env');
      assert.match(spoken.at(-1), /^Yes\. DATABASE_URL is set 2 times/);
      await dispatch('is empty one set in this env');
      assert.match(spoken.at(-1), /but its value is empty\.$/);
      await dispatch('is missing key set in this env');
      assert.match(spoken.at(-1), /^No\. MISSING_KEY is not set/);
      // Compare with the sibling .env.example (not open).
      await dispatch('compare env with env example');
      assert.match(spoken.at(-1), /Missing from \.env: ONLY_IN_EXAMPLE\./);
      assert.match(spoken.at(-1), /empty in \.env: EMPTY_ONE\./);
      // Project listing: filenames only.
      await dispatch('what env files are in this project');
      assert.match(spoken.at(-1), /^3 env files in this project: \.env, \.env\.example, apps\/api\/\.env\.local\./);
      // Hindi ask, Hindi answer; value ask refused out loud.
      await dispatch('env keys batao');
      assert.match(spoken.at(-1), /variables हैं/);
      await dispatch('database_url set hai kya');
      assert.match(spoken.at(-1), /^हाँ। DATABASE_URL/);
      await dispatch('what is the value of database_url');
      assert.match(spoken.at(-1), /never read env values aloud/);
      await dispatch('do not list env keys');
      assert.doesNotMatch(spoken.at(-1), /DATABASE_URL/);
      // Help teaches the phrases.
      await dispatch('help with env');
      assert.match(spoken.at(-1), /list env keys/);
      assert.match(spoken.at(-1), /compare env with env example/);
      // Non-env file refused by name; neighbours keep their intents.
      FAKE_FILES['/workspace/theme.css'] = ['.btn { color: red; }'];
      await dispatch('open file theme.css');
      await dispatch('list env keys');
      assert.match(spoken.at(-1), /^theme\.css is not an env file/);
      await dispatch('file info');
      assert.doesNotMatch(spoken.at(-1), /not an env file/);
      // The hard rule, across everything spoken in this scenario.
      const everything = spoken.slice(spokenFrom).join('\n');
      assert.ok(!everything.includes(secret), 'secret never spoken');
      assert.ok(!everything.includes('postgres://'), 'value never spoken');
      assert.ok(!everything.includes('not an assignment'), 'malformed line never quoted');
    } finally {
      delete FAKE_FILES['/workspace/.env'];
      delete FAKE_FILES['/workspace/.env.example'];
      delete FAKE_FILES['/workspace/apps/api/.env.local'];
      delete FAKE_FILES['/workspace/theme.css'];
    }
  });
  await check('number/unit converter: bases, bytes, time, timestamp (english + hindi)', async () => {
    FAKE_FILES['/workspace/consts.js'] = [
      'const mask = 0xFF;',
      'const size = 1024;',
      'const created = 1700000000;',
      'const pi = 3.14;',
      'const greeting = "hello";',
    ];
    try {
      await dispatch('open file consts.js');
      // Literal at the cursor, in another base.
      const hexAt = FAKE_FILES['/workspace/consts.js'][0].indexOf('0xFF');
      currentEditor.selection = new Selection(
        new Position(0, hexAt + 2),
        new Position(0, hexAt + 2),
      );
      await dispatch('what is this number in decimal');
      assert.match(spoken.at(-1), /^0xFF in decimal is 255\.$/);
      await dispatch('what is this number in binary');
      assert.match(spoken.at(-1), /binary is 1 1 1 1 1 1 1 1\.$/);
      // A small count is not a timestamp: refused, not guessed.
      await dispatch('what is this timestamp');
      assert.match(spoken.at(-1), /will not guess a date/);
      // Spoken conversions need no cursor.
      await dispatch('convert 255 to hex');
      assert.match(spoken.at(-1), /^255 in hexadecimal is F F\.$/);
      await dispatch('convert ff hex to decimal');
      assert.match(spoken.at(-1), /^ff in decimal is 255\.$/);
      await dispatch('convert 1024 bytes to kilobytes');
      assert.match(spoken.at(-1), /^1,024 bytes is 1\.024 kilobytes\./);
      assert.match(spoken.at(-1), /also 1 kibibyte/);
      await dispatch('convert 90 minutes to hours');
      assert.match(spoken.at(-1), /^90 minutes is 1\.5 hours\.$/);
      // How many bytes: number at cursor, then selected text.
      const sizeAt = FAKE_FILES['/workspace/consts.js'][1].indexOf('1024');
      currentEditor.selection = new Selection(
        new Position(1, sizeAt + 1),
        new Position(1, sizeAt + 1),
      );
      await dispatch('how many bytes is this');
      assert.match(
        spoken.at(-1),
        /^1,024 bytes, which is 1\.024 kilobytes, or 1 kibibyte\.$/,
      );
      const helloAt = FAKE_FILES['/workspace/consts.js'][4].indexOf('hello');
      currentEditor.selection = new Selection(
        new Position(4, helloAt),
        new Position(4, helloAt + 5),
      );
      await dispatch('how many bytes is this');
      assert.match(spoken.at(-1), /^The selected text is 5 bytes\.$/);
      // Timestamp at the cursor speaks UTC (local zone varies).
      const tsAt = FAKE_FILES['/workspace/consts.js'][2].indexOf('1700000000');
      currentEditor.selection = new Selection(
        new Position(2, tsAt + 2),
        new Position(2, tsAt + 2),
      );
      await dispatch('what is this timestamp');
      assert.match(
        spoken.at(-1),
        /as Unix seconds is Tuesday, 14 November 2023, 22:13:20 UTC\./,
      );
      // A fraction has no hex form; refused, not truncated.
      const piAt = FAKE_FILES['/workspace/consts.js'][3].indexOf('3.14');
      currentEditor.selection = new Selection(
        new Position(3, piAt + 1),
        new Position(3, piAt + 1),
      );
      await dispatch('what is this number in hex');
      assert.match(spoken.at(-1), /is a fraction/);
      // Hindi ask, Hindi answer.
      await dispatch('255 ko hex mein badlo');
      assert.match(spoken.at(-1), /255 हेक्स में F F है/);
      currentEditor.selection = new Selection(
        new Position(2, tsAt + 2),
        new Position(2, tsAt + 2),
      );
      await dispatch('yeh timestamp kya hai');
      assert.match(spoken.at(-1), /यूनिक्स सेकंड है/);
      // Negation converts nothing; neighbours keep their intents.
      await dispatch('do not convert 255 to hex');
      assert.doesNotMatch(spoken.at(-1), /hexadecimal is F F/);
      await dispatch('convert indentation to spaces');
      assert.doesNotMatch(spoken.at(-1), /hexadecimal|kilobytes/);
      await dispatch('cancel conversion');
      await dispatch('help with convert');
      assert.match(spoken.at(-1), /what is this number in hex/);
      assert.match(spoken.at(-1), /convert 90 minutes to hours/);
    } finally {
      delete FAKE_FILES['/workspace/consts.js'];
    }
  });

  await check('token identifier: jwt/uuid/hash/url, secrets never spoken (english + hindi)', async () => {
    const b64url = (value) =>
      Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
    const signature = 'E2EFAKESIGNATURE0123456789abcdef';
    const jwt = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({
      iss: 'https://auth.example.com',
      sub: 'user-42',
      exp: Math.floor(Date.now() / 1000) + 3600,
      password: 'e2e-do-not-speak-this',
    })}.${signature}`;
    FAKE_FILES['/workspace/tokens.js'] = [
      `const session = "${jwt}";`,
      'const id = "550e8400-e29b-41d4-a716-446655440000";',
      'const digest = "d41d8cd98f00b204e9800998ecf8427e";',
      'const hook = "https://example.com/hook?token=E2EQUERYSECRET&next=/home";',
      'const plain = "hello";',
    ];
    const spokenFrom = spoken.length;
    try {
      await dispatch('open file tokens.js');
      // JWT at the cursor: decoded locally, signature not verified.
      const jwtAt = FAKE_FILES['/workspace/tokens.js'][0].indexOf(jwt);
      currentEditor.selection = new Selection(
        new Position(0, jwtAt + 5),
        new Position(0, jwtAt + 5),
      );
      await dispatch('what is this token');
      assert.match(spoken.at(-1), /^This is a JWT \(type JWT\), signed with algorithm HS256\./);
      assert.match(spoken.at(-1), /Issuer is https:\/\/auth\.example\.com/);
      assert.match(spoken.at(-1), /not expired yet/);
      assert.match(spoken.at(-1), /NOT verified/);
      await dispatch('is this token expired');
      assert.match(spoken.at(-1), /not expired yet/);
      // UUID and hash by selection.
      const uuidAt = FAKE_FILES['/workspace/tokens.js'][1].indexOf('550e8400');
      currentEditor.selection = new Selection(
        new Position(1, uuidAt),
        new Position(1, uuidAt + 36),
      );
      await dispatch('identify this string');
      assert.match(spoken.at(-1), /^This is a UUID, version 4 \(random\)/);
      const hashAt = FAKE_FILES['/workspace/tokens.js'][2].indexOf('d41d8cd9');
      currentEditor.selection = new Selection(
        new Position(2, hashAt + 3),
        new Position(2, hashAt + 3),
      );
      await dispatch('what is this hash');
      assert.match(spoken.at(-1), /could be an MD5 hash/);
      assert.match(spoken.at(-1), /never certain/);
      // URL: query names only.
      const urlAt = FAKE_FILES['/workspace/tokens.js'][3].indexOf('https://');
      currentEditor.selection = new Selection(
        new Position(3, urlAt + 4),
        new Position(3, urlAt + 4),
      );
      await dispatch('break down this url');
      assert.match(spoken.at(-1), /^This is a URL\. Scheme https, host example\.com\./);
      assert.match(spoken.at(-1), /Query parameters \(names only.*\): token, next/);
      // Hindi ask, Hindi answer (nearest token on the line).
      currentEditor.selection = new Selection(new Position(1, 0), new Position(1, 0));
      await dispatch('yeh token kya hai');
      assert.match(spoken.at(-1), /^Is line par sabse paas wala token: Yeh ek UUID hai, version 4/);
      // Negation identifies nothing; neighbours keep their intents.
      await dispatch('do not identify this token');
      assert.doesNotMatch(spoken.at(-1), /UUID|JWT/);
      await dispatch('what is this number');
      assert.doesNotMatch(spoken.at(-1), /UUID|JWT|MD5/);
      await dispatch('help with token');
      assert.match(spoken.at(-1), /what is this token/);
      // The hard rule, across everything spoken in this scenario.
      const everything = spoken.slice(spokenFrom).join('\n');
      assert.ok(!everything.includes(signature), 'signature never spoken');
      assert.ok(!everything.includes('e2e-do-not-speak'), 'claim value never spoken');
      assert.ok(!everything.includes('E2EQUERYSECRET'), 'query value never spoken');
      assert.ok(!everything.includes(jwt), 'whole token never spoken');
      assert.ok(!everything.includes('550e8400-e29b'), 'uuid never spoken');
      assert.ok(!everything.includes('d41d8cd98f00'), 'hash never spoken');
    } finally {
      delete FAKE_FILES['/workspace/tokens.js'];
    }
  });

  await check('sql query reader: explain, tables, destructive (english + hindi)', async () => {
    FAKE_FILES['/workspace/queries.sql'] = [
      'SELECT u.id, u.name FROM users u',
      '  LEFT JOIN orders o ON o.user_id = u.id',
      "  WHERE u.city = 'secret-city'",
      '  ORDER BY u.name LIMIT 10;',
      'DELETE FROM sessions;',
      'UPDATE users SET name = ? WHERE id = 1;',
    ];
    FAKE_FILES['/workspace/db.js'] = [
      'const q = `SELECT id FROM payments WHERE user_id = ${userId}`;',
      'const label = "not sql";',
    ];
    try {
      await dispatch('open file queries.sql');
      currentEditor.selection = new Selection(new Position(0, 8), new Position(0, 8));
      await dispatch('explain this query');
      assert.match(spoken.at(-1), /^This is a SELECT query\./);
      assert.match(spoken.at(-1), /reads u\.id and u\.name from tables users and orders/);
      assert.match(spoken.at(-1), /left join on o\.user_id equals u\.id/);
      assert.match(spoken.at(-1), /limits the result to 10 rows/);
      assert.doesNotMatch(spoken.at(-1), /secret-city/);
      await dispatch('what tables does this query use');
      assert.match(spoken.at(-1), /^This query uses 2 tables: users and orders\./);
      await dispatch('is this query destructive');
      assert.match(spoken.at(-1), /^No\. This is a SELECT query/);
      // Destructive statement at the cursor is flagged first.
      currentEditor.selection = new Selection(new Position(4, 3), new Position(4, 3));
      await dispatch('explain this query');
      assert.match(spoken.at(-1), /^Warning: this is a destructive DELETE query/);
      assert.match(spoken.at(-1), /deletes every row in sessions/);
      await dispatch('is this query destructive');
      assert.match(spoken.at(-1), /^Yes\./);
      // Limited update is cautioned, not condemned.
      currentEditor.selection = new Selection(new Position(5, 3), new Position(5, 3));
      await dispatch('is this query destructive');
      assert.match(spoken.at(-1), /Not outright destructive/);
      // Hindi ask, Hindi answer.
      currentEditor.selection = new Selection(new Position(4, 3), new Position(4, 3));
      await dispatch('query samjhao');
      assert.match(spoken.at(-1), /चेतावनी: यह एक खतरनाक DELETE query है/);
      await dispatch('kya yeh query destructive hai');
      assert.match(spoken.at(-1), /^हाँ।/);
      // SQL inside a template literal in code, interpolation as parameter.
      await dispatch('open file db.js');
      const paymentsAt = FAKE_FILES['/workspace/db.js'][0].indexOf('payments');
      currentEditor.selection = new Selection(
        new Position(0, paymentsAt + 2),
        new Position(0, paymentsAt + 2),
      );
      await dispatch('explain this query');
      assert.match(spoken.at(-1), /reads id from table payments/);
      assert.match(spoken.at(-1), /where user_id equals a parameter/);
      // No SQL near the cursor says so; negation explains nothing.
      currentEditor.selection = new Selection(new Position(1, 16), new Position(1, 16));
      await dispatch('explain this query');
      assert.match(spoken.at(-1), /^I found no SQL query near the cursor\./);
      await dispatch('do not explain this query');
      assert.doesNotMatch(spoken.at(-1), /SELECT query|payments/);
      // Neighbours and help.
      await dispatch('explain this function');
      assert.doesNotMatch(spoken.at(-1), /SQL query|SELECT query/);
      await dispatch('help with sql');
      assert.match(spoken.at(-1), /explain this query/);
      assert.match(spoken.at(-1), /is this query destructive/);
    } finally {
      delete FAKE_FILES['/workspace/queries.sql'];
      delete FAKE_FILES['/workspace/db.js'];
    }
  });
  await check('accessibility audit: issues, next-issue jump, structure (english + hindi)', async () => {
    FAKE_FILES['/workspace/page.jsx'] = [
      '<html>',
      '<body>',
      '<header><h1>Shop</h1><h3>Deals</h3></header>',
      '<main>',
      '<img src="hero.png">',
      '<img src="dot.png" alt="">',
      '<input placeholder="Your name">',
      '<button></button>',
      '<div onClick={buy}>Buy</div>',
      '</main>',
      '<footer>Bye</footer>',
      '</body>',
      '</html>',
    ];
    try {
      await dispatch('open file page.jsx');
      await dispatch('check accessibility of this file');
      assert.match(spoken.at(-1), /Accessibility check of page\.jsx: 6 issues found/);
      assert.match(spoken.at(-1), /Line 1: the html tag has no lang/);
      assert.match(spoken.at(-1), /Line 5: this image has no alt text/);
      assert.match(spoken.at(-1), /decorative, which is fine/);
      assert.match(spoken.at(-1), /not a full axe test/);
      // Next issue walks from the cursor and lands on the tag.
      currentEditor.selection = new Selection(
        new Position(0, 0),
        new Position(0, 0),
      );
      await dispatch('next accessibility issue');
      assert.match(spoken.at(-1), /Issue 2 of 6, line 3: heading order skips from h1 to h3\. Fix:/);
      assert.equal(currentEditor.selection.active.line, 2);
      await dispatch('next accessibility issue');
      assert.match(spoken.at(-1), /Issue 3 of 6, line 5: this image has no alt text/);
      assert.equal(currentEditor.selection.active.line, 4);
      // Past the last issue it wraps to the top, announced.
      currentEditor.selection = new Selection(
        new Position(12, 0),
        new Position(12, 0),
      );
      await dispatch('next accessibility issue');
      assert.match(spoken.at(-1), /Back to the top of the file\. Issue 1 of 6, line 1/);
      // Structure: headings and landmarks with lines.
      await dispatch('list headings and landmarks in this page');
      assert.match(spoken.at(-1), /Structure of page\.jsx/);
      assert.match(spoken.at(-1), /h1 at line 3: Shop/);
      assert.match(spoken.at(-1), /banner at line 3/);
      assert.match(spoken.at(-1), /main at line 4/);
      assert.match(spoken.at(-1), /contentinfo at line 11/);
      // Hindi ask, Hindi answer.
      await dispatch('is file ki accessibility check karo');
      assert.match(spoken.at(-1), /accessibility check: 6 issues mile/);
      assert.match(spoken.at(-1), /alt text nahi hai/);
      await dispatch('headings aur landmarks batao');
      assert.match(spoken.at(-1), /ka structure/);
      // Negation audits nothing; the preview neighbour is intact.
      await dispatch('do not check accessibility of this file');
      assert.doesNotMatch(spoken.at(-1), /issues found/);
      await dispatch('list headings');
      assert.doesNotMatch(spoken.at(-1), /Structure of page\.jsx/);
      await dispatch('help with accessibility');
      assert.match(spoken.at(-1), /check accessibility of this file/);
      assert.match(spoken.at(-1), /next accessibility issue/);
    } finally {
      delete FAKE_FILES['/workspace/page.jsx'];
    }
  });
  await check('keyboard shortcut reader: actions, categories, hindi, unknown (english + hindi)', async () => {
    await dispatch('what is the shortcut for save');
    assert.match(spoken.at(-1), /^The shortcut for save file is Control plus S\.$/);
    await dispatch('shortcut for comment');
    assert.match(spoken.at(-1), /comment line is Control plus slash/);
    await dispatch('what is the shortcut for go to definition');
    assert.match(spoken.at(-1), /go to definition is F12/);
    await dispatch('what is the shortcut for format document');
    assert.match(spoken.at(-1), /Shift plus Alt plus F/);
    // Push-to-talk comes from the real package.json keybinding.
    await dispatch('which keys for push to talk');
    assert.match(spoken.at(-1), /push to talk is Control plus Alt plus Space/);
    // Category list is capped and counted; all-categories overview.
    await dispatch('list shortcuts for debugging');
    assert.match(spoken.at(-1), /^debugging shortcuts, 8 in all:/);
    assert.match(spoken.at(-1), /start debugging: F5/);
    await dispatch('list shortcuts for editing');
    assert.match(spoken.at(-1), /And \d+ more/);
    await dispatch('list shortcuts');
    assert.match(spoken.at(-1), /I know \d+ shortcuts in these categories:/);
    // Unknown action/category: honest, never invented.
    await dispatch('what is the shortcut for teleport');
    assert.match(spoken.at(-1), /don't have a shortcut for "teleport"/);
    assert.match(spoken.at(-1), /won't guess/);
    await dispatch('list shortcuts for cooking');
    assert.match(spoken.at(-1), /don't have a "cooking" shortcut category/);
    // Hindi ask, Hindi answer, key names stay English.
    await dispatch('save ka shortcut kya hai');
    assert.match(spoken.at(-1), /^save file ka shortcut hai Control plus S\.$/);
    await dispatch('comment karne ka shortcut batao');
    assert.match(spoken.at(-1), /comment line ka shortcut hai Control plus slash/);
    await dispatch('editing ke shortcuts batao');
    assert.match(spoken.at(-1), /^editing shortcuts, \d+ kul:/);
    // Negation answers nothing; neighbours keep their intents.
    await dispatch('do not tell me the shortcut for save');
    assert.doesNotMatch(spoken.at(-1), /shortcut for save file is/);
    await dispatch('help with shortcuts');
    assert.match(spoken.at(-1), /what is the shortcut for save/);
    await dispatch('read my settings');
    assert.doesNotMatch(spoken.at(-1), /shortcut for/);
  });


  await check('dockerfile reader: explain, base, ports, check (english + hindi)', async () => {
    const secret = 'e2e-docker-secret-456';
    FAKE_FILES['/workspace/Dockerfile'] = [
      'ARG NODE_VERSION=20',
      'FROM node:${NODE_VERSION}-alpine AS builder',
      'WORKDIR /app',
      'COPY package.json ./',
      'RUN npm ci',
      'COPY . .',
      'RUN npm run build',
      'FROM node:20-alpine',
      'WORKDIR /app',
      `ENV NODE_ENV=production API_TOKEN=${secret}`,
      'COPY --from=builder /app/dist ./dist',
      'EXPOSE 3000',
      'USER node',
      'CMD ["node", "dist/server.js"]',
    ];
    FAKE_FILES['/workspace/Dockerfile.dev'] = [
      'FROM ubuntu:latest',
      'RUN apt-get install -y curl',
      'COPY . .',
      'RUN pip install -r requirements.txt',
      'CMD python app.py',
    ];
    const spokenFrom = spoken.length;
    try {
      await dispatch('open file Dockerfile');
      await dispatch('explain this dockerfile');
      assert.match(spoken.at(-1), /^Dockerfile is a 2-stage Docker build\./);
      assert.match(spoken.at(-1), /named builder, builds on node:20-alpine/);
      assert.match(spoken.at(-1), /env keys, names only: NODE_ENV and API_TOKEN/);
      assert.match(spoken.at(-1), /exposes port 3000; runs as user node; command: node dist\/server\.js/);
      await dispatch('what base image does this use');
      assert.match(spoken.at(-1), /final image builds on node:20-alpine/);
      await dispatch('what ports does this expose');
      assert.match(spoken.at(-1), /^Dockerfile exposes port 3000\./);
      await dispatch('check this dockerfile');
      assert.match(spoken.at(-1), /1 warning found/);
      assert.match(spoken.at(-1), /API_TOKEN looks like a secret/);
      // The warning-heavy dev file: latest, apt, cache, root, shell CMD.
      await dispatch('open file Dockerfile.dev');
      await dispatch('check this dockerfile');
      assert.match(spoken.at(-1), /warnings found/);
      assert.match(spoken.at(-1), /uses the latest tag/);
      assert.match(spoken.at(-1), /no cleanup of the apt lists/);
      assert.match(spoken.at(-1), /whole build context is copied before the dependency install/);
      assert.match(spoken.at(-1), /may run as root/);
      assert.match(spoken.at(-1), /CMD is in shell form/);
      // Hindi ask, Hindi answer.
      await dispatch('open file Dockerfile');
      await dispatch('dockerfile samjhao');
      assert.match(spoken.at(-1), /2-stage Docker build है/);
      await dispatch('base image kya hai');
      assert.match(spoken.at(-1), /आख़िरी image node:20-alpine/);
      await dispatch('dockerfile check karo');
      assert.match(spoken.at(-1), /warning मिलीं/);
      // Negation explains nothing; neighbours keep their intents.
      await dispatch('do not explain this dockerfile');
      assert.doesNotMatch(spoken.at(-1), /2-stage Docker build/);
      await dispatch('list env keys');
      assert.match(spoken.at(-1), /is not an env file/);
      await dispatch('help with dockerfile');
      assert.match(spoken.at(-1), /explain this dockerfile/);
      assert.match(spoken.at(-1), /check this dockerfile/);
      // Non-Dockerfile refused by name.
      FAKE_FILES['/workspace/app.ts'] = ['const x = 1;'];
      await dispatch('open file app.ts');
      await dispatch('explain this dockerfile');
      assert.match(spoken.at(-1), /^app\.ts is not a Dockerfile/);
      delete FAKE_FILES['/workspace/app.ts'];
      // The hard rule, across everything spoken in this scenario.
      const everything = spoken.slice(spokenFrom).join('\n');
      assert.ok(!everything.includes(secret), 'env value never spoken');
    } finally {
      delete FAKE_FILES['/workspace/Dockerfile'];
      delete FAKE_FILES['/workspace/Dockerfile.dev'];
    }
  });
  await check('github actions workflow reader: explain, jobs, triggers (english + hindi)', async () => {
    FAKE_FILES['/workspace/.github/workflows/ci.yml'] = [
      'name: CI',
      "'on':",
      '  push:',
      "    branches: [main, 'release/*']",
      '  schedule:',
      "    - cron: '0 9 * * 1-5'",
      '  workflow_dispatch:',
      'permissions:',
      '  contents: read',
      'env:',
      '  NODE_ENV: production-secret-value',
      '  TOKEN: ${{ secrets.MY_TOKEN }}',
      'jobs:',
      '  build:',
      '    name: Build it',
      '    runs-on: ubuntu-latest',
      '    strategy:',
      '      matrix:',
      '        node: [18, 20]',
      '    steps:',
      '      - uses: actions/checkout@v4',
      '      - name: Install',
      '        run: npm ci --token=inline-secret',
      '  deploy:',
      '    needs: [build]',
      '    uses: ./.github/workflows/reuse.yml',
      '    secrets: inherit',
    ];
    FAKE_FILES['/workspace/docker-compose.yml'] = [
      'services:',
      '  web:',
      '    image: nginx',
    ];
    try {
      await dispatch('open file ci.yml');
      await dispatch('explain this workflow');
      assert.match(spoken.at(-1), /^Workflow "CI"\./);
      assert.match(spoken.at(-1), /on push to branches main and release\/\*/);
      assert.match(spoken.at(-1), /Cron "0 9 \* \* 1-5": runs at 9:00 AM/);
      assert.match(spoken.at(-1), /In GitHub Actions this time is UTC/);
      assert.match(spoken.at(-1), /manually, from workflow dispatch/);
      assert.match(spoken.at(-1), /Job build \("Build it"\), runs on ubuntu-latest, matrix over node \(18 and 20\): 2 combinations, 2 steps/);
      assert.match(spoken.at(-1), /Job deploy, calls the reusable workflow/);
      assert.match(spoken.at(-1), /Permissions: contents read\./);
      assert.match(spoken.at(-1), /Secrets referenced, names only: MY_TOKEN, and one job inherits all secrets\./);
      // Env values and run commands are never spoken.
      assert.doesNotMatch(spoken.at(-1), /production-secret-value|inline-secret|npm ci/);
      await dispatch('what jobs are in this workflow');
      assert.match(spoken.at(-1), /^This workflow has 2 jobs\./);
      await dispatch('when does this workflow run');
      assert.match(spoken.at(-1), /^This workflow runs on push/);
      // Hindi ask, Hindi answer.
      await dispatch('workflow samjhao');
      assert.match(spoken.at(-1), /यह workflow चलता है/);
      assert.match(spoken.at(-1), /इसमें 2 jobs हैं।/);
      await dispatch('is workflow mein kaun se jobs hain');
      assert.match(spoken.at(-1), /^इस workflow में 2 jobs हैं।/);
      await dispatch('yeh workflow kab chalta hai');
      assert.match(spoken.at(-1), /^यह workflow चलता है:/);
      // Non-workflow YAML refused by name; negation explains nothing.
      await dispatch('open file docker-compose.yml');
      await dispatch('explain this workflow');
      assert.match(spoken.at(-1), /^docker-compose\.yml does not look like a GitHub Actions workflow/);
      await dispatch('open file ci.yml');
      await dispatch('do not explain this workflow');
      assert.doesNotMatch(spoken.at(-1), /^Workflow "CI"/);
      // Neighbours and help keep their intents.
      await dispatch('what keys are here');
      assert.doesNotMatch(spoken.at(-1), /^Workflow "CI"/);
      await dispatch('help with workflow');
      assert.match(spoken.at(-1), /explain this workflow/);
      assert.match(spoken.at(-1), /when does this workflow run/);
    } finally {
      delete FAKE_FILES['/workspace/.github/workflows/ci.yml'];
      delete FAKE_FILES['/workspace/docker-compose.yml'];
    }
  });
  await check('test coverage reader: summary, this file, zero files, no report (english + hindi)', async () => {
    const m = (total, covered) => ({ total, covered, skipped: 0, pct: (covered / total) * 100 });
    try {
      // No report anywhere: honest, and it never runs tests.
      await dispatch('what is the test coverage');
      assert.match(spoken.at(-1), /no coverage report in the workspace/);
      assert.match(spoken.at(-1), /I never run tests or generate coverage/);
      // A malformed report is named as unreadable, not guessed at.
      FAKE_FILES['/workspace/coverage/coverage-summary.json'] = ['{not json'];
      await dispatch('read coverage');
      assert.match(spoken.at(-1), /coverage-summary\.json, but I could not read it/);
      // A valid lcov beside it is used instead.
      FAKE_FILES['/workspace/coverage/lcov.info'] = [
        'SF:src/auth.js', 'LF:10', 'LH:8', 'FNF:2', 'FNH:1', 'end_of_record',
        'SF:src/legacy.js', 'LF:20', 'LH:0', 'end_of_record',
      ];
      await dispatch('what is the test coverage');
      assert.match(spoken.at(-1), /^Test coverage: lines 26\.7 percent, functions 50 percent\./);
      assert.match(spoken.at(-1), /Worst covered: legacy\.js 0 percent/);
      // A valid istanbul summary outranks the lcov.
      FAKE_FILES['/workspace/coverage/coverage-summary.json'] = [JSON.stringify({
        total: { lines: m(200, 165), statements: m(220, 176), functions: m(40, 34), branches: m(60, 39) },
        '/workspace/src/auth.js': { lines: m(100, 90), statements: m(110, 99), functions: m(20, 18), branches: m(30, 21) },
        '/workspace/src/legacy.js': { lines: m(50, 0), statements: m(55, 0), functions: m(10, 0), branches: m(10, 0) },
        '/workspace/src/util.js': { lines: m(50, 50), statements: m(55, 55), functions: m(10, 10), branches: m(20, 18) },
      })];
      FAKE_FILES['/workspace/src/auth.js'] = ['function login() {}'];
      await dispatch('open file auth.js');
      await dispatch('what is the test coverage');
      assert.match(spoken.at(-1), /^Test coverage: lines 82\.5 percent, statements 80 percent, functions 85 percent, branches 65 percent\./);
      assert.match(spoken.at(-1), /3 files in the report, 1 at 100 percent/);
      await dispatch('coverage of this file');
      assert.match(spoken.at(-1), /^Coverage of auth\.js: lines 90 percent/);
      assert.match(spoken.at(-1), /90 of 100 lines covered/);
      await dispatch('which files have no coverage');
      assert.match(spoken.at(-1), /^1 file has no coverage: legacy\.js\./);
      // Hindi ask, Hindi answer.
      await dispatch('coverage kitna hai');
      assert.match(spoken.at(-1), /Kul 3 files/);
      await dispatch('is file ka coverage batao');
      assert.match(spoken.at(-1), /^auth\.js ka coverage: lines 90 percent/);
      await dispatch('kaunsi files ka coverage nahi hai');
      assert.match(spoken.at(-1), /coverage bilkul nahi hai: legacy\.js/);
      // Negation reads nothing; neighbours keep their intents.
      await dispatch('do not read coverage');
      assert.doesNotMatch(spoken.at(-1), /^Test coverage:/);
      await dispatch('test summary history');
      assert.doesNotMatch(spoken.at(-1), /^Test coverage:/);
      await dispatch('help with coverage');
      assert.match(spoken.at(-1), /what is the test coverage/);
    } finally {
      delete FAKE_FILES['/workspace/coverage/coverage-summary.json'];
      delete FAKE_FILES['/workspace/coverage/lcov.info'];
      delete FAKE_FILES['/workspace/src/auth.js'];
    }
  });

  await check('test-results triage reader: summary, failures, slowest, no file, malformed (english + hindi)', async () => {
    const junit = [
      '<?xml version="1.0"?>',
      '<testsuites><testsuite name="auth">',
      '<testcase classname="auth.test" name="login works" time="0.25"/>',
      '<testcase classname="auth.test" name="login rejects" time="2.5">',
      '<failure message="expected 401 to be 200, password=e2e-secret-value">stack</failure>',
      '</testcase>',
      '<testcase classname="util.test" name="adds numbers" time="1.25"/>',
      '<testcase classname="util.test" name="sso login" time="0"><skipped/></testcase>',
      '</testsuite></testsuites>',
    ];
    try {
      // No results file anywhere in the bounded list: honest,
      // naming where it looked, and it never runs tests.
      await dispatch('open file script.py');
      await dispatch('explain these test results');
      assert.match(spoken.at(-1), /I found no test results file\. I looked in the workspace for: test-results\.xml, junit\.xml, test-results\.json/);
      assert.match(spoken.at(-1), /reports\/junit\.xml/);
      assert.match(spoken.at(-1), /I never run tests/);
      // A malformed file is named unreadable, not guessed at.
      FAKE_FILES['/workspace/junit.xml'] = ['<testsuites><testsuite><testcase name="x">'];
      await dispatch('how did the tests do');
      assert.match(spoken.at(-1), /I found junit\.xml, but I could not read it; it looks malformed/);
      // A readable file later in the list is used instead.
      FAKE_FILES['/workspace/reports/junit.xml'] = junit;
      await dispatch('explain these test results');
      assert.match(spoken.at(-1), /^Test results from junit\.xml\. 4 tests: 2 passed, 1 failed, 0 errors, 1 skipped\./);
      assert.match(spoken.at(-1), /Failures grouped by file or class: auth\.test 1\./);
      assert.match(spoken.at(-1), /First failure: login rejects — expected 401 to be 200, password=\[redacted\]\./);
      assert.doesNotMatch(spoken.at(-1), /e2e-secret-value/);
      assert.match(spoken.at(-1), /I only read the results file; I did not run tests\./);
      await dispatch('what tests failed in the results file');
      assert.match(spoken.at(-1), /^1 test failed or errored: login rejects — expected 401/);
      await dispatch('what were the slowest tests');
      assert.match(spoken.at(-1), /^Slowest tests: login rejects \(2\.5 seconds\), adds numbers \(1\.25 seconds\)/);
      // Hindi ask, Devanagari answer.
      await dispatch('test results samjhao');
      assert.match(spoken.at(-1), /टेस्ट रिज़ल्ट/);
      assert.match(spoken.at(-1), /कुल 4 टेस्ट: 2 पास, 1 फेल/);
      await dispatch('सबसे धीमे टेस्ट बताओ');
      assert.match(spoken.at(-1), /सबसे धीमे टेस्ट: login rejects/);
      // The active results file wins over the workspace list.
      FAKE_FILES['/workspace/elsewhere/results.json'] = [JSON.stringify([
        { name: 'only test', status: 'passed', durationMs: 100 },
      ])];
      await dispatch('open file results.json');
      await dispatch('explain these test results');
      assert.match(spoken.at(-1), /^Test results from results\.json\. 1 test: 1 passed, 0 failed/);
      // Negation reads nothing; neighbours keep their intents.
      await dispatch('do not explain these test results');
      assert.doesNotMatch(spoken.at(-1), /^Test results from/);
      await dispatch('which tests failed');
      assert.doesNotMatch(spoken.at(-1), /results file/);
      await dispatch('help with test results file');
      assert.match(spoken.at(-1), /Help with running and testing/);
    } finally {
      delete FAKE_FILES['/workspace/junit.xml'];
      delete FAKE_FILES['/workspace/reports/junit.xml'];
      delete FAKE_FILES['/workspace/elsewhere/results.json'];
    }
  });

  await check('git stash reader: list, count, show, hindi, refusals (read-only)', async () => {
    stashListFixture = [
      'stash@{0}\x1fOn feature/login: wip login fix\x1f5 minutes ago',
      'stash@{1}\x1fWIP on main: abc1234 add login page\x1f2 days ago',
      '',
    ].join('\n');
    gitCliCalls.stash.length = 0;
    try {
      await dispatch('list stashes');
      assert.match(
        spoken.at(-1),
        /^2 stashes, newest first\. Stash 0: on branch feature\/login, wip login fix, 5 minutes ago\. Stash 1: on branch main, WIP: add login page, 2 days ago\./,
      );
      assert.match(spoken.at(-1), /I only read stashes/);
      // Exact read-only argument array, run in the workspace folder.
      assert.deepEqual(gitCliCalls.stash.at(-1).args, [
        'stash', 'list', '--format=%gd%x1f%gs%x1f%ar',
      ]);
      assert.equal(gitCliCalls.stash.at(-1).cwd, '/workspace');
      await dispatch('how many stashes');
      assert.match(spoken.at(-1), /^There are 2 stashes\./);
      // Show: files + insertions/deletions; the secret file is
      // named, its contents never requested (summaries only).
      gitCliCalls.stash.length = 0;
      await dispatch('what is in stash 0');
      assert.match(
        spoken.at(-1),
        /^Stash 0: on branch feature\/login, wip login fix, 5 minutes ago\. 2 files changed, 5 insertions, 1 deletion\./,
      );
      assert.match(spoken.at(-1), /Modified src\/auth\.ts, plus 3 minus 1/);
      assert.match(
        spoken.at(-1),
        /Added \.env, plus 2 minus 0 \(secret-looking file; its contents were not read\)/,
      );
      const showCalls = gitCliCalls.stash.filter((c) => c.args[1] === 'show');
      assert.deepEqual(
        showCalls.map((c) => c.args).sort(),
        [
          ['stash', 'show', '--include-untracked', '--name-status', '-z', 'stash@{0}'],
          ['stash', 'show', '--include-untracked', '--numstat', '-z', 'stash@{0}'],
          ['stash', 'show', '--include-untracked', '--stat=200', 'stash@{0}'],
        ].sort(),
      );
      await dispatch('show stash 1');
      assert.match(spoken.at(-1), /1 file changed, 1 insertion, 1 deletion/);
      // A number that does not exist: honest, with the real count.
      await dispatch('show stash 5');
      assert.match(
        spoken.at(-1),
        /^There is no stash 5; there are 2 stashes, 0 to 1\./,
      );
      // Hindi ask, Hinglish answer.
      await dispatch('kitne stash hain');
      assert.match(spoken.at(-1), /^2 stash hain\./);
      await dispatch('stash 0 mein kya hai');
      assert.match(spoken.at(-1), /2 files badli, 5 insertions, 1 deletion/);
      await dispatch('स्टैश बताओ');
      assert.match(spoken.at(-1), /^2 stash hain, sabse naya pehle\./);
      // Mutation asks are refused aloud and run no git at all.
      const stashCalls = gitCliCalls.stash.length;
      await dispatch('pop the stash');
      assert.match(spoken.at(-1), /^I only read stashes by voice, so I will not pop a stash\./);
      await dispatch('stash my changes');
      assert.match(spoken.at(-1), /will not create a stash/);
      assert.equal(gitCliCalls.stash.length, stashCalls);
      // Negation reads nothing; neighbours keep their intents.
      await dispatch('do not list stashes');
      assert.doesNotMatch(spoken.at(-1), /^2 stashes/);
      assert.equal(gitCliCalls.stash.length, stashCalls);
      await dispatch('git status');
      assert.match(spoken.at(-1), /On branch/);
      await dispatch('help with stash');
      assert.match(spoken.at(-1), /what is in stash 0/);
      // No repository: said plainly, never guessed at.
      stashNotRepo = true;
      await dispatch('list stashes');
      assert.match(spoken.at(-1), /^This folder is not a git repository/);
      stashNotRepo = false;
      // No stashes at all.
      stashListFixture = '';
      await dispatch('list stashes');
      assert.match(spoken.at(-1), /^No stashes\. Nothing is stashed\./);
      await dispatch('what is in stash 0');
      assert.match(spoken.at(-1), /^No stashes\./);
    } finally {
      stashListFixture = '';
      stashNotRepo = false;
    }
  });
  await check('license reader: project license, current file, declared dependency licenses (english + hindi)', async () => {
    try {
      // No license file anywhere: honest, no guessing.
      await dispatch('what license is this project');
      assert.match(spoken.at(-1), /no LICENSE, LICENCE or COPYING file/);
      // No declared dependency license fields: honest, no network.
      await dispatch('what licenses do my dependencies use');
      assert.match(spoken.at(-1), /will not guess/);
      assert.match(spoken.at(-1), /do not check the network/);
      // A root MIT license is identified and summarized plainly.
      FAKE_FILES['/workspace/LICENSE'] = [
        'MIT License',
        'Copyright (c) 2024 Jane Doe',
        'Permission is hereby granted, free of charge, to any person obtaining a copy to deal in the Software without restriction.',
        'The above copyright notice and this permission notice shall be included in all copies.',
      ];
      await dispatch('open file auth.js');
      await dispatch('what license is this project');
      assert.match(spoken.at(-1), /^Read LICENSE\. This is the MIT license\./);
      assert.match(spoken.at(-1), /use it commercially/);
      assert.match(spoken.at(-1), /not copyleft/);
      assert.match(spoken.at(-1), /Copyright 2024, Jane Doe\./);
      assert.match(spoken.at(-1), /not legal advice/);
      // The current file wins when it is itself a license file.
      FAKE_FILES['/workspace/docs/LICENSE'] = [
        'Apache License',
        'Version 2.0, January 2004',
      ];
      await dispatch('open file docs/LICENSE');
      await dispatch('explain this license');
      assert.match(spoken.at(-1), /Apache License 2\.0/);
      assert.match(spoken.at(-1), /explicit patent grant/);
      // Declared lockfile fields only, counted and capped.
      FAKE_FILES['/workspace/package-lock.json'] = [JSON.stringify({
        packages: {
          '': { name: 'demo', license: 'MIT' },
          'node_modules/lodash': { license: 'MIT' },
          'node_modules/@scope/pkg': { license: 'Apache-2.0' },
          'node_modules/mystery': {},
        },
      })];
      await dispatch('what licenses do my dependencies use');
      assert.match(spoken.at(-1), /of 3 dependency entries: 1 entry declares Apache-2\.0, 1 entry declares MIT/);
      assert.match(spoken.at(-1), /declared fields only, not verified/);
      // Hindi ask, Hindi answer.
      await dispatch('is project ka license kya hai');
      assert.match(spoken.at(-1), /Yeh Apache License 2\.0 hai/);
      assert.match(spoken.at(-1), /legal advice nahi/);
      await dispatch('dependencies ke licenses batao');
      assert.match(spoken.at(-1), /declared licenses hain/);
      // Negation reads nothing; neighbours keep their intents.
      await dispatch('do not explain this license');
      assert.doesNotMatch(spoken.at(-1), /Apache License 2\.0 hai|This is the/);
      await dispatch('list dependencies');
      assert.doesNotMatch(spoken.at(-1), /declared fields only/);
      await dispatch('help with license');
      assert.match(spoken.at(-1), /explain this license/);
    } finally {
      delete FAKE_FILES['/workspace/LICENSE'];
      delete FAKE_FILES['/workspace/docs/LICENSE'];
      delete FAKE_FILES['/workspace/package-lock.json'];
    }
  });
  await check('gitignore checker: ignored, summary, tracked secrets, estimate fallback (english + hindi)', async () => {
    FAKE_FILES['/workspace/.gitignore'] = [
      'node_modules/', '*.log', '!keep.log', '.env', '/dist',
    ];
    try {
      gitignoreStub.mode = 'repo';
      // Tracked .env: pattern matches, but tracked wins the warning.
      gitignoreStub.tracked = ['src/auth.js', '.env'];
      await dispatch('is .env ignored');
      assert.match(spoken.at(-1), /^Careful: \.env is already tracked by git/);
      assert.match(spoken.at(-1), /pattern "\.env" in \.gitignore line 4 matches/);
      // Untracked .env: plain yes, with pattern, source and line.
      gitignoreStub.tracked = ['src/auth.js'];
      await dispatch('is .env ignored');
      assert.match(spoken.at(-1), /^Yes, \.env is ignored\. Pattern "\.env" in \.gitignore line 4/);
      await dispatch('would node modules be committed');
      assert.match(spoken.at(-1), /^Yes, node_modules is ignored\. Pattern "node_modules\/" in \.gitignore line 1/);
      // Negation: explicitly un-ignored.
      await dispatch('is keep dot log ignored');
      assert.match(spoken.at(-1), /^No, keep\.log is not ignored\. Pattern "!keep\.log" in \.gitignore line 3 explicitly un-ignores/);
      // This file, no pattern matches.
      await dispatch('open file scratch.js');
      await dispatch('is this file ignored');
      assert.match(spoken.at(-1), /^No, src\/scratch\.js is not ignored\. No gitignore pattern matches/);
      // Grouped summary, capped, exceptions counted.
      await dispatch('what does gitignore cover');
      assert.match(spoken.at(-1), /^Gitignore covers 5 patterns: dependencies 1 \(node_modules\/\)/);
      assert.match(spoken.at(-1), /env and secrets 1 \(\.env\)/);
      assert.match(spoken.at(-1), /build output 1 \(\/dist\)/);
      assert.match(spoken.at(-1), /logs 1 \(\*\.log\)/);
      assert.match(spoken.at(-1), /Plus 1 exception pattern starting with !\./);
      // Tracked secrets: names only, .env.example spared.
      gitignoreStub.tracked = ['src/auth.js', '.env', 'keys/id_rsa', '.env.example'];
      await dispatch('is anything secret tracked');
      assert.match(spoken.at(-1), /^Warning: 2 secret-looking files are tracked by git: \.env, keys\/id_rsa\./);
      assert.match(spoken.at(-1), /checked names only, never contents/);
      gitignoreStub.tracked = ['src/auth.js'];
      await dispatch('is anything secret tracked');
      assert.match(spoken.at(-1), /^Good news: no secret-looking files are tracked/);
      // Hindi ask, Hindi answer.
      await dispatch('kya .env ignored hai');
      assert.match(spoken.at(-1), /^Haan, \.env ignored hai\. Pattern "\.env" \.gitignore ki line 4 par/);
      await dispatch('gitignore mein kya hai');
      assert.match(spoken.at(-1), /kul 5 patterns cover karta hai/);
      await dispatch('kya koi secret tracked hai');
      assert.match(spoken.at(-1), /^Achhi khabar: koi secret jaisi file git mein tracked nahi hai/);
      // The git calls were argument arrays with -- and --no-index.
      const checkArgs = gitCliCalls.checkIgnore.at(-1);
      assert.ok(checkArgs.includes('--no-index') && checkArgs.includes('--'));
      assert.ok(gitCliCalls.lsFiles.length > 0);
      // No repository: labelled estimate from the pure matcher.
      gitignoreStub.mode = 'norepo';
      await dispatch('is dist ignored');
      assert.match(spoken.at(-1), /^This is only an estimate, because this folder is not a git repository\. Yes, dist is ignored\. Pattern "\/dist" in \.gitignore line 5/);
      await dispatch('is anything secret tracked');
      assert.match(spoken.at(-1), /^I could not check tracked secrets/);
      gitignoreStub.mode = 'repo';
      // Negation reads nothing; neighbours keep their intents.
      await dispatch('do not check gitignore');
      assert.doesNotMatch(spoken.at(-1), /^Gitignore covers/);
      await dispatch('list env files');
      assert.doesNotMatch(spoken.at(-1), /^Gitignore covers/);
      await dispatch('git status');
      assert.doesNotMatch(spoken.at(-1), /is ignored|Gitignore covers/);
      await dispatch('help with gitignore');
      assert.match(spoken.at(-1), /is this file ignored/);
      assert.match(spoken.at(-1), /is anything secret tracked/);
    } finally {
      delete FAKE_FILES['/workspace/.gitignore'];
      gitignoreStub.mode = 'repo';
      gitignoreStub.tracked = ['src/auth.js'];
    }
  });

  await check('codeowners reader: discovery priority, who owns, list, explain, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/.github/CODEOWNERS'] = [
      '* @org/everyone', '/src/ @org/core @alice',
      '!src/auth.js @nobody', 'orphan-pattern',
    ];
    FAKE_FILES['/workspace/CODEOWNERS'] = ['* @root-owner'];
    try {
      await dispatch('open file scratch.js');
      // .github/CODEOWNERS wins over the root file; last match wins;
      // the ! line is named unsupported, never applied.
      await dispatch('who owns this file');
      assert.match(spoken.at(-1), /^src\/scratch\.js is owned by @org\/core and @alice, per pattern "\/src\/" in \.github\/CODEOWNERS line 2\./);
      assert.match(spoken.at(-1), /does not support negation/);
      assert.match(spoken.at(-1), /1 invalid line \(line 4\)/);
      assert.match(spoken.at(-1), /Read-only/);
      await dispatch('list code owners');
      assert.match(spoken.at(-1), /^\.github\/CODEOWNERS lists 3 distinct owners across 2 rules:/);
      await dispatch('explain the codeowners file');
      assert.match(spoken.at(-1), /^\.github\/CODEOWNERS has 2 owner rules and 3 distinct owners\. The last matching pattern wins\./);
      // Hindi ask, Devanagari answer.
      await dispatch('is file ka owner kaun hai');
      assert.match(spoken.at(-1), /src\/scratch\.js के owner हैं @org\/core और @alice/);
      await dispatch('यह file किसकी है');
      assert.match(spoken.at(-1), /के owner हैं/);
      // Negations refused; neighbours keep their intents.
      await dispatch('do not tell me who owns this file');
      assert.doesNotMatch(spoken.at(-1), /is owned by/);
      await dispatch('owner mat batao');
      assert.doesNotMatch(spoken.at(-1), /is owned by/);
      await dispatch('who wrote this line');
      assert.doesNotMatch(spoken.at(-1), /is owned by/);
      await dispatch('who owns this repo');
      assert.doesNotMatch(spoken.at(-1), /is owned by/);
      await dispatch('list contributors');
      assert.doesNotMatch(spoken.at(-1), /distinct owners/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /is owned by|owner rules/);
      await dispatch('help with codeowners');
      assert.match(spoken.at(-1), /who owns this file/);
      // Discovery falls through: root next, then docs/, then none.
      delete FAKE_FILES['/workspace/.github/CODEOWNERS'];
      await dispatch('who owns this file');
      assert.match(spoken.at(-1), /owned by @root-owner, per pattern "\*" in CODEOWNERS line 1/);
      delete FAKE_FILES['/workspace/CODEOWNERS'];
      FAKE_FILES['/workspace/docs/CODEOWNERS'] = ['*.js @docs-owner'];
      await dispatch('who owns this file');
      assert.match(spoken.at(-1), /owned by @docs-owner, per pattern "\*\.js" in docs\/CODEOWNERS line 1/);
      delete FAKE_FILES['/workspace/docs/CODEOWNERS'];
      await dispatch('who owns this file');
      assert.match(spoken.at(-1), /^No CODEOWNERS file found/);
    } finally {
      delete FAKE_FILES['/workspace/.github/CODEOWNERS'];
      delete FAKE_FILES['/workspace/CODEOWNERS'];
      delete FAKE_FILES['/workspace/docs/CODEOWNERS'];
    }
  });

  await check('issue/PR template reader: discovery, form fields, config, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/.github/ISSUE_TEMPLATE/bug.yml'] = [
      'name: Bug Report',
      'description: Report a bug',
      'labels: ["bug", "triage"]',
      'body:',
      '  - type: markdown',
      '    attributes:',
      '      value: Thanks for reporting.',
      '  - type: textarea',
      '    id: what-happened',
      '    attributes:',
      '      label: What happened?',
      '      placeholder: It crashed when...',
      '    validations:',
      '      required: true',
      '  - type: dropdown',
      '    id: version',
      '    attributes:',
      '      label: Version',
      '      options:',
      '        - 1.0',
      '        - 2.0',
    ];
    FAKE_FILES['/workspace/.github/ISSUE_TEMPLATE/feature.md'] = [
      '---', 'name: Feature Request', 'about: Suggest an idea',
      'labels: enhancement', '---',
      '## Problem', '## Proposed solution',
      '- [ ] I searched existing issues',
    ];
    FAKE_FILES['/workspace/.github/ISSUE_TEMPLATE/broken.yml'] = [
      'name: [unclosed', 'body: nope',
    ];
    FAKE_FILES['/workspace/.github/ISSUE_TEMPLATE/config.yml'] = [
      'blank_issues_enabled: false',
      'contact_links:',
      '  - name: Community Support',
      '    url: https://example.com/support',
      '    about: Ask the community',
    ];
    FAKE_FILES['/workspace/.github/PULL_REQUEST_TEMPLATE.md'] = [
      '## Summary', '## Test plan',
      '- [ ] Tests pass', '- [ ] Docs updated',
    ];
    const cleanup = () => {
      for (const key of Object.keys(FAKE_FILES)) {
        if (key.includes('ISSUE_TEMPLATE') || key.includes('PULL_REQUEST_TEMPLATE')) {
          delete FAKE_FILES[key];
        }
      }
    };
    try {
      await dispatch('open file scratch.js');
      // Discovery walks up from src/ to the workspace root;
      // the malformed form is named, the others still list.
      await dispatch('what issue templates does this repo have');
      assert.match(spoken.at(-1), /^This repo has 2 issue templates:/);
      assert.match(spoken.at(-1), /1\. Bug Report — Report a bug\. Labels: bug, triage\./);
      assert.match(spoken.at(-1), /2\. Feature Request — Suggest an idea\./);
      assert.match(spoken.at(-1), /broken\.yml could not be read as an issue form/);
      assert.match(spoken.at(-1), /Blank issues are disabled/);
      assert.match(spoken.at(-1), /Contact links: Community Support — Ask the community/);
      assert.match(spoken.at(-1), /submitted nothing/);
      // Form fields in order, guidance noted as guidance.
      await dispatch('what does the bug report template ask');
      assert.match(spoken.at(-1), /asks 2 things:/);
      assert.match(spoken.at(-1), /1\. Guidance text: Thanks for reporting\./);
      assert.match(spoken.at(-1), /2\. What happened\? — a text box, required\./);
      assert.match(spoken.at(-1), /3\. Version — a dropdown, optional\. Options: 1\.0, 2\.0\./);
      // Markdown template headings are the questions.
      await dispatch('what does the feature request template ask');
      assert.match(spoken.at(-1), /asks under these headings: 1\. Problem 2\. Proposed solution/);
      assert.match(spoken.at(-1), /Checklist: checkbox: I searched existing issues/);
      // Pull request template headings and checklist.
      await dispatch('what does the pull request template ask');
      assert.match(spoken.at(-1), /asks under these headings: 1\. Summary 2\. Test plan/);
      assert.match(spoken.at(-1), /Checklist: checkbox: Tests pass; checkbox: Docs updated\./);
      // Hindi ask, Devanagari answer.
      await dispatch('issue templates batao');
      assert.match(spoken.at(-1), /इस repo में 2 issue template हैं/);
      await dispatch('bug report template kya poochta hai');
      assert.match(spoken.at(-1), /चीज़ें माँगता है/);
      await dispatch('यह repo issue mein kya maangta hai');
      assert.match(spoken.at(-1), /इस repo में 2 issue template हैं/);
      // Negations refused; neighbours keep their intents.
      await dispatch('do not read the issue templates');
      assert.doesNotMatch(spoken.at(-1), /^This repo has 2 issue templates/);
      await dispatch('issue templates mat batao');
      assert.doesNotMatch(spoken.at(-1), /issue template हैं/);
      await dispatch('list issues');
      assert.doesNotMatch(spoken.at(-1), /^This repo has 2 issue templates/);
      await dispatch('read the pull request');
      assert.doesNotMatch(spoken.at(-1), /asks under these headings/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /issue templates:|asks under these headings/);
      await dispatch('help with issue template');
      assert.match(spoken.at(-1), /who owns this file/);
      // Discovery falls through to a legacy docs template,
      // then to an honest refusal naming locations checked.
      cleanup();
      FAKE_FILES['/workspace/docs/ISSUE_TEMPLATE.md'] = [
        '## Summary', '## Steps to reproduce',
      ];
      await dispatch('what does the issue template ask');
      assert.match(spoken.at(-1), /asks under these headings: 1\. Summary 2\. Steps to reproduce/);
      delete FAKE_FILES['/workspace/docs/ISSUE_TEMPLATE.md'];
      await dispatch('what issue templates does this repo have');
      assert.match(spoken.at(-1), /^No issue templates found — I checked the \.github\/ISSUE_TEMPLATE folder/);
      await dispatch('what does the pull request template ask');
      assert.match(spoken.at(-1), /^No pull request template found — I checked \.github\/PULL_REQUEST_TEMPLATE\.md/);
    } finally {
      cleanup();
    }
  });

  await check('markdown link checker: offline summary, next broken link, hindi (english + hindi)', async () => {
    FAKE_FILES['/workspace/docs/linkcheck.md'] = [
      '# Link Check',
      '## Setup',
      '[install](install.md#setup-steps)',
      '[bad anchor](install.md#nope)',
      '[missing](gone.md)',
      '![logo](../img/logo.png)',
      '[site](https://example.com)',
      '[self](#setup) [nowhere](#missing-heading)',
      '[empty]()',
      '## Setup',
      '```md',
      '[fenced](nope.md)',
      '```',
    ];
    FAKE_FILES['/workspace/docs/install.md'] = ['# Install', '## Setup Steps'];
    FAKE_FILES['/workspace/img/logo.png'] = ['PNG'];
    try {
      await dispatch('open file linkcheck');
      assert.equal(currentEditor.document.fileName, '/workspace/docs/linkcheck.md');
      await dispatch('check links in this file');
      assert.match(spoken.at(-1), /^linkcheck\.md has 7 links and 1 images\./);
      assert.match(spoken.at(-1), /1 external links were not checked/);
      assert.match(spoken.at(-1), /offline and fetches nothing/);
      assert.match(spoken.at(-1), /1 broken file links: line 5 points to missing gone\.md/);
      assert.match(spoken.at(-1), /2 broken heading anchors: line 4 points to missing heading #nope; line 8 points to missing heading #missing-heading/);
      assert.match(spoken.at(-1), /1 empty links: line 9 has an empty link/);
      assert.match(spoken.at(-1), /1 duplicate heading anchors: #setup on lines 2 and 10/);
      assert.doesNotMatch(spoken.at(-1), /nope\.md/);
      // Next broken link walks the problems in order, then wraps.
      currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
      await dispatch('next broken link');
      assert.match(spoken.at(-1), /^Broken link 1 of 4, line 4:/);
      assert.equal(currentEditor.selection.active.line, 3);
      await dispatch('next broken link');
      assert.match(spoken.at(-1), /^Broken link 2 of 4, line 5: "missing" points to missing gone\.md\./);
      await dispatch('next broken link');
      assert.match(spoken.at(-1), /^Broken link 3 of 4, line 8:/);
      await dispatch('next broken link');
      assert.match(spoken.at(-1), /^Broken link 4 of 4, line 9:/);
      await dispatch('next broken link');
      assert.match(spoken.at(-1), /^Wrapped to the top of the file\. Broken link 1 of 4, line 4:/);
      // Hindi ask, Hindi answer.
      await dispatch('is file ke links check karo');
      assert.match(spoken.at(-1), /7 links aur 1 images hain/);
      assert.match(spoken.at(-1), /external links check nahi kiye gaye/);
      await dispatch('agla toota link');
      assert.match(spoken.at(-1), /Toota link \d of 4, line \d/);
      // Negation checks nothing; neighbours keep their intents.
      await dispatch('do not check links in this file');
      assert.doesNotMatch(spoken.at(-1), /^linkcheck\.md has/);
      await dispatch('list links');
      assert.doesNotMatch(spoken.at(-1), /^linkcheck\.md has/);
      await dispatch('help with links');
      assert.match(spoken.at(-1), /check links in this file/);
      assert.match(spoken.at(-1), /next broken link/);
      // A non-markdown file is refused plainly.
      await dispatch('open file scratch.js');
      await dispatch('check links in this file');
      assert.match(spoken.at(-1), /is not a markdown file/);
    } finally {
      delete FAKE_FILES['/workspace/docs/linkcheck.md'];
      delete FAKE_FILES['/workspace/docs/install.md'];
      delete FAKE_FILES['/workspace/img/logo.png'];
    }
  });

  await check('changelog reader: discovery walk-up, version lookup, hindi, neighbours (english + hindi)', async () => {
    FAKE_FILES['/workspace/CHANGELOG.md'] = [
      '# Changelog',
      '',
      '## [Unreleased]',
      '### Added',
      '- Work in progress thing',
      '',
      '## [1.2.0] - 2026-01-01',
      '### Added',
      '- [Voice search](https://example.com/search) for files',
      '### Fixed',
      '- Crash on save',
      '',
      '## v1.1.0',
      '- First public release',
    ];
    try {
      // Discovery walk-up: scratch.js lives in src/, the
      // changelog is in the workspace root above it.
      await dispatch('open file scratch.js');
      assert.equal(currentEditor.document.fileName, '/workspace/src/scratch.js');
      await dispatch('read the changelog');
      assert.match(spoken.at(-1), /Unreleased section with 1 entry; that is not a release/);
      assert.match(spoken.at(-1), /latest release in CHANGELOG\.md is version 1\.2\.0, dated 2026-01-01/);
      assert.match(spoken.at(-1), /Added: 1 entry: Voice search for files\./);
      assert.doesNotMatch(spoken.at(-1), /example\.com/);
      await dispatch('what changed in the latest version');
      assert.match(spoken.at(-1), /version 1\.2\.0/);
      // Version lookup, padded and missing.
      await dispatch('what changed in version 1.1');
      assert.match(spoken.at(-1), /^Version 1\.1\.0 in CHANGELOG\.md, with no date listed\./);
      await dispatch('what changed in version 9.9.9');
      assert.match(spoken.at(-1), /^Version 9\.9\.9 is not in CHANGELOG\.md\. Versions available: Unreleased, 1\.2\.0, 1\.1\.0\./);
      await dispatch('list versions in the changelog');
      assert.match(spoken.at(-1), /CHANGELOG\.md has 3 version headings: Unreleased \(not a release\), 1\.2\.0 \(2026-01-01\), 1\.1\.0\./);
      // A changelog beside the active file wins over the root one.
      FAKE_FILES['/workspace/src/CHANGES.md'] = [
        '## [3.0.0] - 2026-03-03',
        '### Changed',
        '- Beside-the-file release',
      ];
      await dispatch('read the changelog');
      assert.match(spoken.at(-1), /latest release in CHANGES\.md is version 3\.0\.0/);
      delete FAKE_FILES['/workspace/src/CHANGES.md'];
      // The open file itself, when it is the changelog.
      await dispatch('open file CHANGELOG.md');
      assert.equal(currentEditor.document.fileName, '/workspace/CHANGELOG.md');
      await dispatch('read the changelog');
      assert.match(spoken.at(-1), /version 1\.2\.0/);
      // Hindi ask, Hindi (Devanagari) answer.
      await dispatch('changelog padho');
      assert.match(spoken.at(-1), /सबसे नया जारी संस्करण 1\.2\.0 है, तारीख़ 2026-01-01।/);
      await dispatch('latest version mein kya badla');
      assert.match(spoken.at(-1), /जोड़ा गया: 1 प्रविष्टि: Voice search for files।/);
      // Negation reads nothing; neighbours keep their intents.
      await dispatch('do not read the changelog');
      assert.doesNotMatch(spoken.at(-1), /latest release in CHANGELOG/);
      await dispatch('changelog mat padho');
      assert.doesNotMatch(spoken.at(-1), /सबसे नया जारी संस्करण/);
      await dispatch('what changed');
      assert.doesNotMatch(spoken.at(-1), /latest release in CHANGELOG/);
      await dispatch('recent commits');
      assert.doesNotMatch(spoken.at(-1), /latest release in CHANGELOG/);
      await dispatch('read the changelog with ai');
      assert.doesNotMatch(spoken.at(-1), /latest release in CHANGELOG/);
      await dispatch('help with changelog');
      assert.match(spoken.at(-1), /read the changelog/);
      assert.match(spoken.at(-1), /list versions in the changelog/);
    } finally {
      delete FAKE_FILES['/workspace/CHANGELOG.md'];
      delete FAKE_FILES['/workspace/src/CHANGES.md'];
    }
  });

  await check('editorconfig reader: walk-up chain, effective rules, root stop, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/.editorconfig'] = [
      'root = false', '', '[*]', 'indent_style = space',
      'indent_size = 4', 'end_of_line = lf', 'charset = utf-8',
    ];
    FAKE_FILES['/workspace/src/.editorconfig'] = [
      '[*.js]', 'indent_size = 2', 'max_line_length = 100',
    ];
    try {
      await dispatch('open file scratch.js');
      // Walk-up collects both files; the nearer src/ file wins for
      // indent_size, the root file still supplies end_of_line, and
      // a property nobody sets is said unset, never guessed.
      await dispatch('what formatting rules apply to this file');
      assert.match(spoken.at(-1), /^Formatting rules for src\/scratch\.js:/);
      assert.match(spoken.at(-1), /indent_size = 2 \(from \[\*\.js\] in src\/\.editorconfig\)/);
      assert.match(spoken.at(-1), /end_of_line = lf \(from \[\*\] in \.editorconfig\)/);
      assert.match(spoken.at(-1), /tab_width is unset/);
      assert.match(spoken.at(-1), /Read-only/);
      await dispatch('what indent does this project use');
      assert.match(spoken.at(-1), /^Indent for src\/scratch\.js: indent_style = space/);
      assert.match(spoken.at(-1), /indent_size = 2/);
      // Explain names the nearest file and the whole chain.
      await dispatch('explain this editorconfig');
      assert.match(spoken.at(-1), /^src\/\.editorconfig: root is not set/);
      assert.match(spoken.at(-1), /2 \.editorconfig files apply to this file in total; this is the nearest/);
      // Hindi ask, Devanagari answer.
      await dispatch('is file par kaun se formatting rules lagenge');
      assert.match(spoken.at(-1), /src\/scratch\.js पर लागू formatting नियम/);
      await dispatch('यह editorconfig समझाओ');
      assert.match(spoken.at(-1), /section हैं/);
      // root = true in the nearer file stops the walk-up: the
      // workspace file is no longer read at all.
      FAKE_FILES['/workspace/src/.editorconfig'] = [
        'root = true', '', '[*.js]', 'indent_size = 2',
      ];
      await dispatch('what formatting rules apply to this file');
      assert.match(spoken.at(-1), /indent_size = 2/);
      assert.match(spoken.at(-1), /end_of_line is unset/);
      await dispatch('explain this editorconfig');
      assert.match(spoken.at(-1), /root = true, so no \.editorconfig above it is read/);
      // Negations refused; neighbours keep their intents.
      await dispatch('do not explain this editorconfig');
      assert.doesNotMatch(spoken.at(-1), /root = true/);
      await dispatch('editorconfig mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /root = true|section हैं/);
      await dispatch('format this document');
      assert.doesNotMatch(spoken.at(-1), /Formatting rules for/);
      await dispatch('read my settings');
      assert.doesNotMatch(spoken.at(-1), /Formatting rules for/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /root = true/);
      await dispatch('explain this editorconfig with ai');
      assert.doesNotMatch(spoken.at(-1), /root = true, so no/);
      await dispatch('what is the tab size');
      assert.doesNotMatch(spoken.at(-1), /Indent for/);
      await dispatch('help with editorconfig');
      assert.match(spoken.at(-1), /what formatting rules apply to this file/);
      // No config anywhere: said plainly.
      delete FAKE_FILES['/workspace/.editorconfig'];
      delete FAKE_FILES['/workspace/src/.editorconfig'];
      await dispatch('explain this editorconfig');
      assert.match(spoken.at(-1), /^No \.editorconfig found beside scratch\.js/);
    } finally {
      delete FAKE_FILES['/workspace/.editorconfig'];
      delete FAKE_FILES['/workspace/src/.editorconfig'];
    }
  });
  await check('gitattributes reader: walk-up chain, info override, lfs, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/.gitattributes'] = [
      '*.js text eol=lf',
      '*.psd filter=lfs diff=lfs merge=lfs -text',
      '*.png binary',
      '!keep.js text',
    ];
    FAKE_FILES['/workspace/src/.gitattributes'] = ['*.js eol=crlf'];
    FAKE_FILES['/workspace/.git/info/attributes'] = ['*.js diff=customdriver'];
    try {
      await dispatch('open file scratch.js');
      // Walk-up collects root + src, info/attributes overrides
      // both (git semantics) and is named; the negation line is
      // warned about, never applied; git is not run.
      await dispatch('how does git treat this file');
      assert.match(spoken.at(-1), /^Git treats src\/scratch\.js like this, from 3 files \(\.gitattributes, src\/\.gitattributes, \.git\/info\/attributes\)/);
      assert.match(spoken.at(-1), /text is set/);
      assert.match(spoken.at(-1), /eol is crlf.*src\/\.gitattributes line 1/);
      assert.match(spoken.at(-1), /diff driver is customdriver.*\.git\/info\/attributes line 1/);
      assert.match(spoken.at(-1), /negation is not allowed in \.gitattributes/);
      assert.match(spoken.at(-1), /did not run git; this is read-only/);
      await dispatch('explain the gitattributes file');
      assert.match(spoken.at(-1), /have 5 rules in total/);
      assert.match(spoken.at(-1), /Git LFS patterns: \*\.psd/);
      await dispatch('which files use git lfs');
      assert.match(spoken.at(-1), /These patterns use Git LFS/);
      assert.match(spoken.at(-1), /"\*\.psd" \(\.gitattributes line 2\)/);
      // Hindi ask, Devanagari answer.
      await dispatch('is file ko git kaise treat karta hai');
      assert.match(spoken.at(-1), /Git src\/scratch\.js को ऐसे treat करता है/);
      await dispatch('कौन सी files git lfs use करती हैं');
      assert.match(spoken.at(-1), /ये patterns Git LFS इस्तेमाल करते हैं/);
      // Negations refused; neighbours keep their intents.
      await dispatch('do not explain the gitattributes file');
      assert.doesNotMatch(spoken.at(-1), /rules in total/);
      await dispatch('gitattributes mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /rules हैं/);
      await dispatch('is this file ignored');
      assert.doesNotMatch(spoken.at(-1), /Git treats/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /Git treats/);
      await dispatch('is this file binary');
      assert.doesNotMatch(spoken.at(-1), /macro/);
      await dispatch('help with lfs');
      assert.match(spoken.at(-1), /is this file ignored/);
      // No gitattributes anywhere: said plainly.
      delete FAKE_FILES['/workspace/.gitattributes'];
      delete FAKE_FILES['/workspace/src/.gitattributes'];
      delete FAKE_FILES['/workspace/.git/info/attributes'];
      await dispatch('which files use git lfs');
      assert.match(spoken.at(-1), /^I found no \.gitattributes file/);
    } finally {
      delete FAKE_FILES['/workspace/.gitattributes'];
      delete FAKE_FILES['/workspace/src/.gitattributes'];
      delete FAKE_FILES['/workspace/.git/info/attributes'];
    }
  });
  await check('terraform reader: folder discovery, explain, resources, variables, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/infra/main.tf'] = [
      'terraform {',
      '  required_version = ">= 1.5"',
      '  backend "s3" { bucket = "secret-bucket" }',
      '  required_providers { aws = { source = "hashicorp/aws", version = "~> 5.0" } }',
      '}',
      'resource "aws_instance" "web" {',
      '  count = 2',
      '  user_data = <<-EOT',
      '    echo "} not a brace"',
      '  EOT',
      '}',
      'data "aws_ami" "ubuntu" {}',
      'output "ip" { value = aws_instance.web[0].id sensitive = true }',
    ];
    FAKE_FILES['/workspace/infra/variables.tf'] = [
      'variable "region" { type = string default = "us-east-1" }',
      'variable "db_password" { type = string sensitive = true default = "hunter2" }',
      'variable "instance_count" { type = number }',
    ];
    // Seen but never opened: values must never be spoken.
    FAKE_FILES['/workspace/infra/terraform.tfvars'] = ['db_password = "tfvars-secret"'];
    FAKE_FILES['/workspace/infra/terraform.tfstate'] = ['{"secret": "state-secret"}'];
    try {
      await dispatch('open file main.tf');
      assert.equal(currentEditor.document.fileName, '/workspace/infra/main.tf');
      // The whole folder is the module: both .tf files read.
      await dispatch('explain this terraform');
      assert.match(spoken.at(-1), /^Terraform module in infra: 2 \.tf files read \(main\.tf, variables\.tf\)\./);
      assert.match(spoken.at(-1), /Backend is s3/);
      assert.match(spoken.at(-1), /aws \(source hashicorp\/aws, version ~> 5\.0\)/);
      assert.match(spoken.at(-1), /db_password \(type string, sensitive, default hidden/);
      assert.match(spoken.at(-1), /Outputs: ip \(sensitive\)\./);
      assert.match(spoken.at(-1), /I saw terraform\.tfstate, terraform\.tfvars but did not open them/);
      assert.match(spoken.at(-1), /terraform was not run, state files were not read/);
      assert.doesNotMatch(spoken.at(-1), /hunter2|tfvars-secret|state-secret|secret-bucket/);
      await dispatch('list terraform resources');
      assert.match(spoken.at(-1), /^1 terraform resource in infra: aws_instance\.web \(count\)\./);
      await dispatch('what variables does this terraform need');
      assert.match(spoken.at(-1), /^This terraform needs 1 variable with no default: instance_count/);
      assert.match(spoken.at(-1), /Values in \.tfvars files are not read/);
      assert.doesNotMatch(spoken.at(-1), /hunter2|tfvars-secret/);
      // Hindi ask, Devanagari answer.
      await dispatch('terraform samjhao');
      assert.match(spoken.at(-1), /terraform module है/);
      assert.match(spoken.at(-1), /terraform चलाया नहीं गया/);
      await dispatch('यह terraform समझाओ');
      assert.match(spoken.at(-1), /terraform module है/);
      await dispatch('kaun se variables chahiye');
      assert.match(spoken.at(-1), /variable चाहिए/);
      // Negations read nothing; neighbours keep their intents.
      await dispatch('do not explain this terraform');
      assert.doesNotMatch(spoken.at(-1), /^Terraform module in infra/);
      await dispatch('terraform mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /terraform module है/);
      await dispatch('explain this dockerfile');
      assert.doesNotMatch(spoken.at(-1), /^Terraform module in infra/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /^Terraform module in infra/);
      await dispatch('list variables');
      assert.doesNotMatch(spoken.at(-1), /This terraform needs/);
      await dispatch('explain this terraform with ai');
      assert.doesNotMatch(spoken.at(-1), /^Terraform module in infra/);
      await dispatch('help with terraform');
      assert.match(spoken.at(-1), /Help with packages and scripts/);
      // Beside a non-terraform file with no .tf neighbours: honest no.
      await dispatch('open file scratch.js');
      await dispatch('explain this terraform');
      assert.match(spoken.at(-1), /^No \.tf files found in src\./);
    } finally {
      delete FAKE_FILES['/workspace/infra/main.tf'];
      delete FAKE_FILES['/workspace/infra/variables.tf'];
      delete FAKE_FILES['/workspace/infra/terraform.tfvars'];
      delete FAKE_FILES['/workspace/infra/terraform.tfstate'];
    }
  });


  await check('pulumi reader: discovery, explain, stacks, config, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/pulumi-app/program.ts'] = [
      'import * as aws from "@pulumi/aws";',
      'export const bucket = new aws.s3.Bucket("my-bucket");',
    ];
    FAKE_FILES['/workspace/pulumi-app/Pulumi.yaml'] = [
      'name: my-app',
      'runtime: nodejs',
      'description: A small web app.',
      'backend:',
      '  url: https://user:backend-pass@api.example.com/state',
      'config:',
      '  aws:region:',
      '    type: string',
      '    default: us-east-1',
      '  dbPassword:',
      '    type: string',
      '    secret: true',
      '    default: hunter2',
      '  greeting:',
      '    type: string',
    ];
    FAKE_FILES['/workspace/pulumi-app/Pulumi.dev.yaml'] = [
      'encryptionsalt: v1:salt-secret',
      'config:',
      '  aws:region: eu-west-1',
      '  my-app:dbPassword:',
      '    secure: v1:ciphertext-secret',
    ];
    FAKE_FILES['/workspace/pulumi-app/Pulumi.prod.yaml'] = [
      'config:',
      '  aws:region: us-west-2',
    ];
    const assertNoPulumiSecrets = () => {
      assert.doesNotMatch(
        spoken.at(-1),
        /hunter2|backend-pass|ciphertext-secret|salt-secret|eu-west-1/,
      );
    };
    try {
      // Discovery: Pulumi.yaml beside the open program file.
      await dispatch('open file program.ts');
      assert.equal(
        currentEditor.document.fileName,
        '/workspace/pulumi-app/program.ts',
      );
      await dispatch('explain this pulumi project');
      assert.match(
        spoken.at(-1),
        /^Pulumi project my-app in pulumi-app: runtime nodejs\./,
      );
      assert.match(spoken.at(-1), /Backend host is api\.example\.com/);
      assert.match(spoken.at(-1), /dbPassword \(type string, marked secret, default hidden\)/);
      assert.match(spoken.at(-1), /2 Pulumi stacks in pulumi-app: dev \(2 config keys, 1 secret\), prod \(1 config key\)/);
      assert.match(spoken.at(-1), /program code .* was not evaluated/);
      assert.match(spoken.at(-1), /pulumi was not run and no backend was contacted/);
      assertNoPulumiSecrets();
      await dispatch('list pulumi stacks');
      assert.match(spoken.at(-1), /^2 Pulumi stacks in pulumi-app:/);
      assert.match(spoken.at(-1), /Only stack config key names were read, never their values/);
      assertNoPulumiSecrets();
      await dispatch('what config does this pulumi project need');
      assert.match(spoken.at(-1), /^This Pulumi project declares 3 config keys\./);
      assert.match(spoken.at(-1), /Required, with no default: greeting/);
      assert.match(spoken.at(-1), /aws:region \(type string, default us-east-1\)/);
      assertNoPulumiSecrets();
      // The open stack file itself counts for discovery.
      await dispatch('open file Pulumi.dev.yaml');
      await dispatch('list pulumi stacks');
      assert.match(spoken.at(-1), /^2 Pulumi stacks in pulumi-app:/);
      assertNoPulumiSecrets();
      // Hindi ask, Devanagari answer.
      await dispatch('pulumi project samjhao');
      assert.match(spoken.at(-1), /Pulumi project my-app/);
      assert.match(spoken.at(-1), /pulumi नहीं चलाया गया/);
      assertNoPulumiSecrets();
      await dispatch('यह pulumi समझाओ');
      assert.match(spoken.at(-1), /Pulumi project my-app/);
      await dispatch('pulumi stacks batao');
      assert.match(spoken.at(-1), /Pulumi stacks मिले/);
      assertNoPulumiSecrets();
      // Negations read nothing; neighbours keep their intents.
      await dispatch('do not explain this pulumi project');
      assert.doesNotMatch(spoken.at(-1), /^Pulumi project my-app/);
      await dispatch('pulumi project mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /Pulumi project my-app/);
      await dispatch('explain this terraform');
      assert.doesNotMatch(spoken.at(-1), /^Pulumi project my-app/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /^Pulumi project my-app/);
      await dispatch('what keys are here');
      assert.doesNotMatch(spoken.at(-1), /config keys घोषित|declares 3 config/);
      await dispatch('help with pulumi');
      assert.match(spoken.at(-1), /Help with packages and scripts/);
      await dispatch('help with stacks');
      assert.match(spoken.at(-1), /Help with packages and scripts/);
    } finally {
      delete FAKE_FILES['/workspace/pulumi-app/program.ts'];
      delete FAKE_FILES['/workspace/pulumi-app/Pulumi.yaml'];
      delete FAKE_FILES['/workspace/pulumi-app/Pulumi.dev.yaml'];
      delete FAKE_FILES['/workspace/pulumi-app/Pulumi.prod.yaml'];
    }
    // No Pulumi.yaml anywhere up to the root: honest no.
    await dispatch('open file scratch.js');
    await dispatch('explain this pulumi project');
    assert.match(
      spoken.at(-1),
      /^No Pulumi project found: no Pulumi\.yaml in any folder from src up to the workspace root\./,
    );
  });

  await check('packer reader: folder discovery, explain, provisioners, variables, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/image/aws.pkr.hcl'] = [
      'packer {',
      '  required_plugins {',
      '    amazon = { version = ">= 1.2.8", source = "github.com/hashicorp/amazon" }',
      '  }',
      '}',
      'source "amazon-ebs" "ubuntu" {',
      '  region = "us-east-1"',
      '  instance_type = "t3.micro"',
      '  ami_name = "packer-ubuntu-{{timestamp}}"',
      '  access_key = "AKIA-SECRET"',
      '}',
      'build {',
      '  sources = ["source.amazon-ebs.ubuntu"]',
      '  provisioner "shell" {',
      '    inline = ["sudo apt-get update", "echo secret-inline-arg"]',
      '  }',
      '  provisioner "file" {',
      '    source = "app/config.yml"',
      '    destination = "/etc/app/config.yml"',
      '  }',
      '  provisioner "ansible" { playbook_file = "ansible/site.yml" }',
      '  post-processor "manifest" {}',
      '}',
    ];
    FAKE_FILES['/workspace/image/variables.pkr.hcl'] = [
      'variable "region" { type = string default = "us-east-1" }',
      'variable "db_password" { type = string sensitive = true default = "hunter2" }',
      'variable "image_name" { type = string }',
    ];
    // Names only: values must never be spoken.
    FAKE_FILES['/workspace/image/prod.pkrvars.hcl'] = [
      'image_name = "prod-image"',
      'db_password = "pkrvars-secret"',
    ];
    // Legacy JSON: named as seen, never opened.
    FAKE_FILES['/workspace/image/packer.json'] = ['{"builders": [{"access_key": "json-secret"}]}'];
    try {
      await dispatch('open file aws.pkr.hcl');
      assert.equal(currentEditor.document.fileName, '/workspace/image/aws.pkr.hcl');
      // The whole folder is the template: both .pkr.hcl files read.
      await dispatch('explain this packer template');
      assert.match(spoken.at(-1), /^Packer template in image: 2 \.pkr\.hcl files read \(aws\.pkr\.hcl, variables\.pkr\.hcl\)\./);
      assert.match(spoken.at(-1), /amazon \(version >= 1\.2\.8, source github\.com\/hashicorp\/amazon, host github\.com\)/);
      assert.match(spoken.at(-1), /amazon-ebs\.ubuntu \(region us-east-1, instance_type t3\.micro, ami_name packer-ubuntu-expression\)/);
      assert.match(spoken.at(-1), /3 provisioners: shell, file, ansible; post-processors: manifest/);
      assert.match(spoken.at(-1), /db_password \(type string, sensitive, default hidden/);
      assert.match(spoken.at(-1), /prod\.pkrvars\.hcl sets: db_password, image_name/);
      assert.match(spoken.at(-1), /legacy JSON template packer\.json but did not open it/);
      assert.match(spoken.at(-1), /packer was not run, no image was built/);
      assert.doesNotMatch(spoken.at(-1), /hunter2|pkrvars-secret|json-secret|AKIA|prod-image/);
      await dispatch('list packer provisioners');
      assert.match(spoken.at(-1), /^3 packer provisioners in image, in order: 1\. shell \(2 inline commands, first program apt-get\), 2\. file \(app\/config\.yml -> \/etc\/app\/config\.yml\), 3\. ansible \(playbook ansible\/site\.yml\)\./);
      assert.doesNotMatch(spoken.at(-1), /secret-inline-arg/);
      await dispatch('what variables does this packer template need');
      assert.match(spoken.at(-1), /^This packer template needs 1 variable with no default: image_name/);
      assert.match(spoken.at(-1), /set in a \.pkrvars file, value not read/);
      assert.doesNotMatch(spoken.at(-1), /hunter2|pkrvars-secret/);
      // Hindi ask, Devanagari answer.
      await dispatch('packer template samjhao');
      assert.match(spoken.at(-1), /packer template है/);
      assert.match(spoken.at(-1), /packer चलाया नहीं गया/);
      await dispatch('यह packer समझाओ');
      assert.match(spoken.at(-1), /packer template है/);
      await dispatch('packer provisioners batao');
      assert.match(spoken.at(-1), /packer provisioner हैं, इसी क्रम में/);
      // Negations read nothing; neighbours keep their intents.
      await dispatch('do not explain this packer template');
      assert.doesNotMatch(spoken.at(-1), /^Packer template in image/);
      await dispatch('packer template mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /packer template है/);
      await dispatch('explain this terraform');
      assert.doesNotMatch(spoken.at(-1), /^Packer template in image/);
      await dispatch('list vagrant provisioners');
      assert.doesNotMatch(spoken.at(-1), /packer provisioners in image/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /^Packer template in image/);
      await dispatch('explain this packer template with ai');
      assert.doesNotMatch(spoken.at(-1), /^Packer template in image/);
      await dispatch('help with packer');
      assert.match(spoken.at(-1), /Help with packages and scripts/);
      // Beside a non-packer file with no .pkr.hcl neighbours: honest no.
      await dispatch('open file scratch.js');
      await dispatch('explain this packer template');
      assert.match(spoken.at(-1), /^No \.pkr\.hcl files found in src\./);
    } finally {
      delete FAKE_FILES['/workspace/image/aws.pkr.hcl'];
      delete FAKE_FILES['/workspace/image/variables.pkr.hcl'];
      delete FAKE_FILES['/workspace/image/prod.pkrvars.hcl'];
      delete FAKE_FILES['/workspace/image/packer.json'];
    }
  });


  await check('runtime version reader: discovery, disagreement, hindi, negation, neighbours', async () => {
    // Nearest .nvmrc (src/, beside scratch.js) wins over the root
    // one; package.json and the other version files are found by
    // walking up to the workspace root.
    FAKE_FILES['/workspace/src/.nvmrc'] = ['18.19.0'];
    FAKE_FILES['/workspace/.nvmrc'] = ['16.0.0'];
    FAKE_FILES['/workspace/.python-version'] = ['3.11.4'];
    FAKE_FILES['/workspace/.ruby-version'] = ['ruby-3.2.2'];
    FAKE_FILES['/workspace/.tool-versions'] = [
      '# asdf pins',
      'python 3.11.4 3.10.12',
      'golang 1.22.0',
    ];
    FAKE_FILES['/workspace/package.json'] = [
      JSON.stringify({
        name: 'demo',
        engines: { node: '>=20 <21' },
        volta: { node: '20.11.0' },
        packageManager: 'pnpm@9.1.0',
      }),
    ];
    try {
      await dispatch('open file scratch.js');
      await dispatch('what node version does this project need');
      assert.match(spoken.at(-1), /^This project asks for node, as written:/);
      assert.match(spoken.at(-1), /node 18\.19\.0 \(in src\/\.nvmrc\)/);
      assert.doesNotMatch(spoken.at(-1), /16\.0\.0/);
      assert.match(spoken.at(-1), /node >=20 <21 \(engines\.node in package\.json\)/);
      assert.match(spoken.at(-1), /node 20\.11\.0 \(volta\.node in package\.json\)/);
      assert.match(spoken.at(-1), /package manager pnpm 9\.1\.0/);
      // Disagreement named, neither silently picked.
      assert.match(spoken.at(-1), /The sources disagree:/);
      assert.match(spoken.at(-1), /neither was silently picked/);
      assert.match(spoken.at(-1), /what is installed on this machine was not checked/);
      assert.match(spoken.at(-1), /nothing was installed or switched/);
      // All runtimes, each with its source file.
      await dispatch('what runtime versions does this project need');
      assert.match(spoken.at(-1), /python 3\.11\.4 \(in \.python-version\)/);
      assert.match(spoken.at(-1), /ruby ruby-3\.2\.2 \(in \.ruby-version\)/);
      assert.match(spoken.at(-1), /golang 1\.22\.0 \(in \.tool-versions\)/);
      assert.match(spoken.at(-1), /also lists 3\.10\.12/);
      // Pinned python is the version-files question.
      await dispatch('what python version is pinned');
      assert.match(spoken.at(-1), /^The pinned Python version, as written:/);
      assert.match(spoken.at(-1), /pyproject\.toml is not read here/);
      // Hindi ask, Devanagari answer with the disagreement.
      await dispatch('node ka kaunsa version chahiye');
      assert.match(spoken.at(-1), /इस project को node चाहिए/);
      assert.match(spoken.at(-1), /sources आपस में सहमत नहीं हैं/);
      await dispatch('इस project को node का कौन सा version चाहिए');
      assert.match(spoken.at(-1), /इस project को node चाहिए/);
      await dispatch('runtime versions batao');
      assert.match(spoken.at(-1), /ये runtime versions चाहिए/);
      // Negations read nothing.
      await dispatch('do not tell me what node version does this project need');
      assert.doesNotMatch(spoken.at(-1), /This project asks for node/);
      await dispatch('runtime versions mat batao');
      assert.doesNotMatch(spoken.at(-1), /runtime versions चाहिए/);
      // Neighbours keep their intents.
      await dispatch('what python version does this need');
      assert.doesNotMatch(spoken.at(-1), /^The pinned Python version/);
      await dispatch('explain this pyproject');
      assert.doesNotMatch(spoken.at(-1), /runtime versions/);
      await dispatch('list runtime dependencies');
      assert.doesNotMatch(spoken.at(-1), /This project asks for/);
      await dispatch('what version is this package');
      assert.doesNotMatch(spoken.at(-1), /This project asks for node/);
      await dispatch('explain this version range');
      assert.doesNotMatch(spoken.at(-1), /This project asks for node/);
      await dispatch('help with nvmrc');
      assert.match(spoken.at(-1), /Help with packages and scripts/);
      await dispatch('help with runtime');
      assert.match(spoken.at(-1), /Help with packages and scripts/);
    } finally {
      delete FAKE_FILES['/workspace/src/.nvmrc'];
      delete FAKE_FILES['/workspace/.nvmrc'];
      delete FAKE_FILES['/workspace/.python-version'];
      delete FAKE_FILES['/workspace/.ruby-version'];
      delete FAKE_FILES['/workspace/.tool-versions'];
      FAKE_FILES['/workspace/package.json'] = ['{ "name": "demo" }'];
    }
  });
  await check('kubernetes reader: folder discovery, single file, containers, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/k8s/deployment.yaml'] = [
      'apiVersion: apps/v1',
      'kind: Deployment',
      'metadata: {name: web, namespace: prod}',
      'spec:',
      '  replicas: 3',
      '  template:',
      '    spec:',
      '      containers:',
      '        - name: web',
      '          image: nginx:1.25',
      '          ports: [{containerPort: 80, name: http}]',
      '          env:',
      '            - name: MODE',
      '              value: env-secret-value',
      '          envFrom:',
      '            - secretRef: {name: db-creds}',
      '          resources: {requests: {cpu: 250m, memory: 128Mi}}',
      '---',
      'apiVersion: v1',
      'kind: Secret',
      'metadata: {name: db-creds, namespace: prod}',
      'data: {password: cGFzc3dvcmQtc2VjcmV0}',
    ];
    FAKE_FILES['/workspace/k8s/service.yaml'] = [
      'apiVersion: v1',
      'kind: Service',
      'metadata: {name: web, namespace: prod}',
      'spec: {type: LoadBalancer, selector: {app: web}, ports: [{port: 80, targetPort: 8080}]}',
    ];
    FAKE_FILES['/workspace/k8s/ci.yaml'] = ['name: ci', 'on: [push]'];
    FAKE_FILES['/workspace/k8s/notes.md'] = ['# deploy notes'];
    try {
      // Beside a non-manifest file, the folder's YAML is read together.
      await dispatch('open file notes.md');
      assert.equal(currentEditor.document.fileName, '/workspace/k8s/notes.md');
      await dispatch('explain this kubernetes manifest');
      assert.match(spoken.at(-1), /^Kubernetes manifests in k8s: 3 YAML files read/);
      assert.match(spoken.at(-1), /Deployment web in namespace prod: 3 replicas; containers: web \(image nginx:1\.25, ports 80 \(http\)\)\./);
      assert.match(spoken.at(-1), /Secret db-creds in namespace prod: type Opaque by default; 1 key \(password\); values are never read out\./);
      assert.match(spoken.at(-1), /Service web in namespace prod: type LoadBalancer; ports 80 to 8080; selector app=web\./);
      assert.match(spoken.at(-1), /1 document is not a Kubernetes manifest/);
      assert.match(spoken.at(-1), /kubectl was not run and no cluster was contacted/);
      assert.doesNotMatch(spoken.at(-1), /env-secret-value|cGFzc3dvcmQtc2VjcmV0/);
      await dispatch('what containers does this run');
      assert.match(spoken.at(-1), /^The manifests in k8s run 1 container\./);
      assert.match(spoken.at(-1), /requests cpu 250m, memory 128Mi; env names: MODE \(values are not read out\); env from Secret db-creds/);
      assert.doesNotMatch(spoken.at(-1), /env-secret-value/);
      await dispatch('list kubernetes resources');
      assert.match(spoken.at(-1), /^3 Kubernetes resources in k8s: Deployment web in namespace prod, Secret db-creds in namespace prod, Service web in namespace prod\./);
      // The open file is itself a manifest: only it is read.
      await dispatch('open file deployment.yaml');
      assert.equal(currentEditor.document.fileName, '/workspace/k8s/deployment.yaml');
      await dispatch('explain this kubernetes manifest');
      assert.match(spoken.at(-1), /^The open file deployment\.yaml is a Kubernetes manifest with 2 resources\. Only the open file was read\./);
      assert.doesNotMatch(spoken.at(-1), /Service web/);
      // Hindi ask, Devanagari answer.
      await dispatch('kubernetes manifest samjhao');
      assert.match(spoken.at(-1), /एक Kubernetes manifest है/);
      assert.match(spoken.at(-1), /kubectl नहीं चलाया गया/);
      await dispatch('यह manifest समझाओ');
      assert.match(spoken.at(-1), /एक Kubernetes manifest है/);
      await dispatch('kaun se containers chalte hain');
      assert.match(spoken.at(-1), /containers चलाते हैं/);
      // Negations read nothing; neighbours keep their intents.
      await dispatch('do not explain this kubernetes manifest');
      assert.doesNotMatch(spoken.at(-1), /Kubernetes manifest with/);
      await dispatch('manifest mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /एक Kubernetes manifest है/);
      await dispatch('explain this dockerfile');
      assert.doesNotMatch(spoken.at(-1), /Kubernetes manifest with/);
      await dispatch('explain this terraform');
      assert.doesNotMatch(spoken.at(-1), /Kubernetes manifest with/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /Kubernetes manifest with/);
      await dispatch('what keys are here');
      assert.doesNotMatch(spoken.at(-1), /Kubernetes manifest with/);
      await dispatch('help with kubernetes');
      assert.match(spoken.at(-1), /Help with packages and scripts/);
      // Beside a file with no YAML neighbours: honest no.
      await dispatch('open file scratch.js');
      await dispatch('explain this kubernetes manifest');
      assert.match(spoken.at(-1), /^No \.yaml or \.yml files found in src\./);
    } finally {
      delete FAKE_FILES['/workspace/k8s/deployment.yaml'];
      delete FAKE_FILES['/workspace/k8s/service.yaml'];
      delete FAKE_FILES['/workspace/k8s/ci.yaml'];
      delete FAKE_FILES['/workspace/k8s/notes.md'];
    }
  });
  await check('helm reader: walk-up discovery, values, templates, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/charts/web/Chart.yaml'] = [
      'apiVersion: v2',
      'name: web',
      'description: A web chart for things',
      'type: application',
      'version: 0.2.0',
      'appVersion: "1.16.0"',
      'kubeVersion: ">=1.19"',
      'maintainers:',
      '  - name: Jane Doe',
      'dependencies:',
      '  - name: redis',
      '    version: 17.x.x',
      '    repository: https://user:s3cr3t-pass@charts.example.com/bitnami',
      '    condition: redis.enabled',
    ];
    FAKE_FILES['/workspace/charts/web/values.yaml'] = [
      'replicaCount: 3',
      'image:',
      '  repository: nginx',
      '  tag: "1.25"',
      'service:',
      '  type: LoadBalancer',
      'password: hunter2-secret',
    ];
    FAKE_FILES['/workspace/charts/web/Chart.lock'] = [
      'dependencies:',
      '- name: redis',
      '  repository: https://charts.example.com',
      '  version: 17.3.7',
      'digest: sha256:abc',
    ];
    FAKE_FILES['/workspace/charts/web/templates/deployment.yaml'] = [
      'apiVersion: apps/v1',
      'kind: Deployment',
      'metadata:',
      '  name: web',
    ];
    FAKE_FILES['/workspace/charts/web/templates/_helpers.tpl'] = [
      '{{- define "web.name" -}}web{{- end }}',
    ];
    FAKE_FILES['/workspace/charts/web/templates/NOTES.txt'] = ['thanks'];
    FAKE_FILES['/workspace/charts/web/templates/tests/test-connection.yaml'] = [
      'apiVersion: v1',
      'kind: Pod',
    ];
    try {
      // Open a template: discovery walks up to the chart folder.
      await dispatch('open file deployment.yaml');
      assert.equal(
        currentEditor.document.fileName,
        '/workspace/charts/web/templates/deployment.yaml',
      );
      await dispatch('explain this helm chart');
      assert.match(spoken.at(-1), /^Helm chart web in charts\/web: version 0\.2\.0, app version 1\.16\.0, type application\./);
      assert.match(spoken.at(-1), /redis version 17\.x\.x from charts\.example\.com \(condition redis\.enabled\)/);
      assert.match(spoken.at(-1), /Chart\.lock pins 1 dependency: redis 17\.3\.7\./);
      assert.match(spoken.at(-1), /helm was not run, templates were not rendered/);
      assert.doesNotMatch(spoken.at(-1), /s3cr3t-pass/);
      await dispatch('what values does this chart take');
      assert.match(spoken.at(-1), /^Chart web takes 4 top-level values keys:/);
      assert.match(spoken.at(-1), /password \(string, value hidden\)/);
      assert.match(spoken.at(-1), /Image repository nginx, tag 1\.25; replica count 3; service type LoadBalancer\./);
      assert.doesNotMatch(spoken.at(-1), /hunter2-secret/);
      await dispatch('what templates does this chart have');
      assert.match(spoken.at(-1), /^Chart web has 4 templates: deployment\.yaml \(Deployment\), tests\/test-connection\.yaml \(test template, Pod\), _helpers\.tpl \(helpers\), NOTES\.txt \(notes\)\./);
      assert.match(spoken.at(-1), /Go template expressions were not evaluated\./);
      // The open file is values.yaml itself: same chart.
      await dispatch('open file values.yaml');
      assert.equal(
        currentEditor.document.fileName,
        '/workspace/charts/web/values.yaml',
      );
      await dispatch('explain this helm chart');
      assert.match(spoken.at(-1), /^Helm chart web in charts\/web:/);
      // Hindi ask, Devanagari answer.
      await dispatch('helm chart samjhao');
      assert.match(spoken.at(-1), /में Helm chart web:/);
      assert.match(spoken.at(-1), /helm नहीं चलाया गया/);
      await dispatch('यह chart समझाओ');
      assert.match(spoken.at(-1), /में Helm chart web:/);
      await dispatch('chart ki values batao');
      assert.match(spoken.at(-1), /top-level values keys लेता है/);
      assert.doesNotMatch(spoken.at(-1), /hunter2-secret/);
      // Negations read nothing; neighbours keep their intents.
      await dispatch('do not explain this helm chart');
      assert.doesNotMatch(spoken.at(-1), /Helm chart web in/);
      await dispatch('chart mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /में Helm chart web:/);
      await dispatch('open file deployment.yaml');
      await dispatch('explain this manifest');
      assert.match(spoken.at(-1), /Kubernetes manifest/);
      assert.doesNotMatch(spoken.at(-1), /Helm chart web in/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /Helm chart web in/);
      await dispatch('what keys are here');
      assert.doesNotMatch(spoken.at(-1), /Helm chart web in/);
      await dispatch('help with helm');
      assert.match(spoken.at(-1), /Help with packages and scripts/);
      // Outside any chart: honest no.
      await dispatch('open file scratch.js');
      await dispatch('explain this helm chart');
      assert.match(spoken.at(-1), /^No Chart\.yaml found beside the open file/);
    } finally {
      delete FAKE_FILES['/workspace/charts/web/Chart.yaml'];
      delete FAKE_FILES['/workspace/charts/web/values.yaml'];
      delete FAKE_FILES['/workspace/charts/web/Chart.lock'];
      delete FAKE_FILES['/workspace/charts/web/templates/deployment.yaml'];
      delete FAKE_FILES['/workspace/charts/web/templates/_helpers.tpl'];
      delete FAKE_FILES['/workspace/charts/web/templates/NOTES.txt'];
      delete FAKE_FILES['/workspace/charts/web/templates/tests/test-connection.yaml'];
    }
  });

  await check('kustomize reader: walk-up discovery, images, patches, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/overlays/prod/kustomization.yaml'] = [
      'apiVersion: kustomize.config.k8s.io/v1beta1',
      'kind: Kustomization',
      'namespace: prod',
      'namePrefix: prod-',
      'resources:',
      '  - ../../base',
      '  - https://user:remote-pass@github.com/org/base?ref=v1.0.0',
      'images:',
      '  - name: nginx',
      '    newName: registry.example.com/nginx',
      '    newTag: "1.25"',
      'patches:',
      '  - patch: |-',
      '      apiVersion: apps/v1',
      '      kind: Deployment',
      '      metadata:',
      '        name: web',
      '      spec:',
      '        replicas: 5',
      '    target:',
      '      kind: Deployment',
      '      name: web',
      '  - path: patch-svc.yaml',
      '    target:',
      '      kind: Service',
      '      name: api',
      'secretGenerator:',
      '  - name: app-secret',
      '    literals:',
      '      - password=e2e-kustomize-secret',
      '    envs:',
      '      - secret.env',
    ];
    FAKE_FILES['/workspace/overlays/prod/patch-svc.yaml'] = [
      'apiVersion: v1',
      'kind: Service',
      'metadata:',
      '  name: api',
    ];
    FAKE_FILES['/workspace/overlays/prod/nested/overlay-notes.txt'] = [
      'notes',
    ];
    try {
      // Open a nested file: discovery walks up to the overlay.
      await dispatch('open file overlay-notes.txt');
      assert.equal(
        currentEditor.document.fileName,
        '/workspace/overlays/prod/nested/overlay-notes.txt',
      );
      await dispatch('explain this kustomization');
      assert.match(spoken.at(-1), /^Kustomization at overlays\/prod\/kustomization\.yaml: namespace prod, name prefix prod-\./);
      assert.match(spoken.at(-1), /2 resources \(1 local, 1 remote\): \.\.\/\.\.\/base \(local\), remote from github\.com \(never fetched\)\./);
      assert.match(spoken.at(-1), /1 image override: nginx becomes registry\.example\.com\/nginx, tag 1\.25\./);
      assert.match(spoken.at(-1), /It generates 1 Secret: app-secret \(env file secret\.env; 1 literal, values not read\)\./);
      assert.match(spoken.at(-1), /kustomize and kubectl were not run, nothing was rendered — the rendered output is not produced here/);
      assert.doesNotMatch(spoken.at(-1), /e2e-kustomize-secret|remote-pass/);
      await dispatch('what images does this kustomization override');
      assert.match(spoken.at(-1), /overrides 1 image: nginx becomes registry\.example\.com\/nginx, tag 1\.25\./);
      await dispatch('what patches does this kustomization apply');
      assert.match(spoken.at(-1), /applies 2 patches: inline patch targeting Deployment web, patch file patch-svc\.yaml targeting Service api\./);
      assert.match(spoken.at(-1), /Patch content is never read out/);
      // The open kustomization file itself is read too.
      await dispatch('open file kustomization.yaml');
      assert.equal(
        currentEditor.document.fileName,
        '/workspace/overlays/prod/kustomization.yaml',
      );
      await dispatch('explain this kustomization');
      assert.match(spoken.at(-1), /^Kustomization at overlays\/prod\/kustomization\.yaml:/);
      // Hindi ask, Devanagari answer.
      await dispatch('kustomization samjhao');
      assert.match(spoken.at(-1), /में kustomization: namespace prod/);
      assert.match(spoken.at(-1), /kustomize या kubectl नहीं चलाया गया/);
      assert.doesNotMatch(spoken.at(-1), /e2e-kustomize-secret/);
      await dispatch('यह kustomize समझाओ');
      assert.match(spoken.at(-1), /में kustomization: namespace prod/);
      await dispatch('kustomize ke patches batao');
      assert.match(spoken.at(-1), /2 patches लगाती है:/);
      // Negations read nothing; neighbours keep their intents.
      await dispatch('do not explain this kustomization');
      assert.doesNotMatch(spoken.at(-1), /Kustomization at overlays/);
      await dispatch('kustomization mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /में kustomization:/);
      await dispatch('open file patch-svc.yaml');
      await dispatch('explain this manifest');
      assert.match(spoken.at(-1), /Kubernetes manifest/);
      assert.doesNotMatch(spoken.at(-1), /Kustomization at overlays/);
      await dispatch('explain this helm chart');
      assert.doesNotMatch(spoken.at(-1), /Kustomization at overlays/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /Kustomization at overlays/);
      await dispatch('what keys are here');
      assert.doesNotMatch(spoken.at(-1), /Kustomization at overlays/);
      await dispatch('help with kustomize');
      assert.match(spoken.at(-1), /Help with packages and scripts/);
      // Outside any overlay: honest no.
      await dispatch('open file scratch.js');
      await dispatch('explain this kustomization');
      assert.match(spoken.at(-1), /^No kustomization\.yaml, kustomization\.yml or Kustomization file found beside the open file/);
    } finally {
      delete FAKE_FILES['/workspace/overlays/prod/kustomization.yaml'];
      delete FAKE_FILES['/workspace/overlays/prod/patch-svc.yaml'];
      delete FAKE_FILES['/workspace/overlays/prod/nested/overlay-notes.txt'];
    }
  });

  await check('skaffold reader: walk-up discovery, artifacts, profiles, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/skaffold-app/skaffold.yaml'] = [
      'apiVersion: skaffold/v4beta11',
      'kind: Config',
      'metadata:',
      '  name: leeroy',
      'build:',
      '  artifacts:',
      '    - image: leeroy-web',
      '      context: leeroy-web',
      '      docker:',
      '        dockerfile: Dockerfile.web',
      '        buildArgs:',
      '          TOKEN: e2e-build-arg-secret',
      '    - image: leeroy-custom',
      '      custom:',
      '        buildCommand: ./build.sh --token e2e-cmd-secret',
      '  tagPolicy:',
      '    gitCommit: {}',
      'deploy:',
      '  kubectl:',
      '    manifests:',
      '      - k8s/*.yaml',
      'portForward:',
      '  - resourceType: service',
      '    resourceName: leeroy-app',
      '    port: 8080',
      '    localPort: 9000',
      'profiles:',
      '  - name: gcb',
      '    activation:',
      '      - env: CI=true',
      '      - env: DEPLOY_TOKEN=e2e-env-secret',
      '---',
      'apiVersion: skaffold/v4beta11',
      'kind: Config',
      'metadata:',
      '  name: second',
      'deploy:',
      '  helm:',
      '    releases:',
      '      - name: web',
      '        chartPath: charts/web',
    ];
    FAKE_FILES['/workspace/skaffold-app/nested/app-notes.txt'] = [
      'notes',
    ];
    try {
      // Open a nested file: discovery walks up to skaffold.yaml.
      await dispatch('open file app-notes.txt');
      assert.equal(
        currentEditor.document.fileName,
        '/workspace/skaffold-app/nested/app-notes.txt',
      );
      await dispatch('explain this skaffold config');
      assert.match(spoken.at(-1), /^skaffold-app\/skaffold\.yaml holds 2 skaffold configs\./);
      assert.match(spoken.at(-1), /apiVersion skaffold\/v4beta11, named leeroy\./);
      assert.match(spoken.at(-1), /leeroy-web \(docker build; context leeroy-web; dockerfile Dockerfile\.web; 1 build arg, values not read\)/);
      assert.match(spoken.at(-1), /leeroy-custom \(custom build starting with \.\/build\.sh \(full command not read\)\)/);
      assert.match(spoken.at(-1), /Tag policy: gitCommit\./);
      assert.match(spoken.at(-1), /kubectl applies 1 manifest: k8s\/\*\.yaml\./);
      assert.match(spoken.at(-1), /1 port-forward entry: service leeroy-app, port 8080 to local port 9000\./);
      assert.match(spoken.at(-1), /helm installs 1 release: web \(chart charts\/web\)\./);
      assert.match(spoken.at(-1), /skaffold was not run, nothing was built or deployed, and no cluster was contacted/);
      assert.doesNotMatch(spoken.at(-1), /e2e-build-arg-secret|e2e-cmd-secret|e2e-env-secret/);
      await dispatch('what artifacts does skaffold build');
      assert.match(spoken.at(-1), /builds 2 artifacts: leeroy-web \(docker build/);
      assert.match(spoken.at(-1), /custom build command is summarized as its first program only/);
      await dispatch('what profiles does this skaffold config have');
      assert.match(spoken.at(-1), /has 1 profile: gcb, when env CI=true, env DEPLOY_TOKEN is set \(value hidden\)\./);
      assert.doesNotMatch(spoken.at(-1), /e2e-env-secret/);
      // The open skaffold file itself is read too.
      await dispatch('open file skaffold.yaml');
      assert.equal(
        currentEditor.document.fileName,
        '/workspace/skaffold-app/skaffold.yaml',
      );
      await dispatch('explain this skaffold config');
      assert.match(spoken.at(-1), /^skaffold-app\/skaffold\.yaml holds 2 skaffold configs\./);
      // Hindi ask, Devanagari answer.
      await dispatch('skaffold config samjhao');
      assert.match(spoken.at(-1), /में 2 skaffold configs हैं।/);
      assert.match(spoken.at(-1), /skaffold नहीं चलाया गया/);
      assert.doesNotMatch(spoken.at(-1), /e2e-env-secret/);
      await dispatch('यह skaffold समझाओ');
      assert.match(spoken.at(-1), /में 2 skaffold configs हैं।/);
      await dispatch('skaffold artifacts batao');
      assert.match(spoken.at(-1), /2 artifacts build करता है:/);
      // Negations read nothing; neighbours keep their intents.
      await dispatch('do not explain this skaffold config');
      assert.doesNotMatch(spoken.at(-1), /holds 2 skaffold configs/);
      await dispatch('skaffold config mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /में 2 skaffold configs/);
      await dispatch('explain this manifest');
      assert.doesNotMatch(spoken.at(-1), /holds 2 skaffold configs/);
      await dispatch('explain this helm chart');
      assert.doesNotMatch(spoken.at(-1), /holds 2 skaffold configs/);
      await dispatch('explain this kustomization');
      assert.doesNotMatch(spoken.at(-1), /holds 2 skaffold configs/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /holds 2 skaffold configs/);
      await dispatch('what keys are here');
      assert.doesNotMatch(spoken.at(-1), /holds 2 skaffold configs/);
      await dispatch('help with skaffold');
      assert.match(spoken.at(-1), /Help with packages and scripts/);
      // Outside any skaffold project: honest no.
      await dispatch('open file scratch.js');
      await dispatch('explain this skaffold config');
      assert.match(spoken.at(-1), /^No skaffold\.yaml or skaffold\.yml file found beside the open file/);
    } finally {
      delete FAKE_FILES['/workspace/skaffold-app/skaffold.yaml'];
      delete FAKE_FILES['/workspace/skaffold-app/nested/app-notes.txt'];
    }
  });
  await check('tiltfile reader: walk-up discovery, images, local resources, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/tiltapp/Tiltfile'] = [
      "load('ext://restart_process', 'docker_build_with_restart')",
      "allow_k8s_contexts('kind-kind')",
      "docker_build('example/web', './web', live_update=[sync('./web/src', '/app/src'), run('npm install --token e2e-run-secret')])",
      "k8s_yaml(['k8s/web.yaml'])",
      "k8s_yaml(helm('./charts/worker', name='worker', namespace='dev'))",
      "k8s_resource('web', port_forwards=[8080, port_forward(7000, 70, name='metrics')])",
      "local_resource('db', serve_cmd='DB_PASSWORD=e2e-db-secret pg_ctl start', deps=['db/schema.sql'], env={'SESSION_TOKEN': 'e2e-env-secret'})",
      "local_resource('lint', cmd='npm run lint', resource_deps=['db'])",
    ];
    FAKE_FILES['/workspace/tiltapp/web/tilt-notes.txt'] = ['notes'];
    try {
      // Open a nested file: discovery walks up to the Tiltfile.
      await dispatch('open file tilt-notes.txt');
      assert.equal(
        currentEditor.document.fileName,
        '/workspace/tiltapp/web/tilt-notes.txt',
      );
      await dispatch('explain this tiltfile');
      assert.match(spoken.at(-1), /^This is Tiltfile\. I did not run tilt; this is read-only and offline, and no cluster was contacted\./);
      assert.match(spoken.at(-1), /1 image is built: example\/web \(context \.\/web, 2 live_update steps\)\./);
      assert.match(spoken.at(-1), /Kubernetes YAML comes from: k8s\/web\.yaml\./);
      assert.match(spoken.at(-1), /1 helm chart \(not rendered here\): \.\/charts\/worker \(name worker, namespace dev\)\./);
      assert.match(spoken.at(-1), /1 k8s resource: web \(port forwards: 8080, 7000 to 70 \(metrics\)\)\./);
      assert.match(spoken.at(-1), /2 local resources: db \(serve_cmd starts with pg_ctl\), lint \(cmd starts with npm\)\./);
      assert.match(spoken.at(-1), /allow_k8s_contexts allows these contexts: kind-kind\./);
      assert.match(spoken.at(-1), /Extensions loaded: ext:\/\/restart_process/);
      assert.doesNotMatch(spoken.at(-1), /e2e-run-secret|e2e-db-secret|e2e-env-secret/);
      await dispatch('what images does tilt build');
      assert.match(spoken.at(-1), /^Tilt builds 1 image: example\/web/);
      assert.match(spoken.at(-1), /\[live_update: sync, run\]/);
      await dispatch('what local resources does this tiltfile define');
      assert.match(spoken.at(-1), /^This tiltfile defines 2 local resources:/);
      assert.match(spoken.at(-1), /db \(serve_cmd starts with pg_ctl; deps: db\/schema\.sql\)/);
      assert.doesNotMatch(spoken.at(-1), /e2e-db-secret|e2e-env-secret/);
      // The open Tiltfile itself is read too.
      await dispatch('open file Tiltfile');
      assert.equal(
        currentEditor.document.fileName,
        '/workspace/tiltapp/Tiltfile',
      );
      await dispatch('explain this tiltfile');
      assert.match(spoken.at(-1), /^This is Tiltfile\./);
      // Hindi ask, Devanagari answer.
      await dispatch('tiltfile samjhao');
      assert.match(spoken.at(-1), /मैंने tilt नहीं चलाया/);
      assert.doesNotMatch(spoken.at(-1), /e2e-db-secret/);
      await dispatch('यह tiltfile समझाओ');
      assert.match(spoken.at(-1), /मैंने tilt नहीं चलाया/);
      await dispatch('tilt images batao');
      assert.match(spoken.at(-1), /tilt 1 images बनाता है:/);
      // Negations read nothing; neighbours keep their intents.
      await dispatch('do not explain this tiltfile');
      assert.doesNotMatch(spoken.at(-1), /^This is Tiltfile\./);
      await dispatch('tiltfile mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /मैंने tilt नहीं चलाया/);
      await dispatch('explain this bazel build');
      assert.doesNotMatch(spoken.at(-1), /^This is Tiltfile\./);
      await dispatch('explain this manifest');
      assert.doesNotMatch(spoken.at(-1), /^This is Tiltfile\./);
      await dispatch('explain this helm chart');
      assert.doesNotMatch(spoken.at(-1), /^This is Tiltfile\./);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /^This is Tiltfile\./);
      await dispatch('help with tiltfile');
      assert.match(spoken.at(-1), /Help with packages and scripts/);
      // Outside any Tiltfile: honest no.
      await dispatch('open file scratch.js');
      await dispatch('explain this tiltfile');
      assert.match(spoken.at(-1), /not a Tiltfile, and I found no Tiltfile beside it/);
    } finally {
      delete FAKE_FILES['/workspace/tiltapp/Tiltfile'];
      delete FAKE_FILES['/workspace/tiltapp/web/tilt-notes.txt'];
    }
  });
  await check('dagger module reader: walk-up discovery, functions, dependencies, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/ci/dagger.json'] = [
      '{',
      '  "name": "ci-tools",',
      '  "sdk": { "source": "python" },',
      '  "engineVersion": "v0.18.0",',
      '  "source": "src",',
      '  "dependencies": [',
      '    { "name": "wolfi", "source": "github.com/dagger/dagger/modules/wolfi@v0.18.0" },',
      '    { "name": "private-lib", "source": "https://user:e2e-dep-pass@git.example.com/org/lib.git" },',
      '    { "name": "local-lib", "source": "../local-lib" }',
      '  ]',
      '}',
    ];
    FAKE_FILES['/workspace/ci/src/ci_tools/main.py'] = [
      'import dagger',
      'from dagger import function, object_type',
      '',
      '@object_type',
      'class CiTools:',
      '    @function',
      '    async def build(self) -> str:',
      '        return "built with e2e-py-secret"',
      '',
      '    @function',
      '    def test(self) -> str:',
      '        return "ok"',
      '',
      '    def helper(self) -> str:',
      '        return "not a dagger function"',
    ];
    FAKE_FILES['/workspace/ci/src/ci_tools/release.py'] = [
      'from dagger import function',
      '',
      '@function',
      'def publish() -> str:',
      '    return "published"',
    ];
    FAKE_FILES['/workspace/ci/nested/ci-notes.txt'] = ['notes'];
    try {
      // Open a nested file: discovery walks up to the module,
      // and the source folder is scanned statically.
      await dispatch('open file ci-notes.txt');
      assert.equal(
        currentEditor.document.fileName,
        '/workspace/ci/nested/ci-notes.txt',
      );
      await dispatch('explain this dagger module');
      assert.match(spoken.at(-1), /^Dagger module ci-tools at ci\/dagger\.json: python SDK, engine version v0\.18\.0, source folder src\./);
      assert.match(spoken.at(-1), /3 dependencies: wolfi \(remote from github\.com, never fetched\), private-lib \(remote from git\.example\.com, never fetched\), local-lib \(local \.\.\/local-lib\)\./);
      assert.match(spoken.at(-1), /3 functions found by scanning the source folder statically — the code was not run: build in ci_tools\/main\.py, test in ci_tools\/main\.py, publish in ci_tools\/release\.py\./);
      assert.match(spoken.at(-1), /Read-only: dagger was not run, no engine was started, and no dependency was fetched\./);
      assert.doesNotMatch(spoken.at(-1), /e2e-dep-pass|e2e-py-secret|helper/);
      await dispatch('list dagger functions');
      assert.match(spoken.at(-1), /^3 dagger functions in ci-tools, grouped by file — found by scanning statically, the code was not run: ci_tools\/main\.py: build, test; ci_tools\/release\.py: publish\./);
      await dispatch('what dependencies does this dagger module use');
      assert.match(spoken.at(-1), /^ci-tools uses 3 dependencies: wolfi \(remote from github\.com, path dagger\/dagger\/modules\/wolfi, never fetched\)/);
      assert.doesNotMatch(spoken.at(-1), /e2e-dep-pass/);
      // The open dagger.json itself is read too.
      await dispatch('open file dagger.json');
      assert.equal(
        currentEditor.document.fileName,
        '/workspace/ci/dagger.json',
      );
      await dispatch('explain this dagger module');
      assert.match(spoken.at(-1), /^Dagger module ci-tools at ci\/dagger\.json:/);
      // Hindi ask, Devanagari answer.
      await dispatch('dagger module samjhao');
      assert.match(spoken.at(-1), /में dagger module ci-tools/);
      assert.match(spoken.at(-1), /dagger नहीं चलाया गया, कोई engine शुरू नहीं किया गया/);
      assert.doesNotMatch(spoken.at(-1), /e2e-dep-pass|e2e-py-secret/);
      await dispatch('यह dagger समझाओ');
      assert.match(spoken.at(-1), /में dagger module ci-tools/);
      await dispatch('dagger functions batao');
      assert.match(spoken.at(-1), /ci-tools में 3 dagger functions, file के हिसाब से/);
      // Negations read nothing; neighbours keep their intents.
      await dispatch('do not explain this dagger module');
      assert.doesNotMatch(spoken.at(-1), /Dagger module ci-tools/);
      await dispatch('dagger module mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /में dagger module ci-tools/);
      await dispatch('explain this dockerfile');
      assert.doesNotMatch(spoken.at(-1), /Dagger module ci-tools/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /Dagger module ci-tools/);
      await dispatch('what keys are here');
      assert.doesNotMatch(spoken.at(-1), /Dagger module ci-tools/);
      await dispatch('help with dagger');
      assert.match(spoken.at(-1), /Help with packages and scripts/);
      // Outside any module: honest no.
      await dispatch('open file scratch.js');
      await dispatch('explain this dagger module');
      assert.match(spoken.at(-1), /^No dagger\.json found beside the open file/);
    } finally {
      delete FAKE_FILES['/workspace/ci/dagger.json'];
      delete FAKE_FILES['/workspace/ci/src/ci_tools/main.py'];
      delete FAKE_FILES['/workspace/ci/src/ci_tools/release.py'];
      delete FAKE_FILES['/workspace/ci/nested/ci-notes.txt'];
    }
  });

  await check('listening-budget summariser: budget, continuation, time, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/src/listen-auth.ts'] = [
      '// Handles sign in, sessions and password resets for users.',
      "import { db } from './db';",
      "import { mailer } from './mailer';",
      "import { hash } from './hash';",
      "import { tokens } from './tokens';",
      "import { audit } from './audit';",
      'export class AuthService {}',
      'export function login() {}',
      'export function logout() {}',
      'export function refreshSession() {}',
      'export function resetPassword() {}',
      'export function verifyEmail() {}',
      'export function lockAccount() {}',
      'export function unlockAccount() {}',
      'export function currentUser() {}',
      'export function requireRole() {}',
      'function helperOne() {}',
      'function helperTwo() {}',
      'const password = "e2e-listen-secret";',
      '// TODO add rate limiting',
      '// FIXME session expiry is wrong',
      'function risky() { try { eval(input); } catch { throw new Error(); } }',
      "describe('auth', () => { it('logs in', () => {}); });",
    ];
    try {
      // No summary yet: continuing says so honestly.
      await dispatch('continue the summary');
      assert.match(spoken.at(-1), /^No summary is in progress\./);
      await dispatch('open file listen-auth.ts');
      assert.equal(
        currentEditor.document.fileName,
        '/workspace/src/listen-auth.ts',
      );
      await dispatch('summarise this file in 30 seconds');
      assert.match(
        spoken.at(-1),
        /^30-second summary of listen-auth\.ts, assuming 150 words per minute\./,
      );
      assert.ok(
        spoken.at(-1).trim().split(/\s+/).length <= 75,
        'first chunk fits the 30-second word budget',
      );
      assert.match(spoken.at(-1), /Say continue the summary for more\.$/);
      assert.doesNotMatch(spoken.at(-1), /e2e-listen-secret/);
      await dispatch('continue the summary');
      assert.match(spoken.at(-1), /^Continuing the summary of listen-auth\.ts\./);
      assert.match(spoken.at(-1), /Open markers: 1 TODO/);
      assert.ok(
        spoken.at(-1).trim().split(/\s+/).length <= 75,
        'continuation chunk fits the same budget',
      );
      assert.doesNotMatch(spoken.at(-1), /e2e-listen-secret/);
      await dispatch('continue the summary');
      assert.match(spoken.at(-1), /^That was everything/);
      await dispatch('how long will this file take to hear');
      assert.match(spoken.at(-1), /would take about .* to hear:/);
      assert.match(spoken.at(-1), /assuming 150 words per minute/);
      // Hindi ask, Devanagari answer, slower stated rate.
      await dispatch('30 second mein summary do');
      assert.match(spoken.at(-1), /120 शब्द प्रति मिनट मानकर/);
      assert.ok(
        spoken.at(-1).trim().split(/\s+/).length <= 60,
        'Hindi chunk fits the 30-second word budget',
      );
      assert.doesNotMatch(spoken.at(-1), /e2e-listen-secret/);
      // Negations summarise nothing; neighbours keep theirs.
      await dispatch('do not summarise this file in 30 seconds');
      assert.doesNotMatch(spoken.at(-1), /30-second summary of listen-auth/);
      await dispatch('summarize this file');
      assert.doesNotMatch(spoken.at(-1), /30-second summary of listen-auth/);
      await dispatch('project summary');
      assert.doesNotMatch(spoken.at(-1), /30-second summary of listen-auth/);
      await dispatch('help with listening budget');
      assert.match(spoken.at(-1), /Help with summary/);
    } finally {
      delete FAKE_FILES['/workspace/src/listen-auth.ts'];
    }
  });
  await check('workflow planner: capability-aware plan, list, missing check, hindi, negation, neighbours', async () => {
    // The fake workspace has a README but no .git and a
    // package.json with no test or build script, so the
    // plan must fall back and skip honestly.
    await dispatch('plan how to fix this error');
    assert.match(spoken.at(-1), /^Plan to debug an error: 7 steps, adjusted to this workspace\./);
    assert.match(spoken.at(-1), /Say: "list errors"/);
    assert.match(spoken.at(-1), /could not check from here whether AI key is available/);
    assert.match(spoken.at(-1), /I am only planning: no step was run, and nothing was committed, pushed or executed\./);
    await dispatch('make a plan to add a feature');
    assert.match(spoken.at(-1), /^Plan to add a feature safely:/);
    assert.match(spoken.at(-1), /skipped \(check for uncommitted work before you start\): there is no git repository here/);
    assert.match(spoken.at(-1), /Say: "run build" \(adjusted because there is no test script here\)/);
    assert.doesNotMatch(spoken.at(-1), /Say: "run tests"/);
    await dispatch('list workflows');
    assert.match(spoken.at(-1), /^I can plan 6 workflows: fix a failing test, understand a new codebase, add a feature safely, review before committing, debug an error, ship a release\./);
    await dispatch('what am i missing for this workflow');
    assert.match(spoken.at(-1), /^Capability check for this workspace\./);
    assert.match(spoken.at(-1), /Present: README\./);
    assert.match(spoken.at(-1), /Missing: git repository/);
    assert.match(spoken.at(-1), /Missing: test script/);
    assert.match(spoken.at(-1), /Unknown: I could not check from here whether AI key is available, and I never read or speak any key value\./);
    await dispatch('plan to cook dinner');
    assert.match(spoken.at(-1), /^I do not know how to plan "cook dinner", and I will not guess\./);
    // Hindi ask, Devanagari answer, step phrases verbatim.
    await dispatch('feature add karne ka plan banao');
    assert.match(spoken.at(-1), /का plan/);
    assert.match(spoken.at(-1), /कहिए: "workspace summary"/);
    assert.match(spoken.at(-1), /सिर्फ plan बना रहा हूँ/);
    // Negations plan nothing; neighbours keep their intents.
    await dispatch('do not plan how to fix this error');
    assert.doesNotMatch(spoken.at(-1), /^Plan to debug an error/);
    await dispatch('build me a login page');
    assert.doesNotMatch(spoken.at(-1), /^Plan to/);
    await dispatch('help with workflow planner');
    assert.match(spoken.at(-1), /Help with summary/);
  });

  await check('complexity reader: file, worst, list, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/src/complexity-monster.ts'] = [
      'export function small(a) { return a + 1; }',
      'function monster(a, b, c) {',
      '  let total = 0;',
      '  for (const x of a) {',
      '    if (x && b) {',
      '      while (total < 10) {',
      '        total += x > 2 ? 1 : 2;',
      '      }',
      '    } else if (x || c) {',
      '      total++;',
      '    }',
      '  }',
      '  switch (b) { case 1: total++; break; case 2: total += 2; break; default: break; }',
      '  try { risky(); } catch (e) { total = -1; }',
      "  const apiKey = check(a && b) ? 'e2e-complexity-secret' : 'x';",
      '  return total;',
      '}',
    ];
    try {
      await dispatch('open file complexity-monster.ts');
      await dispatch('how complex is this file');
      assert.match(spoken.at(-1), /^Complexity of complexity-monster\.ts: 2 functions, average score 6\./);
      assert.match(spoken.at(-1), /Worst is monster at line 2, score 11 \(complex\): 10 branches, nesting 3 deep, 3 parameters/);
      assert.match(spoken.at(-1), /heuristic estimate/);
      assert.doesNotMatch(spoken.at(-1), /e2e-complexity-secret/);
      await dispatch('what is the most complex function here');
      assert.match(spoken.at(-1), /^The most complex function in complexity-monster\.ts is monster at line 2, score 11/);
      await dispatch('list complex functions');
      assert.match(spoken.at(-1), /^1 complex function in complexity-monster\.ts \(score above 10\), worst first: monster at line 2, score 11 \(complex\)/);
      assert.doesNotMatch(spoken.at(-1), /small/);
      // Hindi ask, Devanagari answer.
      await dispatch('is file ki complexity batao');
      assert.match(spoken.at(-1), /complexity-monster\.ts की complexity: 2 functions/);
      assert.match(spoken.at(-1), /सबसे जटिल monster है/);
      assert.doesNotMatch(spoken.at(-1), /e2e-complexity-secret/);
      // Negations measure nothing; neighbours keep theirs.
      await dispatch('do not explain complexity of this file');
      assert.doesNotMatch(spoken.at(-1), /^Complexity of complexity-monster/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /^Complexity of complexity-monster/);
      await dispatch('help with complexity');
      assert.match(spoken.at(-1), /Help with reading code/);
    } finally {
      delete FAKE_FILES['/workspace/src/complexity-monster.ts'];
    }
  });

  await check('public API surface reader: surface, functions, default, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/src/api-surface.ts'] = [
      '/** @deprecated Use fetchUserV2. */',
      'export async function fetchUser(id, options) { return load(id, options); }',
      "export const API_KEY = 'e2e-api-secret';",
      'export class Store extends Base { }',
      "export { readFile } from 'node:fs';",
      'export default function main(argv) { }',
    ];
    try {
      await dispatch('open file api-surface.ts');
      await dispatch('what does this module export');
      assert.match(spoken.at(-1), /^Public API of api-surface\.ts: 5 exports\./);
      assert.match(spoken.at(-1), /Functions \(2\): async fetchUser\(id, options\) \(deprecated\); main\(argv\) \(the default export\)/);
      assert.match(spoken.at(-1), /Constants \(1\): API_KEY/);
      assert.match(spoken.at(-1), /Re-exports \(1\): readFile from node:fs/);
      assert.match(spoken.at(-1), /heuristic reading of the export statements, not a type checker/);
      assert.doesNotMatch(spoken.at(-1), /e2e-api-secret/);
      await dispatch('list exported functions');
      assert.match(spoken.at(-1), /^api-surface\.ts exports 2 functions:/);
      assert.doesNotMatch(spoken.at(-1), /e2e-api-secret/);
      await dispatch('what is the default export');
      assert.match(spoken.at(-1), /^The default export of api-surface\.ts is main\(argv\)/);
      // Hindi ask, Devanagari answer.
      await dispatch('is file ke exports batao');
      assert.match(spoken.at(-1), /api-surface\.ts का public API: कुल 5 exports/);
      assert.doesNotMatch(spoken.at(-1), /e2e-api-secret/);
      // Negations read nothing; neighbours keep theirs.
      await dispatch('do not list exported functions');
      assert.doesNotMatch(spoken.at(-1), /^api-surface\.ts exports/);
      await dispatch('list imports');
      assert.doesNotMatch(spoken.at(-1), /^Public API of api-surface/);
      await dispatch('help with exports');
      assert.match(spoken.at(-1), /Help with reading code/);
    } finally {
      delete FAKE_FILES['/workspace/src/api-surface.ts'];
    }
  });

  await check('test-gap finder: gaps, share, orphans, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/src/gapdemo.ts'] = ['export const gapDemo = 1;'];
    FAKE_FILES['/workspace/src/ghost.test.ts'] = ['// tests nothing by name'];
    FAKE_FILES['/workspace/node_modules/pkg/index.js'] = ['module.exports = {};'];
    FAKE_FILES['/workspace/src/secretKeys.ts'] = ["export const k = 'e2e-gap-secret';"];
    try {
      await dispatch('which files have no tests');
      assert.match(spoken.at(-1), /source files have no matching test file by name:/);
      assert.match(spoken.at(-1), /src\/gapdemo\.ts/);
      assert.doesNotMatch(spoken.at(-1), /src\/auth\.js/);
      assert.doesNotMatch(spoken.at(-1), /node_modules|secretKeys|e2e-gap-secret/);
      assert.match(spoken.at(-1), /name matching only/);
      assert.match(spoken.at(-1), /coverage was not measured/);
      await dispatch('how much of this project has tests');
      assert.match(spoken.at(-1), /have a matching test file by name, which is [0-9.]+ percent/);
      assert.match(spoken.at(-1), /By folder:/);
      await dispatch('are there orphan tests');
      assert.match(spoken.at(-1), /test files are orphans/);
      assert.match(spoken.at(-1), /src\/ghost\.test\.ts/);
      // Hindi ask, Devanagari answer.
      await dispatch('test gaps batao');
      assert.match(spoken.at(-1), /के नाम से मिलता कोई test file नहीं है/);
      assert.match(spoken.at(-1), /सिर्फ़ नाम मिलान है/);
      assert.doesNotMatch(spoken.at(-1), /e2e-gap-secret/);
      // Negations find nothing; neighbours keep theirs.
      await dispatch('do not find test gaps');
      assert.doesNotMatch(spoken.at(-1), /have no matching test file by name/);
      await dispatch('what is the test coverage');
      assert.doesNotMatch(spoken.at(-1), /have no matching test file by name/);
      await dispatch('help with test gaps');
      assert.match(spoken.at(-1), /Help with running and testing/);
    } finally {
      delete FAKE_FILES['/workspace/src/gapdemo.ts'];
      delete FAKE_FILES['/workspace/src/ghost.test.ts'];
      delete FAKE_FILES['/workspace/node_modules/pkg/index.js'];
      delete FAKE_FILES['/workspace/src/secretKeys.ts'];
    }
  });

  await check('lockfile health reader: explain, duplicates, scripts, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/package-lock.json'] = [JSON.stringify({
      name: 'demo',
      lockfileVersion: 3,
      packages: {
        '': { name: 'demo', dependencies: { lodash: '^4.0.0', tool: '^1.0.0' } },
        'node_modules/lodash': {
          version: '4.17.21',
          resolved: 'https://registry.npmjs.org/lodash/-/lodash-4.17.21.tgz',
          integrity: 'sha512-abc',
        },
        'node_modules/tool': {
          version: '1.2.0',
          resolved: 'https://user:e2e-lock-secret@npm.example.com/tool.tgz',
          hasInstallScript: true,
        },
        'node_modules/tool/node_modules/lodash': {
          version: '3.10.1',
          resolved: 'https://registry.npmjs.org/lodash/-/lodash-3.10.1.tgz',
        },
      },
    })];
    try {
      await dispatch('explain this lockfile');
      assert.match(spoken.at(-1), /^package-lock\.json \(npm lockfile, lockfileVersion 3\): 3 packages in total\. 2 direct and 1 transitive\./);
      assert.match(spoken.at(-1), /npm\.example\.com \(1\)/);
      assert.match(spoken.at(-1), /not a usual registry host/);
      assert.match(spoken.at(-1), /no vulnerability database was checked/);
      assert.doesNotMatch(spoken.at(-1), /e2e-lock-secret/);
      assert.doesNotMatch(spoken.at(-1), /https?:\/\//);
      await dispatch('what duplicate packages are there');
      assert.match(spoken.at(-1), /lodash \(3\.10\.1, 4\.17\.21\)/);
      await dispatch('which packages run install scripts');
      assert.match(spoken.at(-1), /1 package runs install scripts: tool\./);
      assert.doesNotMatch(spoken.at(-1), /e2e-lock-secret/);
      // Hindi ask, Devanagari answer.
      await dispatch('lockfile ki health batao');
      assert.match(spoken.at(-1), /कुल 3 packages/);
      assert.match(spoken.at(-1), /security audit नहीं है/);
      // Negations read nothing; neighbours keep theirs.
      await dispatch('do not explain this lockfile');
      assert.doesNotMatch(spoken.at(-1), /^package-lock\.json/);
      await dispatch('list dependencies');
      assert.doesNotMatch(spoken.at(-1), /^package-lock\.json/);
      await dispatch('help with lockfile');
      assert.match(spoken.at(-1), /Help with packages and scripts/);
    } finally {
      delete FAKE_FILES['/workspace/package-lock.json'];
    }
  });

  await check('jenkinsfile reader: explain, stages, stage (english + hindi)', async () => {
    FAKE_FILES['/workspace/Jenkinsfile'] = [
      "@Library('my-lib@v1.2') _",
      'pipeline {',
      "  agent { label 'linux' }",
      "  environment { APP = 'demo'; TOKEN = credentials('tok-id'); SECRET = 'e2e-env-secret' }",
      '  parameters {',
      "    string(name: 'TAG', defaultValue: 'latest')",
      "    password(name: 'PW', defaultValue: 'e2e-pw-secret')",
      '  }',
      "  triggers { cron('H 2 * * *') }",
      '  stages {',
      "    stage('Build') { steps { checkout scm; sh 'make build'; echo 'built' } }",
      "    stage('Deploy') { when { branch 'main' } steps { withCredentials([string(credentialsId: 'deploy-token', variable: 'DEPLOY_TOKEN')]) { sh 'deploy.sh --token e2e-inline-secret' } junit 'reports/*.xml' } }",
      '  }',
      "  post { always { cleanWs() } }",
      '}',
    ];
    try {
      // Found walking up from src/script.py; secrets never
      // spoken, Jenkins never run.
      await dispatch('open file script.py');
      await dispatch('explain this jenkinsfile');
      assert.match(spoken.at(-1), /declarative Jenkins pipeline/);
      assert.match(spoken.at(-1), /Shared libraries: my-lib version v1\.2/);
      assert.match(spoken.at(-1), /The agent is label linux/);
      assert.match(spoken.at(-1), /2 stages, in order: Build and Deploy/);
      assert.match(spoken.at(-1), /Environment variables, names only: APP, TOKEN and SECRET/);
      assert.match(spoken.at(-1), /PW \(password, default never read\)/);
      assert.match(spoken.at(-1), /Triggers: cron 'H 2 \* \* \*'/);
      assert.match(spoken.at(-1), /Post conditions: always/);
      assert.match(spoken.at(-1), /I did not run Jenkins; this is read-only and offline/);
      assert.doesNotMatch(spoken.at(-1), /e2e-env-secret|e2e-pw-secret/);
      await dispatch('list jenkins stages');
      assert.match(spoken.at(-1), /Stage 1, Build/);
      assert.match(spoken.at(-1), /Stage 2, Deploy; runs only when: branch main/);
      await dispatch('what does the build stage do');
      assert.match(spoken.at(-1), /Stage Build in Jenkinsfile/);
      assert.match(spoken.at(-1), /a shell step with 1 command, starting with: make/);
      await dispatch('what does the deploy stage do');
      assert.match(spoken.at(-1), /credentials binding \(variables: DEPLOY_TOKEN; credential IDs: deploy-token\)/);
      assert.match(spoken.at(-1), /publishes JUnit results from 'reports\/\*\.xml'/);
      assert.doesNotMatch(spoken.at(-1), /e2e-inline-secret/);
      // The open Jenkinsfile itself is read too.
      await dispatch('open file Jenkinsfile');
      await dispatch('explain this jenkinsfile');
      assert.match(spoken.at(-1), /The agent is label linux/);
      // Hindi ask, Hindi answer; negations explain nothing.
      await dispatch('jenkinsfile samjhao');
      assert.match(spoken.at(-1), /यह Jenkinsfile है, एक declarative Jenkins pipeline।/);
      assert.match(spoken.at(-1), /मैंने Jenkins नहीं चलाया/);
      assert.doesNotMatch(spoken.at(-1), /e2e-pw-secret/);
      await dispatch('jenkins stages batao');
      assert.match(spoken.at(-1), /stages हैं/);
      await dispatch('do not explain this jenkinsfile');
      assert.doesNotMatch(spoken.at(-1), /declarative Jenkins pipeline/);
      await dispatch('jenkinsfile mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /declarative Jenkins pipeline/);
      await dispatch('build stage mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /Stage Build in Jenkinsfile/);
      // Neighbours keep their intents: the bare pipeline and
      // job forms stay GitLab's, workflow stays Actions.
      await dispatch('explain this pipeline');
      assert.match(spoken.at(-1), /could not find a \.gitlab-ci\.yml/);
      await dispatch('what does the build job do');
      assert.doesNotMatch(spoken.at(-1), /Jenkins pipeline/);
      await dispatch('explain this workflow');
      assert.match(spoken.at(-1), /does not look like a GitHub Actions workflow/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /declarative Jenkins pipeline/);
      await dispatch('help with jenkins');
      assert.match(spoken.at(-1), /explain this workflow/);
    } finally {
      delete FAKE_FILES['/workspace/Jenkinsfile'];
    }
  });

  await check('nix reader: walk-up discovery, explain, shell packages, inputs, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/flake.nix'] = [
      '{',
      '  description = "Demo flake";',
      '  inputs = {',
      '    nixpkgs.url = "github:NixOS/nixpkgs/nixos-24.05";',
      '    home-manager = {',
      '      url = "https://user:hunter2@github.com/nix-community/home-manager?ref=release-24.05&token=sekrit";',
      '      inputs.nixpkgs.follows = "nixpkgs";',
      '    };',
      '  };',
      '  outputs = { self, nixpkgs }: {',
      '    packages.x86_64-linux.default = {};',
      '    devShells.x86_64-linux.default = nixpkgs.legacyPackages.x86_64-linux.mkShell {',
      '      packages = with nixpkgs.legacyPackages.x86_64-linux; [ git ripgrep ];',
      "      shellHook = '' export API_TOKEN=hook-secret '';",
      '    };',
      '    nixosConfigurations.laptop = {};',
      '  };',
      '}',
    ];
    FAKE_FILES['/workspace/flake.lock'] = [
      JSON.stringify({
        nodes: {
          root: { inputs: { nixpkgs: 'nixpkgs' } },
          nixpkgs: { locked: { narHash: 'sha256-NARHASHSECRET' } },
        },
        root: 'root',
        version: 7,
      }),
    ];
    FAKE_FILES['/workspace/shell.nix'] = [
      '{ pkgs ? import <nixpkgs> { } }:',
      'pkgs.mkShell { buildInputs = with pkgs; [ nodejs_20 ]; }',
    ];
    try {
      // Walk-up discovery: scratch.js is in src/, the flake is
      // at the workspace root.
      await dispatch('open file scratch.js');
      await dispatch('explain this flake');
      assert.match(spoken.at(-1), /^Nix flake in workspace \(flake\.nix\)\./);
      assert.match(spoken.at(-1), /2 inputs: nixpkgs \(github, ref nixos-24\.05\), home-manager \(github\.com, ref release-24\.05\)/);
      assert.match(spoken.at(-1), /Follows: home-manager\.nixpkgs follows nixpkgs\./);
      assert.match(spoken.at(-1), /flake\.lock locks 1 input: nixpkgs\./);
      assert.match(spoken.at(-1), /packages \(default; for x86_64-linux\)/);
      assert.match(spoken.at(-1), /nixosConfigurations \(laptop\)/);
      assert.match(spoken.at(-1), /Beside it: shell\.nix\./);
      assert.match(spoken.at(-1), /nix was not run, nothing was evaluated or fetched/);
      assert.doesNotMatch(spoken.at(-1), /hunter2|sekrit|hook-secret|NARHASHSECRET/);
      await dispatch('what packages does this shell provide');
      assert.match(spoken.at(-1), /^This shell \(devShells\.x86_64-linux\.default in flake\.nix\) provides 2 packages\./);
      assert.match(spoken.at(-1), /packages: git, ripgrep\./);
      assert.match(spoken.at(-1), /A shellHook is present/);
      assert.doesNotMatch(spoken.at(-1), /hook-secret/);
      await dispatch('list flake inputs');
      assert.match(spoken.at(-1), /^2 flake inputs in flake\.nix:/);
      assert.doesNotMatch(spoken.at(-1), /hunter2|NARHASHSECRET/);
      // The active .nix file itself wins for explain and shell.
      await dispatch('open file shell.nix');
      assert.equal(currentEditor.document.fileName, '/workspace/shell.nix');
      await dispatch('explain this flake');
      assert.match(spoken.at(-1), /^shell\.nix in workspace: a mkShell development shell\./);
      assert.match(spoken.at(-1), /A flake\.nix nearby has 2 inputs/);
      await dispatch('what packages does this shell provide');
      assert.match(spoken.at(-1), /^This shell \(shell\.nix mkShell in shell\.nix\) provides 1 package\./);
      assert.match(spoken.at(-1), /buildInputs: nodejs_20\./);
      // Hindi ask, Devanagari answer.
      await dispatch('open file scratch.js');
      await dispatch('flake samjhao');
      assert.match(spoken.at(-1), /nix flake है/);
      assert.match(spoken.at(-1), /nix चलाया नहीं गया/);
      await dispatch('यह nix flake समझाओ');
      assert.match(spoken.at(-1), /nix flake है/);
      await dispatch('shell ke packages batao');
      assert.match(spoken.at(-1), /packages देता है/);
      // Negations read nothing; neighbours keep their intents.
      await dispatch('do not explain this flake');
      assert.doesNotMatch(spoken.at(-1), /^Nix flake in workspace/);
      await dispatch('flake mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /nix flake है/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /^Nix flake in workspace/);
      await dispatch('list dependencies');
      assert.doesNotMatch(spoken.at(-1), /flake inputs in flake\.nix/);
      await dispatch('explain this terraform');
      assert.doesNotMatch(spoken.at(-1), /^Nix flake in workspace/);
      await dispatch('help with nix');
      assert.match(spoken.at(-1), /Help with packages and scripts/);
      // A .nix module in a subfolder still finds the root flake
      // for inputs, while explain stays on the module itself.
      FAKE_FILES['/workspace/src/module.nix'] = [
        '{ pkgs, ... }: { environment.systemPackages = [ pkgs.git ]; }',
      ];
      await dispatch('open file module.nix');
      await dispatch('list flake inputs');
      assert.match(spoken.at(-1), /^2 flake inputs in flake\.nix:/);
      await dispatch('explain this flake');
      assert.match(spoken.at(-1), /^module\.nix in src:/);
      assert.match(spoken.at(-1), /A flake\.nix nearby has 2 inputs/);
    } finally {
      delete FAKE_FILES['/workspace/flake.nix'];
      delete FAKE_FILES['/workspace/flake.lock'];
      delete FAKE_FILES['/workspace/shell.nix'];
      delete FAKE_FILES['/workspace/src/module.nix'];
    }
    // No nix file anywhere up to the root: honest no.
    await dispatch('open file scratch.js');
    await dispatch('explain this flake');
    assert.match(spoken.at(-1), /^No flake\.nix, shell\.nix or default\.nix found in src/);
  });


  await check('vagrant reader: walk-up discovery, explain, ports, provisioners, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/Vagrantfile'] = [
      'Vagrant.configure("2") do |config|',
      '  config.vm.box = "ubuntu/jammy64"',
      '  config.vm.hostname = "dev.local"',
      '  config.vm.network "forwarded_port", guest: 80, host: 8080',
      '  config.vm.network "private_network", ip: "192.168.56.10"',
      '  config.vm.synced_folder "../data", "/vagrant_data"',
      '  config.vm.provider "virtualbox" do |vb|',
      '    vb.memory = "2048"',
      '    vb.cpus = 2',
      '  end',
      '  config.vm.provision "shell", inline: <<-SHELL',
      '    apt-get update',
      '    apt-get install -y nginx',
      '  SHELL',
      '  config.vm.provision "ansible", playbook: "site.yml",',
      '    extra_vars: { api_token: "sekrit-token" }',
      'end',
    ];
    try {
      // Walk-up discovery: scratch.js is in src/, the
      // Vagrantfile is at the workspace root.
      await dispatch('open file scratch.js');
      await dispatch('explain this vagrantfile');
      assert.match(spoken.at(-1), /^Vagrantfile is a Vagrantfile \(API version 2\)\./);
      assert.match(spoken.at(-1), /Box ubuntu\/jammy64\. Hostname dev\.local\./);
      assert.match(spoken.at(-1), /Provider: virtualbox \(memory 2048 MB, 2 CPUs\)\./);
      assert.match(spoken.at(-1), /forwarded port guest 80 to host 8080, private network at 192\.168\.56\.10/);
      assert.match(spoken.at(-1), /\.\.\/data to \/vagrant_data in the guest/);
      assert.match(spoken.at(-1), /1 shell, inline script with 2 commands, first program apt-get, 2 ansible, playbook site\.yml, secret values hidden \(api_token\)/);
      assert.match(spoken.at(-1), /I did not run vagrant or download a box; this is read-only\./);
      assert.doesNotMatch(spoken.at(-1), /apt-get install|sekrit-token/);
      await dispatch('what ports does this vagrant box forward');
      assert.match(spoken.at(-1), /^Vagrantfile forwards 1 port: forwarded port guest 80 to host 8080\./);
      await dispatch('what provisioners does this vagrantfile run');
      assert.match(spoken.at(-1), /^Vagrantfile runs 2 provisioners, in this order: 1 shell/);
      assert.doesNotMatch(spoken.at(-1), /sekrit-token/);
      // The active Vagrantfile itself wins.
      await dispatch('open file Vagrantfile');
      assert.equal(currentEditor.document.fileName, '/workspace/Vagrantfile');
      await dispatch('explain this vagrantfile');
      assert.match(spoken.at(-1), /^Vagrantfile is a Vagrantfile/);
      // Hindi ask, Devanagari answer.
      await dispatch('open file scratch.js');
      await dispatch('vagrantfile samjhao');
      assert.match(spoken.at(-1), /एक vagrant फाइल है/);
      assert.match(spoken.at(-1), /मैंने vagrant नहीं चलाया/);
      await dispatch('यह vagrantfile समझाओ');
      assert.match(spoken.at(-1), /एक vagrant फाइल है/);
      await dispatch('vagrant ke ports batao');
      assert.match(spoken.at(-1), /ports forward करता है/);
      // Negations read nothing; neighbours keep their intents.
      await dispatch('do not explain this vagrantfile');
      assert.doesNotMatch(spoken.at(-1), /^Vagrantfile is a Vagrantfile/);
      await dispatch('vagrantfile mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /एक vagrant फाइल है/);
      await dispatch('what ports does this expose');
      assert.doesNotMatch(spoken.at(-1), /forwards 1 port/);
      await dispatch('explain this playbook');
      assert.doesNotMatch(spoken.at(-1), /^Vagrantfile is a Vagrantfile/);
      await dispatch('explain this terraform');
      assert.doesNotMatch(spoken.at(-1), /^Vagrantfile is a Vagrantfile/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /^Vagrantfile is a Vagrantfile/);
      await dispatch('help with vagrant');
      assert.match(spoken.at(-1), /Help with packages and scripts/);
    } finally {
      delete FAKE_FILES['/workspace/Vagrantfile'];
    }
    // No Vagrantfile anywhere up to the root: honest no.
    await dispatch('open file scratch.js');
    await dispatch('explain this vagrantfile');
    assert.match(spoken.at(-1), /no Vagrantfile beside it or up to the project folder/);
  });


  await check('deno reader: walk-up discovery, explain, tasks, imports, hindi, negation, neighbours', async () => {
    FAKE_FILES['/workspace/deno.jsonc'] = [
      '{',
      '  // comment allowed in jsonc',
      '  "name": "@scope/my-lib",',
      '  "version": "1.2.3",',
      '  "exports": "./mod.ts",',
      '  "tasks": {',
      '    "dev": "deno run --watch --allow-net main.ts",',
      '    "build": { "command": "API_TOKEN=sekrit-token deno compile main.ts", "dependencies": ["dev"] }',
      '  },',
      '  "imports": { "@std/path": "jsr:@std/path@^1.0.0", "secret-lib": "https://user:pass@cdn.example.com/lib.ts?token=sekrit" },',
      '  "compilerOptions": { "strict": true },',
      '  "fmt": { "lineWidth": 100 },',
      '  "unstable": ["kv"],',
      '  "nodeModulesDir": "auto",',
      '  "importMap": "./import_map.json",',
      '}',
    ];
    FAKE_FILES['/workspace/import_map.json'] = [
      '{ "imports": { "react": "https://esm.sh/react@18" },',
      '  "scopes": { "https://esm.sh/": { "scheduler": "https://esm.sh/scheduler" } } }',
    ];
    try {
      // Walk-up discovery: scratch.js is in src/, the config
      // and its import map are at the workspace root.
      await dispatch('open file scratch.js');
      await dispatch('explain this deno config');
      assert.match(spoken.at(-1), /^deno\.jsonc is a Deno config\./);
      assert.match(spoken.at(-1), /Package @scope\/my-lib, version 1\.2\.3\./);
      assert.match(spoken.at(-1), /It defines 2 tasks: dev, build\./);
      assert.match(spoken.at(-1), /references the import map import_map\.json, with 1 mapping\./);
      assert.match(spoken.at(-1), /compilerOptions: strict on\./);
      assert.match(spoken.at(-1), /Permissions are not in the config/);
      assert.match(spoken.at(-1), /I did not run deno or fetch anything; this is read-only\./);
      assert.doesNotMatch(spoken.at(-1), /sekrit|user:pass/);
      await dispatch('list deno tasks');
      assert.match(spoken.at(-1), /^deno\.jsonc defines 2 tasks: dev: runs deno with 4 arguments/);
      assert.match(spoken.at(-1), /build: runs deno with 2 arguments, sets env API_TOKEN \(values not spoken\), depends on dev/);
      assert.doesNotMatch(spoken.at(-1), /--watch|sekrit-token|main\.ts/);
      await dispatch('what imports does this deno project map');
      assert.match(spoken.at(-1), /^It maps 3 imports: @std\/path maps to jsr:@std\/path@\^1\.0\.0/);
      assert.match(spoken.at(-1), /secret-lib maps to cdn\.example\.com\/lib\.ts/);
      assert.match(spoken.at(-1), /react maps to esm\.sh\/react@18/);
      assert.match(spoken.at(-1), /1 scope: esm\.sh \(1 mapping\)/);
      assert.doesNotMatch(spoken.at(-1), /sekrit|user:pass|token=/);
      // The active config itself wins.
      await dispatch('open file deno.jsonc');
      assert.equal(currentEditor.document.fileName, '/workspace/deno.jsonc');
      await dispatch('explain this deno config');
      assert.match(spoken.at(-1), /^deno\.jsonc is a Deno config/);
      // Hindi ask, Devanagari answer.
      await dispatch('open file scratch.js');
      await dispatch('deno config samjhao');
      assert.match(spoken.at(-1), /एक Deno config है/);
      assert.match(spoken.at(-1), /मैंने deno नहीं चलाया/);
      await dispatch('यह deno समझाओ');
      assert.match(spoken.at(-1), /एक Deno config है/);
      await dispatch('deno tasks batao');
      assert.match(spoken.at(-1), /tasks हैं: dev:/);
      // Negations read nothing; neighbours keep their intents.
      await dispatch('do not explain this deno config');
      assert.doesNotMatch(spoken.at(-1), /^deno\.jsonc is a Deno config/);
      await dispatch('deno config mat samjhao');
      assert.doesNotMatch(spoken.at(-1), /एक Deno config है/);
      await dispatch('list tasks');
      assert.doesNotMatch(spoken.at(-1), /deno\.jsonc defines/);
      await dispatch('list scripts');
      assert.doesNotMatch(spoken.at(-1), /deno\.jsonc defines/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /^deno\.jsonc is a Deno config/);
      await dispatch('what keys are here');
      assert.doesNotMatch(spoken.at(-1), /^deno\.jsonc is a Deno config/);
      await dispatch('help with deno');
      assert.match(spoken.at(-1), /Help with packages and scripts/);
    } finally {
      delete FAKE_FILES['/workspace/deno.jsonc'];
      delete FAKE_FILES['/workspace/import_map.json'];
    }
    // No deno config anywhere up to the root: honest no.
    await dispatch('open file scratch.js');
    await dispatch('explain this deno config');
    assert.match(spoken.at(-1), /No deno\.json or deno\.jsonc found beside scratch\.js/);
  });
  await check('dbt reader: discovery, models, packages, profiles never read (english + hindi)', async () => {
    FAKE_FILES['/workspace/dbt_project.yml'] = [
      'name: analytics',
      "version: '1.0.0'",
      'profile: warehouse',
      'model-paths: [models]',
      "require-dbt-version: ['>=1.7.0', '<2.0.0']",
      'vars:',
      "  start_date: 'e2e-var-secret'",
      'models:',
      '  analytics:',
      '    staging:',
      '      +materialized: view',
      '    marts:',
      '      +materialized: table',
    ];
    // Sitting right beside the project: must never be opened.
    FAKE_FILES['/workspace/profiles.yml'] = [
      'warehouse:',
      '  target: dev',
      '  outputs:',
      '    dev:',
      '      type: postgres',
      '      password: e2e-profile-secret',
    ];
    FAKE_FILES['/workspace/packages.yml'] = [
      'packages:',
      '  - package: dbt-labs/dbt_utils',
      '    version: 1.1.1',
      "  - git: 'https://e2e-git-token@github.com/org/private-repo.git'",
      '    revision: abc123',
    ];
    FAKE_FILES['/workspace/models/staging/stg_orders.sql'] = [
      "{{ config(materialized='view') }}",
      'select e2e_secret_col from raw_orders',
    ];
    FAKE_FILES['/workspace/models/marts/fct_orders.sql'] = [
      "{{ config(materialized='table') }}",
      "select * from {{ ref('stg_orders') }}",
    ];
    FAKE_FILES['/workspace/models/marts/dim_customers.sql'] = [
      'select * from raw_customers',
    ];
    FAKE_FILES['/workspace/seeds/country_codes.csv'] = ['code,name'];
    FAKE_FILES['/workspace/snapshots/orders_snapshot.sql'] = [
      'select * from raw_orders',
    ];
    FAKE_FILES['/workspace/tests/assert_positive.sql'] = [
      'select * from fct_orders where amount < 0',
    ];
    FAKE_FILES['/workspace/tests/schema.yml'] = ['version: 2'];
    FAKE_FILES['/workspace/analyses/weekly.sql'] = ['select 1'];
    const dbtFiles = [
      '/workspace/dbt_project.yml',
      '/workspace/profiles.yml',
      '/workspace/packages.yml',
      '/workspace/models/staging/stg_orders.sql',
      '/workspace/models/marts/fct_orders.sql',
      '/workspace/models/marts/dim_customers.sql',
      '/workspace/seeds/country_codes.csv',
      '/workspace/snapshots/orders_snapshot.sql',
      '/workspace/tests/assert_positive.sql',
      '/workspace/tests/schema.yml',
      '/workspace/analyses/weekly.sql',
    ];
    const assertNoDbtSecrets = () => {
      assert.doesNotMatch(
        spoken.at(-1),
        /e2e-var-secret|e2e-profile-secret|e2e-git-token|private-repo|e2e_secret_col/,
      );
    };
    try {
      // Found walking up from src/script.py; profile named,
      // credentials file never read, dbt never run.
      await dispatch('open file script.py');
      await dispatch('explain this dbt project');
      assert.match(spoken.at(-1), /dbt_project\.yml is a dbt project named analytics, version 1\.0\.0\./);
      assert.match(spoken.at(-1), /It uses profile warehouse; that profile's credentials live in profiles\.yml, which I never open or read\./);
      assert.match(spoken.at(-1), /Materialization defaults: analytics\/staging is view and analytics\/marts is table\./);
      assert.match(spoken.at(-1), /Var names: start_date \(values not read\)\./);
      assert.match(spoken.at(-1), /Models found: 3\./);
      assert.match(spoken.at(-1), /Counts by directory: seeds \(seeds\): 1; snapshots \(snapshots\): 1; tests \(tests\): 2; analyses \(analyses\): 1\./);
      assert.match(spoken.at(-1), /It requires dbt version >=1\.7\.0, <2\.0\.0\./);
      assert.match(spoken.at(-1), /I did not run dbt or connect to a warehouse; Jinja is never evaluated\. This is read-only and offline\./);
      assertNoDbtSecrets();
      await dispatch('list dbt models');
      assert.match(spoken.at(-1), /3 dbt models, grouped by folder: models\/marts: dim_customers and fct_orders \(table\); models\/staging: stg_orders \(view\)\./);
      assertNoDbtSecrets();
      await dispatch('what packages does this dbt project use');
      assert.match(spoken.at(-1), /packages\.yml declares 2 dbt packages: dbt-labs\/dbt_utils version 1\.1\.1 and git package from github\.com version abc123\./);
      assertNoDbtSecrets();
      // The open project file itself is read too, and YAML key
      // navigation on it keeps its own intent.
      await dispatch('open file dbt_project.yml');
      await dispatch('explain this dbt project');
      assert.match(spoken.at(-1), /a dbt project named analytics/);
      assertNoDbtSecrets();
      await dispatch('what keys are here');
      assert.doesNotMatch(spoken.at(-1), /a dbt project named/);
      // Hindi ask, Hindi answer.
      await dispatch('open file script.py');
      await dispatch('dbt project samjhao');
      assert.match(spoken.at(-1), /dbt_project\.yml एक dbt project है, नाम analytics/);
      assert.match(spoken.at(-1), /मैंने dbt नहीं चलाया और किसी warehouse से connect नहीं किया/);
      assertNoDbtSecrets();
      await dispatch('यह dbt समझाओ');
      assert.match(spoken.at(-1), /एक dbt project है, नाम analytics/);
      await dispatch('dbt models batao');
      assert.match(spoken.at(-1), /3 dbt models हैं, folder के हिसाब से:/);
      assertNoDbtSecrets();
      // Negations read nothing; neighbours keep their intents.
      await dispatch('do not explain this dbt project');
      assert.doesNotMatch(spoken.at(-1), /a dbt project named analytics/);
      await dispatch('dbt models mat batao');
      assert.doesNotMatch(spoken.at(-1), /grouped by folder/);
      await dispatch('explain this query');
      assert.doesNotMatch(spoken.at(-1), /a dbt project named/);
      await dispatch('what tables does this query use');
      assert.doesNotMatch(spoken.at(-1), /dbt models/);
      await dispatch('explain this file');
      assert.doesNotMatch(spoken.at(-1), /a dbt project named/);
      await dispatch('help with dbt');
      assert.match(spoken.at(-1), /list dependencies/);
    } finally {
      for (const file of dbtFiles) {
        delete FAKE_FILES[file];
      }
    }
    // No dbt_project.yml anywhere up to the root: honest no.
    await dispatch('open file scratch.js');
    await dispatch('explain this dbt project');
    assert.match(spoken.at(-1), /No dbt project found: no dbt_project\.yml beside scratch\.js or up to the workspace root\./);
  });


  await check('intent repair: misheard commands repaired by speech, never executed', async () => {
    // Clear winner read back, nothing run.
    await dispatch('repair this command reed this fail');
    assert.match(spoken.at(-1), /You probably meant: "read file"/);
    assert.match(spoken.at(-1), /I have not run anything/);
    assert.match(spoken.at(-1), /say it yourself: "read file"/);
    // Hinglish ask, Devanagari answer.
    await dispatch('ye command theek karo file khol do');
    assert.match(spoken.at(-1), /शायद आपका मतलब था: "open file"/);
    assert.match(spoken.at(-1), /मैंने कुछ नहीं चलाया/);
    await dispatch('यह command ठीक करो फ़ाइल खोल दो');
    assert.match(spoken.at(-1), /शायद आपका मतलब था: "open file"/);
    // Ambiguous garbling becomes a clarification question.
    await dispatch('repair this command reed this');
    assert.match(spoken.at(-1), /Did you mean 1: "/);
    assert.match(spoken.at(-1), /or 2: "/);
    assert.match(spoken.at(-1), /Say the command again clearly/);
    // Nothing close: honest no-match.
    await dispatch('repair this command banana spaceship quantum');
    assert.match(spoken.at(-1), /I could not repair that/);
    assert.match(spoken.at(-1), /I have not run anything/);
    // Destructive winner: warned, never executed — the line
    // in the editor is untouched and no deletion is claimed.
    await dispatch('open file scratch.js');
    const beforeRepair = currentEditor.document.getText();
    await dispatch('repair this command delete this lion');
    assert.match(spoken.at(-1), /Warning: that is a destructive command/);
    assert.match(spoken.at(-1), /say the full command yourself: "delete this line"/);
    assert.doesNotMatch(spoken.at(-1), /deleted/i);
    assert.equal(currentEditor.document.getText(), beforeRepair);
    // Mishearings list and explanation, English and Hindi.
    await dispatch('list common mishearings');
    assert.match(spoken.at(-1), /"reed" for read/);
    assert.match(spoken.at(-1), /kholo/);
    await dispatch('how does command repair work');
    assert.match(spoken.at(-1), /repair never runs the command for you/);
    await dispatch('command repair samjhao');
    assert.match(spoken.at(-1), /repair कभी command चलाता नहीं है/);
    // Negations repair nothing; neighbours keep their intents.
    await dispatch('do not repair this command reed this fail');
    assert.doesNotMatch(spoken.at(-1), /You probably meant/);
    await dispatch('command repair mat karo');
    assert.doesNotMatch(spoken.at(-1), /शायद आपका मतलब था/);
    await dispatch('explain this file');
    assert.doesNotMatch(spoken.at(-1), /You probably meant|I could not repair/);
    await dispatch('what can you do');
    assert.doesNotMatch(spoken.at(-1), /You probably meant|I could not repair/);
    await dispatch('repair this code');
    assert.doesNotMatch(spoken.at(-1), /You probably meant|I could not repair/);
    await dispatch('help with command repair');
    assert.match(spoken.at(-1), /Help with voice and your own commands/);
  });


  await check('error memory: seen before, fix note, recurring, forget, hindi, negation, neighbours', async () => {
    // Clean slate, then the current diagnostic in math.js
    // (nearest to the cursor) is new the first time and
    // recognised the second.
    await dispatch('forget remembered errors');
    await dispatch('open file math.js');
    assert.equal(currentEditor.document.uri.fsPath, '/workspace/src/math.js', spoken.at(-1));
    currentEditor.selection = new Selection(new Position(0, 0), new Position(0, 0));
    await dispatch('have i seen this error before');
    assert.match(spoken.at(-1), /^No, this error is new to me: Division by zero\./);
    assert.match(spoken.at(-1), /resets when the editor reloads/);
    await dispatch('have i seen this error before');
    assert.match(spoken.at(-1), /^Yes, you have seen this error 1 time before, last just now: Division by zero\./);
    // Fix note recorded, then spoken back on the next sighting.
    await dispatch('remember the fix was guard the divisor');
    assert.match(spoken.at(-1), /Fix note remembered for this error: Division by zero/);
    await dispatch('have i seen this error before');
    assert.match(spoken.at(-1), /seen this error 2 times before/);
    assert.match(spoken.at(-1), /the fix was: guard the divisor/);
    // Spoken-text recording; secrets redacted before storing.
    await dispatch('remember this error missing semicolon password=hunter2secret');
    assert.match(spoken.at(-1), /^Remembered: missing semicolon password=\[redacted\]\./);
    assert.doesNotMatch(spoken.at(-1), /hunter2secret/);
    await dispatch('what errors keep coming back');
    assert.match(spoken.at(-1), /^Errors that keep coming back: 1: Division by zero, 3 times, last just now\. 2: missing semicolon/);
    assert.doesNotMatch(spoken.at(-1), /hunter2secret/);
    // Hindi ask, Devanagari answer.
    await dispatch('kya ye error pehle dekha hai');
    assert.match(spoken.at(-1), /हाँ, यह error पहले/);
    // Negated forget forgets nothing.
    await dispatch('do not forget remembered errors');
    assert.doesNotMatch(spoken.at(-1), /I forgot/);
    await dispatch('what errors keep coming back');
    assert.match(spoken.at(-1), /Division by zero/);
    // Neighbours keep their intents.
    await dispatch('list errors');
    assert.match(spoken.at(-1), /Problem 1 of 1/);
    await dispatch('explain this error');
    assert.doesNotMatch(spoken.at(-1), /seen this error .* before/);
    // Exact-phrase forget clears and confirms.
    await dispatch('forget remembered errors');
    assert.match(spoken.at(-1), /^Done\. I forgot 2 remembered errors\. Error memory is now empty\./);
    await dispatch('what errors keep coming back');
    assert.match(spoken.at(-1), /^No errors are remembered yet\./);
    await dispatch('help with error memory');
    assert.match(spoken.at(-1), /Help with errors and problems/);
  });


  await check('diff risk review: verdict, flags, biggest, hindi, negation, neighbours, no-repo', async () => {
    // Stub off: rev-parse fails, honest not-a-repo answer.
    diffRiskStub.enabled = false;
    await dispatch('is it safe to commit');
    assert.match(spoken.at(-1), /not a git repository/);
    // Risky fixture: secret assignment (value never spoken),
    // debug leftover, one untracked file.
    diffRiskStub.enabled = true;
    diffRiskStub.untracked = ['scratch-notes.txt'];
    diffRiskStub.diff = [
      'diff --git a/src/config.ts b/src/config.ts',
      '--- a/src/config.ts',
      '+++ b/src/config.ts',
      '@@ -1,1 +1,3 @@',
      ' const a = 1;',
      '+const password = "e2esecretvalue123";',
      '+console.log("debug here");',
      'diff --git a/src/util.ts b/src/util.ts',
      '--- a/src/util.ts',
      '+++ b/src/util.ts',
      '@@ -1,0 +1,2 @@',
      '+export const u = 1;',
      '+export const v = 2;',
    ].join('\n');
    await dispatch('review my changes for risks');
    assert.match(spoken.at(-1), /^Not safe to commit yet/);
    assert.match(spoken.at(-1), /2 files changed, 4 insertions, 0 deletions/);
    assert.match(spoken.at(-1), /possible secret added in src\/config\.ts/);
    assert.match(spoken.at(-1), /untracked file not in the diff/);
    assert.match(spoken.at(-1), /Review only: I did not commit, stage, or change anything\./);
    assert.doesNotMatch(spoken.at(-1), /e2esecretvalue123/);
    await dispatch('what risky things are in my changes');
    assert.match(spoken.at(-1), /risky things in your changes/);
    assert.doesNotMatch(spoken.at(-1), /e2esecretvalue123/);
    await dispatch('which files changed the most');
    assert.match(spoken.at(-1), /Files that changed the most: 1: src\/config\.ts, 2 added, 0 removed/);
    // Hindi ask, Devanagari answer, still no secret value.
    await dispatch('kya commit karna safe hai');
    assert.match(spoken.at(-1), /अभी commit करना safe नहीं है/);
    assert.doesNotMatch(spoken.at(-1), /e2esecretvalue123/);
    // Clean tree once the fixture diff is empty.
    diffRiskStub.diff = '';
    diffRiskStub.untracked = [];
    await dispatch('is it safe to commit');
    assert.match(spoken.at(-1), /clean: there is no diff/);
    diffRiskStub.enabled = false;
    // Negation refused; neighbours keep their intents.
    await dispatch('do not review my changes for risks');
    assert.doesNotMatch(spoken.at(-1), /safe to commit|clean: there is no diff/);
    await dispatch('git status');
    assert.doesNotMatch(spoken.at(-1), /risky|Not safe to commit/);
    await dispatch('help with diff risk');
    assert.match(spoken.at(-1), /Help with git and GitHub/);
  });


  await check('where was i: briefing, open now, attention, hindi, negation, neighbours', async () => {
    resetTabGroups(
      [
        { path: '/workspace/src/auth.js', dirty: true },
        { path: '/workspace/src/math.js' },
        { path: '/workspace/.env', dirty: true },
      ],
      1,
    );
    whereWasIStub.enabled = true;
    whereWasIStub.status = [
      '# branch.oid abc123',
      '# branch.head feature-login',
      '# branch.upstream origin/feature-login',
      '# branch.ab +2 -1',
      '1 .M N... 100644 100644 100644 abc abc src/auth.js',
      '1 M. N... 100644 100644 100644 abc abc src/math.js',
      '? scratch.txt',
      '',
    ].join('\n');
    // A tracked command first, so the briefing can name it as
    // the last command (the briefing itself is untracked).
    await dispatch('list errors');
    await dispatch('where was i');
    assert.match(spoken.at(-1), /Here's where you left off\./);
    assert.match(spoken.at(-1), /You are in src\/auth\.js, line \d+\./);
    assert.match(
      spoken.at(-1),
      /Needs attention: 3 errors, worst in src\/auth\.js with 2; 2 unsaved files; 3 uncommitted changes; 1 warning/,
    );
    assert.match(spoken.at(-1), /3 editors open: src\/auth\.js \(active, unsaved\)/);
    assert.match(spoken.at(-1), /a secret file \(unsaved\)/);
    assert.doesNotMatch(spoken.at(-1), /\.env/);
    assert.match(
      spoken.at(-1),
      /Git: on branch feature-login, 2 commits ahead, 1 commit behind, 3 uncommitted changes\./,
    );
    assert.match(spoken.at(-1), /Your last command was: list errors\./);
    await dispatch('what is open right now');
    assert.match(spoken.at(-1), /^3 editors are open right now:/);
    assert.doesNotMatch(spoken.at(-1), /\.env/);
    await dispatch('what needs attention');
    assert.match(spoken.at(-1), /^What needs attention, in order: 3 errors/);
    // Hindi ask, Devanagari answer, secret name still hidden.
    await dispatch('main kahan tha');
    assert.match(spoken.at(-1), /आप यहाँ थे।/);
    assert.doesNotMatch(spoken.at(-1), /\.env/);
    // Stub off: honest not-a-repository git section.
    whereWasIStub.enabled = false;
    await dispatch('catch me up');
    assert.match(spoken.at(-1), /This folder is not a git repository\./);
    // Negation refused; neighbours keep their intents.
    await dispatch('do not catch me up');
    assert.doesNotMatch(spoken.at(-1), /where you left off/);
    await dispatch('where am i');
    assert.doesNotMatch(spoken.at(-1), /where you left off|Needs attention/);
    await dispatch('list tabs');
    assert.doesNotMatch(spoken.at(-1), /open right now/);
    await dispatch('help with where was i');
    assert.match(spoken.at(-1), /Help with voice and your own commands/);
  });
  await check('release notes draft: grouped, breaking, hindi, negation, neighbours, no-tag, no-repo', async () => {
    const rec = (hash, parents, subject, body = '') =>
      [hash, parents, 'Siddhant Koli', '2026-12-17', subject, body].join('\x1f');
    // Stub off: rev-parse fails, honest not-a-repo answer.
    releaseNotesStub.enabled = false;
    await dispatch('draft release notes');
    assert.match(spoken.at(-1), /not a git repository/);
    releaseNotesStub.enabled = true;
    releaseNotesStub.tag = 'v0.2.0';
    releaseNotesStub.log = [
      rec('aaa', 'p1', 'feat: voice notes'),
      rec('bbb', 'p1', 'fix: crash on start'),
      rec('ccc', 'p1', 'feat!: drop old api'),
      rec('ddd', 'p1 p2', 'Merge branch feature'),
      rec('eee', 'p1', 'chore: set api_key=e2esecretvalue123'),
    ].join('\x1e');
    await dispatch('draft release notes');
    assert.match(spoken.at(-1), /^Release notes draft: 5 commits since tag v0\.2\.0/);
    assert.match(spoken.at(-1), /Breaking changes first, 1: drop old api/);
    assert.match(spoken.at(-1), /New features, 2:/);
    assert.match(spoken.at(-1), /Fixes, 1: crash on start/);
    assert.match(spoken.at(-1), /1 merge commit counted and skipped/);
    assert.match(spoken.at(-1), /Draft only: I did not write the changelog, create a tag, or push anything\./);
    assert.doesNotMatch(spoken.at(-1), /e2esecretvalue123/);
    await dispatch('what new features since the last release');
    assert.match(spoken.at(-1), /^New features, 2/);
    await dispatch('any breaking changes since the last release');
    assert.match(spoken.at(-1), /^Yes, 1 breaking change/);
    // Hindi ask, Devanagari answer.
    await dispatch('pichle release ke baad kya badla');
    assert.match(spoken.at(-1), /Release notes का draft/);
    assert.match(spoken.at(-1), /यह सिर्फ़ draft है/);
    // No tag: whole-history fallback, stated; honest none.
    releaseNotesStub.tag = null;
    releaseNotesStub.log = rec('fff', 'p1', 'fix: crash');
    await dispatch('any breaking changes since the last release');
    assert.match(spoken.at(-1), /^No breaking changes \(no tag found/);
    // No commits since the tag.
    releaseNotesStub.tag = 'v0.2.0';
    releaseNotesStub.log = '';
    await dispatch('what changed since the last release');
    assert.match(spoken.at(-1), /^No commits since tag v0\.2\.0/);
    releaseNotesStub.enabled = false;
    // Negation refused; neighbours keep their intents.
    await dispatch('do not draft release notes');
    assert.doesNotMatch(spoken.at(-1), /Release notes draft/);
    await dispatch('read release notes');
    assert.doesNotMatch(spoken.at(-1), /Release notes draft: .* commits since tag/);
    await dispatch('help with draft release notes');
    assert.match(spoken.at(-1), /Help with git and GitHub/);
  });

  await check('env usage reader: used, missing, unused, hindi, negation, neighbours, secrets never spoken', async () => {
    FAKE_FILES['/workspace/src/env-usage.ts'] = [
      'const db = process.env.DATABASE_URL;',
      "const key = process.env['API_KEY'] || 'e2e-fallback-secret';",
      'const mode = import.meta.env.VITE_MODE;',
    ];
    FAKE_FILES['/workspace/.env.example'] = [
      'DATABASE_URL=e2e-example-secret',
      'UNUSED_DOCUMENTED=',
    ];
    FAKE_FILES['/workspace/.env'] = ['REAL_SECRET=e2e-real-secret'];
    const spokenFrom = spoken.length;
    try {
      await dispatch('open file env-usage.ts');
      await dispatch('what environment variables does this code use');
      assert.match(spoken.at(-1), /^env-usage\.ts reads 3 environment variables \(3 references\): DATABASE_URL \(1 use, fallback: no\); API_KEY \(1 use, fallback: yes\); VITE_MODE \(1 use, fallback: no\)\./);
      assert.match(spoken.at(-1), /Names only; I never read or speak values\./);
      // Workspace scan against the example file's key names only.
      await dispatch('which env vars are missing from the example file');
      assert.match(spoken.at(-1), /missing from \.env\.example:/);
      assert.match(spoken.at(-1), /API_KEY/);
      assert.match(spoken.at(-1), /VITE_MODE/);
      await dispatch('which documented env vars are unused');
      assert.match(spoken.at(-1), /never used in code: UNUSED_DOCUMENTED\./);
      // Hindi ask, Devanagari answer.
      await dispatch('ye code kaun se environment variables use karta hai');
      assert.match(spoken.at(-1), /env-usage\.ts कुल 3 environment variables पढ़ता है/);
      assert.match(spoken.at(-1), /सिर्फ़ नाम/);
      // Negations scan nothing; neighbours keep theirs.
      await dispatch('do not list env vars used in this code');
      assert.doesNotMatch(spoken.at(-1), /^env-usage\.ts reads/);
      await dispatch('list env keys');
      assert.match(spoken.at(-1), /^env-usage\.ts is not an env file/);
      await dispatch('help with env usage');
      assert.match(spoken.at(-1), /Help with files and folders/);
      // The hard rule, across everything spoken in this scenario:
      // no fallback default, no example value, no real .env content.
      const everything = spoken.slice(spokenFrom).join('\n');
      assert.ok(!everything.includes('e2e-fallback-secret'), 'fallback never spoken');
      assert.ok(!everything.includes('e2e-example-secret'), 'example value never spoken');
      assert.ok(!everything.includes('e2e-real-secret'), 'real .env never opened');
      assert.ok(!everything.includes('REAL_SECRET'), 'real .env keys never spoken');
    } finally {
      delete FAKE_FILES['/workspace/src/env-usage.ts'];
      delete FAKE_FILES['/workspace/.env.example'];
      delete FAKE_FILES['/workspace/.env'];
    }
  });


  await check('keybinding conflict reader: check, which, bound to, hindi, negation, neighbours, none-found', async () => {
    const savedPackage = FAKE_FILES['/workspace/package.json'];
    FAKE_FILES['/workspace/package.json'] = ['{ "name": "demo" }'];
    FAKE_FILES['/workspace/.vscode/keybindings.json'] = [
      '[',
      '  // Push to talk, clashing with the terminal toggle.',
      '  { "key": "ctrl+alt+space", "command": "blindCoders.pushToTalk" },',
      '  { "key": "Alt+Ctrl+Space", "command": "workbench.action.terminal.toggleTerminal", "args": { "text": "e2e-key-secret" } },',
      '  { "key": "ctrl+enter", "command": "editor.action.insertLineAfter", "when": "editorTextFocus" },',
      '  { "key": "ctrl+enter", "command": "workbench.action.terminal.sendSequence", "when": "terminalFocus" },',
      '  { "key": "ctrl+k ctrl+s", "command": "workbench.action.openKeyboardShortcuts" },',
      ']',
    ];
    FAKE_FILES['/workspace/src/plain.ts'] = ['export const plain = 1;'];
    try {
      await dispatch('open file plain.ts');
      await dispatch('check my keybindings for conflicts');
      assert.match(spoken.at(-1), /^Checked 5 keybindings in \.vscode\/keybindings\.json\./);
      assert.match(spoken.at(-1), /1 true conflict: Control plus Alt plus Space/);
      assert.match(spoken.at(-1), /blindCoders\.pushToTalk/);
      assert.match(spoken.at(-1), /1 key depends on context, which is not a conflict/);
      assert.match(spoken.at(-1), /User-level keybindings outside the workspace were not read/);
      assert.doesNotMatch(spoken.at(-1), /e2e-key-secret/);
      await dispatch('which shortcuts conflict');
      assert.match(spoken.at(-1), /^1 shortcut conflicts: Control plus Alt plus Space/);
      await dispatch('what is bound to ctrl alt space');
      assert.match(spoken.at(-1), /^Control plus Alt plus Space is bound to:/);
      assert.match(spoken.at(-1), /That is a true conflict/);
      // Hindi ask, Devanagari answer.
      await dispatch('meri keybindings check karo');
      assert.match(spoken.at(-1), /keybindings जाँची गईं/);
      assert.match(spoken.at(-1), /सच्चे conflicts मिले/);
      assert.doesNotMatch(spoken.at(-1), /e2e-key-secret/);
      // Negation refused; neighbours keep their intents.
      await dispatch('do not check my keybindings for conflicts');
      assert.doesNotMatch(spoken.at(-1), /^Checked 5 keybindings/);
      await dispatch('what is the shortcut for save');
      assert.match(spoken.at(-1), /Control plus S/);
      await dispatch('help with keybinding conflicts');
      assert.match(spoken.at(-1), /Help with display, braille and sound/);
      // Honest none-found once the workspace file is gone.
      delete FAKE_FILES['/workspace/.vscode/keybindings.json'];
      await dispatch('check my keybindings for conflicts');
      assert.match(spoken.at(-1), /^No keybindings found\./);
      assert.match(spoken.at(-1), /user-level keybindings outside the workspace were not read/i);
    } finally {
      delete FAKE_FILES['/workspace/.vscode/keybindings.json'];
      delete FAKE_FILES['/workspace/src/plain.ts'];
      if (savedPackage === undefined) {
        delete FAKE_FILES['/workspace/package.json'];
      } else {
        FAKE_FILES['/workspace/package.json'] = savedPackage;
      }
    }
  });


  await check('hot files churn: ranking, folders, together, hindi, negation, neighbours, no-repo, secrets never spoken', async () => {
    const spokenFrom = spoken.length;
    // Stub off: rev-parse fails, honest not-a-repo answer.
    hotFilesStub.enabled = false;
    await dispatch('which files change the most');
    assert.match(spoken.at(-1), /not a git repository/);
    hotFilesStub.enabled = true;
    hotFilesStub.log = [
      '\x01aaa', '10\t2\tsrc/auth.ts', '5\t0\tsrc/auth.test.ts',
      '100\t50\tpackage-lock.json', '3\t0\t.env',
      '\x01bbb', '4\t4\tsrc/auth.ts', '2\t1\tsrc/auth.test.ts', '1\t1\tREADME.md',
      '\x01ccc', '1\t1\tsrc/auth.ts', '30\t0\tsrc/ui.ts', '-\t-\tassets/logo.png',
    ].join('\n');
    await dispatch('which files change the most');
    assert.match(spoken.at(-1), /^Hot files \(3 commits examined; churn is lines changed plus 20 per commit\): 1\. src\/auth\.ts: 3 commits/);
    assert.match(spoken.at(-1), /set aside from the ranking \(1\): package-lock\.json/);
    assert.match(spoken.at(-1), /1 secret-path file touches were excluded and not named\./);
    assert.match(spoken.at(-1), /Read-only: I changed nothing\.$/);
    await dispatch('which folders change the most');
    assert.match(spoken.at(-1), /^Hottest folders \(3 commits examined;/);
    assert.match(spoken.at(-1), /1\. src: 3 files, 3 commits/);
    await dispatch('what files change together');
    assert.match(spoken.at(-1), /src\/auth\.test\.ts and src\/auth\.ts: together in 2 commits/);
    // Hindi ask, Devanagari answer.
    await dispatch('kaun si files sabse zyada badalti hain');
    assert.match(spoken.at(-1), /commits देखे गए/);
    assert.match(spoken.at(-1), /यह सिर्फ़ पढ़ा गया है/);
    hotFilesStub.enabled = false;
    // Negation refused; neighbours keep their intents.
    await dispatch('do not tell me which files change the most');
    assert.doesNotMatch(spoken.at(-1), /^Hot files/);
    await dispatch('which files changed the most');
    assert.doesNotMatch(spoken.at(-1), /^Hot files \(3 commits/);
    await dispatch('help with hot files');
    assert.match(spoken.at(-1), /Help with git and GitHub/);
    const everything = spoken.slice(spokenFrom).join('\n');
    assert.ok(!everything.includes('.env'), 'secret path never spoken');
  });

  await check('test-names outline reader: outline, count, flags, hindi, negation, neighbours, secret name redacted', async () => {
    FAKE_FILES['/workspace/src/auth.test.ts'] = [
      "describe('auth', () => {",
      "  it('logs in with a good password', () => {});",
      "  it.skip('logs in with SSO', () => {});",
      "  describe('login form', () => {",
      "    it.only('focuses the email field', () => {});",
      "    it('uses api_key=e2e-secret-value-123', () => {});",
      '  });',
      '});',
    ];
    const spokenFrom = spoken.length;
    try {
      await dispatch('open file auth.test.ts');
      await dispatch('what tests are in this file');
      assert.match(spoken.at(-1), /^auth\.test\.ts has 4 tests in 2 suites \(1 skipped, 1 focused with only\)\. Outline: suite "auth": "logs in with a good password"; "logs in with SSO" \(skipped\); suite "login form": "focuses the email field" \(focused with only\);/);
      assert.match(spoken.at(-1), /Warning: a focused only test is present/);
      await dispatch('how many tests are in this file');
      assert.match(spoken.at(-1), /^auth\.test\.ts has 4 tests in 2 suites: 1 skipped, 1 focused with only\./);
      await dispatch('any skipped or focused tests here');
      assert.match(spoken.at(-1), /Focused with only: 1: "focuses the email field"\./);
      assert.match(spoken.at(-1), /Skipped: 1: "logs in with SSO"\./);
      // Hindi ask, Devanagari answer.
      await dispatch('is file mein kaun se tests hain');
      assert.match(spoken.at(-1), /auth\.test\.ts में 4 tests हैं, 2 suites में/);
      assert.match(spoken.at(-1), /चेतावनी: focused \(only\) test मौजूद है/);
      // Negation refused; neighbours keep their intents.
      await dispatch('do not outline the tests in this file');
      assert.doesNotMatch(spoken.at(-1), /^auth\.test\.ts has 4 tests/);
      await dispatch('which files have no tests');
      assert.doesNotMatch(spoken.at(-1), /Outline: suite "auth"/);
      await dispatch('help with test names');
      assert.match(spoken.at(-1), /Help with running and testing/);
      const everything = spoken.slice(spokenFrom).join('\n');
      assert.ok(!everything.includes('e2e-secret-value-123'), 'secret in a test name never spoken');
    } finally {
      delete FAKE_FILES['/workspace/src/auth.test.ts'];
    }
  });


  await check("what's new discoverability: tour, area, surprise, hindi, negation, neighbours", async () => {
    await dispatch("what's new");
    assert.match(spoken.at(-1), /^There are 19 new capabilities across 6 areas\. For testing: /);
    assert.match(spoken.at(-1), /Try saying: "what tests are in this file"\./);
    assert.match(spoken.at(-1), /And 7 more in config files, planning\. Say "what's new for config" to hear those\.$/);
    await dispatch('what can you do that is new for testing');
    assert.match(spoken.at(-1), /^There are 3 new capabilities for testing: /);
    assert.match(spoken.at(-1), /"which files have no tests"/);
    await dispatch("what's new for cooking");
    assert.match(spoken.at(-1), /^I don't have a "cooking" area\. The areas are: testing, git, reading, errors, config, planning\./);
    await dispatch('surprise me with a command');
    assert.match(spoken.at(-1), /^Today's surprise command, from (testing|git|reading code|errors|config files|planning): /);
    assert.match(spoken.at(-1), /Try saying: "/);
    // Hindi ask, Devanagari answer, example verbatim.
    await dispatch('kya naya hai');
    assert.match(spoken.at(-1), /^कुल 19 नई क्षमताएँ हैं/);
    assert.match(spoken.at(-1), /"what tests are in this file"/);
    await dispatch('testing ke liye kya naya hai');
    assert.match(spoken.at(-1), /testing में 3 नई क्षमताएँ हैं/);
    // Negation refused; neighbours keep their intents.
    await dispatch('do not tell me what is new');
    assert.doesNotMatch(spoken.at(-1), /^There are 19 new capabilities/);
    await dispatch("what's new in the latest version");
    assert.doesNotMatch(spoken.at(-1), /^There are 19 new capabilities/);
    await dispatch('what can you do');
    assert.match(spoken.at(-1), /^I can help with:/);
    await dispatch('help with whats new');
    assert.match(spoken.at(-1), /Help with voice and your own commands/);
  });


  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
