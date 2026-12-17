/**
 * Keybinding conflict reader — pure TypeScript, no VS Code
 * dependency.
 *
 * Blind developers live on the keyboard, and a conflicting
 * shortcut silently breaks a workflow. This module reads
 * keybinding entries (a keybindings.json array, JSONC with
 * comments and trailing commas tolerated, and/or a
 * package.json contributes.keybindings array supplied by the
 * handler) and reports, honestly and separately:
 *
 * - true conflicts: the same normalized key with the same
 *   when-clause bound to more than one command;
 * - context-dependent keys: the same key under different
 *   when-clauses, which is normal VS Code behaviour and is
 *   never called a conflict;
 * - removal entries ("-command"), honoured as unbinding the
 *   matching earlier entry (a removal with no earlier match
 *   may unbind a built-in default, and is still reported);
 * - exact duplicate entries, counted once in the effective
 *   bindings;
 * - chord shortcuts (space-separated, e.g. "ctrl+k ctrl+s"),
 *   grouped by their first chord.
 *
 * Keys are normalized before comparison: case-insensitive,
 * modifier order-insensitive, and the aliases control=ctrl,
 * option=alt, and cmd=command=meta=win=windows (the Windows
 * key on this Windows-only product) are treated as the same
 * key. That aliasing is stated in every spoken summary, so
 * a "cmd+s" and a "meta+s" colliding is explained, not
 * mysterious. For contributes entries the "win" key wins
 * over "key"; an entry with only a mac/linux key is skipped
 * and counted, never guessed.
 *
 * Only command ids, keys and when-clauses are ever spoken,
 * each length-capped; args and every other field are
 * ignored, so nothing secret can leak through this reader.
 * Malformed JSONC is named as malformed — never silently
 * read as empty. User-level keybindings outside the
 * workspace are not read, and the spoken text says so.
 */

import { redactSecrets } from './redact';

export type KeyConflictsLanguage = 'en' | 'hi';

export const KEY_CONFLICT_LIST_CAP = 5;
export const KEY_CONTEXT_LIST_CAP = 3;
export const KEY_CHORD_LIST_CAP = 5;
export const KEY_DUPLICATE_LIST_CAP = 3;
export const KEY_COMMANDS_PER_KEY_CAP = 4;

const COMMAND_CAP = 80;
const WHEN_CAP = 120;
const KEY_CAP = 60;
const SOURCE_CAP = 60;

export interface KeybindingEntry {
  /** Normalized key, e.g. "ctrl+alt+space" or chord "ctrl+k ctrl+s". */
  key: string;
  /** Command id, length-capped; removals keep their target here. */
  command: string;
  /** Normalized when-clause, '' when the entry has none. */
  when: string;
  /** Where the entry came from, e.g. ".vscode/keybindings.json". */
  source: string;
  isRemoval: boolean;
  isChord: boolean;
}

export interface KeyConflict {
  key: string;
  when: string;
  commands: string[];
}

export interface KeyContextGroup {
  key: string;
  variants: { when: string; commands: string[] }[];
}

export interface KeyDuplicate {
  key: string;
  command: string;
  when: string;
  /** How many extra exact copies were seen beyond the first. */
  extraCopies: number;
}

export interface KeyRemoval {
  key: string;
  command: string;
  when: string;
  /** Earlier entries this removal actually unbound. */
  removedCount: number;
}

export interface KeyChordGroup {
  prefix: string;
  entries: KeybindingEntry[];
}

export interface KeybindingReport {
  /** Effective bindings after removals and de-duplication. */
  bindings: KeybindingEntry[];
  conflicts: KeyConflict[];
  contextDependent: KeyContextGroup[];
  duplicates: KeyDuplicate[];
  removals: KeyRemoval[];
  chordGroups: KeyChordGroup[];
  /** Entries that were not usable objects with key+command. */
  invalidCount: number;
  /** Entries with only a mac/linux key, skipped on Windows. */
  skippedPlatformCount: number;
  sources: string[];
  malformed: { source: string; detail: string }[];
}

export interface KeybindingSourceText {
  label: string;
  text: string;
  kind: 'keybindings' | 'package';
}

function cap(value: string, limit: number): string {
  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed.length > limit ? `${trimmed.slice(0, limit)}…` : trimmed;
}

/* ------------------------------------------------------------------ */
/* Key normalization                                                   */
/* ------------------------------------------------------------------ */

