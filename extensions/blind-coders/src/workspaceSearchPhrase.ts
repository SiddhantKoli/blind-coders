/**
 * Workspace-search voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body: that
 * function is at TypeScript's control-flow-analysis size limit
 * (TS2563), the same reason foldPhrase.ts exists. The parser calls
 * this helper beside the fold/hover phrases, before the Hindi
 * exact-phrase tables and the in-file search phrases, so a
 * workspace ask is never read as a file search or an open-file
 * guess — and an in-file ask ("find login in this file") never
 * matches here, because every pattern below names the project,
 * the workspace, or all files explicitly.
 *
 * Hindi and Hinglish asks carry language:'hi' so the answer is
 * spoken back in Hindi, like folding and the project summary.
 * A negated ask ("do not search the project for login", "pure
 * project mein login mat dhundho") matches nothing and falls
 * through to unknown instead of searching anyway.
 */

import { isPlaceholderArg, parseNumber } from './parserHelpers';
import type { Intent } from './parser';

function cleanQuery(raw: string | undefined): string | undefined {
  const query = (raw ?? '').replace(/^["']|["']$/g, '').trim();
  if (
    !query ||
    // Scaffolding left behind by a query-less ask ("search the
    // project for") is not a query.
    ['for', 'the', 'project', 'workspace', 'all files'].includes(query) ||
    isPlaceholderArg(query) ||
    // "find function login in all files" is a symbol jump wearing a
    // scope, not a text search for the words "function login".
    /^(?:function|class|symbol|method)\s/.test(query)
  ) {
    return undefined;
  }
  return query;
}

function searchIntent(
  rawQuery: string | undefined,
  language: 'en' | 'hi',
): Intent | undefined {
  const query = cleanQuery(rawQuery);
  return query ? { type: 'searchWorkspace', text: query, language } : undefined;
}

const ORDINALS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  पहला: 1, पहली: 1, दूसरा: 2, दूसरी: 2, तीसरा: 3, तीसरी: 3,
  चौथा: 4, चौथी: 4, पाँचवाँ: 5, पांचवां: 5,
  pehla: 1, pehli: 1, dusra: 2, dusri: 2, doosra: 2,
  teesra: 3, teesri: 3, chautha: 4, chauthi: 4, paanchva: 5, panchva: 5,
};

function resultNumber(raw: string | undefined): number | undefined {
  const text = (raw ?? '').trim();
  const ordinal = Object.prototype.hasOwnProperty.call(ORDINALS, text)
    ? ORDINALS[text]
    : undefined;
  const number = ordinal ?? parseNumber(text);
  return number !== undefined && number >= 1 ? number : undefined;
}

export function parseWorkspaceSearchPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // Negation first: never search or jump on a "do not" / "mat".
  if (
    /^(?:do not|don't|dont|never)\b.*\b(?:search|find)\b/.test(text) ||
    /\bmat\s+(?:dhundho|dhoondho|khojo|search)\b/.test(text) ||
    /(?:मत|नहीं)\s+(?:ढूंढो|खोजो)$/.test(text) ||
    /^(?:do not|don't|dont|never)\b.*\bsearch result\b/.test(text)
  ) {
    return { type: 'unknown', raw };
  }

  // --- Result navigation, English -------------------------------------
  if (
    text === 'next search result' ||
    text === 'go to next search result' ||
    text === 'go to the next search result'
  ) {
    return { type: 'nextSearchResult', language: 'en' };
  }
  if (
    text === 'previous search result' ||
    text === 'prev search result' ||
    text === 'go to previous search result' ||
    text === 'go to the previous search result'
  ) {
    return { type: 'prevSearchResult', language: 'en' };
  }
  if (text === 'first search result' || text === 'go to first search result') {
    return { type: 'goToSearchResult', edge: 'first', language: 'en' };
  }
  if (text === 'last search result' || text === 'go to last search result') {
    return { type: 'goToSearchResult', edge: 'last', language: 'en' };
  }
  const hindiResultMatch =
    text.match(/^search result\s+(.+?)\s+(?:पर जाओ|par jao)$/) ||
    text.match(/^(?:रिज़ल्ट|परिणाम)\s+(.+?)\s+पर जाओ$/) ||
    text.match(/^(.+?)\s+search result\s+(?:पर जाओ|par jao)$/);
  if (hindiResultMatch) {
    const number = resultNumber(hindiResultMatch[1]);
    if (number !== undefined) {
      return { type: 'goToSearchResult', number, language: 'hi' };
    }
    return { type: 'unknown', raw };
  }

  const resultMatch = text.match(
    /^(?:go to|jump to|open|show)?\s*(?:the\s+)?search result\s+(?:number\s+)?(.+)$/,
  );
  if (resultMatch) {
    const number = resultNumber(resultMatch[1]);
    if (number !== undefined) {
      return { type: 'goToSearchResult', number, language: 'en' };
    }
    return { type: 'unknown', raw };
  }
  const ordinalResultMatch = text.match(
    /^(?:go to|jump to|open|show)\s+(?:the\s+)?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+search result$/,
  );
  if (ordinalResultMatch) {
    return {
      type: 'goToSearchResult',
      number: ORDINALS[ordinalResultMatch[1]],
      language: 'en',
    };
  }

  // --- Result navigation, Hindi / Hinglish ----------------------------
  if (
    text === 'अगला search result' ||
    text === 'अगला रिज़ल्ट' ||
    text === 'अगला परिणाम' ||
    text === 'agla search result' ||
    text === 'agla result'
  ) {
    return { type: 'nextSearchResult', language: 'hi' };
  }
  if (
    text === 'पिछला search result' ||
    text === 'पिछला रिज़ल्ट' ||
    text === 'पिछला परिणाम' ||
    text === 'pichla search result' ||
    text === 'pichhla search result' ||
    text === 'pichla result'
  ) {
    return { type: 'prevSearchResult', language: 'hi' };
  }
  // --- Workspace search, Hindi / Hinglish -----------------------------
  // Scope first ("पूरे प्रोजेक्ट में login ढूंढो", "pure project mein
  // login dhundho", "सारी फ़ाइलों में login खोजो") and query first
  // ("login पूरे प्रोजेक्ट में ढूंढो"). The file-scope forms ("इस
  // फ़ाइल में …", "is file mein …") deliberately do not match.
  const hindiScope =
    '(?:पूरे\\s+प्रोजेक्ट\\s+में|सारे\\s+प्रोजेक्ट\\s+में|वर्कस्पेस\\s+में|' +
    'सारी\\s+(?:फ़ाइलों|फाइलों)\\s+में|सभी\\s+(?:फ़ाइलों|फाइलों)\\s+में|' +
    '(?:pure|poore|poora|saare|sare)\\s+project\\s+mein|workspace\\s+mein|' +
    '(?:saari|sari|sab|sabhi)\\s+files?\\s+mein)';
  const hindiVerb = '(?:ढूंढो|खोजो|सर्च करो|dhundho|dhoondho|khojo|search karo)';
  const hindiScopeFirst = text.match(
    new RegExp(`^${hindiScope}\\s+(.+?)\\s+${hindiVerb}$`),
  );
  if (hindiScopeFirst) {
    return searchIntent(hindiScopeFirst[1], 'hi') ?? { type: 'unknown', raw };
  }
  const hindiQueryFirst = text.match(
    new RegExp(`^(.+?)\\s+${hindiScope}\\s+${hindiVerb}$`),
  );
  if (hindiQueryFirst) {
    return searchIntent(hindiQueryFirst[1], 'hi') ?? { type: 'unknown', raw };
  }

  // --- Workspace search, English --------------------------------------
  // "search the project for login" / "search workspace for login" /
  // "search all files for login".
  const searchScopeFirst = text.match(
    /^search\s+(?:the\s+)?(?:project|workspace|codebase|repo|repository|all\s+(?:the\s+)?files|every\s+file)\s+for\s+(.+)$/,
  );
  if (searchScopeFirst) {
    return searchIntent(searchScopeFirst[1], 'en') ?? { type: 'unknown', raw };
  }
  // "find login in all files" / "search for login in the project" /
  // "find login across the workspace". A trailing "in this file"
  // contradicts the scope and is refused, never guessed between.
  // Plain "in the workspace" keeps its long-standing findAll
  // meaning in searchPhrase.ts; only the project / all-files /
  // across wordings are this feature's.
  const searchScopeLast = text.match(
    /^(?:find|search(?:\s+for)?)\s+(.+?)\s+(?:in\s+(?:the\s+)?(?:project|all\s+(?:the\s+)?files|every\s+file)|across\s+(?:the\s+)?(?:project|workspace|all\s+(?:the\s+)?files))$/,
  );
  if (searchScopeLast) {
    if (/\bin\s+(?:this|the)\s+file\b/.test(searchScopeLast[1])) {
      return { type: 'unknown', raw };
    }
    return searchIntent(searchScopeLast[1], 'en') ?? { type: 'unknown', raw };
  }
  // "search the project login" (no "for"): the scope word is the
  // scaffolding, the rest is the query.
  const searchScopeBare = text.match(
    /^search\s+(?:the\s+)?(?:project|workspace)\s+(.+)$/,
  );
  if (searchScopeBare) {
    return searchIntent(searchScopeBare[1], 'en') ?? { type: 'unknown', raw };
  }

  return undefined;
}
