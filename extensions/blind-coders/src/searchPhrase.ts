/**
 * Voice-search phrases — pure TypeScript, no VS Code dependency.
 * Kept out of parser.ts's parseVoiceCommand body: that function
 * is at TypeScript's control-flow-analysis size limit (TS2563),
 * and growing it inline cascades implicit-any errors across the
 * extension (the same reason taskPhrase.ts exists). The parser
 * calls this helper at the same point the phrases used to sit
 * inline, so precedence against neighbouring commands is
 * unchanged.
 */

import { isPlaceholderArg, parseNumber } from './parserHelpers';
import type { Intent } from './parser';

export function parseSearchPhrase(text: string): Intent | undefined {
  // --- Voice search: walk matches, count them, find, replace ---------
  // "next match" walks the remembered search (find / count set it);
  // the handler re-scans, so edits between steps cannot strand it.
  if (
    text === 'next match' ||
    text === 'go to next match' ||
    text === 'go to the next match' ||
    text === 'next occurrence' ||
    text === 'find next' ||
    text === 'find next match'
  ) {
    return { type: 'nextMatch' };
  }
  if (
    text === 'previous match' ||
    text === 'prev match' ||
    text === 'go to previous match' ||
    text === 'go to the previous match' ||
    text === 'previous occurrence' ||
    text === 'find previous' ||
    text === 'find previous match'
  ) {
    return { type: 'prevMatch' };
  }
  if (text === 'first match' || text === 'go to first match') {
    return { type: 'firstMatch' };
  }
  if (text === 'last match' || text === 'go to last match') {
    return { type: 'lastMatch' };
  }
  // "how many matches" counts the remembered search; with a query
  // ("how many matches for login in this file", "how many times
  // does login appear") it counts that and remembers it, so
  // "next match" walks what was just counted.
  if (
    text === 'how many matches' ||
    text === 'count matches' ||
    text === 'how many matches are there' ||
    text === 'count the matches'
  ) {
    return { type: 'countMatches' };
  }
  const countMatch =
    text.match(
      /^(?:how many matches(?: for| of)?|count matches(?: for| of)?|how many times does)\s+(.+?)(?:\s+appear)?(?:\s+in\s+(?:the\s+)?workspace|\s+in\s+(?:the\s+|this\s+)?file|\s+everywhere)?$/,
    );
  if (countMatch) {
    const query = countMatch[1].replace(/^["']|["']$/g, '').trim();
    if (query && !isPlaceholderArg(query)) {
      const scope = /\bin\s+(?:the\s+|this\s+)?file$/.test(text)
        ? ('file' as const)
        : /\bworkspace$/.test(text) || /\beverywhere$/.test(text)
          ? ('workspace' as const)
          : undefined;
      return scope
        ? { type: 'countMatches', text: query, scope }
        : { type: 'countMatches', text: query };
    }
  }
  // "find all X" searches the workspace unless a file is named (the
  // long-standing meaning); bare "find X" / "search for X" is the
  // editor's Ctrl+F — this file unless the workspace is named.
  const findAllMatch = text.match(
    /^find\s+all\s+(.+?)(?:\s+in\s+(?:the\s+)?workspace|\s+in\s+(?:the\s+|this\s+)?file|\s+everywhere)?$/,
  );
  if (findAllMatch) {
    const query = findAllMatch[1].replace(/^["']|["']$/g, '').trim();
    if (query === 'match' || query === 'matches') {
      return { type: 'countMatches' };
    }
    if (query && !isPlaceholderArg(query)) {
      const scope = /\bin\s+(?:the\s+|this\s+)?file$/.test(text)
        ? ('file' as const)
        : ('workspace' as const);
      return { type: 'findAll', text: query, scope };
    }
  }
  const findMatch = text.match(
    /^(?:find|search for|search)\s+(.+?)(?:\s+in\s+(?:the\s+)?workspace|\s+in\s+(?:the\s+|this\s+)?file|\s+everywhere)?$/,
  );
  if (findMatch) {
    const query = findMatch[1].replace(/^["']|["']$/g, '').trim();
    // "find all" alone is scaffolding, and "find function login" /
    // "find symbol x" are symbol jumps handled below — neither is a
    // text search for the words "all" or "function login".
    if (
      query &&
      query !== 'all' &&
      !/^(?:function|class|symbol|method)\s/.test(query) &&
      !isPlaceholderArg(query)
    ) {
      const scope =
        /\bworkspace$/.test(text) || /\beverywhere$/.test(text)
          ? ('workspace' as const)
          : ('file' as const);
      return { type: 'findAll', text: query, scope };
    }
  }
  // Replace always previews first (handler-side): this intent only
  // starts the preview, in this file unless the workspace is named.
  const replaceMatch = text.match(
    /^replace\s+(?:all\s+|every\s+)?(.+?)\s+with\s+(.+?)(?:\s+in\s+(?:the\s+)?workspace|\s+in\s+(?:the\s+|this\s+)?file|\s+everywhere)?$/,
  );
  if (replaceMatch) {
    const from = replaceMatch[1].replace(/^["']|["']$/g, '').trim();
    const to = replaceMatch[2].replace(/^["']|["']$/g, '').trim();
    if (from && to && !isPlaceholderArg(from)) {
      const scope =
        /\bworkspace$/.test(text) || /\beverywhere$/.test(text)
          ? ('workspace' as const)
          : ('file' as const);
      return { type: 'replace', from, to, scope };
    }
  }
  const selectLinesMatch = text.match(
    /^select\s+(?:the\s+)?(next|previous|prev)\s+(.+?)\s+lines?$/,
  );
  if (selectLinesMatch) {
    const count = parseNumber(selectLinesMatch[2]);
    if (count !== undefined && count >= 1) {
      return {
        type: 'selectLines',
        direction: selectLinesMatch[1] === 'next' ? 'next' : 'previous',
        count,
      };
    }
  }
  const selectLineMatch = text.match(
    /^select\s+(?:the\s+)?(next|previous|prev)\s+line$/,
  );
  if (selectLineMatch) {
    return {
      type: 'selectLines',
      direction: selectLineMatch[1] === 'next' ? 'next' : 'previous',
      count: 1,
    };
  }
  const selectOccurrencesMatch = text.match(
    /^select\s+all\s+occurrences\s+of\s+(.+)$/,
  );
  if (selectOccurrencesMatch) {
    const query = selectOccurrencesMatch[1].trim();
    if (query) {
      return { type: 'selectOccurrences', text: query };
    }
  }
  return undefined;
}
