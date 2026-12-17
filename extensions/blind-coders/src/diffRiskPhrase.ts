/**
 * Diff risk review voice phrases — pure TypeScript, no VS
 * Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * errorMemoryPhrase.ts exists). The parser calls this
 * before the ask-codebase catch-all, so "is it safe to
 * commit" is a risk review, never a codebase question.
 *
 * Only exact phrases match. Neighbours keep their intents:
 * "git status", "what changed", "diff summary", "review
 * my changes" (the hunk walkthrough), "compare this file
 * with clipboard", the workflow planner's "review before
 * committing", and commit phrases ("commit this") match
 * nothing here. Negations are refused outright as unknown.
 * Hindi and Hinglish asks are answered in Hindi
 * (Devanagari). Review only: these intents never commit,
 * stage, or modify anything.
 */

import type { Intent } from './parser';

const REVIEW_EN = new Set([
  'review my changes for risks',
  'review my changes for risk',
  'review changes for risks',
  'review my diff for risks',
  'check my changes for risks',
  'check my diff for risks',
  'is it safe to commit',
  'is it safe to commit my changes',
  'is my diff safe to commit',
  'are my changes safe to commit',
  'diff risk review',
  'review diff risks',
]);

const REVIEW_HI = new Set([
  'kya commit karna safe hai',
  'mere changes risk ke liye review karo',
  'mere changes ki risk review karo',
  'क्या commit करना safe है',
  'मेरे changes की risk review करो',
  'मेरे changes को risk के लिए review करो',
]);

const FLAGS_EN = new Set([
  'what risky things are in my changes',
  'what risks are in my changes',
  'what is risky in my changes',
  'what risky things are in my diff',
  'list risks in my changes',
  'list risky things in my changes',
  'any risks in my changes',
  'any risky things in my changes',
]);

const FLAGS_HI = new Set([
  'mere changes mein kya risky hai',
  'mere changes me kya risky hai',
  'changes mein kya risky hai',
  'मेरे changes में क्या risky है',
  'changes में क्या risky है',
]);

const BIGGEST_EN = new Set([
  'which files changed the most',
  'which file changed the most',
  'what files changed the most',
  'biggest changed files',
  'which files have the biggest changes',
]);

const BIGGEST_HI = new Set([
  'kaunsi files sabse zyada badli hain',
  'kaun si files sabse zyada badli hain',
  'sabse zyada badli files batao',
  'कौन सी files सबसे ज़्यादा बदली हैं',
  'सबसे ज़्यादा बदली files बताओ',
]);

function isOurPhrase(text: string): boolean {
  return (
    REVIEW_EN.has(text) ||
    REVIEW_HI.has(text) ||
    FLAGS_EN.has(text) ||
    FLAGS_HI.has(text) ||
    BIGGEST_EN.has(text) ||
    BIGGEST_HI.has(text)
  );
}

const KEYWORD =
  /risk|safe to commit|safe hai|changed the most|biggest changed|biggest changes|risky|badli|बदली|safe है/;

export function parseDiffRiskPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all spellings: refused as unknown,
  // never read as the command they negate. Only refuse when
  // the negation targets a diff-risk phrase.
  const negated =
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\bmat\b/.test(text) ||
    /\bnahi\b/.test(text) ||
    /मत|नहीं/.test(text);
  if (negated) {
    const stripped = text
      .replace(/^(?:do not|don't|dont|never)\s+/, '')
      .replace(/\s+mat\b.*$/, '')
      .replace(/\s+मत.*$/, '');
    if (
      isOurPhrase(stripped) ||
      isOurPhrase(text) ||
      /\b(?:review|check)\b.*\b(?:risk|changes|diff)\b/.test(text) ||
      /\bsafe to commit\b/.test(text) ||
      /risky/.test(text) ||
      /changed the most/.test(text) ||
      /badli|बदली/.test(text)
    ) {
      return { type: 'unknown', raw };
    }
    return undefined;
  }
  if (REVIEW_EN.has(text)) {
    return { type: 'diffRiskReview', language: 'en' };
  }
  if (REVIEW_HI.has(text)) {
    return { type: 'diffRiskReview', language: 'hi' };
  }
  if (FLAGS_EN.has(text)) {
    return { type: 'diffRiskFlags', language: 'en' };
  }
  if (FLAGS_HI.has(text)) {
    return { type: 'diffRiskFlags', language: 'hi' };
  }
  if (BIGGEST_EN.has(text)) {
    return { type: 'diffRiskBiggest', language: 'en' };
  }
  if (BIGGEST_HI.has(text)) {
    return { type: 'diffRiskBiggest', language: 'hi' };
  }
  return undefined;
}