const MODIFIER_ALIASES: Record<string, string> = {
  ctrl: 'ctrl',
  control: 'ctrl',
  alt: 'alt',
  option: 'alt',
  opt: 'alt',
  shift: 'shift',
  meta: 'meta',
  cmd: 'meta',
  command: 'meta',
  win: 'meta',
  windows: 'meta',
  super: 'meta',
};

const MODIFIER_ORDER = ['ctrl', 'alt', 'shift', 'meta'];

const KEY_ALIASES: Record<string, string> = {
  esc: 'escape',
  return: 'enter',
  spacebar: 'space',
  del: 'delete',
  pgup: 'pageup',
  pgdn: 'pagedown',
  ins: 'insert',
  ' ': 'space',
};

const NAMED_KEYS = new Set([
  'space', 'enter', 'escape', 'tab', 'backspace', 'delete',
  'home', 'end', 'pageup', 'pagedown', 'insert',
  'up', 'down', 'left', 'right',
  'capslock', 'numlock', 'scrolllock', 'printscreen', 'pause',
  'menu', 'contextmenu',
  ...Array.from({ length: 24 }, (_, i) => `f${i + 1}`),
  ...Array.from({ length: 10 }, (_, i) => `numpad${i}`),
  'numpad_multiply', 'numpad_add', 'numpad_separator',
  'numpad_subtract', 'numpad_decimal', 'numpad_divide',
]);

function normalizeChord(chord: string): string | undefined {
  const parts = chord
    .split('+')
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0);
  if (parts.length === 0) {
    return undefined;
  }
  const modifiers = new Set<string>();
  const keys: string[] = [];
  for (const part of parts) {
    const modifier = MODIFIER_ALIASES[part];
    if (modifier) {
      modifiers.add(modifier);
      continue;
    }
    keys.push(KEY_ALIASES[part] ?? part);
  }
  if (keys.length === 0) {
    return undefined;
  }
  const ordered = MODIFIER_ORDER.filter((m) => modifiers.has(m));
  return [...ordered, ...keys].join('+');
}

/**
 * Normalize a VS Code key string ("Shift+Ctrl+P", "cmd+s",
 * chord "ctrl+k ctrl+s") for comparison. Returns undefined
 * for an empty or modifier-only key.
 */
export function normalizeKey(raw: string): string | undefined {
  const chords = raw
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((chord) => chord.length > 0);
  if (chords.length === 0 || chords.length > 4) {
    return undefined;
  }
  const normalized: string[] = [];
  for (const chord of chords) {
    const one = normalizeChord(chord);
    if (!one) {
      return undefined;
    }
    normalized.push(one);
  }
  const joined = normalized.join(' ');
  return joined.length <= KEY_CAP ? joined : undefined;
}

const SPOKEN_KEY_NAMES: Record<string, string> = {
  ctrl: 'Control',
  alt: 'Alt',
  shift: 'Shift',
  meta: 'Windows',
  space: 'Space',
  enter: 'Enter',
  escape: 'Escape',
  tab: 'Tab',
  backspace: 'Backspace',
  delete: 'Delete',
  home: 'Home',
  end: 'End',
  pageup: 'Page Up',
  pagedown: 'Page Down',
  insert: 'Insert',
  up: 'Up Arrow',
  down: 'Down Arrow',
  left: 'Left Arrow',
  right: 'Right Arrow',
};

/** Speak a normalized key: "Control plus Alt plus Space",
 *  chords as "Control plus K, then Control plus S". Key
 *  names stay English in Hindi answers too. */
export function speakKey(normalized: string): string {
  return normalized
    .split(' ')
    .map((chord) =>
      chord
        .split('+')
        .map(
          (part) =>
            SPOKEN_KEY_NAMES[part] ??
            (part.length === 1 || /^f\d+$/.test(part)
              ? part.toUpperCase()
              : part),
        )
        .join(' plus '),
    )
    .join(', then ');
}

/**
 * Parse a spoken key ("ctrl alt space", "control plus
 * shift plus p", "ctrl+alt+space", chord "control k then
 * control s") to its normalized form. Every word must be a
 * known modifier or key name, so "what is bound to happen"
 * is never claimed as a key question.
 */
