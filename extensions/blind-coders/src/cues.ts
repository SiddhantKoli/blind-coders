/**
  * Cue wiring decisions — which earcon (if any) an editor event earns.
  *
  * Pure TypeScript, no VS Code dependency, so the rules are unit-testable
  * (see src/test/cues.test.ts). extension.ts subscribes to the real VS Code
  * events and calls these; nothing here touches the editor.
  *
  * Honest wiring rules — a cue only ever plays for the event it names:
  * - A build task ending with exit code 0 plays `buildPassed`.
  * - A test task ending with a non-zero exit code plays `testFailed`.
  *   A test task that passes plays no cue: there is no "test passed" tone
  *   in the pattern table, and reusing the build chime would mislabel it.
  * - A task with no exit code (terminated) or any other task group plays
  *   no cue.
  * - `errorFound` plays only when the error count for a file goes UP
  *   (new errors appeared). Edits that fix errors, or a first look at a
  *   file whose errors were already there, stay silent.
  */

import type { EarconKind } from './earcons';

export type CueTaskGroup = 'build' | 'test' | 'other';

/**
  * Which cue a finished task earns, if any. `exitCode` is undefined when
  * the task was terminated rather than finishing.
  */
export function taskEndCue(
  exitCode: number | undefined,
  group: CueTaskGroup,
): EarconKind | undefined {
  if (exitCode === undefined) {
    return undefined;
  }
  if (group === 'build' && exitCode === 0) {
    return 'buildPassed';
  }
  if (group === 'test' && exitCode !== 0) {
    return 'testFailed';
  }
  return undefined;
}

/**
  * Tracks error counts per file so `errorFound` fires only on new errors.
  * A file seen for the first time counts as "no errors before", so errors
  * that appear with it are new by definition — the diagnostics event only
  * fires when something changed.
  */
export class CueTracker {
  private readonly errorCounts = new Map<string, number>();

  /** Bound the map: a long session must not remember every file ever. */
  private static readonly MAX_TRACKED_FILES = 500;

  /**
    * Feed the current error count for one file. Returns 'errorFound'
    * when the count rose since the last feed, otherwise undefined.
    */
  diagnosticsCue(uri: string, errorCount: number): EarconKind | undefined {
    if (!Number.isFinite(errorCount)) {
      return undefined;
    }
    const count = Math.max(0, Math.floor(errorCount));
    const previous = this.errorCounts.get(uri) ?? 0;
    // Refresh recency, then evict the oldest entries past the cap.
    this.errorCounts.delete(uri);
    this.errorCounts.set(uri, count);
    while (this.errorCounts.size > CueTracker.MAX_TRACKED_FILES) {
      const oldest = this.errorCounts.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.errorCounts.delete(oldest);
    }
    return count > previous ? 'errorFound' : undefined;
  }

  /** Forget a file (e.g. it was closed). Test/debug hook. */
  forget(uri: string): void {
    this.errorCounts.delete(uri);
  }
}
