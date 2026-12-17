/**
 * Multi-cursor voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body: that
 * function is at TypeScript's control-flow-analysis size limit
 * (TS2563), the same reason selectionPhrase.ts exists. The parser
 * calls this BEFORE the voice-search phrases, so "select all
 * occurrences of this word" means the word at the cursor here
 * instead of a text search for the literal words "this word";
 * the named form ("select all occurrences of login") is not an
 * exact phrase below and falls through to searchPhrase.ts as
 * before. Hindi/Hinglish exact phrases live in parser.ts's tables.
 *
 * Exact phrases only: a negated "don't add a cursor below" or a
 * question about cursors in prose matches nothing here.
 */

import type { Intent } from './parser';

const ADD_ABOVE = new Set([
  'add cursor above',
  'add a cursor above',
  'add another cursor above',
  'add cursor on the line above',
  'add a cursor on the line above',
  'new cursor above',
  'insert cursor above',
  'put a cursor above',
  'put cursor above',
  'multi cursor above',
  'multiple cursors above',
]);

const ADD_BELOW = new Set([
  'add cursor below',
  'add a cursor below',
  'add another cursor below',
  'add cursor on the line below',
  'add a cursor on the line below',
  'new cursor below',
  'insert cursor below',
  'put a cursor below',
  'put cursor below',
  'multi cursor below',
  'multiple cursors below',
]);

// Bare form: the selection, or the word at the cursor. The named
// form with real text stays in searchPhrase.ts.
const SELECT_ALL_OCCURRENCES = new Set([
  'select all occurrences',
  'select every occurrence',
  'select all occurrences of this word',
  'select all occurrences of the word at the cursor',
  'select all occurrences of this',
  'select all occurrences of the selection',
  'select every occurrence of this word',
  'select all matches of this word',
]);

const CURSOR_COUNT = new Set([
  'how many cursors',
  'how many cursors do i have',
  'how many cursors are there',
  'cursor count',
  'count cursors',
  'count the cursors',
  'where are my cursors',
  'where are the cursors',
]);

const COLLAPSE_CURSORS = new Set([
  'collapse cursors',
  'collapse the cursors',
  'collapse to one cursor',
  'collapse to a single cursor',
  'remove extra cursors',
  'remove the extra cursors',
  'keep one cursor',
  'keep only one cursor',
  'back to one cursor',
  'single cursor',
  'clear extra cursors',
]);

export function parseMultiCursorPhrase(text: string): Intent | undefined {
  if (ADD_ABOVE.has(text)) {
    return { type: 'addCursor', direction: 'above' };
  }
  if (ADD_BELOW.has(text)) {
    return { type: 'addCursor', direction: 'below' };
  }
  if (SELECT_ALL_OCCURRENCES.has(text)) {
    return { type: 'selectOccurrences' };
  }
  if (CURSOR_COUNT.has(text)) {
    return { type: 'cursorCount' };
  }
  if (COLLAPSE_CURSORS.has(text)) {
    return { type: 'collapseCursors' };
  }
  return undefined;
}
