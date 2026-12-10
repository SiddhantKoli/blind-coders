/**
 * Microphone capture + speaker playback stubs (Phase 1).
 *
 * The VS Code extension host has no built-in microphone or speaker API, so
 * audio I/O needs a small native/helper layer. This module is the seam:
 * everything else calls these functions, and the implementation gets filled
 * in during Phase 1 without touching the Gradium or command code.
 *
 * Planned implementation (in order of preference):
 * 1. `node-record-lpcm16` (sox/rec/arecord under the hood) for capture and
 *    a tiny webview audio panel for playback — no native build step.
 * 2. If latency is bad, a small native helper binary bundled with the
 *    extension.
 *
 * Audio contract (matches the Gradium SDK):
 * - Capture: 24 kHz, 16-bit signed mono PCM, 80 ms chunks (1920 samples).
 * - Playback: 48 kHz, 16-bit signed mono PCM chunks from Gradium TTS/S2S.
 */

import * as vscode from 'vscode';

export interface MicHandle {
  /** Stop capture. */
  stop(): void;
}

/**
 * Start microphone capture. Calls `onChunk` with 24 kHz PCM chunks.
 * Currently a stub: announces that capture is not wired up yet.
 */
export function startMicCapture(
  _onChunk: (chunk: Uint8Array) => void,
): MicHandle {
  void vscode.window.showInformationMessage(
    'Blind Coders: microphone capture is not wired up yet (Phase 1). ' +
      'Voice commands from typed input work; live mic input is coming.',
  );
  return { stop: () => undefined };
}

/**
 * Play one 48 kHz PCM chunk through the speakers.
 * Currently a stub: logs the chunk size so the pipeline can be tested
 * end-to-end (STT -> command -> TTS) before real playback lands.
 */
export function playPcmChunk(chunk: Uint8Array): void {
  // TODO (Phase 1): route through a webview <audio> element or a native
  // player. The extension host itself cannot play sound.
  void chunk;
}
