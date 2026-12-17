/**
 * Clipboard text shaping — pure TypeScript, no VS Code dependency.
 *
 * Copying, reading and pasting by voice all need the same spoken
 * summary of a chunk of text: how many lines and characters, and a
 * short preview the user can recognise — never the whole clipboard
 * read back when it holds a whole file. The handler in
 * bookmarkHandlers.ts does the actual clipboard/editor work; what to
 * say about the text lives here so it is unit-testable.
 */

/** Characters of clipboard content spoken in one preview. */
export const CLIPBOARD_PREVIEW_CHARS = 400;

/** Lines counted in a summary (a trailing newline adds no line). */
export function countTextLines(text: string): number {
  if (!text) {
    return 0;
  }
  const body = text.endsWith('\n') ? text.slice(0, -1) : text;
  return body.split('\n').length;
}

/** "1 line, 24 characters" / "3 lines, 1 character" — size, spoken. */
export function describeTextSize(text: string): string {
  const lines = countTextLines(text);
  const chars = text.length;
  const linePart = lines === 1 ? '1 line' : `${lines} lines`;
  const charPart = chars === 1 ? '1 character' : `${chars} characters`;
  return `${linePart}, ${charPart}`;
}

/**
 * A recognisable preview: the text itself when short, else its first
 * CLIPBOARD_PREVIEW_CHARS characters cut at a word/line break, with
 * an ellipsis. Leading/trailing blank lines are trimmed for speech;
 * interior line breaks stay, so code still pauses per line.
 */
export function previewClipboardText(
  text: string,
  maxChars: number = CLIPBOARD_PREVIEW_CHARS,
): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) {
    return trimmed;
  }
  const window = trimmed.slice(0, maxChars);
  const cut = Math.max(window.lastIndexOf('\n'), window.lastIndexOf(' '));
  const head = (cut > maxChars / 2 ? window.slice(0, cut) : window).trimEnd();
  return `${head} …`;
}

/** Is there anything worth copying/reading/pasting in this text? */
export function hasClipboardContent(text: string): boolean {
  return text.trim().length > 0;
}

/**
 * What "read clipboard" says. Short content is spoken in full after
 * its size; long content is previewed and counted, so the user hears
 * what it is without sitting through a whole file — and is told the
 * paste phrase, which is the usual next step.
 */
export function formatClipboardReadback(text: string): string {
  if (!hasClipboardContent(text)) {
    return 'The clipboard is empty. Say copy this line, or copy selection, first.';
  }
  const size = describeTextSize(text);
  if (text.trim().length <= CLIPBOARD_PREVIEW_CHARS) {
    return `Clipboard, ${size}: ${text.trim()}`;
  }
  return (
    `Clipboard, ${size}. It starts: ${previewClipboardText(text)} ` +
    'Say paste clipboard to insert it at the cursor.'
  );
}

/**
 * What "paste clipboard" asks before inserting. Pasting is the one
 * clipboard action that changes the file (and can replace a
 * selection), so it is always proposed first with its size, a
 * preview, and exactly where it would land; only a spoken yes
 * applies it.
 */
export function formatPasteProposal(options: {
  text: string;
  fileLabel: string;
  line: number;
  /** Characters of selection the paste would replace (0 = insert). */
  replacingChars: number;
}): string {
  const { text, fileLabel, line, replacingChars } = options;
  const where =
    replacingChars > 0
      ? `replacing the ${replacingChars} selected characters in ${fileLabel} at line ${line}`
      : `in ${fileLabel} at line ${line}`;
  return (
    `Clipboard has ${describeTextSize(text)}: ${previewClipboardText(text, 160)} ` +
    `Paste it ${where}? Say yes to paste, or no to cancel.`
  );
}
