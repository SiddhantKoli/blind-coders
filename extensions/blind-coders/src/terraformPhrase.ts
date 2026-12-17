/**
 * Terraform reader voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason dockerPhrase.ts exists). The
 * parser calls this before the ask-codebase catch-all and the AI
 * explain phrases, so "explain this terraform" and "what does
 * this terraform do" are the static reader, never a codebase
 * question.
 *
 * Exact phrases only. Every phrase carries "terraform" (or the
 * exact variables ask), so neighbours keep their intents:
 * "explain this dockerfile", "explain this file", "list
 * variables" (the debugger), "list resources" and "explain this
 * terraform with ai" match nothing here. Negations are refused
 * outright as unknown, never read as the command they negate.
 * Hindi and Hinglish asks are answered in Hindi (Devanagari).
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this terraform',
  'explain the terraform',
  'explain terraform',
  'explain this terraform module',
  'explain the terraform module',
  'describe this terraform',
  'read this terraform',
  'terraform summary',
  'what does this terraform do',
  'what does this terraform create',
  'what is in this terraform',
]);

const RESOURCES_EN = new Set([
  'list terraform resources',
  'list the terraform resources',
  'show terraform resources',
  'terraform resources',
  'list resources in this terraform',
  'what resources does this terraform create',
  'what resources are in this terraform',
  'which resources does this terraform create',
]);

const VARIABLES_EN = new Set([
  'what variables does this terraform need',
  'what variables does terraform need',
  'which variables does this terraform need',
  'which variables does terraform need',
  'list terraform variables',
  'terraform variables',
  'what terraform variables are required',
  'which terraform variables are required',
  'what variables are required for this terraform',
]);

const EXPLAIN_HI = new Set([
  'terraform samjhao',
  'ye terraform samjhao',
  'yeh terraform samjhao',
  'is terraform ko samjhao',
  'terraform mein kya hai',
  'terraform me kya hai',
  'यह terraform समझाओ',
  'ये terraform समझाओ',
  'terraform समझाओ',
  'इस terraform को समझाओ',
  'terraform में क्या है',
  'टेराफॉर्म समझाओ',
]);

const RESOURCES_HI = new Set([
  'terraform resources batao',
  'terraform ke resources batao',
  'kaun se resources hain terraform mein',
  'terraform resources बताओ',
  'terraform के resources बताओ',
]);

const VARIABLES_HI = new Set([
  'kaun se variables chahiye',
  'kaunse variables chahiye',
  'terraform ko kaun se variables chahiye',
  'terraform variables batao',
  'terraform ke variables batao',
  'कौन से variables चाहिए',
  'terraform को कौन से variables चाहिए',
  'terraform variables बताओ',
  'terraform के variables बताओ',
]);

const KEYWORD =
  /terraform|टेराफॉर्म|variables chahiye|variables चाहिए/;

export function parseTerraformPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all spellings: refused as unknown, never
  // read as the command they negate.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\bmat\b/.test(text) ||
    /मत/.test(text)
  ) {
    return { type: 'unknown', raw };
  }
  if (EXPLAIN_EN.has(text)) {
    return { type: 'terraformExplain', language: 'en' };
  }
  if (RESOURCES_EN.has(text)) {
    return { type: 'terraformListResources', language: 'en' };
  }
  if (VARIABLES_EN.has(text)) {
    return { type: 'terraformVariables', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'terraformExplain', language: 'hi' };
  }
  if (RESOURCES_HI.has(text)) {
    return { type: 'terraformListResources', language: 'hi' };
  }
  if (VARIABLES_HI.has(text)) {
    return { type: 'terraformVariables', language: 'hi' };
  }
  return undefined;
}
