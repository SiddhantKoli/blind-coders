/**
 * .gitattributes reader voice phrases — pure TypeScript, no VS
 * Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason gitignorePhrase.ts
 * exists). The parser calls this right after the gitignore
 * checker, well before the ask-codebase catch-all, so "how does
 * git treat this file" is an attributes question while "is this
 * file ignored" stays with gitignore, "explain this file" stays
 * with the file explainer, and "is this file binary" is not
 * claimed here at all.
 *
 * Exact phrases only. Negations are refused outright.
 * Hindi/Hinglish asks are answered in Hindi (Devanagari).
 */

import type { Intent } from './parser';

const KEYWORD =
  /\bgit ?attributes\b|\battributes\b|\bgit lfs\b|\blfs\b|how does git treat|how will git treat|git kaise treat|git कैसे treat|गिटएट्रिब्यूट्स|एट्रिब्यूट्स/;

const FILE_EN = new Set([
  'what attributes does this file have',
  'what git attributes does this file have',
  'what attributes apply to this file',
  'which attributes apply to this file',
  'what are the attributes of this file',
  'how does git treat this file',
  'how will git treat this file',
  'how is this file treated by git',
  'what does gitattributes say about this file',
  'does git treat this file as binary',
  'does git treat this file as text',
  'is this file in git lfs',
  'is this file tracked by git lfs',
]);

const FILE_HI = new Set([
  'is file ko git kaise treat karta hai',
  'git is file ko kaise treat karta hai',
  'is file ke attributes batao',
  'is file par kaun se attributes lagte hain',
  'is file par kaunse attributes lagte hain',
  'kya yeh file git lfs mein hai',
  'kya is file par lfs lagta hai',
  'इस file को git कैसे treat करता है',
  'git इस file को कैसे treat करता है',
  'इस file के attributes बताओ',
  'इस file पर कौन से attributes लगते हैं',
  'क्या यह file git lfs में है',
]);

const EXPLAIN_EN = new Set([
  'explain the gitattributes file',
  'explain this gitattributes',
  'explain gitattributes',
  'explain the gitattributes',
  'what is in gitattributes',
  "what's in gitattributes",
  'what is in the gitattributes file',
  'what does gitattributes do',
  'read gitattributes',
  'read the gitattributes file',
  'show gitattributes',
  'gitattributes summary',
  'check gitattributes',
]);

const EXPLAIN_HI = new Set([
  'gitattributes samjhao',
  'gitattributes mein kya hai',
  'gitattributes me kya hai',
  'gitattributes batao',
  'gitattributes padho',
  'gitattributes समझाओ',
  'gitattributes में क्या है',
  'gitattributes बताओ',
]);

const LFS_EN = new Set([
  'which files use git lfs',
  'which files use lfs',
  'what files use git lfs',
  'what files are in git lfs',
  'which files are in git lfs',
  'which patterns use git lfs',
  'what patterns use git lfs',
  'list lfs patterns',
  'list git lfs patterns',
  'what is tracked by git lfs',
  'which files are tracked by git lfs',
]);

const LFS_HI = new Set([
  'kaun si files git lfs use karti hain',
  'kaunsi files git lfs use karti hain',
  'kaun si files lfs use karti hain',
  'lfs wali files batao',
  'git lfs wali files batao',
  'kaun se patterns lfs use karte hain',
  'कौन सी files git lfs use करती हैं',
  'कौनसी files git lfs use करती हैं',
  'lfs वाली files बताओ',
]);

export function parseGitattributesPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all spellings: refused as unknown, never
  // read as the command they negate.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\b(?:gitattributes|attributes|lfs) (?:mat|nahi|nahin) (?:batao|bolo|padho|samjhao)\b/.test(
      text,
    ) ||
    /^(?:mat|nahi|nahin)\b.*\b(?:gitattributes|attributes|lfs)\b/.test(text) ||
    /मत/.test(text)
  ) {
    return { type: 'unknown', raw };
  }

  if (FILE_EN.has(text)) {
    return { type: 'gitattributesFile', language: 'en' };
  }
  if (FILE_HI.has(text)) {
    return { type: 'gitattributesFile', language: 'hi' };
  }
  if (EXPLAIN_EN.has(text)) {
    return { type: 'gitattributesExplain', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'gitattributesExplain', language: 'hi' };
  }
  if (LFS_EN.has(text)) {
    return { type: 'gitattributesLfs', language: 'en' };
  }
  if (LFS_HI.has(text)) {
    return { type: 'gitattributesLfs', language: 'hi' };
  }
  return undefined;
}
