/**
 * Public API surface reader tests — TS/JS fixtures covering
 * every export form (function/async/generator, class,
 * const/let, interface, type, enum/const enum, export {}
 * with aliases, re-exports, export *, default named and
 * anonymous), Python fixtures (__all__, private exclusion,
 * constants, docstring deprecation), caps, secret values
 * never spoken, empty/no-export honesty, phrases in
 * English, Hinglish and Devanagari Hindi, negations
 * refused, neighbours (imports, explain file/function,
 * complexity, symbols/outline) not hijacked, and help caps.
 * Plain node:test; the editor wiring is covered end to
 * end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  API_FUNCTION_LIST_CAP,
  API_GROUP_CAP,
  analyseApiSurface,
  cleanExportSource,
  formatApiSurface,
  formatDefaultExport,
  formatExportedFunctions,
  formatNoFileForApiSurface,
  isPythonApiSource,
} from '../apiSurfacePure';
import { parseVoiceCommand } from '../parser';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';

const TS_FIXTURE = `
/** @deprecated Use fetchUserV2 instead. */
export async function fetchUser(id: string, options?: Opts): Promise<User> {
  return load(id, options);
}
export function* gen(n: number): Iterable<number> { yield n; }
export class Store extends Base implements Iterable { }
export abstract class Shape { }
export const MAX_SIZE = 100, API_KEY = 'super-secret-value-123';
export let counter = 0;
export interface User { id: string }
export interface Admin extends User { }
export type Id = string;
export type Handler = (req: Request) => Response;
export enum Colour { Red, Green }
export const enum Direction { Up, Down }
export const greet = async (name: string, punct = '!'): Promise<string> => name + punct;
function helper(a: number): number { return a; }
class Internal { }
const localConst = 42;
export { helper, Internal as PublicInternal, localConst as answer, type User as UserAlias };
export { readFile } from 'node:fs';
export { thing as renamedThing } from 'https://user:hunter2@example.com/lib/thing?token=abc123#frag';
export * from './more';
export * as utils from './utils';
const s = "export function fake() {}";
// export class Commented { }
export default function main(argv: string[]): void { }
`;

test('ts fixture: every export form, grouped with signatures', () => {
  const surface = analyseApiSurface(TS_FIXTURE);
  assert.equal(surface.total, 23);
  const byName = new Map(
    surface.entries.filter((e) => !e.isDefault).map((e) => [e.name, e]),
  );
  assert.equal(byName.get('fake'), undefined, 'string export ignored');
  assert.equal(byName.get('Commented'), undefined, 'comment export ignored');

  const fetchUser = byName.get('fetchUser');
  assert.equal(fetchUser?.kind, 'function');
  assert.equal(fetchUser?.isAsync, true);
  assert.equal(fetchUser?.isDeprecated, true);
  assert.deepEqual(fetchUser?.params, ['id', 'options']);
  assert.equal(fetchUser?.returnType, 'Promise<User>');

  assert.equal(byName.get('gen')?.kind, 'function');
  assert.equal(byName.get('gen')?.returnType, 'Iterable<number>');
  assert.equal(byName.get('Store')?.kind, 'class');
  assert.deepEqual(byName.get('Store')?.extendsNames, ['Base', 'Iterable']);
  assert.equal(byName.get('Shape')?.kind, 'class');
  assert.equal(byName.get('MAX_SIZE')?.kind, 'const');
  assert.equal(byName.get('API_KEY')?.kind, 'const');
  assert.equal(byName.get('counter')?.kind, 'variable');
  assert.equal(byName.get('User')?.kind, 'interface');
  assert.deepEqual(byName.get('Admin')?.extendsNames, ['User']);
  assert.equal(byName.get('Id')?.kind, 'type');
  assert.equal(byName.get('Handler')?.kind, 'type');
  assert.deepEqual(byName.get('Handler')?.params, ['req']);
  assert.equal(byName.get('Handler')?.returnType, 'Response');
  assert.equal(byName.get('Colour')?.kind, 'enum');
  assert.equal(byName.get('Direction')?.kind, 'enum');
  assert.equal(byName.get('greet')?.kind, 'function');
  assert.equal(byName.get('greet')?.isAsync, true);
  assert.deepEqual(byName.get('greet')?.params, ['name', 'punct']);
  assert.equal(byName.get('greet')?.returnType, 'Promise<string>');

  // export {} resolves local kinds and keeps aliases.
  assert.equal(byName.get('helper')?.kind, 'function');
  assert.deepEqual(byName.get('helper')?.params, ['a']);
  assert.equal(byName.get('PublicInternal')?.kind, 'class');
  assert.equal(byName.get('PublicInternal')?.localName, 'Internal');
  assert.equal(byName.get('answer')?.kind, 'const');
  assert.equal(byName.get('UserAlias')?.kind, 'type');

  // Re-exports name their source, host/path only.
  assert.equal(byName.get('readFile')?.kind, 're-export');
  assert.equal(byName.get('readFile')?.source, 'node:fs');
  assert.equal(byName.get('renamedThing')?.kind, 're-export');
  assert.equal(byName.get('renamedThing')?.source, 'example.com/lib/thing');
  assert.equal(byName.get('everything')?.kind, 're-export');
  assert.equal(byName.get('everything')?.source, './more');
  assert.equal(byName.get('utils')?.source, './utils');

  assert.equal(surface.defaultExport?.name, 'main');
  assert.equal(surface.defaultExport?.kind, 'function');
  assert.deepEqual(surface.defaultExport?.params, ['argv']);
});

test('ts spoken surface: grouped, capped wording, no secrets', () => {
  const spoken = formatApiSurface(analyseApiSurface(TS_FIXTURE), 'api.ts');
  assert.match(spoken, /^Public API of api\.ts: 23 exports\./);
  assert.match(spoken, /Functions \(\d+\): async fetchUser\(id, options\) returns Promise<User> \(deprecated\)/);
  assert.match(spoken, /Classes \(3\): Store \(extends Base, Iterable\)/);
  assert.match(spoken, /Constants \(3\): MAX_SIZE; API_KEY/);
  assert.match(spoken, /Re-exports \(4\): readFile from node:fs/);
  assert.match(spoken, /renamedThing from example\.com\/lib\/thing/);
  assert.match(spoken, /main\(argv\) returns void \(the default export\)/);
  assert.match(spoken, /heuristic reading of the export statements, not a type checker/);
  assert.doesNotMatch(spoken, /super-secret-value-123/);
  assert.doesNotMatch(spoken, /hunter2|token=abc123/);

  const functions = formatExportedFunctions(
    analyseApiSurface(TS_FIXTURE),
    'api.ts',
  );
  assert.match(functions, /^api\.ts exports 5 functions:/);
  assert.match(functions, /async greet\(name, punct\) returns Promise<string>/);
  assert.doesNotMatch(functions, /super-secret/);

  const fallback = formatDefaultExport(analyseApiSurface(TS_FIXTURE), 'api.ts');
  assert.match(fallback, /^The default export of api\.ts is main\(argv\) returns void/);
});

test('default export forms: anonymous, identifier, as-default, none', () => {
  const anonFn = analyseApiSurface('export default (a: number) => a + 1;');
  assert.equal(anonFn.defaultExport?.name, 'anonymous');
  assert.equal(anonFn.defaultExport?.kind, 'function');
  assert.deepEqual(anonFn.defaultExport?.params, ['a']);

  const anonClass = analyseApiSurface('export default class extends Base { }');
  assert.equal(anonClass.defaultExport?.name, 'anonymous');
  assert.equal(anonClass.defaultExport?.kind, 'class');

  const ident = analyseApiSurface(
    'function boot() { }\nexport default boot;',
  );
  assert.equal(ident.defaultExport?.name, 'boot');
  assert.equal(ident.defaultExport?.kind, 'function');
  assert.equal(ident.total, 1, 'default identifier is not double-counted');

  const asDefault = analyseApiSurface(
    'const thing = 1;\nexport { thing as default };',
  );
  assert.equal(asDefault.defaultExport?.name, 'thing');
  assert.equal(asDefault.defaultExport?.kind, 'const');

  const none = analyseApiSurface('export const only = 1;');
  assert.equal(none.defaultExport, undefined);
  assert.match(
    formatDefaultExport(none, 'x.ts'),
    /^x\.ts has no default export; all 1 of its exports are named\./,
  );
});

test('commonjs exports are read too', () => {
  const surface = analyseApiSurface(
    'exports.run = (job) => job;\nfunction stop() { }\nmodule.exports = { stop };',
  );
  const byName = new Map(
    surface.entries.filter((e) => !e.isDefault).map((e) => [e.name, e]),
  );
  assert.equal(byName.get('run')?.kind, 'function');
  assert.equal(byName.get('stop')?.kind, 'function');
});

test('caps: group remainder, function list remainder, param cap', () => {
  const many = Array.from(
    { length: 12 },
    (_, i) => `export function fn${i}() { }`,
  ).join('\n');
  const surface = analyseApiSurface(many);
  assert.equal(surface.total, 12);
  const spoken = formatApiSurface(surface, 'many.ts');
  assert.match(
    spoken,
    new RegExp(`Functions \\(12\\): fn0\\(\\).*and ${12 - API_GROUP_CAP} more\\.`),
  );
  const functions = formatExportedFunctions(surface, 'many.ts');
  assert.match(functions, new RegExp(`and ${12 - API_FUNCTION_LIST_CAP} more\\.`));

  const wide = analyseApiSurface(
    'export function wide(a, b, c, d, e, f, g, h, i) { }',
  );
  assert.equal(wide.entries[0].paramCount, 9);
  assert.match(
    formatApiSurface(wide, 'wide.ts'),
    /wide\(a, b, c, d, e, f, and 3 more\)/,
  );
});

const PY_ALL = `
__all__ = ["fetch", "Store", "MAX_SIZE", "helper", "_private_but_listed"]
from .util import helper

