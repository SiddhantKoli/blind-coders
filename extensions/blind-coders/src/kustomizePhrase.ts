/**
 * Kustomize reader voice phrases — pure TypeScript, no VS
 * Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason helmPhrase.ts
 * exists). The parser calls this after the Helm phrases and
 * before the ask-codebase catch-all and the AI explain
 * phrases, so "explain this kustomization" is the static
 * reader, never a codebase question.
 *
 * Exact phrases only. Every phrase names kustomize, the
 * kustomization, or the overlay, so neighbours keep their
 * intents: "explain this manifest" and "explain this
 * kubernetes manifest" stay with the Kubernetes reader,
 * "explain this helm chart" stays with Helm, "explain this
 * file", "what keys are here" (JSON/YAML navigation) and
 * "explain this kustomization with ai" match nothing here.
 * Negations are refused outright as unknown, never read as
 * the command they negate. Hindi and Hinglish asks are
 * answered in Hindi (Devanagari).
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this kustomization',
  'explain the kustomization',
  'explain kustomization',
  'explain this kustomize',
  'explain kustomize',
  'explain this kustomize overlay',
  'explain the kustomize overlay',
  'explain this overlay',
  'explain the overlay',
  'describe this kustomization',
  'read this kustomization',
  'kustomization summary',
  'kustomize summary',
  'what does this kustomization do',
  'what is in this kustomization',
  'what does this overlay do',
]);

const IMAGES_EN = new Set([
  'what images does this kustomization override',
  'which images does this kustomization override',
  'what images does this kustomize override',
  'which images does this kustomize override',
  'what image overrides does this kustomization have',
  'what images does this overlay override',
  'list kustomization image overrides',
  'list kustomize image overrides',
  'kustomization images',
  'kustomize images',
]);

const PATCHES_EN = new Set([
  'what patches does this kustomization apply',
  'which patches does this kustomization apply',
  'what patches does this kustomize apply',
  'which patches does this kustomize apply',
  'what patches does this overlay apply',
  'what patches are in this kustomization',
  'list kustomization patches',
  'list kustomize patches',
  'kustomization patches',
  'kustomize patches',
]);

const EXPLAIN_HI = new Set([
  'kustomization samjhao',
  'ye kustomization samjhao',
  'yeh kustomization samjhao',
  'is kustomization ko samjhao',
  'kustomize samjhao',
  'ye kustomize samjhao',
  'yeh kustomize samjhao',
  'overlay samjhao',
  'ye overlay samjhao',
  'yeh overlay samjhao',
  'यह kustomization समझाओ',
  'यह kustomize समझाओ',
  'ये kustomization समझाओ',
  'kustomization समझाओ',
  'kustomize समझाओ',
  'इस kustomization को समझाओ',
  'यह overlay समझाओ',
]);

const IMAGES_HI = new Set([
  'kustomization ki images batao',
  'kustomize ki images batao',
  'is kustomization ki images batao',
  'kustomization ki image overrides batao',
  'overlay ki images batao',
  'kustomization की images बताओ',
  'इस kustomization की images बताओ',
  'kustomize की images बताओ',
]);

const PATCHES_HI = new Set([
  'kustomize ke patches batao',
  'kustomization ke patches batao',
  'is kustomization ke patches batao',
  'overlay ke patches batao',
  'kustomization के patches बताओ',
  'इस kustomization के patches बताओ',
  'kustomize के patches बताओ',
]);

const KEYWORD = /kustomiz|overlay/;

export function parseKustomizePhrase(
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
    return { type: 'kustomizeExplain', language: 'en' };
  }
  if (IMAGES_EN.has(text)) {
    return { type: 'kustomizeImages', language: 'en' };
  }
  if (PATCHES_EN.has(text)) {
    return { type: 'kustomizePatches', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'kustomizeExplain', language: 'hi' };
  }
  if (IMAGES_HI.has(text)) {
    return { type: 'kustomizeImages', language: 'hi' };
  }
  if (PATCHES_HI.has(text)) {
    return { type: 'kustomizePatches', language: 'hi' };
  }
  return undefined;
}
