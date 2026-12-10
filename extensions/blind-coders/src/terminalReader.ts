/**
  * TerminalReader — VS Code wiring for terminal read-aloud.
  *
  * Captures integrated-terminal output into a TerminalOutputBuffer
  * (terminal.ts) and reads it back through `speak`:
  *
  * - Capture: the stable shell-integration API. On
  *   `onDidStartTerminalShellExecution` the execution's output stream
  *   (`execution.read()`) is fed into the buffer. `onDidWriteTerminalData`
  *   / `terminal.onDidWriteData` do not exist in the @types/vscode 1.85
  *   API this extension targets, so if a newer host exposes
  *   `window.onDidWriteTerminalData` it is used instead (detected at
  *   runtime, never assumed) and the stream feed is skipped to avoid
  *   double-counting the same output.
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
  formatAllTerminalLines,
  summarizeTerminalLines,
} from './terminal';
import type { SpeakFn, TerminalReaderLike } from './terminal';

type WriteTerminalDataEvent = {
  terminal: vscode.Terminal;
  data: string;
};

export class TerminalReader implements TerminalReaderLike, vscode.Disposable {
  private readonly buffer = new TerminalOutputBuffer();
  private readonly disposables: vscode.Disposable[] = [];
  /** Buffer line count when each execution started, for the end summary. */
  private readonly executionStart = new Map<vscode.TerminalShellExecution, number>();
  private readonly useRawDataEvents: boolean;
  private started = false;

  /**
    * @param announce speaks one-line summaries when a command finishes.
    *   Fire-and-forget: failures are swallowed so terminal events can
    *   never break the editor.
    */
  constructor(private readonly announce: (text: string) => void) {
    const windowWithProposed = vscode.window as unknown as {
      onDidWriteTerminalData?: vscode.Event<WriteTerminalDataEvent>;
    };
    this.useRawDataEvents =
      typeof windowWithProposed.onDidWriteTerminalData === 'function';
  }

  /** Subscribe to terminal events. Safe to call once; extra calls no-op. */
  start(context: vscode.ExtensionContext): void {
    if (this.started) {
      return;
    }
    this.started = true;

    if (this.useRawDataEvents) {
      const windowWithProposed = vscode.window as unknown as {
        onDidWriteTerminalData: vscode.Event<WriteTerminalDataEvent>;
      };
      this.disposables.push(
        windowWithProposed.onDidWriteTerminalData((event) => {
          this.buffer.feed(event.data);
        }),
      );
    }

    this.disposables.push(
      vscode.window.onDidStartTerminalShellExecution((event) => {
        this.executionStart.set(event.execution, this.buffer.lineCount);
        if (this.useRawDataEvents) {
          return;
        }
        // Stream this execution's output into the buffer in the background.
        void (async () => {
          try {
            for await (const chunk of event.execution.read()) {
              this.buffer.feed(chunk);
            }
          } catch {
            // The stream ends when the terminal closes; nothing to report.
          }
        })();
      }),
      vscode.window.onDidEndTerminalShellExecution((event) => {
        const startIndex =
          this.executionStart.get(event.execution) ?? this.buffer.lineCount;
        this.executionStart.delete(event.execution);
        this.announceCommandFinished(event, startIndex);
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
    await speak(summarizeTerminalLines(unread));
    this.buffer.markAllRead();
  }

  /** Speak everything currently buffered, verbatim. */
  async readAll(speak: SpeakFn): Promise<void> {
    await speak(formatAllTerminalLines(this.buffer.getLines()));
    this.buffer.markAllRead();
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
    this.started = false;
  }

  private announceCommandFinished(
    event: vscode.TerminalShellExecutionEndEvent,
    startIndex: number,
  ): void {
    try {
      const newLines = this.buffer.getLines().slice(startIndex);
      const exitCode = event.exitCode;
      const outcome =
        exitCode === undefined
          ? 'finished with unknown exit code'
          : exitCode === 0
            ? 'finished successfully'
            : `finished with exit code ${exitCode}`;
      const command = event.execution.commandLine.value;
      const commandPart = command ? ` Command ${command} ${outcome}.` : ` Command ${outcome}.`;
      if (newLines.length === 0) {
        this.announce(`${commandPart.trim()} No output.`);
        return;
      }
      this.announce(
        `${commandPart.trim()} Last line: ${newLines[newLines.length - 1]}`,
      );
    } catch {
      // Auto-announce must never break terminal handling.
    }
  }
}
