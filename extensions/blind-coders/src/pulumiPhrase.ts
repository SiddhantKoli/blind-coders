/**
 * Pulumi project reader voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * terraformPhrase.ts exists). The parser calls this before
 * the ask-codebase catch-all and the AI explain phrases, so
 * "explain this pulumi project" and "what does this pulumi
 * project do" are the static reader, never a codebase
 * question.
 *
 * Exact phrases only. Every phrase carries "pulumi", so
 * neighbours keep their intents: "explain this terraform",
 * "list terraform resources", "explain this file", "what
 * keys are here" (JSON/YAML navigation) and "explain this
 * pulumi project with ai" match nothing here. Negations are
 * refused outright as unknown, never read as the command
 * they negate. Hindi and Hinglish asks are answered in
 * Hindi (Devanagari).
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this pulumi project',
  'explain the pulumi project',
  'explain pulumi project',
  'explain this pulumi',
  'explain pulumi',
  'describe this pulumi project',
  'read this pulumi project',
  'pulumi summary',
  'pulumi project summary',
  'what does this pulumi project do',
  'what is in this pulumi project',
]);

const STACKS_EN = new Set([
  'list pulumi stacks',
  'list the pulumi stacks',
  'show pulumi stacks',
  'pulumi stacks',
  'list stacks in this pulumi project',
  'what stacks does this pulumi project have',
  'which stacks does this pulumi project have',
]);

const CONFIG_EN = new Set([
  'what config does this pulumi project need',
  'what config does pulumi need',
  'which config does this pulumi project need',
  'what config keys does this pulumi project need',
  'list pulumi config',
  'pulumi config',
  'what pulumi config is required',
  'which pulumi config keys are required',
]);

const EXPLAIN_HI = new Set([
  'pulumi project samjhao',
  'pulumi samjhao',
  'ye pulumi project samjhao',
  'yeh pulumi project samjhao',
  'is pulumi project ko samjhao',
  'pulumi project mein kya hai',
  'pulumi project me kya hai',
  'यह pulumi समझाओ',
  'यह pulumi project समझाओ',
  'ये pulumi project समझाओ',
  'pulumi समझाओ',
  'pulumi project समझाओ',
  'इस pulumi project को समझाओ',
  'pulumi project में क्या है',
  'पुलुमी समझाओ',
]);

const STACKS_HI = new Set([
  'pulumi stacks batao',
  'pulumi ke stacks batao',
  'kaun se stacks hain pulumi mein',
  'pulumi stacks बताओ',
  'pulumi के stacks बताओ',
]);

const CONFIG_HI = new Set([
  'pulumi config batao',
  'pulumi ke config batao',
  'pulumi ko kaun si config chahiye',
  'kaun si config chahiye pulumi ko',
  'pulumi config बताओ',
  'pulumi के config बताओ',
  'pulumi को कौन सी config चाहिए',
]);

const KEYWORD = /pulumi|पुलुमी/;

export function parsePulumiPhrase(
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
    return { type: 'pulumiExplain', language: 'en' };
  }
  if (STACKS_EN.has(text)) {
    return { type: 'pulumiListStacks', language: 'en' };
  }
  if (CONFIG_EN.has(text)) {
    return { type: 'pulumiConfig', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'pulumiExplain', language: 'hi' };
  }
  if (STACKS_HI.has(text)) {
    return { type: 'pulumiListStacks', language: 'hi' };
  }
  if (CONFIG_HI.has(text)) {
    return { type: 'pulumiConfig', language: 'hi' };
  }
  return undefined;
}
