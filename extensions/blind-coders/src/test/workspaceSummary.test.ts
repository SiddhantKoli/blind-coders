/**
 * Workspace-summary pure-logic + phrase tests — plain node:test,
 * no VS Code host. Run with: npm run test:unit (after compile).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countLines,
  formatWorkspaceSummary,
  isScannableSummaryPath,
  isTestFile,
  languageForPath,
  parseDependencyManifest,
  summarizeFiles,
} from '../workspaceSummaryPure';
import type { WorkspaceSummaryInput } from '../workspaceSummaryPure';
import { parseVoiceCommand } from '../parser';

const FILES = [
  {
    path: 'src/auth.ts',
    content: [
      'export function login(user: string) {',
      '  // TODO: check token expiry',
      '  return user;',
      '}',
    ].join('\n'),
  },
  {
    path: 'src/auth.test.ts',
    content: 'test("login", () => {});\n// FIXME: flaky\n',
  },
  { path: 'src/app.py', content: 'def main():\n    pass\n' },
  { path: 'README.md', content: '# Demo\n\nHello.\n' },
];

function input(
  extra: Partial<WorkspaceSummaryInput> = {},
): WorkspaceSummaryInput {
  return {
    folderName: 'demo',
    files: FILES,
    errors: 2,
    warnings: 1,
    filesWithErrors: 1,
    branch: 'feature-x',
    branchState: 'branch',
    dependencies: parseDependencyManifest(
      'package.json',
      JSON.stringify({
        name: 'demo-app',
        dependencies: { react: '^19.0.0', lodash: '^4.0.0' },
        devDependencies: { typescript: '^5.0.0' },
        scripts: { test: 'node --test' },
      }),
    ),
    ...extra,
  };
}

test('language detection by extension and special filename', () => {
  assert.equal(languageForPath('src/auth.ts'), 'TypeScript');
  assert.equal(languageForPath('lib/main.dart'), 'Dart');
  assert.equal(languageForPath('Dockerfile'), 'Dockerfile');
  assert.equal(languageForPath('go.mod'), 'Go');
  assert.equal(languageForPath('photo.png'), undefined);
  assert.equal(languageForPath('archive'), undefined);
});

test('scan filter skips generated, lockfile, binary and secret paths', () => {
  for (const ok of ['src/a.ts', 'README.md', 'lib/main.dart', 'go.mod']) {
    assert.equal(isScannableSummaryPath(ok), true, ok);
  }
  for (const bad of [
    'node_modules/react/index.js',
    'out/extension.js',
    'dist/bundle.js',
    'package-lock.json',
    'yarn.lock',
    'src/app.min.js',
    'src/app.js.map',
    'assets/logo.png',
    '.env',
    '.env.local',
    'config/credentials.json',
    'id_rsa',
  ]) {
    assert.equal(isScannableSummaryPath(bad), false, bad);
  }
});

test('test files are recognised across ecosystems, sources are not', () => {
  for (const yes of [
    'src/auth.test.ts',
    'src/auth.spec.js',
    'test/auth_test.go',
    'tests/test_auth.py',
    'src/__tests__/auth.js',
    'conftest.py',
    'spec/auth_spec.rb'.replace('_spec.rb', '.spec.rb'),
  ]) {
    assert.equal(isTestFile(yes), true, yes);
  }
  for (const no of ['src/auth.ts', 'src/latest.ts', 'src/contest.py', 'README.md']) {
    assert.equal(isTestFile(no), false, no);
  }
});

test('line counting: trailing newline, blank lines, empty file', () => {
  assert.deepEqual(countLines(''), { lines: 0, nonEmpty: 0 });
  assert.deepEqual(countLines('a\nb\n'), { lines: 2, nonEmpty: 2 });
  assert.deepEqual(countLines('a\n\n  \nb'), { lines: 4, nonEmpty: 2 });
  assert.deepEqual(countLines('a\r\nb\r\n'), { lines: 2, nonEmpty: 2 });
});

test('summarizeFiles counts languages, lines, TODOs, tests, largest', () => {
  const stats = summarizeFiles(FILES);
  assert.equal(stats.fileCount, 4);
  assert.equal(stats.totalLines, 11);
  assert.equal(stats.nonEmptyLines, 10);
  assert.equal(stats.todoCount, 1);
  assert.equal(stats.fixmeCount, 1);
  assert.equal(stats.testFileCount, 1);
  assert.deepEqual(stats.largestFile, { path: 'src/auth.ts', lines: 4 });
  // TypeScript first (most lines), percentages are the formatter's job.
  assert.equal(stats.languages[0].language, 'TypeScript');
  assert.equal(stats.languages[0].files, 2);
  assert.equal(stats.languages[0].lines, 6);
});

test('english summary speaks every required fact', () => {
  const spoken = formatWorkspaceSummary(input());
  assert.match(spoken, /Project summary for demo-app\./);
  assert.match(spoken, /4 files, 11 lines in total \(10 non-empty\)/);
  assert.match(spoken, /TypeScript 2 files, 6 lines \(55%\)/);
  assert.match(spoken, /Python 1 file, 2 lines/);
  assert.match(spoken, /1 TODO and 1 FIXME\./);
  assert.match(spoken, /2 errors in 1 file and 1 warning\./);
  assert.match(spoken, /On git branch feature-x\./);
  assert.match(spoken, /1 test file, and package\.json has a test script\./);
  assert.match(
    spoken,
    /2 dependencies declared in package\.json: lodash, react, plus 1 dev dependency\./,
  );
  assert.match(spoken, /largest file is src\/auth\.ts at 4 lines/);
});

test('hindi summary speaks the same facts in Hindi', () => {
  const spoken = formatWorkspaceSummary(input(), 'hi');
  assert.match(spoken, /प्रोजेक्ट demo-app का सारांश।/);
  assert.match(spoken, /4 फ़ाइलें, कुल 11 लाइन/);
  assert.match(spoken, /भाषाएँ: TypeScript 2 फ़ाइल, 6 लाइन \(55%\)/);
  assert.match(spoken, /1 TODO और 1 FIXME हैं।/);
  assert.match(spoken, /2 error \(1 फ़ाइलों में\) और 1 warning हैं।/);
  assert.match(spoken, /Git branch feature-x है।/);
  assert.match(spoken, /1 test फ़ाइलें हैं/);
  assert.match(spoken, /package\.json में 2 dependencies: lodash, react, और 1 dev dependencies।/);
});

test('empty, capped, filtered and no-manifest cases stay honest', () => {
  assert.match(
    formatWorkspaceSummary(input({ files: [] })),
    /No text files were found/,
  );
  const capped = formatWorkspaceSummary(
    input({ totalFilesFound: 900, capped: true, dependencies: undefined }),
  );
  assert.match(capped, /900 files found, 4 text files scanned/);
  assert.match(capped, /scan stopped at its limit, so counts are partial/);
  assert.match(capped, /No dependency manifest was found/);
  assert.match(capped, /dependencies are unknown/);
  const clean = formatWorkspaceSummary(
    input({
      files: [{ path: 'a.py', content: 'x = 1\n' }],
      errors: 0,
      warnings: 0,
      filesWithErrors: 0,
      branch: undefined,
      branchState: 'none',
      dependencies: parseDependencyManifest('requirements.txt', '# none\n'),
    }),
  );
  assert.match(clean, /No TODOs or FIXMEs\./);
  assert.match(clean, /No errors or warnings\./);
  assert.match(clean, /not a git repository/);
  assert.match(clean, /No test files found\./);
  assert.match(clean, /No dependencies are declared in requirements\.txt\./);
});

test('detached and unreadable branch are spoken as such', () => {
  assert.match(
    formatWorkspaceSummary(input({ branch: undefined, branchState: 'detached' })),
    /detached HEAD, not a branch/,
  );
  assert.match(
    formatWorkspaceSummary(input({ branch: undefined, branchState: 'unknown' })),
    /git branch could not be read/,
  );
});

test('dependency manifests: requirements, pubspec, cargo, go, gemfile, composer', () => {
  const req = parseDependencyManifest(
    'requirements.txt',
    'flask>=3.0\nrequests[security]==2.32  # http\n-r base.txt\n# comment\nuvicorn\n',
  );
  assert.deepEqual(req?.dependencies, ['flask', 'requests', 'uvicorn']);

  const pub = parseDependencyManifest(
    'pubspec.yaml',
    [
      'name: flora',
      'dependencies:',
      '  flutter:',
      '    sdk: flutter',
      '  provider: ^6.0.0',
      'dev_dependencies:',
      '  flutter_test:',
      '    sdk: flutter',
      '  lint: ^2.0.0',
      'flutter:',
      '  uses-material-design: true',
    ].join('\n'),
  );
  assert.equal(pub?.projectName, 'flora');
  assert.deepEqual(pub?.dependencies, ['flutter', 'provider']);
  assert.deepEqual(pub?.devDependencies, ['flutter_test', 'lint']);

  const cargo = parseDependencyManifest(
    'Cargo.toml',
    '[package]\nname = "demo"\n\n[dependencies]\nserde = "1"\ntokio = { version = "1" }\n\n[dev-dependencies]\ncriterion = "0.5"\n',
  );
  assert.equal(cargo?.projectName, 'demo');
  assert.deepEqual(cargo?.dependencies, ['serde', 'tokio']);
  assert.deepEqual(cargo?.devDependencies, ['criterion']);

  const go = parseDependencyManifest(
    'go.mod',
    'module example.com/demo\n\ngo 1.22\n\nrequire github.com/foo/bar v1.2.3\n\nrequire (\n\tgithub.com/baz/qux v0.1.0 // indirect\n)\n',
  );
  assert.equal(go?.projectName, 'example.com/demo');
  assert.deepEqual(go?.dependencies, ['github.com/baz/qux', 'github.com/foo/bar']);

  const gem = parseDependencyManifest(
    'Gemfile',
    "source 'https://rubygems.org'\ngem 'rails'\ngem \"puma\", '~> 6'\n",
  );
  assert.deepEqual(gem?.dependencies, ['puma', 'rails']);

  const composer = parseDependencyManifest(
    'composer.json',
    JSON.stringify({
      name: 'acme/demo',
      require: { php: '^8.2', 'ext-json': '*', 'laravel/framework': '^11' },
      'require-dev': { 'phpunit/phpunit': '^10' },
    }),
  );
  assert.deepEqual(composer?.dependencies, ['laravel/framework']);
  assert.deepEqual(composer?.devDependencies, ['phpunit/phpunit']);

  assert.equal(parseDependencyManifest('package.json', '{broken'), undefined);
  assert.equal(parseDependencyManifest('README.md', '# hi'), undefined);
});

test('english phrases parse to workspaceSummary', () => {
  for (const phrase of [
    'project summary',
    'workspace summary',
    'summarize this project',
    'summarise the workspace',
    'give me a project summary',
    'tell me about this project',
    'what is this project',
    'project overview',
    'workspace overview',
    'how big is this project',
    'how many lines of code',
    'count lines of code',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'workspaceSummary' },
      phrase,
    );
  }
});

test('hindi, hinglish and roman phrases ask for the Hindi summary', () => {
  for (const phrase of [
    'प्रोजेक्ट का सारांश',
    'प्रोजेक्ट सारांश सुनाओ',
    'वर्कस्पेस का सारांश सुनाओ',
    'इस प्रोजेक्ट के बारे में बताओ',
    'project ka summary',
    'project summary sunao',
    'workspace ka summary sunao',
    'project ke baare mein batao',
    'is project ke baare mein batao',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'workspaceSummary', language: 'hi' },
      phrase,
    );
  }
});

test('summary phrases do not hijack file, diff, repo-tour or negated asks', () => {
  assert.equal(parseVoiceCommand('summarize this file').type, 'describeFile');
  assert.equal(parseVoiceCommand('walk me through this repo').type, 'walkRepo');
  assert.equal(parseVoiceCommand('repo overview').type, 'walkRepo');
  assert.notEqual(
    parseVoiceCommand('do not summarize this project').type,
    'workspaceSummary',
  );
  assert.notEqual(
    parseVoiceCommand('project summary mat sunao').type,
    'workspaceSummary',
  );
});
