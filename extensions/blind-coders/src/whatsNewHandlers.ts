/**
 * What's-new discoverability — VS Code wiring for
 * whatsNewPure.ts.
 *
 * Speaks the grouped tour of new capabilities, one area in
 * full, or today's surprise command. Read-only and
 * offline: the catalogue is curated in the pure layer,
 * nothing is read from disk, and no file is opened. The
 * surprise pick is seeded with the day of the year, so it
 * is stable within a day and rotates daily.
 */

import type { SpeakFn } from './commands';
import {
  formatSurpriseCommand,
  formatWhatsNewArea,
  formatWhatsNewTour,
} from './whatsNewPure';
import type { WhatsNewLanguage } from './whatsNewPure';

/** Day of the year (1-366) in local time, the surprise seed. */
export function dayOfYear(now: Date = new Date()): number {
  const start = new Date(now.getFullYear(), 0, 0);
  return Math.floor((now.getTime() - start.getTime()) / 86_400_000);
}

export async function whatsNewAloud(
  speak: SpeakFn,
  language: WhatsNewLanguage = 'en',
): Promise<void> {
  await speak(formatWhatsNewTour(language));
}

export async function whatsNewForAreaAloud(
  speak: SpeakFn,
  area: string | undefined,
  language: WhatsNewLanguage = 'en',
): Promise<void> {
  await speak(formatWhatsNewArea(area, language));
}

export async function surpriseCommandAloud(
  speak: SpeakFn,
  language: WhatsNewLanguage = 'en',
): Promise<void> {
  await speak(formatSurpriseCommand(dayOfYear(), language));
}
