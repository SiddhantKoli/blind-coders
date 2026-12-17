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
  let rest = unit.trim();
  while (rest.length > maxChars) {
    const window = rest.slice(0, maxChars);
    // Prefer a sentence end, then a line/word break, in the last
    // stretch of the window; a single huge token is hard-split.
    const sentenceAt = Math.max(
      window.lastIndexOf('. '),
      window.lastIndexOf('! '),
      window.lastIndexOf('? '),
    );
    const wordAt = window.lastIndexOf(' ');
    const cut =
      sentenceAt > maxChars * 0.5
        ? sentenceAt + 1
        : wordAt > 0
          ? wordAt
          : maxChars;
    pieces.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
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
  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }
  if (trimmed.length <= maxChars) {
    return [trimmed];
  }
  const chunks: string[] = [];
  let current = '';
  const flush = (): void => {
    if (current) {
      chunks.push(current);
      current = '';
    }
  };
  for (const line of trimmed.split('\n')) {
    const units = line.length > maxChars ? splitLongUnit(line, maxChars) : [line];
    for (const unit of units) {
      if (!current) {
        current = unit;
      } else if (current.length + 1 + unit.length <= maxChars) {
        current = `${current}\n${unit}`;
      } else {
        flush();
        current = unit;
      }
    }
  }
  flush();
  return chunks.filter((chunk) => chunk.trim().length > 0);
}
