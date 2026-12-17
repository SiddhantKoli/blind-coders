/**
 * CircleCI config reader voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * gitlabCiPhrase.ts exists). The parser calls this before
 * the GitLab CI phrases and the ask-codebase catch-all,
 * because "explain the circleci build job" would otherwise
 * be read by the GitLab reader as a job called "circleci
 * build", and "what does the build job do in circleci"
 * swallowed by the catch-all's "what does … do" rule.
 *
 * Exact phrases only, and every one names circleci or
 * circle ci, so neighbours keep their intents: the bare
 * "explain this pipeline" and "what does the build job do"
 * stay the GitLab CI reader (it owned them first; the bare
 * job forms are never claimed here), "explain this
 * workflow" and "what jobs are in this workflow" stay the
 * GitHub Actions reader, "list gitlab jobs", "list azure
 * jobs" and "list jenkins stages" stay theirs, "explain
 * this file" stays the file summary, "what keys are here"
 * stays JSON/YAML navigation, and "explain this circleci
 * config with ai" is left for the AI phrases. Negations are
 * refused outright. Hindi/Hinglish asks are answered in
 * Hindi, job names staying as written.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this circleci config',
  'explain the circleci config',
  'explain circleci config',
  'explain this circleci',
  'explain the circleci',
  'explain circleci',
  'explain this circle ci config',
  'explain the circle ci config',
  'explain circle ci config',
  'explain this circle ci',
  'explain circle ci',
  'describe this circleci config',
  'describe the circleci config',
  'describe this circleci',
  'read this circleci config',
  'read the circleci config',
  'read this circleci',
  'what does this circleci config do',
  'what does this circleci do',
  'what is in this circleci config',
  'what is in the circleci config',
  'circleci config summary',
  'circleci summary',
  'summarize this circleci config',
  'summarise this circleci config',
  'summarize this circleci',
  'summarise this circleci',
  'what workflows are in this circleci config',
  'what are the workflows in this circleci config',
  'list circleci workflows',
  'circleci workflows',
]);

const LIST_EN = new Set([
  'list circleci jobs',
  'list the circleci jobs',
  'list circle ci jobs',
  'list jobs in this circleci config',
  'list the jobs in this circleci config',
  'list jobs in circleci',
  'what jobs are in this circleci config',
  'which jobs are in this circleci config',
  'what jobs are in circleci',
  'what are the circleci jobs',
  'how many circleci jobs are there',
  'how many jobs are in this circleci config',
  'how many jobs are in circleci',
  'circleci jobs',
  'circle ci jobs',
]);

const EXPLAIN_HI = new Set([
  'circleci config samjhao',
  'yeh circleci config samjhao',
  'ye circleci config samjhao',
  'is circleci config ko samjhao',
  'circleci samjhao',
  'yeh circleci samjhao',
  'ye circleci samjhao',
  'circle ci config samjhao',
  'circleci config batao',
  'circleci batao',
  'circleci config samjha do',
  'यह circleci समझाओ',
  'यह circleci config समझाओ',
  'circleci समझाओ',
  'circleci config समझाओ',
  'इस circleci config को समझाओ',
  'यह सर्कल ci समझाओ',
  'सर्कल ci config समझाओ',
]);

const LIST_HI = new Set([
  'circleci jobs batao',
  'circleci ke jobs batao',
  'circleci config ke jobs batao',
  'is circleci config mein kaun se jobs hain',
  'is circleci config mein kaunse jobs hain',
  'circleci mein kaun se jobs hain',
  'circleci mein kitne jobs hain',
  'circleci config mein kitne jobs hain',
  'circleci jobs बताओ',
  'circleci के jobs बताओ',
  'circleci config के jobs बताओ',
  'इस circleci config में कौन से jobs हैं',
  'circleci में कितने jobs हैं',
]);

/** CircleCI is named at all, in any of the spellings. */
const KEYWORD = /\bcircle ?ci\b|सर्कल ci/;

/**
 * Job names as spoken: words with CircleCI's usual
 * characters. The capture is lazy so "what does the deploy
 * production job do in circleci" keeps both words.
 */
const JOB_NAME = '([a-z0-9._][a-z0-9._%/-]*(?: [a-z0-9._%/-]+)*?)';

const JOB_EN: RegExp[] = [
  new RegExp(`^what does the ${JOB_NAME} job do in circle ?ci$`),
  new RegExp(`^what does the circle ?ci ${JOB_NAME} job do$`),
  new RegExp(`^explain the circle ?ci ${JOB_NAME} job$`),
  new RegExp(`^describe the circle ?ci ${JOB_NAME} job$`),
  new RegExp(`^explain the ${JOB_NAME} job in circle ?ci$`),
  new RegExp(`^what does circle ?ci job ${JOB_NAME} do$`),
  new RegExp(`^explain circle ?ci job ${JOB_NAME}$`),
];

const JOB_HI: RegExp[] = [
  new RegExp(`^circle ?ci ka ${JOB_NAME} job samjhao$`),
  new RegExp(`^circle ?ci ke ${JOB_NAME} job ko samjhao$`),
  new RegExp(`^circle ?ci का ${JOB_NAME} job समझाओ$`),
  new RegExp(`^circle ?ci mein ${JOB_NAME} job kya karta hai$`),
  new RegExp(`^${JOB_NAME} job circle ?ci mein kya karta hai$`),
  new RegExp(`^circle ?ci ${JOB_NAME} job kya karta hai$`),
  new RegExp(`^circle ?ci ${JOB_NAME} job samjhao$`),
  new RegExp(`^circle ?ci ${JOB_NAME} job क्या करता है$`),
  new RegExp(`^circle ?ci ${JOB_NAME} job समझाओ$`),
];

/** Captures that are really a neighbour, not a job name. */
const NOT_A_JOB = new Set([
  'this',
  'the',
  'workflow',
  'github',
  'actions',
  'gitlab',
  'azure',
  'jenkins',
  'pipeline',
  'ci',
  'circleci',
  'circle',
  'config',
]);

export function parseCircleCiPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // "help with circleci" belongs to help, not here.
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
      /\bcircle ?ci\b/.test(text)) ||
    /\bcircle ?ci(?: config)?(?: ke| ka| ko)? (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\bcircle ?ci (?:jobs?|job) (?:mat|nahi|nahin) (?:samjhao|batao)\b/.test(
      text,
    ) ||
    /\bcircle ?ci ka [a-z0-9._%/-]+(?: [a-z0-9._%/-]+)*? job (?:mat|nahi|nahin) samjhao\b/.test(
      text,
    ) ||
    ((/circle ?ci|सर्कल ci/.test(text)) &&
      /मत/.test(text) &&
      /समझाओ|बताओ/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainCircleCi', language: 'en' };
  }
  if (LIST_EN.has(text)) {
    return { type: 'listCircleCiJobs', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainCircleCi', language: 'hi' };
  }
  if (LIST_HI.has(text)) {
    return { type: 'listCircleCiJobs', language: 'hi' };
  }
  for (const pattern of JOB_EN) {
    const match = pattern.exec(text);
    if (match && !NOT_A_JOB.has(match[1].split(' ')[0])) {
      return { type: 'explainCircleCiJob', job: match[1], language: 'en' };
    }
  }
  for (const pattern of JOB_HI) {
    const match = pattern.exec(text);
    if (match && !NOT_A_JOB.has(match[1].split(' ')[0])) {
      return { type: 'explainCircleCiJob', job: match[1], language: 'hi' };
    }
  }
  return undefined;
}
