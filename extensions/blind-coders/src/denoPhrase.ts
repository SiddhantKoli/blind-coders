/**
 * Deno config reader voice phrases — pure TypeScript, no VS
 * Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason vagrantPhrase.ts
 * exists). The parser calls this beside the vagrant phrases,
 * before the ask-codebase catch-all, the Hindi tables and the
 * AI explain phrases.
 *
 * Every phrase names deno (or the import map), so neighbours
 * keep their intents: "list tasks" stays the tasks voice,
 * "list scripts" stays the package.json reader, "list
 * imports" stays the import voice, "explain this file" stays
 * the file summary, "what keys are here" stays JSON/YAML
 * navigation, and "explain this deno config with ai" is left
 * for the AI phrases. Exact phrases only; negations are
 * refused outright. Asked in Hindi or Hinglish, the answer is
 * spoken back in Hindi.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this deno config',
  'explain the deno config',
  'explain deno config',
  'explain this deno',
  'explain the deno',
  'explain deno',
  'describe this deno config',
  'describe the deno config',
  'read this deno config',
  'read the deno config',
  'what is in this deno config',
  'what does this deno config do',
  'what is this deno config',
  'what does this deno project use',
]);

const TASKS_EN = new Set([
  'list deno tasks',
  'show deno tasks',
  'read deno tasks',
  'list the deno tasks',
  'what deno tasks are there',
  'what tasks does this deno project have',
  'what tasks does deno define',
  'deno tasks',
]);

const IMPORTS_EN = new Set([
  'what imports does this deno project map',
  'what imports does this deno config map',
  'what imports does deno map',
  'list deno imports',
  'show deno imports',
  'read deno imports',
  'list the deno imports',
  'deno imports',
  'explain this import map',
  'explain the import map',
  'what does this import map map',
  'what imports does this import map define',
  'list import map entries',
  'show import map entries',
]);

const EXPLAIN_HI = new Set([
  'deno config samjhao',
  'deno samjhao',
  'yeh deno config samjhao',
  'ye deno config samjhao',
  'is deno config ko samjhao',
  'deno config batao',
  'deno batao',
  'deno config samjha do',
  'यह deno समझाओ',
  'यह deno config समझाओ',
  'deno config समझाओ',
  'deno समझाओ',
  'डेनो कॉन्फ़िग समझाओ',
  'यह डेनो समझाओ',
]);

const TASKS_HI = new Set([
  'deno tasks batao',
  'deno ke tasks batao',
  'is deno ke tasks batao',
  'deno tasks dikhao',
  'deno mein kaun se tasks hain',
  'deno के tasks बताओ',
  'डेनो के tasks बताओ',
]);

const IMPORTS_HI = new Set([
  'deno imports batao',
  'deno ke imports batao',
  'is deno ke imports batao',
  'deno imports dikhao',
  'import map batao',
  'import map samjhao',
  'deno के imports बताओ',
  'डेनो के imports बताओ',
]);

/** Deno (or the import map) is named at all. */
const KEYWORD = /\bdeno\b|\bimport map\b|डेनो/;

export function parseDenoPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as
  // unknown, never read as the command they negate. Only
  // refuse when the negation is aimed at this reader; a
  // negated neighbour falls through untouched.
  if (
    (/^(?:do not|don't|dont|never)\b/.test(text) && KEYWORD.test(text)) ||
    /\bdeno(?: config| ke| ko)? (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\bdeno (?:tasks|imports) (?:mat|nahi|nahin) (?:batao|dikhao)\b/.test(
      text,
    ) ||
    /\bimport map (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(text) ||
    (KEYWORD.test(text) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainDenoConfig', language: 'en' };
  }
  if (TASKS_EN.has(text)) {
    return { type: 'listDenoTasks', language: 'en' };
  }
  if (IMPORTS_EN.has(text)) {
    return { type: 'denoImports', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainDenoConfig', language: 'hi' };
  }
  if (TASKS_HI.has(text)) {
    return { type: 'listDenoTasks', language: 'hi' };
  }
  if (IMPORTS_HI.has(text)) {
    return { type: 'denoImports', language: 'hi' };
  }
  return undefined;
}
