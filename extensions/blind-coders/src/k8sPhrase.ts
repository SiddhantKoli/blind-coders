/**
 * Kubernetes manifest reader voice phrases — pure TypeScript,
 * no VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * terraformPhrase.ts exists). The parser calls this before the
 * ask-codebase catch-all and the AI explain phrases, so
 * "explain this kubernetes manifest" is the static reader,
 * never a codebase question.
 *
 * Exact phrases only. Every phrase names kubernetes, k8s, the
 * manifest, or its containers, so neighbours keep their
 * intents: "explain this dockerfile", "explain this terraform",
 * "explain this file", "what keys are here" (JSON/YAML
 * navigation), "list resources" and "explain this kubernetes
 * manifest with ai" match nothing here. Negations are refused
 * outright as unknown, never read as the command they negate.
 * Hindi and Hinglish asks are answered in Hindi (Devanagari).
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this kubernetes manifest',
  'explain the kubernetes manifest',
  'explain kubernetes manifest',
  'explain this k8s manifest',
  'explain the k8s manifest',
  'explain k8s manifest',
  'explain this manifest',
  'explain the manifest',
  'describe this kubernetes manifest',
  'read this kubernetes manifest',
  'kubernetes manifest summary',
  'what does this kubernetes manifest do',
  'what is in this kubernetes manifest',
  'what is in this manifest',
]);

const CONTAINERS_EN = new Set([
  'what containers does this run',
  'which containers does this run',
  'what containers does this manifest run',
  'which containers does this manifest run',
  'what containers are in this manifest',
  'which containers are in this manifest',
  'list the containers in this manifest',
  'list containers in this manifest',
  'containers in this manifest',
  'what containers does this kubernetes manifest run',
]);

const LIST_EN = new Set([
  'list kubernetes resources',
  'list the kubernetes resources',
  'show kubernetes resources',
  'kubernetes resources',
  'list k8s resources',
  'show k8s resources',
  'k8s resources',
  'what kubernetes resources are here',
  'which kubernetes resources are here',
  'list resources in this manifest',
  'what resources are in this manifest',
  'which resources are in this manifest',
]);

const EXPLAIN_HI = new Set([
  'kubernetes manifest samjhao',
  'ye kubernetes manifest samjhao',
  'yeh kubernetes manifest samjhao',
  'is kubernetes manifest ko samjhao',
  'k8s manifest samjhao',
  'manifest samjhao',
  'ye manifest samjhao',
  'yeh manifest samjhao',
  'is manifest ko samjhao',
  'is manifest mein kya hai',
  'is manifest me kya hai',
  'manifest mein kya hai',
  'यह manifest समझाओ',
  'ये manifest समझाओ',
  'manifest समझाओ',
  'इस manifest को समझाओ',
  'kubernetes manifest समझाओ',
  'यह kubernetes manifest समझाओ',
  'इस manifest में क्या है',
]);

const CONTAINERS_HI = new Set([
  'kaun se containers chalte hain',
  'kaunse containers chalte hain',
  'is manifest mein kaun se containers hain',
  'is manifest me kaun se containers hain',
  'manifest ke containers batao',
  'containers batao is manifest ke',
  'कौन से containers चलते हैं',
  'इस manifest में कौन से containers हैं',
  'manifest के containers बताओ',
]);

const LIST_HI = new Set([
  'kubernetes resources batao',
  'k8s resources batao',
  'kubernetes ke resources batao',
  'manifest ke resources batao',
  'kubernetes resources बताओ',
  'kubernetes के resources बताओ',
  'manifest के resources बताओ',
]);

const KEYWORD = /kubernetes|k8s|manifest|containers/;

export function parseK8sPhrase(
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
    return { type: 'k8sExplain', language: 'en' };
  }
  if (CONTAINERS_EN.has(text)) {
    return { type: 'k8sContainers', language: 'en' };
  }
  if (LIST_EN.has(text)) {
    return { type: 'k8sListResources', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'k8sExplain', language: 'hi' };
  }
  if (CONTAINERS_HI.has(text)) {
    return { type: 'k8sContainers', language: 'hi' };
  }
  if (LIST_HI.has(text)) {
    return { type: 'k8sListResources', language: 'hi' };
  }
  return undefined;
}
