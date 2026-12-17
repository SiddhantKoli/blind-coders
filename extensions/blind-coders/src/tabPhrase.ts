/**
 * Tab and editor-window voice phrases — pure TypeScript, no VS Code dependency.
 * Kept out of parser.ts's parseVoiceCommand body: that function
 * is at TypeScript's control-flow-analysis size limit (TS2563),
 * and growing it inline cascades implicit-any errors across the
 * extension (the same reason taskPhrase.ts exists). The parser
 * calls this helper at the same point the phrases used to sit
 * inline, so precedence against neighbouring commands is
 * unchanged.
 */

import { parseTabTarget } from './parserHelpers';
import type { Intent } from './parser';

export function parseTabPhrase(text: string, raw: string): Intent | undefined {
  // --- Tabs / editor windows ---------------------------------------------
  // List open tabs, switch by name or number, close (the handler
  // asks before discarding unsaved changes), split, and focus the
  // other group. Every switch/close form carries the word "tab":
  // bare "switch to auth" is a branch checkout and bare "open auth"
  // opens a file, and neither may be stolen. This block runs before
  // code generation and dictation so "type close tab" still
  // dictates. Hindi exact phrases are in the tables above; the
  // parameterized Hindi forms sit with the Hindi regexes.
  if (
    text === 'list open tabs' ||
    text === 'list tabs' ||
    text === 'show open tabs' ||
    text === 'show tabs' ||
    text === 'what tabs are open' ||
    text === 'which tabs are open' ||
    text === 'how many tabs are open' ||
    text === 'how many tabs' ||
    text === 'open tabs' ||
    text === 'list open files' ||
    text === 'show open files' ||
    text === 'what files are open' ||
    text === 'which files are open' ||
    text === 'how many files are open' ||
    text === 'open files'
  ) {
    return { type: 'listOpenTabs' };
  }
  if (
    text === 'next tab' ||
    text === 'go to next tab' ||
    text === 'go to the next tab' ||
    text === 'switch to next tab' ||
    text === 'switch to the next tab'
  ) {
    return { type: 'nextTab' };
  }
  if (
    text === 'previous tab' ||
    text === 'prev tab' ||
    text === 'go to previous tab' ||
    text === 'go to the previous tab' ||
    text === 'switch to previous tab' ||
    text === 'switch to the previous tab'
  ) {
    return { type: 'prevTab' };
  }
  if (
    text === 'confirm close tab' ||
    text === 'close without saving' ||
    text === 'discard and close' ||
    text === 'yes close the tab'
  ) {
    return { type: 'confirmCloseTab' };
  }
  if (
    text === 'cancel close tab' ||
    text === "don't close the tab" ||
    text === 'do not close the tab'
  ) {
    return { type: 'cancelCloseTab' };
  }
  if (
    text === 'close tab' ||
    text === 'close this tab' ||
    text === 'close the tab' ||
    text === 'close current tab' ||
    text === 'close the current tab'
  ) {
    return { type: 'closeTab' };
  }
  const switchTabMatch =
    text.match(
      /^(?:switch to|switch|go to|goto|jump to|focus|show)(?:\s+the)?\s+tab\s+(.+)$/,
    ) ||
    text.match(
      /^(?:switch to|switch|go to|goto|jump to|focus|show)\s+(?:the\s+)?(.+?)\s+tab$/,
    );
  if (switchTabMatch) {
    const target = parseTabTarget(switchTabMatch[1]);
    if (target) {
      return { type: 'switchTab', ...target };
    }
    return { type: 'unknown', raw };
  }
  const closeTabMatch =
    text.match(/^close(?:\s+the)?\s+tab\s+(.+)$/) ||
    text.match(/^close\s+(?:the\s+)?(.+?)\s+tab$/);
  if (closeTabMatch) {
    const target = parseTabTarget(closeTabMatch[1]);
    if (target) {
      return { type: 'closeTab', ...target };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'split editor' ||
    text === 'split the editor' ||
    text === 'split editor right' ||
    text === 'split the editor right' ||
    text === 'split right' ||
    text === 'split screen' ||
    text === 'split the screen' ||
    text === 'split this file' ||
    text === 'split window' ||
    text === 'split the window'
  ) {
    return { type: 'splitEditor', direction: 'right' };
  }
  if (
    text === 'split editor down' ||
    text === 'split the editor down' ||
    text === 'split down' ||
    text === 'split editor below' ||
    text === 'split below'
  ) {
    return { type: 'splitEditor', direction: 'down' };
  }
  if (
    text === 'focus the other editor group' ||
    text === 'focus other editor group' ||
    text === 'focus the other group' ||
    text === 'focus other group' ||
    text === 'focus next editor group' ||
    text === 'focus the next editor group' ||
    text === 'go to the other editor group' ||
    text === 'go to other editor group' ||
    text === 'go to the other window' ||
    text === 'go to other window' ||
    text === 'switch editor group' ||
    text === 'next editor group' ||
    text === 'focus the other split' ||
    text === 'go to the other split'
  ) {
    return { type: 'focusOtherGroup' };
  }
  return undefined;
}
