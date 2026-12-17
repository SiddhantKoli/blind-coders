/**
  * Terminal output capture — pure TypeScript, no VS Code dependency.
  *
  * `TerminalOutputBuffer` holds the recent lines of integrated-terminal
  * output in a ring buffer and remembers how much of it has already been
  * read aloud, so "read the terminal" only speaks what's new. The VS Code
  * wiring (shell-integration events) lives in terminalReader.ts; this
  * module stays unit-testable with plain node (see src/test/terminal.test.ts).
  *
  * Output arrives in arbitrary chunks (shell-integration `read()` and raw
  * data events both split wherever they like), so the buffer is a small
  * terminal, not a `split('\n')`: a line split across chunks stays one
  * line, an escape sequence split across chunks is held until its tail
  * arrives, a carriage return restarts the current line (progress bars
  * read as their final state, not "10%20%100%"), and backspace erases.
  * The still-unterminated last line is visible through `getLines` /
  * `unreadLines` — a prompt or a final line with no newline is output
  * too — and if it grows after being read, the whole line becomes
  * unread again so the new tail is never silently skipped.
  *
  * Nothing here touches the Gradium key: terminal output is local text.
  */

export type SpeakFn = (text: string) => Promise<void>;

/** How many recent terminal lines the buffer keeps. */
export const TERMINAL_BUFFER_MAX_LINES = 50;

/** Above this many lines, "read terminal" summarizes instead of dumping. */
export const TERMINAL_SUMMARY_THRESHOLD = 10;

/** Longest single spoken chunk of terminal output, in characters. */
export const TERMINAL_SPEECH_CHUNK_CHARS = 700;

/**
  * A terminal reader hands new / all buffered output to `speak`.
  * Implemented by TerminalReader (terminalReader.ts); commands.ts only
  * depends on this shape so tests can substitute a fake. `getLines` /
  * `unreadLines` expose the raw buffered lines so handlers that parse
  * the output (e.g. the test-results readback) can work on them.
  */
export interface TerminalReaderLike {
  readNew(speak: SpeakFn): Promise<void>;
  readAll(speak: SpeakFn): Promise<void>;
  getLines(): string[];
  unreadLines(): string[];
  markAllRead(): void;
}

/**
  * Strip ANSI escape sequences: CSI (colours, cursor moves, private
  * modes like `?25l`, intermediate bytes like `1 q`), OSC (titles,
  * hyperlinks), DCS/APC/PM/SOS strings, charset selects and single-char
  * escapes, plus other control characters. Carriage returns are removed
  * here; `feed` keeps them because they carry meaning (overwrite).
  */
function stripEscapes(text: string, keepCrAndBackspace: boolean): string {
  const stripped = text
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b[P^_X][^\x1b]*(?:\x1b\\)/g, '')
    .replace(/\x1b[()][0-9A-Z]/g, '')
    .replace(/\x1b[@-Z\\-_]/g, '');
  return keepCrAndBackspace
    ? stripped.replace(/[\x00-\x07\x0b\x0c\x0e-\x1f\x7f]/g, '')
    : stripped.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').replace(/\r/g, '');
}

/** Strip ANSI colour / cursor escape sequences and carriage returns. */
export function stripAnsi(text: string): string {
  return stripEscapes(text, false);
}

/**
  * Split off a trailing escape sequence that is still incomplete (the
  * chunk ended mid-sequence), so it can be held and completed by the
  * next chunk instead of leaking raw bytes into the spoken output.
  */
function splitIncompleteEscape(data: string): [string, string] {
  const idx = data.lastIndexOf('\x1b');
  if (idx === -1) {
    return [data, ''];
  }
  const tail = data.slice(idx);
  const incomplete =
    /^\x1b$/.test(tail) ||
    /^\x1b\[[0-?]*[ -/]*$/.test(tail) ||
    /^\x1b\][^\x07\x1b]*\x1b?$/.test(tail) ||
    /^\x1b[P^_X][^\x1b]*\x1b?$/.test(tail) ||
    /^\x1b[()]$/.test(tail);
  return incomplete ? [data.slice(0, idx), tail] : [data, ''];
}

/**
  * Ring buffer of recent terminal lines with a "last read" watermark.
  * Blank lines are dropped — they carry nothing worth hearing aloud.
  */
export class TerminalOutputBuffer {
  private lines: string[] = [];
  private readIndex = 0;
  /** The current, still-unterminated line. */
  private partial = '';
  /** Whether the partial line, as it currently stands, was read aloud. */
  private partialRead = false;
  /** A trailing incomplete escape sequence held for the next chunk. */
  private pendingEscape = '';
  /** Committed lines dropped by the ring cap, for `totalSeen` maths. */
  private dropped = 0;

  /** Feed raw terminal output (may contain partial lines / ANSI codes). */
  feed(data: string): void {
    const [complete, pending] = splitIncompleteEscape(
      this.pendingEscape + data,
    );
    this.pendingEscape = pending;
    const cleaned = stripEscapes(complete, true);
    for (let i = 0; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (ch === '\n') {
        this.commitPartial();
      } else if (ch === '\r') {
        // `\r\n` is a newline (the `\n` commits); a bare `\r` sends the
        // cursor home, so what follows overwrites this line — a progress
        // bar reads as its latest state, not every state concatenated.
        if (cleaned[i + 1] !== '\n') {
          this.partial = '';
          this.partialRead = false;
        }
      } else if (ch === '\b') {
        this.partial = this.partial.slice(0, -1);
        this.partialRead = false;
      } else {
        this.partial += ch;
        this.partialRead = false;
      }
    }
    this.trimToCap();
  }

