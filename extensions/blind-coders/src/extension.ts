/**
 * Blind Coders — voice-first coding for blind and low-vision developers.
 *
 * Extension entry point. Wires VS Code commands to the Gradium voice layer
 * (gradium.ts) and the editor command handlers (commands.ts).
 *
 * Key rules:
 * - No API key here, ever. GradiumVoice resolves it from settings/env.
 * - With no key, voice commands show one clear message and do nothing else.
 * - The extension never crashes on voice errors; it reports and continues.
 */

import * as vscode from 'vscode';
import { GradiumVoice, NoApiKeyError } from './gradium';
import { startMicCapture, playPcmChunk } from './audio';
import * as cmd from './commands';

let voice: GradiumVoice | undefined;
let listening = false;
let micHandle: { stop(): void } | undefined;
let statusBar: vscode.StatusBarItem | undefined;
let output: vscode.OutputChannel | undefined;

function log(message: string): void {
  output?.appendLine(`[blind-coders] ${message}`);
}

function updateStatus(): void {
  if (!statusBar) {
    return;
  }
  statusBar.text = listening ? '$(mic-filled) Blind Coders: listening' : '$(mic) Blind Coders';
  statusBar.tooltip = listening
    ? 'Blind Coders is listening — click to stop'
    : 'Blind Coders — click to start listening';
}

/** Speak text via Gradium TTS; falls back to a visible message when it can't. */
async function speak(text: string): Promise<void> {
  try {
    await voice!.speak(text, playPcmChunk);
  } catch (err) {
    if (err instanceof NoApiKeyError) {
      void vscode.window.showWarningMessage(
        'Blind Coders: no Gradium API key. Set blindCoders.apiKey or the GRADIUM_API_KEY environment variable.',
      );
    } else {
      log(`speak failed: ${err instanceof Error ? err.message : String(err)}`);
      void vscode.window.showInformationMessage(`Blind Coders: ${text}`);
    }
  }
}

/** Guard wrapper: voice features need a key; everything else still works. */
function requireVoice(): boolean {
  if (!voice!.hasKey()) {
    void vscode.window.showWarningMessage(
      'Blind Coders: no Gradium API key set. Set blindCoders.apiKey or the GRADIUM_API_KEY environment variable, then try again.',
    );
    return false;
  }
  return true;
}

async function startListening(): Promise<void> {
  if (listening) {
    return;
  }
  if (!requireVoice()) {
    return;
  }
  try {
    const session = await voice!.startListening((text, isFinal) => {
      log(`heard (${isFinal ? 'final' : 'partial'}): ${text}`);
      if (isFinal) {
        void handleVoiceCommand(text);
      }
    });
    micHandle = startMicCapture((chunk) => {
      void session.sendAudio(chunk);
    });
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
  if (!listening) {
    return;
  }
  micHandle?.stop();
  micHandle = undefined;
  listening = false;
  updateStatus();
  void speak('Stopped listening.');
}

/** Very small command parser (Phase 1). Grows into a proper intent parser. */
async function handleVoiceCommand(transcript: string): Promise<void> {
  const text = transcript.trim().toLowerCase();
  const openMatch = text.match(/^open (?:file )?(.+)$/);
  const lineMatch = text.match(/^(?:go to|goto|line) (\d+)$/);
  if (openMatch) {
    await cmd.openFileByName(openMatch[1], speak);
  } else if (lineMatch) {
    await cmd.goToLine(parseInt(lineMatch[1], 10), speak);
  } else if (/read (?:the )?line/.test(text)) {
    await cmd.readCurrentLine(speak);
  } else if (/read (?:the )?selection/.test(text)) {
    await cmd.readSelection(speak);
  } else if (/read (?:the )?(?:problems|errors)/.test(text)) {
    await cmd.readProblems(speak);
  } else if (text === 'stop listening') {
    stopListening();
  } else {
    await speak(`I heard "${transcript}" but I don't know that command yet.`);
  }
}

export function activate(context: vscode.ExtensionContext): void {
  voice = new GradiumVoice();
  output = vscode.window.createOutputChannel('Blind Coders');
  statusBar = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100,
  );
  statusBar.command = 'blindCoders.toggleVoice';
  statusBar.show();
  updateStatus();
  context.subscriptions.push(statusBar, output);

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

  log('Blind Coders activated.');
  if (!voice.hasKey()) {
    log('No Gradium API key configured — voice features will ask for one.');
  }
}

export function deactivate(): void {
  micHandle?.stop();
  listening = false;
}
