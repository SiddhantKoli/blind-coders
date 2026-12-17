/**
 * ASR intent-repair voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * daggerPhrase.ts exists). The parser calls this before the
 * ask-codebase catch-all and the AI explain/fix phrases, so
 * "repair this command reed this fail" is the repair engine,
 * never a codebase question or an AI code fix.
 *
 * Three asks: repair a misheard command (prefix plus the
 * garbled transcript as the argument), list the common
 * mishearings repair knows, and explain how repair works.
 * Every phrase names repair, a mishearing, or the Hinglish /
 * Devanagari "theek karo" form with the word command, so
 * neighbours keep their intents: "repair this code" and
 * "suggest a fix" stay with the AI fix phrases, "explain
 * this file" stays the file explainer, and "what can you
 * do" stays help. Negations are refused outright as unknown,
 * never read as the command they negate. Hindi and Hinglish
 * asks are answered in Hindi (Devanagari).
 *
 * Repair itself never executes anything — see
 * intentRepairPure.ts. These phrases only route to speech.
 */

import type { Intent } from './parser';

const MISHEARINGS_EN = new Set([
  'list common mishearings',
  'list mishearings',
  'common mishearings',
  'what mishearings do you know',
  'what command mishearings do you know',
  'which mishearings do you know',
]);

const MISHEARINGS_HI = new Set([
  'mishearings batao',
  'common mishearings batao',
  'गलत सुनाइयाँ बताओ',
  'कौन सी गलत सुनाइयाँ जानते हो',
]);

const EXPLAIN_EN = new Set([
  'explain command repair',
  'how does command repair work',
  'explain how command repair works',
  'what is command repair',
]);

const EXPLAIN_HI = new Set([
  'command repair samjhao',
  'command repair kaise kaam karta hai',
  'command repair समझाओ',
  'command repair कैसे काम करता है',
]);

/** Prefixes whose remainder is the garbled transcript. */
const REPAIR_PREFIXES_EN = [
  'repair this command ',
  'repair the command ',
  'repair command ',
  'repair this misheard command ',
  'repair the misheard command ',
  'repair misheard command ',
];

const REPAIR_PREFIXES_HI = [
  'command repair karo ',
  'ye command theek karo ',
  'yeh command theek karo ',
  'is command ko theek karo ',
  'command theek karo ',
  'यह command ठीक करो ',
  'ये command ठीक करो ',
  'इस command को ठीक करो ',
  'command ठीक करो ',
  'कमांड ठीक करो ',
];

/** Bare repair asks with no garbled transcript yet. */
const REPAIR_BARE_EN = new Set([
  'repair this command',
  'repair command',
  'repair this misheard command',
]);

const REPAIR_BARE_HI = new Set([
  'command repair karo',
  'ye command theek karo',
  'command theek karo',
  'यह command ठीक करो',
  'command ठीक करो',
]);

// सुनाइयाँ must be here too: MISHEARINGS_HI advertises the
// Devanagari asks, which the narrower gate made dead
// phrases (audit36 cross-feature check).
const KEYWORD = /repair|mishearing|theek karo|ठीक करो|सुनाइयाँ/;

export function parseIntentRepairPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Prefix-plus-argument first: the remainder is the garbled
  // transcript, which may itself contain words like "mat"
  // from the original command — repairing a negated command
  // is still just speech, never execution.
  for (const prefix of REPAIR_PREFIXES_EN) {
    if (text.startsWith(prefix)) {
      const garbled = text.slice(prefix.length).trim();
      if (garbled) {
        return { type: 'intentRepair', garbled, language: 'en' };
      }
    }
  }
  for (const prefix of REPAIR_PREFIXES_HI) {
    if (text.startsWith(prefix)) {
      const garbled = text.slice(prefix.length).trim();
      if (garbled) {
        return { type: 'intentRepair', garbled, language: 'hi' };
      }
    }
  }
  // Negations of the repair ask itself, in all spellings:
  // refused as unknown, never read as the command they
  // negate ("do not repair this command", "command repair
  // mat karo", "command ठीक मत करो").
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\bmat\b/.test(text) ||
    /मत/.test(text)
  ) {
    return { type: 'unknown', raw };
  }
  if (REPAIR_BARE_EN.has(text)) {
    return { type: 'intentRepair', garbled: '', language: 'en' };
  }
  if (REPAIR_BARE_HI.has(text)) {
    return { type: 'intentRepair', garbled: '', language: 'hi' };
  }
  if (MISHEARINGS_EN.has(text)) {
    return { type: 'intentRepairMishearings', language: 'en' };
  }
  if (MISHEARINGS_HI.has(text)) {
    return { type: 'intentRepairMishearings', language: 'hi' };
  }
  if (EXPLAIN_EN.has(text)) {
    return { type: 'intentRepairExplain', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'intentRepairExplain', language: 'hi' };
  }
  // Anything else naming repair ("repair this code", "repair
  // this code with ai") belongs to its existing neighbours.
  return undefined;
}
