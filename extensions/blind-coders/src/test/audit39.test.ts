/**
 * Audit39 cross-feature integrity — after Loops 36-38 added
 * diff-risk, lock-health, where-was-I, api-surface,
 * release-notes, test-gap, env-usage and key-conflicts in
 * quick succession, pin the seams between them (extending
 * audit36's approach for Loops 33-35, not duplicating it):
 *
 * 1. Every exact phrase declared in those eight phrase
 *    modules still routes to its own feature's intent
 *    (not hijacked by a later module, not dead behind a
 *    keyword gate narrower than its own phrase set — the
 *    exact failure audit39 found five times), and its
 *    do-not/never negations never route to the feature.
 *    The key-conflicts bound-to-key prefix forms are
 *    pinned too, including the idiom that must not match.
 * 2. Every intent type the eight modules can produce has
 *    a dispatch case in commands.ts.
 * 3. The eight pure modules survive empty, NUL-bearing,
 *    deeply nested and ~2MB inputs without throwing or
 *    hanging, and a credential-shaped token in their
 *    content, file names, branch, command ids or export
 *    names never reaches a report or a spoken answer.
 *
 * Palette parity (commandRegistration.test.ts, count
 * pinned at 555 in the feature tests), help alias
 * uniqueness + caps (help.test.ts) and README command
 * totals (feature tests) are already pinned elsewhere
 * and deliberately not duplicated here.
 * Plain node:test, no VS Code host.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseVoiceCommand } from '../parser';
import { analyseDiffRisk, formatDiffRiskReview } from '../diffRiskPure';
import {
  analyseLockfile,
  formatLockHealth,
  resolvedHost,
} from '../lockHealthPure';
import {
  formatWhereWasI,
  parseGitStatusPorcelainV2,
  speakableFileName,
} from '../whereWasIPure';
import {
  analyseApiSurface,
  formatApiSurface,
} from '../apiSurfacePure';
import {
  analyseReleaseNotes,
  classifyCommit,
  formatReleaseNotesDraft,
  parseGitLog,
  redactSubject,
} from '../releaseNotesPure';
import { analyseTestGaps, formatTestGaps } from '../testGapPure';
import {
  formatEnvUsage,
  parseDocumentedEnvKeys,
  scanEnvUsage,
} from '../envUsagePure';
import {
  analyseKeybindingSources,
  formatKeybindingConflicts,
  normalizeKey,
  parseKeybindingsText,
  parsePackageKeybindingsText,
  spokenKeyToNormalized,
  stripJsonc,
} from '../keyConflictsPure';

const SRC = path.join(__dirname, '..', '..', 'src');

/** Phrase module file -> intent types it owns. */
const FEATURES: Record<string, string[]> = {
  diffRiskPhrase: ['diffRiskReview', 'diffRiskFlags', 'diffRiskBiggest'],
  lockHealthPhrase: [
    'lockHealthExplain',
    'lockHealthDuplicates',
    'lockHealthScripts',
  ],
  whereWasIPhrase: ['whereWasI', 'openRightNow', 'needsAttention'],
  apiSurfacePhrase: ['apiSurface', 'apiExportedFunctions', 'apiDefaultExport'],
  releaseNotesPhrase: [
    'releaseNotesDraft',
    'releaseNotesFeatures',
    'releaseNotesBreaking',
  ],
  testGapPhrase: ['testGapList', 'testGapShare', 'testGapOrphans'],
  envUsagePhrase: ['envUsageUsed', 'envUsageMissing', 'envUsageUnused'],
  keyConflictsPhrase: [
    'keybindingConflicts',
    'whichShortcutsConflict',
    'boundToKey',
  ],
};

/**
 * Exact phrases declared in a phrase module: string literals
 * alone on a line inside a Set/array (house style).
 */
function declaredPhrases(moduleName: string): string[] {
  const source = fs.readFileSync(
    path.join(SRC, `${moduleName}.ts`),
    'utf8',
  );
  const phrases = [...source.matchAll(/^\s*'([^']+)',?\s*$/gm)].map(
    (m) => m[1],
  );
  return [...new Set(phrases)];
}

test('audit39: every exact phrase of the 8 newest features routes to its own intent', () => {
  let checked = 0;
  for (const [moduleName, allowed] of Object.entries(FEATURES)) {
    const phrases = declaredPhrases(moduleName);
    assert.ok(
      phrases.length >= 30,
      `${moduleName} declares phrases (${phrases.length})`,
    );
    for (const phrase of phrases) {
      const intent = parseVoiceCommand(phrase);
      assert.ok(
        allowed.includes(intent.type),
        `"${phrase}" (${moduleName}) -> ${intent.type}, want one of ${allowed.join('/')}`,
      );
      checked++;
    }
  }
  assert.ok(checked >= 350, `checked ${checked} phrases`);
});

