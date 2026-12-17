/**
 * Listening-budget summariser voice phrases — pure
 * TypeScript, no VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * daggerPhrase.ts exists). The parser calls this before the
 * ask-codebase catch-all and the AI explain phrases, so
 * "summarise this file in 30 seconds" is the timed static
 * summary, never a codebase question.
 *
 * Exact phrases only. Neighbours keep their intents:
 * "summarize this file" and "explain this file" stay the
 * file description, "project summary" stays the workspace
 * summary, "read file" stays readback, and a bare "continue"
 * stays continue-reading. A generic brief-summary phrase
 * states no budget, so it defaults to 30 seconds and the
 * answer says so. Negations are refused outright as
 * unknown, never read as the command they negate. Hindi
 * and Hinglish asks are answered in Hindi (Devanagari).
 */

import type { Intent } from './parser';

type SummaryIntent = {
  type: 'listenBudgetSummary';
  budgetSeconds: number;
  defaulted?: boolean;
  language: 'hi' | 'en';
};

function summary(
  budgetSeconds: number,
  language: 'hi' | 'en',
  defaulted = false,
): SummaryIntent {
  return defaulted
    ? { type: 'listenBudgetSummary', budgetSeconds, defaulted, language }
    : { type: 'listenBudgetSummary', budgetSeconds, language };
}

const SUMMARY_30_EN = new Set([
  'summarise this file in 30 seconds',
  'summarize this file in 30 seconds',
  'summarise this file in thirty seconds',
  'summarize this file in thirty seconds',
  'summarise this file in half a minute',
  'summarize this file in half a minute',
  'give me a 30 second summary',
  'give me a thirty second summary',
  'give me a 30 second summary of this file',
  '30 second summary of this file',
  'thirty second summary of this file',
  'summarise in 30 seconds',
  'summarize in 30 seconds',
]);

const SUMMARY_60_EN = new Set([
  'summarise this file in 1 minute',
  'summarize this file in 1 minute',
  'summarise this file in one minute',
  'summarize this file in one minute',
  'summarise this file in 60 seconds',
  'summarize this file in 60 seconds',
  'give me a one minute summary',
  'give me a 1 minute summary',
  'give me a one minute summary of this file',
  'give me a 60 second summary',
  'one minute summary of this file',
  '1 minute summary of this file',
  'summarise in one minute',
  'summarize in one minute',
]);

const SUMMARY_GENERIC_EN = new Set([
  'give me a brief summary of this file',
  'brief summary of this file',
  'short summary of this file',
  'give me a short summary of this file',
  'summarise this file briefly',
  'summarize this file briefly',
  'timed summary of this file',
  'listening budget summary of this file',
]);

const SUMMARY_30_HI = new Set([
  '30 second mein summary do',
  '30 second mein is file ki summary do',
  'tees second mein summary do',
  'is file ki 30 second ki summary do',
  '30 second ki summary batao',
  '30 सेकंड में सारांश दो',
  'इस फ़ाइल का 30 सेकंड में सारांश दो',
  'तीस सेकंड में सारांश दो',
  '30 सेकंड का सारांश बताओ',
]);

const SUMMARY_60_HI = new Set([
  'ek minute ki summary batao',
  'ek minute mein summary do',
  '1 minute ki summary batao',
  '60 second mein summary do',
  'is file ki ek minute ki summary batao',
  'एक मिनट का सारांश बताओ',
  'एक मिनट में सारांश दो',
  '60 सेकंड में सारांश दो',
  'इस फ़ाइल का एक मिनट का सारांश बताओ',
]);

const SUMMARY_GENERIC_HI = new Set([
  'chhoti summary do',
  'is file ki chhoti summary do',
  'chhota summary batao',
  'छोटा सारांश दो',
  'इस फ़ाइल का छोटा सारांश दो',
]);

const CONTINUE_EN = new Set([
  'continue the summary',
  'continue summary',
  'continue this summary',
  'next part of the summary',
  'more of the summary',
  'continue the file summary',
]);

