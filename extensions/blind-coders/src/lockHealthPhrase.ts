/**
 * Dependency lockfile health voice phrases — pure
 * TypeScript, no VS Code dependency. Kept out of
 * parser.ts's parseVoiceCommand body (TS2563 size limit,
 * same reason complexityPhrase.ts exists). The parser
 * calls this before the ask-codebase catch-all, so
 * "explain this lockfile" is read locally, never a
 * codebase question.
 *
 * Exact phrases only, in English, Hinglish and Devanagari
 * Hindi; Hindi and Hinglish asks are answered in Hindi
 * (Devanagari). Neighbours keep their intents: "list
 * dependencies" (package voice), the package.json reader
 * phrases, "explain this version range" (semver) and
 * "explain this license" (license reader) contain no
 * lockfile, duplicate-package or install-script wording
 * and match nothing here. Negations are refused outright
 * as unknown, never read as the command they negate.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this lockfile',
  'explain the lockfile',
  'explain lockfile',
  'explain this dependency lockfile',
  'check this lockfile',
  'check the lockfile',
  'lockfile health',
  'lockfile report',
  'what is in this lockfile',
  'dependency health',
  'explain dependency health',
  'check dependency health',
  'how healthy are my dependencies',
  'how healthy are the dependencies',
]);

const DUPLICATES_EN = new Set([
  'what duplicate packages are there',
  'which packages are duplicated',
  'which dependencies are duplicated',
  'list duplicate packages',
  'show duplicate packages',
  'duplicate packages',
  'are there duplicate packages',
  'list duplicated dependencies',
  'what packages are duplicated',
]);

const SCRIPTS_EN = new Set([
  'which packages run install scripts',
  'what packages run install scripts',
  'which dependencies run install scripts',
  'which packages have install scripts',
  'list install scripts',
  'packages with install scripts',
  'show install script packages',
  'list packages with install scripts',
]);

const EXPLAIN_HI = new Set([
  'lockfile samjhao',
  'is lockfile ko samjhao',
  'lockfile ki health batao',
  'dependency health batao',
  'dependencies kitni healthy hain',
  'lockfile समझाओ',
  'इस lockfile को समझाओ',
  'lockfile की health बताओ',
  'dependency health बताओ',
  'dependencies कितनी healthy हैं',
]);

const DUPLICATES_HI = new Set([
  'duplicate packages kaun se hain',
  'kaun se packages duplicate hain',
  'duplicate packages batao',
  'duplicate packages कौन से हैं',
  'कौन से packages duplicate हैं',
  'duplicate packages बताओ',
  'डुप्लिकेट packages बताओ',
]);

const SCRIPTS_HI = new Set([
  'kaun se packages install script chalate hain',
  'install script wale packages batao',
  'kaun se packages install scripts chalate hain',
  'कौन से packages install script चलाते हैं',
  'install script वाले packages बताओ',
  'इंस्टॉल script वाले packages बताओ',
]);

const KEYWORD =
  /lockfile|duplicate|install scripts?|dependency health|healthy are|kitni healthy|कितनी healthy|डुप्लिकेट|इंस्टॉल script/;

function matchSet(text: string): Intent | undefined {
  if (EXPLAIN_EN.has(text)) {
    return { type: 'lockHealthExplain', language: 'en' };
  }
  if (DUPLICATES_EN.has(text)) {
    return { type: 'lockHealthDuplicates', language: 'en' };
  }
  if (SCRIPTS_EN.has(text)) {
    return { type: 'lockHealthScripts', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'lockHealthExplain', language: 'hi' };
  }
  if (DUPLICATES_HI.has(text)) {
    return { type: 'lockHealthDuplicates', language: 'hi' };
  }
  if (SCRIPTS_HI.has(text)) {
    return { type: 'lockHealthScripts', language: 'hi' };
  }
  return undefined;
}

export function parseLockHealthPhrase(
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
  // never read as the command they negate.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\bmat\b/.test(text) ||
    /मत/.test(text)
  ) {
    const stripped = text
      .replace(/^(?:do not|don't|dont|never)\s+/, '')
      .replace(/\s+mat\b.*$/, '')
      .replace(/\s+मत.*$/, '');
    if (matchSet(stripped) || KEYWORD.test(text)) {
      return { type: 'unknown', raw };
    }
    return undefined;
  }
  return matchSet(text);
}
