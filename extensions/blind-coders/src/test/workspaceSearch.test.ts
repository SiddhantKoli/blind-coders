/**
 * Workspace-search pure tests — plain node:test, no VS Code host.
 * The matcher, the safety refusals (secret / binary / generated /
 * oversized), both caps, the spoken formatters in English and
 * Hindi, and result stepping. Phrase parsing lives in
 * workspaceSearchVoice.test.ts; dispatch in simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSearchResultLanding,
  formatWorkspaceSearchResults,
  isWorkspaceSearchablePath,
  looksBinaryText,
  resolveSearchResultStep,
  searchWorkspaceFiles,
  WS_SEARCH_MAX_FILE_CHARS,
  type WsSearchFile,
} from '../workspaceSearchPure';

const FILES: WsSearchFile[] = [
  { path: 'src/index.ts', lines: ['import { login } from "./auth";', 'login("sid");'] },
  { path: 'README.md', lines: ['# Demo', 'Login signs the user in.', 'Call login later.'] },
  { path: 'src/auth.js', lines: ['function login(user) {', '  return token;', '}'] },
  { path: 'src/math.js', lines: ['function add(a, b) { return a + b; }'] },
];

test('literal case-insensitive search with per-file counts in path order', () => {
  const result = searchWorkspaceFiles(FILES, 'login');
  assert.equal(result.matches.length, 5);
  assert.deepEqual(result.perFile, [
    { file: 'README.md', count: 2 },
    { file: 'src/auth.js', count: 1 },
    { file: 'src/index.ts', count: 2 },
  ]);
  assert.equal(result.filesScanned, 4);
  assert.equal(result.filesSkipped, 0);
  assert.equal(result.truncatedMatches, false);
  assert.equal(result.truncatedFiles, false);
  // Walking order is file, then position; result 3 is auth.js line 1.
  assert.equal(result.matches[2].file, 'src/auth.js');
  assert.equal(result.matches[2].line, 0);
  // Literal, never regex: "l.gin" matches nothing, "login(" is text.
  assert.equal(searchWorkspaceFiles(FILES, 'l.gin').matches.length, 0);
  assert.equal(searchWorkspaceFiles(FILES, 'login(').matches.length, 2);
  assert.equal(searchWorkspaceFiles(FILES, '  ').matches.length, 0);
});

test('secret, binary, generated and oversized files are never searched', () => {
  for (const path of [
    '.env',
    '.env.local',
    'config/credentials.json',
    'secrets.yaml',
    'certs/server.pem',
    'keys/private.key',
    '.ssh/id_rsa',
    'service-account-key.json',
    'node_modules/pkg/index.js',
    'src/node_modules/x.ts',
    '.git/config',
    'dist/bundle.js',
    'out/extension.js',
    'media/icon.png',
    'lib/native.wasm',
  ]) {
    assert.equal(isWorkspaceSearchablePath(path), false, path);
  }
  for (const path of ['src/auth.ts', 'README.md', '.gitignore', 'src/app.dart', 'Makefile']) {
    assert.equal(isWorkspaceSearchablePath(path), true, path);
  }
  const result = searchWorkspaceFiles(
    [
      { path: '.env', lines: ['login=secretvalue'] },
      { path: 'node_modules/x.js', lines: ['login'] },
      { path: 'big.txt', lines: ['x'.repeat(WS_SEARCH_MAX_FILE_CHARS + 1), 'login'] },
      { path: 'fake.txt', lines: ['login\0binary'] },
      { path: 'src/ok.js', lines: ['login'] },
    ],
    'login',
  );
  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].file, 'src/ok.js');
  assert.equal(result.filesSkipped, 4);
  assert.equal(looksBinaryText('plain text'), false);
  assert.equal(looksBinaryText('a\0b'), true);
});

test('match cap and file cap stop the scan and are reported', () => {
  const many: WsSearchFile[] = [
    { path: 'a.txt', lines: ['login login login'] },
    { path: 'b.txt', lines: ['login'] },
  ];
  const capped = searchWorkspaceFiles(many, 'login', { maxMatches: 2 });
  assert.equal(capped.matches.length, 2);
  assert.equal(capped.truncatedMatches, true);
  assert.deepEqual(capped.perFile, [{ file: 'a.txt', count: 2 }]);

  const fileCapped = searchWorkspaceFiles(FILES, 'login', { maxFiles: 2 });
  assert.equal(fileCapped.filesScanned, 2);
  assert.equal(fileCapped.truncatedFiles, true);
  // Only the first two files in path order were searched.
  assert.deepEqual(
    fileCapped.perFile.map((f) => f.file),
    ['README.md', 'src/auth.js'],
  );
});

test('spoken answer: total, capped per-file counts, partial honesty', () => {
  const result = searchWorkspaceFiles(FILES, 'login');
  const spoken = formatWorkspaceSearchResults({ query: 'login', result });
  assert.match(spoken, /^5 matches for login in 3 files: README\.md \(2\), src\/auth\.js \(1\), src\/index\.ts \(2\)\./);
  assert.match(spoken, /go to search result 1/);

  const none = formatWorkspaceSearchResults({
    query: 'zzz',
    result: searchWorkspaceFiles(FILES, 'zzz'),
  });
  assert.match(none, /^No matches for zzz in the project\./);

  const capped = formatWorkspaceSearchResults({
    query: 'login',
    result: searchWorkspaceFiles(FILES, 'login', { maxMatches: 2 }),
  });
  assert.match(capped, /^at least 2 matches/);
  assert.match(capped, /stopped at \d+ matches, so there may be more/);

  const partial = formatWorkspaceSearchResults({
    query: 'login',
    result: searchWorkspaceFiles(FILES, 'login', { maxFiles: 2 }),
  });
  assert.match(partial, /^at least 3 matches/);
  assert.match(partial, /Only the first 2 files were scanned, so this is a partial result/);

  // More files than are named: the rest are counted, not listed.
  const wide: WsSearchFile[] = Array.from({ length: 8 }, (_, i) => ({
    path: `f${i}.txt`,
    lines: ['login'],
  }));
  const wideSpoken = formatWorkspaceSearchResults({
    query: 'login',
    result: searchWorkspaceFiles(wide, 'login'),
  });
  assert.match(wideSpoken, /in 8 files: f0\.txt \(1\), f1\.txt \(1\), f2\.txt \(1\), f3\.txt \(1\), f4\.txt \(1\), and 3 more files\./);
});

test('hindi spoken answer and landing', () => {
  const result = searchWorkspaceFiles(FILES, 'login');
  const spoken = formatWorkspaceSearchResults({
    query: 'login',
    result,
    language: 'hi',
  });
  assert.match(spoken, /पूरे प्रोजेक्ट में login के 5 matches 3 files में मिले/);
  assert.match(spoken, /अगला search result/);
  const landing = formatSearchResultLanding({
    query: 'login',
    match: result.matches[2],
    index: 2,
    total: 5,
    language: 'hi',
  });
  assert.match(landing, /login का search result 3 \/ 5, src\/auth\.js, लाइन 1/);
  assert.match(landing, /function login\(user\)/);
});

test('result stepping: number, next/previous wrap, out of range refused', () => {
  assert.deepEqual(resolveSearchResultStep(5, undefined, { kind: 'number', number: 3 }), {
    index: 2, total: 5, wrapped: false,
  });
  assert.equal(resolveSearchResultStep(5, undefined, { kind: 'number', number: 6 }), undefined);
  assert.equal(resolveSearchResultStep(5, undefined, { kind: 'number', number: 0 }), undefined);
  assert.deepEqual(resolveSearchResultStep(5, undefined, { kind: 'next' }), {
    index: 0, total: 5, wrapped: false,
  });
  assert.deepEqual(resolveSearchResultStep(5, 4, { kind: 'next' }), {
    index: 0, total: 5, wrapped: true,
  });
  assert.deepEqual(resolveSearchResultStep(5, 0, { kind: 'previous' }), {
    index: 4, total: 5, wrapped: true,
  });
  assert.deepEqual(resolveSearchResultStep(5, undefined, { kind: 'previous' }), {
    index: 4, total: 5, wrapped: false,
  });
  assert.equal(resolveSearchResultStep(0, undefined, { kind: 'next' }), undefined);
});

test('english landing speaks file, line, column and preview', () => {
  const result = searchWorkspaceFiles(FILES, 'login');
  const landing = formatSearchResultLanding({
    query: 'login',
    match: result.matches[3],
    index: 3,
    total: 5,
  });
  assert.match(
    landing,
    /^Search result 4 of 5 for login, src\/index\.ts, line 1, column 10: import \{ login \} from "\.\/auth";\./,
  );
  assert.match(landing, /next search result or previous search result/);
});
