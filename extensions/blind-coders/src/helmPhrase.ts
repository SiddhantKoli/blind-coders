/**
 * Helm chart reader voice phrases — pure TypeScript, no VS
 * Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason k8sPhrase.ts exists).
 * The parser calls this after the Kubernetes phrases and
 * before the ask-codebase catch-all and the AI explain
 * phrases, so "explain this helm chart" is the static reader,
 * never a codebase question.
 *
 * Exact phrases only. Every phrase names helm, the chart, its
 * values, or its templates, so neighbours keep their intents:
 * "explain this manifest" and "explain this kubernetes
 * manifest" stay with the Kubernetes reader, "explain this
 * file", "what keys are here" (JSON/YAML navigation) and
 * "explain this helm chart with ai" match nothing here.
 * Negations are refused outright as unknown, never read as
 * the command they negate. Hindi and Hinglish asks are
 * answered in Hindi (Devanagari).
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this helm chart',
  'explain the helm chart',
  'explain helm chart',
  'explain this chart',
  'explain the chart',
  'describe this helm chart',
  'read this helm chart',
  'helm chart summary',
  'what does this helm chart do',
  'what is in this helm chart',
  'what chart is this',
]);

const VALUES_EN = new Set([
  'what values does this chart take',
  'what values does this helm chart take',
  'what values does the chart take',
  'what values can i set in this chart',
  'what values does this chart have',
  'chart values',
  'helm chart values',
  'list chart values',
  'list the chart values',
  'show chart values',
  'show the chart values',
]);

const TEMPLATES_EN = new Set([
  'what templates does this chart have',
  'what templates does this helm chart have',
  'what templates are in this chart',
  'list chart templates',
  'list the chart templates',
  'chart templates',
  'helm chart templates',
  'list helm templates',
  'show chart templates',
]);

const EXPLAIN_HI = new Set([
  'helm chart samjhao',
  'ye helm chart samjhao',
  'yeh helm chart samjhao',
  'chart samjhao',
  'ye chart samjhao',
  'yeh chart samjhao',
  'is chart ko samjhao',
  'is helm chart ko samjhao',
  'यह chart समझाओ',
  'ये chart समझाओ',
  'chart समझाओ',
  'helm chart समझाओ',
  'यह helm chart समझाओ',
  'इस chart को समझाओ',
]);

const VALUES_HI = new Set([
  'chart ki values batao',
  'helm chart ki values batao',
  'is chart ki values batao',
  'chart ki values kya hain',
  'values batao chart ki',
  'chart की values बताओ',
  'इस chart की values बताओ',
  'helm chart की values बताओ',
]);

const TEMPLATES_HI = new Set([
  'chart ke templates batao',
  'helm chart ke templates batao',
  'is chart ke templates batao',
  'chart के templates बताओ',
  'इस chart के templates बताओ',
  'helm chart के templates बताओ',
]);

const KEYWORD = /helm|chart|values|templates/;

export function parseHelmPhrase(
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
    return { type: 'helmExplain', language: 'en' };
  }
  if (VALUES_EN.has(text)) {
    return { type: 'helmValues', language: 'en' };
  }
  if (TEMPLATES_EN.has(text)) {
    return { type: 'helmTemplates', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'helmExplain', language: 'hi' };
  }
  if (VALUES_HI.has(text)) {
    return { type: 'helmValues', language: 'hi' };
  }
  if (TEMPLATES_HI.has(text)) {
    return { type: 'helmTemplates', language: 'hi' };
  }
  return undefined;
}
