/**
  * Settings + macros sync — pure TypeScript, no VS Code dependency, so it
  * is unit-testable with plain node (see src/test/settingsSync.test.ts).
  *
  * "Export my settings" writes the user's custom voice commands (macros)
  * plus their voice settings to a versioned JSON file; "import my settings"
  * reads that file back, validates it, and applies it. This is a LOCAL
  * file sync: no account, no network, no cloud backend (the cloud path is
  * documented in docs/PLAN.md, not built here).
  *
  * Deliberately NEVER exported: any API key. The Gradium, Gemini,
  * Muse and GitHub secrets (all SecretStorage) stay on this machine —
  * a settings file is meant to be shareable, keys are not. Import likewise never writes
  * a key, even if a hand-edited file claims to carry one: unknown fields
  * are ignored.
  *
  * Validation is strict about shape and forgiving about extras: a file
  * with the wrong schema version, unreadable JSON, a bad macro, or a
  * wrong-typed setting is refused with a plain-language error (spoken by
  * the caller) instead of crashing or half-applying. Unknown extra
  * fields are ignored so a file written by a newer version with one new
  * harmless field still loads — but a newer SCHEMA VERSION is refused,
  * because its meaning may have changed.
  */

import { normalizeMacroPhrase, validateMacro } from './macros';
import type { Macro } from './macros';

/** Current version of the settings-file format. Bump on any breaking change. */
export const SETTINGS_SYNC_SCHEMA_VERSION = 1;

/** The voice settings that travel in a settings file (no secrets). */
export interface VoiceSettings {
  sourceLanguage: string;
  targetLanguage: string;
  autoStopOnSilence: boolean;
  silenceTimeoutMs: number;
  voiceId: string;
  earconsEnabled: boolean;
  offlineFallback: boolean;
  pushToTalkKey: string;
  verbosity: 'brief' | 'normal';
  /** On-device voice speed, words per minute (80-400). */
  speechRate: number;
}

/** Defaults for the exported voice settings (match package.json). */
export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  sourceLanguage: 'auto',
  targetLanguage: 'en',
  autoStopOnSilence: true,
  silenceTimeoutMs: 2500,
  voiceId: '',
  earconsEnabled: true,
  offlineFallback: true,
  pushToTalkKey: 'ctrl+alt+space',
  verbosity: 'normal',
  speechRate: 150,
};

/** The keys a settings file may carry, in a fixed order. */
export const VOICE_SETTING_KEYS: (keyof VoiceSettings)[] = [
  'sourceLanguage',
  'targetLanguage',
  'autoStopOnSilence',
  'silenceTimeoutMs',
  'voiceId',
  'earconsEnabled',
  'offlineFallback',
  'pushToTalkKey',
  'verbosity',
  'speechRate',
];

/** One exported settings file: versioned, dated, macros + settings. */
export interface SettingsExport {
  schemaVersion: number;
  app: 'blind-coders';
  exportedAt: string;
  macros: Macro[];
  settings: VoiceSettings;
}

export type ParseResult =
  | { ok: true; data: SettingsExport }
  | { ok: false; error: string };

function fail(error: string): ParseResult {
  return { ok: false, error };
}

/** Bounds for imported settings, so a hand-edited file cannot wedge voice. */
export const MAX_SILENCE_TIMEOUT_MS = 30000;
export const MAX_SETTING_TEXT_LENGTH = 200;
/** Cap on macros in one file, so import cannot bloat settings.json. */
export const MAX_IMPORTED_MACROS = 200;

/**
 * Strip a macro to exactly { phrase, actions: [{ command, args? }] }.
 * Extra fields a hand-edited settings file (or a settings.json macro)
 * carries — an apiKey field, say, including one nested inside an
 * action's args — must never travel into an export or be persisted
 * on import.
 */
/**
 * Field names that must never travel in a settings file, at any
 * nesting depth inside a macro action's args.
 */
const SECRET_FIELD_NAME =
  /api[-_]?key|access[-_]?token|auth|credential|password|secret|token/i;

/** Deep-copy args, dropping secret-named fields at every depth. */
function sanitizeMacroArgs(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sanitizeMacroArgs);
  }
  if (typeof value === 'object' && value !== null) {
    const clean: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (!SECRET_FIELD_NAME.test(key)) {
        clean[key] = sanitizeMacroArgs(entry);
      }
    }
    return clean;
  }
  return value;
}

export function sanitizeMacro(macro: Macro): Macro {
  return {
    phrase: macro.phrase,
    actions: macro.actions.map((action) =>
      action.args === undefined
        ? { command: action.command }
        : {
            command: action.command,
            args:
              typeof action.args === 'string'
                ? action.args
                : (sanitizeMacroArgs(action.args) as Record<
                    string,
                    unknown
                  >),
          },
    ),
  };
}

/** Strip voice settings to exactly the keys that may travel. */
export function sanitizeVoiceSettings(settings: VoiceSettings): VoiceSettings {
  const clean = { ...DEFAULT_VOICE_SETTINGS };
  for (const key of VOICE_SETTING_KEYS) {
    (clean as unknown as Record<string, unknown>)[key] = settings[key];
  }
  return clean;
}

/** Build the file contents for export (pretty JSON, stable key order). */
export function buildSettingsExport(
  macros: Macro[],
  settings: VoiceSettings,
  exportedAt: string = new Date().toISOString(),
): string {
  const data: SettingsExport = {
    schemaVersion: SETTINGS_SYNC_SCHEMA_VERSION,
    app: 'blind-coders',
    exportedAt,
    macros: macros.map(sanitizeMacro),
    settings: sanitizeVoiceSettings(settings),
  };
  return `${JSON.stringify(data, null, 2)}\n`;
}

