/**
 * tsconfig reader tests — JSONC parsing (comments, trailing
 * commas, braces inside strings), extends-chain merging with
 * provenance (relative bases, array extends, cycles, unresolved
 * and malformed bases reported unknown rather than guessed),
 * strict-family flags individually, target/module/resolution,
 * outDir/rootDir, path aliases, include/exclude/files counts,
 * allowJs/checkJs/sourceMap/declaration, spoken English and
 * Hindi, phrase parsing with negations refused and neighbours
 * (JSON keys, file info, settings) not hijacked, help lengths,
 * and every stated README command total matching package.json.
 * Plain node:test; the editor wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatTsconfigExplain,
  formatTsconfigFailure,
  formatTsconfigStrict,
  formatTsconfigTarget,
  isTsconfigFileName,
  strictFamily,
  strictFlag,
  summarizeTsconfig,
} from '../tsconfigPure';
import type {
  ExtendsResolver,
  TsconfigSummary,
} from '../tsconfigPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp, resolveHelpTopic } from '../help';

/** Resolver over a spec -> {name, text} map; id is the name. */
function resolver(
  bases: Record<string, { name: string; text: string }>,
): ExtendsResolver {
  return async (spec) => {
    const base = bases[spec];
    return base ? { id: base.name, name: base.name, text: base.text } : undefined;
  };
}

async function summary(
  text: string,
  fileName = 'tsconfig.json',
  bases?: Record<string, { name: string; text: string }>,
): Promise<TsconfigSummary> {
  const result = await summarizeTsconfig(
    text,
    fileName,
    bases ? resolver(bases) : undefined,
  );
  assert.ok(result.ok, `config summarizes: ${fileName}`);
  return result;
}

const FULL = `{
  // app config
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "strictNullChecks": false,
    "outDir": "dist",
    "rootDir": "src",
    "allowJs": true,
    "checkJs": true,
    "sourceMap": true,
    "declaration": true,
    "baseUrl": ".",
    "paths": { "@/*": ["src/*"], "@lib/*": ["src/lib/*", "vendor/lib/*"] },
    "lib": ["ES2022", "DOM"],
    "jsx": "react-jsx",
  },
  "include": ["src", "test"],
  "exclude": ["node_modules", "dist"],
  "files": ["src/main.ts"],
}`;

test('file names: tsconfig/jsconfig variants claimed, others not', () => {
  for (const name of [
    'tsconfig.json',
    'tsconfig.app.json',
    'tsconfig-base.json',
    'jsconfig.json',
    'src/tsconfig.json',
    'C:\\proj\\tsconfig.json',
    'TSCONFIG.JSON',
  ]) {
    assert.ok(isTsconfigFileName(name), name);
  }
  for (const name of [
    'package.json',
    'mytsconfig.json',
    'tsconfig.txt',
    'tsconfig',
    'config.json',
    'settings.json',
  ]) {
    assert.ok(!isTsconfigFileName(name), name);
  }
});

test('explain: JSONC comments and trailing commas, every section spoken', async () => {
  const spoken = formatTsconfigExplain(await summary(FULL));
  assert.match(spoken, /tsconfig\.json is a TypeScript config/);
  assert.match(spoken, /does not extend any other config/);
  assert.match(spoken, /target ES2022; module NodeNext; moduleResolution NodeNext/);
  assert.match(spoken, /Lib: ES2022, DOM/);
  assert.match(spoken, /JSX mode is react-jsx/);
  assert.match(spoken, /outDir dist; rootDir src/);
  assert.match(spoken, /sourceMap on/);
  assert.match(spoken, /declaration on/);
  assert.match(spoken, /allowJs on; checkJs on/);
  assert.match(spoken, /baseUrl is \./);
  assert.match(spoken, /2 path aliases: @\/\* to src\/\*, @lib\/\* to src\/lib\/\* and 1 more target/);
  assert.match(spoken, /include has 2 entries: src, test/);
  assert.match(spoken, /exclude has 2 entries: node_modules, dist/);
  assert.match(spoken, /files has 1 entry: src\/main\.ts/);
});

test('explain: a brace inside a string does not close the object', async () => {
  const result = await summary(
    '{"compilerOptions":{"target":"ES2020","paths":{"@x/*":["src/}/*"]}}}',
  );
  assert.match(formatTsconfigExplain(result), /target ES2020/);
  assert.match(formatTsconfigExplain(result), /@x\/\* to src\/\}\/\*/);
});

