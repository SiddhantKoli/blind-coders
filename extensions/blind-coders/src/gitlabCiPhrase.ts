/**
 * GitLab CI reader voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason actionsPhrase.ts exists).
 * The parser calls this before the ask-codebase catch-all,
 * because "what does the build job do" would otherwise be
 * swallowed by its "what does … do" rule.
 *
 * Exact phrases only, and every one names gitlab, the pipeline,
 * or a job, so neighbours keep their intents: "explain this
 * workflow" and "what jobs are in this workflow" stay the
 * GitHub Actions reader, "what does the build target do" stays
 * the makefile reader, "explain this file" stays the file
 * summary, "what keys are here" stays JSON/YAML navigation,
 * and "explain this gitlab ci with ai" is left for the AI
 * phrases. Negations are refused outright. Hindi/Hinglish asks
 * are answered in Hindi, job names staying as written.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this gitlab ci',
  'explain the gitlab ci',
  'explain gitlab ci',
  'explain this gitlab pipeline',
  'explain the gitlab pipeline',
  'explain gitlab pipeline',
  'explain this pipeline',
  'explain the pipeline',
  'explain this gitlab ci file',
  'describe this gitlab ci',
  'describe the gitlab ci',
  'describe this gitlab pipeline',
  'read this gitlab ci',
  'read the gitlab ci',
  'what does this gitlab ci do',
  'what does this gitlab pipeline do',
  'what is in this gitlab ci',
  'gitlab ci summary',
  'summarize this gitlab ci',
  'summarise this gitlab ci',
  'summarize this gitlab pipeline',
  'summarise this gitlab pipeline',
  'what stages are in this gitlab ci',
  'what are the stages in this gitlab ci',
  'what stages does this gitlab ci have',
  'list gitlab stages',
  'gitlab stages',
]);

const LIST_EN = new Set([
  'list gitlab jobs',
  'list the gitlab jobs',
  'list jobs in this gitlab ci',
  'list the jobs in this gitlab ci',
  'list jobs in this gitlab pipeline',
  'what jobs are in this gitlab ci',
  'which jobs are in this gitlab ci',
  'what are the gitlab jobs',
  'what jobs are in this gitlab pipeline',
  'how many gitlab jobs are there',
  'how many jobs are in this gitlab ci',
  'gitlab jobs',
  'list pipeline jobs',
  'what jobs are in this pipeline',
]);

const EXPLAIN_HI = new Set([
  'gitlab ci samjhao',
  'yeh gitlab ci samjhao',
  'ye gitlab ci samjhao',
  'is gitlab ci ko samjhao',
  'gitlab pipeline samjhao',
  'yeh gitlab pipeline samjhao',
  'ye gitlab pipeline samjhao',
  'is gitlab pipeline ko samjhao',
  'gitlab ci batao',
  'gitlab pipeline batao',
  'gitlab ci samjha do',
  'यह gitlab pipeline समझाओ',
  'यह gitlab ci समझाओ',
  'gitlab ci समझाओ',
  'gitlab pipeline समझाओ',
  'इस gitlab ci को समझाओ',
  'गिटलैब ci समझाओ',
  'यह गिटलैब पाइपलाइन समझाओ',
  'गिटलैब पाइपलाइन समझाओ',
]);

const LIST_HI = new Set([
  'gitlab jobs batao',
  'gitlab ke jobs batao',
  'gitlab ci ke jobs batao',
  'is gitlab ci mein kaun se jobs hain',
  'is gitlab ci mein kaunse jobs hain',
  'is gitlab pipeline mein kaun se jobs hain',
  'gitlab ci mein kitne jobs hain',
  'gitlab jobs बताओ',
  'gitlab के jobs बताओ',
  'gitlab ci के jobs बताओ',
  'इस gitlab pipeline में कौन से jobs हैं',
  'इस gitlab ci में कौन से jobs हैं',
]);

/** GitLab, the pipeline, or a job is named at all. */
const KEYWORD = /\bgitlab\b|\bpipeline\b|\bjobs?\b|गिटलैब|पाइपलाइन/;

/**
 * Job names as spoken: words with GitLab's usual characters,
 * a leading dot for hidden templates. The capture is lazy so
 * "what does the deploy production job do" keeps both words.
 */
const JOB_NAME = '([a-z0-9._][a-z0-9._%/-]*(?: [a-z0-9._%/-]+)*?)';

const JOB_EN: RegExp[] = [
  new RegExp(`^what does the gitlab ${JOB_NAME} job do$`),
  new RegExp(`^explain the gitlab ${JOB_NAME} job$`),
  new RegExp(`^what does the ${JOB_NAME} job do$`),
  new RegExp(`^what does job ${JOB_NAME} do$`),
  new RegExp(`^explain the ${JOB_NAME} job$`),
  new RegExp(`^explain job ${JOB_NAME}$`),
  new RegExp(`^describe the ${JOB_NAME} job$`),
];

const JOB_HI: RegExp[] = [
  new RegExp(`^gitlab ka ${JOB_NAME} job samjhao$`),
  new RegExp(`^gitlab ke ${JOB_NAME} job ko samjhao$`),
  new RegExp(`^gitlab का ${JOB_NAME} job समझाओ$`),
  new RegExp(`^${JOB_NAME} job kya karta hai$`),
  new RegExp(`^${JOB_NAME} job samjhao$`),
  new RegExp(`^${JOB_NAME} job क्या करता है$`),
  new RegExp(`^${JOB_NAME} job समझाओ$`),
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
]);

export function parseGitlabCiPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // "help with gitlab" belongs to help, not here.
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as
  // unknown, never read as the command they negate. Only
  // refuse when the negation is aimed at this reader; a
  // negated neighbour ("do not explain this workflow",
  // "do not run the build job") falls through untouched.
  if (
    (/^(?:do not|don't|dont|never)\b/.test(text) &&
      /\b(?:explain|describe|read|list|summarize|summarise)\b/.test(text) &&
      /\b(?:gitlab|pipeline|job)\b/.test(text) &&
      !/\bworkflow\b/.test(text)) ||
    /\b(?:gitlab ci|gitlab pipeline|gitlab|pipeline)(?: ke| ka| ko)? (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\bjobs? (?:mat|nahi|nahin) (?:samjhao|batao)\b/.test(text) ||
    ((/gitlab|pipeline|गिटलैब|पाइपलाइन/.test(text) ||
      /\bjob\b/.test(text)) &&
      /मत/.test(text) &&
      /समझाओ|बताओ/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainGitlabCi', language: 'en' };
  }
  if (LIST_EN.has(text)) {
    return { type: 'listGitlabJobs', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainGitlabCi', language: 'hi' };
  }
  if (LIST_HI.has(text)) {
    return { type: 'listGitlabJobs', language: 'hi' };
  }
  for (const pattern of JOB_EN) {
    const match = pattern.exec(text);
    if (match && !NOT_A_JOB.has(match[1].split(' ')[0])) {
      return { type: 'explainGitlabJob', job: match[1], language: 'en' };
    }
  }
  for (const pattern of JOB_HI) {
    const match = pattern.exec(text);
    if (match && !NOT_A_JOB.has(match[1].split(' ')[0])) {
      return { type: 'explainGitlabJob', job: match[1], language: 'hi' };
    }
  }
  return undefined;
}
