/**
 * Imports-by-voice tests — pure parser per language, unused
 * scan + diagnostics, spoken formatting, phrase parsing and
 * neighbour non-hijack. Plain node:test; the VS Code wiring is
 * covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findUnusedByScan,
  formatImportAmbiguous,
  formatImportJump,
  formatImportList,
  formatImportMissing,
  formatUnusedImports,
  importFamilyFor,
  parseImports,
  resolveImport,
  unusedFromDiagnostics,
} from '../importVoicePure';
import { parseImportPhrase } from '../importPhrase';
import { parseVoiceCommand } from '../parser';

const JS = [
  "import React, { useState, useEffect as fx } from 'react';",
  "import * as fs from 'node:fs';",
  "import _ from 'lodash';",
  "import { login } from './auth';",
  "import './setup';",
  "const path = require('path');",
  "const { readFile } = require('fs/promises');",
  "export { helper } from './helper';",
  "// import ghost from 'ghost-package';",
  'const lazy = () => import("./lazy");',
  'export function App() { return useState(0); }',
].join('\n');

test('javascript/typescript: import, require, dynamic, re-export', () => {
  const entries = parseImports(JS, 'javascript');
  assert.deepEqual(
    entries.map((e) => [e.source, e.kind]),
    [
      ['react', 'external'],
      ['node:fs', 'builtin'],
      ['lodash', 'external'],
      ['./auth', 'local'],
      ['./setup', 'local'],
      ['path', 'builtin'],
      ['fs/promises', 'builtin'],
      ['./helper', 'local'],
      ['./lazy', 'local'],
    ],
  );
  assert.deepEqual(entries[0].names, ['React', 'useState', 'fx']);
  assert.deepEqual(entries[1].names, ['fs']);
  assert.equal(entries[4].sideEffect, true);
  assert.deepEqual(entries[6].names, ['readFile']);
  assert.equal(entries[7].reExport, true);
  assert.equal(entries[8].line, 9);
  // The commented-out import is not an import.
  assert.ok(!entries.some((e) => e.source === 'ghost-package'));
});

test('javascript: multiline, type-only, scoped and string fakes', () => {
  const code = [
    'import {',
    '  alpha,',
    '  beta as b,',
    "} from '@scope/pkg';",
    "import type { Config } from './config';",
    'const s = "import fake from \'fake-pkg\'";',
    'const t = `',
    "import alsoFake from 'nope';",
    '`;',
  ].join('\n');
  const entries = parseImports(code, 'javascript');
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[0].names, ['alpha', 'b']);
  assert.equal(entries[0].line, 0);
  assert.equal(entries[0].endLine, 3);
  assert.deepEqual(entries[1].names, ['Config']);
});

test('python: import, from, relative, alias, glob, parens', () => {
  const code = [
    'import os',
    'import numpy as np, json',
    'from collections import OrderedDict, defaultdict as dd',
    'from . import sibling',
    'from ..pkg import thing',
    'from typing import (',
    '    List,',
    '    Dict,',
    ')',
    'from helpers import *',
    '# import ghost',
    'print(os.getcwd(), np.array([]))',
  ].join('\n');
  const entries = parseImports(code, 'python');
  assert.deepEqual(
    entries.map((e) => [e.source, e.kind, e.names]),
    [
      ['os', 'builtin', ['os']],
      ['numpy', 'external', ['np']],
      ['json', 'builtin', ['json']],
      ['collections', 'builtin', ['OrderedDict', 'dd']],
      ['.', 'local', ['sibling']],
      ['..pkg', 'local', ['thing']],
      ['typing', 'builtin', ['List', 'Dict']],
      ['helpers', 'external', []],
    ],
  );
  assert.equal(entries[6].endLine, 8);
  assert.equal(entries[7].glob, true);
});

test('dart: dart:, package:, relative, alias, export', () => {
  const code = [
    "import 'dart:async';",
    "import 'package:flutter/material.dart';",
    "import 'src/auth.dart' as auth show login;",
    "import '../util.dart';",
    "export 'src/api.dart';",
    "// import 'package:ghost/ghost.dart';",
  ].join('\n');
  const entries = parseImports(code, 'dart');
  assert.deepEqual(
    entries.map((e) => [e.source, e.kind, e.names]),
    [
      ['dart:async', 'builtin', []],
      ['package:flutter/material.dart', 'external', []],
      ['src/auth.dart', 'local', ['auth']],
      ['../util.dart', 'local', []],
      ['src/api.dart', 'local', []],
    ],
  );
  assert.equal(entries[4].reExport, true);
});

test('java/kotlin: static, wildcard, alias, builtin packages', () => {
  const code = [
    'import java.util.List;',
    'import static java.lang.Math.max;',
    'import com.example.auth.Login;',
    'import com.example.util.*;',
    'import kotlin.collections.List as KList',
    '// import com.ghost.Ghost;',
  ].join('\n');
  const entries = parseImports(code, 'java');
  assert.deepEqual(
    entries.map((e) => [e.source, e.kind, e.names]),
    [
      ['java.util.List', 'builtin', ['List']],
      ['java.lang.Math.max', 'builtin', ['max']],
      ['com.example.auth.Login', 'external', ['Login']],
      ['com.example.util.*', 'external', []],
      ['kotlin.collections.List', 'builtin', ['KList']],
    ],
  );
  assert.equal(entries[3].glob, true);
});

test('go: single, block, alias, blank, dot, version suffix', () => {
  const code = [
    'package main',
    '',
    'import "fmt"',
    '',
    'import (',
    '\t"os"',
    '\tmylog "github.com/example/log"',
    '\t_ "github.com/example/driver"',
    '\t. "github.com/example/dot"',
    '\t"github.com/example/lib/v2"',
    ')',
    '',
    'func main() { fmt.Println(os.Args) }',
  ].join('\n');
  const entries = parseImports(code, 'go');
  assert.deepEqual(
    entries.map((e) => [e.source, e.kind, e.names]),
    [
      ['fmt', 'builtin', ['fmt']],
      ['os', 'builtin', ['os']],
      ['github.com/example/log', 'external', ['mylog']],
      ['github.com/example/driver', 'external', []],
      ['github.com/example/dot', 'external', []],
      ['github.com/example/lib/v2', 'external', ['lib']],
    ],
  );
  assert.equal(entries[3].sideEffect, true);
  assert.equal(entries[4].glob, true);
  assert.equal(entries[1].line, 5);
});

test('rust: use trees, alias, glob, pub use, extern crate', () => {
  const code = [
    'use std::collections::HashMap;',
    'use serde::{Serialize, Deserialize as De};',
    'use crate::auth::login;',
    'use super::util::*;',
    'pub use crate::api::run;',
    'extern crate anyhow;',
    '// use ghost::Ghost;',
    'fn main() { let _m: HashMap<String, i32> = HashMap::new(); }',
  ].join('\n');
  const entries = parseImports(code, 'rust');
  assert.deepEqual(
    entries.map((e) => [e.kind, e.names]),
    [
      ['builtin', ['HashMap']],
      ['external', ['Serialize', 'De']],
      ['local', ['login']],
      ['local', []],
      ['local', ['run']],
      ['external', ['anyhow']],
    ],
  );
  assert.equal(entries[3].glob, true);
  assert.equal(entries[4].reExport, true);
});

test('importFamilyFor maps ids and extensions, refuses others', () => {
  assert.equal(importFamilyFor('typescriptreact', 'a.tsx'), 'javascript');
  assert.equal(importFamilyFor('python', 'a.py'), 'python');
  assert.equal(importFamilyFor('kotlin', 'a.kt'), 'java');
  assert.equal(importFamilyFor(undefined, 'main.go'), 'go');
  assert.equal(importFamilyFor(undefined, 'lib.rs'), 'rust');
  assert.equal(importFamilyFor('markdown', 'README.md'), undefined);
  assert.equal(importFamilyFor('plaintext', 'notes.txt'), undefined);
});

test('unused scan: comments and strings are not uses', () => {
  const code = [
    "import { used, inComment, inString, unused } from './lib';",
    '// inComment is mentioned here',
    'const s = "inString too";',
    'used();',
  ].join('\n');
  const entries = parseImports(code, 'javascript');
  const unused = findUnusedByScan(code, 'javascript', entries);
  assert.equal(unused.length, 1);
  assert.deepEqual(unused[0].unusedNames, ['inComment', 'inString', 'unused']);
});

test('unused scan: template and f-string interpolation is a use', () => {
  const js = [
    "import { name } from './lib';",
    'const s = `hello ${name}`;',
  ].join('\n');
  assert.deepEqual(
    findUnusedByScan(js, 'javascript', parseImports(js, 'javascript')),
    [],
  );
  const py = ['from lib import name', 's = f"hello {name}"'].join('\n');
  assert.deepEqual(
    findUnusedByScan(py, 'python', parseImports(py, 'python')),
    [],
  );
});

test('unused scan: React with JSX, python __all__, exemptions', () => {
  const jsx = [
    "import React from 'react';",
    "import './setup';",
    "export { helper } from './helper';",
    'export const App = () => <div>hi</div>;',
  ].join('\n');
  assert.deepEqual(
    findUnusedByScan(jsx, 'javascript', parseImports(jsx, 'javascript')),
    [],
  );
  const py = [
    'from lib import exported, dropped',
    '__all__ = ["exported"]',
  ].join('\n');
  const pyUnused = findUnusedByScan(py, 'python', parseImports(py, 'python'));
  assert.deepEqual(pyUnused[0].unusedNames, ['dropped']);
  // Dart without an alias and Go blank imports are never blamed.
  const dart = "import 'package:flutter/material.dart';\nvoid main() {}";
  assert.deepEqual(
    findUnusedByScan(dart, 'dart', parseImports(dart, 'dart')),
    [],
  );
});

test('diagnostics: tags, messages and codes flag the right import', () => {
  const entries = parseImports(JS, 'javascript');
  const unused = unusedFromDiagnostics(entries, [
    {
      message: "'_' is declared but its value is never read.",
      line: 2,
      tags: [1],
      code: 6133,
    },
    { message: 'Missing semicolon', line: 2, code: 1005 },
    { message: "'login' is declared but never used", line: 3 },
    { message: 'Something unused elsewhere', line: 40, tags: [1] },
  ]);
  assert.deepEqual(
    unused.map((u) => [u.entry.source, u.unusedNames]),
    [
      ['lodash', ['_']],
      ['./auth', ['login']],
    ],
  );
  // Ruff-style python message.
  const py = 'import os\nimport sys\nprint(sys.argv)';
  const pyUnused = unusedFromDiagnostics(parseImports(py, 'python'), [
    { message: '`os` imported but unused', line: 0, code: 'F401' },
  ]);
  assert.deepEqual(pyUnused[0].unusedNames, ['os']);
});

test('resolveImport: exact, spoken forms, ambiguity, missing', () => {
  const entries = parseImports(JS, 'javascript');
  const found = resolveImport(entries, 'react');
  assert.equal(found.kind, 'found');
  assert.equal(found.kind === 'found' && found.entry.source, 'react');
  // "the fs import" and "node fs" both land on node:fs.
  for (const query of ['fs', 'node fs', 'the fs']) {
    const result = resolveImport(entries, query);
    assert.equal(
      result.kind === 'found' && result.entry.source,
      'node:fs',
      query,
    );
  }
  // Bound name resolves too.
  const byName = resolveImport(entries, 'login');
  assert.equal(byName.kind === 'found' && byName.entry.source, './auth');
  assert.equal(resolveImport(entries, 'vue').kind, 'missing');
  const ambiguous = parseImports(
    "import a from './a/util';\nimport b from './b/util';",
    'javascript',
  );
  const result = resolveImport(ambiguous, 'util');
  assert.equal(result.kind, 'ambiguous');
  assert.equal(
    result.kind === 'ambiguous' && result.candidates.length,
    2,
  );
});

test('formatImportList groups, caps and speaks Hindi', () => {
  const entries = parseImports(JS, 'javascript');
  const spoken = formatImportList('app.tsx', 'javascript', entries);
  assert.match(spoken, /^app\.tsx imports 9 things\./);
  assert.match(spoken, /Built-in: node:fs \(fs; line 2\)/);
  assert.match(spoken, /External packages: react \(React, useState, fx; line 1\)/);
  assert.match(spoken, /Local files: \.\/auth \(login; line 4\)/);
  assert.match(spoken, /Say go to import and a name/);
  const hindi = formatImportList('app.tsx', 'javascript', entries, 'hi');
  assert.match(hindi, /app\.tsx में 9 imports हैं/);
  assert.match(hindi, /लाइन 1/);
  // Cap: seven external packages speak five plus a count.
  const many = parseImports(
    Array.from({ length: 7 }, (_, i) => `import p${i} from 'pkg${i}';`).join('\n'),
    'javascript',
  );
  assert.match(
    formatImportList('a.js', 'javascript', many),
    /and 2 more/,
  );
  assert.match(
    formatImportList('a.js', 'javascript', []),
    /no imports I can find/,
  );
  // Java/Go local-vs-library honesty is spoken.
  assert.match(
    formatImportList('Main.java', 'java', parseImports('import java.util.List;', 'java')),
    /project package looks the same as a library/,
  );
});

test('formatUnusedImports says which source and never deletes', () => {
  const entries = parseImports(JS, 'javascript');
  const scanOnly = formatUnusedImports(
    'app.tsx',
    'javascript',
    entries,
    [],
    findUnusedByScan(JS, 'javascript', entries),
  );
  assert.match(scanOnly, /editor flagged no unused imports, so I scanned/);
  assert.match(scanOnly, /not a compiler/);
  assert.match(scanOnly, /I have not removed anything/);
  assert.match(scanOnly, /Say organize imports/);

  const diag = unusedFromDiagnostics(entries, [
    { message: "'_' is declared but its value is never read.", line: 2, tags: [1] },
  ]);
  const withDiag = formatUnusedImports(
    'app.tsx',
    'javascript',
    entries,
    diag,
    findUnusedByScan(JS, 'javascript', entries),
  );
  assert.match(withDiag, /editor's diagnostics flag 1 unused import/);
  assert.match(withDiag, /name scan also suspects \d+ more, unconfirmed/);

  const clean = "import { a } from './a';\na();";
  assert.match(
    formatUnusedImports(
      'a.js',
      'javascript',
      parseImports(clean, 'javascript'),
      [],
      [],
    ),
    /No unused imports in a\.js/,
  );
  const hindi = formatUnusedImports('app.tsx', 'javascript', entries, diag, [], 'hi');
  assert.match(hindi, /diagnostics के अनुसार/);
  assert.match(hindi, /मैंने कुछ हटाया नहीं है/);
});

test('jump, ambiguous and missing announcements', () => {
  const entries = parseImports(JS, 'javascript');
  assert.equal(
    formatImportJump(entries[0], "import React from 'react';"),
    "Import react, line 1: import React from 'react';",
  );
  assert.match(
    formatImportJump(entries[0], "import React from 'react';", 'hi'),
    /react import, लाइन 1/,
  );
  assert.match(
    formatImportMissing('vue', entries),
    /No import matches vue\. This file imports:.*I have not moved\./,
  );
  const ambiguous = parseImports(
    "import a from './a/util';\nimport b from './b/util';",
    'javascript',
  );
  assert.match(
    formatImportAmbiguous('util', ambiguous),
    /2 imports match util:.*I have not moved\./,
  );
});

test('phrases: english list, jump and unused', () => {
  assert.deepEqual(parseVoiceCommand('list imports'), {
    type: 'listImports',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does this file import'), {
    type: 'listImports',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('go to import react'), {
    type: 'goToImport',
    name: 'react',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('go to the fs import'), {
    type: 'goToImport',
    name: 'fs',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('any unused imports'), {
    type: 'checkUnusedImports',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('go to imports'), {
    type: 'goToImport',
    language: 'en',
  });
});

test('phrases: hindi and hinglish ask, hindi answer flag', () => {
  for (const phrase of [
    'imports batao',
    'yeh file kya import karti hai',
    'इंपोर्ट बताओ',
    'यह फाइल क्या इंपोर्ट करती है',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'listImports', language: 'hi' },
      phrase,
    );
  }
  for (const phrase of [
    'koi unused import hai',
    'unused imports batao',
    'अप्रयुक्त इंपोर्ट बताओ',
    'कोई अप्रयुक्त इंपोर्ट है',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'checkUnusedImports', language: 'hi' },
      phrase,
    );
  }
  assert.deepEqual(parseVoiceCommand('react import par jao'), {
    type: 'goToImport',
    name: 'react',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('fs ke import par jao'), {
    type: 'goToImport',
    name: 'fs',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('react इंपोर्ट पर जाओ'), {
    type: 'goToImport',
    name: 'react',
    language: 'hi',
  });
});

test('phrases: negations refused in all three spellings', () => {
  for (const phrase of [
    'do not list imports',
    "don't go to import react",
    'never check unused imports',
    'imports mat dikhao',
    'react import par mat jao',
    'इंपोर्ट मत दिखाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('neighbours are not hijacked', () => {
  // Organize/remove stays the existing refactor action.
  for (const phrase of [
    'organize imports',
    'sort imports',
    'remove unused imports',
    'clean up imports',
    'fix imports',
    'unused imports hatao',
    'अप्रयुक्त इंपोर्ट हटाओ',
    'इंपोर्ट ठीक करो',
  ]) {
    assert.equal(
      parseVoiceCommand(phrase).type,
      'organizeImports',
      phrase,
    );
  }
  // Package voice keeps dependencies/packages.
  assert.equal(parseVoiceCommand('list dependencies').type, 'listDependencies');
  assert.equal(parseVoiceCommand('list scripts').type, 'listPackageScripts');
  // Hover keeps definition; symbol jump keeps functions.
  assert.equal(parseVoiceCommand('go to definition').type, 'goToDefinition');
  assert.equal(
    parseVoiceCommand('go to definition of login').type,
    'goToDefinition',
  );
  assert.equal(parseVoiceCommand('go to function login').type, 'goToSymbol');
  assert.equal(parseVoiceCommand('go to line 42').type, 'goToLine');
  // Asking to add an import is not claimed here.
  assert.notEqual(parseVoiceCommand('import lodash').type, 'listImports');
  assert.equal(parseImportPhrase('add import react', 'add import react'), undefined);
  assert.equal(parseImportPhrase('install package lodash', 'x'), undefined);
});
