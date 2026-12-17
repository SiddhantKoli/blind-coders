/**
 * dbt project reader voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason ansiblePhrase.ts
 * exists). The parser calls this before the ask-codebase
 * catch-all, because "what does this dbt project do" and "what
 * packages does this dbt project use" would otherwise be
 * swallowed by it, and before the package phrases.
 *
 * Exact phrases only, and every one names dbt, so neighbours
 * keep their intents: "explain this query" / "what tables does
 * this query use" stay the SQL reader, "explain this file"
 * stays the file summary, "what keys are here" stays JSON/YAML
 * navigation, "list dependencies" stays the package voice, and
 * "explain this dbt project with ai" is left for the AI
 * phrases. Negations are refused outright. Hindi/Hinglish asks
 * are answered in Hindi, names staying as written.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this dbt project',
  'explain the dbt project',
  'explain dbt project',
  'explain this dbt',
  'describe this dbt project',
  'describe the dbt project',
  'read this dbt project',
  'read the dbt project',
  'what does this dbt project do',
  'what does the dbt project do',
  'what is in this dbt project',
  'dbt project summary',
  'dbt summary',
  'summarize this dbt project',
  'summarise this dbt project',
  'summarize the dbt project',
  'summarise the dbt project',
]);

const MODELS_EN = new Set([
  'list dbt models',
  'list the dbt models',
  'list models in this dbt project',
  'list the models in this dbt project',
  'what models are in this dbt project',
  'which models are in this dbt project',
  'what dbt models are there',
  'which dbt models are there',
  'how many dbt models are there',
  'how many models does this dbt project have',
  'dbt models',
]);

const PACKAGES_EN = new Set([
  'what packages does this dbt project use',
  'which packages does this dbt project use',
  'what dbt packages does this use',
  'which dbt packages does this use',
  'what packages are in this dbt project',
  'list dbt packages',
  'list the dbt packages',
  'list packages in this dbt project',
  'how many dbt packages are there',
  'dbt packages',
]);

const EXPLAIN_HI = new Set([
  'dbt project samjhao',
  'yeh dbt project samjhao',
  'ye dbt project samjhao',
  'is dbt project ko samjhao',
  'dbt samjhao',
  'yeh dbt samjhao',
  'dbt project batao',
  'dbt project samjha do',
  'यह dbt समझाओ',
  'यह dbt project समझाओ',
  'dbt project समझाओ',
  'इस dbt project को समझाओ',
  'dbt समझाओ',
]);

const MODELS_HI = new Set([
  'dbt models batao',
  'dbt ke models batao',
  'is dbt project mein kaun se models hain',
  'is dbt project mein kaunse models hain',
  'dbt mein kitne models hain',
  'dbt project ke models batao',
  'dbt models बताओ',
  'dbt के models बताओ',
  'इस dbt project में कौन से models हैं',
  'dbt में कितने models हैं',
]);

const PACKAGES_HI = new Set([
  'dbt packages batao',
  'dbt ke packages batao',
  'yeh dbt project kaun se packages use karta hai',
  'ye dbt project kaun se packages use karta hai',
  'is dbt project mein kaun se packages hain',
  'is dbt project mein kaunse packages hain',
  'dbt packages बताओ',
  'dbt के packages बताओ',
  'यह dbt project कौन से packages use करता है',
  'इस dbt project में कौन से packages हैं',
]);

export function parseDbtPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!/\bdbt\b/.test(text)) {
    return undefined;
  }
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // "help with dbt" belongs to help, not here.
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as
  // unknown, never read as the command they negate. Only
  // refuse when the negation is aimed at this reader; a
  // negated neighbour ("do not explain this file", "do not
  // explain this query") names no dbt and falls through above.
  if (
    (/^(?:do not|don't|dont|never)\b/.test(text) &&
      /\b(?:explain|describe|read|list|summarize|summarise)\b/.test(text)) ||
    /\bdbt\b.*\b(?:mat|nahi|nahin)\s+(?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    (/मत/.test(text) && /समझाओ|बताओ/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainDbtProject', language: 'en' };
  }
  if (MODELS_EN.has(text)) {
    return { type: 'listDbtModels', language: 'en' };
  }
  if (PACKAGES_EN.has(text)) {
    return { type: 'listDbtPackages', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainDbtProject', language: 'hi' };
  }
  if (MODELS_HI.has(text)) {
    return { type: 'listDbtModels', language: 'hi' };
  }
  if (PACKAGES_HI.has(text)) {
    return { type: 'listDbtPackages', language: 'hi' };
  }
  return undefined;
}