export function spokenKeyToNormalized(
  spoken: string,
): string | undefined {
  let text = spoken.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!text) {
    return undefined;
  }
  // Multi-word key names first, so "page up" is one key.
  text = text
    .replace(/\bpage up\b/g, 'pageup')
    .replace(/\bpage down\b/g, 'pagedown')
    .replace(/\bup arrow\b/g, 'up')
    .replace(/\bdown arrow\b/g, 'down')
    .replace(/\bleft arrow\b/g, 'left')
    .replace(/\bright arrow\b/g, 'right')
    .replace(/\bcaps lock\b/g, 'capslock');
  const chordTexts = text.split(/\bthen\b/).map((c) => c.trim());
  if (chordTexts.length > 4 || chordTexts.some((c) => !c)) {
    return undefined;
  }
  const chords: string[] = [];
  for (const chordText of chordTexts) {
    const words = chordText
      .split(/[\s+]+/)
      .filter((word) => word && word !== 'plus' && word !== 'and');
    if (words.length === 0) {
      return undefined;
    }
    let sawKey = false;
    for (const word of words) {
      if (MODIFIER_ALIASES[word]) {
        continue;
      }
      const key = KEY_ALIASES[word] ?? word;
      if (key.length === 1 || NAMED_KEYS.has(key)) {
        sawKey = true;
        continue;
      }
      return undefined;
    }
    if (!sawKey) {
      return undefined;
    }
    const normalized = normalizeChord(words.join('+'));
    if (!normalized) {
      return undefined;
    }
    chords.push(normalized);
  }
  return chords.join(' ');
}

/* ------------------------------------------------------------------ */
/* JSONC parsing                                                       */
/* ------------------------------------------------------------------ */

/**
 * Strip // and block comments and trailing commas, string
 * literals untouched, so keybindings.json (JSONC) parses
 * with JSON.parse.
 */
export function stripJsonc(text: string): string {
  let out = '';
  let i = 0;
  let inString = false;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1] ?? '';
    if (inString) {
      out += ch;
      if (ch === '\\') {
        out += next;
        i += 2;
        continue;
      }
      if (ch === '"') {
        inString = false;
      }
      i += 1;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') {
        i += 1;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
        i += 1;
      }
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  // Trailing commas before ] or }, again string-aware.
  let cleaned = '';
  inString = false;
  for (let j = 0; j < out.length; j += 1) {
    const ch = out[j];
    if (inString) {
      cleaned += ch;
      if (ch === '\\') {
        cleaned += out[j + 1] ?? '';
        j += 1;
        continue;
      }
      if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      cleaned += ch;
      continue;
    }
    if (ch === ',') {
      let k = j + 1;
      while (k < out.length && /\s/.test(out[k])) {
        k += 1;
      }
      if (out[k] === ']' || out[k] === '}') {
        continue;
      }
    }
    cleaned += ch;
  }
  return cleaned;
}

export interface ParsedKeybindingSource {
  /** Raw entry objects, exactly as parsed (not yet validated). */
  entries: unknown[];
  /** True when a keybindings array was actually present. */
  hasKeybindings: boolean;
  /** Set when the text could not be read as intended. */
  malformedDetail?: string;
}

function malformedDetail(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const position = /position (\d+)/.exec(message);
  // Never echo file content back: the parser message can
  // quote the offending text, so only a position is named.
  return position
    ? `not valid JSONC near character ${position[1]} (comments and trailing commas are allowed)`
    : 'not valid JSONC (comments and trailing commas are allowed)';
}

function parseJsonc(text: string): { value?: unknown; detail?: string } {
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { detail: 'the file is empty' };
  }
  try {
    return { value: JSON.parse(stripJsonc(trimmed)) as unknown };
  } catch (error) {
    return { detail: malformedDetail(error) };
  }
}

/** Parse a keybindings.json text: a JSONC array of entries. */
export function parseKeybindingsText(
  text: string,
): ParsedKeybindingSource {
  const { value, detail } = parseJsonc(text);
  if (detail) {
    return { entries: [], hasKeybindings: false, malformedDetail: detail };
  }
  if (!Array.isArray(value)) {
    return {
      entries: [],
      hasKeybindings: false,
      malformedDetail:
        'the top level is not an array of keybinding entries',
    };
  }
  return { entries: value, hasKeybindings: true };
}

