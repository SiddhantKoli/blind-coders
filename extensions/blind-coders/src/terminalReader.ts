/**
  * TerminalReader — VS Code wiring for terminal read-aloud.
  *
  * Captures integrated-terminal output into a TerminalOutputBuffer
  * (terminal.ts) and reads it back through `speak`:
  *
  * - Capture: the stable shell-integration API. On
  *   `onDidStartTerminalShellExecution` the execution's output stream
  *   (`execution.read()`) is fed into the buffer. `onDidWriteTerminalData`
  *   is a PROPOSED API (`terminalDataWriteEvent`): on a host that has
  *   not granted the proposal, merely ACCESSING
  *   `window.onDidWriteTerminalData` throws. It is therefore probed
  *   inside try/catch and only used when the probe returns a function;
  *   otherwise the stable shell-integration stream feed is used, and
  *   when raw events are used the stream feed is skipped to avoid
  *   double-counting. Never touch the property outside the probe: an
  *   unguarded access here killed activation on real Windows (no
  *   commands, no view provider, orphan status bar).
  * - Auto-announce: on `onDidEndTerminalShellExecution` a one-line
  *   summary of the finished command is spoken (last output line plus
  *   exit code). Nothing is spoken while the terminal is idle — data
  *   events alone never trigger speech.
  * - Terminals without shell integration (e.g. a plain REPL) simply
  *   contribute nothing; read-aloud then says so instead of crashing.
  *
  * Nothing here touches the Gradium key: it only moves local text.
  */

import * as vscode from 'vscode';
import {
  TerminalOutputBuffer,
  chunkTerminalSpeech,
  summarizeTerminalLines,
} from './terminal';
import type { SpeakFn, TerminalReaderLike } from './terminal';
import type { SpeechPriority } from './speechQueue';

type WriteTerminalDataEvent = {
  terminal: vscode.Terminal;
  data: string;
};

/** Guarded probe for the proposed terminalDataWriteEvent API. */
function probeRawDataEvent():
  | vscode.Event<WriteTerminalDataEvent>
  | undefined {
  try {
    const candidate = (
      vscode.window as unknown as {
        onDidWriteTerminalData?: vscode.Event<WriteTerminalDataEvent>;
      }
    ).onDidWriteTerminalData;
    return typeof candidate === 'function' ? candidate : undefined;
  } catch {
    // Proposal not granted on this host: accessing the property
    // throws. Fall back to stable shell integration.
    return undefined;
  }
}

export class TerminalReader implements TerminalReaderLike, vscode.Disposable {
  private readonly buffer = new TerminalOutputBuffer();
  private readonly disposables: vscode.Disposable[] = [];
  /**
    * Where output stood when each execution started (`totalSeen`, so the
    * ring cap dropping old lines cannot shift the slice), plus a private
    * buffer per execution on the stream path so a second terminal's
    * output interleaved into the shared buffer is never announced as
    * this command's last line.
    */
  private readonly executionStart = new Map<
    vscode.TerminalShellExecution,
    { seen: number; local?: TerminalOutputBuffer }
  >();
  private readonly rawDataEvent:
    | vscode.Event<WriteTerminalDataEvent>
    | undefined;
  private started = false;

  /**
    * @param announce speaks one-line summaries when a command finishes.
    *   Fire-and-forget: failures are swallowed so terminal events can
    *   never break the editor. A failed command announces at 'error'
    *   priority (preempts readback, see speechQueue.ts); a successful
    *   one queues normally behind whatever is speaking.
    */
  constructor(
    private readonly announce: (
      text: string,
      priority: SpeechPriority,
    ) => void,
  ) {
    this.rawDataEvent = probeRawDataEvent();
  }

