/**
 * Keyboard shortcut reader — pure table and lookup, no VS Code
 * dependency.
 *
 * A curated table of common VS Code shortcuts on Windows (this is a
 * Windows-only product, so Control/Alt/Shift forms only — never
 * Command/Option), plus Blind Coders' own keybindings. The handler
 * overlays the extension's real contributes.keybindings from
 * package.json at runtime, so if the push-to-talk binding ever
 * changes, the spoken answer changes with it; the entry here is the
 * fallback when that read is unavailable.
 *
 * Lookup is honest: an action that is not in the table returns
 * undefined and the spoken answer says so and suggests the Command
 * Palette. A shortcut is never invented or guessed from a similar
 * action — fuzzy matching only accepts an alias whose words are all
 * present in the question (or the question inside an alias), so
 * "save" finds Save File but "teleport" finds nothing.
 *
 * Keys are spoken clearly: "Control plus Shift plus P", chords as
 * "Control plus K, then Control plus S". Key names stay English in
 * Hindi answers too — they are what is printed on the keyboard.
 */

export type KeysLanguage = 'en' | 'hi';

export type ShortcutCategory =
  | 'editing'
  | 'navigation'
  | 'search'
  | 'debugging'
  | 'terminal'
  | 'files'
  | 'window'
  | 'blindCoders';

export interface ShortcutEntry {
  /** Canonical spoken action name, e.g. "save file". */
  action: string;
  /** Other ways the action is asked for. Lowercase, no articles. */
  aliases: string[];
  /** VS Code key form, e.g. "ctrl+shift+p" or chord "ctrl+k ctrl+s". */
  keys: string;
  category: ShortcutCategory;
}

export const SHORTCUT_CATEGORIES: ShortcutCategory[] = [
  'editing',
  'navigation',
  'search',
  'debugging',
  'terminal',
  'files',
  'window',
  'blindCoders',
];

/** Spoken category names, English and Hindi. */
export const CATEGORY_LABELS: Record<
  ShortcutCategory,
  { en: string; hi: string }
> = {
  editing: { en: 'editing', hi: 'editing' },
  navigation: { en: 'navigation', hi: 'navigation' },
  search: { en: 'search', hi: 'search' },
  debugging: { en: 'debugging', hi: 'debugging' },
  terminal: { en: 'terminal', hi: 'terminal' },
  files: { en: 'files', hi: 'files' },
  window: { en: 'window and layout', hi: 'window aur layout' },
  blindCoders: { en: 'Blind Coders', hi: 'Blind Coders' },
};

/** Words that name a category when listing, incl. Hinglish forms. */
const CATEGORY_WORDS: Record<string, ShortcutCategory> = {
  editing: 'editing',
  edit: 'editing',
  navigation: 'navigation',
  navigate: 'navigation',
  navigating: 'navigation',
  movement: 'navigation',
  search: 'search',
  searching: 'search',
  find: 'search',
  debugging: 'debugging',
  debug: 'debugging',
  terminal: 'terminal',
  files: 'files',
  file: 'files',
  window: 'window',
  layout: 'window',
  view: 'window',
  'blind coders': 'blindCoders',
  blindcoders: 'blindCoders',
  voice: 'blindCoders',
};

export function resolveCategory(
  raw: string,
): ShortcutCategory | undefined {
  const text = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  return CATEGORY_WORDS[text];
}

