/**
 * Voice file explorer pure-logic tests — plain node:test, no VS Code
 * host. Fuzzy matching, spoken-path normalisation, path safety,
 * recent-files storage shape and spoken list formatting.
 * Run with: npm run test:unit (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatAmbiguousFiles,
  formatEntryList,
  formatRecentFiles,
  isFileOperationExpired,
  isProtectedPath,
  normalizeFileQuery,
  normalizeSpokenFileName,
  rankFileMatches,
  removeRecentFile,
  renameTargetPath,
  resolveFileMatch,
  resolveRankedFileMatch,
  sanitizeRecentFiles,
  scoreFileMatch,
  upsertRecentFile,
  validateRelativeFilePath,
} from '../fileExplorer';
import type { FileEntry, RecentFile } from '../fileExplorer';

const PATHS = [
  'src/auth.js',
  'src/auth.test.js',
  'src/index.ts',
  'src/math.js',
  'src/user-card.tsx',
  'README.md',
  'package.json',
  'docs/guide.md',
];

test('fuzzy open: exact stem beats a longer sibling name', () => {
  assert.deepEqual(resolveFileMatch('auth', PATHS), {
    kind: 'found',
    path: 'src/auth.js',
    score: 920,
  });
  assert.equal(resolveFileMatch('auth.js', PATHS).kind, 'found');
  assert.equal(
    (resolveFileMatch('auth test', PATHS) as { path?: string }).path,
    'src/auth.test.js',
  );
});

test('fuzzy open: spoken forms find the real file', () => {
  const found = (query: string) =>
    (resolveFileMatch(query, PATHS) as { path?: string }).path;
  assert.equal(found('read me'), 'README.md');
  assert.equal(found('readme'), 'README.md');
  assert.equal(found('auth js'), 'src/auth.js');
  assert.equal(found('auth dot js'), 'src/auth.js');
  assert.equal(found('usercard'), 'src/user-card.tsx');
  assert.equal(found('user card'), 'src/user-card.tsx');
  assert.equal(found('package'), 'package.json');
  assert.equal(found('src auth'), 'src/auth.js');
  assert.equal(found('src slash index dot ts'), 'src/index.ts');
  assert.equal(found('guide'), 'docs/guide.md');
});

test('fuzzy open: partial names and typos still land', () => {
  const found = (query: string) =>
    (resolveFileMatch(query, PATHS) as { path?: string }).path;
  assert.equal(found('ucard'), 'src/user-card.tsx');
  assert.equal(found('auht'), 'src/auth.js');
  assert.equal(found('aut'), 'src/auth.js');
  assert.equal(found('math'), 'src/math.js');
});

test('fuzzy open: equal matches are ambiguous, never guessed', () => {
  const paths = [...PATHS, 'lib/index.ts'];
  const resolution = resolveFileMatch('index', paths);
  assert.equal(resolution.kind, 'ambiguous');
  if (resolution.kind === 'ambiguous') {
    assert.deepEqual(
      resolution.candidates.map((c) => c.path).sort(),
      ['lib/index.ts', 'src/index.ts'],
    );
    assert.match(
      formatAmbiguousFiles('index', resolution.candidates),
      /More than one file matches "index": .*index\.ts.*index\.ts/,
    );
  }
  // The fuller spoken name resolves the ambiguity.
  assert.equal(
    (resolveFileMatch('lib slash index', paths) as { path?: string }).path,
    'lib/index.ts',
  );
});

test('fuzzy open: no match is missing, with a suggestion when close', () => {
  assert.deepEqual(resolveFileMatch('zzzzzz', PATHS), { kind: 'missing' });
  const weak = resolveFileMatch('authx', PATHS);
  assert.equal(weak.kind, 'found');
  assert.equal(scoreFileMatch('', 'src/auth.js'), 0);
  assert.equal(rankFileMatches('zzzzzz', PATHS).length, 0);
});

test('normalizeFileQuery joins spoken dots, slashes and extensions', () => {
  assert.equal(normalizeFileQuery('Auth dot JS'), 'auth.js');
  assert.equal(normalizeFileQuery('src slash auth'), 'src/auth');
  assert.equal(normalizeFileQuery('auth js'), 'auth.js');
  assert.equal(normalizeFileQuery('"package.json"'), 'package.json');
  assert.equal(normalizeFileQuery('read me'), 'read me');
});

test('normalizeSpokenFileName builds a real path from speech', () => {
  assert.equal(
    normalizeSpokenFileName('src slash utils slash helper dot ts'),
    'src/utils/helper.ts',
  );
  assert.equal(normalizeSpokenFileName('my notes dot md'), 'my-notes.md');
  assert.equal(normalizeSpokenFileName('notes md'), 'notes.md');
  assert.equal(
    normalizeSpokenFileName('user underscore card dot tsx'),
    'user_card.tsx',
  );
  assert.equal(normalizeSpokenFileName('notes.md'), 'notes.md');
  assert.equal(normalizeSpokenFileName('LICENSE'), 'license');
});

test('validateRelativeFilePath accepts project paths', () => {
  assert.deepEqual(validateRelativeFilePath('notes.md'), {
    ok: true,
    path: 'notes.md',
  });
  assert.deepEqual(validateRelativeFilePath('src/utils/helper.ts'), {
    ok: true,
    path: 'src/utils/helper.ts',
  });
  assert.deepEqual(validateRelativeFilePath('.gitignore'), {
    ok: true,
    path: '.gitignore',
  });
  assert.deepEqual(validateRelativeFilePath('My Notes.md'), {
    ok: true,
    path: 'My Notes.md',
  });
});

test('validateRelativeFilePath refuses escapes and unsafe names', () => {
  const refused = (path: string) => {
    const result = validateRelativeFilePath(path);
    assert.equal(result.ok, false, path);
    return result.ok ? '' : result.error;
  };
  assert.match(refused('../secret.txt'), /leave this project/);
  assert.match(refused('src/../../secret.txt'), /leave this project/);
  assert.match(refused('/etc/passwd'), /outside this project/);
  assert.match(refused('C:/windows/evil.txt'), /outside this project/);
  assert.match(refused('~/notes.md'), /outside this project/);
  assert.match(refused(''), /need a file name/);
  assert.match(refused('bad<name>.txt'), /cannot use/);
  assert.match(refused('trailing.'), /Windows does not allow/);
  assert.match(refused('CON.txt'), /reserved Windows name/);
  assert.match(refused('nul'), /reserved Windows name/);
  assert.match(refused('.git/config'), /\.git or node_modules/);
  assert.match(refused('node_modules/pkg/index.js'), /node_modules/);
  assert.equal(isProtectedPath('src/.git/HEAD'), true);
  assert.equal(isProtectedPath('src/auth.js'), false);
});

test('renameTargetPath stays in folder and keeps the extension', () => {
  assert.equal(renameTargetPath('src/auth.js', 'login'), 'src/login.js');
  assert.equal(renameTargetPath('src/auth.js', 'login.ts'), 'src/login.ts');
  assert.equal(renameTargetPath('README.md', 'notes'), 'notes.md');
  assert.equal(
    renameTargetPath('src/auth.js', 'lib/login'),
    'lib/login',
  );
  assert.equal(renameTargetPath('LICENSE', 'COPYING'), 'COPYING');
});

const ENTRIES: FileEntry[] = [
  { name: 'auth.js', relativePath: 'src/auth.js', kind: 'file' },
  { name: 'utils', relativePath: 'src/utils', kind: 'folder' },
  { name: 'index.ts', relativePath: 'src/index.ts', kind: 'file' },
];

test('formatEntryList counts first, folders before files', () => {
  const spoken = formatEntryList({ folderLabel: 'src', entries: ENTRIES });
  assert.match(spoken, /^src has 1 folder and 2 files: folder utils, auth\.js, index\.ts\./);
  assert.match(spoken, /open file, then a name/);
});

test('formatEntryList filters, caps and reports skipped folders', () => {
  assert.match(
    formatEntryList({ folderLabel: 'src', entries: ENTRIES, only: 'folders' }),
    /^src has 1 folder: folder utils\./,
  );
  assert.match(
    formatEntryList({ folderLabel: 'src', entries: ENTRIES, only: 'files' }),
    /^src has 2 files: auth\.js, index\.ts\./,
  );
  const many: FileEntry[] = Array.from({ length: 35 }, (_, i) => ({
    name: `file${i}.js`,
    relativePath: `file${i}.js`,
    kind: 'file' as const,
  }));
  const capped = formatEntryList({
    folderLabel: 'the project root',
    entries: many,
    skipped: ['.git', 'node_modules'],
  });
  assert.match(capped, /35 files/);
  assert.match(capped, /And 15 more/);
  assert.match(capped, /Skipping \.git and node_modules\./);
  assert.equal(
    formatEntryList({ folderLabel: 'docs', entries: [] }),
    'docs is empty.',
  );
  assert.match(
    formatEntryList({ folderLabel: 'docs', entries: ENTRIES, only: 'folders' }),
    /1 folder/,
  );
});

test('recent files: sanitize drops junk, upsert dedupes and caps', () => {
  const clean = sanitizeRecentFiles([
    { uri: 'file:///w/src/auth.js', label: 'src/auth.js', at: 10 },
    { uri: 'file:///w/src/auth.js', label: 'src/auth.js', at: 30 },
    { uri: 'file:///w/README.md', label: 'README.md', at: 20 },
    { uri: '', label: 'x', at: 1 },
    { label: 'no uri', at: 1 },
    'junk',
    null,
  ]);
  assert.deepEqual(
    clean.map((entry) => entry.label),
    ['src/auth.js', 'README.md'],
  );
  assert.deepEqual(sanitizeRecentFiles(undefined), []);
  assert.deepEqual(sanitizeRecentFiles('nope'), []);

  let recent: RecentFile[] = [];
  for (let i = 0; i < 25; i++) {
    recent = upsertRecentFile(recent, {
      uri: `file:///w/f${i}.js`,
      label: `f${i}.js`,
      at: i,
    });
  }
  assert.equal(recent.length, 20);
  assert.equal(recent[0].label, 'f24.js');
  recent = upsertRecentFile(recent, {
    uri: 'file:///w/f10.js',
    label: 'f10.js',
    at: 99,
  });
  assert.equal(recent[0].label, 'f10.js');
  assert.equal(recent.filter((e) => e.label === 'f10.js').length, 1);
  assert.equal(
    removeRecentFile(recent, 'file:///w/f10.js')[0].label,
    'f24.js',
  );
});

test('formatRecentFiles numbers the list, most recent first', () => {
  assert.match(formatRecentFiles([]), /No recent files yet/);
  const spoken = formatRecentFiles([
    { uri: 'file:///w/src/auth.js', label: 'src/auth.js', at: 2 },
    { uri: 'file:///w/README.md', label: 'README.md', at: 1 },
  ]);
  assert.match(spoken, /Recent files, most recent first: 1\. src\/auth\.js; 2\. README\.md\./);
});

test('file operation proposals expire', () => {
  assert.equal(isFileOperationExpired(1_000, 1_000 + 60_000), false);
  assert.equal(isFileOperationExpired(1_000, 1_000 + 121_000), true);
});

test('resolveRankedFileMatch matches resolveFileMatch on the same paths', () => {
  const paths = ['src/auth.ts', 'lib/auth.ts', 'src/login.ts'];
  assert.deepEqual(
    resolveRankedFileMatch(rankFileMatches('auth', paths)),
    resolveFileMatch('auth', paths),
  );
  assert.deepEqual(
    resolveRankedFileMatch(rankFileMatches('login', paths)),
    resolveFileMatch('login', paths),
  );
  assert.deepEqual(resolveRankedFileMatch([]), { kind: 'missing' });
});