  /** Subscribe to terminal events. Safe to call once; extra calls no-op. */
  start(context: vscode.ExtensionContext): void {
    if (this.started) {
      return;
    }
    this.started = true;

    if (this.rawDataEvent) {
      const rawDataEvent = this.rawDataEvent;
      this.disposables.push(
        rawDataEvent((event) => {
          this.buffer.feed(event.data);
        }),
      );
    }

    this.disposables.push(
      vscode.window.onDidStartTerminalShellExecution((event) => {
        const local = this.rawDataEvent
          ? undefined
          : new TerminalOutputBuffer();
        this.executionStart.set(event.execution, {
          seen: this.buffer.totalSeen,
          local,
        });
        if (this.rawDataEvent) {
          return;
        }
        // Stream this execution's output into the buffer in the background.
        void (async () => {
          try {
            for await (const chunk of event.execution.read()) {
              this.buffer.feed(chunk);
              local?.feed(chunk);
            }
          } catch {
            // The stream ends when the terminal closes; nothing to report.
          }
        })();
      }),
      vscode.window.onDidEndTerminalShellExecution((event) => {
        const start = this.executionStart.get(event.execution);
        this.executionStart.delete(event.execution);
        const newLines = start?.local
          ? start.local.getLines()
          : this.buffer.linesSince(start?.seen ?? this.buffer.totalSeen);
        this.announceCommandFinished(event, newLines);
      }),
    );
    for (const disposable of this.disposables) {
      context.subscriptions.push(disposable);
    }
  }

  /** Speak only the output that arrived since the last read. */
  async readNew(speak: SpeakFn): Promise<void> {
    const unread = this.buffer.unreadLines();
    if (unread.length === 0) {
      if (this.buffer.lineCount === 0) {
        await speak(
          'No terminal output captured yet. Run a command in the terminal first.',
        );
      } else {
        await speak(
          `No new terminal output since the last read. Last line: ${this.buffer.lastLine()}`,
        );
      }
      return;
    }
    // Snapshot before speaking: output that arrives while this is being
    // spoken stays unread instead of being marked read unheard. Short
    // output is verbatim but still chunked, so a few enormous lines
    // never reach the speech engine as one unbounded utterance.
    const seen = this.buffer.totalSeen;
    const summary = summarizeTerminalLines(unread);
    if (summary.length <= 700) {
      await speak(summary);
    } else {
      for (const chunk of chunkTerminalSpeech(unread)) {
        await speak(chunk);
      }
    }
    this.buffer.markReadUpTo(seen);
  }

  /** Speak everything currently buffered, verbatim, in bounded chunks. */
  async readAll(speak: SpeakFn): Promise<void> {
    const seen = this.buffer.totalSeen;
    for (const chunk of chunkTerminalSpeech(this.buffer.getLines())) {
      await speak(chunk);
    }
    this.buffer.markReadUpTo(seen);
  }

  /** Test / debug hook: the live buffer contents. */
  getLines(): string[] {
    return this.buffer.getLines();
  }

  /** Lines not yet read aloud. */
  unreadLines(): string[] {
    return this.buffer.unreadLines();
  }

  /** Mark everything currently buffered as read. */
  markAllRead(): void {
    this.buffer.markAllRead();
  }

  /** Test / debug hook: feed output without a terminal. */
  feedForTest(data: string): void {
    this.buffer.feed(data);
  }

  dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.disposables.length = 0;
    this.executionStart.clear();
    this.started = false;
  }

  private announceCommandFinished(
    event: vscode.TerminalShellExecutionEndEvent,
    newLines: string[],
  ): void {
    try {
      const exitCode = event.exitCode;
      const outcome =
        exitCode === undefined
          ? 'finished with unknown exit code'
          : exitCode === 0
            ? 'finished successfully'
            : `finished with exit code ${exitCode}`;
      // One-line summary means one line: a huge command or last line is
      // truncated for the announcement (the full text is one
      // "read the terminal" away), never spoken unbounded.
      const clip = (text: string): string =>
        text.length > 200 ? `${text.slice(0, 200)}…` : text;
      const command = clip(event.execution.commandLine.value.trim());
      const commandPart = command
        ? `Command ${command} ${outcome}.`
        : `Command ${outcome}.`;
      const priority: SpeechPriority =
        exitCode !== undefined && exitCode !== 0 ? 'error' : 'normal';
      if (newLines.length === 0) {
        this.announce(`${commandPart} No output.`, priority);
        return;
      }
      this.announce(
        `${commandPart} Last line: ${clip(newLines[newLines.length - 1])}`,
        priority,
      );
    } catch {
      // Auto-announce must never break terminal handling.
    }
  }
}
