/**
 * Pyproject reader tests — the focused TOML parser (sections,
 * quoted keys, dotted keys, arrays of strings across lines,
 * inline tables, comments inside arrays and strings, multiline
 * strings capped or refused), Poetry and PEP 735 shapes,
 * requirements.txt / setup.cfg summaries, spoken formats in
 * English and Hindi with caps and honest missing pieces, phrase
 * parsing with negations refused and neighbours (npm dependencies,
 * project summary) not hijacked, help lengths, and every stated
 * README command total matching package.json. Plain node:test;
 * the editor wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatPyprojectNotFound,
  formatPyprojectSummary,
  formatPythonDependencies,
  formatPythonVersion,
  isPythonProjectFileName,
  parsePyproject,
  parsePythonProjectFile,
  parseRequirementsTxt,
  parseSetupCfg,
} from '../pyprojectPure';
import type { PyprojectInfo } from '../pyprojectPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

function info(text: string): PyprojectInfo {
  const parsed = parsePyproject(text);
  assert.ok(parsed.ok, 'pyproject parses');
  return parsed.info;
}

const FULL = `
# a comment with an = sign
[build-system]
requires = ["hatchling>=1.24", "wheel"] # trailing comment
build-backend = "hatchling.build"

[project]
name = "demo-app"
version = "1.2.3"
description = "A demo # not a comment"
requires-python = ">=3.11,<3.13"
dependencies = [
  "requests>=2.31", # http client
  'click~=8.1',
  "uvicorn[standard]>=0.30; python_version >= '3.11'",
]

[project.optional-dependencies]
dev = ["pytest>=8", "ruff"]
docs = ["mkdocs"]

[project.scripts]
demo = "demo.cli:main"
"demo-admin" = "demo.admin:main"

[project.gui-scripts]
demo-gui = "demo.gui:main"

[project.entry-points."my.plugins"]
plug = "demo:plug"

[dependency-groups]
test = ["coverage", {include-group = "dev"}]

[tool.pytest.ini_options]
testpaths = ["tests"]

[tool.ruff]
line-length = 88

[tool.black]

[tool.mypy]
strict = true
`;

test('full pyproject: identity, python, deps, groups, scripts, tools', () => {
  const parsed = info(FULL);
  assert.equal(parsed.name, 'demo-app');
  assert.equal(parsed.version, '1.2.3');
  assert.equal(parsed.description, 'A demo # not a comment');
  assert.equal(parsed.requiresPython, '>=3.11,<3.13');
  assert.deepEqual(parsed.dependencies, [
    'requests>=2.31',
    'click~=8.1',
    "uvicorn[standard]>=0.30; python_version >= '3.11'",
  ]);
  assert.deepEqual(
    parsed.optionalGroups.map((group) => group.name),
    ['dev', 'docs'],
  );
  assert.deepEqual(parsed.optionalGroups[0].dependencies, [
    'pytest>=8',
    'ruff',
  ]);
  assert.deepEqual(parsed.dependencyGroups, [
    { name: 'test', dependencies: ['coverage', 'include group dev'] },
  ]);
  assert.deepEqual(parsed.scripts, ['demo', 'demo-admin', 'demo-gui']);
  assert.deepEqual(parsed.entryPointGroups, [
    { name: 'my.plugins', entries: ['plug'] },
  ]);
  assert.equal(parsed.buildBackend, 'hatchling.build');
  assert.deepEqual(parsed.buildRequires, ['hatchling>=1.24', 'wheel']);
  assert.deepEqual(parsed.toolSections, [
    'black',
    'mypy',
    'pytest',
    'ruff',
  ]);
  assert.deepEqual(parsed.warnings, []);
});

test('summary speaks every part, capped, and installs nothing', () => {
  const spoken = formatPyprojectSummary(info(FULL));
  assert.match(spoken, /project demo-app, version 1\.2\.3/);
  assert.match(spoken, /Description: A demo # not a comment/);
  assert.match(spoken, /Requires Python >=3\.11,<3\.13/);
  assert.match(spoken, /3 dependencies: requests>=2\.31/);
  assert.match(spoken, /2 optional groups: dev \(2: pytest>=8, ruff\)/);
  assert.match(spoken, /1 dependency group: test/);
  assert.match(spoken, /Scripts: demo, demo-admin, demo-gui/);
  assert.match(spoken, /Entry points: my\.plugins \(plug\)/);
  assert.match(spoken, /Build backend hatchling\.build/);
  assert.match(spoken, /Tool sections: black, mypy, pytest, ruff/);
  assert.match(spoken, /Nothing was installed/);
});

test('hindi summary, version and dependencies answer in hindi', () => {
  const parsed = info(FULL);
  assert.match(formatPyprojectSummary(parsed, 'hi'), /में project demo-app है/);
  assert.match(formatPyprojectSummary(parsed, 'hi'), /कुछ install नहीं किया/);
  assert.match(formatPythonVersion(parsed, 'hi'), /Python >=3\.11,<3\.13 चाहिए/);
  assert.match(
    formatPythonDependencies(parsed, 'hi'),
    /3 Python dependencies हैं/,
  );
  assert.match(formatPyprojectNotFound('hi'), /नहीं मिला/);
});

test('python version: declared, poetry, and honestly missing', () => {
  assert.match(
    formatPythonVersion(info(FULL)),
    /requires Python >=3\.11,<3\.13.*did not check which Python is installed/,
  );
  const bare = info('[project]\nname = "x"\n');
  assert.match(formatPythonVersion(bare), /No Python version is declared/);
  assert.match(formatPythonVersion(bare), /will not guess/);
});

test('poetry project: inline tables, groups, python dependency', () => {
  const parsed = info(`
[tool.poetry]
name = "po"
version = "0.1.0"
description = "poetry demo"

[tool.poetry.dependencies]
python = "^3.11"
requests = {version = "^2.31", extras = ["socks"]}
click = "^8.1"

[tool.poetry.group.dev.dependencies]
pytest = "^8"

[build-system]
requires = ["poetry-core"]
build-backend = "poetry.core.masonry.api"
`);
  assert.equal(parsed.name, 'po');
  assert.equal(parsed.requiresPython, '^3.11');
  assert.equal(parsed.requiresPythonFromPoetry, true);
  assert.deepEqual(parsed.dependencies, [
    'requests ^2.31 (extras: socks)',
    'click ^8.1',
  ]);
  assert.deepEqual(parsed.optionalGroups, [
    { name: 'dev (poetry)', dependencies: ['pytest ^8'] },
  ]);
  assert.match(formatPyprojectSummary(parsed), /\(from Poetry\)/);
});

test('dynamic version and missing pieces are said, not invented', () => {
  const parsed = info(
    '[project]\nname = "x"\ndynamic = ["version"]\n',
  );
  assert.equal(parsed.versionDynamic, true);
  const spoken = formatPyprojectSummary(parsed);
  assert.match(spoken, /dynamic version set at build time/);
  assert.match(spoken, /No Python version is declared/);
  assert.match(spoken, /No dependencies are declared/);
  assert.match(spoken, /No build backend is declared/);
});

test('tool-only pyproject is still explained', () => {
  const parsed = info('[tool.ruff]\nline-length = 88\n[tool.pytest.ini_options]\n');
  assert.equal(parsed.name, undefined);
  assert.deepEqual(parsed.toolSections, ['pytest', 'ruff']);
  assert.match(formatPyprojectSummary(parsed), /declares no project name/);
  assert.match(formatPyprojectSummary(parsed), /Tool sections: pytest, ruff/);
});

test('multiline description is capped and flagged', () => {
  const long = 'word '.repeat(60).trim();
  const parsed = info(
    `[project]\nname = "x"\ndescription = """\n${long}\n"""\n`,
  );
  assert.equal(parsed.descriptionTruncated, true);
  assert.ok((parsed.description?.length ?? 0) <= 160);
  assert.match(formatPyprojectSummary(parsed), /description capped/);
});

test('unterminated multiline string is refused, not half-read', () => {
  const parsed = info('[project]\nname = "x"\ndescription = """never closed\n');
  assert.equal(parsed.name, 'x');
  assert.equal(parsed.description, undefined);
  assert.match(parsed.warnings.join(' '), /multiline string is never closed/);
  assert.match(formatPyprojectSummary(parsed), /Warning:/);
});

test('malformed lines and duplicates warn, first value wins', () => {
  const parsed = info(
    '[project]\nname = "first"\nname = "second"\nthis is not toml\n[project]\nversion = "1"\n',
  );
  assert.equal(parsed.name, 'first');
  assert.equal(parsed.version, '1');
  assert.match(parsed.warnings.join(' '), /1 line could not be parsed/);
  assert.match(parsed.warnings.join(' '), /defined twice/);
});

test('empty and non-pyproject files are refused by name', () => {
  assert.equal(parsePyproject('').ok, false);
  assert.equal(parsePyproject('[workspace]\nmembers = []\n').ok, false);
  const refused = parsePyproject('hello world\n');
  assert.ok(!refused.ok);
  assert.match(refused.error, /does not look like a pyproject/);
  assert.match(refused.errorHi, /pyproject\.toml जैसा नहीं/);
});

test('dotted keys and inline optional-dependencies table', () => {
  const parsed = info(
    'project.name = "dotted"\nproject.requires-python = ">=3.10"\n' +
      '[project]\noptional-dependencies = {dev = ["pytest"]}\n' +
      'scripts = {run-it = "x:main"}\n',
  );
  assert.equal(parsed.name, 'dotted');
  assert.equal(parsed.requiresPython, '>=3.10');
  assert.deepEqual(parsed.optionalGroups, [
    { name: 'dev', dependencies: ['pytest'] },
  ]);
  assert.deepEqual(parsed.scripts, ['run-it']);
});

test('dependency list is capped with a count of the rest', () => {
  const deps = Array.from({ length: 14 }, (_, i) => `"pkg${i}>=1"`);
  const parsed = info(
    `[project]\nname = "x"\ndependencies = [${deps.join(', ')}]\n`,
  );
  const spoken = formatPythonDependencies(parsed);
  assert.match(spoken, /14 Python dependencies/);
  assert.match(spoken, /and 4 more/);
  assert.doesNotMatch(spoken, /pkg13/);
  assert.match(spoken, /Nothing was installed/);
});

test('requirements.txt: specs, markers, options not followed', () => {
  const parsed = parseRequirementsTxt(
    '# comment\nrequests>=2.31 # inline\n-r base.txt\n-e .\n' +
      'flask; python_version > "3.8"\n--index-url https://example.invalid\n',
  );
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.info.dependencies, [
    'requests>=2.31',
    'flask (python_version > "3.8")',
  ]);
  assert.equal(parsed.info.requirementOptions, 3);
  const spoken = formatPythonDependencies(parsed.info);
  assert.match(spoken, /3 option lines were not followed/);
  assert.match(
    formatPythonVersion(parsed.info),
    /does not declare a Python version/,
  );
  assert.equal(parseRequirementsTxt('# nothing\n').ok, false);
});

test('setup.cfg: metadata, install_requires, extras, entry points', () => {
  const parsed = parseSetupCfg(
    '[metadata]\nname = demo\nversion = 0.1\ndescription = A demo\n' +
      '[options]\npython_requires = >=3.9\ninstall_requires =\n' +
      '    requests>=2\n    click\n' +
      '[options.extras_require]\ndev =\n    pytest\n' +
      '[options.entry_points]\nconsole_scripts =\n    demo = demo:main\n' +
      '[flake8]\nmax-line-length = 88\n',
  );
  assert.ok(parsed.ok);
  assert.equal(parsed.info.name, 'demo');
  assert.equal(parsed.info.requiresPython, '>=3.9');
  assert.deepEqual(parsed.info.dependencies, ['requests>=2', 'click']);
  assert.deepEqual(parsed.info.optionalGroups, [
    { name: 'dev', dependencies: ['pytest'] },
  ]);
  assert.deepEqual(parsed.info.scripts, ['demo']);
  assert.deepEqual(parsed.info.toolSections, ['flake8']);
  assert.match(formatPyprojectSummary(parsed.info), /setup\.cfg declares/);
  assert.equal(parseSetupCfg('no sections here\n').ok, false);
});

test('file name dispatch', () => {
  assert.equal(isPythonProjectFileName('/a/pyproject.toml'), true);
  assert.equal(isPythonProjectFileName('setup.cfg'), true);
  assert.equal(isPythonProjectFileName('requirements-dev.txt'), true);
  assert.equal(isPythonProjectFileName('dev-requirements.txt'), true);
  assert.equal(isPythonProjectFileName('package.json'), false);
  assert.equal(isPythonProjectFileName('main.py'), false);
  const parsed = parsePythonProjectFile('requirements.txt', 'click\n');
  assert.ok(parsed.ok);
  assert.equal(parsed.info.source, 'requirements.txt');
});

test('phrases: english and hindi intents', () => {
  assert.deepEqual(parseVoiceCommand('explain this pyproject'), {
    type: 'explainPyproject',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what python version does this need'),
    { type: 'pythonVersionNeeded', language: 'en' },
  );
  assert.deepEqual(parseVoiceCommand('list python dependencies'), {
    type: 'listPythonDependencies',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('pyproject samjhao'), {
    type: 'explainPyproject',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('यह pyproject समझाओ'), {
    type: 'explainPyproject',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('python ka kaunsa version chahiye'),
    { type: 'pythonVersionNeeded', language: 'hi' },
  );
  assert.deepEqual(parseVoiceCommand('python dependencies batao'), {
    type: 'listPythonDependencies',
    language: 'hi',
  });
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this pyproject',
    'never list python dependencies',
    'pyproject mat samjhao',
    'python dependencies mat batao',
    'pyproject मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  // Bare dependency/script phrases stay with the npm package voice.
  assert.equal(parseVoiceCommand('list dependencies').type, 'listDependencies');
  assert.equal(parseVoiceCommand('list scripts').type, 'listPackageScripts');
  assert.equal(
    parseVoiceCommand('check for outdated packages').type,
    'checkOutdatedPackages',
  );
  // Project summary stays with the workspace summary.
  assert.equal(parseVoiceCommand('project summary').type, 'workspaceSummary');
  assert.notEqual(
    parseVoiceCommand('explain this pyproject with ai').type,
    'explainPyproject',
  );
  assert.notEqual(
    parseVoiceCommand('explain this function').type,
    'explainPyproject',
  );
});

test('help: packages topic lists it, overview and topics under cap', () => {
  const topic = formatHelp('packages');
  assert.match(topic, /explain this pyproject/);
  assert.match(topic, /list python dependencies/);
  assert.ok(topic.length < 500, `packages help is ${topic.length} chars`);
  assert.match(formatHelp('pyproject'), /explain this pyproject/);
  assert.match(formatHelp('python'), /list python dependencies/);
  assert.ok(formatHelp().length < 500, 'overview under 500');
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const count = pkg.contributes.commands.length;
  const readme = fs
    .readFileSync(path.join(root, 'README.md'), 'utf8')
    .replace(/\s+/g, ' ');
  const stated = [
    ...readme.matchAll(/(\d+) commands in total/g),
    ...readme.matchAll(/There are (\d+) commands/g),
  ].map((match) => Number(match[1]));
  assert.ok(stated.length > 10, 'README states the total repeatedly');
  for (const total of stated) {
    assert.equal(total, count, 'every stated total is the real count');
  }
});
