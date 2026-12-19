/**
  * Microphone capture + speaker playback (Phase 1, real implementation).
  *
  * The VS Code extension host has no built-in microphone or speaker API, so:
  * - Capture: we spawn sox / arecord / rec directly and stream
  *   raw PCM. A chunker re-buffers the recorder's arbitrary-sized writes
  *   into the exact 80 ms frames Gradium expects (24 kHz, 16-bit mono,
  *   1920 samples = 3840 bytes).
  * - Playback: a small webview panel runs the Web Audio API and queues the
  *   48 kHz PCM chunks Gradium TTS/S2S returns, gaplessly.
  *
  * If no recorder binary is installed, capture fails gracefully with a clear
  * "install sox" message instead of crashing — the rest of the extension
  * (including the simulate-voice-command path) keeps working.
  */

import * as vscode from 'vscode';
import { spawn, spawnSync } from 'child_process';
import type { ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { earconPcm } from './earcons';
import type { EarconKind } from './earcons';
import { lazyNamespace } from './lazyModule';
const sonify = lazyNamespace<typeof import('./sonify')>(() => require('./sonify'));
import type { SonifyNote } from './sonify';

export interface MicHandle {
  /** Stop capture. Safe to call more than once. */
  stop(): void;
}

/** Gradium input: 24 kHz, 16-bit mono, 80 ms frames (1920 samples). */
export const INPUT_SAMPLE_RATE = 24000;
export const INPUT_FRAME_SAMPLES = 1920;
export const INPUT_FRAME_BYTES = INPUT_FRAME_SAMPLES * 2;
/** Gradium output: 48 kHz, 16-bit mono PCM. */
export const OUTPUT_SAMPLE_RATE = 48000;

/**
  * Re-buffer arbitrary PCM writes into fixed-size frames. Pure function —
  * unit-tested with a generated PCM fixture (no mic needed).
  */
export function createPcmChunker(
  onChunk: (chunk: Uint8Array) => void,
  frameBytes: number = INPUT_FRAME_BYTES,
): { push(data: Uint8Array): void; flush(): void } {
  if (!Number.isInteger(frameBytes) || frameBytes <= 0) {
    throw new Error('frameBytes must be a positive integer');
  }
  // Queue of not-yet-framed chunks with a read offset into the head.
  // The previous version merged pending+data into a fresh array on
  // every push, so a recorder delivering small writes re-copied the
  // whole partial frame each time. Here bytes are copied once, when
  // their frame is assembled.
  let queue: Uint8Array[] = [];
  let headIndex = 0;
  let headOffset = 0;
  let queued = 0;
  const takeFrame = (bytes: number, pad: boolean): Uint8Array => {
    const frame = new Uint8Array(bytes);
    let written = 0;
    while (written < bytes && headIndex < queue.length) {
      const head = queue[headIndex];
      const available = head.length - headOffset;
      const n = Math.min(available, bytes - written);
      frame.set(head.subarray(headOffset, headOffset + n), written);
      written += n;
      headOffset += n;
      queued -= n;
      if (headOffset >= head.length) {
        headIndex++;
        headOffset = 0;
      }
    }
    if (!pad && written < bytes) {
      return frame.subarray(0, written);
    }
    return frame;
  };
  return {
    push(data: Uint8Array): void {
      if (data.length === 0) {
        return;
      }
      queue.push(data);
      queued += data.length;
      while (queued >= frameBytes) {
        onChunk(takeFrame(frameBytes, false));
      }
      if (headIndex > 64 && headIndex * 2 >= queue.length) {
        queue = queue.slice(headIndex);
        headIndex = 0;
      }
    },
    flush(): void {
      if (queued > 0) {
        // Pad the tail with silence so the last partial frame stays aligned.
        onChunk(takeFrame(frameBytes, true));
        queue = [];
        headIndex = 0;
        headOffset = 0;
        queued = 0;
      }
    },
  };
}

/**
 * Recorder binaries worth probing per platform. Windows (the target
 * platform) has only SoX — arecord is ALSA/Linux and rec is a SoX
 * alias that Windows SoX builds do not ship. macOS ships neither
 * arecord nor rec by default.
 */
let bundledRecorderPath: string | undefined;

/** Installer-bundled SoX (zero setup); set once from extensionPath. */
export function setBundledRecorderPath(extensionPath: string): void {
  const candidate = path.join(
    extensionPath,
    'bin',
    'win32-x64',
    'sox',
    'sox.exe',
  );
  bundledRecorderPath = fs.existsSync(candidate) ? candidate : undefined;
}

export function recorderCandidates(
  platform: NodeJS.Platform,
  bundled: string | undefined = bundledRecorderPath,
): readonly string[] {
  if (platform === 'win32') {
    return bundled ? [bundled, 'sox'] : ['sox'];
  }
  if (platform === 'darwin') {
    return ['sox'];
  }
  return ['sox', 'arecord', 'rec'];
}

/** Platform-correct install guidance when no recorder is found. */
export function recorderInstallMessage(platform: NodeJS.Platform): string {
  const tail = ' Typed voice commands still work in the meantime.';
  if (platform === 'win32') {
    return (
      'Blind Coders: bundled microphone capture is missing. Reinstall Blind Coders, ' +
      'or install SoX with: winget install ChrisBagwell.SoX — then restart.' + tail
    );
  }
  if (platform === 'darwin') {
    return (
      'Blind Coders: microphone capture needs SoX installed. ' +
      'Install it with: brew install sox — then try again.' + tail
    );
  }
  return (
    'Blind Coders: microphone capture needs sox, arecord, or rec installed. ' +
    'Install sox (for example: sudo apt install sox), then try again.' + tail
  );
}

/** Find a usable recorder binary, or undefined when none is installed. */
export function findRecorderBinary(
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  for (const bin of recorderCandidates(platform)) {
    try {
      const result = spawnSync(bin, ['--version'], {
        timeout: 3000,
        windowsHide: true,
      });
      if (!result.error && result.status === 0) {
        return bin;
      }
    } catch {
      // Binary missing or unusable — try the next one.
    }
  }
  return undefined;
}

/**
  * Start microphone capture. Calls `onChunk` with 24 kHz PCM frames.
  * `onError` gets a human-readable message when capture cannot start
  * (e.g. no recorder binary) or dies mid-stream.
  */
export function startMicCapture(
  onChunk: (chunk: Uint8Array) => void,
  onError?: (message: string) => void,
): MicHandle {
  const report = (message: string): void => {
    onError?.(message);
  };
  const recorder = findRecorderBinary();
  if (!recorder) {
    report(recorderInstallMessage(process.platform));
    return { stop: () => undefined };
  }
  const chunker = createPcmChunker(onChunk);
  let stopped = false;
  let child: ChildProcess | undefined;
  try {
    // Spawn the recorder binary directly. Do NOT pass its path to
    // node-record-lpcm16: that library treats `recorder` as a module
    // name and require()s it, so the bundled sox.exe path was loaded
    // as JavaScript and died with "Invalid or unexpected token" on
    // real Windows PCs (v0.2.2).
    child = spawn(recorder, recorderArgs(recorder), { windowsHide: true });
  } catch (err) {
    report(
      `Blind Coders: could not start the microphone (${err instanceof Error ? err.message : String(err)})`,
    );
    return { stop: () => undefined };
  }
  child.stdout?.on('data', (data: Buffer) => {
    if (!stopped) {
      chunker.push(new Uint8Array(data));
    }
  });
  child.on('error', (err: Error) => {
    if (!stopped) {
      report(`Blind Coders: microphone stopped (${err.message})`);
    }
  });
  child.on('close', (code) => {
    if (!stopped && code !== 0 && code !== null) {
      report(
        `Blind Coders: microphone stopped (${recorder} exited with code ${code}). ` +
          'Check Windows microphone privacy settings allow desktop apps.',
      );
    }
  });
  return {
    stop(): void {
      if (stopped) {
        return;
      }
      stopped = true;
      try {
        child?.kill();
      } catch {
        // Already stopped — ignore.
      }
      chunker.flush();
    },
  };
}

/** Args producing 24 kHz 16-bit mono raw PCM on stdout. */
export function recorderArgs(recorder: string): string[] {
  const base = recorder.replace(/\\/g, '/').split('/').pop()?.toLowerCase();
  if (base === 'arecord') {
    return [
      '-q',
      '-f', 'S16_LE',
      '-r', String(INPUT_SAMPLE_RATE),
      '-c', '1',
      '-t', 'raw',
    ];
  }
  // sox / rec / bundled sox.exe
  return [
    '--default-device',
    '--no-show-progress',
    '--rate', String(INPUT_SAMPLE_RATE),
    '--channels', '1',
    '--encoding', 'signed-integer',
    '--bits', '16',
    '--type', 'raw',
    '-',
  ];
}

function audioPanelHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Blind Coders Audio</title><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'"></head>
<body>
<main>
  <h1>Blind Coders Audio</h1>
  <p>Background speaker playback for Blind Coders speech, earcons and
  sonified code maps. There is nothing to operate here; you can close
  this panel or return to the editor and speech keeps working.</p>
</main>
<script>
  // Queues 48 kHz 16-bit mono PCM chunks from the extension host and plays
  // them gaplessly through the Web Audio API.
  const ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000 });
  let nextTime = 0;
  // Every scheduled source, so 'stop' can recall audio that was
  // handed over but has not sounded yet — chunks are scheduled
  // gaplessly ahead of the playhead, so without this a cancelled
  // utterance would keep speaking from the schedule.
  const sources = new Set();
  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg) {
      return;
    }
    if (msg.type === 'stop') {
      for (const src of sources) {
        try { src.stop(); } catch (e) { /* already ended */ }
        try { src.disconnect(); } catch (e) { /* already gone */ }
      }
      sources.clear();
      nextTime = 0;
      return;
    }
    if (msg.type !== 'play' || typeof msg.pcm !== 'string') {
      return;
    }
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const bytes = Uint8Array.from(atob(msg.pcm), (c) => c.charCodeAt(0));
    const samples = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
    if (samples.length === 0) { return; }
    const buffer = ctx.createBuffer(1, samples.length, 48000);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      data[i] = samples[i] / 32768;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    sources.add(src);
    src.onended = () => { sources.delete(src); };
    const startAt = Math.max(ctx.currentTime, nextTime);
    src.start(startAt);
    nextTime = startAt + buffer.duration;
  });
