/**
 * Performance bench for the hot paths a blind user waits on:
 * activation (module load), voice-command parsing, workspace index
 * build/search, file/symbol matching, and readback text splitting.
 *
 * Run after `npm run compile`:  node test/bench.cjs
 * Prints median ms per case over several rounds. No assertions —
 * compare before/after a change on the same machine. Synthetic data
 * is deterministic so runs are comparable.
 */
'use strict';
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const OUT = path.join(__dirname, '..', 'out');

// --- child mode: time one fresh require (activation cost) -----------------
if (process.argv[2] === '--require') {
  // Stub only 'vscode' (absent outside the host); every other module,
  // including @gradium/sdk and node-record-lpcm16, loads for real.
  const Module = require('node:module');
  const orig = Module._load;
  const stub = new Proxy(function () {}, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => '' : stub),
    apply: () => stub,
    construct: () => ({}),
  });
  Module._load = function (req, ...rest) {
    if (req === 'vscode') return stub;
    return orig.call(this, req, ...rest);
  };
  const t0 = process.hrtime.bigint();
  require(path.join(OUT, process.argv[3]));
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  const loaded = Object.keys(require.cache).filter((f) => f.includes('/out/')).length;
  console.log(JSON.stringify({ ms, loaded }));
  process.exit(0);
}

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** Time `fn` (run `iters` times per round), median of 5 rounds, ms/iter. */
function bench(name, iters, fn) {
  fn(); // warm up JIT / caches the way a second spoken command would
  const rounds = [];
  for (let r = 0; r < 5; r++) {
    const t0 = process.hrtime.bigint();
    for (let i = 0; i < iters; i++) fn(i);
    rounds.push(Number(process.hrtime.bigint() - t0) / 1e6 / iters);
  }
  const ms = median(rounds);
  console.log(`${name.padEnd(52)} ${ms.toFixed(3)} ms/op`);
  return ms;
}

function benchRequire(name, mod) {
  const runs = [];
  let loaded = 0;
  for (let i = 0; i < 5; i++) {
    const r = spawnSync(process.execPath, [__filename, '--require', mod], {
      encoding: 'utf8',
    });
    if (r.status !== 0) {
      console.log(`${name.padEnd(52)} FAILED: ${r.stderr.split('\n')[0]}`);
      return;
    }
    const parsed = JSON.parse(r.stdout.trim());
    runs.push(parsed.ms);
    loaded = parsed.loaded;
  }
  console.log(
    `${name.padEnd(52)} ${median(runs).toFixed(1)} ms (${loaded} out/ modules)`,
  );
}

// --- deterministic synthetic workspace ------------------------------------
function makeFiles(nFiles, nLines) {
  const files = [];
  for (let f = 0; f < nFiles; f++) {
    const lines = [`/** Module ${f} handling login and session tokens. */`];
    for (let l = 1; l < nLines; l++) {
      if (l % 20 === 0) lines.push(`export function handler${f}_${l}(user) { return user; }`);
      else if (l % 50 === 0) lines.push(`export class Service${f}_${l} {}`);
      else lines.push(`const value${l} = compute${l}(input${l}) + ${l};`);
    }
    files.push({ path: `src/module${f}/file${f}.ts`, content: lines.join('\n') });
  }
  return files;
}

console.log('== activation: fresh require (vscode stubbed) ==');
benchRequire('require parser', 'parser.js');
benchRequire('require extension (activation graph)', 'extension.js');

const { parseVoiceCommand } = require(path.join(OUT, 'parser.js'));
const codebase = require(path.join(OUT, 'codebase.js'));
const retrieval = require(path.join(OUT, 'retrieval.js'));
const fileExplorer = require(path.join(OUT, 'fileExplorer.js'));
const symbolNav = require(path.join(OUT, 'symbolNavPure.js'));
const { splitSpokenText } = require(path.join(OUT, 'spoken.js'));
const { formatHelp } = require(path.join(OUT, 'help.js'));

console.log('\n== parser: parseVoiceCommand ==');
for (const phrase of [
  'save',
  'open file auth',
  'go to line forty two',
  'continue reading',
  'सहेजो',
  'save karo',
  'what works offline',
  'flibberty gibbet wobble',
  'dictate const total equals price times quantity plus tax',
]) {
  bench(`parse "${phrase}"`, 2000, () => parseVoiceCommand(phrase));
}
bench('parse unknown with 20 macros', 2000, () =>
  parseVoiceCommand(
    'flibberty gibbet wobble',
    Array.from({ length: 20 }, (_, i) => ({ phrase: `macro ${i}`, steps: ['save'] })),
  ),
);

console.log('\n== index: build + search (500 files x 200 lines) ==');
const files = makeFiles(500, 200);
bench('buildWorkspaceIndex 500 files', 3, () => codebase.buildWorkspaceIndex(files));
const index = codebase.buildWorkspaceIndex(files);
console.log(`  (index entries: ${index.length})`);
bench('searchIndex "login session"', 200, () =>
  codebase.searchIndex(index, 'where do we handle login session'),
);
bench('searchIndex no match', 200, () => codebase.searchIndex(index, 'zebra quantum'));

const docs = files.slice(0, 200).map((f, i) => ({
  id: f.path,
  title: `file${i}.ts`,
  text: f.content,
}));
bench('retrieve over 200 docs', 3, () => retrieval.retrieve('login session token', docs));

console.log('\n== matching: files / symbols ==');
const paths = [];
for (let i = 0; i < 5000; i++) paths.push(`src/module${i % 100}/component${i}.tsx`);
paths.push('src/auth.ts');
bench('rankFileMatches 5001 paths "auth"', 50, () =>
  fileExplorer.rankFileMatches('auth', paths),
);
bench('rankFileMatches 5001 paths "componnt42" (typo)', 50, () =>
  fileExplorer.rankFileMatches('componnt42', paths),
);
const symbols = Array.from({ length: 2000 }, (_, i) => ({
  name: `handler${i}`,
  kindLabel: 'function',
  line: i + 1,
}));
bench('findSymbolMatches 2000 symbols', 200, () =>
  symbolNav.findSymbolMatches(symbols, 'handler1999'),
);
const bigLines = makeFiles(1, 5000)[0].content.split('\n');
bench('scanSymbolsFromLines 5000 lines', 50, () =>
  symbolNav.scanSymbolsFromLines(bigLines),
);

console.log('\n== readback: splitSpokenText / help ==');
const manyLines = Array.from(
  { length: 5000 },
  (_, i) => `Line ${i}: const value = compute(input) + ${i};`,
).join('\n');
bench('splitSpokenText 5000 lines', 20, () => splitSpokenText(manyLines));
const oneHugeLine = 'word '.repeat(40000); // minified file read aloud
bench('splitSpokenText one 200KB line', 5, () => splitSpokenText(oneHugeLine));
bench('formatHelp()', 1000, () => formatHelp());
bench('formatHelp("git")', 1000, () => formatHelp('git'));
