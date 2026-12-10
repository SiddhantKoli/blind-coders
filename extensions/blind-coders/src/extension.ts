/**
 * Blind Coders — voice-first coding for blind and low-vision developers.
 *
 * Extension entry point. Wires VS Code commands to the Gradium voice layer
 * (gradium.ts), the audio layer (audio.ts) and the editor command handlers
 * (commands.ts), with the parser (parser.ts) in the middle.
 *
 * Key rules:
 * - No API key here, ever. GradiumVoice resolves it from settings/env.
 * - With no key, voice commands show one clear message and do nothing else.
 *   The "Simulate voice command" path still works without a key: spoken
 *   confirmations fall back to visible messages, so the whole pipeline can
 *   be tested with no mic and no key.
 * - The extension never crashes on voice errors; it reports and continues.
 */

import * as vscode from 'vscode';
import { GradiumVoice, NoApiKeyError } from './gradium';
import type { SttSession, S2sSession } from './gradium';
import { AudioPlayer, startMicCapture } from './audio';
import type { MicHandle } from './audio';
import * as cmd from './commands';
import { parseVoiceCommand } from './parser';

let voice: GradiumVoice | undefined;
let audioPlayer: AudioPlayer | undefined;
let listening = false;
let translating = false;
let sttSession: SttSession | undefined;
let s2sSession: S2sSession | undefined;
let micHandle: MicHandle | undefined;
let statusBar: vscode.StatusBarItem | undefined;
let output: vscode.OutputChannel | undefined;
let vadTimer: NodeJS.Timeout | undefined;

function log(message: string): void {
  output?.appendLine(`[blind-coders] ${message}`);
}

function updateStatus(speaking = false): void {
  if (!statusBar) {
    return;
  }
  if (voice && !voice.hasKey()) {
    statusBar.text = '$(circle-slash) Blind Coders: no API key';
    statusBar.tooltip =
      'Blind Coders — no Gradium API key. Set blindCoders.apiKey or the GRADIUM_API_KEY environment variable.';
  } else if (translating) {
    statusBar.text = '$(globe) Blind Coders: translating';
    statusBar.tooltip = 'Blind Coders is translating speech — click to stop';
  } else if (listening) {
    statusBar.text = speaking
      ? '$(mic-filled) Blind Coders: hearing you…'
      : '$(mic-filled) Blind Coders: listening';
    statusBar.tooltip = 'Blind Coders is listening — click to stop';
  } else {
    statusBar.text = '$(mic) Blind Coders';
    statusBar.tooltip = 'Blind Coders — click to start listening';
  }
}

/** Speak text via Gradium TTS; falls back to a visible message when it can't. */
async function speak(text: string): Promise<void> {
  try {
    await voice!.speak(text, (chunk) => audioPlayer?.play(chunk));
  } catch (err) {
    if (err instanceof NoApiKeyError) {
      // Keyless mode: the confirmation is still shown, so the simulate
      // path and all command handlers stay testable without a key.
      void vscode.window.showInformationMessage(`Blind Coders: ${text}`);
    } else {
      log(`speak failed: ${err instanceof Error ? err.message : String(err)}`);
      void vscode.window.showInformationMessage(`Blind Coders: ${text}`);
    }
  }
}

/** Guard wrapper: live voice features need a key; everything else still works. */
function requireVoice(): boolean {
  if (!voice!.hasKey()) {
    void vscode.window.showWarningMessage(
      'Blind Coders: no Gradium API key set. Set blindCoders.apiKey or the GRADIUM_API_KEY environment variable, then try again.',
    );
    return false;
  }
  return true;
}

/** Run one transcript (spoken or simulated) through the parser + handlers. */
async function dispatchVoiceCommand(transcript: string): Promise<void> {
  const intent = parseVoiceCommand(transcript);
  log(`heard: "${transcript}" -> ${intent.type}`);
  await cmd.executeIntent(intent, speak, {
    onStopListening: () => stopListening(),
    onStartTranslation: () => startTranslation(),
    onStopTranslation: () => stopTranslation(),
  });
}