async def fetch(url: str, timeout: float = 1.5) -> bytes:
    """Fetch it. Deprecated: use fetch2."""
    return b""

def _hidden():
    pass

def _private_but_listed():
    pass

class Store(Base):
    pass

MAX_SIZE = 100
API_SECRET = "py-secret-value"
lower = 1
`;

test('python __all__: listed names only, kinds resolved, no secrets', () => {
  const surface = analyseApiSurface(PY_ALL, true);
  assert.equal(surface.fromAll, true);
  assert.equal(surface.total, 5);
  assert.deepEqual(
    surface.entries.map((e) => e.name),
    ['fetch', 'Store', 'MAX_SIZE', 'helper', '_private_but_listed'],
  );
  const byName = new Map(
    surface.entries.filter((e) => !e.isDefault).map((e) => [e.name, e]),
  );
  assert.equal(byName.get('fetch')?.kind, 'function');
  assert.equal(byName.get('fetch')?.isAsync, true);
  assert.equal(byName.get('fetch')?.isDeprecated, true);
  assert.deepEqual(byName.get('fetch')?.params, ['url', 'timeout']);
  assert.equal(byName.get('fetch')?.returnType, 'bytes');
  assert.deepEqual(byName.get('Store')?.extendsNames, ['Base']);
  assert.equal(byName.get('MAX_SIZE')?.kind, 'const');
  assert.equal(byName.get('helper')?.kind, 're-export');
  assert.equal(byName.get('helper')?.source, '.util');

  const spoken = formatApiSurface(surface, 'api.py');
  assert.match(spoken, /^Public API of api\.py: 5 exports \(from __all__\)\./);
  assert.doesNotMatch(spoken, /py-secret-value|API_SECRET|_hidden|lower/);
  assert.match(
    formatDefaultExport(surface, 'api.py'),
    /has no default export; Python modules do not have one/,
  );
});

test('python without __all__: public defs, classes, constants only', () => {
  const surface = analyseApiSurface(
    [
      'def public(a: int) -> int:',
      '    return a',
      '',
      'async def fetch2():',
      '    pass',
      '',
      'class Widget:',
      '    pass',
      '',
      'class _Hidden:',
      '    pass',
      '',
      'def _helper():',
      '    pass',
      '',
      'MAX_RETRIES = 3',
      'token_value = "not-a-constant"',
    ].join('\n'),
    true,
  );
  assert.deepEqual(
    surface.entries.map((e) => e.name),
    ['public', 'fetch2', 'Widget', 'MAX_RETRIES'],
  );
  assert.equal(surface.entries[0].returnType, 'int');
  assert.equal(surface.entries[1].isAsync, true);
});

test('empty and no-function honesty, python detection, source cleaning', () => {
  const empty = analyseApiSurface('const x = 1;\nfunction inner() { }');
  assert.equal(empty.total, 0);
  assert.match(
    formatApiSurface(empty, 'empty.ts'),
    /^I found no exports in empty\.ts, so there is no public API surface/,
  );
  assert.match(
    formatExportedFunctions(empty, 'empty.ts'),
    /^empty\.ts exports no functions\./,
  );
  const constsOnly = analyseApiSurface('export const A = 1;');
  assert.match(
    formatExportedFunctions(constsOnly, 'c.ts'),
    /^c\.ts exports no functions, though it has 1 other export\./,
  );
  assert.equal(analyseApiSurface('', true).total, 0);
  assert.match(formatNoFileForApiSurface(), /^No file is open/);
  assert.match(formatNoFileForApiSurface('hi'), /कोई file खुली नहीं है/);

  assert.equal(isPythonApiSource('python', 'x.txt'), true);
  assert.equal(isPythonApiSource('typescript', 'x.py'), false);
  assert.equal(isPythonApiSource(undefined, 'x.py'), true);
  assert.equal(isPythonApiSource(undefined, 'x.ts'), false);

  assert.equal(
    cleanExportSource('https://user:pw@example.com/a/b?x=1#y'),
    'example.com/a/b',
  );
  assert.equal(cleanExportSource('./local'), './local');
  assert.equal(cleanExportSource('lodash'), 'lodash');
});

test('hindi answers are devanagari', () => {
  const surface = analyseApiSurface(TS_FIXTURE);
  const spoken = formatApiSurface(surface, 'api.ts', 'hi');
  assert.match(spoken, /^api\.ts का public API: कुल 23 exports।/);
  assert.match(spoken, /type checker नहीं है/);
  assert.doesNotMatch(spoken, /super-secret/);
  assert.match(
    formatExportedFunctions(surface, 'api.ts', 'hi'),
    /functions export करता है/,
  );
  assert.match(
    formatDefaultExport(surface, 'api.ts', 'hi'),
    /का default export main/,
  );
});

test('phrases parse: english', () => {
  for (const phrase of [
    'what does this module export',
    'what does this file export',
    'explain the public api here',
    'explain the public api of this file',
    'what is the public api of this module',
    'list exports',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'apiSurface', language: 'en' },
      phrase,
    );
  }
  for (const phrase of [
    'list exported functions',
    'what functions does this module export',
    'which functions are exported here',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'apiExportedFunctions', language: 'en' },
      phrase,
    );
  }
  for (const phrase of [
    'what is the default export',
    'does this file have a default export',
    'default export',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'apiDefaultExport', language: 'en' },
      phrase,
    );
  }
});

test('phrases parse: hinglish and devanagari answer in hindi', () => {
  assert.deepEqual(parseVoiceCommand('ye module kya export karta hai'), {
    type: 'apiSurface',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('is file ke exports batao'), {
    type: 'apiSurface',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('यह module क्या export करता है'), {
    type: 'apiSurface',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('इस file के exports बताओ'), {
    type: 'apiSurface',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('public api बताओ'), {
    type: 'apiSurface',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('exported functions batao'), {
    type: 'apiExportedFunctions',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('exported functions बताओ'), {
    type: 'apiExportedFunctions',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('default export kya hai'), {
    type: 'apiDefaultExport',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('default export क्या है'), {
    type: 'apiDefaultExport',
    language: 'hi',
  });
});

test('negations are refused, never read as the command', () => {
  for (const phrase of [
    'do not tell me what this module exports',
    'do not list exported functions',
    "don't explain the public api here",
    'never list exports',
    'exports mat batao',
    'default export mat batao',
    'exports मत बताओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('neighbours are not hijacked', () => {
  assert.equal(parseVoiceCommand('list imports').type, 'listImports');
  assert.equal(
    parseVoiceCommand('what does this file import').type,
    'listImports',
  );
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.equal(
    parseVoiceCommand('explain this function').type,
    'explainFunction',
  );
  assert.equal(
    parseVoiceCommand('how complex is this file').type,
    'complexityFile',
  );
  assert.equal(parseVoiceCommand('list functions').type, 'listFunctions');
  assert.equal(parseVoiceCommand('file outline').type, 'fileOutline');
  assert.equal(parseVoiceCommand('show outline').type, 'fileOutline');
  // Export wording away from an exact phrase is not ours.
  assert.notEqual(
    parseVoiceCommand('export this file as pdf').type,
    'apiSurface',
  );
  assert.notEqual(
    parseVoiceCommand('make this function exported').type,
    'apiExportedFunctions',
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
  assert.equal(resolveHelpTopic('exports')?.id, 'reading');
  assert.equal(resolveHelpTopic('public api')?.id, 'reading');
  assert.equal(resolveHelpTopic('api surface')?.id, 'reading');
  assert.equal(resolveHelpTopic('default export')?.id, 'reading');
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

test('audit39: comment-heavy files cannot hang the export scan', () => {
  const start = Date.now();
  const surface = analyseApiSurface(
    `${'// comment\n'.repeat(100000)}export function late() {}\n`,
    false,
  );
  assert.ok(Date.now() - start < 3000, 'bounded time');
  assert.deepEqual(
    surface.entries.map((entry) => entry.name),
    ['late'],
  );
  assert.equal(surface.entries[0].line, 100001);
});

test('audit39: export lines are the declaration lines, across blank lines', () => {
  const surface = analyseApiSurface(
    'const a = 1;\n\n\nexport function foo() {}\n  export const bar = 2;\nexport default foo;\n',
    false,
  );
  const byName = new Map(
    surface.entries.filter((e) => !e.isDefault).map((e) => [e.name, e]),
  );
  assert.equal(byName.get('foo')?.line, 4);
  assert.equal(byName.get('bar')?.line, 5);
  assert.equal(surface.defaultExport?.line, 6);
});

test('audit39: credential-shaped export names and sources are never spoken', () => {
  const token = 'sk-live-ABCDEFGHIJKLMNOP1234567890';
  const ts = analyseApiSurface(`export { a } from './${token}';\n`, false);
  assert.ok(!JSON.stringify(ts).includes(token));
  const py = analyseApiSurface(`__all__ = ["${token}"]\n`, true);
  assert.ok(!JSON.stringify(py).includes(token));
  assert.ok(!formatApiSurface(ts, `${token}.ts`).includes(token));
});