  private commitPartial(): void {
    const line = this.partial.trimEnd();
    const wasRead = this.partialRead;
    this.partial = '';
    this.partialRead = false;
    if (!line.trim()) {
      return;
    }
    const allRead = this.readIndex >= this.lines.length;
    this.lines.push(line);
    if (wasRead && allRead) {
      // Read while unterminated, then finished with nothing new added:
      // it stays read instead of being announced a second time.
      this.readIndex = this.lines.length;
    }
    this.trimToCap();
  }

  private trimToCap(): void {
    const partialCount = this.partialLine() ? 1 : 0;
    const excess =
      this.lines.length + partialCount - TERMINAL_BUFFER_MAX_LINES;
    if (excess > 0) {
      this.lines.splice(0, excess);
      this.dropped += excess;
      this.readIndex = Math.max(0, this.readIndex - excess);
    }
  }

  /** The unterminated last line, or undefined when there is none. */
  private partialLine(): string | undefined {
    const line = this.partial.trimEnd();
    return line.trim() ? line : undefined;
  }

  /** All buffered lines, oldest first, including the unterminated tail. */
  getLines(): string[] {
    const partial = this.partialLine();
    return partial ? [...this.lines, partial] : [...this.lines];
  }

  get lineCount(): number {
    return this.getLines().length;
  }

  /**
    * Monotonic count of lines ever seen (dropped + buffered), so a
    * caller can snapshot "where output stood" and later ask what
    * arrived since, even after the ring cap dropped old lines.
    */
  get totalSeen(): number {
    return this.dropped + this.lineCount;
  }

  /** Lines that arrived after a `totalSeen` snapshot. */
  linesSince(seen: number): string[] {
    const all = this.getLines();
    const skip = Math.max(0, Math.min(seen - this.dropped, all.length));
    return all.slice(skip);
  }

  get unreadCount(): number {
    return this.unreadLines().length;
  }

  /** Lines not yet read aloud. */
  unreadLines(): string[] {
    const unread = this.lines.slice(this.readIndex);
    const partial = this.partialLine();
    if (partial && !this.partialRead) {
      unread.push(partial);
    }
    return unread;
  }

  /** Mark everything currently buffered as read. */
  markAllRead(): void {
    this.readIndex = this.lines.length;
    this.partialRead = true;
  }

  /**
    * Mark only the lines up to a `totalSeen` snapshot as read. Lines
    * that arrived while those were being spoken stay unread, instead
    * of being marked read without ever being heard.
    */
  markReadUpTo(seen: number): void {
    const target = seen - this.dropped;
    if (target >= this.lines.length + (this.partialLine() ? 1 : 0)) {
      this.readIndex = this.lines.length;
      this.partialRead = true;
      return;
    }
    if (target > this.readIndex) {
      this.readIndex = Math.min(target, this.lines.length);
    }
  }

  /** Last buffered line, or undefined when the buffer is empty. */
  lastLine(): string | undefined {
    const all = this.getLines();
    return all[all.length - 1];
  }

  clear(): void {
    this.lines = [];
    this.readIndex = 0;
    this.partial = '';
    this.partialRead = false;
    this.pendingEscape = '';
    this.dropped = 0;
  }
}

/**
  * Spoken form for a batch of terminal lines. Short output is read
  * verbatim; long output is summarized with a count and the last line,
  * and the user is offered "read it all" for the rest.
  */
export function summarizeTerminalLines(lines: string[]): string {
  if (lines.length === 0) {
    return 'No terminal output.';
  }
  if (lines.length <= TERMINAL_SUMMARY_THRESHOLD) {
    const noun = lines.length === 1 ? 'line' : 'lines';
    return `Terminal output, ${lines.length} ${noun}: ${lines.join('\n')}`;
  }
  const last = lines[lines.length - 1];
  const clipped = last.length > 200 ? `${last.slice(0, 200)}…` : last;
  return (
    `Terminal output, ${lines.length} lines. ` +
    `Last line: ${clipped} ` +
    `Say "read it all" to hear everything.`
  );
}

/** Spoken form for the whole buffer, verbatim (the user asked for it all). */
export function formatAllTerminalLines(lines: string[]): string {
  if (lines.length === 0) {
    return 'No terminal output captured yet. Run a command in the terminal first.';
  }
  const noun = lines.length === 1 ? 'line' : 'lines';
  return `Terminal output, ${lines.length} ${noun}: ${lines.join('\n')}`;
}

/**
  * Split verbatim terminal output into spoken chunks of at most
  * `maxChars`, so one huge line or fifty long ones never go to the
  * speech engine as a single unbounded utterance. The first chunk
  * carries the header; later chunks are marked as continuations, and
  * a single over-long line is split at a space when one is near.
  */
export function chunkTerminalSpeech(
  lines: string[],
  maxChars: number = TERMINAL_SPEECH_CHUNK_CHARS,
): string[] {
  if (lines.length === 0) {
    return [formatAllTerminalLines(lines)];
  }
  const limit = Math.max(80, Math.floor(maxChars) || TERMINAL_SPEECH_CHUNK_CHARS);
  const noun = lines.length === 1 ? 'line' : 'lines';
  const chunks: string[] = [];
  let current = `Terminal output, ${lines.length} ${noun}:`;
  const push = () => {
    if (current.trim()) {
      chunks.push(current);
    }
  };
  for (const line of lines) {
    let rest = line;
    while (rest.length > 0) {
      const room = limit - current.length - 1;
      if (rest.length <= room) {
        current += `\n${rest}`;
        rest = '';
      } else if (room < 40) {
        push();
        current = 'Continued:';
      } else {
        const cut = rest.lastIndexOf(' ', room);
        const at = cut >= 40 ? cut : room;
        current += `\n${rest.slice(0, at)}`;
        rest = rest.slice(at).trimStart();
        push();
        current = 'Continued:';
      }
    }
  }
  push();
  return chunks;
}
