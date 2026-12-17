/**
 * Keybinding conflict reader tests — JSONC comments and
 * trailing commas, key normalization (case, modifier order,
 * ctrl/cmd/meta/win aliases), true conflicts versus
 * context-dependent keys, removal entries honoured as
 * unbinding, exact duplicates, chords grouped by prefix,
 * malformed files named honestly, package.json
 * contributes.keybindings with the win key preferred,
 * spoken caps, phrases in English, Hinglish and Devanagari
 * Hindi, negations refused, neighbours (Windows shortcut
 * reader, settings voice, help) not hijacked, help caps,
 * and the README command totals. Plain node:test; the
 * editor wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  analyseKeybindingSources,
  analyseKeybindings,
  formatBoundToKey,
  formatChordShortcuts,
  formatKeybindingConflicts,
  formatNoKeybindingsFound,
  formatWhichShortcutsConflict,
  normalizeKey,
  parseKeybindingsText,
  parsePackageKeybindingsText,
  speakKey,
  spokenKeyToNormalized,
} from '../keyConflictsPure';
import { parseVoiceCommand } from '../parser';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';

const KEYBINDINGS_JSONC = `[
  // Push to talk, and a clash on the same key.
  { "key": "ctrl+alt+space", "command": "blindCoders.pushToTalk" },
  { "key": "Alt+Ctrl+Space", "command": "workbench.action.terminal.toggleTerminal", },
  /* Same key, different context: not a conflict. */
  { "key": "ctrl+enter", "command": "editor.action.insertLineAfter", "when": "editorTextFocus" },
  { "key": "ctrl+enter", "command": "workbench.action.terminal.sendSequence", "when": "terminalFocus", "args": { "text": "secret-arg-value" } },
  { "key": "ctrl+k ctrl+s", "command": "workbench.action.openKeyboardShortcuts" },
  { "key": "ctrl+k ctrl+t", "command": "workbench.action.selectTheme" },
]`;

function reportFrom(text: string) {
  return analyseKeybindingSources([
    { label: '.vscode/keybindings.json', text, kind: 'keybindings' },
  ]);
}

test('jsonc: comments and trailing commas tolerated', () => {
  const parsed = parseKeybindingsText(KEYBINDINGS_JSONC);
  assert.equal(parsed.malformedDetail, undefined);
  assert.equal(parsed.hasKeybindings, true);
  assert.equal(parsed.entries.length, 6);
  // A comment marker inside a string is not a comment.
  const tricky = parseKeybindingsText(
    '[{ "key": "ctrl+/", "command": "a.b", "when": "x // y" }]',
  );
  assert.equal(tricky.malformedDetail, undefined);
  assert.equal(tricky.entries.length, 1);
});

test('normalization: case, modifier order and aliases', () => {
  assert.equal(normalizeKey('Shift+Ctrl+P'), 'ctrl+shift+p');
  assert.equal(normalizeKey('ctrl+shift+p'), 'ctrl+shift+p');
  assert.equal(normalizeKey('control+option+space'), 'ctrl+alt+space');
  // cmd/meta/win/windows are the same Windows key here.
  assert.equal(normalizeKey('cmd+s'), 'meta+s');
  assert.equal(normalizeKey('meta+s'), 'meta+s');
  assert.equal(normalizeKey('win+s'), 'meta+s');
  assert.equal(normalizeKey('windows+s'), 'meta+s');
  assert.equal(normalizeKey('esc'), 'escape');
  assert.equal(normalizeKey('Ctrl+K Ctrl+S'), 'ctrl+k ctrl+s');
  assert.equal(normalizeKey('ctrl+ctrl+a'), 'ctrl+a');
  assert.equal(normalizeKey(''), undefined);
  assert.equal(normalizeKey('ctrl+shift'), undefined);
  assert.equal(speakKey('ctrl+alt+space'), 'Control plus Alt plus Space');
  assert.equal(
    speakKey('ctrl+k ctrl+s'),
    'Control plus K, then Control plus S',
  );
  assert.equal(speakKey('meta+s'), 'Windows plus S');
});

test('spoken keys parse, non-keys do not', () => {
  assert.equal(spokenKeyToNormalized('ctrl alt space'), 'ctrl+alt+space');
  assert.equal(
    spokenKeyToNormalized('control plus shift plus p'),
    'ctrl+shift+p',
  );
  assert.equal(spokenKeyToNormalized('ctrl+alt+space'), 'ctrl+alt+space');
  assert.equal(
    spokenKeyToNormalized('control k then control s'),
    'ctrl+k ctrl+s',
  );
  assert.equal(spokenKeyToNormalized('f5'), 'f5');
  assert.equal(spokenKeyToNormalized('page up'), 'pageup');
  assert.equal(spokenKeyToNormalized('happen'), undefined);
  assert.equal(spokenKeyToNormalized('banana'), undefined);
  assert.equal(spokenKeyToNormalized('ctrl shift'), undefined);
});

test('true conflict vs context-dependent, spoken separately', () => {
  const report = reportFrom(KEYBINDINGS_JSONC);
  assert.equal(report.bindings.length, 6);
  assert.equal(report.conflicts.length, 1);
  assert.equal(report.conflicts[0].key, 'ctrl+alt+space');
  assert.deepEqual(report.conflicts[0].commands, [
    'blindCoders.pushToTalk',
    'workbench.action.terminal.toggleTerminal',
  ]);
  assert.equal(report.contextDependent.length, 1);
  assert.equal(report.contextDependent[0].key, 'ctrl+enter');
  assert.equal(report.contextDependent[0].variants.length, 2);

  const spoken = formatKeybindingConflicts(report);
  assert.match(spoken, /Checked 6 keybindings in \.vscode\/keybindings\.json\./);
  assert.match(spoken, /1 true conflict: Control plus Alt plus Space/);
  assert.match(spoken, /blindCoders\.pushToTalk/);
  assert.match(spoken, /1 key depends on context, which is not a conflict/);
  assert.match(spoken, /cmd, meta and win count as the same Windows key/);
  assert.match(spoken, /User-level keybindings outside the workspace were not read/);
  // Args are never spoken.
  assert.doesNotMatch(spoken, /secret-arg-value/);

  const which = formatWhichShortcutsConflict(report);
  assert.match(which, /^1 shortcut conflicts: Control plus Alt plus Space/);
});

test('no conflict is said plainly, context is not a conflict', () => {
  const report = reportFrom(
    JSON.stringify([
      { key: 'ctrl+enter', command: 'a.one', when: 'editorTextFocus' },
      { key: 'ctrl+enter', command: 'a.two', when: 'terminalFocus' },
    ]),
  );
  assert.equal(report.conflicts.length, 0);
  const which = formatWhichShortcutsConflict(report);
  assert.match(which, /^No shortcuts conflict/);
  assert.match(which, /1 key changes with context, but that is not a conflict/);
});

test('removals unbind earlier entries, re-binding works', () => {
  const report = reportFrom(
    JSON.stringify([
      { key: 'ctrl+alt+space', command: 'a.one' },
      { key: 'ctrl+alt+space', command: 'a.two' },
      { key: 'alt+ctrl+space', command: '-a.two' },
      { key: 'ctrl+s', command: '-workbench.action.files.save' },
      { key: 'ctrl+s', command: 'a.saveMine' },
    ]),
  );
  assert.equal(report.conflicts.length, 0, 'removal cleared the clash');
  assert.equal(report.removals.length, 2);
  assert.equal(report.removals[0].removedCount, 1);
  assert.equal(
    report.removals[1].removedCount,
    0,
    'no earlier match: may unbind a built-in default',
  );
  assert.deepEqual(
    report.bindings.map((b) => b.command),
    ['a.one', 'a.saveMine'],
  );
  const spoken = formatKeybindingConflicts(report);
  assert.match(spoken, /2 removal entries unbound 1 earlier binding/);
  assert.match(spoken, /may unbind a built-in default/);
  // A removal naming a when-clause only unbinds that variant.
  const scoped = reportFrom(
    JSON.stringify([
      { key: 'ctrl+x', command: 'a.cut', when: 'editorTextFocus' },
      { key: 'ctrl+x', command: 'a.cut', when: 'terminalFocus' },
      { key: 'ctrl+x', command: '-a.cut', when: 'terminalFocus' },
    ]),
  );
  assert.equal(scoped.bindings.length, 1);
  assert.equal(scoped.bindings[0].when, 'editorTextFocus');
});

test('exact duplicates counted once in effective bindings', () => {
  const report = reportFrom(
    JSON.stringify([
      { key: 'ctrl+alt+space', command: 'a.one' },
      { key: 'ALT+CTRL+SPACE', command: 'a.one' },
      { key: 'ctrl+alt+space', command: 'a.one' },
    ]),
  );
  assert.equal(report.bindings.length, 1);
  assert.equal(report.conflicts.length, 0);
  assert.equal(report.duplicates.length, 1);
  assert.equal(report.duplicates[0].extraCopies, 2);
  assert.match(
    formatKeybindingConflicts(report),
    /1 exact duplicate entry: a\.one on Control plus Alt plus Space \(2 extra\)/,
  );
});

test('chords grouped by first chord', () => {
  const report = reportFrom(KEYBINDINGS_JSONC);
  assert.equal(report.chordGroups.length, 1);
  assert.equal(report.chordGroups[0].prefix, 'ctrl+k');
  assert.equal(report.chordGroups[0].entries.length, 2);
  const spoken = formatChordShortcuts(report);
  assert.match(spoken, /^2 chord shortcuts, grouped under 1 starting key/);
  assert.match(spoken, /Control plus K, then Control plus S/);
  assert.match(spoken, /what is bound to ctrl alt space/);
});

test('bound to: exact, chord prefix, removal, honest none', () => {
  const report = reportFrom(KEYBINDINGS_JSONC);
  const bound = formatBoundToKey(report, 'ctrl alt space');
  assert.match(bound, /^Control plus Alt plus Space is bound to:/);
  assert.match(bound, /blindCoders\.pushToTalk/);
  assert.match(bound, /That is a true conflict/);
  const prefix = formatBoundToKey(report, 'control k');
  assert.match(prefix, /Nothing is bound to Control plus K/);
  assert.match(prefix, /Chords starting with Control plus K:/);
  const none = formatBoundToKey(report, 'ctrl alt f9');
  assert.match(none, /Nothing is bound to Control plus Alt plus F9/);
  assert.match(none, /User-level keybindings outside the workspace/);
  assert.match(
    formatBoundToKey(report, 'banana'),
    /does not sound like a key/,
  );
});

test('malformed jsonc is named, never read as empty', () => {
  const report = reportFrom('[{ "key": "ctrl+a", "command": }]');
  assert.equal(report.bindings.length, 0);
  assert.equal(report.malformed.length, 1);
  assert.equal(report.malformed[0].source, '.vscode/keybindings.json');
  const spoken = formatKeybindingConflicts(report);
  assert.match(spoken, /Some files could not be read/);
  assert.match(spoken, /not valid JSONC/);
  const notArray = reportFrom('{ "key": "ctrl+a" }');
  assert.match(notArray.malformed[0].detail, /not an array/);
  const empty = reportFrom('   ');
  assert.match(empty.malformed[0].detail, /empty/);
});

test('package.json contributes: win wins, mac-only skipped', () => {
  const pkg = JSON.stringify({
    name: 'demo',
    contributes: {
      keybindings: [
        { key: 'ctrl+alt+space', win: 'ctrl+shift+space', command: 'a.one' },
        { mac: 'cmd+alt+space', command: 'a.macOnly' },
        { key: 'ctrl+shift+space', command: 'a.two' },
        { command: 'a.noKey' },
        'nonsense',
      ],
    },
  });
  const parsed = parsePackageKeybindingsText(pkg);
  assert.equal(parsed.hasKeybindings, true);
  assert.equal(parsed.entries.length, 5);
  const report = analyseKeybindingSources([
    { label: 'package.json contributes.keybindings', text: pkg, kind: 'package' },
  ]);
  assert.equal(report.conflicts.length, 1);
  assert.equal(report.conflicts[0].key, 'ctrl+shift+space');
  assert.equal(report.skippedPlatformCount, 1);
  assert.equal(report.invalidCount, 2);
  const spoken = formatKeybindingConflicts(report);
  assert.match(spoken, /mac or linux only and skipped on Windows/);
  // No contributes.keybindings is honestly just absent.
  assert.equal(
    parsePackageKeybindingsText('{"name":"x"}').hasKeybindings,
    false,
  );
  assert.match(
    parsePackageKeybindingsText('{"contributes":{"keybindings":{}}}')
      .malformedDetail ?? '',
    /not an array/,
  );
});

test('caps: long lists and long ids are bounded', () => {
  const entries = Array.from({ length: 12 }, (_, i) => ({
    key: `ctrl+alt+${String.fromCharCode(97 + i)}`,
    command: `a.one${i}`,
  })).flatMap((entry, i) => [
    entry,
    { key: entry.key, command: `a.two${i}` },
  ]);
  entries.push({ key: 'ctrl+z', command: `a.${'x'.repeat(200)}` });
  const report = analyseKeybindings(
    entries.map((raw) => ({ raw, source: 'keybindings.json' })),
  );
  assert.equal(report.conflicts.length, 12);
  const spoken = formatWhichShortcutsConflict(report);
  assert.match(spoken, /and 7 more/);
  const bound = formatBoundToKey(report, 'ctrl z');
  assert.ok(!bound.includes('x'.repeat(100)), 'command id capped');
});

test('hindi answers are Devanagari, key names stay English', () => {
  const report = reportFrom(KEYBINDINGS_JSONC);
  const spoken = formatKeybindingConflicts(report, 'hi');
  assert.match(spoken, /keybindings जाँची गईं/);
  assert.match(spoken, /1 सच्चे conflicts मिले/);
  assert.match(spoken, /Control plus Alt plus Space/);
  assert.match(spoken, /user-level keybindings नहीं पढ़ी गईं/);
  assert.match(formatWhichShortcutsConflict(report, 'hi'), /conflict करते हैं/);
  assert.match(formatBoundToKey(report, 'ctrl alt space', 'hi'), /पर bound है/);
  assert.match(formatNoKeybindingsFound('hi'), /कोई keybindings नहीं मिलीं/);
  assert.match(formatNoKeybindingsFound(), /No keybindings found/);
  assert.match(formatNoKeybindingsFound(), /\.vscode\/keybindings\.json/);
});

test('phrases: english check, which and bound-to', () => {
  assert.deepEqual(parseVoiceCommand('check my keybindings for conflicts'), {
    type: 'keybindingConflicts',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('explain these keybindings'), {
    type: 'keybindingConflicts',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('which shortcuts conflict'), {
    type: 'whichShortcutsConflict',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list conflicting shortcuts'), {
    type: 'whichShortcutsConflict',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what is bound to ctrl alt space'), {
    type: 'boundToKey',
    key: 'ctrl alt space',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what is bound to control plus shift plus p'),
    { type: 'boundToKey', key: 'control plus shift plus p', language: 'en' },
  );
  assert.deepEqual(parseVoiceCommand('what does ctrl alt space do'), {
    type: 'boundToKey',
    key: 'ctrl alt space',
    language: 'en',
  });
});

test('phrases: hinglish and devanagari', () => {
  assert.deepEqual(parseVoiceCommand('meri keybindings check karo'), {
    type: 'keybindingConflicts',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('keybindings के conflicts बताओ'), {
    type: 'keybindingConflicts',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('kaun se shortcuts conflict karte hain'),
    { type: 'whichShortcutsConflict', language: 'hi' },
  );
  assert.deepEqual(
    parseVoiceCommand('कौन से shortcuts conflict करते हैं'),
    { type: 'whichShortcutsConflict', language: 'hi' },
  );
  assert.deepEqual(parseVoiceCommand('ctrl alt space par kya bound hai'), {
    type: 'boundToKey',
    key: 'ctrl alt space',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('ctrl alt space पर क्या bound है'), {
    type: 'boundToKey',
    key: 'ctrl alt space',
    language: 'hi',
  });
});

test('negations are refused, never read as the command', () => {
  for (const phrase of [
    'do not check my keybindings for conflicts',
    "don't explain these keybindings",
    'never list conflicting shortcuts',
    'keybindings mat check karo',
    'conflicting shortcuts mat batao',
    'keybindings मत check करो',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('neighbours are not hijacked', () => {
  // Windows shortcut reader keeps its phrases.
  assert.equal(
    parseVoiceCommand('what is the shortcut for save').type,
    'shortcutFor',
  );
  assert.equal(
    parseVoiceCommand('list shortcuts for editing').type,
    'listShortcuts',
  );
  assert.equal(parseVoiceCommand('list shortcuts').type, 'listShortcuts');
  assert.equal(
    parseVoiceCommand('save ka shortcut kya hai').type,
    'shortcutFor',
  );
  // Settings voice and help keep theirs.
  assert.equal(parseVoiceCommand('read my settings').type, 'readSettings');
  assert.deepEqual(parseVoiceCommand('help with shortcuts'), {
    type: 'help',
    topic: 'shortcuts',
  });
  assert.deepEqual(parseVoiceCommand('help with keybinding conflicts'), {
    type: 'help',
    topic: 'keybinding conflicts',
  });
  // Idioms and non-keys are not bound-to questions.
  assert.notEqual(
    parseVoiceCommand('what is bound to happen').type,
    'boundToKey',
  );
  assert.notEqual(
    parseVoiceCommand('what does this file do').type,
    'boundToKey',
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
  assert.equal(resolveHelpTopic('keybinding conflicts')?.id, 'access');
  assert.equal(resolveHelpTopic('shortcut conflicts')?.id, 'access');
  assert.equal(resolveHelpTopic('conflicting shortcuts')?.id, 'access');
  assert.equal(resolveHelpTopic('bound to a key')?.id, 'access');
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
  assert.match(readme, /Keybinding conflict reader by voice/);
});

test('audit39: many bindings on one key stay bounded and deduped', () => {
  const entries = Array.from({ length: 20000 }, (_, i) => ({
    key: 'ctrl+a',
    command: `cmd${i}`,
  }));
  entries.push({ key: 'ctrl+a', command: 'cmd0' });
  const start = Date.now();
  const report = analyseKeybindingSources([
    { label: 'user', kind: 'keybindings', text: JSON.stringify(entries) },
  ]);
  assert.ok(Date.now() - start < 3000, 'bounded time');
  assert.equal(report.bindings.length, 20000);
  assert.equal(report.conflicts.length, 1);
  assert.equal(report.conflicts[0].commands.length, 20000);
  assert.equal(report.duplicates.length, 1);
  assert.equal(report.duplicates[0].extraCopies, 1);
});

test('audit39: credential-shaped command and when-clause are never spoken', () => {
  const token = 'sk-live-ABCDEFGHIJKLMNOP1234567890';
  const report = analyseKeybindingSources([
    {
      label: 'user',
      kind: 'keybindings',
      text: JSON.stringify([
        { key: 'ctrl+a', command: `ext.${token}`, when: token },
        { key: 'ctrl+a', command: 'other.cmd', when: token },
      ]),
    },
  ]);
  assert.ok(!JSON.stringify(report).includes(token));
  assert.ok(!formatKeybindingConflicts(report).includes(token));
  assert.ok(!formatWhichShortcutsConflict(report).includes(token));
});
