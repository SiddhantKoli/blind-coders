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
    'Welcome to Blind Coders. In the sidebar, hold Space to talk, release to finish. ' +
    'Double-tap Space for where am I. Control Alt Space works anywhere. ' +
    'Say help, stop speaking, or start tutorial. ' +
    'Try open file plus a name, read file, list errors, and what changed for Git. ' +
    'Edit by voice, then save file or undo. ' +
    'Say light mode or large text on if you see light or shapes. ' +
    'For Hindi, say Hindi mein bolo.';
  let keyLine: string;
  if (state.hasGradiumKey) {
    keyLine =
      'Voice key set; listening is ready. ' +
      'Free Gemini key for AI: Blind Coders, Set Gemini API Key.';
  } else if (state.offlineTtsAvailable) {
    keyLine =
      'No voice key is set yet; built-in voice reads aloud. ' +
      'Run Blind Coders, Check Offline Voice, or set a Gradium key. ' +
      'Free Gemini key for AI: Set Gemini API Key.';
  } else {
    keyLine =
      'No voice key is set yet. Run Blind Coders, Check Offline Voice, or set a Gradium key. ' +
      'Free Gemini key for AI: Set Gemini API Key.';
  }
  return `${opening} ${keyLine} Say getting started to hear this again.`;
}
