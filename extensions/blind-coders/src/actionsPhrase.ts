/**
 * GitHub Actions workflow voice phrases — pure TypeScript, no VS
 * Code dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason cronPhrase.ts exists).
 *
 * Exact phrases only, and every one carries "workflow", so
 * neighbours keep their intents: "explain this cron" is the cron
 * explainer, "what keys are here" is JSON/YAML navigation, "project
 * summary" is the workspace summary, and "explain this workflow
 * with ai" is left for the AI phrases. Negations are refused
 * outright. Hindi/Hinglish asks are answered in Hindi, job and
 * branch names staying English as written in the file.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this workflow',
  'explain the workflow',
  'explain this github actions workflow',
  'explain this actions workflow',
  'explain this ci workflow',
  'what does this workflow do',
  'describe this workflow',
  'read this workflow',
  'workflow summary',
  'summarize this workflow',
  'summarise this workflow',
]);

const JOBS_EN = new Set([
  'what jobs are in this workflow',
  'which jobs are in this workflow',
  'what are the jobs in this workflow',
  'list jobs in this workflow',
  'list the jobs in this workflow',
  'list workflow jobs',
  'workflow jobs',
  'how many jobs are in this workflow',
]);

const TRIGGERS_EN = new Set([
  'when does this workflow run',
  'when will this workflow run',
  'when does this workflow trigger',
  'what triggers this workflow',
  'workflow triggers',
  'what are the triggers of this workflow',
  'what triggers are in this workflow',
]);

const EXPLAIN_HI = new Set([
  'workflow samjhao',
  'is workflow ko samjhao',
  'yeh workflow samjhao',
  'ye workflow samjhao',
  'yeh workflow kya karta hai',
  'workflow batao',
  'वर्कफ़्लो समझाओ',
  'इस वर्कफ़्लो को समझाओ',
  'यह वर्कफ़्लो समझाओ',
]);

const JOBS_HI = new Set([
  'is workflow mein kaun se jobs hain',
  'is workflow mein kaunse jobs hain',
  'is workflow mein kitne jobs hain',
  'workflow ke jobs batao',
  'is workflow ke jobs batao',
  'workflow mein kaun se jobs hain',
  'इस वर्कफ़्लो में कौन से jobs हैं',
  'वर्कफ़्लो के jobs बताओ',
]);

const TRIGGERS_HI = new Set([
  'yeh workflow kab chalta hai',
  'ye workflow kab chalta hai',
  'workflow kab chalta hai',
  'workflow kab chalega',
  'yeh workflow kab chalega',
  'workflow kab run hota hai',
  'yeh workflow kab run hota hai',
  'is workflow ke triggers batao',
  'workflow ke triggers batao',
  'यह वर्कफ़्लो कब चलता है',
  'वर्कफ़्लो कब चलता है',
]);

export function parseActionsPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!/\bworkflow\b|वर्कफ़्लो/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as unknown,
  // never read as the command they negate.
  if (
    /^(?:do not|don't|dont|never|nahi|nahin|mat)\b/.test(text) ||
    /\bworkflow (?:mat|nahi|nahin) (?:samjhao|batao|bolo)\b/.test(text) ||
    (/वर्कफ़्लो/.test(text) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }
  // "help with workflow" belongs to help, not here.
  if (/^help\b/.test(text)) {
    return undefined;
  }
  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainWorkflow', language: 'en' };
  }
  if (JOBS_EN.has(text)) {
    return { type: 'workflowJobs', language: 'en' };
  }
  if (TRIGGERS_EN.has(text)) {
    return { type: 'workflowTriggers', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainWorkflow', language: 'hi' };
  }
  if (JOBS_HI.has(text)) {
    return { type: 'workflowJobs', language: 'hi' };
  }
  if (TRIGGERS_HI.has(text)) {
    return { type: 'workflowTriggers', language: 'hi' };
  }
  return undefined;
}
