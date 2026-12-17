/**
 * Hover / definition / references voice phrases — pure TypeScript,
 * no VS Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason summaryPhrase.ts exists).
 * The parser calls this beside the workspace-summary phrases, before
 * "go to symbol" and voice search, so "go to definition" is never a
 * symbol named definition and "find references" is never a text
 * search for the word references.
 *
 * English and Hinglish forms live here; exact Devanagari phrases
 * live in parser.ts's Hindi table. Asked in Hindi/Hinglish, the
 * answer is spoken back in Hindi (language: 'hi'). Negations match
 * nothing and fall through to unknown instead of acting anyway.
 */

import { isPlaceholderArg } from './parserHelpers';
import type { Intent } from './parser';

const HOVER_PHRASES = new Set([
  'hover',
  'read hover',
  'show hover',
  'read the hover',
  'show the hover',
  'what type is this',
  'what is the type of this',
  'whats the type of this',
  "what's the type of this",
  'type of this',
  'read the type',
  'show the type',
  'what is this symbol',
  'what is this',
]);

const HINDI_HOVER_PHRASES = new Set([
  'hover batao',
  'hover sunao',
  'hover dikhao',
  'iska type batao',
  'is ka type batao',
  'type batao',
  'yeh kya hai',
]);

const DEFINITION_PHRASES = new Set([
  'go to definition',
  'go to the definition',
  'jump to definition',
  'jump to the definition',
  'definition',
]);

const PEEK_PHRASES = new Set([
  'peek definition',
  'peek the definition',
  'peek at definition',
  'peek at the definition',
  'peek',
]);

const REFERENCE_PHRASES = new Set([
  'find references',
  'find all references',
  'show references',
  'show all references',
  'list references',
  'references',
]);

const HINDI_DEFINITION_PHRASES = new Set([
  'definition par jao',
  'definition pe jao',
  'definition par le jao',
]);

const HINDI_PEEK_PHRASES = new Set([
  'definition ki jhalak dikhao',
  'definition ki jhalak',
  'definition jhalak dikhao',
  'peek karo',
]);

const HINDI_REFERENCE_PHRASES = new Set([
  'references dikhao',
  'references batao',
  'references sunao',
  'saare references dikhao',
  'sare references dikhao',
]);

/** A spoken symbol name: unquoted, trimmed, not a placeholder. */
function cleanName(raw: string | undefined): string | undefined {
  const name = (raw ?? '').replace(/^[\"']|[\"']$/g, '').trim();
  if (!name || isPlaceholderArg(name)) {
    return undefined;
  }
  return name;
}

export function parseHoverPhrase(text: string): Intent | undefined {
  // Negations ("do not go to definition", "definition par mat jao")
  // are refused outright, never read as the command they negate.
  if (/^(?:do not|dont|don't|never)\b/.test(text) || /\bmat\s+(?:jao|dikhao|batao)\b/.test(text)) {
    return undefined;
  }
  if (HOVER_PHRASES.has(text)) {
    return { type: 'readHover' };
  }
  if (HINDI_HOVER_PHRASES.has(text)) {
    return { type: 'readHover', language: 'hi' };
  }
  if (DEFINITION_PHRASES.has(text)) {
    return { type: 'goToDefinition' };
  }
  if (PEEK_PHRASES.has(text)) {
    return { type: 'peekDefinition' };
  }
  if (REFERENCE_PHRASES.has(text)) {
    return { type: 'findReferences' };
  }
  if (HINDI_DEFINITION_PHRASES.has(text)) {
    return { type: 'goToDefinition', language: 'hi' };
  }
  if (HINDI_PEEK_PHRASES.has(text)) {
    return { type: 'peekDefinition', language: 'hi' };
  }
  if (HINDI_REFERENCE_PHRASES.has(text)) {
    return { type: 'findReferences', language: 'hi' };
  }

  // Named forms: "go to definition of login", "where is login
  // defined", "peek definition of login", "find references to login".
  let match = text.match(
    /^(?:go|jump) to (?:the )?definition (?:of|for) (.+)$/,
  );
  if (match) {
    const name = cleanName(match[1]);
    return name ? { type: 'goToDefinition', name } : { type: 'goToDefinition' };
  }
  match = text.match(/^where is (.+?) defined$/);
  if (match && match[1] !== 'this' && match[1] !== 'it') {
    const name = cleanName(match[1]);
    if (name) {
      return { type: 'goToDefinition', name };
    }
  }
  if (text === 'where is this defined' || text === 'where is it defined') {
    return { type: 'goToDefinition' };
  }
  match = text.match(/^peek (?:at )?(?:the )?definition (?:of|for) (.+)$/);
  if (match) {
    const name = cleanName(match[1]);
    return name ? { type: 'peekDefinition', name } : { type: 'peekDefinition' };
  }
  match = text.match(
    /^(?:find|show|list) (?:all )?references (?:to|for|of) (.+)$/,
  );
  if (match) {
    const name = cleanName(match[1]);
    return name ? { type: 'findReferences', name } : { type: 'findReferences' };
  }
  match = text.match(/^references (?:to|for|of) (.+)$/);
  if (match) {
    const name = cleanName(match[1]);
    if (name) {
      return { type: 'findReferences', name };
    }
  }

  // Hinglish named forms (Hindi word order): "login ki definition
  // par jao", "login ke references dikhao".
  match = text.match(/^(.+?) ki definition (?:par|pe) (?:jao|le jao)$/);
  if (match) {
    const name = cleanName(match[1]);
    return name
      ? { type: 'goToDefinition', name, language: 'hi' }
      : { type: 'goToDefinition', language: 'hi' };
  }
  match = text.match(/^(.+?) ke references (?:dikhao|batao|sunao)$/);
  if (match) {
    const name = cleanName(match[1]);
    return name
      ? { type: 'findReferences', name, language: 'hi' }
      : { type: 'findReferences', language: 'hi' };
  }
  match = text.match(/^(.+?) ki definition ki jhalak(?: dikhao)?$/);
  if (match) {
    const name = cleanName(match[1]);
    return name
      ? { type: 'peekDefinition', name, language: 'hi' }
      : { type: 'peekDefinition', language: 'hi' };
  }
  return undefined;
}