/** Parse a package.json text and take contributes.keybindings. */
export function parsePackageKeybindingsText(
  text: string,
): ParsedKeybindingSource {
  const { value, detail } = parseJsonc(text);
  if (detail) {
    return { entries: [], hasKeybindings: false, malformedDetail: detail };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {
      entries: [],
      hasKeybindings: false,
      malformedDetail: 'the top level is not a package object',
    };
  }
  const contributes = (value as Record<string, unknown>).contributes;
  if (!contributes || typeof contributes !== 'object') {
    return { entries: [], hasKeybindings: false };
  }
  const keybindings = (contributes as Record<string, unknown>).keybindings;
  if (keybindings === undefined) {
    return { entries: [], hasKeybindings: false };
  }
  if (!Array.isArray(keybindings)) {
    return {
      entries: [],
      hasKeybindings: false,
      malformedDetail: 'contributes.keybindings is not an array',
    };
  }
  return { entries: keybindings, hasKeybindings: true };
}

/* ------------------------------------------------------------------ */
/* Analysis                                                            */
/* ------------------------------------------------------------------ */

interface RawEntry {
  raw: unknown;
  source: string;
}

function entryFromRaw(
  raw: unknown,
  source: string,
): KeybindingEntry | 'invalid' | 'skippedPlatform' {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return 'invalid';
  }
  const record = raw as Record<string, unknown>;
  const commandRaw =
    typeof record.command === 'string' ? record.command.trim() : '';
  // Windows only: the "win" key wins over the generic "key";
  // a mac/linux-only entry is skipped, never guessed.
  const keyRaw =
    typeof record.win === 'string' && record.win.trim()
      ? record.win
      : typeof record.key === 'string' && record.key.trim()
        ? record.key
        : undefined;
  if (!commandRaw) {
    return 'invalid';
  }
  if (!keyRaw) {
    return typeof record.mac === 'string' ||
      typeof record.linux === 'string'
      ? 'skippedPlatform'
      : 'invalid';
  }
  const key = normalizeKey(keyRaw);
  if (!key) {
    return 'invalid';
  }
  const isRemoval = commandRaw.startsWith('-');
  // Command ids and when-clauses are spoken back: redact a
  // credential-shaped one before capping (audit39 fuzz).
  const command = cap(
    redactSecrets(isRemoval ? commandRaw.slice(1) : commandRaw, []),
    COMMAND_CAP,
  );
  if (!command) {
    return 'invalid';
  }
  const when =
    typeof record.when === 'string'
      ? cap(redactSecrets(record.when, []), WHEN_CAP)
      : '';
  return {
    key,
    command,
    when,
    source: cap(redactSecrets(source, []), SOURCE_CAP),
    isRemoval,
    isChord: key.includes(' '),
  };
}

/**
 * Analyse raw entries in order. Removals unbind matching
 * earlier entries (same key and command, and the same
 * when-clause when the removal names one); a later entry
 * can bind the key again. Exact duplicates are counted and
 * kept once.
 */