/**
  * Validate the `settings` object of a settings file. Unknown fields are
  * ignored; a present field with the wrong type is an error naming the
  * setting, so the user hears exactly what to fix. Missing fields fall
  * back to the defaults.
  */
export function validateVoiceSettings(
  value: unknown,
): { ok: true; settings: VoiceSettings } | { ok: false; error: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'the settings in this file are not an object' };
  }
  const raw = value as Record<string, unknown>;
  const settings: VoiceSettings = { ...DEFAULT_VOICE_SETTINGS };
  const stringKeys: ('sourceLanguage' | 'targetLanguage' | 'voiceId' | 'pushToTalkKey')[] = [
    'sourceLanguage',
    'targetLanguage',
    'voiceId',
    'pushToTalkKey',
  ];
  for (const key of stringKeys) {
    if (raw[key] === undefined) {
      continue;
    }
    if (typeof raw[key] !== 'string') {
      return { ok: false, error: `the setting "${key}" must be text` };
    }
    const text = (raw[key] as string).trim();
    if (text.length > MAX_SETTING_TEXT_LENGTH) {
      return { ok: false, error: `the setting "${key}" is too long` };
    }
    (settings as unknown as Record<string, unknown>)[key] =
      text || (DEFAULT_VOICE_SETTINGS[key] as string);
  }
  const booleanKeys: (keyof VoiceSettings)[] = [
    'autoStopOnSilence',
    'earconsEnabled',
    'offlineFallback',
  ];
  for (const key of booleanKeys) {
    if (raw[key] === undefined) {
      continue;
    }
    if (typeof raw[key] !== 'boolean') {
      return { ok: false, error: `the setting "${key}" must be on or off` };
    }
    (settings as unknown as Record<string, unknown>)[key] = raw[key];
  }
  if (raw.verbosity !== undefined) {
    if (raw.verbosity !== 'brief' && raw.verbosity !== 'normal') {
      return {
        ok: false,
        error: 'the setting "verbosity" must be "brief" or "normal"',
      };
    }
    settings.verbosity = raw.verbosity;
  }
  if (raw.speechRate !== undefined) {
    if (
      typeof raw.speechRate !== 'number' ||
      !Number.isFinite(raw.speechRate) ||
      raw.speechRate < 80 ||
      raw.speechRate > 400
    ) {
      return {
        ok: false,
        error: 'the setting "speechRate" must be a number between 80 and 400',
      };
    }
    settings.speechRate = Math.round(raw.speechRate);
  }
  if (raw.silenceTimeoutMs !== undefined) {
    if (
      typeof raw.silenceTimeoutMs !== 'number' ||
      !Number.isFinite(raw.silenceTimeoutMs) ||
      raw.silenceTimeoutMs < 500 ||
      raw.silenceTimeoutMs > MAX_SILENCE_TIMEOUT_MS
    ) {
      return {
        ok: false,
        error:
          `the setting "silenceTimeoutMs" must be a number between 500 and ${MAX_SILENCE_TIMEOUT_MS}`,
      };
    }
    settings.silenceTimeoutMs = Math.round(raw.silenceTimeoutMs);
  }
  return { ok: true, settings };
}

/**
  * Parse and validate a settings file's text. Returns a spoken-ready
  * error on anything wrong — never throws, so the caller can just speak
  * the error and carry on.
  */
export function parseSettingsExport(text: string): ParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail(
      'that file is not a Blind Coders settings file — I could not read it',
    );
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return fail('that file is not a Blind Coders settings file');
  }
  const raw = parsed as Record<string, unknown>;
  if (raw.schemaVersion === undefined) {
    return fail(
      'that file has no version number, so I cannot tell if it is a settings file',
    );
  }
  if (raw.schemaVersion !== SETTINGS_SYNC_SCHEMA_VERSION) {
    return fail(
      `that settings file is version ${String(raw.schemaVersion)}, but this version of Blind Coders reads version ${SETTINGS_SYNC_SCHEMA_VERSION}`,
    );
  }
  if (raw.app !== undefined && raw.app !== 'blind-coders') {
    return fail('that settings file is for a different app');
  }
  if (!Array.isArray(raw.macros)) {
    return fail('that settings file has no list of custom commands');
  }
  if (raw.macros.length > MAX_IMPORTED_MACROS) {
    return fail(
      `that settings file has more than ${MAX_IMPORTED_MACROS} custom commands`,
    );
  }
  const seenPhrases = new Set<string>();
  for (let i = 0; i < raw.macros.length; i++) {
    const step = validateMacro(raw.macros[i]);
    if (!step.ok) {
      return fail(
        `custom command ${i + 1} in that file is not valid: ${step.error}`,
      );
    }
    const phrase = normalizeMacroPhrase((raw.macros[i] as Macro).phrase);
    if (seenPhrases.has(phrase)) {
      return fail(
        `custom command ${i + 1} in that file repeats the phrase "${phrase}"`,
      );
    }
    seenPhrases.add(phrase);
  }
  if (raw.settings === undefined) {
    return fail('that settings file has no voice settings');
  }
  const settings = validateVoiceSettings(raw.settings);
  if (!settings.ok) {
    return fail(settings.error);
  }
  return {
    ok: true,
    data: {
      schemaVersion: SETTINGS_SYNC_SCHEMA_VERSION,
      app: 'blind-coders',
      exportedAt:
        typeof raw.exportedAt === 'string' &&
        raw.exportedAt.length <= MAX_SETTING_TEXT_LENGTH
          ? raw.exportedAt
          : 'unknown',
      macros: (raw.macros as Macro[]).map(sanitizeMacro),
      settings: settings.settings,
    },
  };
}