async function startListening(): Promise<void> {
  if (listening) {
    return;
  }
  if (!requireVoice()) {
    return;
  }
  try {
    sttSession = await voice!.startListening(
      (text, isFinal) => {
        log(`heard (${isFinal ? 'final' : 'partial'}): ${text}`);
        if (isFinal) {
          void dispatchVoiceCommand(text);
        }
      },
      (vad) => {
        // Server VAD: low inactivity probability means the user is speaking.
        const speaking = vad.some((p) => p.inactivity_prob < 0.5);
        if (speaking) {
          updateStatus(true);
          if (vadTimer) {
            clearTimeout(vadTimer);
          }
          vadTimer = setTimeout(() => updateStatus(false), 800);
        }
      },
    );
    micHandle = startMicCapture(
      (chunk) => {
        void sttSession?.sendAudio(chunk);
      },
      (message) => {
        log(message);
        void vscode.window.showWarningMessage(message);
      },
    );
    listening = true;
    updateStatus();
    await speak('Listening. Say a command — for example, open file, go to line, or read selection.');
  } catch (err) {
    if (err instanceof NoApiKeyError) {
      void vscode.window.showWarningMessage(
        'Blind Coders: no Gradium API key set. Set blindCoders.apiKey or the GRADIUM_API_KEY environment variable.',
      );
    } else {
      log(`startListening failed: ${err instanceof Error ? err.message : String(err)}`);
      void vscode.window.showErrorMessage(
        `Blind Coders: could not start listening (${err instanceof Error ? err.message : String(err)})`,
      );
    }
  }
}

function stopListening(): void {
  if (vadTimer) {
    clearTimeout(vadTimer);
    vadTimer = undefined;
  }
  micHandle?.stop();
  micHandle = undefined;
  sttSession?.stop();
  sttSession = undefined;
  if (!listening) {
    return;
  }
  listening = false;
  updateStatus();
  void speak('Stopped listening.');
}

/** Start a Gradium speech-to-speech translation session (Phase 2). */
async function startTranslation(): Promise<void> {
  if (translating) {
    return;
  }
  if (!requireVoice()) {
    return;
  }
  try {
    s2sSession = await voice!.startSpeechToSpeech(
      (chunk) => audioPlayer?.play(chunk),
      (text) => {
        log(`translated: ${text}`);
      },
    );
    micHandle = startMicCapture(
      (chunk) => {
        void s2sSession?.sendAudio(chunk);
      },
      (message) => {
        log(message);
        void vscode.window.showWarningMessage(message);
      },
    );
    translating = true;
    updateStatus();
    await speak('Translating. Speak, and I will speak it back in the target language.');
  } catch (err) {
    log(`startTranslation failed: ${err instanceof Error ? err.message : String(err)}`);
    void vscode.window.showErrorMessage(
      `Blind Coders: could not start translation (${err instanceof Error ? err.message : String(err)})`,
    );
  }
}

function stopTranslation(): void {
  micHandle?.stop();
  micHandle = undefined;
  s2sSession?.stop();
  s2sSession = undefined;
  if (!translating) {
    return;
  }
  translating = false;
  updateStatus();
  void speak('Stopped translating.');
}

/**
 * Simulate a voice command: type a phrase and run it through the parser +
 * handlers exactly as if it were spoken. This is how the whole pipeline is
 * tested with no mic and no API key.
 */
async function simulateVoiceCommand(): Promise<void> {
  const phrase = await vscode.window.showInputBox({
    prompt: 'Type a voice command (e.g. "open file auth", "go to line forty two")',
    placeHolder: 'open file …',
  });
  if (!phrase?.trim()) {
    return;
  }
  await dispatchVoiceCommand(phrase);
}

export function activate(context: vscode.ExtensionContext): void {
  voice = new GradiumVoice();
  audioPlayer = new AudioPlayer(context);
  output = vscode.window.createOutputChannel('Blind Coders');
  statusBar = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100,
  );
  statusBar.command = 'blindCoders.toggleVoice';
  statusBar.show();
  updateStatus();
  context.subscriptions.push(statusBar, output, audioPlayer);

  const register = (
    id: string,
    handler: (...args: unknown[]) => unknown,
  ): void => {
    context.subscriptions.push(
      vscode.commands.registerCommand(`blindCoders.${id}`, handler),
    );
  };

  register('startListening', () => void startListening());
  register('stopListening', () => stopListening());
  register('toggleVoice', () => {
    if (listening) {
      stopListening();
    } else {
      void startListening();
    }
  });
  register('readSelection', () => void cmd.readSelection(speak));
  register('readErrors', () => void cmd.readProblems(speak));
  register('simulateVoiceCommand', () => void simulateVoiceCommand());
  register('startTranslation', () => void startTranslation());
  register('stopTranslation', () => stopTranslation());

  log('Blind Coders activated.');
  if (!voice.hasKey()) {
    log('No Gradium API key configured — voice features will ask for one.');
    updateStatus();
  }
}

export function deactivate(): void {
  if (vadTimer) {
    clearTimeout(vadTimer);
  }
  micHandle?.stop();
  sttSession?.stop();
  s2sSession?.stop();
  listening = false;
  translating = false;
  audioPlayer?.dispose();
}