test('audit39: negations of the 8 newest features never route to the feature', () => {
  for (const [moduleName, allowed] of Object.entries(FEATURES)) {
    for (const phrase of declaredPhrases(moduleName)) {
      for (const negated of [`do not ${phrase}`, `never ${phrase}`]) {
        const intent = parseVoiceCommand(negated);
        assert.ok(
          !allowed.includes(intent.type),
          `"${negated}" must not route to ${moduleName}, got ${intent.type}`,
        );
      }
    }
  }
});

test('audit39: bound-to-key prefix forms route, idioms do not', () => {
  for (const phrase of [
    'what is bound to ctrl alt space',
    'what does ctrl alt space do',
    'ctrl alt space par kya bound hai',
    'ctrl alt space पर क्या bound है',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'boundToKey', phrase);
    assert.notEqual(
      parseVoiceCommand(`do not ${phrase}`).type,
      'boundToKey',
      phrase,
    );
  }
  assert.notEqual(
    parseVoiceCommand('what is bound to happen').type,
    'boundToKey',
  );
});

test('audit39: every intent the 8 newest features produce has a dispatch case', () => {
  const commands = fs.readFileSync(
    path.join(SRC, 'commands.ts'),
    'utf8',
  );
  for (const [moduleName, allowed] of Object.entries(FEATURES)) {
    const source = fs.readFileSync(
      path.join(SRC, `${moduleName}.ts`),
      'utf8',
    );
    const types = new Set(
      [...source.matchAll(/type: '([a-zA-Z]+)'/g)].map((m) => m[1]),
    );
    types.delete('unknown');
    assert.deepEqual(
      [...types].sort(),
      [...allowed].sort(),
      `${moduleName} intent set`,
    );
    for (const type of types) {
      assert.ok(
        commands.includes(`case '${type}':`),
        `commands.ts dispatches '${type}' from ${moduleName}`,
      );
    }
  }
});

const TOKEN = 'sk-live-ABCDEFGHIJKLMNOP1234567890';

test('audit39: newest pure modules survive malformed and huge input in bounded time', () => {
  const inputs = [
    '',
    ' ',
    '\0\0\0',
    TOKEN,
    `api_key=${TOKEN}`,
    'x'.repeat(2_000_000),
    '// comment\n'.repeat(150_000),
    '   \n'.repeat(200_000),
    '{'.repeat(500_000),
    '['.repeat(500_000),
    '{"a":'.repeat(200_000),
    'word '.repeat(400_000),
    'export const a = 1;\n'.repeat(50_000),
    'process.env.FOO;\n'.repeat(50_000),
  ];
  const runs: Array<[string, (s: string) => unknown]> = [
    ['analyseDiffRisk', (s) => analyseDiffRisk(s, ['src/new.ts'])],
    [
      'formatDiffRiskReview',
      (s) => formatDiffRiskReview(analyseDiffRisk(s)),
    ],
    ['analyseLockfile.npm', (s) => analyseLockfile(s, 'package-lock.json')],
    ['analyseLockfile.yarn', (s) => analyseLockfile(s, 'yarn.lock')],
    ['analyseLockfile.pnpm', (s) => analyseLockfile(s, 'pnpm-lock.yaml')],
    ['resolvedHost', (s) => resolvedHost(s)],
    ['parseGitStatusPorcelainV2', (s) => parseGitStatusPorcelainV2(s)],
    ['speakableFileName', (s) => speakableFileName(s)],
    [
      'formatWhereWasI',
      (s) =>
        formatWhereWasI({
          activeFile: s,
          activeLine: 1,
          openEditors: [{ name: s, dirty: true }],
          git: parseGitStatusPorcelainV2(s),
          lastCommand: s,
          hour: 10,
        }),
    ],
    ['analyseApiSurface.ts', (s) => analyseApiSurface(s, false)],
    ['analyseApiSurface.py', (s) => analyseApiSurface(s, true)],
    [
      'formatApiSurface',
      (s) => formatApiSurface(analyseApiSurface(s, false), 'f.ts'),
    ],
    ['redactSubject', (s) => redactSubject(s)],
    [
      'classifyCommit',
      (s) =>
        classifyCommit({
          hash: 'abc',
          parents: [],
          authorName: 'A',
          date: '2026-01-01',
          subject: s,
          body: s,
        }),
    ],
    [
      'releaseNotes',
      (s) =>
        formatReleaseNotesDraft(analyseReleaseNotes(parseGitLog(s)), {
          sinceTag: null,
        }),
    ],
    ['analyseTestGaps', (s) => analyseTestGaps([s, 'src/a.ts'])],
    ['formatTestGaps', (s) => formatTestGaps(analyseTestGaps([s]))],
    [
      'scanEnvUsage',
      (s) => scanEnvUsage([{ path: 'src/a.ts', text: s }]),
    ],
    [
      'formatEnvUsage',
      (s) =>
        formatEnvUsage(
          scanEnvUsage([{ path: 'src/a.ts', text: s }]),
          'this code',
        ),
    ],
    ['parseDocumentedEnvKeys', (s) => parseDocumentedEnvKeys(s)],
    ['parseKeybindingsText', (s) => parseKeybindingsText(s)],
    [
      'parsePackageKeybindingsText',
      (s) => parsePackageKeybindingsText(s),
    ],
    [
      'analyseKeybindingSources',
      (s) =>
        analyseKeybindingSources([
          { label: 'user', text: s, kind: 'keybindings' },
        ]),
    ],
    ['normalizeKey', (s) => normalizeKey(s)],
    ['spokenKeyToNormalized', (s) => spokenKeyToNormalized(s)],
    ['stripJsonc', (s) => stripJsonc(s)],
  ];
  for (const [name, run] of runs) {
    for (const input of inputs) {
      const start = Date.now();
      const out = run(input);
      assert.ok(
        Date.now() - start < 3000,
        `${name} bounded on ${input.length}-char input`,
      );
      // Raw key/documented-name echo helpers are exempt from
      // the secret assert (their spoken callers redact); the
      // structured secret test below pins the spoken paths.
      if (
        name === 'normalizeKey' ||
        name === 'parseDocumentedEnvKeys' ||
        name === 'stripJsonc' ||
        name === 'parseKeybindingsText' ||
        name === 'parsePackageKeybindingsText'
      ) {
        continue;
      }
      const rendered =
        typeof out === 'string' ? out : (JSON.stringify(out) ?? '');
      assert.ok(
        !rendered.includes(TOKEN),
        `${name} never echoes the token (input ${input.length} chars)`,
      );
    }
  }
});