test('strict: family flags individually, explicit off under strict named', async () => {
  const result = await summary(FULL);
  const family = strictFamily(result);
  assert.equal(family.length, 8);
  const byName = new Map(family.map((flag) => [flag.name, flag]));
  assert.equal(byName.get('noImplicitAny')?.value, true);
  assert.equal(byName.get('noImplicitAny')?.source, 'strict');
  assert.equal(byName.get('strictNullChecks')?.value, false);
  assert.equal(byName.get('strictNullChecks')?.source, 'explicit');
  assert.equal(byName.get('alwaysStrict')?.value, true);
  const spoken = formatTsconfigStrict(result);
  assert.match(spoken, /^Yes, strict mode is on in tsconfig\.json\./);
  assert.match(spoken, /strictNullChecks is turned off explicitly/);
  assert.match(spoken, /noImplicitAny on, strictNullChecks off \(set explicitly\)/);
  assert.match(spoken, /useUnknownInCatchVariables on/);
});

test('strict: off by default, explicit on flags still listed', async () => {
  const result = await summary(
    '{"compilerOptions":{"noImplicitAny":true,"strictNullChecks":true}}',
  );
  assert.deepEqual(strictFlag(result), {
    name: 'strict',
    value: false,
    source: 'default',
  });
  const spoken = formatTsconfigStrict(result);
  assert.match(spoken, /^No, strict mode is off .*not set, the default is off/);
  assert.match(spoken, /noImplicitAny, strictNullChecks are turned on explicitly/);
  assert.match(spoken, /strictFunctionTypes off/);
});

test('strict: explicit false in child beats strict true in base', async () => {
  const result = await summary(
    '{"extends":"./base.json","compilerOptions":{"strict":false}}',
    'tsconfig.json',
    {
      './base.json': {
        name: 'tsconfig.base.json',
        text: '{"compilerOptions":{"strict":true,"noImplicitAny":true}}',
      },
    },
  );
  const spoken = formatTsconfigStrict(result);
  assert.match(spoken, /^No, strict mode is off/);
  // The base's explicit noImplicitAny survives the child's strict:false.
  assert.match(spoken, /noImplicitAny on \(set explicitly\)/);
  assert.match(spoken, /strictNullChecks off/);
});

test('extends: chain merged with provenance, child overrides base', async () => {
  const result = await summary(
    '{"extends":"./tsconfig.base.json","compilerOptions":{"module":"ESNext"}}',
    'tsconfig.json',
    {
      './tsconfig.base.json': {
        name: 'tsconfig.base.json',
        text: '{"extends":"./grand.json","compilerOptions":{"target":"ES2022","module":"CommonJS","strict":true}}',
      },
      './grand.json': {
        name: 'grand.json',
        text: '{"compilerOptions":{"target":"ES2019","outDir":"build"}}',
      },
    },
  );
  assert.equal(result.extendsChain.length, 2);
  const spoken = formatTsconfigExplain(result);
  assert.match(spoken, /tsconfig\.json extends \.\/tsconfig\.base\.json, resolved as tsconfig\.base\.json/);
  assert.match(spoken, /tsconfig\.base\.json extends \.\/grand\.json, resolved as grand\.json/);
  assert.match(spoken, /target ES2022 \(inherited from tsconfig\.base\.json\)/);
  assert.match(spoken, /module ESNext;/);
  assert.match(spoken, /outDir build \(inherited from grand\.json\)/);
  assert.match(formatTsconfigTarget(result), /compiles to ES2022/);
  assert.match(formatTsconfigStrict(result), /strict mode is on .*inherited from tsconfig\.base\.json/);
});

test('extends: array form, later entries win over earlier ones', async () => {
  const result = await summary(
    '{"extends":["./a.json","./b.json"],"compilerOptions":{}}',
    'tsconfig.json',
    {
      './a.json': {
        name: 'a.json',
        text: '{"compilerOptions":{"target":"ES2018","strict":true}}',
      },
      './b.json': {
        name: 'b.json',
        text: '{"compilerOptions":{"target":"ES2021"}}',
      },
    },
  );
  const spoken = formatTsconfigExplain(result);
  assert.match(spoken, /target ES2021 \(inherited from b\.json\)/);
  assert.match(spoken, /strict mode is on .*inherited from a\.json/);
});

