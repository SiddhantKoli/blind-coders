/**
 * pre-commit config reader voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason gitlabCiPhrase.ts
 * exists). The parser calls this before the ask-codebase
 * catch-all, because "what does this pre-commit config do"
 * would otherwise be swallowed by its "what does … do" rule,
 * and well before the git phrases, so "what hooks run on
 * commit" is never read as a commit message.
 *
 * Exact phrases only, and every one names pre-commit, its
 * config, or hooks running on commit, so neighbours keep
 * their intents: "what changed" and "commit with message fix
 * hooks" stay git, "explain this file" stays the file summary,
 * "what keys are here" stays JSON/YAML navigation, and
 * "explain this pre-commit config with ai" is left for the AI
 * phrases. Negations are refused outright. Hindi/Hinglish asks
 * are answered in Hindi, hook ids staying as written.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this pre-commit config',
  'explain the pre-commit config',
  'explain pre-commit config',
  'explain this precommit config',
  'explain the precommit config',
  'explain precommit config',
  'explain this pre commit config',
  'explain pre commit config',
  'explain this pre-commit',
  'explain the pre-commit',
  'explain pre-commit',
  'explain precommit',
  'describe this pre-commit config',
  'describe the pre-commit config',
  'read this pre-commit config',
  'read the pre-commit config',
  'what does this pre-commit config do',
  'what is in this pre-commit config',
  'pre-commit config summary',
  'summarize this pre-commit config',
  'summarise this pre-commit config',
  'how many pre-commit repos are there',
  'how many repos are in this pre-commit config',
]);

const LIST_EN = new Set([
  'list pre-commit hooks',
  'list the pre-commit hooks',
  'list precommit hooks',
  'list pre commit hooks',
  'list hooks in this pre-commit config',
  'list the hooks in this pre-commit config',
  'what hooks are in this pre-commit config',
  'which hooks are in this pre-commit config',
  'what are the pre-commit hooks',
  'how many pre-commit hooks are there',
  'how many hooks are in this pre-commit config',
  'pre-commit hooks',
]);

const COMMIT_EN = new Set([
  'what hooks run on commit',
  'which hooks run on commit',
  'what hooks run at commit',
  'which hooks run at commit',
  'what pre-commit hooks run on commit',
  'which pre-commit hooks run on commit',
  'what hooks run when i commit',
  'which hooks run when i commit',
  'hooks that run on commit',
  'what runs on commit',
]);

const EXPLAIN_HI = new Set([
  'pre-commit config samjhao',
  'precommit config samjhao',
  'pre commit config samjhao',
  'yeh pre-commit config samjhao',
  'ye pre-commit config samjhao',
  'is pre-commit config ko samjhao',
  'pre-commit samjhao',
  'precommit samjhao',
  'pre-commit config batao',
  'pre-commit batao',
  'pre-commit config samjha do',
  'यह pre-commit समझाओ',
  'यह pre-commit config समझाओ',
  'pre-commit config समझाओ',
  'pre-commit समझाओ',
  'इस pre-commit config को समझाओ',
  'यह प्री-कमिट समझाओ',
  'प्री-कमिट config समझाओ',
]);

const LIST_HI = new Set([
  'pre-commit hooks batao',
  'precommit hooks batao',
  'pre commit hooks batao',
  'pre-commit ke hooks batao',
  'is pre-commit config mein kaun se hooks hain',
  'is pre-commit config mein kaunse hooks hain',
  'pre-commit mein kitne hooks hain',
  'pre-commit config mein kitne hooks hain',
  'pre-commit hooks बताओ',
  'pre-commit के hooks बताओ',
  'इस pre-commit config में कौन से hooks हैं',
]);

const COMMIT_HI = new Set([
  'commit par kaun se hooks chalte hain',
  'commit par kaunse hooks chalte hain',
  'commit pe kaun se hooks chalte hain',
  'commit par kaun se hooks chalenge',
  'pre-commit ke kaun se hooks commit par chalte hain',
  'commit par kaun se pre-commit hooks chalte hain',
  'commit पर कौन से hooks चलते हैं',
  'commit पर कौनसे hooks चलते हैं',
  'commit पर कौन से hooks चलेंगे',
]);

/** pre-commit, its hooks, or hooks on commit is named at all. */
const KEYWORD = /pre-?commit|pre commit|\bhooks?\b|प्री-कमिट/;

export function parsePrecommitPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // "help with pre-commit" / "help with hooks" belong to help.
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as
  // unknown, never read as the command they negate. Only
  // refuse when the negation is aimed at this reader; a
  // negated neighbour ("do not explain this file", "do not
  // run the hooks") falls through untouched.
  if (
    (/^(?:do not|don't|dont|never)\b/.test(text) &&
      /\b(?:explain|describe|read|list|summarize|summarise|tell|show)\b/.test(
        text,
      ) &&
      /(?:pre-?commit|pre commit|\bhooks?\b)/.test(text)) ||
    /(?:pre-?commit|pre commit)(?: config| hooks| ke hooks)? (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\bhooks (?:mat|nahi|nahin) (?:samjhao|batao)\b/.test(text) ||
    /\bcommit (?:par|pe) (?:kaun se |kaunse )?hooks (?:mat|nahi|nahin) batao\b/.test(
      text,
    ) ||
    ((/pre-?commit|प्री-कमिट/.test(text) || /\bhooks\b/.test(text)) &&
      /मत/.test(text) &&
      /समझाओ|बताओ/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainPrecommitConfig', language: 'en' };
  }
  if (LIST_EN.has(text)) {
    return { type: 'listPrecommitHooks', language: 'en' };
  }
  if (COMMIT_EN.has(text)) {
    return { type: 'precommitHooksOnCommit', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainPrecommitConfig', language: 'hi' };
  }
  if (LIST_HI.has(text)) {
    return { type: 'listPrecommitHooks', language: 'hi' };
  }
  if (COMMIT_HI.has(text)) {
    return { type: 'precommitHooksOnCommit', language: 'hi' };
  }
  return undefined;
}