export const SHORTCUTS: ShortcutEntry[] = [
  // ---- Editing ----
  { action: 'save file', aliases: ['save'], keys: 'ctrl+s', category: 'files' },
  { action: 'save all files', aliases: ['save all', 'save everything'], keys: 'ctrl+k s', category: 'files' },
  { action: 'save as', aliases: ['save file as', 'save a copy'], keys: 'ctrl+shift+s', category: 'files' },
  { action: 'new file', aliases: ['create file', 'create a new file', 'new untitled file'], keys: 'ctrl+n', category: 'files' },
  { action: 'open file dialog', aliases: ['open a file', 'open file from disk'], keys: 'ctrl+o', category: 'files' },
  { action: 'new window', aliases: ['open new window', 'new vscode window'], keys: 'ctrl+shift+n', category: 'window' },
  { action: 'undo', aliases: ['undo last change'], keys: 'ctrl+z', category: 'editing' },
  { action: 'redo', aliases: ['redo change'], keys: 'ctrl+y', category: 'editing' },
  { action: 'cut', aliases: ['cut selection'], keys: 'ctrl+x', category: 'editing' },
  { action: 'copy', aliases: ['copy selection'], keys: 'ctrl+c', category: 'editing' },
  { action: 'paste', aliases: ['paste clipboard'], keys: 'ctrl+v', category: 'editing' },
  { action: 'comment line', aliases: ['comment', 'toggle line comment', 'comment out', 'uncomment'], keys: 'ctrl+/', category: 'editing' },
  { action: 'block comment', aliases: ['toggle block comment', 'comment block'], keys: 'shift+alt+a', category: 'editing' },
  { action: 'format document', aliases: ['format', 'format file', 'format code', 'beautify'], keys: 'shift+alt+f', category: 'editing' },
  { action: 'format selection', aliases: ['format selected code'], keys: 'ctrl+k ctrl+f', category: 'editing' },
  { action: 'rename symbol', aliases: ['rename', 'rename variable', 'rename function'], keys: 'f2', category: 'editing' },
  { action: 'quick fix', aliases: ['code action', 'show quick fix', 'fix error'], keys: 'ctrl+.', category: 'editing' },
  { action: 'delete line', aliases: ['remove line'], keys: 'ctrl+shift+k', category: 'editing' },
  { action: 'move line up', aliases: [], keys: 'alt+up', category: 'editing' },
  { action: 'move line down', aliases: [], keys: 'alt+down', category: 'editing' },
  { action: 'copy line down', aliases: ['duplicate line'], keys: 'shift+alt+down', category: 'editing' },
  { action: 'copy line up', aliases: ['duplicate line up'], keys: 'shift+alt+up', category: 'editing' },
  { action: 'select all', aliases: ['select everything'], keys: 'ctrl+a', category: 'editing' },
  { action: 'select line', aliases: ['select current line'], keys: 'ctrl+l', category: 'editing' },
  { action: 'add next occurrence', aliases: ['multi cursor', 'multiple cursors', 'select next occurrence', 'add cursor at next match'], keys: 'ctrl+d', category: 'editing' },
  { action: 'add cursor above', aliases: ['cursor above'], keys: 'ctrl+alt+up', category: 'editing' },
  { action: 'add cursor below', aliases: ['cursor below'], keys: 'ctrl+alt+down', category: 'editing' },
  { action: 'indent line', aliases: ['indent', 'increase indent'], keys: 'ctrl+]', category: 'editing' },
  { action: 'outdent line', aliases: ['outdent', 'decrease indent', 'unindent'], keys: 'ctrl+[', category: 'editing' },
  { action: 'insert line below', aliases: ['new line below', 'line below'], keys: 'ctrl+enter', category: 'editing' },
  { action: 'insert line above', aliases: ['new line above', 'line above'], keys: 'ctrl+shift+enter', category: 'editing' },
  { action: 'trigger suggestion', aliases: ['suggestions', 'autocomplete', 'intellisense', 'show suggestions'], keys: 'ctrl+space', category: 'editing' },
  { action: 'parameter hints', aliases: ['show parameter hints', 'function parameters'], keys: 'ctrl+shift+space', category: 'editing' },
  { action: 'toggle word wrap', aliases: ['word wrap', 'wrap lines'], keys: 'alt+z', category: 'editing' },
  { action: 'fold code', aliases: ['fold', 'collapse code', 'fold region'], keys: 'ctrl+shift+[', category: 'editing' },
  { action: 'unfold code', aliases: ['unfold', 'expand code', 'unfold region'], keys: 'ctrl+shift+]', category: 'editing' },
  // ---- Navigation ----
  { action: 'command palette', aliases: ['open command palette', 'show commands', 'all commands'], keys: 'ctrl+shift+p', category: 'navigation' },
  { action: 'quick open file', aliases: ['quick open', 'open file by name', 'go to file', 'find file'], keys: 'ctrl+p', category: 'navigation' },
  { action: 'go to definition', aliases: ['definition', 'jump to definition', 'open definition'], keys: 'f12', category: 'navigation' },
  { action: 'peek definition', aliases: ['peek', 'preview definition'], keys: 'alt+f12', category: 'navigation' },
  { action: 'find all references', aliases: ['references', 'go to references', 'show references'], keys: 'shift+f12', category: 'navigation' },
  { action: 'go to implementation', aliases: ['implementation', 'jump to implementation'], keys: 'ctrl+f12', category: 'navigation' },
  { action: 'go to line', aliases: ['jump to line', 'go to line number'], keys: 'ctrl+g', category: 'navigation' },
  { action: 'go to symbol in file', aliases: ['symbol in file', 'outline symbols', 'go to symbol'], keys: 'ctrl+shift+o', category: 'navigation' },
  { action: 'go to symbol in workspace', aliases: ['workspace symbol', 'symbol in workspace'], keys: 'ctrl+t', category: 'navigation' },
  { action: 'go back', aliases: ['back', 'previous location', 'navigate back'], keys: 'alt+left', category: 'navigation' },
  { action: 'go forward', aliases: ['forward', 'next location', 'navigate forward'], keys: 'alt+right', category: 'navigation' },
  { action: 'next tab', aliases: ['next editor', 'next file tab'], keys: 'ctrl+pagedown', category: 'navigation' },
  { action: 'previous tab', aliases: ['previous editor', 'prev tab'], keys: 'ctrl+pageup', category: 'navigation' },
  { action: 'close tab', aliases: ['close editor', 'close file'], keys: 'ctrl+w', category: 'navigation' },
  { action: 'reopen closed tab', aliases: ['reopen tab', 'restore closed editor'], keys: 'ctrl+shift+t', category: 'navigation' },
  { action: 'split editor', aliases: ['split', 'split screen', 'split editor right'], keys: 'ctrl+\\', category: 'window' },
  { action: 'toggle sidebar', aliases: ['sidebar', 'show sidebar', 'hide sidebar'], keys: 'ctrl+b', category: 'window' },
  { action: 'toggle panel', aliases: ['panel', 'show panel', 'hide panel'], keys: 'ctrl+j', category: 'window' },
  { action: 'show explorer', aliases: ['explorer', 'file explorer', 'files sidebar'], keys: 'ctrl+shift+e', category: 'window' },
  { action: 'show source control', aliases: ['source control', 'git sidebar', 'git panel'], keys: 'ctrl+shift+g', category: 'window' },
  { action: 'show extensions', aliases: ['extensions', 'extensions sidebar'], keys: 'ctrl+shift+x', category: 'window' },
  { action: 'show problems', aliases: ['problems', 'problems panel', 'show errors panel'], keys: 'ctrl+shift+m', category: 'window' },
  { action: 'open settings', aliases: ['settings', 'show settings', 'preferences'], keys: 'ctrl+,', category: 'window' },
  { action: 'open keyboard shortcuts', aliases: ['keyboard shortcuts editor', 'keybindings editor', 'all shortcuts'], keys: 'ctrl+k ctrl+s', category: 'window' },
  { action: 'zoom in', aliases: ['make bigger', 'increase zoom'], keys: 'ctrl+=', category: 'window' },
  { action: 'zoom out', aliases: ['make smaller', 'decrease zoom'], keys: 'ctrl+-', category: 'window' },
  // ---- Search ----
  { action: 'find in file', aliases: ['find', 'search in file', 'find text'], keys: 'ctrl+f', category: 'search' },
  { action: 'find next', aliases: ['next match', 'find next match'], keys: 'f3', category: 'search' },
  { action: 'find previous', aliases: ['previous match', 'find previous match'], keys: 'shift+f3', category: 'search' },
  { action: 'replace in file', aliases: ['replace', 'find and replace'], keys: 'ctrl+h', category: 'search' },
  { action: 'search in files', aliases: ['search workspace', 'find in files', 'global search', 'search all files'], keys: 'ctrl+shift+f', category: 'search' },
  { action: 'replace in files', aliases: ['global replace', 'replace in workspace'], keys: 'ctrl+shift+h', category: 'search' },
  // ---- Debugging ----
  { action: 'start debugging', aliases: ['debug', 'start debug', 'run debugger', 'continue debugging'], keys: 'f5', category: 'debugging' },
  { action: 'run without debugging', aliases: ['run program', 'run without debug'], keys: 'ctrl+f5', category: 'debugging' },
  { action: 'stop debugging', aliases: ['stop debug', 'stop debugger'], keys: 'shift+f5', category: 'debugging' },
  { action: 'restart debugging', aliases: ['restart debug'], keys: 'ctrl+shift+f5', category: 'debugging' },
  { action: 'step over', aliases: ['step over line'], keys: 'f10', category: 'debugging' },
  { action: 'step into', aliases: ['step into function'], keys: 'f11', category: 'debugging' },
  { action: 'step out', aliases: ['step out of function'], keys: 'shift+f11', category: 'debugging' },
  { action: 'toggle breakpoint', aliases: ['breakpoint', 'add breakpoint', 'set breakpoint'], keys: 'f9', category: 'debugging' },
  // ---- Terminal ----
  { action: 'toggle terminal', aliases: ['terminal', 'open terminal', 'show terminal', 'hide terminal'], keys: 'ctrl+`', category: 'terminal' },
  { action: 'new terminal', aliases: ['create terminal', 'open new terminal'], keys: 'ctrl+shift+`', category: 'terminal' },
  // ---- Blind Coders' own (overlaid from package.json at runtime) ----
  { action: 'push to talk', aliases: ['toggle voice', 'voice', 'talk', 'start voice', 'blind coders voice', 'push-to-talk'], keys: 'ctrl+alt+space', category: 'blindCoders' },
];