const CONTINUE_HI = new Set([
  'summary aage sunao',
  'summary aage batao',
  'summary ka agla hissa sunao',
  'सारांश आगे सुनाओ',
  'सारांश आगे बताओ',
  'सारांश का अगला हिस्सा सुनाओ',
]);

const TIME_FILE_EN = new Set([
  'how long will this file take to hear',
  'how long will this file take to read aloud',
  'how long to hear this file',
  'how long would this file take to hear',
  'how long will reading this file take',
]);

const TIME_SELECTION_EN = new Set([
  'how long will this selection take to hear',
  'how long will the selection take to hear',
  'how long to hear this selection',
  'how long would the selection take to hear',
]);

const TIME_AUTO_EN = new Set([
  'how long will this take to hear',
  'how long would this take to hear',
  'how long to hear this',
  'how long will it take to hear this',
]);

const TIME_FILE_HI = new Set([
  'is file ko sunne mein kitna time lagega',
  'ye file sunne mein kitna samay lagega',
  'is file ko sunne mein kitna samay lagega',
  'इस फ़ाइल को सुनने में कितना समय लगेगा',
  'यह फ़ाइल सुनने में कितना समय लगेगा',
]);

const TIME_SELECTION_HI = new Set([
  'selection sunne mein kitna time lagega',
  'चुने हुए हिस्से को सुनने में कितना समय लगेगा',
]);

const TIME_AUTO_HI = new Set([
  'ise sunne mein kitna time lagega',
  'इसे सुनने में कितना समय लगेगा',
]);

// The how-long alternatives must be here too: TIME_FILE_EN
// advertises "how long will this file take to read aloud"
// and "how long will reading this file take", which the
// narrower gate made dead phrases (audit36). Kept anchored
// to "how long" so plain "read this file aloud" and its
// negation keep their existing path.
const KEYWORD =
  /summary|summarise|summarize|सारांश|sunne mein|सुनने में|take to hear|to hear this|how long.*(?:read aloud|reading)/;

export function parseListenBudgetPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // An explicit AI ask belongs to the AI phrases, not here.
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // Negations first, in all spellings: refused as unknown,
  // never read as the command they negate. Only phrases that
  // name the summary or the listening time are refused here,
  // so negated neighbours keep their existing handling.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\bmat\b/.test(text) ||
    /मत/.test(text)
  ) {
    return { type: 'unknown', raw };
  }
  if (SUMMARY_30_EN.has(text)) {
    return summary(30, 'en');
  }
  if (SUMMARY_60_EN.has(text)) {
    return summary(60, 'en');
  }
  if (SUMMARY_GENERIC_EN.has(text)) {
    return summary(30, 'en', true);
  }
  if (SUMMARY_30_HI.has(text)) {
    return summary(30, 'hi');
  }
  if (SUMMARY_60_HI.has(text)) {
    return summary(60, 'hi');
  }
  if (SUMMARY_GENERIC_HI.has(text)) {
    return summary(30, 'hi', true);
  }
  if (CONTINUE_EN.has(text)) {
    return { type: 'listenBudgetContinue', language: 'en' };
  }
  if (CONTINUE_HI.has(text)) {
    return { type: 'listenBudgetContinue', language: 'hi' };
  }
  if (TIME_FILE_EN.has(text)) {
    return { type: 'listenBudgetTime', scope: 'file', language: 'en' };
  }
  if (TIME_SELECTION_EN.has(text)) {
    return { type: 'listenBudgetTime', scope: 'selection', language: 'en' };
  }
  if (TIME_AUTO_EN.has(text)) {
    return { type: 'listenBudgetTime', scope: 'auto', language: 'en' };
  }
  if (TIME_FILE_HI.has(text)) {
    return { type: 'listenBudgetTime', scope: 'file', language: 'hi' };
  }
  if (TIME_SELECTION_HI.has(text)) {
    return { type: 'listenBudgetTime', scope: 'selection', language: 'hi' };
  }
  if (TIME_AUTO_HI.has(text)) {
    return { type: 'listenBudgetTime', scope: 'auto', language: 'hi' };
  }
  return undefined;
}
