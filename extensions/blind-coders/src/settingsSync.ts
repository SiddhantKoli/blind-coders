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
  * Deliberately NEVER exported: any API key. `blindCoders.apiKey` and the
  * Muse API key (SecretStorage) stay on this machine — a settings file
  * is meant to be shareable, keys are not. Import likewise never writes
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

import { validateMacro } from './macros';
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
    macros,
    settings,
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
  const stringKeys: (keyof VoiceSettings)[] = [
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
    (settings as unknown as Record<string, unknown>)[key] = raw[key];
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
  if (raw.silenceTimeoutMs !== undefined) {
    if (
      typeof raw.silenceTimeoutMs !== 'number' ||
      !Number.isFinite(raw.silenceTimeoutMs) ||
      raw.silenceTimeoutMs < 500
    ) {
      return {
        ok: false,
        error:
          'the setting "silenceTimeoutMs" must be a number of at least 500',
      };
    }
    settings.silenceTimeoutMs = raw.silenceTimeoutMs;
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
  for (let i = 0; i < raw.macros.length; i++) {
    const step = validateMacro(raw.macros[i]);
    if (!step.ok) {
      return fail(
        `custom command ${i + 1} in that file is not valid: ${step.error}`,
      );
    }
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
        typeof raw.exportedAt === 'string' ? raw.exportedAt : 'unknown',
      macros: raw.macros as Macro[],
      settings: settings.settings,
    },
  };
}
