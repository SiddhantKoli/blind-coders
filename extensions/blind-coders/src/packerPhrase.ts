/**
 * Packer template reader voice phrases — pure TypeScript, no VS
 * Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason terraformPhrase.ts
 * exists). The parser calls this before the ask-codebase
 * catch-all and the AI explain phrases, so "explain this packer
 * template" and "what does this packer template build" are the
 * static reader, never a codebase question.
 *
 * Exact phrases only. Every phrase carries "packer" (or पैकर),
 * so neighbours keep their intents: "explain this terraform",
 * "list vagrant provisioners", "explain this file", "list
 * variables" (the debugger), "kaun se variables chahiye"
 * (terraform) and "explain this packer template with ai" match
 * nothing here. Negations are refused outright as unknown,
 * never read as the command they negate. Hindi and Hinglish
 * asks are answered in Hindi (Devanagari).
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this packer template',
  'explain the packer template',
  'explain packer template',
  'explain this packer',
  'describe this packer template',
  'read this packer template',
  'packer template summary',
  'what does this packer template do',
  'what does this packer template build',
  'what image does this packer template build',
  'what is in this packer template',
]);

const PROVISIONERS_EN = new Set([
  'list packer provisioners',
  'list the packer provisioners',
  'show packer provisioners',
  'packer provisioners',
  'list provisioners in this packer template',
  'what provisioners does this packer template run',
  'which provisioners does this packer template run',
  'what provisioners are in this packer template',
]);

const VARIABLES_EN = new Set([
  'what variables does this packer template need',
  'what variables does packer need',
  'which variables does this packer template need',
  'which variables does packer need',
  'list packer variables',
  'packer variables',
  'what packer variables are required',
  'which packer variables are required',
  'what variables are required for this packer template',
]);

const EXPLAIN_HI = new Set([
  'packer template samjhao',
  'ye packer template samjhao',
  'yeh packer template samjhao',
  'is packer template ko samjhao',
  'packer samjhao',
  'packer template mein kya hai',
  'packer template me kya hai',
  'यह packer समझाओ',
  'यह packer template समझाओ',
  'ये packer template समझाओ',
  'packer template समझाओ',
  'इस packer template को समझाओ',
  'packer template में क्या है',
  'पैकर template समझाओ',
  'पैकर समझाओ',
]);

const PROVISIONERS_HI = new Set([
  'packer provisioners batao',
  'packer ke provisioners batao',
  'packer template ke provisioners batao',
  'packer mein kaun se provisioners hain',
  'packer provisioners बताओ',
  'packer के provisioners बताओ',
  'packer template के provisioners बताओ',
]);

const VARIABLES_HI = new Set([
  'packer ko kaun se variables chahiye',
  'packer template ko kaun se variables chahiye',
  'packer variables batao',
  'packer ke variables batao',
  'packer template ke variables batao',
  'packer को कौन से variables चाहिए',
  'packer template को कौन से variables चाहिए',
  'packer variables बताओ',
  'packer के variables बताओ',
]);

const KEYWORD = /packer|पैकर/;

export function parsePackerPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all spellings: refused as unknown,
  // never read as the command they negate.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\bmat\b/.test(text) ||
    /\bnahi\b/.test(text) ||
    /\bnahin\b/.test(text) ||
    /मत/.test(text) ||
    /नहीं/.test(text)
  ) {
    return { type: 'unknown', raw };
  }
  if (EXPLAIN_EN.has(text)) {
    return { type: 'packerExplain', language: 'en' };
  }
  if (PROVISIONERS_EN.has(text)) {
    return { type: 'packerListProvisioners', language: 'en' };
  }
  if (VARIABLES_EN.has(text)) {
    return { type: 'packerVariables', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'packerExplain', language: 'hi' };
  }
  if (PROVISIONERS_HI.has(text)) {
    return { type: 'packerListProvisioners', language: 'hi' };
  }
  if (VARIABLES_HI.has(text)) {
    return { type: 'packerVariables', language: 'hi' };
  }
  return undefined;
}