</script>
</body>
</html>`;
}

/**
  * Speaker playback through a hidden-away webview panel. The panel is
  * created lazily on the first chunk and kept alive (retainContextWhenHidden)
  * so playback keeps working while the user is in the editor. The user can
  * leave it in the background; a dedicated Voice sidebar view is a
  * Phase 3 improvement.
  */
export class AudioPlayer {
  private panel: vscode.WebviewPanel | undefined;
  private disposed = false;

  constructor(context: vscode.ExtensionContext) {
    void context; // kept for API symmetry; panel needs no context
  }

  /** Play one 48 kHz PCM chunk. Safe to call before any panel exists. */
  play(chunk: Uint8Array): void {
    if (this.disposed || chunk.length < 2) {
      return;
    }
    // 16-bit PCM: a trailing odd byte is half a sample — drop it
    // rather than letting the webview misalign every later chunk.
    if (chunk.length % 2 !== 0) {
      chunk = chunk.subarray(0, chunk.length - 1);
    }
    if (!this.panel) {
      this.panel = vscode.window.createWebviewPanel(
        'blindCodersAudio',
        'Blind Coders Audio',
        // preserveFocus: this panel is created lazily on the first
        // spoken chunk — without it, first speech would yank keyboard
        // and screen-reader focus out of the editor into a blank panel.
        { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
        { enableScripts: true, retainContextWhenHidden: true },
      );
      this.panel.webview.html = audioPanelHtml();
      this.panel.onDidDispose(() => {
        this.panel = undefined;
      });
    }
    void this.panel.webview.postMessage({
      type: 'play',
      pcm: Buffer.from(chunk).toString('base64'),
    });
  }

  /**
    * Silence everything already handed to the speakers: the speaking
    * chunk and every chunk scheduled behind it. This is the recall
    * half of cancellation (see speechQueue.ts) — aborting a TTS
    * stream stops new audio arriving, but PCM already posted here
    * would otherwise play out to the end of the utterance. Safe to
    * call when no panel exists yet; later play() calls work normally.
    */
  stop(): void {
    if (this.disposed || !this.panel) {
      return;
    }
    void this.panel.webview.postMessage({ type: 'stop' });
  }

  dispose(): void {
    this.disposed = true;
    this.panel?.dispose();
    this.panel = undefined;
  }

  /**
    * Play one earcon cue (see earcons.ts) through the same webview panel
    * as speech. The tone is synthesized locally; no key, network or
    * sound file is involved.
    */
  playEarcon(kind: EarconKind): void {
    this.play(earconPcm(kind));
  }

  /**
    * Play a sonified code map (see sonify.ts) through the same webview
    * panel as speech and earcons. The tones are synthesized locally
    * from the note sequence; no key, network or sound file is involved.
    */
  playSonify(notes: SonifyNote[]): void {
    this.play(sonify.sonifyPcm(notes));
  }
}