export function analyseKeybindings(
  rawEntries: { raw: unknown; source: string }[],
  malformed: { source: string; detail: string }[] = [],
): KeybindingReport {
  const bindings: KeybindingEntry[] = [];
  // Identity set for O(1) duplicate checks: scanning every
  // binding per entry is quadratic (audit39 fuzz: 20k
  // bindings on one key took 3.7s).
  const identities = new Set<string>();
  const duplicates = new Map<string, KeyDuplicate>();
  const removals: KeyRemoval[] = [];
  let invalidCount = 0;
  let skippedPlatformCount = 0;
  const sources: string[] = [];

  for (const { raw, source } of rawEntries as RawEntry[]) {
    if (!sources.includes(source)) {
      sources.push(cap(source, SOURCE_CAP));
    }
    const entry = entryFromRaw(raw, source);
    if (entry === 'invalid') {
      invalidCount += 1;
      continue;
    }
    if (entry === 'skippedPlatform') {
      skippedPlatformCount += 1;
      continue;
    }
    if (entry.isRemoval) {
      let removedCount = 0;
      for (let i = bindings.length - 1; i >= 0; i -= 1) {
        const existing = bindings[i];
        if (
          existing.key === entry.key &&
          existing.command === entry.command &&
          (!entry.when || existing.when === entry.when)
        ) {
          identities.delete(
            `${existing.key}\n${existing.command}\n${existing.when}`,
          );
          bindings.splice(i, 1);
          removedCount += 1;
        }
      }
      removals.push({
        key: entry.key,
        command: entry.command,
        when: entry.when,
        removedCount,
      });
      continue;
    }
    const identity = `${entry.key}\n${entry.command}\n${entry.when}`;
    if (identities.has(identity)) {
      const seen = duplicates.get(identity);
      if (seen) {
        seen.extraCopies += 1;
      } else {
        duplicates.set(identity, {
          key: entry.key,
          command: entry.command,
          when: entry.when,
          extraCopies: 1,
        });
      }
      continue;
    }
    identities.add(identity);
    bindings.push(entry);
  }

  // True conflicts: same key, same when, several commands.
  const byKeyWhen = new Map<string, KeyConflict>();
  for (const entry of bindings) {
    const id = `${entry.key}\n${entry.when}`;
    const group = byKeyWhen.get(id) ?? {
      key: entry.key,
      when: entry.when,
      commands: [],
    };
    group.commands.push(entry.command);
    byKeyWhen.set(id, group);
  }
  const conflicts = [...byKeyWhen.values()].filter(
    (group) => group.commands.length > 1,
  );

  // Context-dependent: same key, different when-clauses.
  const byKey = new Map<string, Map<string, string[]>>();
  for (const entry of bindings) {
    const variants = byKey.get(entry.key) ?? new Map<string, string[]>();
    const commands = variants.get(entry.when) ?? [];
    commands.push(entry.command);
    variants.set(entry.when, commands);
    byKey.set(entry.key, variants);
  }
  const contextDependent: KeyContextGroup[] = [...byKey.entries()]
    .filter(([, variants]) => variants.size > 1)
    .map(([key, variants]) => ({
      key,
      variants: [...variants.entries()].map(([when, commands]) => ({
        when,
        commands,
      })),
    }));

  // Chords grouped by their first chord.
  const chordMap = new Map<string, KeybindingEntry[]>();
  for (const entry of bindings) {
    if (!entry.isChord) {
      continue;
    }
    const prefix = entry.key.split(' ')[0];
    const group = chordMap.get(prefix) ?? [];
    group.push(entry);
    chordMap.set(prefix, group);
  }
  const chordGroups = [...chordMap.entries()].map(([prefix, entries]) => ({
    prefix,
    entries,
  }));

  return {
    bindings,
    conflicts,
    contextDependent,
    duplicates: [...duplicates.values()],
    removals,
    chordGroups,
    invalidCount,
    skippedPlatformCount,
    sources,
    malformed,
  };
}

/** Parse and analyse whole source texts (handler entry point). */
export function analyseKeybindingSources(
  sources: KeybindingSourceText[],
): KeybindingReport {
  const rawEntries: { raw: unknown; source: string }[] = [];
  const malformed: { source: string; detail: string }[] = [];
  const labels: string[] = [];
  for (const source of sources) {
    labels.push(cap(source.label, SOURCE_CAP));
    const parsed =
      source.kind === 'package'
        ? parsePackageKeybindingsText(source.text)
        : parseKeybindingsText(source.text);
    if (parsed.malformedDetail) {
      malformed.push({
        source: cap(source.label, SOURCE_CAP),
        detail: parsed.malformedDetail,
      });
      continue;
    }
    for (const raw of parsed.entries) {
      rawEntries.push({ raw, source: source.label });
    }
  }
  const report = analyseKeybindings(rawEntries, malformed);
  // Sources with zero entries (an empty array, a malformed
  // file) still count as checked and are named.
  report.sources = labels;
  return report;
}

/* ------------------------------------------------------------------ */
/* Spoken formatting                                                   */
/* ------------------------------------------------------------------ */

function cappedList(items: string[], capCount: number): string {
  const shown = items.slice(0, capCount);
  const rest = items.length - shown.length;
  return rest > 0 ? `${shown.join('; ')}; and ${rest} more` : shown.join('; ');
}

function whenSuffix(when: string, language: KeyConflictsLanguage): string {
  if (!when) {
    return language === 'hi' ? ' (बिना शर्त)' : ' (no when-clause)';
  }
  return language === 'hi' ? ` (शर्त: ${when})` : ` (when ${when})`;
}

function describeConflict(
  conflict: KeyConflict,
  language: KeyConflictsLanguage,
): string {
  const commands = cappedList(
    conflict.commands,
    KEY_COMMANDS_PER_KEY_CAP,
  );
  return `${speakKey(conflict.key)}${whenSuffix(conflict.when, language)}: ${commands}`;
}

