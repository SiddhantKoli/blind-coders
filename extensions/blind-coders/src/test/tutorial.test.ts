/**
 * Guided-tutorial unit tests — plain node:test, no VS Code host.
 *
 * Load-bearing checks: every practice phrase the tutorial teaches
 * parses to the intent it claims (in English and Hindi), progress
 * survives a simulated restart through the store, and no spoken
 * lesson blows the one-utterance cap.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TUTORIAL_LESSONS,
  TUTORIAL_STATE_KEY,
  emptyTutorialProgress,
  formatLesson,
  formatTutorialProgress,
  markPracticeDone,
  nextLesson,
  previousLesson,
  restartTutorial,
  sanitizeTutorialProgress,
  startTutorial,
} from '../tutorialPure';
import type { TutorialProgress } from '../tutorialPure';
import * as tutorialHandlers from '../tutorialHandlers';
import type { TutorialStore } from '../tutorialHandlers';
import { parseVoiceCommand } from '../parser';
import { formatHelp, resolveHelpTopic } from '../help';
import { MAX_SPOKEN_CHARS } from '../spoken';

function fakeStore(): { store: TutorialStore; state: Map<string, unknown> } {
  const state = new Map<string, unknown>();
  return {
    state,
    store: {
      get: (key) => state.get(key),
      update: async (key, value) => {
        state.set(key, value);
      },
    },
  };
}

function collector(): { spoken: string[]; speak: (t: string) => Promise<void> } {
  const spoken: string[] = [];
  return {
    spoken,
    speak: async (text) => {
      spoken.push(text);
    },
  };
}

test('nine lessons in order: talking, seeing, help, where, edit, bookmarks, errors, git, hindi', () => {
  assert.deepEqual(
    TUTORIAL_LESSONS.map((lesson) => lesson.id),
    ['talking', 'seeing', 'help', 'where-am-i', 'open-read-edit', 'bookmarks', 'errors', 'git', 'hindi-and-stop'],
  );
});

test('every practice phrase parses to its claimed intent', () => {
  for (const lesson of TUTORIAL_LESSONS) {
    assert.equal(
      parseVoiceCommand(lesson.practicePhrase).type,
      lesson.practiceIntent,
      `"${lesson.practicePhrase}" (${lesson.id})`,
    );
  }
});

test('every spoken lesson fits one utterance and names its practice', () => {
  TUTORIAL_LESSONS.forEach((lesson, index) => {
    const progress: TutorialProgress = {
      ...emptyTutorialProgress(),
      started: true,
      currentIndex: index,
    };
    const spoken = formatLesson(progress);
    assert.ok(
      spoken.length <= MAX_SPOKEN_CHARS,
      `${lesson.id} lesson is ${spoken.length} chars`,
    );
    assert.match(spoken, new RegExp(`Lesson ${index + 1} of 9`));
    assert.ok(spoken.includes(`"${lesson.practicePhrase}"`));
    assert.match(spoken, /next lesson/);
  });
});

test('sanitize repairs garbage, clamps the index, drops unknown ids', () => {
  assert.deepEqual(sanitizeTutorialProgress(undefined), emptyTutorialProgress());
  assert.deepEqual(sanitizeTutorialProgress('junk'), emptyTutorialProgress());
  const cleaned = sanitizeTutorialProgress({
    started: true,
    currentIndex: 99,
    completed: ['help', 'nope', 'help', 42],
    practiced: ['git', 'bogus'],
    finished: false,
  });
  assert.equal(cleaned.currentIndex, TUTORIAL_LESSONS.length - 1);
  assert.deepEqual(cleaned.completed, ['help']);
  assert.deepEqual(cleaned.practiced, ['git']);
  const negative = sanitizeTutorialProgress({
    started: true,
    currentIndex: -3,
  });
  assert.equal(negative.currentIndex, 0);
  // A finished tutorial with a tampered completed list is repaired.
  const finished = sanitizeTutorialProgress({
    started: true,
    finished: true,
    currentIndex: 0,
    completed: [],
  });
  assert.equal(finished.completed.length, TUTORIAL_LESSONS.length);
  assert.equal(finished.currentIndex, TUTORIAL_LESSONS.length - 1);
  // Finished without started is not trusted.
  assert.equal(
    sanitizeTutorialProgress({ finished: true }).finished,
    false,
  );
});

test('start resumes instead of wiping, restart clears every mark', () => {
  const fresh = startTutorial(emptyTutorialProgress());
  assert.equal(fresh.started, true);
  assert.equal(fresh.currentIndex, 0);
  const midway: TutorialProgress = {
    started: true,
    currentIndex: 2,
    completed: ['help', 'where-am-i'],
    practiced: ['help'],
    finished: false,
  };
  assert.deepEqual(startTutorial(midway), midway);
  assert.deepEqual(restartTutorial(), { ...emptyTutorialProgress(), started: true });
});

test('next/previous walk the lessons and respect both ends', () => {
  assert.equal(nextLesson(emptyTutorialProgress()).moved, 'not-started');
  assert.equal(previousLesson(emptyTutorialProgress()).moved, 'not-started');

  let progress = startTutorial(emptyTutorialProgress());
  assert.equal(previousLesson(progress).moved, 'at-start');

  const advanced = nextLesson(progress);
  assert.equal(advanced.moved, 'advanced');
  progress = advanced.progress;
  assert.equal(progress.currentIndex, 1);
  assert.deepEqual(progress.completed, ['talking']);

  const back = previousLesson(progress);
  assert.equal(back.moved, 'back');
  assert.equal(back.progress.currentIndex, 0);
  // Going back does not un-earn the completed mark.
  assert.deepEqual(back.progress.completed, ['talking']);

  progress = back.progress;
  for (let i = 0; i < TUTORIAL_LESSONS.length - 1; i += 1) {
    const step = nextLesson(progress);
    assert.equal(step.moved, 'advanced');
    progress = step.progress;
  }
  const last = nextLesson(progress);
  assert.equal(last.moved, 'finished');
  assert.equal(last.progress.finished, true);
  assert.equal(last.progress.completed.length, TUTORIAL_LESSONS.length);
  assert.equal(nextLesson(last.progress).moved, 'already-finished');
  assert.equal(previousLesson(last.progress).moved, 'already-finished');
});

test('practice marking matches by intent, once, only on its lesson', () => {
  const progress = startTutorial(emptyTutorialProgress());
  const done = markPracticeDone(progress, 'help');
  assert.deepEqual(done?.practiced, ['talking']);
  assert.equal(markPracticeDone(done!, 'help'), undefined, 'already done');
  assert.equal(markPracticeDone(progress, 'gitStatus'), undefined, 'wrong lesson');
  assert.equal(
    markPracticeDone(emptyTutorialProgress(), 'help'),
    undefined,
    'not started',
  );
});

test('progress summary speaks position, counts, and the restart hint', () => {
  assert.match(formatTutorialProgress(emptyTutorialProgress()), /start tutorial/);
  const midway: TutorialProgress = {
    started: true,
    currentIndex: 2,
    completed: ['help', 'where-am-i'],
    practiced: ['help'],
    finished: false,
  };
  const spoken = formatTutorialProgress(midway);
  assert.match(spoken, /lesson 3 of 9, getting help/);
  assert.match(spoken, /2 of 9 lessons completed/);
  assert.match(spoken, /1 practice prompt done/);
  const finished: TutorialProgress = {
    ...midway,
    currentIndex: 4,
    completed: TUTORIAL_LESSONS.map((lesson) => lesson.id),
    finished: true,
  };
  assert.match(formatTutorialProgress(finished), /finished all 9/);
  assert.match(formatTutorialProgress(finished), /restart tutorial/);
});

test('parser understands English tutorial phrases without hijacking', () => {
  const cases: Array<[string, string]> = [
    ['start tutorial', 'startTutorial'],
    ['start the tutorial', 'startTutorial'],
    ['guided tutorial', 'startTutorial'],
    ['resume tutorial', 'startTutorial'],
    ['continue tutorial', 'startTutorial'],
    ['next lesson', 'nextTutorialLesson'],
    ['previous lesson', 'previousTutorialLesson'],
    ['repeat lesson', 'repeatTutorialLesson'],
    ['what lesson am i on', 'repeatTutorialLesson'],
    ['tutorial practice', 'tutorialPractice'],
    ['practice prompt', 'tutorialPractice'],
    ['tutorial progress', 'tutorialProgress'],
    ['restart tutorial', 'restartTutorial'],
  ];
  for (const [phrase, type] of cases) {
    assert.equal(parseVoiceCommand(phrase).type, type, phrase);
  }
  // Sentences merely containing the words stay out of the tutorial.
  assert.notEqual(parseVoiceCommand('next lesson plan').type, 'nextTutorialLesson');
  assert.notEqual(
    parseVoiceCommand('do not start the tutorial').type,
    'startTutorial',
  );
  // Neighbouring commands keep their phrases.
  assert.equal(parseVoiceCommand('next error').type, 'nextError');
  assert.equal(parseVoiceCommand('continue reading').type, 'continueReading');
  assert.equal(parseVoiceCommand('teach me a command').type, 'teachCommand');
});

test('parser understands Hindi and Hinglish tutorial phrases', () => {
  const cases: Array<[string, string]> = [
    ['ट्यूटोरियल शुरू करो', 'startTutorial'],
    ['ट्यूटोरियल जारी रखो', 'startTutorial'],
    ['अगला पाठ', 'nextTutorialLesson'],
    ['पिछला लेसन', 'previousTutorialLesson'],
    ['पाठ दोहराओ', 'repeatTutorialLesson'],
    ['अभ्यास बताओ', 'tutorialPractice'],
    ['ट्यूटोरियल की प्रगति', 'tutorialProgress'],
    ['ट्यूटोरियल फिर से शुरू करो', 'restartTutorial'],
    ['tutorial shuru karo', 'startTutorial'],
    ['tutorial jaari rakho', 'startTutorial'],
    ['agla lesson', 'nextTutorialLesson'],
    ['pichla paath', 'previousTutorialLesson'],
    ['lesson dohrao', 'repeatTutorialLesson'],
    ['practice batao', 'tutorialPractice'],
    ['tutorial ki pragati', 'tutorialProgress'],
    ['tutorial dobara shuru karo', 'restartTutorial'],
  ];
  for (const [phrase, type] of cases) {
    assert.equal(parseVoiceCommand(phrase).type, type, phrase);
  }
  // Negated Hindi does not start anything.
  assert.notEqual(
    parseVoiceCommand('ट्यूटोरियल मत शुरू करो').type,
    'startTutorial',
  );
});

test('help topic lists the tutorial phrases', () => {
  assert.equal(resolveHelpTopic('tutorial')?.id, 'tutorial');
  assert.equal(resolveHelpTopic('lessons')?.id, 'tutorial');
  const spoken = formatHelp('tutorial');
  assert.match(spoken, /start tutorial/);
  assert.match(spoken, /next lesson/);
  assert.ok(spoken.length < 500);
  assert.ok(formatHelp().length < 500, 'overview stays one utterance');
});

test('handlers persist progress across a simulated restart', async () => {
  const { store, state } = fakeStore();
  const { spoken, speak } = collector();

  await tutorialHandlers.nextTutorialLesson(speak, store);
  assert.match(spoken.at(-1)!, /No tutorial is in progress/);

  await tutorialHandlers.startTutorialLesson(speak, store);
  assert.match(spoken.at(-1)!, /Starting the guided tutorial/);
  assert.match(spoken.at(-1)!, /Lesson 1 of 9: talking to Blind Coders/);
  assert.match(spoken.at(-1)!, /Practice: say "help"/);

  await tutorialHandlers.nextTutorialLesson(speak, store);
  assert.match(spoken.at(-1)!, /Lesson 2 of 9: light mode and large text/);
  const saved = state.get(TUTORIAL_STATE_KEY) as TutorialProgress;
  assert.equal(saved.currentIndex, 1);
  assert.deepEqual(saved.completed, ['talking']);

  // "Restart" the editor: a fresh start call resumes lesson 2.
  await tutorialHandlers.startTutorialLesson(speak, store);
  assert.match(spoken.at(-1)!, /Resuming the guided tutorial/);
  assert.match(spoken.at(-1)!, /Lesson 2 of 9/);

  await tutorialHandlers.previousTutorialLesson(speak, store);
  assert.match(spoken.at(-1)!, /Lesson 1 of 9/);
  await tutorialHandlers.previousTutorialLesson(speak, store);
  assert.match(spoken.at(-1)!, /first lesson already/);

  await tutorialHandlers.tutorialPractice(speak, store);
  assert.match(spoken.at(-1)!, /^Practice: say "help"\./);

  await tutorialHandlers.tutorialProgress(speak, store);
  assert.match(spoken.at(-1)!, /lesson 1 of 9/);
  assert.match(spoken.at(-1)!, /1 of 9 lessons completed/);
});

test('handlers finish, refuse to wipe, and restart on request', async () => {
  const { store } = fakeStore();
  const { spoken, speak } = collector();
  await tutorialHandlers.startTutorialLesson(speak, store);
  for (let i = 0; i < TUTORIAL_LESSONS.length; i += 1) {
    await tutorialHandlers.nextTutorialLesson(speak, store);
  }
  assert.match(spoken.at(-1)!, /Tutorial finished/);
  assert.match(spoken.at(-1)!, /talking to Blind Coders, light mode and large text/);

  await tutorialHandlers.startTutorialLesson(speak, store);
  assert.match(spoken.at(-1)!, /finished all 9 tutorial lessons/);
  await tutorialHandlers.nextTutorialLesson(speak, store);
  assert.match(spoken.at(-1)!, /finished all 9/);

  await tutorialHandlers.restartTutorialLesson(speak, store);
  assert.match(spoken.at(-1)!, /Restarting the guided tutorial/);
  assert.match(spoken.at(-1)!, /Lesson 1 of 9/);
  await tutorialHandlers.tutorialProgress(speak, store);
  assert.match(spoken.at(-1)!, /0 of 9 lessons completed/);
});

test('practice detection persists once and stays silent otherwise', async () => {
  const { store, state } = fakeStore();
  const { spoken, speak } = collector();
  await tutorialHandlers.startTutorialLesson(speak, store);
  spoken.length = 0;

  await tutorialHandlers.noteTutorialPractice('gitStatus', speak, store);
  assert.equal(spoken.length, 0, 'wrong lesson practice is silent');

  await tutorialHandlers.noteTutorialPractice('help', speak, store);
  assert.match(spoken.at(-1)!, /Practice done for lesson 1, talking to Blind Coders/);
  const saved = state.get(TUTORIAL_STATE_KEY) as TutorialProgress;
  assert.deepEqual(saved.practiced, ['talking']);

  await tutorialHandlers.noteTutorialPractice('help', speak, store);
  assert.equal(spoken.length, 1, 'second time is silent');

  await tutorialHandlers.nextTutorialLesson(speak, store);
  const lightIntent = parseVoiceCommand('light mode');
  assert.equal(lightIntent.type, 'setTheme');
  await tutorialHandlers.noteTutorialPractice(lightIntent.type, speak, store);
  assert.match(spoken.at(-1)!, /Practice done for lesson 2, light mode and large text/);
});

test('handlers still teach with no store, and say progress is unsaved', async () => {
  const { spoken, speak } = collector();
  await tutorialHandlers.startTutorialLesson(speak, undefined);
  assert.match(spoken.at(-1)!, /Lesson 1 of 9/);
  assert.match(spoken.at(-1)!, /cannot be saved in this window/);
  await tutorialHandlers.noteTutorialPractice('help', speak, undefined);
  assert.equal(spoken.length, 1, 'no store, no practice bookkeeping');
});