test('audit39: credential-shaped content and names never reach reports or speech', () => {
  const spoken: string[] = [];
  const diff = analyseDiffRisk(
    `diff --git a/src/${TOKEN}.ts b/src/${TOKEN}.ts\n` +
      `--- a/src/${TOKEN}.ts\n+++ b/src/${TOKEN}.ts\n` +
      `@@ -1 +1 @@\n+const k = "${TOKEN}";\n`,
    [`src/${TOKEN}.ts`],
  );
  spoken.push(JSON.stringify(diff), formatDiffRiskReview(diff));

  const lock = analyseLockfile(
    JSON.stringify({
      name: 'x',
      lockfileVersion: 3,
      packages: {
        '': { name: 'x' },
        [`node_modules/${TOKEN}`]: {
          version: '1.0.0',
          hasInstallScript: true,
          deprecated: `use other ${TOKEN}`,
          resolved: `https://user:${TOKEN}@registry.example.com/a.tgz`,
        },
      },
    }),
    'package-lock.json',
  );
  assert.ok(lock.ok);
  if (lock.ok) {
    spoken.push(
      JSON.stringify(lock.health),
      formatLockHealth(lock.health, 'package-lock.json'),
    );
  }

  spoken.push(
    formatWhereWasI({
      activeFile: `src/${TOKEN}.ts`,
      activeLine: 1,
      openEditors: [{ name: `src/${TOKEN}.ts` }],
      git: parseGitStatusPorcelainV2(`# branch.head ${TOKEN}\n`),
      lastCommand: `run ${TOKEN}`,
      hour: 10,
    }),
  );

  const api = analyseApiSurface(
    `export const k = "${TOKEN}";\nexport { a } from './${TOKEN}';\n`,
    false,
  );
  spoken.push(JSON.stringify(api), formatApiSurface(api, `${TOKEN}.ts`));
  spoken.push(
    JSON.stringify(analyseApiSurface(`__all__ = ["${TOKEN}"]\n`, true)),
  );

  const log = [
    'abc123',
    '',
    'Author',
    '2026-01-01',
    `feat: add ${TOKEN}`,
    `BREAKING CHANGE: ${TOKEN}`,
  ].join('\x1f');
  const release = analyseReleaseNotes(parseGitLog(log));
  spoken.push(JSON.stringify(release), formatReleaseNotesDraft(release, { sinceTag: null }));

  const gaps = analyseTestGaps([`src/${TOKEN}.ts`, 'src/a.ts']);
  spoken.push(JSON.stringify(gaps), formatTestGaps(gaps));

  const envScan = scanEnvUsage([
    { path: `src/${TOKEN}.ts`, text: `const k = "${TOKEN}"; process.env.API_KEY;` },
    { path: 'src/b.ts', text: 'process.env.API_KEY;' },
  ]);
  spoken.push(formatEnvUsage(envScan, 'this code'));

  const keys = analyseKeybindingSources([
    {
      label: 'user',
      kind: 'keybindings',
      text: JSON.stringify([
        { key: 'ctrl+a', command: `ext.${TOKEN}`, when: TOKEN },
        { key: 'ctrl+a', command: 'other.cmd', when: TOKEN },
      ]),
    },
  ]);
  spoken.push(JSON.stringify(keys), formatKeybindingConflicts(keys));

  for (const text of spoken) {
    assert.ok(!text.includes(TOKEN), text.slice(0, 200));
  }
});