test('extends: unresolved base named, inherited settings unknown not defaulted', async () => {
  const result = await summary(
    '{"extends":"@tsconfig/node20","compilerOptions":{"outDir":"dist"}}',
    'tsconfig.json',
    {},
  );
  assert.deepEqual(result.unresolved, ['@tsconfig/node20']);
  assert.ok(result.hasUnresolved);
  const spoken = formatTsconfigExplain(result);
  assert.match(spoken, /extends @tsconfig\/node20, which could not be found/);
  assert.match(spoken, /reported as unknown, not guessed/);
  assert.match(spoken, /target is not set in this file and a base config could not be found/);
  assert.match(spoken, /allowJs is not set in this file .* it is unknown/);
  assert.doesNotMatch(spoken, /default is off/);
  assert.match(formatTsconfigStrict(result), /cannot tell whether strict mode is on/);
  assert.match(formatTsconfigTarget(result), /cannot tell what it compiles to/);
  // What the file itself sets is still stated plainly.
  assert.match(spoken, /outDir dist/);
});

test('extends: no resolver at all is unresolved, never silently merged', async () => {
  const result = await summary('{"extends":"./base.json","compilerOptions":{}}');
  assert.deepEqual(result.unresolved, ['./base.json']);
  assert.match(formatTsconfigStrict(result), /cannot tell/);
});

test('extends: a cycle is named and stopped, settings still merged once', async () => {
  const result = await summary(
    '{"extends":"./b.json","compilerOptions":{"target":"ES2022"}}',
    'tsconfig.json',
    {
      './b.json': {
        name: 'b.json',
        text: '{"extends":"./tsconfig.json","compilerOptions":{"strict":true}}',
      },
      // The resolver maps the back-reference to the root's identity.
      './tsconfig.json': {
        name: 'tsconfig.json',
        text: '{"extends":"./b.json"}',
      },
    },
  );
  assert.deepEqual(result.cycles, ['./tsconfig.json']);
  const spoken = formatTsconfigExplain(result);
  assert.match(spoken, /loops back to a config already in the chain/);
  assert.match(spoken, /target ES2022/);
  assert.match(spoken, /strict mode is on/);
});

test('malformed root refused with its line; non-object root refused', async () => {
  const bad = await summarizeTsconfig('{\n  "compilerOptions": {\n', 'tsconfig.json');
  assert.ok(!bad.ok);
  assert.equal(bad.reason, 'malformed');
  const spoken = formatTsconfigFailure(
    'malformed',
    'en',
    `tsconfig.json, line ${bad.line + 1}: ${bad.error}.`,
  );
  assert.match(spoken, /does not parse, so I did not explain it/);
  const array = await summarizeTsconfig('[1, 2]', 'tsconfig.json');
  assert.ok(!array.ok);
  assert.equal(array.reason, 'notObject');
});

test('malformed base named, its settings unknown, child settings kept', async () => {
  const result = await summary(
    '{"extends":"./base.json","compilerOptions":{"target":"ES2022"}}',
    'tsconfig.json',
    { './base.json': { name: 'base.json', text: '{ not json' } },
  );
  assert.equal(result.malformedBases.length, 1);
  const spoken = formatTsconfigExplain(result);
  assert.match(spoken, /Base config base\.json does not parse, line 1/);
  assert.match(spoken, /target ES2022/);
  assert.match(formatTsconfigStrict(result), /cannot tell/);
});

test('defaults with no extends: fixed defaults stated, dependent ones not guessed', async () => {
  const result = await summary('{"compilerOptions":{}}');
  const spoken = formatTsconfigExplain(result);
  assert.match(spoken, /target is not set, so TypeScript uses its default, which depends on the other settings/);
  assert.match(spoken, /strict mode is off .*default is off/);
  assert.match(spoken, /allowJs off \(not set, the default is off\)/);
  assert.match(spoken, /sourceMap off \(not set, the default is off\)/);
  assert.match(spoken, /declaration off \(not set, the default is off\)/);
  assert.match(spoken, /outDir is not set, so output goes beside the source files/);
  assert.match(spoken, /rootDir is not set, so TypeScript infers/);
  assert.match(spoken, /There are no path aliases/);
  assert.match(spoken, /include is not set, so all supported files/);
  assert.match(spoken, /exclude is not set, so TypeScript default excludes apply, such as node_modules/);
  assert.match(spoken, /files is not set/);
  assert.match(formatTsconfigTarget(result), /Target is not set .*depends on the module setting/);
});

