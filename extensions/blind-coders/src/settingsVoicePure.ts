/**
 * Settings-by-voice helpers — pure TypeScript, no VS Code dependency,
 * unit-testable with plain node (see src/test/settingsVoice.test.ts).
 * settingsVoiceHandlers.ts owns the configuration wiring.
 *
 * Speech rate is words per minute, the unit espeak-ng (`-s`) and
 * macOS `say` (`-r`) both take directly. Windows SAPI takes a
 * -10..10 relative rate instead, mapped from wpm below. The Gradium
 * realtime TTS call in gradium.ts takes no rate parameter we know of,
 * so the rate honestly applies to the on-device voice only — the
 * spoken confirmation says so rather than pretending otherwise.
 */

import { FONT_SIZE_DEFAULT, FONT_SIZE_MAX, FONT_SIZE_MIN } from './displayPure';
import type { Verbosity } from './spoken';

export const SPEECH_RATE_DEFAULT = 150;
export const SPEECH_RATE_MIN = 80;
export const SPEECH_RATE_MAX = 400;
export const SPEECH_RATE_STEP = 25;

/** A usable speech rate from any stored/spoken value, clamped 80–400. */
export function clampSpeechRate(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    return SPEECH_RATE_DEFAULT;
  }
  return Math.max(
    SPEECH_RATE_MIN,
    Math.min(SPEECH_RATE_MAX, Math.round(n)),
  );
}

/** The rate after one faster/slower step, clamped to 80–400 wpm. */
export function nextSpeechRate(
  current: unknown,
  direction: 'faster' | 'slower',
): number {
  const base = clampSpeechRate(current);
  return clampSpeechRate(
    base + (direction === 'faster' ? SPEECH_RATE_STEP : -SPEECH_RATE_STEP),
  );
}

/**
 * Map wpm to SAPI's relative -10..10 rate: 150 wpm is 0 (SAPI's
 * normal), every 25 wpm step is one SAPI step. The extremes clamp —
 * SAPI cannot reach 400 wpm, and the spoken wpm stays the setting
 * the user asked for on the voices that can.
 */
export function sapiRate(wpm: unknown): number {
  const steps = Math.round(
    (clampSpeechRate(wpm) - SPEECH_RATE_DEFAULT) / SPEECH_RATE_STEP,
  );
  return Math.max(-10, Math.min(10, steps));
}

/** A usable absolute font size from any stored/spoken value, 6–72. */
export function clampFontSize(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    return FONT_SIZE_DEFAULT;
  }
  return Math.max(FONT_SIZE_MIN, Math.min(FONT_SIZE_MAX, Math.round(n)));
}

/** Spoken name for a configured language code ("hi" -> "Hindi"). */
export function languageLabel(code: string): string {
  const base = (code || 'auto').trim().toLowerCase().split(/[-_]/)[0];
  switch (base) {
    case 'hi':
      return 'Hindi';
    case 'en':
      return 'English';
    case 'auto':
    case '':
      return 'automatic detection';
    default:
      return base;
  }
}

export interface CurrentSettings {
  verbosity: Verbosity;
  speechRate: number;
  /** Configured source language code, e.g. "hi", "en", "auto". */
  language: string;
  /** Active workbench theme name. */
  theme: string;
  fontSize: number;
  wordWrap: boolean;
  screenReaderMode: boolean;
  earconsEnabled: boolean;
  offlineFallback: boolean;
}

/**
 * "Read my settings" — one short utterance naming every setting the
 * voice commands can change, with its current value, so the user can
 * hear the whole state without opening settings.json. Stays well
 * under one TTS chunk (see spoken.ts).
 */
export function formatCurrentSettings(s: CurrentSettings): string {
  const highContrast = /high contrast/i.test(s.theme);
  return (
    `Your settings. Verbosity ${s.verbosity}. ` +
    `Speech rate ${clampSpeechRate(s.speechRate)} words per minute, on-device voice. ` +
    `Language ${languageLabel(s.language)}. ` +
    `Theme ${s.theme}, high contrast ${highContrast ? 'on' : 'off'}. ` +
    `Text size ${clampFontSize(s.fontSize)}. ` +
    `Word wrap ${s.wordWrap ? 'on' : 'off'}. ` +
    `Screen reader mode ${s.screenReaderMode ? 'on' : 'off'}. ` +
    `Sound cues ${s.earconsEnabled ? 'on' : 'off'}. ` +
    `Offline fallback ${s.offlineFallback ? 'on' : 'off'}.`
  );
}
