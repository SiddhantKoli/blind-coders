/**
  * Terminal output capture — pure TypeScript, no VS Code dependency.
  *
  * `TerminalOutputBuffer` holds the recent lines of integrated-terminal
  * output in a ring buffer and remembers how much of it has already been
  * read aloud, so "read the terminal" only speaks what's new. The VS Code
  * wiring (shell-integration events) lives in terminalReader.ts; this
  * module stays unit-testable with plain node (see src/test/terminal.test.ts).
  *
  * Nothing here touches the Gradium key: terminal output is local text.
  */

export type SpeakFn = (text: string) => Promise<void>;

/** How many recent terminal lines the buffer keeps. */
export const TERMINAL_BUFFER_MAX_LINES = 50;

/** Above this many lines, "read terminal" summarizes instead of dumping. */
export const TERMINAL_SUMMARY_THRESHOLD = 10;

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

/** Strip ANSI colour / cursor escape sequences and carriage returns. */
export function stripAnsi(text: string): string {
  return text
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '')
    .replace(/\x1b[()][0-9A-Z]/g, '')
    .replace(/\r/g, '');
}

/**
  * Ring buffer of recent terminal lines with a "last read" watermark.
  * Blank lines are dropped — they carry nothing worth hearing aloud.
  */
export class TerminalOutputBuffer {
  private lines: string[] = [];
  private readIndex = 0;

  /** Feed raw terminal output (may contain partial lines / ANSI codes). */
  feed(data: string): void {
    const cleaned = stripAnsi(data);
    for (const rawLine of cleaned.split('\n')) {
      const line = rawLine.trimEnd();
      if (!line.trim()) {
        continue;
      }
      this.lines.push(line);
    }
    if (this.lines.length > TERMINAL_BUFFER_MAX_LINES) {
      const dropped = this.lines.length - TERMINAL_BUFFER_MAX_LINES;
      this.lines.splice(0, dropped);
      this.readIndex = Math.max(0, this.readIndex - dropped);
    }
  }

  /** All buffered lines, oldest first. */
  getLines(): string[] {
    return [...this.lines];
  }

  get lineCount(): number {
    return this.lines.length;
  }

  get unreadCount(): number {
    return this.lines.length - this.readIndex;
  }

  /** Lines not yet read aloud. */
  unreadLines(): string[] {
    return this.lines.slice(this.readIndex);
  }

  /** Mark everything currently buffered as read. */
  markAllRead(): void {
    this.readIndex = this.lines.length;
  }

  /** Last buffered line, or undefined when the buffer is empty. */
  lastLine(): string | undefined {
    return this.lines[this.lines.length - 1];
  }

  clear(): void {
    this.lines = [];
    this.readIndex = 0;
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
  return (
    `Terminal output, ${lines.length} lines. ` +
    `Last line: ${lines[lines.length - 1]} ` +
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