test('paths: long alias lists capped with a count of the rest', async () => {
  const aliases = Array.from({ length: 9 }, (_, i) => `"@a${i}/*":["src/a${i}/*"]`).join(',');
  const result = await summary(`{"compilerOptions":{"paths":{${aliases}}}}`);
  const spoken = formatTsconfigExplain(result);
  assert.match(spoken, /9 path aliases:/);
  assert.match(spoken, /and 3 more/);
  assert.doesNotMatch(spoken, /@a8/);
});

test('include/exclude/files: counts with capped examples', async () => {
  const result = await summary(
    '{"include":["a","b","c","d","e","f"],"exclude":[],"references":[{"path":"./lib"}]}',
  );
  const spoken = formatTsconfigExplain(result);
  assert.match(spoken, /include has 6 entries: a, b, c, d, and 2 more/);
  assert.match(spoken, /exclude has 0 entries/);
  assert.match(spoken, /Project references: 1/);
});

test('jsconfig: named as JavaScript config, checkJs spoken', async () => {
  const result = await summary(
    '{"compilerOptions":{"checkJs":true,"target":"ES2022"}}',
    'jsconfig.json',
  );
  assert.equal(result.kind, 'jsconfig');
  const spoken = formatTsconfigExplain(result);
  assert.match(spoken, /jsconfig\.json is a JavaScript config/);
  assert.match(spoken, /checkJs on/);
});

test('invalid shapes warned about, never spoken as values', async () => {
  const result = await summary(
    '{"extends":42,"compilerOptions":{"target":2022,"strict":"yes","paths":[]}}',
  );
  const spoken = formatTsconfigExplain(result);
  assert.match(spoken, /Warning: extends in tsconfig\.json is not a string/);
  assert.match(spoken, /target is set but is not a string, which TypeScript will reject/);
  assert.match(spoken, /paths is set but is not an object/);
  // strict: "yes" is not true/false, so the answer is unknown.
  assert.match(formatTsconfigStrict(result), /cannot tell whether strict mode is on/);
  const notObject = await summary('{"compilerOptions":"strict"}');
  assert.match(
    formatTsconfigExplain(notObject),
    /Warning: compilerOptions in tsconfig\.json is not an object/,
  );
});

test('extra strictness flags spoken when set explicitly', async () => {
  const result = await summary(
    '{"compilerOptions":{"strict":true,"exactOptionalPropertyTypes":true,"noUncheckedIndexedAccess":false}}',
  );
  assert.match(
    formatTsconfigExplain(result),
    /Extra strictness flags set explicitly: exactOptionalPropertyTypes on, noUncheckedIndexedAccess off/,
  );
});

test('noEmit explained as type-check only', async () => {
  const result = await summary('{"compilerOptions":{"noEmit":true}}');
  assert.match(formatTsconfigExplain(result), /noEmit is on, so this config only type-checks/);
});

test('hindi: explain, strict and target answered in Hindi', async () => {
  const result = await summary(FULL);
  const explain = formatTsconfigExplain(result, 'hi');
  assert.match(explain, /TypeScript config है/);
  assert.match(explain, /target ES2022/);
  assert.match(explain, /strictNullChecks off/);
  assert.match(explain, /path aliases हैं/);
  assert.match(formatTsconfigStrict(result, 'hi'), /^हाँ, .*strict mode on है/);
  assert.match(formatTsconfigTarget(result, 'hi'), /ES2022 पर compile करता है/);
  const unresolved = await summary('{"extends":"./missing.json"}', 'tsconfig.json', {});
  assert.match(formatTsconfigStrict(unresolved, 'hi'), /पता नहीं है कि strict mode on है या नहीं/);
  assert.match(formatTsconfigFailure('noFile', 'hi'), /कोई tsconfig या jsconfig नहीं मिला/);
});

