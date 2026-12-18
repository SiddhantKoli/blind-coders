/**
 * First-run onboarding — pure TypeScript, no VS Code dependency.
 *
 * Before this, a new user got silence: no welcome, no pointer to the
 * push-to-talk key, no hint that "help" exists, and no word on which
 * keys are optional. For a blind user that is a dead end, not a
 * learning curve. The welcome is spoken once (globalState flag),
 * stays under one TTS utterance, and can be replayed any time with
 * "getting started" or Blind Coders: Welcome / Getting Started.
 */

/** globalState key: the welcome has been spoken on this machine. */
export const WELCOME_SEEN_KEY = 'blindCoders.welcomeSeen.v1';

/** Speak the welcome only when it has never been marked seen. */
export function shouldSpeakWelcome(seen: unknown): boolean {
  return seen !== true;
}

export interface WelcomeState {
  /** A Gradium key is configured (live voice ready). */
  hasGradiumKey?: boolean;
  /** On-device text-to-speech can read aloud with no key. */
  offlineTtsAvailable?: boolean;
}

/**
 * The welcome text. Key state is stated plainly and optionally:
 * nothing here requires a key to start, the free Gemini key is for
 * AI explanations only, and the offline download is named with its
 * command so the user can find it without seeing a menu.
 */
export function formatWelcome(state: WelcomeState = {}): string {
  const opening =
    'Welcome to Blind Coders. In the sidebar, hold Space to talk. ' +
    'Double-tap Space for where am I. Control Alt Space anywhere. ' +
    'Say help, stop speaking, or start tutorial. ' +
    'Try open file plus a name, read file, list errors, what changed. ' +
    'Edit, save, undo by voice. ' +
    'Say light mode or large text on if you see light. ' +
    'For Hindi, say Hindi mein bolo.';
  let keyLine: string;
  if (state.hasGradiumKey) {
    keyLine =
      'No setup needed; listening is ready. ' +
      'Gemini is optional for AI explanations.';
  } else if (state.offlineTtsAvailable) {
    keyLine =
      'No setup needed; offline voice is bundled and ready. ' +
      'Gradium and Gemini keys are optional upgrades.';
  } else {
    keyLine =
      'No setup needed for basic commands. ' +
      'Gradium and Gemini keys are optional upgrades.';
  }
  return (
    `${opening} ${keyLine} ` +
    'Press 1 and 2 together in the sidebar, or say getting started, ' +
    'to hear this again.'
  );
}
