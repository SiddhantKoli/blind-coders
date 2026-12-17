/**
 * Jenkinsfile reader voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * azurePhrase.ts exists). The parser calls this before the
 * Azure and GitLab CI phrases and the ask-codebase
 * catch-all, because "what does the build stage do" would
 * otherwise be swallowed by the catch-all's "what does …
 * do" rule.
 *
 * Exact phrases only. Explain and list phrases name jenkins
 * or the jenkinsfile; the stage question may be bare ("what
 * does the build stage do") because no other reader owns
 * "stage" — neighbours keep their intents: "explain this
 * pipeline" and "what does the build job do" stay the
 * GitLab CI reader (it owned the bare pipeline and job
 * forms first), "explain this azure pipeline" and "list
 * azure stages" stay Azure, "explain this workflow" stays
 * GitHub Actions, "explain this file" stays the file
 * summary, "what keys are here" stays JSON/YAML
 * navigation, and "explain this jenkinsfile with ai" is
 * left for the AI phrases. A stage name starting with a
 * neighbour's keyword (azure, gitlab, …) is never claimed.
 * Negations are refused outright. Hindi/Hinglish asks are
 * answered in Hindi, stage names staying as written.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this jenkinsfile',
  'explain the jenkinsfile',
  'explain jenkinsfile',
  'explain this jenkins file',
  'explain the jenkins file',
  'explain this jenkins pipeline',
  'explain the jenkins pipeline',
  'explain jenkins pipeline',
  'describe this jenkinsfile',
  'describe the jenkinsfile',
  'describe this jenkins pipeline',
  'read this jenkinsfile',
  'read the jenkinsfile',
  'what does this jenkinsfile do',
  'what does this jenkins pipeline do',
  'what is in this jenkinsfile',
  'jenkinsfile summary',
  'jenkins pipeline summary',
  'summarize this jenkinsfile',
  'summarise this jenkinsfile',
  'summarize this jenkins pipeline',
  'summarise this jenkins pipeline',
]);

const LIST_EN = new Set([
  'list jenkins stages',
  'list the jenkins stages',
  'jenkins stages',
  'list stages in this jenkinsfile',
  'list the stages in this jenkinsfile',
  'what stages are in this jenkinsfile',
  'what are the stages in this jenkinsfile',
  'what stages does this jenkinsfile have',
  'what stages are in this jenkins pipeline',
  'what are the jenkins stages',
  'which stages are in this jenkinsfile',
  'how many jenkins stages are there',
  'how many stages are in this jenkinsfile',
]);

const EXPLAIN_HI = new Set([
  'jenkinsfile samjhao',
  'yeh jenkinsfile samjhao',
  'ye jenkinsfile samjhao',
  'is jenkinsfile ko samjhao',
  'jenkins pipeline samjhao',
  'yeh jenkins pipeline samjhao',
  'is jenkins pipeline ko samjhao',
  'jenkinsfile batao',
  'jenkinsfile samjha do',
  'यह jenkinsfile समझाओ',
  'jenkinsfile समझाओ',
  'यह jenkins pipeline समझाओ',
  'jenkins pipeline समझाओ',
  'इस jenkinsfile को समझाओ',
  'यह जेनकिंस पाइपलाइन समझाओ',
  'जेनकिंस पाइपलाइन समझाओ',
  'यह जेनकिंसफाइल समझाओ',
]);

const LIST_HI = new Set([
  'jenkins stages batao',
  'jenkins ke stages batao',
  'jenkinsfile ke stages batao',
  'is jenkinsfile mein kaun se stages hain',
  'is jenkinsfile mein kaunse stages hain',
  'jenkinsfile mein kitne stages hain',
  'jenkins stages बताओ',
  'jenkins के stages बताओ',
  'jenkinsfile के stages बताओ',
  'इस jenkinsfile में कौन से stages हैं',
]);

/** Jenkins is named at all, in any of the spellings. */
const KEYWORD = /\bjenkins(?:file)?\b|जेनकिंस/;

/**
 * Stage names as spoken: words with Jenkins's usual
 * characters. The capture is lazy so "what does the deploy
 * production stage do" keeps both words.
 */
