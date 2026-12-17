/**
  * Settings-sync unit tests — plain node:test, no VS Code host, no API
  * key, no mic. Run with: npm run test:unit   (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_VOICE_SETTINGS,
  SETTINGS_SYNC_SCHEMA_VERSION,
  buildSettingsExport,
  parseSettingsExport,
  validateVoiceSettings,
} from '../settingsSync';
import type { SettingsExport, VoiceSettings } from '../settingsSync';
import type { Macro } from '../macros';

const SHIP_IT: Macro = {
  phrase: 'ship it',
  actions: [
    { command: 'blindCoders.gitCommit', args: { message: 'tidy up' } },
    { command: 'blindCoders.gitPush' },
  ],
};

const SETTINGS: VoiceSettings = {
  ...DEFAULT_VOICE_SETTINGS,
  sourceLanguage: 'hi',
  targetLanguage: 'en',
  voiceId: 'voice-123',
  silenceTimeoutMs: 3000,
  speechRate: 200,
};

function validFile(overrides: Record<string, unknown> = {}): string {
  const data: Record<string, unknown> = {
    schemaVersion: SETTINGS_SYNC_SCHEMA_VERSION,
    app: 'blind-coders',
    exportedAt: '2026-12-11T09:00:00.000Z',
    macros: [SHIP_IT],
    settings: { ...SETTINGS },
    ...overrides,
  };
  return JSON.stringify(data);
}

test('export round-trips: build then parse returns the same macros and settings', () => {
  const text = buildSettingsExport([SHIP_IT], SETTINGS, '2026-12-11T09:00:00.000Z');
  const parsed = parseSettingsExport(text);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) {
    return;
  }
  assert.equal(parsed.data.schemaVersion, SETTINGS_SYNC_SCHEMA_VERSION);
  assert.equal(parsed.data.app, 'blind-coders');
  assert.deepEqual(parsed.data.macros, [SHIP_IT]);
  assert.deepEqual(parsed.data.settings, SETTINGS);
});

test('export never carries an API key field', () => {
  const text = buildSettingsExport([SHIP_IT], SETTINGS);
  assert.doesNotMatch(text, /apiKey/i);
  assert.doesNotMatch(text, /secret/i);
  const parsed = JSON.parse(text) as SettingsExport;
  assert.deepEqual(Object.keys(parsed.settings).sort(), [
    'autoStopOnSilence',
    'earconsEnabled',
    'offlineFallback',
    'pushToTalkKey',
    'silenceTimeoutMs',
    'sourceLanguage',
    'speechRate',
    'targetLanguage',
    'verbosity',
    'voiceId',
  ]);
});

test('import refuses text that is not JSON, and JSON that is not a settings file', () => {
  for (const bad of ['not json at all', '{', '', '[]', '"hello"', '42']) {
    const parsed = parseSettingsExport(bad);
    assert.equal(parsed.ok, false, bad);
    if (!parsed.ok) {
      assert.match(parsed.error, /not a Blind Coders settings file|could not read/i);
    }
  }
});

test('import refuses a file with no version, and a newer version', () => {
  const noVersion = parseSettingsExport(
    JSON.stringify({ app: 'blind-coders', macros: [], settings: {} }),
  );
  assert.equal(noVersion.ok, false);
  if (!noVersion.ok) {
    assert.match(noVersion.error, /no version number/);
  }

  const newer = parseSettingsExport(
    validFile({ schemaVersion: SETTINGS_SYNC_SCHEMA_VERSION + 1 }),
  );
  assert.equal(newer.ok, false);
  if (!newer.ok) {
    assert.match(newer.error, /version 2/);
  }
});

test('import refuses a file for a different app, with no macros, or no settings', () => {
  assert.equal(parseSettingsExport(validFile({ app: 'other-app' })).ok, false);
  assert.equal(parseSettingsExport(validFile({ macros: 'nope' })).ok, false);
  const noSettings = parseSettingsExport(
    JSON.stringify({
      schemaVersion: SETTINGS_SYNC_SCHEMA_VERSION,
      app: 'blind-coders',
      macros: [],
    }),
  );
  assert.equal(noSettings.ok, false);
  if (!noSettings.ok) {
    assert.match(noSettings.error, /no voice settings/);
  }
});

test('import refuses a bad macro inside the file, naming which one', () => {
  const parsed = parseSettingsExport(
    validFile({
      macros: [
        SHIP_IT,
        {
          phrase: 'do evil',
          actions: [{ command: 'workbench.action.terminal.kill' }],
        },
      ],
    }),
  );
  assert.equal(parsed.ok, false);
  if (!parsed.ok) {
    assert.match(parsed.error, /custom command 2/);
  }
});

test('import refuses a wrong-typed setting, naming the setting', () => {
  const badTimeout = parseSettingsExport(
    validFile({ settings: { ...SETTINGS, silenceTimeoutMs: 'soon' } }),
  );
  assert.equal(badTimeout.ok, false);
  if (!badTimeout.ok) {
    assert.match(badTimeout.error, /silenceTimeoutMs/);
  }

  const badFlag = parseSettingsExport(
    validFile({ settings: { ...SETTINGS, earconsEnabled: 'yes' } }),
  );
  assert.equal(badFlag.ok, false);
  if (!badFlag.ok) {
    assert.match(badFlag.error, /earconsEnabled/);
  }

  const tooShort = parseSettingsExport(
    validFile({ settings: { ...SETTINGS, silenceTimeoutMs: 100 } }),
  );
  assert.equal(tooShort.ok, false);
  if (!tooShort.ok) {
    assert.match(tooShort.error, /silenceTimeoutMs/);
  }
});

test('import ignores unknown extra fields and fills missing settings with defaults', () => {
  const parsed = parseSettingsExport(
    validFile({
      apiKey: 'sk-should-never-be-here',
      settings: { sourceLanguage: 'hi', someFutureField: true },
    }),
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) {
    return;
  }
  assert.equal(parsed.data.settings.sourceLanguage, 'hi');
  assert.equal(
    parsed.data.settings.targetLanguage,
    DEFAULT_VOICE_SETTINGS.targetLanguage,
  );
  assert.doesNotMatch(JSON.stringify(parsed.data), /sk-should-never-be-here/);
});

test('validateVoiceSettings accepts a full object and defaults a partial one', () => {
  const full = validateVoiceSettings({ ...SETTINGS });
  assert.equal(full.ok, true);
  if (full.ok) {
    assert.deepEqual(full.settings, SETTINGS);
  }
  const partial = validateVoiceSettings({ voiceId: 'v1' });
  assert.equal(partial.ok, true);
  if (partial.ok) {
    assert.equal(partial.settings.voiceId, 'v1');
    assert.equal(
      partial.settings.sourceLanguage,
      DEFAULT_VOICE_SETTINGS.sourceLanguage,
    );
  }
  assert.equal(validateVoiceSettings('nope').ok, false);
  assert.equal(validateVoiceSettings([]).ok, false);
});

test('export strips smuggled extra fields from macros and settings', () => {
  const dirtyMacro = {
    ...SHIP_IT,
    apiKey: 'sk-smuggled',
    actions: SHIP_IT.actions.map((a) => ({ ...a, token: 'sk-smuggled' })),
  } as unknown as Macro;
  const dirtySettings = {
    ...SETTINGS,
    apiKey: 'sk-smuggled',
  } as unknown as VoiceSettings;
  const text = buildSettingsExport([dirtyMacro], dirtySettings);
  assert.doesNotMatch(text, /sk-smuggled/);
  assert.doesNotMatch(text, /apiKey|token/);
});

test('import strips extra macro fields instead of persisting them', () => {
  const parsed = parseSettingsExport(
    validFile({
      macros: [{ ...SHIP_IT, apiKey: 'sk-smuggled' }],
    }),
  );
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.doesNotMatch(JSON.stringify(parsed.data), /sk-smuggled/);
    assert.deepEqual(parsed.data.macros, [SHIP_IT]);
  }
});

test('import refuses duplicate phrases, huge timeouts and over-long text', () => {
  const dup = parseSettingsExport(validFile({ macros: [SHIP_IT, SHIP_IT] }));
  assert.equal(dup.ok, false);
  if (!dup.ok) {
    assert.match(dup.error, /repeats the phrase/);
  }
  const huge = parseSettingsExport(
    validFile({ settings: { ...SETTINGS, silenceTimeoutMs: 10 ** 12 } }),
  );
  assert.equal(huge.ok, false);
  const longText = parseSettingsExport(
    validFile({ settings: { ...SETTINGS, voiceId: 'v'.repeat(201) } }),
  );
  assert.equal(longText.ok, false);
  const blank = parseSettingsExport(
    validFile({ settings: { ...SETTINGS, sourceLanguage: '  ' } }),
  );
  assert.equal(blank.ok, true);
  if (blank.ok) {
    assert.equal(
      blank.data.settings.sourceLanguage,
      DEFAULT_VOICE_SETTINGS.sourceLanguage,
    );
  }
});


test('verbosity travels in a settings file and bad values are refused', () => {
  const brief = validateVoiceSettings({ verbosity: 'brief' });
  assert.equal(brief.ok, true);
  if (brief.ok) {
    assert.equal(brief.settings.verbosity, 'brief');
  }
  const bad = validateVoiceSettings({ verbosity: 'silent' });
  assert.equal(bad.ok, false);
  if (!bad.ok) {
    assert.match(bad.error, /verbosity/);
  }
  // A file from before verbosity existed still imports, as normal.
  const old = validateVoiceSettings({});
  assert.equal(old.ok, true);
  if (old.ok) {
    assert.equal(old.settings.verbosity, 'normal');
  }
});

test('export and import strip secret fields nested inside macro args', () => {
  const dirty = {
    phrase: 'ship it',
    actions: [
      {
        command: 'blindCoders.gitCommit',
        args: {
          message: 'ship',
          apiKey: 'sk-nested-smuggled',
          nested: { githubToken: 'ghp-nested-smuggled', keep: 'yes' },
          list: [{ password: 'hunter2-smuggled' }],
        },
      },
    ],
  } as unknown as Macro;
  const text = buildSettingsExport([dirty], SETTINGS);
  assert.doesNotMatch(text, /smuggled/);
  assert.doesNotMatch(text, /apiKey|githubToken|password/);
  assert.match(text, /"keep": "yes"/);
  // Import is stricter still: a macro step may carry only its one
  // declared argument, so a file with smuggled args fields is
  // refused whole rather than persisted.
  const parsed = parseSettingsExport(validFile({ macros: [dirty] }));
  assert.equal(parsed.ok, false);
});

test('speechRate travels in the file and is range-checked on import', () => {
  const ok = validateVoiceSettings({ speechRate: 225 });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.settings.speechRate, 225);
  }
  for (const bad of [10, 9999, 'fast', Number.NaN]) {
    const result = validateVoiceSettings({ speechRate: bad });
    assert.equal(result.ok, false, String(bad));
    if (!result.ok) {
      assert.match(result.error, /speechRate/);
    }
  }
  // An older file without speechRate imports at the default.
  const older = validateVoiceSettings({});
  assert.equal(older.ok, true);
  if (older.ok) {
    assert.equal(older.settings.speechRate, DEFAULT_VOICE_SETTINGS.speechRate);
  }
});
