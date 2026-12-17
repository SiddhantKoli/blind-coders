/**
 * Guided tutorial — handlers with persisted progress.
 *
 * Progress lives in VS Code globalState (per user, across workspaces):
 * learning the voice commands is about the person, not the project,
 * so finishing lesson 2 in one repo and opening another must resume
 * at lesson 3. The store is passed in by extension.ts
 * (context.globalState) through IntentHooks, which keeps these
 * handlers testable with a fake store; all lesson/state logic is pure
 * and lives in tutorialPure.ts.
 *
 * Every handler ends with a spoken confirmation or a clear spoken
 * reason, and none throws out to the caller. A missing store still
 * teaches: the lesson is spoken, only the saving is skipped and the
 * user is told progress cannot be kept in this window.
 */

import type { SpeakFn } from './commands';
import {
  TUTORIAL_STATE_KEY,
  currentLesson,
  formatLesson,
  formatPracticeDone,
  formatPracticePrompt,
  formatTutorialFinished,
  formatTutorialProgress,
  markPracticeDone,
  nextLesson,
  previousLesson,
  restartTutorial,
  sanitizeTutorialProgress,
  startTutorial,
} from './tutorialPure';
import type { TutorialProgress } from './tutorialPure';

/**
 * The slice of vscode.Memento the tutorial needs. extension.ts passes
 * context.globalState; tests pass a fake.
 */
export interface TutorialStore {
  get(key: string): unknown;
  update(key: string, value: unknown): PromiseLike<void>;
}

function loadProgress(store: TutorialStore | undefined): TutorialProgress {
  if (!store) {
    return sanitizeTutorialProgress(undefined);
  }
  try {
    return sanitizeTutorialProgress(store.get(TUTORIAL_STATE_KEY));
  } catch {
    return sanitizeTutorialProgress(undefined);
  }
}

/** Persist progress; false when there is no store or the write fails. */
async function saveProgress(
  store: TutorialStore | undefined,
  progress: TutorialProgress,
): Promise<boolean> {
  if (!store) {
    return false;
  }
  try {
    await store.update(TUTORIAL_STATE_KEY, progress);
    return true;
  } catch {
    return false;
  }
}

const NO_STORE_NOTE =
  ' Tutorial progress cannot be saved in this window, so it will not ' +
  'be remembered next time.';

const NOT_STARTED =
  'No tutorial is in progress. Say "start tutorial" to begin lesson 1.';

/**
 * "start tutorial" — begin lesson 1, or resume the lesson in
 * progress. A finished tutorial is not silently wiped: the user hears
 * they finished and how to restart.
 */
export async function startTutorialLesson(
  speak: SpeakFn,
  store: TutorialStore | undefined,
): Promise<void> {
  const before = loadProgress(store);
  if (before.finished) {
    await speak(formatTutorialProgress(before));
    return;
  }
  const progress = startTutorial(before);
  const saved = await saveProgress(store, progress);
  const opening = before.started
    ? 'Resuming the guided tutorial. '
    : 'Starting the guided tutorial. Five short lessons, one practice ' +
      'phrase each; go at your own pace. ';
  await speak(
    `${opening}${formatLesson(progress)}${saved ? '' : NO_STORE_NOTE}`,
  );
}

/** "next lesson" — mark this lesson done and speak the next one. */
export async function nextTutorialLesson(
  speak: SpeakFn,
  store: TutorialStore | undefined,
): Promise<void> {
  const { progress, moved } = nextLesson(loadProgress(store));
  if (moved === 'not-started') {
    await speak(NOT_STARTED);
    return;
  }
  if (moved === 'already-finished') {
    await speak(formatTutorialProgress(progress));
    return;
  }
  const saved = await saveProgress(store, progress);
  const spoken =
    moved === 'finished'
      ? formatTutorialFinished(progress)
      : formatLesson(progress);
  await speak(`${spoken}${saved ? '' : NO_STORE_NOTE}`);
}

/** "previous lesson" — step back and re-speak that lesson. */
export async function previousTutorialLesson(
  speak: SpeakFn,
  store: TutorialStore | undefined,
): Promise<void> {
  const before = loadProgress(store);
  const { progress, moved } = previousLesson(before);
  if (moved === 'not-started') {
    await speak(NOT_STARTED);
    return;
  }
  if (moved === 'already-finished') {
    await speak(formatTutorialProgress(progress));
    return;
  }
  if (moved === 'at-start') {
    await speak(
      `You are on the first lesson already. ${formatLesson(progress)}`,
    );
    return;
  }
  const saved = await saveProgress(store, progress);
  await speak(`${formatLesson(progress)}${saved ? '' : NO_STORE_NOTE}`);
}

/** "repeat lesson" — hear the current lesson again, unchanged. */
export async function repeatTutorialLesson(
  speak: SpeakFn,
  store: TutorialStore | undefined,
): Promise<void> {
  const progress = loadProgress(store);
  if (!progress.started) {
    await speak(NOT_STARTED);
    return;
  }
  await speak(formatLesson(progress));
}

/** "tutorial practice" — just the practice prompt, nothing else. */
export async function tutorialPractice(
  speak: SpeakFn,
  store: TutorialStore | undefined,
): Promise<void> {
  const progress = loadProgress(store);
  const lesson = currentLesson(progress);
  if (!lesson) {
    await speak(
      progress.started ? formatTutorialProgress(progress) : NOT_STARTED,
    );
    return;
  }
  await speak(formatPracticePrompt(lesson));
}

/** "tutorial progress" — where the user is, and what is done. */
export async function tutorialProgress(
  speak: SpeakFn,
  store: TutorialStore | undefined,
): Promise<void> {
  await speak(formatTutorialProgress(loadProgress(store)));
}

/** "restart tutorial" — clear every mark and speak lesson 1. */
export async function restartTutorialLesson(
  speak: SpeakFn,
  store: TutorialStore | undefined,
): Promise<void> {
  const progress = restartTutorial();
  const saved = await saveProgress(store, progress);
  await speak(
    `Restarting the guided tutorial from lesson 1. ${formatLesson(progress)}` +
      `${saved ? '' : NO_STORE_NOTE}`,
  );
}

/**
 * Practice detection: called after any non-tutorial intent executes.
 * When the user just said the current lesson's practice phrase, mark
 * it done (persisted) and say so — the tutorial never advances on its
 * own; "next lesson" stays the user's call. Silent otherwise.
 */
export async function noteTutorialPractice(
  intentType: string,
  speak: SpeakFn,
  store: TutorialStore | undefined,
): Promise<void> {
  if (!store) {
    return;
  }
  const updated = markPracticeDone(loadProgress(store), intentType);
  if (!updated) {
    return;
  }
  await saveProgress(store, updated);
  await speak(formatPracticeDone(updated));
}
