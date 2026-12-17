/**
 * Guided tutorial — pure TypeScript, no VS Code dependency.
 *
 * A new blind user cannot scan a menu or a README to learn the voice
 * commands, and the one-shot welcome (onboarding.ts) can only name a
 * few phrases. The tutorial teaches core skills one short lesson
 * at a time — talking, seeing, help, where am i, open/read/edit,
 * bookmarks, errors, git, Hindi and stopping — each ending
 * in a practice prompt: a real phrase to say out loud before moving
 * on. "Next lesson" / "previous lesson" walk the list at the user's
 * pace, and progress is persisted by the handler (globalState, so it
 * follows the user across workspaces) so closing the editor mid-way
 * resumes where they left off instead of restarting.
 *
 * Everything about the shape of that stored progress lives here so it
 * can be unit-tested with plain node: validating what comes back out
 * of storage, starting/resuming, stepping, marking practice done, and
 * shaping every spoken line. Every practice phrase below is a phrase
 * the parser really understands — tutorial.test.ts runs each one
 * through parseVoiceCommand and checks it lands on practiceIntent, so
 * the tutorial can never teach a dead phrase.
 */

/** One lesson: a short explanation plus one phrase to practise. */
export interface TutorialLesson {
  /** Stable id, persisted in progress (never rename: stored state). */
  id: string;
  /** Spoken title, e.g. "bookmarks". */
  title: string;
  /** The teaching, one or two short sentences. */
  body: string;
  /** The phrase the user is prompted to say, verbatim. */
  practicePhrase: string;
  /**
   * Intent type that phrase parses to. When the user actually says it
   * while this lesson is current, the practice counts as done.
   */
  practiceIntent: string;
  /** Extra spoken guidance around the practice phrase, if any. */
  practiceNote?: string;
}

export const TUTORIAL_LESSONS: TutorialLesson[] = [
  {
    id: 'talking',
    title: 'talking to Blind Coders',
    body:
      'In the Blind Coders sidebar, hold Space to talk and release Space when you finish. ' +
      'Double-tap Space to hear where am I. Control Alt Space starts listening from anywhere. ' +
      'Say "stop speaking" any time to silence my voice.',
    practicePhrase: 'help',
    practiceIntent: 'help',
  },
  {
    id: 'seeing',
    title: 'light mode and large text',
    body:
      'If you can see light, shapes, or colours, say "light mode" for a bright white screen, ' +
      'strong colours, and a big purple cursor. Say "large text on" for bigger words and buttons, ' +
      'or "large text off" to return to normal size.',
    practicePhrase: 'light mode',
    practiceIntent: 'setTheme',
  },
  {
    id: 'help',
    title: 'getting help',
    body:
      'Say "help" any time to hear the topics I can help with, then ' +
      '"help with" plus a topic, like "help with git", to hear example ' +
      'phrases for it. Help never changes your code, so it is always safe.',
    practicePhrase: 'help',
    practiceIntent: 'help',
  },
  {
    id: 'where-am-i',
    title: 'where am i',
    body:
      'Double-tap Space, or say "where am i", to hear the file, the function or class, and ' +
      'the line your cursor is on. Say "read this line" to hear the ' +
      'line itself. Together they are how you look around without eyes.',
    practicePhrase: 'where am i',
    practiceIntent: 'whereAmI',
  },
  {
    id: 'open-read-edit',
    title: 'open, read and edit',
    body:
      'Say "open file" plus a name, even an approximate name, to find and open it. ' +
      'Say "read file" or "read this line" to hear code. Edit by voice, then say "save file"; ' +
      'say "undo" if an edit was wrong.',
    practicePhrase: 'read file',
    practiceIntent: 'readFile',
  },
  {
    id: 'bookmarks',
    title: 'bookmarks',
    body:
      'A bookmark is a named place you can jump back to. Say "bookmark ' +
      'this line named" plus a name to set one, "go to bookmark" plus ' +
      'the name to return, and "list bookmarks" to hear them all.',
    practicePhrase: 'bookmark this line named practice',
    practiceIntent: 'addBookmark',
    practiceNote:
      'That makes a real bookmark called practice; say "delete ' +
      'bookmark practice" later if you do not want to keep it.',
  },
  {
    id: 'errors',
    title: 'errors',
    body:
      'Say "list errors" to hear the problems in this file, "next ' +
      'error" and "previous error" to walk through them, and "explain ' +
      'this error" for a plain-language explanation of the one at ' +
      'your cursor.',
    practicePhrase: 'list errors',
    practiceIntent: 'listErrors',
  },
  {
    id: 'git',
    title: 'git',
    body:
      'Say "what changed" to hear which files you have edited, ' +
      '"detailed git status" for branch and staging detail, "diff ' +
      'summary" for how much changed, and "last commits" for recent ' +
      'history. None of these change anything.',
    practicePhrase: 'what changed',
    practiceIntent: 'gitStatus',
  },
  {
    id: 'hindi-and-stop',
    title: 'Hindi and stopping',
    body:
      'For Hindi, say "hindi mein bolo" or "हिंदी में बोलो". Commands also work in Hindi and Hinglish. ' +
      'Say "stop speaking" to silence me, "stop listening" to end listening, and "help" whenever you are lost.',
    practicePhrase: 'stop speaking',
    practiceIntent: 'stopSpeaking',
  },
];

