/**
 * Keyboard shortcut reader tests — the curated Windows table
 * (every entry has action, keys and a known category; no duplicate
 * actions or aliases), alias lookup that never invents a shortcut
 * for an unknown action, clear spoken keys including chords,
 * capped category lists, the runtime Blind Coders keybinding
 * overlay, and phrase parsing in English and Hindi with negations
 * refused and neighbours (help, settings) not hijacked. Plain
 * node:test; the editor wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CATEGORY_LIST_CAP,
  formatAllCategories,
  formatCategoryShortcuts,
  formatShortcut,
  formatUnknownShortcut,
  lookupShortcut,
  mergeRuntimeKeybindings,
  normalizeAction,
  resolveCategory,
  SHORTCUT_CATEGORIES,
  SHORTCUTS,
  speakKeys,
} from '../keysPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

test('table: every entry complete, no duplicates, Windows keys only', () => {
  assert.ok(SHORTCUTS.length >= 60, 'a real table, not a stub');
  const actions = new Set<string>();
  const names = new Set<string>();
  for (const entry of SHORTCUTS) {
    assert.ok(entry.action.trim(), 'action present');
    assert.ok(entry.keys.trim(), `keys for ${entry.action}`);
    assert.ok(
      SHORTCUT_CATEGORIES.includes(entry.category),
      `known category for ${entry.action}`,
    );
    assert.ok(!actions.has(entry.action), `duplicate ${entry.action}`);
    actions.add(entry.action);
    // Windows-only product: never a Mac Command/Option form.
    assert.doesNotMatch(entry.keys, /cmd|option|meta/i);
    for (const name of [entry.action, ...entry.aliases]) {
      const normalized = normalizeAction(name);
      assert.ok(normalized, `sayable name for ${entry.action}`);
      assert.ok(
        !names.has(normalized),
        `duplicate action/alias "${normalized}"`,
      );
      names.add(normalized);
    }
  }
  for (const category of SHORTCUT_CATEGORIES) {
    assert.ok(
      SHORTCUTS.some((entry) => entry.category === category),
      `${category} has entries`,
    );
  }
});

test('lookup: canonical actions and aliases', () => {
  const cases: Array<[string, string]> = [
    ['save', 'ctrl+s'],
    ['save file', 'ctrl+s'],
    ['save all', 'ctrl+k s'],
    ['comment', 'ctrl+/'],
    ['find', 'ctrl+f'],
    ['go to definition', 'f12'],
    ['format document', 'shift+alt+f'],
    ['toggle terminal', 'ctrl+`'],
    ['split editor', 'ctrl+\\'],
    ['rename symbol', 'f2'],
    ['quick fix', 'ctrl+.'],
    ['command palette', 'ctrl+shift+p'],
    ['push to talk', 'ctrl+alt+space'],
    ['toggle voice', 'ctrl+alt+space'],
    ['start debugging', 'f5'],
    ['step over', 'f10'],
    ['search in files', 'ctrl+shift+f'],
    ['opening settings', 'ctrl+,'],
    ['सेव', 'ctrl+s'],
    ['comment karne', 'ctrl+/'],
  ];
  for (const [action, keys] of cases) {
    assert.equal(lookupShortcut(action)?.keys, keys, action);
  }
});

test('lookup: unknown actions are never invented', () => {
  for (const action of [
    'teleport',
    'make coffee',
    'copy the whole project',
    'delete the database',
    '',
  ]) {
    assert.equal(lookupShortcut(action), undefined, action);
  }
  const spoken = formatUnknownShortcut('teleport');
  assert.match(spoken, /don't have a shortcut for "teleport"/);
  assert.match(spoken, /won't guess/);
  assert.match(spoken, /Control plus Shift plus P/);
  assert.match(
    formatUnknownShortcut('teleport', 'hi'),
    /meri list mein nahi hai/,
  );
});

test('spoken keys: modifiers, symbols and chords read clearly', () => {
  assert.equal(speakKeys('ctrl+shift+p'), 'Control plus Shift plus P');
  assert.equal(speakKeys('ctrl+/'), 'Control plus slash');
  assert.equal(speakKeys('ctrl+`'), 'Control plus backtick');
  assert.equal(speakKeys('ctrl+\\'), 'Control plus backslash');
  assert.equal(speakKeys('alt+up'), 'Alt plus Up arrow');
  assert.equal(speakKeys('ctrl+pagedown'), 'Control plus Page Down');
  assert.equal(
    speakKeys('ctrl+k ctrl+s'),
    'Control plus K, then Control plus S',
  );
  assert.equal(
    formatShortcut(lookupShortcut('save')!),
    'The shortcut for save file is Control plus S.',
  );
  // Hindi answer, key names stay English.
  assert.equal(
    formatShortcut(lookupShortcut('save')!, 'hi'),
    'save file ka shortcut hai Control plus S.',
  );
});

test('category lists are capped and counted', () => {
  const editing = formatCategoryShortcuts('editing');
  assert.match(editing, /editing shortcuts, \d+ in all:/);
  assert.match(editing, /comment line: Control plus slash/);
  assert.match(editing, /And \d+ more/);
  const named = editing.split('. ').length;
  assert.ok(named <= CATEGORY_LIST_CAP + 2, 'capped list');
  const debugging = formatCategoryShortcuts('debugging', 'hi');
  assert.match(debugging, /start debugging: F5/);
  assert.equal(resolveCategory('editing'), 'editing');
  assert.equal(resolveCategory('debug'), 'debugging');
  assert.equal(resolveCategory('cooking'), undefined);
  const all = formatAllCategories();
  assert.match(all, new RegExp(`I know ${SHORTCUTS.length} shortcuts`));
  assert.match(all, /list shortcuts for editing/);
});

test('runtime keybindings overlay the table, Windows key only', () => {
  const merged = mergeRuntimeKeybindings([
    {
      command: 'blindCoders.toggleVoice',
      key: 'ctrl+alt+v',
      title: 'Blind Coders: Toggle Voice (push-to-talk)',
    },
    {
      command: 'blindCoders.someFutureCommand',
      key: 'ctrl+alt+j',
      title: 'Blind Coders: Future Thing Aloud',
    },
    { command: 'otherExtension.thing', key: 'ctrl+q' },
    { command: 'blindCoders.noKey' },
  ]);
  // The shipped binding wins over the fallback copy.
  assert.equal(lookupShortcut('push to talk', merged)?.keys, 'ctrl+alt+v');
  // Unknown Blind Coders commands become answerable by title.
  assert.equal(
    lookupShortcut('future thing aloud', merged)?.keys,
    'ctrl+alt+j',
  );
  // Other extensions and keyless bindings add nothing.
  assert.equal(merged.length, SHORTCUTS.length + 1);
  // The curated table itself is untouched.
  assert.equal(lookupShortcut('push to talk')?.keys, 'ctrl+alt+space');
});

test('phrases: english actions, lists and unknowns', () => {
  assert.deepEqual(parseVoiceCommand('what is the shortcut for save'), {
    type: 'shortcutFor',
    action: 'save',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what is the shortcut for go to definition'),
    { type: 'shortcutFor', action: 'go to definition', language: 'en' },
  );
  assert.deepEqual(parseVoiceCommand('shortcut for comment'), {
    type: 'shortcutFor',
    action: 'comment',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('which keys for push to talk'), {
    type: 'shortcutFor',
    action: 'push to talk',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list shortcuts for editing'), {
    type: 'listShortcuts',
    category: 'editing',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list debugging shortcuts'), {
    type: 'listShortcuts',
    category: 'debugging',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list shortcuts'), {
    type: 'listShortcuts',
    language: 'en',
  });
  // Unknown category/action are still ours to answer honestly.
  assert.deepEqual(parseVoiceCommand('list shortcuts for cooking'), {
    type: 'listShortcuts',
    category: 'cooking',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what is the shortcut for teleport'),
    { type: 'shortcutFor', action: 'teleport', language: 'en' },
  );
});

test('phrases: hindi and hinglish, answered in hindi', () => {
  assert.deepEqual(parseVoiceCommand('save ka shortcut kya hai'), {
    type: 'shortcutFor',
    action: 'save',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('comment karne ka shortcut batao'), {
    type: 'shortcutFor',
    action: 'comment karne',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('terminal ka shortcut'), {
    type: 'shortcutFor',
    action: 'terminal',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('editing ke shortcuts batao'), {
    type: 'listShortcuts',
    category: 'editing',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('सेव का शॉर्टकट क्या है'), {
    type: 'shortcutFor',
    action: 'सेव',
    language: 'hi',
  });
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not tell me the shortcut for save',
    "don't tell me the shortcut for save",
    'save ka shortcut mat batao',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  // Help and settings keep their intents.
  assert.deepEqual(parseVoiceCommand('help with shortcuts'), {
    type: 'help',
    topic: 'shortcuts',
  });
  assert.equal(parseVoiceCommand('read my settings').type, 'readSettings');
  assert.notEqual(
    parseVoiceCommand('comment this line').type,
    'shortcutFor',
  );
  assert.notEqual(
    parseVoiceCommand('add a comment saying hello').type,
    'shortcutFor',
  );
});

test('help: shortcuts topic exists, overview stays under 500', () => {
  const topic = formatHelp('shortcuts');
  assert.match(topic, /what is the shortcut for save/);
  assert.match(topic, /list shortcuts for editing/);
  assert.ok(topic.length < 500, `topic help is ${topic.length} chars`);
  assert.ok(formatHelp().length < 500, 'overview under 500');
});
