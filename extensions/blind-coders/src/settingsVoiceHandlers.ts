/**
 * Settings by voice (loop 6, FEATURE L) — verbosity, speech rate,
 * theme, absolute font size, Hindi/English language, and reading the
 * current settings back, all without opening settings.json.
 *
 * Every change writes at Global scope (these belong to the person,
 * not the workspace — same rule as display.ts) and confirms aloud
 * with the new value, including when the value was already set or a
 * spoken number had to be clamped, so the user always hears the
 * state they are actually in.
 *
 * Honest limit: speech rate drives the on-device voice (espeak-ng,
 * SAPI, `say` — see offlineVoice.ts). The Gradium realtime TTS call
 * takes no rate parameter we know of, so its speed does not change;
 * the confirmation says "on-device voice" instead of implying more.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import * as display from './display';
import { FONT_SIZE_DEFAULT } from './displayPure';
import {
  clampFontSize,
  clampSpeechRate,
  formatCurrentSettings,
  nextSpeechRate,
  SPEECH_RATE_DEFAULT,
  SPEECH_RATE_MAX,
  SPEECH_RATE_MIN,
} from './settingsVoicePure';
import { resolveVerbosity } from './spoken';
import type { Verbosity } from './spoken';

function blindCodersConfig(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration('blindCoders');
}

/** "be brief" / "verbosity normal" — routine confirmations only. */
export async function setVerbosity(
  verbosity: Verbosity,
  speak: SpeakFn,
): Promise<void> {
  const current = resolveVerbosity(blindCodersConfig().get('verbosity'));
  await blindCodersConfig().update(
    'verbosity',
    verbosity,
    vscode.ConfigurationTarget.Global,
  );
  if (current === verbosity) {
    await speak(`Verbosity is already ${verbosity}.`);
    return;
  }
  await speak(
    verbosity === 'brief'
      ? 'Verbosity brief. Routine confirmations will be shorter.'
      : 'Verbosity normal. Confirmations will include the hints again.',
  );
}

/** Current configured speech rate in wpm, clamped to a usable value. */
export function currentSpeechRate(): number {
  return clampSpeechRate(
    blindCodersConfig().get<number>('speechRate', SPEECH_RATE_DEFAULT),
  );
}

async function applySpeechRate(
  requested: number,
  speak: SpeakFn,
): Promise<void> {
  const rate = clampSpeechRate(requested);
  const current = currentSpeechRate();
  await blindCodersConfig().update(
    'speechRate',
    rate,
    vscode.ConfigurationTarget.Global,
  );
  if (rate !== requested) {
    await speak(
      `Speech rate is ${rate} words per minute, the ${
        requested > rate ? 'fastest' : 'slowest'
      } I can set, for the on-device voice.`,
    );
    return;
  }
  if (rate === current) {
    await speak(
      `Speech rate is already ${rate} words per minute for the on-device voice.`,
    );
    return;
  }
  await speak(
    `Speech rate is now ${rate} words per minute for the on-device voice.`,
  );
}

/** "speak faster" / "speak slower" — one 25 wpm step. */
export async function adjustSpeechRate(
  direction: 'faster' | 'slower',
  speak: SpeakFn,
): Promise<void> {
  const current = currentSpeechRate();
  const next = nextSpeechRate(current, direction);
  if (next === current) {
    await speak(
      `Speech rate is already at the ${
        direction === 'faster' ? 'maximum' : 'minimum'
      }, ${current} words per minute.`,
    );
    return;
  }
  await applySpeechRate(next, speak);
}

/** "set speech rate to 200" — absolute wpm, clamped 80–400. */
export async function setSpeechRate(
  rate: number,
  speak: SpeakFn,
): Promise<void> {
  await applySpeechRate(rate, speak);
}

export { SPEECH_RATE_MAX, SPEECH_RATE_MIN };

/** "dark theme" / "light theme" / "high contrast theme". */
export async function setTheme(
  theme: 'dark' | 'light' | 'highContrast',
  speak: SpeakFn,
): Promise<void> {
  if (theme === 'highContrast') {
    await display.setHighContrast(true, speak);
    return;
  }
  await display.setTheme(theme, speak);
}

/** "set font size to 18" — absolute size, clamped 6–72. */
export async function setFontSize(
  size: number,
  speak: SpeakFn,
): Promise<void> {
  await display.setFontSize(size, speak);
}

/**
 * "set language to Hindi/English" — the language the user speaks
 * (`blindCoders.sourceLanguage`), which also picks the on-device
 * readback voice. The Hindi confirmation is spoken in Hindi: by the
 * time it is spoken the setting has flipped, so the offline voice
 * resolves to Hindi for it.
 */
export async function setLanguage(
  language: 'hi' | 'en',
  speak: SpeakFn,
): Promise<void> {
  const current = (
    blindCodersConfig().get<string>('sourceLanguage', 'auto') ?? 'auto'
  )
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0];
  await blindCodersConfig().update(
    'sourceLanguage',
    language,
    vscode.ConfigurationTarget.Global,
  );
  if (language === 'hi') {
    await speak(
      current === 'hi'
        ? 'भाषा पहले से हिंदी है।'
        : 'भाषा हिंदी कर दी है। अब हिंदी में बोलिए।',
    );
    return;
  }
  await speak(
    current === 'en'
      ? 'Language is already English.'
      : 'Language is now English. Speak English commands.',
  );
}

/** "read my settings" — every voice-changeable setting, spoken. */
export async function readSettings(speak: SpeakFn): Promise<void> {
  const cfg = blindCodersConfig();
  const editor = vscode.workspace.getConfiguration('editor');
  await speak(
    formatCurrentSettings({
      verbosity: resolveVerbosity(cfg.get('verbosity')),
      speechRate: currentSpeechRate(),
      language: cfg.get<string>('sourceLanguage', 'auto'),
      theme: vscode.workspace
        .getConfiguration('workbench')
        .get<string>('colorTheme', display.DEFAULT_THEME),
      fontSize: clampFontSize(
        editor.get<number>('fontSize', FONT_SIZE_DEFAULT),
      ),
      wordWrap: editor.get<string>('wordWrap', 'off') === 'on',
      screenReaderMode:
        editor.get<string>('accessibilitySupport', 'auto') === 'on',
      earconsEnabled: cfg.get<boolean>('earconsEnabled', true),
      offlineFallback: cfg.get<boolean>('offlineFallback', true),
    }),
  );
}