/** globalState key the handler persists progress under. */
export const TUTORIAL_STATE_KEY = 'blindCoders.tutorial.v1';

/**
 * Persisted progress. `currentIndex` is the lesson the user is on;
 * `completed` / `practiced` hold lesson ids. `finished` means every
 * lesson was stepped past — progress is kept (so "tutorial progress"
 * can still answer) until a restart clears it.
 */
export interface TutorialProgress {
  started: boolean;
  currentIndex: number;
  completed: string[];
  practiced: string[];
  finished: boolean;
}

/** Fresh progress: never started, on the first lesson. */
export function emptyTutorialProgress(): TutorialProgress {
  return {
    started: false,
    currentIndex: 0,
    completed: [],
    practiced: [],
    finished: false,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Keep only known lesson ids, de-duplicated, in lesson order. */
function sanitizeIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const known = new Set(TUTORIAL_LESSONS.map((lesson) => lesson.id));
  const kept = new Set<string>();
  for (const entry of raw) {
    if (typeof entry === 'string' && known.has(entry)) {
      kept.add(entry);
    }
  }
  return TUTORIAL_LESSONS.map((lesson) => lesson.id).filter((id) =>
    kept.has(id),
  );
}

/**
 * Validate whatever came out of globalState into clean progress.
 * Storage can hold anything (an older version's shape, a hand-edited
 * state file), so nothing is trusted: unknown lesson ids are dropped,
 * the index is clamped into range, and a finished tutorial whose
 * completed list was tampered with is repaired to all lessons done.
 */
export function sanitizeTutorialProgress(raw: unknown): TutorialProgress {
  if (!isRecord(raw)) {
    return emptyTutorialProgress();
  }
  const started = raw.started === true;
  const finished = started && raw.finished === true;
  const rawIndex = raw.currentIndex;
  const currentIndex =
    typeof rawIndex === 'number' && Number.isFinite(rawIndex)
      ? Math.min(
          TUTORIAL_LESSONS.length - 1,
          Math.max(0, Math.floor(rawIndex)),
        )
      : 0;
  const completed = finished
    ? TUTORIAL_LESSONS.map((lesson) => lesson.id)
    : sanitizeIds(raw.completed);
  return {
    started,
    currentIndex: finished ? TUTORIAL_LESSONS.length - 1 : currentIndex,
    completed,
    practiced: sanitizeIds(raw.practiced),
    finished,
  };
}

/** The lesson the user is on, or undefined when finished. */
export function currentLesson(
  progress: TutorialProgress,
): TutorialLesson | undefined {
  if (!progress.started || progress.finished) {
    return undefined;
  }
  return TUTORIAL_LESSONS[progress.currentIndex];
}

function withId(ids: string[], id: string): string[] {
  return sanitizeIds([...ids, id]);
}

/**
 * Start (or resume) the tutorial. A fresh start lands on lesson 1; an
 * in-progress tutorial resumes on its current lesson with completed
 * and practiced marks intact; a finished one stays finished — the
 * caller speaks the restart hint instead of silently wiping progress.
 */
export function startTutorial(
  progress: TutorialProgress,
): TutorialProgress {
  if (progress.started) {
    return progress;
  }
  return { ...emptyTutorialProgress(), started: true };
}

/** Restart from lesson 1 with every mark cleared. */
export function restartTutorial(): TutorialProgress {
  return { ...emptyTutorialProgress(), started: true };
}

/**
 * Step to the next lesson, marking the current one completed. Stepping
 * past the last lesson finishes the tutorial. Returns the new progress
 * plus what happened, so the handler can speak the right line; calling
 * it before starting or after finishing changes nothing.
 */
export function nextLesson(progress: TutorialProgress): {
  progress: TutorialProgress;
  moved: 'advanced' | 'finished' | 'not-started' | 'already-finished';
} {
  if (!progress.started) {
    return { progress, moved: 'not-started' };
  }
  if (progress.finished) {
    return { progress, moved: 'already-finished' };
  }
  const lesson = TUTORIAL_LESSONS[progress.currentIndex];
  const completed = withId(progress.completed, lesson.id);
  if (progress.currentIndex >= TUTORIAL_LESSONS.length - 1) {
    return {
      progress: { ...progress, completed, finished: true },
      moved: 'finished',
    };
  }
  return {
    progress: {
      ...progress,
      completed,
      currentIndex: progress.currentIndex + 1,
    },
    moved: 'advanced',
  };
}

/**
 * Step back one lesson. Completed/practiced marks are kept — going
 * back to re-hear a lesson does not un-earn it. At the first lesson
 * (or before starting / after finishing) nothing moves.
 */
export function previousLesson(progress: TutorialProgress): {
  progress: TutorialProgress;
  moved: 'back' | 'at-start' | 'not-started' | 'already-finished';
} {
  if (!progress.started) {
    return { progress, moved: 'not-started' };
  }
  if (progress.finished) {
    return { progress, moved: 'already-finished' };
  }
  if (progress.currentIndex <= 0) {
    return { progress, moved: 'at-start' };
  }
  return {
    progress: { ...progress, currentIndex: progress.currentIndex - 1 },
    moved: 'back',
  };
}

/**
 * Record that the user actually said the current lesson's practice
 * phrase (matched by intent type, so Hindi practice counts too).
 * Returns the updated progress, or undefined when the intent is not
 * this lesson's practice, it was already done, or no lesson is live.
 */
export function markPracticeDone(
  progress: TutorialProgress,
  intentType: string,
): TutorialProgress | undefined {
  const lesson = currentLesson(progress);
  if (
    !lesson ||
    lesson.practiceIntent !== intentType ||
    progress.practiced.includes(lesson.id)
  ) {
    return undefined;
  }
  return { ...progress, practiced: withId(progress.practiced, lesson.id) };
}

/** The practice prompt for a lesson, spoken at its end. */
export function formatPracticePrompt(lesson: TutorialLesson): string {
  const note = lesson.practiceNote ? ` ${lesson.practiceNote}` : '';
  return `Practice: say "${lesson.practicePhrase}".${note}`;
}

/**
 * One lesson as spoken text: position, title, teaching, practice
 * prompt, and how to move on. The last lesson points at finishing
 * instead of a next lesson that does not exist.
 */
export function formatLesson(progress: TutorialProgress): string {
  const lesson = currentLesson(progress);
  if (!lesson) {
    return formatTutorialProgress(progress);
  }
  const position = `Lesson ${progress.currentIndex + 1} of ${TUTORIAL_LESSONS.length}: ${lesson.title}.`;
  const moveOn =
    progress.currentIndex >= TUTORIAL_LESSONS.length - 1
      ? 'Say "next lesson" to finish the tutorial, or "previous lesson" to go back.'
      : 'Say "next lesson" when you are ready, or "previous lesson" to go back.';
  return `${position} ${lesson.body} ${formatPracticePrompt(lesson)} ${moveOn}`;
}

/** Spoken progress summary for "tutorial progress" and boundaries. */
export function formatTutorialProgress(progress: TutorialProgress): string {
  const total = TUTORIAL_LESSONS.length;
  if (!progress.started) {
    return (
      `The guided tutorial has ${total} short lessons: ` +
      `${TUTORIAL_LESSONS.map((lesson) => lesson.title).join(', ')}. ` +
      'Say "start tutorial" to begin.'
    );
  }
  if (progress.finished) {
    return (
      `You finished all ${total} tutorial lessons. ` +
      'Say "restart tutorial" to do them again, or "help" for more phrases.'
    );
  }
  const lesson = TUTORIAL_LESSONS[progress.currentIndex];
  const done = progress.completed.length;
  const practiced = progress.practiced.length;
  return (
    `Tutorial progress: lesson ${progress.currentIndex + 1} of ${total}, ` +
    `${lesson.title}. ${done} of ${total} lessons completed, ` +
    `${practiced} practice ${practiced === 1 ? 'prompt' : 'prompts'} done. ` +
    'Say "repeat lesson" to hear this lesson again.'
  );
}

/** Spoken line when the final lesson is stepped past. */
export function formatTutorialFinished(progress: TutorialProgress): string {
  const practiced = progress.practiced.length;
  return (
    `Tutorial finished. You completed all ${TUTORIAL_LESSONS.length} lessons ` +
    `(${TUTORIAL_LESSONS.map((lesson) => lesson.title).join(', ')}) and ` +
    `did ${practiced} of ${TUTORIAL_LESSONS.length} practice prompts. ` +
    'Say "help" to keep exploring, or "restart tutorial" to run it again.'
  );
}

/** Spoken nudge after the user says a lesson's practice phrase. */
export function formatPracticeDone(progress: TutorialProgress): string {
  const lesson = currentLesson(progress);
  if (!lesson) {
    return 'Practice done.';
  }
  return (
    `Practice done for lesson ${progress.currentIndex + 1}, ${lesson.title}. ` +
    'Say "next lesson" when you are ready.'
  );
}