function describeContext(
  group: KeyContextGroup,
  language: KeyConflictsLanguage,
): string {
  const variants = group.variants.map(
    (variant) =>
      `${cappedList(variant.commands, KEY_COMMANDS_PER_KEY_CAP)}${whenSuffix(variant.when, language)}`,
  );
  return `${speakKey(group.key)}: ${cappedList(variants, KEY_COMMANDS_PER_KEY_CAP)}`;
}

function aliasNote(language: KeyConflictsLanguage): string {
  return language === 'hi'
    ? 'Keys तुलना से पहले normalize की गईं: modifier का क्रम मायने नहीं रखता, और cmd, meta, win एक ही Windows key मानी गई।'
    : 'Keys were normalized before comparing: modifier order does not matter, and cmd, meta and win count as the same Windows key.';
}

function userLevelNote(language: KeyConflictsLanguage): string {
  return language === 'hi'
    ? 'Workspace के बाहर की user-level keybindings नहीं पढ़ी गईं।'
    : 'User-level keybindings outside the workspace were not read.';
}

function malformedNote(
  report: KeybindingReport,
  language: KeyConflictsLanguage,
): string {
  if (report.malformed.length === 0) {
    return '';
  }
  const named = report.malformed
    .map((item) => `${item.source}: ${item.detail}`)
    .join('; ');
  return language === 'hi'
    ? ` कुछ files पढ़ी नहीं जा सकीं — ${named}।`
    : ` Some files could not be read — ${named}.`;
}

function countsNote(
  report: KeybindingReport,
  language: KeyConflictsLanguage,
): string {
  const parts: string[] = [];
  if (report.invalidCount > 0) {
    parts.push(
      language === 'hi'
        ? `${report.invalidCount} entries में key या command नहीं था, वे छोड़ी गईं`
        : `${report.invalidCount} ${report.invalidCount === 1 ? 'entry' : 'entries'} had no usable key or command and ${report.invalidCount === 1 ? 'was' : 'were'} skipped`,
    );
  }
  if (report.skippedPlatformCount > 0) {
    parts.push(
      language === 'hi'
        ? `${report.skippedPlatformCount} entries सिर्फ mac या linux के लिए थीं, Windows पर छोड़ी गईं`
        : `${report.skippedPlatformCount} ${report.skippedPlatformCount === 1 ? 'entry was' : 'entries were'} mac or linux only and skipped on Windows`,
    );
  }
  return parts.length ? ` ${parts.join('; ')}.` : '';
}

