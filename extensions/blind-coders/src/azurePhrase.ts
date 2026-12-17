/**
 * Azure Pipelines reader voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * gitlabCiPhrase.ts exists). The parser calls this before
 * the GitLab CI phrases and the ask-codebase catch-all,
 * because "what does the azure build job do" would otherwise
 * be read by the GitLab reader as a job called "azure build",
 * and swallowed by the catch-all's "what does … do" rule.
 *
 * Exact phrases only, and every one names azure, so
 * neighbours keep their intents: "explain this pipeline" and
 * "what does the build job do" stay the GitLab CI reader
 * (it owned them first; the bare forms are never claimed
 * here), "explain this workflow" and "list gitlab jobs" stay
 * theirs, "explain this file" stays the file summary, "what
 * keys are here" stays JSON/YAML navigation, and "explain
 * this azure pipeline with ai" is left for the AI phrases.
 * Negations are refused outright. Hindi/Hinglish asks are
 * answered in Hindi, job names staying as written.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this azure pipeline',
  'explain the azure pipeline',
  'explain azure pipeline',
  'explain this azure pipelines',
  'explain the azure pipelines',
  'explain this azure devops pipeline',
  'explain the azure devops pipeline',
  'describe this azure pipeline',
  'describe the azure pipeline',
  'read this azure pipeline',
  'read the azure pipeline',
  'what does this azure pipeline do',
  'what is in this azure pipeline',
  'azure pipeline summary',
  'summarize this azure pipeline',
  'summarise this azure pipeline',
  'what stages are in this azure pipeline',
  'what are the stages in this azure pipeline',
  'what stages does this azure pipeline have',
  'list azure stages',
  'azure stages',
]);

const LIST_EN = new Set([
  'list azure jobs',
  'list the azure jobs',
  'list jobs in this azure pipeline',
  'list the jobs in this azure pipeline',
  'what jobs are in this azure pipeline',
  'which jobs are in this azure pipeline',
  'what are the azure jobs',
  'how many azure jobs are there',
  'how many jobs are in this azure pipeline',
  'azure jobs',
]);

const EXPLAIN_HI = new Set([
  'azure pipeline samjhao',
  'yeh azure pipeline samjhao',
  'ye azure pipeline samjhao',
  'is azure pipeline ko samjhao',
  'azure pipeline batao',
  'azure pipeline samjha do',
  'यह azure pipeline समझाओ',
  'azure pipeline समझाओ',
  'इस azure pipeline को समझाओ',
  'यह एज़्योर पाइपलाइन समझाओ',
  'एज़्योर पाइपलाइन समझाओ',
  'यह अज़्योर पाइपलाइन समझाओ',
  'अज़्योर पाइपलाइन समझाओ',
]);

const LIST_HI = new Set([
  'azure jobs batao',
  'azure ke jobs batao',
  'azure pipeline ke jobs batao',
  'is azure pipeline mein kaun se jobs hain',
  'is azure pipeline mein kaunse jobs hain',
  'azure pipeline mein kitne jobs hain',
  'azure jobs बताओ',
  'azure के jobs बताओ',
  'azure pipeline के jobs बताओ',
  'इस azure pipeline में कौन से jobs हैं',
]);

/** Azure is named at all, in any of the three spellings. */
const KEYWORD = /\bazure\b|एज़्योर|अज़्योर/;

/**
 * Job names as spoken: words with Azure's usual characters.
 * The capture is lazy so "what does the azure deploy
 * production job do" keeps both words.
 */
const JOB_NAME = '([a-z0-9._][a-z0-9._%/-]*(?: [a-z0-9._%/-]+)*?)';

const JOB_EN: RegExp[] = [
  new RegExp(`^what does the azure ${JOB_NAME} job do$`),
  new RegExp(`^explain the azure ${JOB_NAME} job$`),
  new RegExp(`^describe the azure ${JOB_NAME} job$`),
  new RegExp(`^what does azure job ${JOB_NAME} do$`),
  new RegExp(`^explain azure job ${JOB_NAME}$`),
];

const JOB_HI: RegExp[] = [
  new RegExp(`^azure ka ${JOB_NAME} job samjhao$`),
  new RegExp(`^azure ke ${JOB_NAME} job ko samjhao$`),
  new RegExp(`^azure का ${JOB_NAME} job समझाओ$`),
  new RegExp(`^azure ${JOB_NAME} job kya karta hai$`),
  new RegExp(`^azure ${JOB_NAME} job samjhao$`),
  new RegExp(`^azure ${JOB_NAME} job क्या करता है$`),
  new RegExp(`^azure ${JOB_NAME} job समझाओ$`),
];

/** Captures that are really a neighbour, not a job name. */
const NOT_A_JOB = new Set([
  'this',
  'the',
  'workflow',
  'github',
  'actions',
  'gitlab',
  'pipeline',
  'ci',
  'azure',
]);

export function parseAzurePhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // "help with azure" belongs to help, not here.
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as
  // unknown, never read as the command they negate. Only
  // refuse when the negation is aimed at this reader; a
  // negated neighbour falls through untouched.
  if (
    (/^(?:do not|don't|dont|never)\b/.test(text) &&
      /\b(?:explain|describe|read|list|summarize|summarise)\b/.test(text) &&
      /\bazure\b/.test(text)) ||
    /\bazure(?: pipeline| pipelines| devops)?(?: ke| ka| ko)? (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\bazure jobs? (?:mat|nahi|nahin) (?:samjhao|batao)\b/.test(text) ||
    ((/azure|एज़्योर|अज़्योर/.test(text)) &&
      /मत/.test(text) &&
      /समझाओ|बताओ/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainAzurePipeline', language: 'en' };
  }
  if (LIST_EN.has(text)) {
    return { type: 'listAzureJobs', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainAzurePipeline', language: 'hi' };
  }
  if (LIST_HI.has(text)) {
    return { type: 'listAzureJobs', language: 'hi' };
  }
  for (const pattern of JOB_EN) {
    const match = pattern.exec(text);
    if (match && !NOT_A_JOB.has(match[1].split(' ')[0])) {
      return { type: 'explainAzureJob', job: match[1], language: 'en' };
    }
  }
  for (const pattern of JOB_HI) {
    const match = pattern.exec(text);
    if (match && !NOT_A_JOB.has(match[1].split(' ')[0])) {
      return { type: 'explainAzureJob', job: match[1], language: 'hi' };
    }
  }
  return undefined;
}