/** Devanagari/Hinglish action words mapped to their English action. */
const HINDI_ACTION_WORDS: Record<string, string> = {
  'सेव': 'save',
  'कमेंट': 'comment',
  'फाइंड': 'find',
  'डिलीट': 'delete',
  'कॉपी': 'copy',
  'पेस्ट': 'paste',
  'टर्मिनल': 'terminal',
  'डिबग': 'debug',
  'फ़ॉर्मेट': 'format',
  'फॉर्मेट': 'format',
};

/** Filler words dropped before lookup, English and Hinglish. */
const FILLER = new Set([
  'the', 'a', 'an', 'to', 'for', 'please', 'me', 'my', 'this',
  'karna', 'karne', 'karo', 'kar', 'ka', 'ki', 'ke', 'liye',
  'hai', 'hota', 'hoti', 'wala', 'wali', 'do', 'de', 'batao',
  'करना', 'करने', 'करो', 'का', 'की', 'के', 'लिए', 'है', 'बताओ',
]);

export function normalizeAction(raw: string): string {
  const words = raw
    .toLowerCase()
    .replace(/[.!?,;:]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => HINDI_ACTION_WORDS[word] ?? word)
    .filter((word) => !FILLER.has(word));
  return words.join(' ');
}

/**
 * Find the entry for a spoken action, or undefined when it is not
 * in the table. Exact alias first; then the longest alias fully
 * contained in the question (or containing it), so "save this
 * file" and "save" both land on Save File while an unknown action
 * matches nothing.
 */
