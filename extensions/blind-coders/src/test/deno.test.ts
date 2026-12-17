/**
 * Deno config reader tests — static JSON/JSONC reading via the
 * jsonNav scanner (comments and trailing commas in deno.jsonc,
 * strict JSON in deno.json, malformed named unreadable with its
 * line), the spoken summary (package name/version/exports,
 * task and import counts, compilerOptions notable flags,
 * fmt/lint, workspace members, unstable flags, nodeModulesDir
 * / vendor, permissions named as CLI flags), tasks summarized
 * as first program plus argument count with dependencies and
 * env names only (full commands and secret arguments never
 * spoken), import-map entries capped with URL credentials,
 * query and fragment stripped and scopes noted, a referenced
 * import_map.json read / missing / remote named honestly,
 * phrase parsing with negations refused and neighbours (list
 * tasks, list scripts, explain this file, jsonNav keys, list
 * imports) not hijacked, help lengths, and every stated README
 * command total matching package.json. Plain node:test; editor
 * wiring is covered in simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  extractImportMapRef,
  formatDenoExplain,
  formatDenoImports,
  formatDenoNoFile,
  formatDenoTasks,
  formatDenoTooLarge,
  isDenoConfigName,
  isImportMapName,
  summarizeDenoTarget,
} from '../denoPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const CONFIG = [
  '{',
  '  // a comment deno.jsonc allows',
  '  "name": "@scope/my-lib",',
  '  "version": "1.2.3",',
  '  "exports": { ".": "./mod.ts", "./util": "./src/util.ts" },',
  '  "tasks": {',
  '    "dev": "deno run --watch --allow-net main.ts",',
  '    "build": {',
  '      "description": "Build the thing",',
  '      "command": "API_TOKEN=sekrit-token deno compile --output app main.ts && echo done",',
  '      "dependencies": ["dev"]',
  '    }',
  '  },',
  '  "imports": {',
  '    "@std/path": "jsr:@std/path@^1.0.0",',
  '    "lodash": "npm:lodash@4",',
  '    "secret-lib": "https://user:pass@cdn.example.com/lib/mod.ts?token=sekrit#frag"',
  '  },',
  '  "scopes": {',
  '    "https://user:pass@cdn.example.com/": { "x": "./x.ts" }',
  '  },',
  '  "compilerOptions": { "strict": true, "lib": ["dom", "deno.ns"], "jsx": "react-jsx" },',
  '  "fmt": { "useTabs": false, "lineWidth": 100, "semiColons": true, "singleQuote": true },',
  '  "lint": { "rules": { "tags": ["recommended"], "exclude": ["no-explicit-any"] } },',
  '  "workspace": ["./packages/a", "./packages/b"],',
  '  "unstable": ["sloppy-imports", "kv"],',
  '  "nodeModulesDir": "auto",',
  '  "vendor": true,',
  '  "importMap": "./import_map.json",',
  '}',
].join('\n');

const IMPORT_MAP = JSON.stringify({
  imports: {
    react: 'https://esm.sh/react@18',
    'private/': 'https://user:pass@internal.example.com/pkg/?token=sekrit',
  },
  scopes: {
    'https://esm.sh/': { scheduler: 'https://esm.sh/scheduler' },
  },
});

test('explain: package, tasks, imports, options, fmt/lint, workspace', () => {
  const spoken = formatDenoExplain(CONFIG, 'en', 'deno.jsonc', {
    name: 'import_map.json',
    text: IMPORT_MAP,
  });
  assert.match(spoken, /^deno\.jsonc is a Deno config\./);
  assert.match(spoken, /Package @scope\/my-lib, version 1\.2\.3\./);
  assert.match(spoken, /Exports: \. to \.\/mod\.ts, \.\/util to \.\/src\/util\.ts\./);
  assert.match(spoken, /It defines 2 tasks: dev, build\./);
  assert.match(spoken, /Its imports map 3 specifiers, with 1 scope\./);
  assert.match(
    spoken,
    /It references the import map import_map\.json, with 2 mappings\./,
  );
  assert.match(
    spoken,
    /compilerOptions: strict on, lib dom, deno\.ns, jsx react-jsx\./,
  );
  assert.match(spoken, /fmt: useTabs off, lineWidth 100, semiColons on, singleQuote on\./);
  assert.match(spoken, /lint: rule tags recommended, exclude rules 1\./);
  assert.match(spoken, /Workspace members: \.\/packages\/a, \.\/packages\/b\./);
  assert.match(spoken, /Unstable flags: sloppy-imports, kv\./);
  assert.match(spoken, /nodeModulesDir is auto\. Vendor is on\./);
  assert.match(spoken, /Permissions are not in the config; they are CLI flags/);
  assert.match(spoken, /I did not run deno or fetch anything; this is read-only\./);
  assert.doesNotMatch(spoken, /sekrit|user:pass/);
});

test('explain: empty config, string exports, workspace object form', () => {
  const empty = formatDenoExplain('{}', 'en', 'deno.json');
  assert.match(empty, /It defines no tasks\./);
  assert.match(empty, /Its imports map 0 specifiers\./);
  assert.match(empty, /No compilerOptions are set\./);

  const spoken = formatDenoExplain(
    JSON.stringify({
      exports: './mod.ts',
      workspace: { members: ['./a'] },
      nodeModulesDir: false,
      vendor: false,
    }),
    'en',
    'deno.json',
  );
  assert.match(spoken, /Exports \.\/mod\.ts\./);
  assert.match(spoken, /Workspace members: \.\/a\./);
  assert.match(spoken, /nodeModulesDir is off\. Vendor is off\./);
});

test('tasks: first program plus argument count, dependencies, env names only', () => {
  const spoken = formatDenoTasks(CONFIG, 'en', 'deno.jsonc');
  assert.match(spoken, /^deno\.jsonc defines 2 tasks: /);
  assert.match(spoken, /dev: runs deno with 4 arguments/);
  assert.match(
    spoken,
    /build: runs deno with 4 arguments, then 1 more command, sets env API_TOKEN \(values not spoken\), depends on dev, "Build the thing"/,
  );
  // The full command, its flags and secret values are never spoken.
  assert.doesNotMatch(spoken, /--watch|--allow-net|sekrit-token|echo done|main\.ts/);

  assert.match(
    formatDenoTasks('{}', 'en', 'deno.json'),
    /^deno\.json defines no tasks\./,
  );

  const many = JSON.stringify({
    tasks: Object.fromEntries(
      Array.from({ length: 15 }, (_, i) => [`task${i}`, 'deno run x.ts']),
    ),
  });
  const capped = formatDenoTasks(many, 'en', 'deno.json');
  assert.match(capped, /defines 15 tasks/);
  assert.match(capped, /and 3 more tasks not spoken/);
  assert.doesNotMatch(capped, /task14/);
});

test('imports: entries capped, credentials stripped, scopes noted', () => {
  const spoken = formatDenoImports(CONFIG, 'en', 'deno.jsonc', {
    name: 'import_map.json',
    text: IMPORT_MAP,
  });
  assert.match(spoken, /^It maps 5 imports: /);
  assert.match(spoken, /@std\/path maps to jsr:@std\/path@\^1\.0\.0/);
  assert.match(spoken, /lodash maps to npm:lodash@4/);
  assert.match(spoken, /secret-lib maps to cdn\.example\.com\/lib\/mod\.ts/);
  assert.match(spoken, /react maps to esm\.sh\/react@18/);
  assert.match(spoken, /private\/ maps to internal\.example\.com\/pkg\//);
  assert.match(spoken, /There are also 2 scopes: cdn\.example\.com \(1 mapping\), esm\.sh \(1 mapping\)/);
  assert.doesNotMatch(spoken, /sekrit|user:pass|token=/);

  assert.equal(
    summarizeDenoTarget('https://user:pass@host.example.com/a/b.ts?x=1#y'),
    'host.example.com/a/b.ts',
  );
  assert.match(
    formatDenoImports('{}', 'en', 'deno.json'),
    /^deno\.json maps no imports\./,
  );

  // The open file itself is an import map.
  const own = formatDenoImports(IMPORT_MAP, 'en', 'import_map.json');
  assert.match(own, /^It maps 2 imports: react maps to esm\.sh\/react@18/);
  assert.match(own, /1 scope: esm\.sh \(1 mapping\)/);
  assert.doesNotMatch(own, /sekrit|user:pass/);
});

test('import map reference: missing, remote and unreadable named honestly', () => {
  assert.equal(extractImportMapRef(CONFIG, 'deno.jsonc'), './import_map.json');
  assert.equal(extractImportMapRef('{}', 'deno.json'), undefined);

  const missing = formatDenoExplain(CONFIG, 'en', 'deno.jsonc', {
    name: 'import_map.json',
    missing: true,
  });
  assert.match(missing, /references the import map import_map\.json, which was not found on disk/);

  const remote = formatDenoImports(
    JSON.stringify({ importMap: 'https://user:pass@maps.example.com/map.json?token=sekrit' }),
    'en',
    'deno.json',
    { name: 'maps.example.com/map.json', remote: true },
  );
  assert.match(remote, /remote import map at maps\.example\.com\/map\.json; I did not fetch it/);
  assert.doesNotMatch(remote, /sekrit|user:pass/);

  const unreadableMap = formatDenoExplain(CONFIG, 'en', 'deno.jsonc', {
    name: 'import_map.json',
    text: '{\n  "imports": {\n}',
  });
  assert.match(unreadableMap, /import_map\.json, which is unreadable: .* at line \d+/);
});

test('malformed: named unreadable with line; deno.json is strict', () => {
  const broken = formatDenoExplain('{\n  "tasks": {\n}', 'en', 'deno.jsonc');
  assert.match(broken, /^deno\.jsonc is unreadable: .* at line \d+\. I did not guess/);
  assert.match(
    formatDenoTasks('not json', 'en', 'deno.json'),
    /^deno\.json is unreadable:/,
  );
  // Comments are JSONC: fine in deno.jsonc, refused in deno.json.
  assert.match(formatDenoExplain(CONFIG, 'en', 'deno.jsonc'), /is a Deno config/);
  assert.match(formatDenoExplain(CONFIG, 'en', 'deno.json'), /is unreadable/);
  // A top-level array is not a config.
  assert.match(formatDenoExplain('[1, 2]', 'en', 'deno.json'), /is unreadable/);
});

test('names, no-file and too-large refusals', () => {
  assert.ok(isDenoConfigName('deno.json'));
  assert.ok(isDenoConfigName('/workspace/deno.jsonc'));
  assert.ok(!isDenoConfigName('mydeno.json'));
  assert.ok(!isDenoConfigName('deno.toml'));
  assert.ok(isImportMapName('import_map.json'));
  assert.ok(isImportMapName('import-map.jsonc'));
  assert.ok(!isImportMapName('deno.json'));
  assert.match(
    formatDenoNoFile('scratch.js'),
    /No deno\.json or deno\.jsonc found beside scratch\.js or up to the project folder/,
  );
  assert.match(formatDenoTooLarge('deno.json'), /over one megabyte/);
});

test('hindi answers are in Devanagari', () => {
  const spoken = formatDenoExplain(CONFIG, 'hi', 'deno.jsonc', {
    name: 'import_map.json',
    text: IMPORT_MAP,
  });
  assert.match(spoken, /deno\.jsonc एक Deno config है।/);
  assert.match(spoken, /2 tasks हैं: dev, build।/);
  assert.match(spoken, /permissions config में नहीं होतीं/);
  assert.match(spoken, /मैंने deno नहीं चलाया/);
  assert.match(
    formatDenoTasks(CONFIG, 'hi', 'deno.jsonc'),
    /dev: deno चलाता है, 4 arguments/,
  );
  assert.match(
    formatDenoImports(CONFIG, 'hi', 'deno.jsonc'),
    /@std\/path से jsr:@std\/path/,
  );
  assert.match(formatDenoNoFile('scratch.js', 'hi'), /कोई deno\.json/);
});

test('phrases: english, hindi and hinglish intents', () => {
  assert.deepEqual(parseVoiceCommand('explain this deno config'), {
    type: 'explainDenoConfig',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list deno tasks'), {
    type: 'listDenoTasks',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what imports does this deno project map'),
    { type: 'denoImports', language: 'en' },
  );
  assert.deepEqual(parseVoiceCommand('explain this import map'), {
    type: 'denoImports',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('deno config samjhao'), {
    type: 'explainDenoConfig',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('यह deno समझाओ'), {
    type: 'explainDenoConfig',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('deno tasks batao'), {
    type: 'listDenoTasks',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('deno ke imports batao'), {
    type: 'denoImports',
    language: 'hi',
  });
});

test('phrases: negations refused, neighbours keep their intents', () => {
  for (const phrase of [
    'do not explain this deno config',
    'never list deno tasks',
    'deno config mat samjhao',
    'deno tasks mat batao',
    'deno मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.equal(parseVoiceCommand('list tasks').type, 'listTasks');
  assert.equal(parseVoiceCommand('list scripts').type, 'listPackageScripts');
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.equal(parseVoiceCommand('go to key imports').type, 'goToDataKey');
  assert.equal(parseVoiceCommand('list imports').type, 'listImports');
  assert.notEqual(
    parseVoiceCommand('explain this deno config with ai').type,
    'explainDenoConfig',
  );
});

test('help: deno aliases reach packages, overview and topics under cap', () => {
  assert.match(formatHelp('deno'), /Help with packages and scripts/);
  assert.match(formatHelp('import map'), /Help with packages and scripts/);
  assert.equal(formatHelp().length, 492, 'overview unchanged at 492');
  assert.equal(formatHelp('packages').length, 479, 'packages unchanged at 479');
  assert.ok(formatHelp('packages').length < 500, 'packages under 500');
  assert.ok(formatHelp().length < 500, 'overview under 500');
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const count = pkg.contributes.commands.length;
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const flat = readme.replace(/\s+/g, ' ');
  const stated = [
    ...flat.matchAll(/(\d+) commands in total/g),
    ...flat.matchAll(/There are (\d+) commands/g),
  ].map((match) => Number(match[1]));
  assert.ok(stated.length > 10, 'README states the total repeatedly');
  for (const total of stated) {
    assert.equal(total, count, 'every stated total is the real count');
  }
  assert.match(readme, /Deno config reader by voice/);
});
