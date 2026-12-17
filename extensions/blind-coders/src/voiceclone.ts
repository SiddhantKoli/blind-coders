/**
  * Voice clone setup flow ("clone my voice").
  *
  * Asks for a ~10 second audio sample of the user's voice, validates it,
  * sends it to Gradium's voiceCreate, and saves the returned voice UID into
  * the `blindCoders.voiceId` setting so all later readback uses the cloned
  * voice.
  *
  * SDK call verified against @gradium/sdk 0.2.0 (see GradiumVoice.cloneVoice
  * in gradium.ts): `voiceCreate(audio, { language, name, filename,
  * inputFormat })` -> `Voice { uid, ... }`.
  *
  * Honest limits:
  * - Needs a Gradium API key and a real voice sample from the user. With no
  *   key, or no sample file, it explains clearly and stops — nothing is
  *   uploaded, nothing is saved.
  * - The SDK call itself cannot be tested end-to-end without a key and a
  *   sample. Everything up to it (key check, file pick, validation, settings
  *   write) is covered by tests using injected dependencies.
  */

import * as vscode from 'vscode';
import { GradiumVoice, readVoiceSettings } from './gradium';
import type { SpeakFn } from './commands';
import { LANGUAGE_NAMES } from './parser';
import {
  validateVoiceSample,
  buildVoiceCreateOptions,
} from './voiceSample';

/** Minimal surface cloneVoiceFlow needs — GradiumVoice satisfies this, and
  *  tests pass a fake instead of calling the real SDK. */
export interface CloneVoiceClient {
  hasKey(): boolean;
  cloneVoice(
    audio: Uint8Array,
    options: { language?: string; name?: string; filename?: string; inputFormat?: string },
  ): Promise<{ uid: string; name?: string }>;
}

/** VS Code interactions, injected so tests can stub them. */
export interface VoiceCloneDeps {
  pickSampleFile(): Promise<vscode.Uri | undefined>;
  readSampleFile(uri: vscode.Uri): Promise<Uint8Array>;
  saveVoiceId(uid: string): Promise<void>;
  pickLanguage(defaultLanguage: string): Promise<string | undefined>;
}

const SAMPLE_FILTERS: Record<string, string[]> = {
  'Voice recordings': ['wav', 'mp3'],
};

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export const defaultVoiceCloneDeps: VoiceCloneDeps = {
  async pickSampleFile(): Promise<vscode.Uri | undefined> {
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: false,
      filters: SAMPLE_FILTERS,
      title: 'Pick a voice sample (~10 seconds, .wav or .mp3)',
    });
    return picked?.[0];
  },

  async readSampleFile(uri: vscode.Uri): Promise<Uint8Array> {
    return vscode.workspace.fs.readFile(uri);
  },

  async saveVoiceId(uid: string): Promise<void> {
    await vscode.workspace
      .getConfiguration('blindCoders')
      .update('voiceId', uid, vscode.ConfigurationTarget.Global);
  },

  async pickLanguage(defaultLanguage: string): Promise<string | undefined> {
    const items = Object.entries(LANGUAGE_NAMES).map(([name, code]) => ({
      label: titleCase(name),
      description: code,
      picked: code === defaultLanguage,
    }));
    const picked = await vscode.window.showQuickPick(items, {
      placeHolder: 'What language is the recording in?',
    });
    return picked?.description;
  },
};

/**
  * Run the clone-my-voice flow. Every failure path ends with a spoken
  * explanation and nothing half-saved.
  */
export async function cloneVoiceFlow(
  voice: CloneVoiceClient,
  speak: SpeakFn,
  deps: VoiceCloneDeps = defaultVoiceCloneDeps,
): Promise<void> {
  if (!voice.hasKey()) {
    await speak(
      'To clone your voice I need a Gradium API key first. ' +
        'Run "Blind Coders: Set Gradium API Key" or set the GRADIUM_API_KEY ' +
        'environment variable, then say clone my voice again.',
    );
    return;
  }
  await speak(
    'Pick a recording of your voice, about 10 seconds of clear speech, ' +
      'in .wav or .mp3 format.',
  );
  const uri = await deps.pickSampleFile();
  if (!uri) {
    await speak('No file picked. Voice clone cancelled.');
    return;
  }
  let bytes: Uint8Array;
  try {
    bytes = await deps.readSampleFile(uri);
  } catch (err) {
    await speak(
      `I could not read that file (${err instanceof Error ? err.message : String(err)}).`,
    );
    return;
  }
  const problem = validateVoiceSample(uri.fsPath, bytes.length);
  if (problem) {
    await speak(problem);
    return;
  }
  const settings = readVoiceSettings();
  const defaultLanguage =
    settings.sourceLanguage === 'auto' ? 'en' : settings.sourceLanguage;
  const language = await deps.pickLanguage(defaultLanguage);
  if (!language) {
    await speak('Voice clone cancelled.');
    return;
  }
  await speak('Cloning your voice. This takes a few seconds.');
  try {
    const created = await voice.cloneVoice(
      bytes,
      buildVoiceCreateOptions(uri.fsPath, language),
    );
    await deps.saveVoiceId(created.uid);
    await speak(
      'Your voice is cloned and saved. I will use it for readback from now on.',
    );
  } catch (err) {
    await speak(
      `Voice clone failed: ${err instanceof Error ? err.message : String(err)}. ` +
        'Check the recording and your API key, then try again.',
    );
  }
}

/** Type guard so callers can pass the real GradiumVoice directly. */
export function asCloneVoiceClient(voice: GradiumVoice): CloneVoiceClient {
  return voice;
}