export function lookupShortcut(
  rawAction: string,
  table: ShortcutEntry[] = SHORTCUTS,
): ShortcutEntry | undefined {
  const query = normalizeAction(rawAction);
  if (!query) {
    return undefined;
  }
  for (const entry of table) {
    if (
      normalizeAction(entry.action) === query ||
      entry.aliases.some((alias) => normalizeAction(alias) === query)
    ) {
      return entry;
    }
  }
  const queryWords = new Set(query.split(' '));
  let best: ShortcutEntry | undefined;
  let bestScore = 0;
  for (const entry of table) {
    for (const name of [entry.action, ...entry.aliases]) {
      const alias = normalizeAction(name);
      if (!alias) {
        continue;
      }
      const aliasWords = alias.split(' ');
      const aliasInQuery = aliasWords.every((w) => queryWords.has(w));
      const queryInAlias = [...queryWords].every((w) =>
        aliasWords.includes(w),
      );
      if (!aliasInQuery && !queryInAlias) {
        continue;
      }
      // Prefer the most specific (longest) contained alias; a
      // one-word alias inside a longer question only counts when
      // the question is short, so "shortcut for deleting the
      // database" cannot land on Delete Line via "delete"... it
      // has no such alias, and "copy the whole project" must not
      // land on Copy. Require contained aliases to cover at least
      // half the question's words.
      const covered = aliasWords.length / queryWords.size;
      if (aliasInQuery && covered < 0.5) {
        continue;
      }
      const score = aliasWords.length;
      if (score > bestScore) {
        bestScore = score;
        best = entry;
      }
    }
  }
  return best;
}

const KEY_NAMES: Record<string, string> = {
  ctrl: 'Control',
  control: 'Control',
  alt: 'Alt',
  shift: 'Shift',
  win: 'Windows',
  meta: 'Windows',
  space: 'Space',
  enter: 'Enter',
  tab: 'Tab',
  esc: 'Escape',
  escape: 'Escape',
  backspace: 'Backspace',
  delete: 'Delete',
  up: 'Up arrow',
  down: 'Down arrow',
  left: 'Left arrow',
  right: 'Right arrow',
  pageup: 'Page Up',
  pagedown: 'Page Down',
  home: 'Home',
  end: 'End',
  '/': 'slash',
  '\\': 'backslash',
  '.': 'period',
  ',': 'comma',
  '`': 'backtick',
  '[': 'left bracket',
  ']': 'right bracket',
  '=': 'equals',
  '-': 'minus',
  ';': 'semicolon',
  "'": 'apostrophe',
};

/** "ctrl+shift+p" -> "Control plus Shift plus P"; chords join with ", then". */
export function speakKeys(keys: string): string {
  return keys
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((chord) =>
      chord
        .split('+')
        .map((key) => KEY_NAMES[key] ?? key.toUpperCase())
        .join(' plus '),
    )
    .join(', then ');
}