/** (a) Full check / explain summary. */
export function formatKeybindingConflicts(
  report: KeybindingReport,
  language: KeyConflictsLanguage = 'en',
): string {
  const sourceText = report.sources.join(', ');
  const head =
    language === 'hi'
      ? `${sourceText} में ${report.bindings.length} keybindings जाँची गईं।`
      : `Checked ${report.bindings.length} keybindings in ${sourceText}.`;
  const conflictText =
    report.conflicts.length === 0
      ? language === 'hi'
        ? ' कोई सच्चा conflict नहीं मिला: एक ही key और एक ही शर्त पर दो commands नहीं हैं।'
        : ' No true conflicts: no key with the same when-clause is bound to more than one command.'
      : language === 'hi'
        ? ` ${report.conflicts.length} सच्चे conflicts मिले: ${cappedList(report.conflicts.map((c) => describeConflict(c, language)), KEY_CONFLICT_LIST_CAP)}।`
        : ` ${report.conflicts.length} true ${report.conflicts.length === 1 ? 'conflict' : 'conflicts'}: ${cappedList(report.conflicts.map((c) => describeConflict(c, language)), KEY_CONFLICT_LIST_CAP)}.`;
  const contextText =
    report.contextDependent.length === 0
      ? ''
      : language === 'hi'
        ? ` ${report.contextDependent.length} keys शर्त के हिसाब से बदलती हैं, ये conflict नहीं हैं: ${cappedList(report.contextDependent.map((g) => describeContext(g, language)), KEY_CONTEXT_LIST_CAP)}।`
        : ` ${report.contextDependent.length} ${report.contextDependent.length === 1 ? 'key depends' : 'keys depend'} on context, which is not a conflict: ${cappedList(report.contextDependent.map((g) => describeContext(g, language)), KEY_CONTEXT_LIST_CAP)}.`;
  const duplicateText =
    report.duplicates.length === 0
      ? ''
      : language === 'hi'
        ? ` ${report.duplicates.length} exact duplicate entries मिलीं: ${cappedList(report.duplicates.map((d) => `${speakKey(d.key)} पर ${d.command} (${d.extraCopies} अतिरिक्त)`), KEY_DUPLICATE_LIST_CAP)}।`
        : ` ${report.duplicates.length} exact duplicate ${report.duplicates.length === 1 ? 'entry' : 'entries'}: ${cappedList(report.duplicates.map((d) => `${d.command} on ${speakKey(d.key)} (${d.extraCopies} extra)`), KEY_DUPLICATE_LIST_CAP)}.`;
  const removalText =
    report.removals.length === 0
      ? ''
      : language === 'hi'
        ? ` ${report.removals.length} removal entries ने ${report.removals.reduce((sum, r) => sum + r.removedCount, 0)} पहले की bindings हटाईं; बिना match वाली removal किसी built-in default को हटा सकती है।`
        : ` ${report.removals.length} removal ${report.removals.length === 1 ? 'entry' : 'entries'} unbound ${report.removals.reduce((sum, r) => sum + r.removedCount, 0)} earlier ${report.removals.reduce((sum, r) => sum + r.removedCount, 0) === 1 ? 'binding' : 'bindings'}; a removal with no match may unbind a built-in default.`;
  const chordCount = report.chordGroups.reduce(
    (sum, group) => sum + group.entries.length,
    0,
  );
  const chordText =
    chordCount === 0
      ? ''
      : language === 'hi'
        ? ` ${chordCount} chord shortcuts हैं, ${report.chordGroups.length} शुरुआती keys के नीचे समूहित।`
        : ` ${chordCount} chord ${chordCount === 1 ? 'shortcut' : 'shortcuts'}, grouped under ${report.chordGroups.length} starting ${report.chordGroups.length === 1 ? 'key' : 'keys'}.`;
  return (
    head +
    conflictText +
    contextText +
    duplicateText +
    removalText +
    chordText +
    countsNote(report, language) +
    malformedNote(report, language) +
    ` ${aliasNote(language)} ${userLevelNote(language)}`
  );
}

/** (b) Focused: which shortcuts conflict. */
export function formatWhichShortcutsConflict(
  report: KeybindingReport,
  language: KeyConflictsLanguage = 'en',
): string {
  if (report.conflicts.length === 0) {
    const context =
      report.contextDependent.length === 0
        ? ''
        : language === 'hi'
          ? ` ${report.contextDependent.length} keys शर्त के हिसाब से बदलती हैं, लेकिन वह conflict नहीं है।`
          : ` ${report.contextDependent.length} ${report.contextDependent.length === 1 ? 'key changes' : 'keys change'} with context, but that is not a conflict.`;
    return (
      (language === 'hi'
        ? `${report.sources.join(', ')} में कोई shortcut conflict नहीं करता: एक ही key और एक ही शर्त पर दो commands नहीं हैं।`
        : `No shortcuts conflict in ${report.sources.join(', ')}: no key with the same when-clause is bound to more than one command.`) +
      context +
      malformedNote(report, language) +
      ` ${userLevelNote(language)}`
    );
  }
  const list = cappedList(
    report.conflicts.map((c) => describeConflict(c, language)),
    KEY_CONFLICT_LIST_CAP,
  );
  return (
    (language === 'hi'
      ? `${report.conflicts.length} shortcuts conflict करते हैं: ${list}।`
      : `${report.conflicts.length} ${report.conflicts.length === 1 ? 'shortcut conflicts' : 'shortcuts conflict'}: ${list}.`) +
    malformedNote(report, language) +
    ` ${aliasNote(language)} ${userLevelNote(language)}`
  );
}

