/**
 * Dagger module reader voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * kustomizePhrase.ts exists). The parser calls this after
 * the Kustomize phrases and before the ask-codebase
 * catch-all and the AI explain phrases, so "explain this
 * dagger module" is the static reader, never a codebase
 * question.
 *
 * Exact phrases only. Every phrase names dagger, so
 * neighbours keep their intents: "explain this dockerfile"
 * stays with the Dockerfile reader, "explain this file",
 * "what keys are here" (JSON/YAML navigation), "list
 * dependencies" (package voice) and "explain this dagger
 * module with ai" match nothing here. Negations are refused
 * outright as unknown, never read as the command they
 * negate. Hindi and Hinglish asks are answered in Hindi
 * (Devanagari).
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this dagger module',
  'explain the dagger module',
  'explain dagger module',
  'explain this dagger',
  'explain dagger',
  'explain this dagger.json',
  'describe this dagger module',
  'read this dagger module',
  'dagger module summary',
  'dagger summary',
  'what does this dagger module do',
  'what is in this dagger module',
]);

const FUNCTIONS_EN = new Set([
  'list dagger functions',
  'list the dagger functions',
  'list functions in this dagger module',
  'what functions does this dagger module have',
  'which functions does this dagger module have',
  'what functions are in this dagger module',
  'dagger functions',
]);

const DEPENDENCIES_EN = new Set([
  'what dependencies does this dagger module use',
  'which dependencies does this dagger module use',
  'what dependencies does this dagger module have',
  'list dagger dependencies',
  'list dagger module dependencies',
  'dagger dependencies',
]);

const EXPLAIN_HI = new Set([
  'dagger module samjhao',
  'ye dagger module samjhao',
  'yeh dagger module samjhao',
  'is dagger module ko samjhao',
  'dagger samjhao',
  'ye dagger samjhao',
  'yeh dagger samjhao',
  'यह dagger समझाओ',
  'यह dagger module समझाओ',
  'ये dagger समझाओ',
  'dagger समझाओ',
  'dagger module समझाओ',
  'इस dagger module को समझाओ',
]);

const FUNCTIONS_HI = new Set([
  'dagger functions batao',
  'dagger module ke functions batao',
  'is dagger module ke functions batao',
  'dagger के functions बताओ',
  'इस dagger module के functions बताओ',
  'dagger module के functions बताओ',
]);

const DEPENDENCIES_HI = new Set([
  'dagger module ki dependencies batao',
  'is dagger module ki dependencies batao',
  'dagger ki dependencies batao',
  'dagger module की dependencies बताओ',
  'इस dagger module की dependencies बताओ',
  'dagger की dependencies बताओ',
]);

const KEYWORD = /dagger/;

export function parseDaggerPhrase(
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
  // never read as the command they negate.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\bmat\b/.test(text) ||
    /मत/.test(text)
  ) {
    return { type: 'unknown', raw };
  }
  if (EXPLAIN_EN.has(text)) {
    return { type: 'daggerExplain', language: 'en' };
  }
  if (FUNCTIONS_EN.has(text)) {
    return { type: 'daggerFunctions', language: 'en' };
  }
  if (DEPENDENCIES_EN.has(text)) {
    return { type: 'daggerDependencies', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'daggerExplain', language: 'hi' };
  }
  if (FUNCTIONS_HI.has(text)) {
    return { type: 'daggerFunctions', language: 'hi' };
  }
  if (DEPENDENCIES_HI.has(text)) {
    return { type: 'daggerDependencies', language: 'hi' };
  }
  return undefined;
}
