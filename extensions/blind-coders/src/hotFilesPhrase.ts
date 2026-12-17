/**
 * Hot-files / churn voice phrases — pure TypeScript, no VS
 * Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason envUsagePhrase.ts
 * exists). The parser calls this before the ask-codebase
 * catch-all, so "which files change the most" is read from
 * git history, never a codebase question.
 *
 * Exact phrases only, in English, Hinglish and Devanagari
 * Hindi; Hindi and Hinglish asks are answered in Hindi
 * (Devanagari). Neighbours keep their intents: git history
 * ("last commits", "commit history", "show git log"), the
 * diff-risk reader ("which files changed the most" — past
 * tense, the uncommitted diff, not history), release notes
 * ("draft release notes", "what changed since the last
 * release") and "workspace summary" carry no hot/churn/
 * together wording and match nothing here. Negations are
 * refused outright as unknown, never read as the command
 * they negate.
 */

import type { Intent } from './parser';

const FILES_EN = new Set([
  'which files change the most',
  'what files change the most',
  'which file changes the most',
  'which files change most often',
  'what files change most often',
  'which files are changed most often',
  'hot files in this repo',
  'hot files in this repository',
  'what are the hot files',
  'which are the hot files',
  'hot files',
  'list hot files',
  'show hot files',
  'where is change concentrated',
  'where is the change concentrated',
  'file churn in this repo',
  'what is the file churn',
]);

const FOLDERS_EN = new Set([
  'which folders change the most',
  'what folders change the most',
  'which folder changes the most',
  'which folders change most often',
  'which directories change the most',
  'hot folders in this repo',
  'what are the hot folders',
  'which are the hot folders',
  'hot folders',
  'list hot folders',
]);

const TOGETHER_EN = new Set([
  'what files change together',
  'which files change together',
  'which files are changed together',
  'what files are changed together',
  'files that change together',
  'which files always change together',
  'what files always change together',
  'co changing files',
  'co-changing files',
]);

const FILES_HI = new Set([
  'kaun si files sabse zyada badalti hain',
  'kaunsi files sabse zyada badalti hain',
  'sabse zyada badalne wali files batao',
  'is repo ki hot files batao',
  'hot files batao',
  'कौन सी files सबसे ज़्यादा बदलती हैं',
  'सबसे ज़्यादा बदलने वाली files बताओ',
  'इस repo की hot files बताओ',
  'hot files बताओ',
]);

const FOLDERS_HI = new Set([
  'kaun se folders sabse zyada badalte hain',
  'sabse zyada badalne wale folders batao',
  'hot folders batao',
  'कौन से folders सबसे ज़्यादा बदलते हैं',
  'सबसे ज़्यादा बदलने वाले folders बताओ',
  'hot folders बताओ',
]);

const TOGETHER_HI = new Set([
  'kaun si files saath badalti hain',
  'kaunsi files saath badalti hain',
  'saath badalne wali files batao',
  'कौन सी files साथ बदलती हैं',
  'साथ बदलने वाली files बताओ',
]);

/** Hot/churn wording: without it, a phrase is a neighbour's. */
const KEYWORD =
  /\b(?:hot files|hot folders|change the most|changes the most|change most often|changed most often|change together|changed together|co[ -]changing|churn|concentrated|badalti|badalte|badalne)\b|बदलती|बदलते|बदलने/;

function matchSet(text: string): Intent | undefined {
  if (FILES_EN.has(text)) {
    return { type: 'hotFiles', language: 'en' };
  }
  if (FOLDERS_EN.has(text)) {
    return { type: 'hotFolders', language: 'en' };
  }
  if (TOGETHER_EN.has(text)) {
    return { type: 'coChangeFiles', language: 'en' };
  }
  if (FILES_HI.has(text)) {
    return { type: 'hotFiles', language: 'hi' };
  }
  if (FOLDERS_HI.has(text)) {
    return { type: 'hotFolders', language: 'hi' };
  }
  if (TOGETHER_HI.has(text)) {
    return { type: 'coChangeFiles', language: 'hi' };
  }
  return undefined;
}

export function parseHotFilesPhrase(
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
  // never read as the command they negate. Only phrases
  // carrying hot/churn wording are claimed, so a negated
  // neighbour ("do not draft release notes") keeps its path.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\bmat\b/.test(text) ||
    /मत/.test(text) ||
    /\b(?:nahi|nahin) (?:batao|sunao)\b/.test(text) ||
    /नहीं (?:बताओ|सुनाओ)/.test(text)
  ) {
    return { type: 'unknown', raw };
  }
  return matchSet(text);
}
