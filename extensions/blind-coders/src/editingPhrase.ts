/**
 * Editing voice phrases — pure TypeScript, no VS Code dependency.
 * Kept out of parser.ts's parseVoiceCommand body: that function
 * is at TypeScript's control-flow-analysis size limit (TS2563),
 * and growing it inline cascades implicit-any errors across the
 * extension (the same reason taskPhrase.ts exists). The parser
 * calls this helper at the same point the phrases used to sit
 * inline, so precedence against neighbouring commands is
 * unchanged.
 */

import { parseNumber } from './parserHelpers';
import type { Intent } from './parser';

export function parseEditingPhrase(text: string): Intent | undefined {
  // --- Editing: rename / extract / find / replace / select -------------
  // Placed before the codegen check: "rename this to x" and "select the
  // next 5 lines" never match a code pattern, but keeping the family
  // together makes the ordering explicit. Snippets live just before the
  // dictate branch below, because "insert …" would otherwise be
  // dictated verbatim.
  const renameMatch = text.match(
    /^rename\s+(?:this|it|the\s+symbol|symbol)?\s*to\s+(.+)$/,
  );
  if (renameMatch) {
    const newName = renameMatch[1].replace(/^["']|["']$/g, '').trim();
    if (newName) {
      return { type: 'renameSymbol', newName };
    }
  }
  // "rename login to signin": the handler checks the cursor is really
  // on the old name before renaming anything.
  const renameOldMatch = text.match(/^rename\s+(.+?)\s+to\s+(.+)$/);
  if (renameOldMatch) {
    const newName = renameOldMatch[2].replace(/^["']|["']$/g, '').trim();
    const expectedOldName = renameOldMatch[1].trim();
    if (newName && expectedOldName) {
      return { type: 'renameSymbol', newName, expectedOldName };
    }
  }
  const extractMatch = text.match(
    /^extract(?:\s+(?:this|the\s+selection|selection))?(?:\s+into(?:\s+a)?)?\s+function(?:\s+called\s+(.+))?$/,
  );
  if (extractMatch) {
    const name = extractMatch[1]?.replace(/^["']|["']$/g, '').trim();
    return name
      ? { type: 'extractFunction', name }
      : { type: 'extractFunction' };
  }
  // Rename preview answer in full. "confirm rename" / "cancel
  // rename" already mean the file-operation answer when nothing is
  // pending (above), so they only mean the symbol rename while its
  // preview is pending — which the pending block handles first.
  if (text === 'yes rename' || text === 'do the rename') {
    return { type: 'confirmRename' };
  }
  if (text === "don't rename" || text === 'do not rename') {
    return { type: 'cancelRename' };
  }
  // Format: selection wording first, so "format the selection" is
  // never swallowed by the document phrases. Bare "format" is the
  // document (Shift+Alt+F's meaning); a selection must be named.
  if (
    text === 'format selection' ||
    text === 'format the selection' ||
    text === 'format selected code' ||
    text === 'format the selected code' ||
    text === 'format this selection' ||
    text === 'prettify the selection' ||
    text === 'prettify selection'
  ) {
    return { type: 'formatSelection' };
  }
  if (
    text === 'format' ||
    text === 'format document' ||
    text === 'format the document' ||
    text === 'format this document' ||
    text === 'format file' ||
    text === 'format the file' ||
    text === 'format this file' ||
    text === 'format code' ||
    text === 'format the code' ||
    text === 'format this code' ||
    text === 'prettify this file' ||
    text === 'prettify the file' ||
    text === 'fix the formatting' ||
    text === 'fix formatting'
  ) {
    return { type: 'formatDocument' };
  }
  if (
    text === 'organize imports' ||
    text === 'organise imports' ||
    text === 'organize the imports' ||
    text === 'organise the imports' ||
    text === 'sort imports' ||
    text === 'sort the imports' ||
    text === 'clean up imports' ||
    text === 'clean up the imports' ||
    text === 'remove unused imports' ||
    text === 'fix imports' ||
    text === 'fix the imports'
  ) {
    return { type: 'organizeImports' };
  }
  if (
    text === 'list quick fixes' ||
    text === 'show quick fixes' ||
    text === 'quick fixes' ||
    text === 'what quick fixes are there' ||
    text === 'what quick fixes are available' ||
    text === 'what fixes are available here' ||
    text === 'list fixes for this error'
  ) {
    return { type: 'listQuickFixes' };
  }
  // "apply the first quick fix" / "apply quick fix 2" / "apply quick
  // fix add missing import": the choice is a number when it parses
  // as one whole, an ordinal or title words otherwise (the handler
  // resolves it against the actual list and refuses ambiguity).
  const applyQuickFixOrdinal = text.match(
    /^(?:apply|use)\s+(?:the\s+)?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last)\s+quick\s+fix$/,
  );
  if (applyQuickFixOrdinal) {
    return { type: 'applyQuickFix', choice: applyQuickFixOrdinal[1] };
  }
  const applyQuickFixMatch = text.match(
    /^(?:apply|use)\s+(?:the\s+)?quick\s+fix(?:\s+(?:number\s+)?(.+))?$/,
  );
  if (applyQuickFixMatch) {
    const rawChoice = applyQuickFixMatch[1]?.trim();
    if (!rawChoice) {
      return { type: 'applyQuickFix' };
    }
    const asNumber = parseNumber(rawChoice);
    return asNumber !== undefined
      ? { type: 'applyQuickFix', choice: asNumber }
      : { type: 'applyQuickFix', choice: rawChoice };
  }
  if (
    text === 'confirm quick fix' ||
    text === 'confirm the quick fix'
  ) {
    return { type: 'confirmQuickFix' };
  }
  if (
    text === 'cancel quick fix' ||
    text === 'cancel the quick fix' ||
    text === "don't apply the quick fix" ||
    text === 'do not apply the quick fix'
  ) {
    return { type: 'cancelQuickFix' };
  }
  if (
    text === 'confirm replace' ||
    text === 'confirm the replace' ||
    text === 'yes replace' ||
    text === 'do the replace'
  ) {
    return { type: 'confirmReplace' };
  }
  if (
    text === 'cancel replace' ||
    text === 'cancel the replace' ||
    text === "don't replace" ||
    text === 'do not replace'
  ) {
    return { type: 'cancelReplace' };
  }
  return undefined;
}
