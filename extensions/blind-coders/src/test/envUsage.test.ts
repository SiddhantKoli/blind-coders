/**
 * Environment-variable usage reader tests — every language
 * pattern (process/import.meta/Deno, Python os.environ and
 * getenv, C getenv, Rust env::var, Java System.getenv, Go,
 * C#, Ruby, PHP), destructuring, fallback detection as a
 * boolean with the default value never in any output,
 * documented/undocumented diff against example key names,
 * caps and truncation honesty, env files refused as code,
 * phrases in English, Hinglish and Devanagari Hindi,
 * negations refused, neighbours (safe env reader, explain
 * file, workspace search) not hijacked, and help caps.
 * Plain node:test; the editor wiring is covered end to end
 * in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  ENV_USAGE_NAME_CAP,
  compareEnvUsage,
  formatEnvFileNotCode,
  formatEnvUsage,
  formatEnvUsageMissing,
  formatEnvUsageUnused,
  formatNoExampleForEnvUsage,
  formatNoFileForEnvUsage,
  isEnvUsageScannablePath,
  parseDocumentedEnvKeys,
  scanEnvUsage,
} from '../envUsagePure';
import { parseVoiceCommand } from '../parser';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';

const JS_FIXTURE = `
const a = process.env.DATABASE_URL;
const b = process.env['API_KEY'] || 'fallback-secret-1';
const c = import.meta.env.VITE_MODE ?? 'dev-secret';
const d = Deno.env.get('DENO_TOKEN');
const e = process.env.DATABASE_URL;
const { PORT = '3000-secret', HOST: host, REGION } = process.env;
// process.env.COMMENTED_OUT
const s = "process.env.IN_STRING";
const dyn = process.env[someVar];
`;

const PY_FIXTURE = `
import os
a = os.environ['PY_A']
b = os.environ.get('PY_B', 'py-secret')
c = os.getenv('PY_C')
d = os.getenv('PY_D') or 'other-secret'
e = getenv('PY_E')
# os.getenv('PY_COMMENT')
`;

const OTHER_FIXTURE = `
char *h = getenv("C_HOME");
let k = env::var("RUST_KEY").unwrap_or_else(|_| "rust-secret".into());
let o = std::env::var_os("RUST_OS");
String j = System.getenv("JAVA_HOME");
p := os.Getenv("GO_PATH");
var cs = Environment.GetEnvironmentVariable("CS_VAR");
r = ENV.fetch('RUBY_ENV', 'ruby-secret')
r2 = ENV['RUBY_A']
$php = $_ENV['PHP_A'];
$php2 = getenv('PHP_B');
`;

function byName(scan: ReturnType<typeof scanEnvUsage>) {
  return new Map(scan.entries.map((entry) => [entry.name, entry]));
}

test('js/ts patterns: dotted, bracket, import.meta, deno, destructuring', () => {
  const scan = scanEnvUsage([{ path: 'src/app.ts', text: JS_FIXTURE }]);
  const names = byName(scan);
  assert.deepEqual(
    [...names.keys()].sort(),
    [
      'API_KEY',
      'DATABASE_URL',
      'DENO_TOKEN',
      'HOST',
      'PORT',
      'REGION',
      'VITE_MODE',
    ],
  );
  assert.equal(names.get('DATABASE_URL')?.count, 2);
  assert.equal(names.get('DATABASE_URL')?.hasFallback, false);
  assert.equal(names.get('API_KEY')?.hasFallback, true);
  assert.equal(names.get('VITE_MODE')?.hasFallback, true);
  assert.equal(names.get('DENO_TOKEN')?.hasFallback, false);
  assert.equal(names.get('PORT')?.hasFallback, true);
  assert.equal(names.get('HOST')?.hasFallback, false);
  assert.equal(names.get('COMMENTED_OUT'), undefined);
  assert.equal(names.get('IN_STRING'), undefined);
  assert.equal(scan.totalReferences, 8);
  assert.equal(scan.filesScanned, 1);
  assert.equal(scan.truncated, false);
});

test('python patterns: environ bracket/get, getenv, or-fallback', () => {
  const scan = scanEnvUsage([{ path: 'app.py', text: PY_FIXTURE }]);
  const names = byName(scan);
  assert.deepEqual(
    [...names.keys()].sort(),
    ['PY_A', 'PY_B', 'PY_C', 'PY_D', 'PY_E'],
  );
  assert.equal(names.get('PY_B')?.hasFallback, true, 'default arg');
  assert.equal(names.get('PY_D')?.hasFallback, true, 'or fallback');
  assert.equal(names.get('PY_A')?.hasFallback, false);
  assert.equal(names.get('PY_C')?.hasFallback, false);
  assert.equal(names.get('PY_COMMENT'), undefined);
});

test('c, rust, java, go, csharp, ruby and php patterns', () => {
  const scan = scanEnvUsage([{ path: 'mixed.txt', text: OTHER_FIXTURE }]);
  const names = byName(scan);
  assert.deepEqual(
    [...names.keys()].sort(),
    [
      'CS_VAR',
      'C_HOME',
      'GO_PATH',
      'JAVA_HOME',
      'PHP_A',
      'PHP_B',
      'RUBY_A',
      'RUBY_ENV',
      'RUST_KEY',
      'RUST_OS',
    ],
  );
  assert.equal(names.get('RUST_KEY')?.hasFallback, true, 'unwrap_or_else');
  assert.equal(names.get('RUBY_ENV')?.hasFallback, true, 'fetch default');
  assert.equal(names.get('C_HOME')?.hasFallback, false);
  assert.equal(names.get('JAVA_HOME')?.hasFallback, false);
});

test('aggregation across files with capped file lists', () => {
  const scan = scanEnvUsage([
    { path: 'src/a.ts', text: 'process.env.SHARED; process.env.ONLY_A;' },
    { path: 'src/b.ts', text: "process.env.SHARED || 'x';" },
    { path: 'src/c.ts', text: 'process.env.SHARED;' },
    { path: 'src/d.ts', text: 'process.env.SHARED;' },
  ]);
  const shared = byName(scan).get('SHARED');
  assert.equal(shared?.count, 4);
  assert.equal(shared?.fileCount, 4);
  assert.equal(shared?.hasFallback, true);
  assert.equal(shared?.fallbackCount, 1);
  const spoken = formatEnvUsage(scan, 'This project (4 files scanned)');
  assert.match(spoken, /SHARED \(4 uses, fallback: yes, in src\/a\.ts, src\/b\.ts, src\/c\.ts, and 1 more files\)/);
  assert.match(spoken, /ONLY_A \(1 use, fallback: no/);
  assert.match(spoken, /Names only; I never read or speak values\./);
});

test('secret defaults and example values never appear in output', () => {
  const scan = scanEnvUsage([
    { path: 'src/app.ts', text: JS_FIXTURE },
    { path: 'app.py', text: PY_FIXTURE },
    { path: 'mixed.txt', text: OTHER_FIXTURE },
  ]);
  const documented = parseDocumentedEnvKeys(
    'DATABASE_URL=postgres://user:example-secret@host/db\n' +
      'API_KEY=example-secret-2\nexport UNUSED_ONE=example-secret-3\n' +
      'DATABASE_URL=duplicate-secret\n# comment\n',
  );
  assert.deepEqual(documented, ['DATABASE_URL', 'API_KEY', 'UNUSED_ONE']);
  const outputs = [
    formatEnvUsage(scan, 'app.ts'),
    formatEnvUsage(scan, 'app.ts', 'hi'),
    formatEnvUsageMissing(scan, documented, '.env.example'),
    formatEnvUsageMissing(scan, documented, '.env.example', 'hi'),
    formatEnvUsageUnused(scan, documented, '.env.example'),
    formatEnvUsageUnused(scan, documented, '.env.example', 'hi'),
    JSON.stringify(scan),
    JSON.stringify(compareEnvUsage(scan, documented)),
  ].join('\n');
  for (const secret of [
    'fallback-secret-1',
    'dev-secret',
    '3000-secret',
    'py-secret',
    'other-secret',
    'rust-secret',
    'ruby-secret',
    'example-secret',
    'duplicate-secret',
    'postgres://',
  ]) {
    assert.ok(!outputs.includes(secret), `never spoken: ${secret}`);
  }
});

test('documented diff: used-undocumented and documented-unused', () => {
  const scan = scanEnvUsage([
    {
      path: 'src/app.ts',
      text: 'process.env.USED_AND_DOCUMENTED; process.env.USED_ONLY;',
    },
  ]);
  const documented = ['USED_AND_DOCUMENTED', 'DOCUMENTED_ONLY'];
  assert.deepEqual(compareEnvUsage(scan, documented), {
    usedUndocumented: ['USED_ONLY'],
    documentedUnused: ['DOCUMENTED_ONLY'],
    documentedUsed: ['USED_AND_DOCUMENTED'],
  });
  assert.match(
    formatEnvUsageMissing(scan, documented, '.env.example'),
    /^1 environment variable is used in code but missing from \.env\.example: USED_ONLY\./,
  );
  assert.match(
    formatEnvUsageUnused(scan, documented, '.env.sample'),
    /^1 documented environment variable in \.env\.sample is never used in code: DOCUMENTED_ONLY\./,
  );
  const clean = scanEnvUsage([
    { path: 'a.ts', text: 'process.env.USED_AND_DOCUMENTED;' },
  ]);
  assert.match(
    formatEnvUsageMissing(clean, ['USED_AND_DOCUMENTED'], '.env.example'),
    /^Every environment variable the code reads is documented/,
  );
  assert.match(
    formatEnvUsageUnused(clean, ['USED_AND_DOCUMENTED'], '.env.example'),
    /^Every environment variable documented in \.env\.example is used/,
  );
  assert.match(
    formatEnvUsage(scanEnvUsage([{ path: 'a.ts', text: 'const x = 1;' }]), 'a.ts'),
    /^a\.ts reads no environment variables\./,
  );
});

test('caps: names, files, file size, truncation honesty', () => {
  const many = Array.from(
    { length: ENV_USAGE_NAME_CAP + 5 },
    (_, i) => `process.env.VAR_${i};`,
  ).join('\n');
  const spoken = formatEnvUsage(
    scanEnvUsage([{ path: 'a.ts', text: many }]),
    'a.ts',
  );
  assert.match(spoken, /and 5 more/);
  assert.doesNotMatch(spoken, new RegExp(`VAR_${ENV_USAGE_NAME_CAP + 4} \\(`));

  const capped = scanEnvUsage(
    [
      { path: 'a.ts', text: 'process.env.A;' },
      { path: 'b.ts', text: 'process.env.B;' },
      { path: 'c.ts', text: 'process.env.C;' },
    ],
    { maxFiles: 2 },
  );
  assert.equal(capped.filesScanned, 2);
  assert.equal(capped.truncated, true);
  assert.match(
    formatEnvUsage(capped, 'This project'),
    /The scan hit its cap, so this list may be incomplete\./,
  );

  const oversized = scanEnvUsage(
    [{ path: 'a.ts', text: `process.env.EARLY; ${'x'.repeat(500)}` }],
    { maxFileChars: 100 },
  );
  assert.equal(oversized.truncated, true);
  assert.equal(byName(oversized).get('EARLY')?.count, 1);
});

test('env files and generated folders are refused as code', () => {
  assert.equal(isEnvUsageScannablePath('.env'), false);
  assert.equal(isEnvUsageScannablePath('apps/api/.env.local'), false);
  assert.equal(isEnvUsageScannablePath('.env.example'), false);
  assert.equal(isEnvUsageScannablePath('node_modules/pkg/index.js'), false);
  assert.equal(isEnvUsageScannablePath('src/app.ts'), true);
  const scan = scanEnvUsage([
    { path: '.env', text: 'process.env.NEVER_SCANNED' },
    { path: 'dist/bundle.js', text: 'process.env.ALSO_NOT' },
    { path: 'src/bin.dat', text: 'process.env.BINARY\0' },
  ]);
  assert.equal(scan.entries.length, 0);
  assert.equal(scan.filesScanned, 0);
  assert.equal(scan.filesSkipped, 3);
  assert.match(formatEnvFileNotCode('.env'), /^\.env is an env file, not code/);
  assert.match(formatNoExampleForEnvUsage(), /never open a real \.env/);
  assert.match(formatNoFileForEnvUsage(), /^No file is open/);
});

test('hindi answers are devanagari', () => {
  const scan = scanEnvUsage([{ path: 'app.ts', text: JS_FIXTURE }]);
  const spoken = formatEnvUsage(scan, 'app.ts', 'hi');
  assert.match(spoken, /environment variables पढ़ता है/);
  assert.match(spoken, /default मौजूद है/);
  assert.match(spoken, /सिर्फ़ नाम/);
  assert.match(
    formatEnvUsageMissing(scan, ['DATABASE_URL'], '.env.example', 'hi'),
    /दर्ज नहीं हैं/,
  );
  assert.match(
    formatEnvUsageUnused(scan, ['UNUSED_ONE'], '.env.example', 'hi'),
    /कहीं नहीं पढ़े जाते/,
  );
  assert.match(formatNoFileForEnvUsage('hi'), /कोई file खुली नहीं है/);
  assert.match(formatNoExampleForEnvUsage('hi'), /असली \.env कभी नहीं खोलता/);
});

test('phrases parse: english', () => {
  for (const phrase of [
    'what environment variables does this code use',
    'which env vars does this code use',
    'what env vars are used in this file',
    'list env vars used in this code',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'envUsageUsed', language: 'en' },
      phrase,
    );
  }
  for (const phrase of [
    'which env vars are missing from the example file',
    'which env vars are missing from env example',
    'which used env vars are not documented',
    'what env variables are used but not documented',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'envUsageMissing', language: 'en' },
      phrase,
    );
  }
  for (const phrase of [
    'which documented env vars are unused',
    'which documented environment variables are unused',
    'which env vars in the example file are unused',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'envUsageUnused', language: 'en' },
      phrase,
    );
  }
});

test('phrases parse: hinglish and devanagari answer in hindi', () => {
  assert.deepEqual(
    parseVoiceCommand('ye code kaun se environment variables use karta hai'),
    { type: 'envUsageUsed', language: 'hi' },
  );
  assert.deepEqual(
    parseVoiceCommand('is code mein kaun se env vars use hote hain'),
    { type: 'envUsageUsed', language: 'hi' },
  );
  assert.deepEqual(
    parseVoiceCommand('यह code कौन से environment variables use करता है'),
    { type: 'envUsageUsed', language: 'hi' },
  );
  assert.deepEqual(
    parseVoiceCommand('kaun se env vars example file mein missing hain'),
    { type: 'envUsageMissing', language: 'hi' },
  );
  assert.deepEqual(
    parseVoiceCommand('कौन से env vars example file में missing हैं'),
    { type: 'envUsageMissing', language: 'hi' },
  );
  assert.deepEqual(
    parseVoiceCommand('kaun se documented env vars unused hain'),
    { type: 'envUsageUnused', language: 'hi' },
  );
  assert.deepEqual(
    parseVoiceCommand('कौन से documented env vars unused हैं'),
    { type: 'envUsageUnused', language: 'hi' },
  );
});

test('negations are refused, never read as the command', () => {
  for (const phrase of [
    'do not tell me what environment variables this code uses',
    'do not list env vars used in this code',
    "don't tell me which documented env vars are unused",
    'never list env vars used in this code',
    'env vars use mat batao',
    'documented env vars unused mat batao',
    'use होने वाले env vars मत बताओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('neighbours are not hijacked', () => {
  // Safe env reader keeps its phrases, including value refusal.
  assert.equal(parseVoiceCommand('list env keys').type, 'listEnvKeys');
  assert.equal(
    parseVoiceCommand('what variables are in this env file').type,
    'listEnvKeys',
  );
  assert.equal(
    parseVoiceCommand('compare env with env example').type,
    'compareEnvExample',
  );
  assert.equal(
    parseVoiceCommand('what env files are in this project').type,
    'listEnvFiles',
  );
  assert.equal(
    parseVoiceCommand('what is the value of database_url').type,
    'envValuesRefused',
  );
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.equal(
    parseVoiceCommand('search the project for login').type,
    'searchWorkspace',
  );
  assert.notEqual(
    parseVoiceCommand('ask the codebase where is login').type,
    'envUsageUsed',
  );
  assert.notEqual(
    parseVoiceCommand('use this env file').type,
    'envUsageUsed',
  );
});

test('help: aliases only, no new topic, caps and uniqueness hold', () => {
  assert.ok(formatHelp().length < 500, 'overview stays under 500');
  assert.equal(formatHelp().length, 492);
  for (const topic of HELP_TOPICS) {
    assert.ok(
      formatHelp(topic.id).length < 500,
      `${topic.id} help stays under 500`,
    );
  }
  assert.equal(resolveHelpTopic('env usage')?.id, 'files');
  assert.equal(resolveHelpTopic('environment variables')?.id, 'files');
  assert.equal(resolveHelpTopic('documented env vars')?.id, 'files');
  assert.equal(resolveHelpTopic('unused env vars')?.id, 'files');
  const seen = new Map<string, string>();
  for (const topic of HELP_TOPICS) {
    for (const alias of topic.aliases) {
      assert.ok(
        !seen.has(alias),
        `alias "${alias}" in both ${seen.get(alias)} and ${topic.id}`,
      );
      seen.set(alias, topic.id);
    }
  }
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const count = pkg.contributes.commands.length;
  assert.equal(count, 561);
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
  assert.match(readme, /Environment-variable usage by voice/);
});

test('audit39: credential-shaped names and paths are never spoken', () => {
  const token = 'sk-live-ABCDEFGHIJKLMNOP1234567890';
  const scan = scanEnvUsage([
    { path: `src/${token}.ts`, text: 'process.env.API_KEY;' },
    { path: 'src/b.ts', text: 'process.env.API_KEY;' },
  ]);
  assert.ok(!formatEnvUsage(scan, 'this code').includes(token));
  assert.ok(
    !formatEnvUsageMissing(scan, [], `${token}.example`).includes(token),
  );
});
