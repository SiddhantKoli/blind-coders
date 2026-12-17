/**
 * Spoken-text shaping — pure TypeScript, no VS Code dependency.
 *
 * Both TTS paths cap one utterance at 30 seconds (Gradium realtime in
 * gradium.ts, the OS voice in offlineVoice.ts). A 40-line file chunk,
 * a select-all readback, or the offline matrix spoken as one string
 * blows that cap: the stream is killed mid-sentence and speak() then
 * re-speaks the whole thing through the fallback — the user hears the
 * start twice and the end never. Splitting long text into short
 * sequential utterances before it reaches TTS fixes that centrally,
 * for every handler, instead of capping each call site by hand.
 */

/**
 * Characters per utterance. Conversational speech runs roughly
 * 750–900 characters a minute, so 600 stays comfortably inside the
 * 30-second TTS cap even at a slow voice rate.
 */
export const MAX_SPOKEN_CHARS = 600;

/** Split one over-long unit at sentence ends, then words, then hard. */
function splitLongUnit(unit: string, maxChars: number): string[] {
  const pieces: string[] = [];
  // Walk an offset into the original string instead of re-slicing and
  // re-trimming the remainder per piece: a minified 200 KB line read
  // aloud is ~350 pieces, and each old iteration copied/scanned what
  // was left of the line.
  let start = 0;
  let end = unit.length;
  while (end > 0 && /\s/.test(unit[end - 1])) {
    end--;
  }
  const skipSpace = (): void => {
    while (start < unit.length && /\s/.test(unit[start])) {
      start++;
    }
  };
  skipSpace();
  while (end - start > maxChars) {
    const window = unit.slice(start, start + maxChars);
    // Prefer a sentence end, then a line/word break, in the last
    // stretch of the window; a single huge token is hard-split.
    const sentenceAt = Math.max(
      window.lastIndexOf('. '),
      window.lastIndexOf('! '),
      window.lastIndexOf('? '),
    );
    const wordAt = window.lastIndexOf(' ');
    let cut =
      sentenceAt > maxChars * 0.5
        ? sentenceAt + 1
        : wordAt > 0
          ? wordAt
          : maxChars;
    // Never hard-split inside a surrogate pair (emoji in readback):
    // a lone surrogate chunk is garbled or dropped by TTS.
    const lastCode = unit.charCodeAt(start + cut - 1);
    if (cut > 1 && lastCode >= 0xd800 && lastCode <= 0xdbff) {
      cut -= 1;
    }
    pieces.push(unit.slice(start, start + cut).trim());
    start += cut;
    skipSpace();
  }
  const rest = unit.slice(start, end).trim();
  if (rest) {
    pieces.push(rest);
  }
  return pieces;
}

/**
 * Split text into utterances of at most `maxChars`, preserving order
 * and content. Line breaks are kept where they fit (code readback
 * pauses per line); long lines fall back to sentence/word breaks.
 * Short text returns as a single chunk, unchanged.
 */
export function splitSpokenText(
  text: string,
  maxChars: number = MAX_SPOKEN_CHARS,
): string[] {
  // A non-positive or NaN cap used to loop forever in splitLongUnit
  // (cut at 0, rest never shrinks) — speech must never hang the host.
  if (!Number.isFinite(maxChars) || maxChars < 1) {
    maxChars = MAX_SPOKEN_CHARS;
  }
  maxChars = Math.floor(maxChars);
  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }
  if (trimmed.length <= maxChars) {
    return [trimmed];
  }
  const chunks: string[] = [];
  let parts: string[] = [];
  let partsLength = 0;
  const flush = (): void => {
    if (parts.length > 0) {
      const chunk = parts.join('\n');
      if (chunk.trim().length > 0) {
        chunks.push(chunk);
      }
      parts = [];
      partsLength = 0;
    }
  };
  for (const line of trimmed.split('\n')) {
    const units = line.length > maxChars ? splitLongUnit(line, maxChars) : [line];
    for (const unit of units) {
      if (parts.length === 0) {
        parts.push(unit);
        partsLength = unit.length;
      } else if (partsLength + 1 + unit.length <= maxChars) {
        parts.push(unit);
        partsLength += 1 + unit.length;
      } else {
        flush();
        parts.push(unit);
        partsLength = unit.length;
      }
    }
  }
  flush();
  return chunks;
}

/** How chatty routine confirmations are (`blindCoders.verbosity`). */
export type Verbosity = 'brief' | 'normal';

/** Anything that is not exactly "brief" is normal — never silent. */
export function resolveVerbosity(value: unknown): Verbosity {
  return value === 'brief' ? 'brief' : 'normal';
}

/**
 * The prompt spoken every time listening starts. It is the most-heard
 * sentence in the product, so brief mode drops the examples; offline
 * keeps the stop instruction, because there is no silence auto-stop
 * and forgetting how to stop is a real trap.
 */
export function listeningPrompt(verbosity: Verbosity, offline: boolean): string {
  if (offline) {
    return verbosity === 'brief'
      ? 'Listening offline. Press Ctrl Alt Space again to stop.'
      : 'Listening offline. Say a command, then press Ctrl Alt Space again to stop.';
  }
  return verbosity === 'brief'
    ? 'Listening.'
    : 'Listening. Say a command — for example, open file, go to line, or read selection. Say help for more.';
}

/** What an unrecognised command gets back. Brief keeps the help hint. */
export function unknownCommandMessage(raw: string, verbosity: Verbosity): string {
  return verbosity === 'brief'
    ? "Didn't catch that. Say help."
    : `I heard "${raw}" but I don't know that command yet. Say help for what I can do.`;
}

/** Footer after one read-file chunk: position, and how to continue. */
export function readChunkFooter(
  end: number,
  total: number,
  verbosity: Verbosity,
): string {
  if (end >= total) {
    return ' End of file.';
  }
  return verbosity === 'brief'
    ? ` Line ${end} of ${total}.`
    : ` Line ${end} of ${total} — say continue reading for more.`;
}
