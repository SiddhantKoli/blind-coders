/**
 * ASR intent repair — VS Code wiring for intentRepairPure.ts.
 *
 * Speech only, by design: these handlers speak what the user
 * probably meant, ask a clarification question when two
 * commands are close, or honestly say the transcript could
 * not be repaired. They never execute the repaired command,
 * never type into a terminal, and never edit a file — the
 * user always says the real command themselves. Destructive
 * candidates are warned about in the spoken answer itself
 * (see formatRepairAnswer).
 */

import type { SpeakFn } from './commands';
import {
  formatKnownMishearings,
  formatRepairAnswer,
  formatRepairExplanation,
} from './intentRepairPure';
import type { IntentRepairLanguage } from './intentRepairPure';

export async function repairMisheardCommand(
  speak: SpeakFn,
  garbled: string = '',
  language: IntentRepairLanguage = 'en',
): Promise<void> {
  const transcript = garbled.trim();
  if (!transcript) {
    await speak(
      language === 'hi'
        ? 'बिगड़ा हुआ command भी बोलिए: "ye command theek karo" ' +
            'के बाद वह कहिए जो recognition ने सुना, जैसे ' +
            '"ye command theek karo reed this fail"। मैं बताऊँगा ' +
            'आपका मतलब क्या था, पर कुछ चलाऊँगा नहीं।'
        : 'Say the garbled command after it: "repair this ' +
            'command" followed by what recognition heard, for ' +
            'example "repair this command reed this fail". I ' +
            'will tell you what you probably meant, but I will ' +
            'not run anything.',
    );
    return;
  }
  await speak(formatRepairAnswer(transcript, language));
}

export async function listKnownMishearings(
  speak: SpeakFn,
  language: IntentRepairLanguage = 'en',
): Promise<void> {
  await speak(formatKnownMishearings(language));
}

export async function explainCommandRepair(
  speak: SpeakFn,
  language: IntentRepairLanguage = 'en',
): Promise<void> {
  await speak(formatRepairExplanation(language));
}
