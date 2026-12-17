/**
 * tsconfig / jsconfig reader voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason semverPhrase.ts exists).
 * The parser calls this beside the semver phrases, before the
 * Hindi tables and the AI explain phrases, so "explain this
 * tsconfig" is never an AI ask — while an explicit AI ask
 * ("explain this tsconfig with ai") matches nothing here and
 * keeps its intent.
 *
 * Exact phrases only. Explain phrases carry "tsconfig", "jsconfig"
 * or "ts config"; strict phrases carry "strict"; target phrases
 * carry "compile" or name the tsconfig / TypeScript, so neighbours
 * keep their intents: "what keys are here" (JSON navigation),
 * "file info" (file format), "read my settings" (settings),
 * "explain this file / function / regex / cron / dockerfile",
 * "list dependencies" and "turn on strict mode" (a mutation this
 * reader does not claim) match nothing here. Negations are
 * refused outright as unknown, so "do not explain this tsconfig"
 * never falls through to an AI explanation. Asked in Hindi or
 * Hinglish, the answer is spoken back in Hindi (language: 'hi').
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this tsconfig',
  'explain the tsconfig',
  'explain tsconfig',
  'explain this jsconfig',
  'explain the jsconfig',
  'explain jsconfig',
  'explain this ts config',
  'explain the ts config',
  'explain this typescript config',
  'explain the typescript config',
  'describe this tsconfig',
  'describe the tsconfig',
  'read this tsconfig',
  'read the tsconfig',
  'summarize this tsconfig',
  'summarise this tsconfig',
  'tsconfig summary',
  'what does this tsconfig do',
  'what does this tsconfig say',
  'what is in this tsconfig',
  "what's in this tsconfig",
  'explain my tsconfig',
  'explain this config file for typescript',
]);

const STRICT_EN = new Set([
  'is strict mode on',
  'is strict on',
  'is strict mode enabled',
  'is strict enabled',
  'is typescript strict mode on',
  'is strict mode on in this tsconfig',
  'is strict on in this tsconfig',
  'is strict enabled in this tsconfig',
  'does this tsconfig use strict mode',
  'does this tsconfig have strict mode on',
  'are strict checks on',
  'is strict null checks on',
  'strict mode status',
]);

const TARGET_EN = new Set([
  'what target does this compile to',
  'what target does this tsconfig compile to',
  'what does this compile to',
  'which target does this compile to',
  'what target is set in this tsconfig',
  'what is the target in this tsconfig',
  'what target does typescript compile to',
  'what es version does this compile to',
  'which es version does this compile to',
  'what javascript version does this compile to',
  'what version of javascript does this compile to',
  'tsconfig target',
]);

const EXPLAIN_HI = new Set([
  'tsconfig samjhao',
  'yeh tsconfig samjhao',
  'ye tsconfig samjhao',
  'is tsconfig ko samjhao',
  'tsconfig batao',
  'is tsconfig mein kya hai',
  'jsconfig samjhao',
  'tsconfig समझाओ',
  'यह tsconfig समझाओ',
  'इस tsconfig को समझाओ',
  'tsconfig बताओ',
  'इस tsconfig में क्या है',
  'jsconfig समझाओ',
]);

const STRICT_HI = new Set([
  'kya strict mode on hai',
  'strict mode on hai kya',
  'kya strict on hai',
  'is tsconfig mein strict mode on hai kya',
  'strict mode chalu hai kya',
  'क्या strict mode on है',
  'strict mode on है क्या',
  'क्या strict on है',
  'इस tsconfig में strict mode on है क्या',
]);

const TARGET_HI = new Set([
  'yeh kis target par compile hota hai',
  'ye kis target par compile hota hai',
  'is tsconfig ka target kya hai',
  'tsconfig ka target kya hai',
  'target kya set hai tsconfig mein',
  'यह किस target पर compile होता है',
  'इस tsconfig का target क्या है',
  'tsconfig का target क्या है',
]);

const KEYWORD =
  /\btsconfig\b|\bjsconfig\b|\bstrict\b|\bcompile\b|ts config|typescript config/;

export function parseTsconfigPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // Negations first: a negated tsconfig ask is refused as unknown,
  // never read as the command it negates and never handed to the
  // AI explain phrases.
  if (
    KEYWORD.test(text) &&
    (/^(?:do not|don't|dont|never)\b/.test(text) ||
      /\bmat\s+(?:samjhao|batao|sunao|padho)\b/.test(text) ||
      /(?:मत|नहीं)\s+(?:समझाओ|बताओ|सुनाओ|पढ़ो)$/.test(text) ||
      /\b(?:samjhao|batao)\s+mat\b/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainTsconfig', language: 'en' };
  }
  if (STRICT_EN.has(text)) {
    return { type: 'tsconfigStrict', language: 'en' };
  }
  if (TARGET_EN.has(text)) {
    return { type: 'tsconfigTarget', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainTsconfig', language: 'hi' };
  }
  if (STRICT_HI.has(text)) {
    return { type: 'tsconfigStrict', language: 'hi' };
  }
  if (TARGET_HI.has(text)) {
    return { type: 'tsconfigTarget', language: 'hi' };
  }
  return undefined;
}
