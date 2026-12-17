/**
 * Code complexity reader voice phrases — pure TypeScript,
 * no VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * workflowPlanPhrase.ts exists). The parser calls this
 * before the ask-codebase catch-all, so "how complex is
 * this file" is measured, never a codebase question.
 *
 * Exact phrases only, in English, Hinglish and Devanagari
 * Hindi; Hindi and Hinglish asks are answered in Hindi
 * (Devanagari). Neighbours keep their intents: "explain
 * this file" / "describe this file" (describeFile),
 * "explain this function" (the AI explain), the
 * listening-budget summary phrases and the workflow
 * planner phrases contain no complexity wording and match
 * nothing here. Negations are refused outright as
 * unknown, never read as the command they negate.
 */

import type { Intent } from './parser';

const FILE_EN = new Set([
  'explain complexity of this file',
  'explain the complexity of this file',
  'explain file complexity',
  'how complex is this file',
  'how complex is this code',
  'complexity of this file',
  'what is the complexity of this file',
  'file complexity',
  'code complexity',
  'complexity report',
  'check complexity of this file',
  'explain complexity of this code',
]);

const WORST_EN = new Set([
  'what is the most complex function here',
  'what is the most complex function',
  'most complex function',
  'which function is the most complex',
  'which function is most complex',
  'which is the most complex function here',
  'which is the most complex function',
  'show me the most complex function',
  'find the most complex function',
]);

const LIST_EN = new Set([
  'list complex functions',
  'list the complex functions',
  'show complex functions',
  'which functions are complex',
  'list complicated functions',
]);

const FILE_HI = new Set([
  'is file ki complexity batao',
  'is file ki complexity samjhao',
  'file kitni complex hai',
  'ye file kitni complex hai',
  'is code ki complexity batao',
  'complexity batao',
  'इस file की complexity बताओ',
  'इस code की complexity बताओ',
  'यह file कितनी complex है',
  'complexity बताओ',
  'इस फ़ाइल की जटिलता बताओ',
  'फ़ाइल कितनी जटिल है',
]);

const WORST_HI = new Set([
  'sabse complex function kaun sa hai',
  'sabse complex function batao',
  'is file ka sabse complex function batao',
  'सबसे complex function कौन सा है',
  'सबसे complex function बताओ',
  'सबसे जटिल function बताओ',
]);

const LIST_HI = new Set([
  'complex functions batao',
  'complex functions ki list batao',
  'kaun se functions complex hain',
  'complex functions बताओ',
  'जटिल functions की सूची बताओ',
  'कौन से functions complex हैं',
]);

// 'complicated' must be here too: LIST_EN advertises "list
// complicated functions", which the narrower gate made a
// dead phrase (audit36 cross-feature check).
const KEYWORD = /complex|complicated|जटिल/;

function matchSet(text: string): Intent | undefined {
  if (FILE_EN.has(text)) {
    return { type: 'complexityFile', language: 'en' };
  }
  if (WORST_EN.has(text)) {
    return { type: 'complexityWorst', language: 'en' };
  }
  if (LIST_EN.has(text)) {
    return { type: 'complexityList', language: 'en' };
  }
  if (FILE_HI.has(text)) {
    return { type: 'complexityFile', language: 'hi' };
  }
  if (WORST_HI.has(text)) {
    return { type: 'complexityWorst', language: 'hi' };
  }
  if (LIST_HI.has(text)) {
    return { type: 'complexityList', language: 'hi' };
  }
  return undefined;
}

export function parseComplexityPhrase(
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
  // never read as the command they negate. Only refuse
  // when the negation targets a complexity phrase; other
  // negated commands keep their own path.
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