const STAGE_NAME = '([a-z0-9._][a-z0-9._%/-]*(?: [a-z0-9._%/-]+)*?)';

const STAGE_EN: RegExp[] = [
  new RegExp(`^what does the jenkins ${STAGE_NAME} stage do$`),
  new RegExp(`^what does the ${STAGE_NAME} stage do$`),
  new RegExp(`^explain the jenkins ${STAGE_NAME} stage$`),
  new RegExp(`^explain the ${STAGE_NAME} stage$`),
  new RegExp(`^describe the jenkins ${STAGE_NAME} stage$`),
  new RegExp(`^describe the ${STAGE_NAME} stage$`),
  new RegExp(`^what does jenkins stage ${STAGE_NAME} do$`),
  new RegExp(`^explain jenkins stage ${STAGE_NAME}$`),
];

const STAGE_HI: RegExp[] = [
  new RegExp(`^jenkins ka ${STAGE_NAME} stage samjhao$`),
  new RegExp(`^jenkins ke ${STAGE_NAME} stage ko samjhao$`),
  new RegExp(`^jenkins का ${STAGE_NAME} stage समझाओ$`),
  new RegExp(`^jenkins ${STAGE_NAME} stage kya karta hai$`),
  new RegExp(`^jenkins ${STAGE_NAME} stage samjhao$`),
  new RegExp(`^jenkins ${STAGE_NAME} stage क्या करता है$`),
  new RegExp(`^jenkins ${STAGE_NAME} stage समझाओ$`),
  new RegExp(`^${STAGE_NAME} stage kya karta hai$`),
  new RegExp(`^${STAGE_NAME} stage क्या करता है$`),
];

/** Captures that are really a neighbour, not a stage name. */
const NOT_A_STAGE = new Set([
  'this',
  'the',
  'workflow',
  'github',
  'actions',
  'gitlab',
  'azure',
  'pipeline',
  'ci',
  'jenkins',
  'job',
]);

export function parseJenkinsPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text) && !/\bstage\b/.test(text)) {
    return undefined;
  }
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // "help with jenkins" belongs to help, not here.
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as
  // unknown, never read as the command they negate. Only
  // refuse when the negation is aimed at this reader; a
  // negated neighbour ("do not explain this pipeline",
  // "do not run the build job") falls through untouched.
  if (
    (/^(?:do not|don't|dont|never)\b/.test(text) &&
      /\b(?:explain|describe|read|list|summarize|summarise)\b/.test(text) &&
      (/\bjenkins(?:file)?\b/.test(text) ||
        /\b[a-z0-9._%/-]+ stage\b/.test(text))) ||
    /\bjenkins(?:file| pipeline)?(?: ke| ka| ko)? (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\bjenkins stages? (?:mat|nahi|nahin) (?:samjhao|batao)\b/.test(text) ||
    /\b[a-z0-9._%/-]+ stage (?:mat|nahi|nahin) (?:samjhao|batao)\b/.test(
      text,
    ) ||
    ((/jenkins|जेनकिंस/.test(text) || /\bstage\b/.test(text)) &&
      /मत/.test(text) &&
      /समझाओ|बताओ/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainJenkinsfile', language: 'en' };
  }
  if (LIST_EN.has(text)) {
    return { type: 'listJenkinsStages', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainJenkinsfile', language: 'hi' };
  }
  if (LIST_HI.has(text)) {
    return { type: 'listJenkinsStages', language: 'hi' };
  }
  for (const pattern of STAGE_EN) {
    const match = pattern.exec(text);
    if (match && !NOT_A_STAGE.has(match[1].split(' ')[0])) {
      return { type: 'explainJenkinsStage', stage: match[1], language: 'en' };
    }
  }
  for (const pattern of STAGE_HI) {
    const match = pattern.exec(text);
    if (match && !NOT_A_STAGE.has(match[1].split(' ')[0])) {
      return { type: 'explainJenkinsStage', stage: match[1], language: 'hi' };
    }
  }
  return undefined;
}
