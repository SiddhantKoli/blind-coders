/**
 * Workflow planner voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * daggerPhrase.ts exists). The parser calls this before
 * the ask-codebase catch-all, so "plan how to fix this
 * error" is a plan, never a codebase question.
 *
 * Only plan-shaped phrases match: a plan prefix ("plan how
 * to …", "make a plan to …"), a Hinglish/Hindi plan suffix
 * ("feature add karne ka plan banao", "feature add करने
 * का plan बनाओ"), the exact list phrases and the exact
 * capability-check phrases. Neighbours keep their intents:
 * the app builder ("build me a login page"), the pair
 * programmer ("ask the codebase where is login", "walk me
 * through this repo") and any command merely containing
 * the word plan away from the start or the plan suffix
 * match nothing here. Negations are refused outright as
 * unknown, never read as the command they negate. Hindi
 * and Hinglish asks are answered in Hindi (Devanagari);
 * the step phrases inside a plan stay verbatim.
 */

import type { Intent } from './parser';

const LIST_EN = new Set([
  'list workflows',
  'list workflow plans',
  'what workflows can you plan',
  'which workflows can you plan',
  'what can you plan',
  'what plans can you make',
  'show workflows',
]);

const LIST_HI = new Set([
  'workflows batao',
  'kaun se workflows plan kar sakte ho',
  'kya kya plan kar sakte ho',
  'कौन से workflows plan कर सकते हो',
  'क्या क्या plan कर सकते हो',
  'workflows बताओ',
]);

const CAPABILITIES_EN = new Set([
  'what am i missing for this workflow',
  'what am i missing',
  'check my capabilities',
  'what capabilities do i have',
  'workflow capabilities',
  'check workflow capabilities',
  'what is missing for this workflow',
]);

const CAPABILITIES_HI = new Set([
  'is workspace mein kya missing hai',
  'kya missing hai',
  'capabilities batao',
  'इस workspace में क्या missing है',
  'क्या missing है',
  'capabilities बताओ',
]);

const PLAN_PREFIX_EN =
  /^(?:plan how to|plan to|plan for|make a plan to|make a plan for|create a plan to|create a plan for|workflow plan for|plan)\s+(.+)$/;
const PLAN_SUFFIX_HI =
  /^(.+?)\s+(?:ka|ke liye|ki)\s+plan\s+(?:banao|bana do|bana)$/;
const PLAN_PREFIX_HI = /^plan\s+(?:banao|bana do)\s+(.+)$/;
const PLAN_SUFFIX_DEV =
  /^(.+?)\s+(?:का|के लिए|की)\s+(?:plan|योजना)\s+(?:बनाओ|बना दो)$/;
const PLAN_PREFIX_DEV = /^(?:plan|योजना)\s+(?:बनाओ|बना दो)\s+(.+)$/;
const MISSING_FOR_EN = /^what am i missing for\s+(.+)$/;
const MISSING_FOR_HI = /^(.+?)\s+ke liye kya missing hai$/;
const MISSING_FOR_DEV = /^(.+?)\s+के लिए क्या missing है$/;

const KEYWORD = /plan|workflow|capabilit|missing|योजना/;

export function parseWorkflowPlanPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // The pair programmer and the app builder keep their
  // phrases even when a goal mentions planning: an explicit
  // codebase ask or build ask is never a plan request.
  if (
    /^(?:ask|build|create an app|walk me through)\b/.test(text) &&
    !/^plan\b/.test(text)
  ) {
    return undefined;
  }
  // Negations first, in all spellings: refused as unknown,
  // never read as the command they negate.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\bmat\b/.test(text) ||
    /मत/.test(text)
  ) {
    // Only refuse when the negation targets a plan-shaped
    // phrase; other negated commands keep their own path.
    const stripped = text
      .replace(/^(?:do not|don't|dont|never)\s+/, '')
      .replace(/\s+mat\b.*$/, '')
      .replace(/\s+मत.*$/, '');
    if (
      PLAN_PREFIX_EN.test(stripped) ||
      LIST_EN.has(stripped) ||
      CAPABILITIES_EN.has(stripped) ||
      /\bplan\b/.test(text) ||
      /योजना/.test(text)
    ) {
      return { type: 'unknown', raw };
    }
    return undefined;
  }
  if (LIST_EN.has(text)) {
    return { type: 'workflowList', language: 'en' };
  }
  if (LIST_HI.has(text)) {
    return { type: 'workflowList', language: 'hi' };
  }
  if (CAPABILITIES_EN.has(text)) {
    return { type: 'workflowCapabilities', language: 'en' };
  }
  if (CAPABILITIES_HI.has(text)) {
    return { type: 'workflowCapabilities', language: 'hi' };
  }
  const missingEn = MISSING_FOR_EN.exec(text);
  if (missingEn) {
    return {
      type: 'workflowCapabilities',
      goal: missingEn[1].trim(),
      language: 'en',
    };
  }
  const missingHi = MISSING_FOR_HI.exec(text);
  if (missingHi) {
    return {
      type: 'workflowCapabilities',
      goal: missingHi[1].trim(),
      language: 'hi',
    };
  }
  const missingDev = MISSING_FOR_DEV.exec(text);
  if (missingDev) {
    return {
      type: 'workflowCapabilities',
      goal: missingDev[1].trim(),
      language: 'hi',
    };
  }
  const suffixHi = PLAN_SUFFIX_HI.exec(text);
  if (suffixHi) {
    return {
      type: 'workflowPlan',
      goal: suffixHi[1].trim(),
      language: 'hi',
    };
  }
  const suffixDev = PLAN_SUFFIX_DEV.exec(text);
  if (suffixDev) {
    return {
      type: 'workflowPlan',
      goal: suffixDev[1].trim(),
      language: 'hi',
    };
  }
  const prefixHi = PLAN_PREFIX_HI.exec(text);
  if (prefixHi) {
    return {
      type: 'workflowPlan',
      goal: prefixHi[1].trim(),
      language: 'hi',
    };
  }
  const prefixDev = PLAN_PREFIX_DEV.exec(text);
  if (prefixDev) {
    return {
      type: 'workflowPlan',
      goal: prefixDev[1].trim(),
      language: 'hi',
    };
  }
  const prefixEn = PLAN_PREFIX_EN.exec(text);
  if (prefixEn) {
    // "plan" alone as a prefix is a plan request for the
    // rest of the sentence; an unknown goal is answered
    // honestly by the handler, never guessed.
    return {
      type: 'workflowPlan',
      goal: prefixEn[1].trim(),
      language: 'en',
    };
  }
  return undefined;
}