/** (c) What is bound to one spoken key. */
export function formatBoundToKey(
  report: KeybindingReport,
  spokenKey: string,
  language: KeyConflictsLanguage = 'en',
): string {
  const normalized = spokenKeyToNormalized(spokenKey);
  if (!normalized) {
    return language === 'hi'
      ? `"${cap(spokenKey, 40)}" कोई key नहीं लगती। ऐसे कहिए: what is bound to ctrl alt space।`
      : `"${cap(spokenKey, 40)}" does not sound like a key. Try: what is bound to ctrl alt space.`;
  }
  const spoken = speakKey(normalized);
  const exact = report.bindings.filter((entry) => entry.key === normalized);
  const continuations = report.bindings.filter(
    (entry) => entry.isChord && entry.key.split(' ')[0] === normalized,
  );
  const removals = report.removals.filter(
    (removal) => removal.key === normalized,
  );
  const parts: string[] = [];
  if (exact.length === 0) {
    parts.push(
      language === 'hi'
        ? `${spoken} पर ${report.sources.join(', ')} में कुछ bound नहीं है।`
        : `Nothing is bound to ${spoken} in ${report.sources.join(', ')}.`,
    );
  } else {
    const named = cappedList(
      exact.map(
        (entry) =>
          `${entry.command}${whenSuffix(entry.when, language)}`,
      ),
      KEY_COMMANDS_PER_KEY_CAP + 2,
    );
    parts.push(
      language === 'hi'
        ? `${spoken} पर bound है: ${named}।`
        : `${spoken} is bound to: ${named}.`,
    );
    if (exact.length > 1 && new Set(exact.map((e) => e.when)).size === 1) {
      parts.push(
        language === 'hi'
          ? 'यह सच्चा conflict है: एक ही शर्त पर कई commands हैं।'
          : 'That is a true conflict: several commands share the same when-clause.',
      );
    }
  }
  if (continuations.length > 0) {
    const named = cappedList(
      continuations.map(
        (entry) => `${speakKey(entry.key)}: ${entry.command}`,
      ),
      KEY_CHORD_LIST_CAP,
    );
    parts.push(
      language === 'hi'
        ? `${spoken} से शुरू होने वाले chords: ${named}।`
        : `Chords starting with ${spoken}: ${named}.`,
    );
  }
  if (removals.length > 0) {
    const named = cappedList(
      removals.map((removal) => removal.command),
      KEY_COMMANDS_PER_KEY_CAP,
    );
    parts.push(
      language === 'hi'
        ? `Removal entries इस key से हटाती हैं: ${named}।`
        : `Removal entries unbind from this key: ${named}.`,
    );
  }
  return (
    parts.join(' ') +
    malformedNote(report, language) +
    ` ${userLevelNote(language)}`
  );
}

/** Palette form of (c), with no key named: list the chords. */
export function formatChordShortcuts(
  report: KeybindingReport,
  language: KeyConflictsLanguage = 'en',
): string {
  const entries = report.chordGroups.flatMap((group) => group.entries);
  if (entries.length === 0) {
    return (
      (language === 'hi'
        ? `${report.sources.join(', ')} में कोई chord shortcut नहीं है। किसी key के लिए कहिए: what is bound to ctrl alt space।`
        : `No chord shortcuts in ${report.sources.join(', ')}. For one key, say: what is bound to ctrl alt space.`) +
      malformedNote(report, language) +
      ` ${userLevelNote(language)}`
    );
  }
  const named = cappedList(
    entries.map((entry) => `${speakKey(entry.key)}: ${entry.command}`),
    KEY_CHORD_LIST_CAP,
  );
  return (
    (language === 'hi'
      ? `${entries.length} chord shortcuts, ${report.chordGroups.length} शुरुआती keys के नीचे समूहित: ${named}। किसी एक key के लिए कहिए: what is bound to ctrl alt space।`
      : `${entries.length} chord ${entries.length === 1 ? 'shortcut' : 'shortcuts'}, grouped under ${report.chordGroups.length} starting ${report.chordGroups.length === 1 ? 'key' : 'keys'}: ${named}. For one key, say: what is bound to ctrl alt space.`) +
    malformedNote(report, language) +
    ` ${userLevelNote(language)}`
  );
}

/** Honest none-found: where we looked, and what we never read. */
export function formatNoKeybindingsFound(
  language: KeyConflictsLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई keybindings नहीं मिलीं। खुली file keybindings.json या keybindings वाली package.json नहीं है, और workspace में .vscode/keybindings.json या keybindings वाली root package.json नहीं मिली। Workspace के बाहर की user-level keybindings नहीं पढ़ी गईं।'
    : 'No keybindings found. The open file is not a keybindings.json or a package.json with keybindings, and the workspace has no .vscode/keybindings.json and no root package.json with keybindings. User-level keybindings outside the workspace were not read.';
}
