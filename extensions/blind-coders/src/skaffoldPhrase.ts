/**
 * Skaffold config reader voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * kustomizePhrase.ts exists). The parser calls this after
 * the Kustomize phrases and before the ask-codebase
 * catch-all and the AI explain phrases, so "explain this
 * skaffold config" is the static reader, never a codebase
 * question.
 *
 * Exact phrases only. Every phrase names skaffold, so
 * neighbours keep their intents: "explain this manifest"
 * and "explain this kubernetes manifest" stay with the
 * Kubernetes reader, "explain this helm chart" stays with
 * Helm, "explain this kustomization" stays with Kustomize,
 * "explain this file", "what keys are here" (JSON/YAML
 * navigation) and "explain this skaffold config with ai"
 * match nothing here. Negations are refused outright as
 * unknown, never read as the command they negate. Hindi and
 * Hinglish asks are answered in Hindi (Devanagari).
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this skaffold config',
  'explain the skaffold config',
  'explain skaffold config',
  'explain this skaffold',
  'explain skaffold',
  'describe this skaffold config',
  'read this skaffold config',
  'skaffold config summary',
  'skaffold summary',
  'what does this skaffold config do',
  'what is in this skaffold config',
]);

const ARTIFACTS_EN = new Set([
  'what artifacts does skaffold build',
  'which artifacts does skaffold build',
  'what artifacts does this skaffold config build',
  'which artifacts does this skaffold config build',
  'what images does skaffold build',
  'what images does this skaffold config build',
  'list skaffold artifacts',
  'skaffold artifacts',
]);

const PROFILES_EN = new Set([
  'what profiles does this skaffold config have',
  'which profiles does this skaffold config have',
  'what profiles does skaffold have',
  'which profiles does skaffold have',
  'list skaffold profiles',
  'skaffold profiles',
]);

const EXPLAIN_HI = new Set([
  'skaffold config samjhao',
  'ye skaffold config samjhao',
  'yeh skaffold config samjhao',
  'is skaffold config ko samjhao',
  'skaffold samjhao',
  'ye skaffold samjhao',
  'yeh skaffold samjhao',
  'यह skaffold समझाओ',
  'यह skaffold config समझाओ',
  'ये skaffold समझाओ',
  'skaffold समझाओ',
  'skaffold config समझाओ',
  'इस skaffold config को समझाओ',
]);

const ARTIFACTS_HI = new Set([
  'skaffold artifacts batao',
  'skaffold ke artifacts batao',
  'is skaffold config ke artifacts batao',
  'skaffold artifacts बताओ',
  'skaffold के artifacts बताओ',
  'इस skaffold config के artifacts बताओ',
]);

const PROFILES_HI = new Set([
  'skaffold profiles batao',
  'skaffold ke profiles batao',
  'is skaffold config ke profiles batao',
  'skaffold profiles बताओ',
  'skaffold के profiles बताओ',
  'इस skaffold config के profiles बताओ',
]);

const KEYWORD = /skaffold/;

export function parseSkaffoldPhrase(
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
    return { type: 'skaffoldExplain', language: 'en' };
  }
  if (ARTIFACTS_EN.has(text)) {
    return { type: 'skaffoldArtifacts', language: 'en' };
  }
  if (PROFILES_EN.has(text)) {
    return { type: 'skaffoldProfiles', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'skaffoldExplain', language: 'hi' };
  }
  if (ARTIFACTS_HI.has(text)) {
    return { type: 'skaffoldArtifacts', language: 'hi' };
  }
  if (PROFILES_HI.has(text)) {
    return { type: 'skaffoldProfiles', language: 'hi' };
  }
  return undefined;
}