export function formatShortcut(
  entry: ShortcutEntry,
  language: KeysLanguage = 'en',
): string {
  const spoken = speakKeys(entry.keys);
  if (language === 'hi') {
    return `${entry.action} ka shortcut hai ${spoken}.`;
  }
  return `The shortcut for ${entry.action} is ${spoken}.`;
}

export function formatUnknownShortcut(
  rawAction: string,
  language: KeysLanguage = 'en',
): string {
  const said = rawAction.trim().slice(0, 60);
  if (language === 'hi') {
    return `"${said}" ka shortcut meri list mein nahi hai, aur main guess nahi karunga. Control plus Shift plus P se command palette kholo aur wahan action ka naam likho.`;
  }
  return `I don't have a shortcut for "${said}" in my list, and I won't guess one. Press Control plus Shift plus P for the command palette and type the action name there.`;
}

/** Most entries spoken in one category list; the rest are counted. */
export const CATEGORY_LIST_CAP = 10;

export function formatCategoryShortcuts(
  category: ShortcutCategory,
  language: KeysLanguage = 'en',
  table: ShortcutEntry[] = SHORTCUTS,
): string {
  const entries = table.filter((entry) => entry.category === category);
  const label = CATEGORY_LABELS[category][language];
  if (entries.length === 0) {
    return language === 'hi'
      ? `${label} ke shortcuts meri list mein nahi hain.`
      : `I don't have any ${label} shortcuts in my list.`;
  }
  const shown = entries.slice(0, CATEGORY_LIST_CAP);
  const parts = shown.map(
    (entry) => `${entry.action}: ${speakKeys(entry.keys)}`,
  );
  const rest = entries.length - shown.length;
  const tail =
    rest > 0
      ? language === 'hi'
        ? ` Aur ${rest} aur hain — kisi ek action ka naam lekar poochho, jaise "save ka shortcut kya hai".`
        : ` And ${rest} more — ask for one by name, like "what is the shortcut for save".`
      : '';
  const head =
    language === 'hi'
      ? `${label} shortcuts, ${entries.length} kul: `
      : `${label} shortcuts, ${entries.length} in all: `;
  return `${head}${parts.join('. ')}.${tail}`;
}

export function formatAllCategories(
  language: KeysLanguage = 'en',
  table: ShortcutEntry[] = SHORTCUTS,
): string {
  const parts = SHORTCUT_CATEGORIES.map((category) => {
    const count = table.filter(
      (entry) => entry.category === category,
    ).length;
    return `${CATEGORY_LABELS[category][language]} (${count})`;
  });
  if (language === 'hi') {
    return `Mere paas ${table.length} shortcuts hain, in categories mein: ${parts.join(', ')}. Ek category bolo, jaise "editing ke shortcuts batao", ya ek action poochho, jaise "save ka shortcut kya hai".`;
  }
  return `I know ${table.length} shortcuts in these categories: ${parts.join(', ')}. Say a category, like "list shortcuts for editing", or ask for one action, like "what is the shortcut for save".`;
}

/**
 * Overlay Blind Coders' real keybindings (from package.json
 * contributes.keybindings, read at runtime) onto the table: a
 * binding whose command matches a known Blind Coders action
 * replaces its keys; unknown Blind Coders commands are added under
 * their command title so they are answerable too. Windows `key`
 * only — the `mac` form is never spoken on this product.
 */
export interface RuntimeKeybinding {
  command: string;
  key?: string;
  title?: string;
}

const COMMAND_ACTIONS: Record<string, string> = {
  'blindCoders.toggleVoice': 'push to talk',
};

export function mergeRuntimeKeybindings(
  bindings: RuntimeKeybinding[],
  table: ShortcutEntry[] = SHORTCUTS,
): ShortcutEntry[] {
  const merged = table.map((entry) => ({ ...entry }));
  for (const binding of bindings) {
    if (!binding.key || !binding.command.startsWith('blindCoders.')) {
      continue;
    }
    const action = COMMAND_ACTIONS[binding.command];
    const existing = action
      ? merged.find((entry) => entry.action === action)
      : undefined;
    if (existing) {
      existing.keys = binding.key;
      continue;
    }
    const title = (binding.title ?? binding.command)
      .replace(/^Blind Coders:\s*/i, '')
      .replace(/\s*\(.*\)\s*$/, '')
      .trim()
      .toLowerCase();
    if (title && !merged.some((entry) => entry.action === title)) {
      merged.push({
        action: title,
        aliases: [],
        keys: binding.key,
        category: 'blindCoders',
      });
    }
  }
  return merged;
}
