/**
 * Codebase index unit tests — plain node:test, no VS Code host.
 * Run with: npm run test:unit   (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkspaceIndex,
  entriesForFile,
  extractDocEntries,
  extractFileSummary,
  extractSymbols,
  formatFileDescription,
  formatRetrievalAnswer,
  isIndexablePath,
  searchIndex,
  summarizeWorkspace,
  tokenize,
  type CodebaseFile,
} from '../codebase';

const FILES: CodebaseFile[] = [
  {
    path: 'src/auth.ts',
    content: [
      '// Handles user sign-in and sessions.',
      'export function login(user: string) {',
      '  return authenticate(user);',
      '}',
      '',
      'export class SessionStore {',
      '  clear() {}',
      '}',
      '',
      'export const logout = () => {',
      '  clearSession();',
      '};',
    ].join('\n'),
  },
  {
    path: 'src/index.ts',
    content: 'import { login } from "./auth";\nlogin("siddhant");\n',
  },
  {
    path: 'README.md',
    content: '# Demo app\n\nA tiny demo workspace for voice tests.\n\n## Login\n\nSign-in lives in auth.ts.\n',
  },
  {
    path: 'src/script.py',
    content: 'def greet(name):\n    return f"hello {name}"\n\nclass Greeter:\n    pass\n',
  },
];

test('tokenize drops stopwords and one-letter words', () => {
  assert.deepEqual(tokenize('where do we handle login'), ['login']);
  assert.deepEqual(tokenize('What does auth do?'), ['auth']);
  assert.deepEqual(tokenize(''), []);
});

test('isIndexablePath skips generated and binary paths', () => {
  assert.equal(isIndexablePath('src/auth.ts'), true);
  assert.equal(isIndexablePath('README.md'), true);
  assert.equal(isIndexablePath('node_modules/foo/index.js'), false);
  assert.equal(isIndexablePath('src/node_modules/x.ts'), false);
  assert.equal(isIndexablePath('out/extension.js'), false);
  assert.equal(isIndexablePath('dist/bundle.js'), false);
  assert.equal(isIndexablePath('.git/config'), false);
  assert.equal(isIndexablePath('media/icon.png'), false);
  assert.equal(isIndexablePath('build/output.exe'), false);
});

test('extractSymbols finds functions, classes, arrow functions and Python defs', () => {
  const auth = extractSymbols('src/auth.ts', FILES[0].content.split('\n'));
  assert.deepEqual(
    auth.map((s) => `${s.name}@${s.line}`),
    ['login@2', 'SessionStore@6', 'logout@10'],
  );
  assert.equal(auth[0].summary, 'function login');
  assert.equal(auth[1].summary, 'class SessionStore');
  const py = extractSymbols('src/script.py', FILES[3].content.split('\n'));
  assert.deepEqual(
    py.map((s) => `${s.name}@${s.line}`),
    ['greet@1', 'Greeter@4'],
  );
});

test('extractFileSummary uses the leading comment, or the first code line', () => {
  assert.equal(
    extractFileSummary('src/auth.ts', FILES[0].content.split('\n')),
    'Handles user sign-in and sessions.',
  );
  assert.equal(
    extractFileSummary('src/index.ts', FILES[1].content.split('\n')),
    'login("siddhant");',
  );
  assert.equal(
    extractFileSummary('README.md', FILES[2].content.split('\n')),
    'Demo app',
  );
});

test('extractDocEntries lists Markdown headings with their paragraph', () => {
  const docs = extractDocEntries('README.md', FILES[2].content.split('\n'));
  assert.deepEqual(
    docs.map((d) => `${d.name}@${d.line}`),
    ['Demo app@1', 'Login@5'],
  );
  assert.equal(docs[0].summary, 'A tiny demo workspace for voice tests.');
  assert.equal(docs[1].summary, 'Sign-in lives in auth.ts.');
});

test('buildWorkspaceIndex indexes files, symbols and doc headings', () => {
  const index = buildWorkspaceIndex([
    ...FILES,
    { path: 'node_modules/x/index.js', content: 'function hidden() {}' },
  ]);
  assert.equal(index.filter((e) => e.kind === 'file').length, 4);
  assert.equal(index.filter((e) => e.kind === 'symbol').length, 5);
  assert.equal(index.filter((e) => e.kind === 'doc').length, 2);
  assert.equal(
    index.some((e) => e.name === 'hidden'),
    false,
  );
});

test('searchIndex ranks the login symbol first for a login question', () => {
  const index = buildWorkspaceIndex(FILES);
  const hits = searchIndex(index, 'where do we handle login');
  assert.ok(hits.length > 0);
  assert.equal(hits[0].entry.name, 'login');
  assert.equal(hits[0].entry.kind, 'symbol');
  assert.equal(hits[0].entry.path, 'src/auth.ts');
  assert.equal(hits[0].entry.line, 2);
});

test('searchIndex finds the README section for a doc question', () => {
  const index = buildWorkspaceIndex(FILES);
  const hits = searchIndex(index, 'how does login work');
  assert.ok(hits.some((h) => h.entry.kind === 'doc' && h.entry.name === 'Login'));
});

test('searchIndex returns nothing when nothing matches', () => {
  const index = buildWorkspaceIndex(FILES);
  assert.deepEqual(searchIndex(index, 'quantum flux capacitors'), []);
  assert.deepEqual(searchIndex(index, 'where do we'), []);
});

test('formatRetrievalAnswer names the top hit and the go-there follow-up', () => {
  const index = buildWorkspaceIndex(FILES);
  const hits = searchIndex(index, 'where do we handle login');
  const answer = formatRetrievalAnswer('where do we handle login', hits);
  assert.match(answer, /Found in auth\.ts, line 2 — function login\./);
  assert.match(answer, /Say go there to jump to it\./);
});

test('formatRetrievalAnswer says plainly when nothing matches', () => {
  const answer = formatRetrievalAnswer('quantum flux capacitors', []);
  assert.match(answer, /couldn't find anything about quantum flux capacitors/);
  assert.match(answer, /walk me through this repo/);
});

test('formatFileDescription lists a file summary and its symbols', () => {
  const index = buildWorkspaceIndex(FILES);
  const { fileEntry, symbols } = entriesForFile(index, 'src/auth.ts');
  assert.ok(fileEntry);
  const text = formatFileDescription(fileEntry, symbols);
  assert.match(text, /^auth\.ts — Handles user sign-in and sessions\./);
  assert.match(text, /function login, line 2/);
  assert.match(text, /class SessionStore, line 6/);
  assert.match(text, /function logout, line 10/);
});

test('summarizeWorkspace tours the repo with counts, folders and README', () => {
  const index = buildWorkspaceIndex(FILES);
  const tour = summarizeWorkspace(index);
  assert.match(tour, /4 files and 5 symbols/);
  assert.match(tour, /src \(3 files\)/);
  assert.match(tour, /The readme says: Demo app/);
  assert.match(tour, /where do we handle login/);
});

test('summarizeWorkspace says so for an empty workspace', () => {
  assert.match(summarizeWorkspace([]), /looks empty/);
});

test('isIndexablePath never indexes secret-bearing files', () => {
  assert.equal(isIndexablePath('.env'), false);
  assert.equal(isIndexablePath('.env.local.json'), false);
  assert.equal(isIndexablePath('config/credentials.json'), false);
  assert.equal(isIndexablePath('secrets.yaml'), false);
  assert.equal(isIndexablePath('service-account-key.json'), false);
  assert.equal(isIndexablePath('src/auth.ts'), true);
  // Windows separators must not dodge the directory exclusions.
  assert.equal(isIndexablePath('src\\node_modules\\pkg\\index.js'), false);
});

test('searchIndex clamps a non-positive limit and dedupes query tokens', () => {
  const index = buildWorkspaceIndex([
    { path: 'src/auth.ts', content: '// Login handling\nexport function login() {}' },
  ]);
  assert.deepEqual(searchIndex(index, 'login', 0), []);
  assert.deepEqual(searchIndex(index, 'login', -1), []);
  const once = searchIndex(index, 'login');
  const twice = searchIndex(index, 'login login login');
  assert.equal(twice[0].score, once[0].score);
});

test('buildWorkspaceIndex reuses unchanged files, never stale ones', () => {
  const v1 = [{ path: 'src/cacheprobe.ts', content: 'export function alpha() {}' }];
  const first = buildWorkspaceIndex(v1);
  const second = buildWorkspaceIndex([
    { path: 'src/cacheprobe.ts', content: 'export function alpha() {}' },
  ]);
  assert.deepEqual(second, first);
  const changed = buildWorkspaceIndex([
    { path: 'src/cacheprobe.ts', content: 'export function beta() {}' },
  ]);
  assert.ok(changed.some((e) => e.name === 'beta'));
  assert.ok(!changed.some((e) => e.name === 'alpha'));
});

test('searchIndex top-k keeps score/path/line order with ties', () => {
  const files = Array.from({ length: 20 }, (_, i) => ({
    path: `src/mod${String(i).padStart(2, '0')}/login.ts`,
    content: 'export function login() {}',
  }));
  const idx = buildWorkspaceIndex(files);
  const hits = searchIndex(idx, 'login', 3);
  assert.equal(hits.length, 3);
  assert.deepEqual(
    hits.map((h) => h.entry.path),
    [...hits.map((h) => h.entry.path)].sort(),
  );
  assert.ok(hits.every((h) => h.score === hits[0].score));
});