test('phrases: english explain, strict and target', () => {
  for (const phrase of [
    'explain this tsconfig',
    'explain the tsconfig',
    'explain this jsconfig',
    'explain this ts config',
    'describe this tsconfig',
    'tsconfig summary',
    'what does this tsconfig do',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'explainTsconfig', language: 'en' },
      phrase,
    );
  }
  for (const phrase of [
    'is strict mode on',
    'is strict on',
    'is strict mode enabled',
    'does this tsconfig use strict mode',
    'is strict null checks on',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'tsconfigStrict', language: 'en' },
      phrase,
    );
  }
  for (const phrase of [
    'what target does this compile to',
    'what does this compile to',
    'what es version does this compile to',
    'what is the target in this tsconfig',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'tsconfigTarget', language: 'en' },
      phrase,
    );
  }
});

test('phrases: hindi and hinglish answered in Hindi', () => {
  assert.deepEqual(parseVoiceCommand('tsconfig samjhao'), {
    type: 'explainTsconfig',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('tsconfig समझाओ'), {
    type: 'explainTsconfig',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('is tsconfig mein kya hai'), {
    type: 'explainTsconfig',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('kya strict mode on hai'), {
    type: 'tsconfigStrict',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('क्या strict mode on है'), {
    type: 'tsconfigStrict',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('is tsconfig ka target kya hai'), {
    type: 'tsconfigTarget',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('यह किस target पर compile होता है'), {
    type: 'tsconfigTarget',
    language: 'hi',
  });
});

test('phrases: negations refused as unknown, never explained', () => {
  for (const phrase of [
    'do not explain this tsconfig',
    "don't explain this tsconfig",
    'never explain this tsconfig',
    'tsconfig mat samjhao',
    'tsconfig samjhao mat',
    'tsconfig मत समझाओ',
    'do not tell me if strict mode is on',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('phrases: neighbours keep their intents', () => {
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.equal(parseVoiceCommand('file info').type, 'fileInfo');
  assert.equal(parseVoiceCommand('read my settings').type, 'readSettings');
  assert.equal(parseVoiceCommand('what are my settings').type, 'readSettings');
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.equal(parseVoiceCommand('explain this function').type, 'explainFunction');
  assert.equal(parseVoiceCommand('explain this regex').type, 'explainRegex');
  assert.equal(parseVoiceCommand('explain this dockerfile').type, 'explainDockerfile');
  assert.equal(parseVoiceCommand('list dependencies').type, 'listDependencies');
  // Mutations and generic asks are not claimed by this reader.
  for (const phrase of [
    'turn on strict mode',
    'enable strict mode',
    'what is the target',
    'explain this tsconfig with ai',
    'explain this config',
  ]) {
    const intent = parseVoiceCommand(phrase);
    assert.ok(
      intent.type !== 'explainTsconfig' &&
        intent.type !== 'tsconfigStrict' &&
        intent.type !== 'tsconfigTarget',
      `${phrase} -> ${intent.type}`,
    );
  }
});

test('help: tsconfig alias resolves, overview and topics stay short', () => {
  assert.equal(resolveHelpTopic('tsconfig')?.id, 'packages');
  assert.equal(resolveHelpTopic('strict mode')?.id, 'packages');
  assert.ok(formatHelp().length < 500, `overview ${formatHelp().length}`);
  assert.ok(
    formatHelp('packages').length < 500,
    `packages ${formatHelp('packages').length}`,
  );
  assert.match(formatHelp('packages'), /explain this tsconfig/);
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const count = pkg.contributes.commands.length;
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const flat = readme.replace(/\s+/g, ' ');
  const stated = [
    ...flat.matchAll(/(\d+) commands in total/g),
    ...flat.matchAll(/There are (\d+) commands/g),
  ].map((match) => Number(match[1]));
  assert.ok(stated.length > 0);
  for (const total of stated) {
    assert.equal(total, count, `stale README total ${total}`);
  }
  assert.match(readme, /tsconfig reader by voice/);
  for (const command of [
    'blindCoders.explainTsconfig',
    'blindCoders.tsconfigStrict',
    'blindCoders.tsconfigTarget',
  ]) {
    assert.ok(
      pkg.contributes.commands.some(
        (entry: { command: string }) => entry.command === command,
      ),
      command,
    );
  }
});
