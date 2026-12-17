/**
 * Speech queue — pure TypeScript, no VS Code dependency.
 *
 * Every spoken confirmation, readback and announcement funnels through
 * one queue so two utterances can never talk over each other. Before
 * this, `speak()` in extension.ts ran concurrently per caller: a
 * terminal auto-announce landing mid-readback interleaved its PCM
 * chunks with the readback's in the audio webview, and the user heard
 * two voices at once — for a blind coder, speech IS the screen, so
 * overlapped speech is corrupted output, not a cosmetic glitch.
 *
 * Rules:
 * - One utterance at a time. Normal utterances speak in FIFO order.
 * - `error` priority jumps ahead of every queued normal utterance and
 *   preempts a normal utterance that is currently speaking (a failed
 *   build must not wait behind a two-minute file readback; the user
 *   can ask for the readback again). Errors never preempt errors.
 * - `stop()` cancels the current utterance and everything queued —
 *   the "stop speaking" command and push-to-talk barge-in both land
 *   here. Cancelled callers resolve `'cancelled'` instead of hanging
 *   or rejecting, so fire-and-forget `void speak(...)` stays safe.
 * - Cancellation is signalled with an AbortSignal. The speaker must
 *   stop emitting audio once it fires (extension.ts guards playback
 *   on it, gradium.ts closes the TTS stream, offlineVoice.ts kills
 *   the OS TTS process). The queue does not wait for a cancelled
 *   speaker to settle before starting the next utterance: a hung TTS
 *   stream must not mute everything after a stop.
 */

export type SpeechPriority = 'normal' | 'error';

/** How an enqueued utterance ended. Cancellation is not an error. */
export type SpeechOutcome = 'spoken' | 'cancelled';

/**
 * Speaks one utterance. Must stop producing audio when `signal`
 * aborts; may resolve or reject afterwards — the queue ignores a
 * cancelled speaker's late settlement either way.
 */
export type UtteranceSpeaker = (
  text: string,
  signal: AbortSignal,
) => Promise<void>;

interface QueuedUtterance {
  text: string;
  priority: SpeechPriority;
  controller: AbortController;
  resolve: (outcome: SpeechOutcome) => void;
  reject: (err: unknown) => void;
  settled: boolean;
}

export class SpeechQueue {
  private current: QueuedUtterance | undefined;
  private pending: QueuedUtterance[] = [];

  /**
   * @param speak speaks one utterance (see UtteranceSpeaker).
   * @param onCancelCurrent called when the currently-speaking
   *   utterance is cancelled (stop or error preemption), so the
   *   caller can silence audio already handed to the speakers —
   *   aborting the TTS stream alone cannot recall PCM the webview
   *   has already scheduled.
   */
  constructor(
    private readonly speak: UtteranceSpeaker,
    private readonly onCancelCurrent?: () => void,
  ) {}

  /** True while an utterance is speaking (queued ones do not count). */
  get speaking(): boolean {
    return this.current !== undefined;
  }

  /** Utterances waiting behind the current one. */
  get pendingCount(): number {
    return this.pending.length;
  }

  /**
   * Queue `text` to be spoken. Resolves `'spoken'` when it finishes,
   * `'cancelled'` when stop()/preemption cuts it off. Rejects only
   * when the speaker itself throws for a non-cancelled utterance.
   */
  enqueue(
    text: string,
    priority: SpeechPriority = 'normal',
  ): Promise<SpeechOutcome> {
    if (!text.trim()) {
      return Promise.resolve('spoken');
    }
    return new Promise<SpeechOutcome>((resolve, reject) => {
      const item: QueuedUtterance = {
        text,
        priority,
        controller: new AbortController(),
        resolve,
        reject,
        settled: false,
      };
      if (priority === 'error') {
        // Ahead of queued normal utterances, behind queued errors.
        const firstNormal = this.pending.findIndex(
          (queued) => queued.priority === 'normal',
        );
        if (firstNormal === -1) {
          this.pending.push(item);
        } else {
          this.pending.splice(firstNormal, 0, item);
        }
        if (this.current?.priority === 'normal') {
          // Preempt: the error speaks next, not after the readback.
          this.cancelCurrent();
        }
      } else {
        this.pending.push(item);
      }
      this.pump();
    });
  }

  /**
   * Stop speaking now: cancel the current utterance and drop
   * everything queued. Returns how many utterances were cancelled
   * (0 when nothing was speaking or queued).
   */
  stop(): number {
    let cancelled = 0;
    for (const item of this.pending) {
      this.settle(item, 'cancelled');
      cancelled += 1;
    }
    this.pending = [];
    if (this.current) {
      this.cancelCurrent();
      cancelled += 1;
    }
    return cancelled;
  }

  /** Start the next utterance when nothing is speaking. */
  private pump(): void {
    if (this.current || this.pending.length === 0) {
      return;
    }
    const item = this.pending.shift()!;
    this.current = item;
    let result: Promise<void>;
    try {
      result = this.speak(item.text, item.controller.signal);
    } catch (err) {
      // A speaker that throws synchronously must not jam the queue.
      result = Promise.reject(err);
    }
    result.then(
      () => this.finish(item),
      (err) => {
        if (item.settled) {
          // Cancelled earlier; its late failure is not news.
          return;
        }
        this.current = undefined;
        item.settled = true;
        item.reject(err);
        this.pump();
      },
    );
  }

  private finish(item: QueuedUtterance): void {
    if (item.settled) {
      return; // Cancelled while speaking; already resolved + replaced.
    }
    this.current = undefined;
    this.settle(item, 'spoken');
    this.pump();
  }

  /**
   * Cancel the speaking utterance and free the queue immediately,
   * without waiting for its speaker to notice the abort.
   */
  private cancelCurrent(): void {
    const item = this.current;
    if (!item) {
      return;
    }
    this.current = undefined;
    item.controller.abort();
    this.settle(item, 'cancelled');
    try {
      this.onCancelCurrent?.();
    } catch {
      // Silencing scheduled audio must never break cancellation.
    }
    this.pump();
  }

  private settle(item: QueuedUtterance, outcome: SpeechOutcome): void {
    if (item.settled) {
      return;
    }
    item.settled = true;
    item.resolve(outcome);
  }
}
