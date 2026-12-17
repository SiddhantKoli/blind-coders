/**
 * Pending confirmations — what a bare "yes" / "no" answers right now.
 *
 * Several features ask a yes/no question out loud: the TDD loop proposes
 * a fix ("say yes if that sounds right"), Muse review proposes a fix
 * ("say confirm fix"), the pair programmer offers a jump target
 * ("want me to go there?"), and paste proposes inserting the clipboard
 * ("say yes to paste"), a previewed find/replace asks for
 * "confirm replace, or yes", a dirty-tree branch switch asks before
 * switching, terminal voice proposes a destructive command or
 * killing a terminal, a previewed rename asks before renaming
 * everywhere, a listed quick fix waits for a number, then for
 * a yes on the read-back preview, test-runner voice proposes
 * a test command whose runner it could not identify, package
 * voice proposes an install command read back exactly, task
 * voice proposes the closest task to an unknown name (or the
 * npm build fallback when no build task exists), line
 * editing reads a line back before deleting it, tab voice asks
 * before discarding a tab's unsaved changes, and an AI selection
 * preview (simplified code, added error handling, or generated
 * tests) waits for a yes before anything is applied or written,
 * and a previewed file-format conversion (indentation, line
 * endings, trailing whitespace) waits for a yes before the one
 * undoable edit is applied.
 * The parser is stateless, so without this
 * registry a bare "yes" could only ever mean one of them — whichever
 * phrase block comes first in the parser wins, and the other flows'
 * documented confirm phrases silently stop working.
 *
 * Instead, the feature that makes an offer registers its kind here, and
 * the parser routes the ambiguous confirm/cancel phrases to the most
 * recently registered offer. The registry is deliberately tiny and
 * imports nothing, so the parser can use it without an import cycle.
 * Handlers clear their kind when the offer is answered, dropped, or
 * replaced; when nothing is registered, the parser falls through to
 * its long-standing defaults (bare "yes" jumps to a pair target, if
 * any — the handler says so when there is nothing to go to).
 */

export type PendingConfirmKind =
  | 'terminalCommand'
  | 'killTerminal'
  | 'fileOperation'
  | 'tddFix'
  | 'museFix'
  | 'pairTarget'
  | 'pasteClipboard'
  | 'replace'
  | 'branchSwitch'
  | 'renameSymbol'
  | 'quickFixChoice'
  | 'quickFix'
  | 'testCommand'
  | 'packageInstall'
  | 'runTask'
  | 'deleteLine'
  | 'closeTab'
  | 'aiPreview'
  | 'fileFormatConversion';

let current: PendingConfirmKind | undefined;

/** Record that `kind` is the offer a bare yes/no should answer. */
export function setPendingConfirm(kind: PendingConfirmKind): void {
  current = kind;
}

/**
 * Drop a pending offer — but only when it is still the current one,
 * so answering one offer never silently drops a newer one.
 */
export function clearPendingConfirm(kind: PendingConfirmKind): void {
  if (current === kind) {
    current = undefined;
  }
}

/** The offer a bare yes/no answers right now, if any. */
export function pendingConfirmKind(): PendingConfirmKind | undefined {
  return current;
}

/** Drop every pending offer (tests only). */
export function clearAllPendingConfirms(): void {
  current = undefined;
}
