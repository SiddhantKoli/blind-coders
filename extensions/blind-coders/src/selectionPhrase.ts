/**
 * Selection and line-editing voice phrases — pure TypeScript, no VS Code dependency.
 * Kept out of parser.ts's parseVoiceCommand body: that function
 * is at TypeScript's control-flow-analysis size limit (TS2563),
 * and growing it inline cascades implicit-any errors across the
 * extension (the same reason taskPhrase.ts exists). The parser
 * calls this helper at the same point the phrases used to sit
 * inline, so precedence against neighbouring commands is
 * unchanged.
 */

import type { Intent } from './parser';

export function parseSelectionPhrase(text: string): Intent | undefined {
  // --- Selection / line editing -------------------------------------------
  // Whole-line operations on the cursor line, or the selected lines
  // when there is a selection. Delete only PROPOSES here: the handler
  // reads the line back and a bare yes/no answers it (pending block
  // above), so a misheard "delete" never deletes on the first ask.
  // Exact phrases only, so "don't delete this line" and "delete this
  // file" can never land here. Bare "confirm delete" / "cancel
  // delete" stay with file operations when nothing is pending;
  // while a line delete waits, the pending block routes them here.
  if (
    text === 'select this line' ||
    text === 'select the current line' ||
    text === 'select current line' ||
    text === 'select this whole line' ||
    text === 'select the whole line' ||
    text === 'select line'
  ) {
    return { type: 'selectThisLine' };
  }
  if (
    text === 'select this function' ||
    text === 'select the function' ||
    text === 'select current function' ||
    text === 'select the current function' ||
    text === 'select the whole function' ||
    text === 'select function'
  ) {
    return { type: 'selectThisFunction' };
  }
  if (
    text === 'select this block' ||
    text === 'select the block' ||
    text === 'select current block' ||
    text === 'select the current block' ||
    text === 'select block'
  ) {
    return { type: 'selectThisBlock' };
  }
  if (
    text === 'delete this line' ||
    text === 'delete the line' ||
    text === 'delete line' ||
    text === 'delete current line' ||
    text === 'delete the current line' ||
    text === 'remove this line' ||
    text === 'remove the line' ||
    text === 'delete selected lines' ||
    text === 'delete the selected lines' ||
    text === 'delete the selection' ||
    text === 'delete selection'
  ) {
    return { type: 'deleteLine' };
  }
  if (
    text === 'confirm delete line' ||
    text === 'yes delete the line'
  ) {
    return { type: 'confirmDeleteLine' };
  }
  if (
    text === 'cancel delete line' ||
    text === "don't delete the line" ||
    text === 'do not delete the line'
  ) {
    return { type: 'cancelDeleteLine' };
  }
  if (
    text === 'duplicate this line' ||
    text === 'duplicate the line' ||
    text === 'duplicate line' ||
    text === 'duplicate current line' ||
    text === 'duplicate the current line' ||
    text === 'duplicate the selection' ||
    text === 'duplicate selected lines' ||
    text === 'duplicate the selected lines'
  ) {
    return { type: 'duplicateLine' };
  }
  const moveLineMatch = text.match(
    /^move\s+(?:this\s+line|the\s+line|line|current\s+line|the\s+current\s+line|the\s+selection|selection|selected\s+lines|the\s+selected\s+lines)\s+(up|down)$/,
  );
  if (moveLineMatch) {
    return {
      type: 'moveLine',
      direction: moveLineMatch[1] === 'up' ? 'up' : 'down',
    };
  }
  if (
    text === 'toggle comment' ||
    text === 'toggle the comment' ||
    text === 'comment out this line' ||
    text === 'comment out the line' ||
    text === 'comment out the selection' ||
    text === 'comment this line' ||
    text === 'comment the line' ||
    text === 'comment the selection' ||
    text === 'uncomment this line' ||
    text === 'uncomment the line' ||
    text === 'uncomment the selection'
  ) {
    return { type: 'toggleComment' };
  }
  if (
    text === 'indent this line' ||
    text === 'indent the line' ||
    text === 'indent line' ||
    text === 'indent' ||
    text === 'indent the selection' ||
    text === 'indent selected lines' ||
    text === 'indent the selected lines'
  ) {
    return { type: 'indentLines', direction: 'indent' };
  }
  if (
    text === 'outdent this line' ||
    text === 'outdent the line' ||
    text === 'outdent line' ||
    text === 'outdent' ||
    text === 'outdent the selection' ||
    text === 'unindent this line' ||
    text === 'unindent' ||
    text === 'dedent this line' ||
    text === 'dedent'
  ) {
    return { type: 'indentLines', direction: 'outdent' };
  }
  return undefined;
}
