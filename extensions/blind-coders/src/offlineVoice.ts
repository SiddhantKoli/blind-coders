/**
  * Offline (on-device) voice fallback for Blind Coders.
  *
  * When Gradium is unavailable — no API key, or no network — the extension
  * falls back to speech that runs entirely on the user's machine:
  *
  * - TTS (readback): the operating system's own speech. Linux uses
  *   `espeak-ng` (writes a wav, played through the existing webview audio
  *   panel), Windows uses SAPI via PowerShell (also via a wav), macOS uses
  *   the built-in `say` command (straight to the speakers).
  * - STT (commands): a prebuilt `whisper.cpp` binary + the `ggml-tiny.bin`
  *   model (74 MB), bundled with the Windows installer; other installs download it once into global storage and then spawned per utterance. No Node native module is
  *   involved anywhere — the extension host only spawns ordinary binaries,
  *   so there is no Electron-ABI rebuild problem.
  * - STT, base model (day-offline, 2026-12-11): `ensureStt()` also tries
  *   to fetch `ggml-base.bin` (142 MB) into the same cache dir. The base
  *   model is preferred for Hindi (and any non-English language) because
  *   the tiny model mangles Hindi; if the fetch fails or the machine is
  *   offline, transcription falls back to tiny and still works. No model
  *   binary is ever committed to the repo — both live in user storage.
  * - STT, streaming (day-offline): `transcribePcmStreaming()` splits a
  *   recording into overlapping windows and emits a partial transcript
  *   after each window, so the sidebar shows what was heard so far
  *   instead of waiting for the whole utterance.
  *
  * Proven on this VM 2026-12-10 (see docs/PLAN.md, Phase 3): espeak-ng
  * synthesised a fixed string to a real 2.85 s wav in 23 ms; whisper-cli
  * with ggml-tiny transcribed espeak-generated command clips
  * ("go to line forty two" -> "go to line 42.", "open file readme" ->
  * "open file read me.") in ~2.6 s wall per utterance at ~174 MB peak RSS
  * on an idle machine. Hindi via the tiny model is weak
  * ("readme file kholo" -> "Reedme file.co") — English commands are the
  * reliable case; see PLAN.md for the honest limits.
  * Day-offline re-measurement 2026-12-11 (Gradium TTS voice samples,
  * same VM, loaded): tiny -l hi gives "Read me file kholo." and base
  * -l hi gives "Read me file kolo." — both Romanised, both usable;
  * explicit `-l hi` beats auto-detect ("Read Me File Colo." /
  * "Read me file color."). The parser now understands Romanised Hindi
  * ("kholo" = open), so the Hindi command works end to end. Numbers
  * are in docs/PLAN.md.
  *
  * Nothing here touches the Gradium path: GradiumVoice is always tried
  * first, and this module only runs when it fails or has no key.
  */

import { spawn, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as https from 'https';
import * as http from 'http';
import * as path from 'path';
import { createWriteStream } from 'fs';
import { pipeline } from 'stream/promises';
import { clampSpeechRate, sapiRate } from './settingsVoicePure';

/** Whisper input is 16 kHz in the model, but whisper-cli resamples wavs. */
export const OFFLINE_SAMPLE_RATE = 24000;
export const OUTPUT_SAMPLE_RATE = 48000;
/** whisper.cpp build release whose prebuilt binaries we download. */
export const WHISPER_RELEASE = 'b5907';
export const WHISPER_MODEL_FILE = 'ggml-tiny.bin';
export const WHISPER_MODEL_URL =
  'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin';
/** Base model: better Hindi (and other non-English) accuracy, ~2x slower. */
export const WHISPER_BASE_MODEL_FILE = 'ggml-base.bin';
export const WHISPER_BASE_MODEL_URL =
  'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin';
/** Same, including the optional base model (~142 MB): binary + tiny + base. */
export const WHISPER_FULL_DOWNLOAD_MB = 227;
/** Streaming windows: transcribe in 4 s windows with 1 s of overlap. */
export const STREAM_WINDOW_SECONDS = 4;
export const STREAM_OVERLAP_SECONDS = 1;

export interface TtsAvailability {
  available: boolean;
  detail: string;
}

export interface SttStatus {
  /** True when the whisper binary is present in storage. */
  binary: boolean;
  /** True when the tiny model file is present in storage. */
  model: boolean;
  /** True when the base model file is present in storage. */
  baseModel: boolean;
  /** Set when this platform has no prebuilt whisper binary at all. */
  unsupported?: string;
}

// ---------------------------------------------------------------------------
// Pure helpers — unit-tested, no process or vscode dependency.
// ---------------------------------------------------------------------------

/**
  * Wrap 16-bit mono PCM samples in a WAV file. `pcm` is little-endian
  * int16 bytes at `sampleRate` Hz.
  */
export function writeWav(pcm: Uint8Array, sampleRate: number): Buffer {
  const dataSize = pcm.length;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM format chunk size
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, Buffer.from(pcm)]);
}

/** Join 16-bit mono PCM chunks into one buffer. */
export function concatPcm(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

/**
  * Decode a WAV file (8- or 16-bit PCM, any channel count or sample rate)
  * into mono 16-bit samples. Throws on anything that is not a PCM wav.
  * espeak-ng writes 22050 Hz mono; SAPI writes 16/22 kHz mono — the header
  * rate is honoured and the caller resamples to 48 kHz for playback.
  */
export function decodeWav(bytes: Buffer): { samples: Int16Array; sampleRate: number } {
  if (bytes.length < 44 || bytes.toString('ascii', 0, 4) !== 'RIFF') {
    throw new Error('not a WAV file');
  }
  let offset = 12;
  let sampleRate = 0;
  let channels = 0;
  let bitsPerSample = 0;
  let dataStart = -1;
  let dataLength = 0;
  while (offset + 8 <= bytes.length) {
    const id = bytes.toString('ascii', offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    if (id === 'fmt ' && size >= 16 && offset + 8 + 16 <= bytes.length) {
      let audioFormat = bytes.readUInt16LE(offset + 8);
      // WAVE_FORMAT_EXTENSIBLE (SAPI sometimes writes it): the real
      // format is the first two bytes of the SubFormat GUID at +24.
      if (audioFormat === 0xfffe && size >= 40 && offset + 8 + 26 <= bytes.length) {
        audioFormat = bytes.readUInt16LE(offset + 8 + 24);
      }
      if (audioFormat !== 1) {
        throw new Error(`unsupported WAV format ${audioFormat} (only PCM)`);
      }
      channels = bytes.readUInt16LE(offset + 10);
      sampleRate = bytes.readUInt32LE(offset + 12);
      bitsPerSample = bytes.readUInt16LE(offset + 22);
    } else if (id === 'data' && dataStart < 0) {
      dataStart = offset + 8;
      dataLength = Math.min(size, bytes.length - dataStart);
      if (sampleRate) {
        break;
      }
      // data before fmt: keep scanning for fmt past the data chunk.
    }
    // RIFF chunks are word-aligned: an odd-sized chunk has a pad byte.
    offset += 8 + size + (size % 2);
  }
  if (dataStart < 0 || !sampleRate || !channels || !bitsPerSample) {
    throw new Error('WAV file is missing fmt/data chunks');
  }
  if (bitsPerSample !== 8 && bitsPerSample !== 16) {
    throw new Error(`unsupported WAV bit depth ${bitsPerSample}`);
  }
  const bytesPerSample = bitsPerSample / 8;
  const frameCount = Math.floor(dataLength / (bytesPerSample * channels));
  const samples = new Int16Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch++) {
      const at = dataStart + (i * channels + ch) * bytesPerSample;
      sum +=
        bitsPerSample === 16
          ? bytes.readInt16LE(at)
          : (bytes[at] - 128) * 256;
    }
    samples[i] = Math.round(sum / channels);
  }
  return { samples, sampleRate };
}

/**
  * Resample mono 16-bit samples to 48 kHz by linear interpolation.
  * Pass-through when the input is already 48 kHz. Short readbacks only —
  * this is O(n) with a tiny constant, not a DSP library.
  */
export function resampleTo48k(samples: Int16Array, sampleRate: number): Int16Array {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new Error(`invalid WAV sample rate ${sampleRate}`);
  }
  if (sampleRate === OUTPUT_SAMPLE_RATE) {
    return samples;
  }
  if (samples.length === 0) {
    return new Int16Array(0);
  }
  const ratio = OUTPUT_SAMPLE_RATE / sampleRate;
  const out = new Int16Array(Math.round(samples.length * ratio));
  for (let i = 0; i < out.length; i++) {
    const pos = i / ratio;
    const lo = Math.floor(pos);
    const hi = Math.min(lo + 1, samples.length - 1);
    const frac = pos - lo;
    out[i] = Math.round(samples[lo] * (1 - frac) + samples[hi] * frac);
  }
  return out;
}

/** Split 48 kHz mono samples into byte chunks for the webview player. */
export function pcmToChunks(samples: Int16Array, chunkSamples = 12000): Uint8Array[] {
  if (!Number.isInteger(chunkSamples) || chunkSamples <= 0) {
    throw new Error('chunkSamples must be a positive integer');
  }
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < samples.length; i += chunkSamples) {
    const slice = samples.subarray(i, i + chunkSamples);
    chunks.push(new Uint8Array(slice.buffer, slice.byteOffset, slice.byteLength));
  }
  return chunks;
}

/**
  * Parse whisper-cli stdout (with --no-prints) into one transcript string.
  * Drops timestamp lines' brackets, skips `[BLANK_AUDIO]` (silence) and
  * empty segments, and joins hyphenated digits ("4-2" -> "42") because the
  * parser understands digits but not digit hyphens.
  */
export function parseWhisperOutput(stdout: string): string {
  const parts: string[] = [];
  for (const line of stdout.split('\n')) {
    const m = line.match(/^\[.*?-->\s*.*?\]\s*(.*)$/);
    const text = (m ? m[1] : line).trim();
    if (!text || /^\[[A-Z_ ]+\]$/.test(text)) {
      // [BLANK_AUDIO], [MUSIC], [ Silence ]-style tags are not commands.
      continue;
    }
    parts.push(text);
  }
  return parts
    .join(' ')
    .replace(/(\d)-(?=\d)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
  * Split 16-bit mono PCM bytes into overlapping windows for streaming
  * transcription. Each window is `windowSeconds` long (except the last,
  * which may be shorter) and starts `windowSeconds - overlapSeconds`
  * after the previous one. Windows shorter than 0.5 s are dropped unless
  * the whole recording is that short. Returns byte ranges into `pcm`.
  */
export function splitPcmWindows(
  pcm: Uint8Array,
  sampleRate: number,
  windowSeconds = STREAM_WINDOW_SECONDS,
  overlapSeconds = STREAM_OVERLAP_SECONDS,
): { startByte: number; endByte: number }[] {
  const bytesPerSecond = sampleRate * 2;
  // Window edges must land on 16-bit sample boundaries (even bytes).
  const even = (n: number): number => Math.round(n / 2) * 2;
  const windowBytes = even(windowSeconds * bytesPerSecond);
  const stepBytes = even((windowSeconds - overlapSeconds) * bytesPerSecond);
  if (pcm.length === 0 || windowBytes <= 0 || stepBytes <= 0) {
    return [];
  }
  const minBytes = Math.round(0.5 * bytesPerSecond);
  const windows: { startByte: number; endByte: number }[] = [];
  for (let start = 0; start < pcm.length; start += stepBytes) {
    const end = Math.min(start + windowBytes, pcm.length);
    if (end - start < minBytes && windows.length > 0) {
      break;
    }
    windows.push({ startByte: start, endByte: end });
    if (end >= pcm.length) {
      break;
    }
  }
  return windows;
}

/**
  * Merge window transcripts into one string, dropping the words the
  * overlap already produced. Finds the longest suffix of the words so
  * far that matches a prefix of the new window's words (at least one
  * word) and drops that prefix; a window fully contained in the text
  * so far adds nothing. A window can also end mid-word ("the fun is"
  * for "the function ..."), so the match may skip up to two trailing
  * words of the text so far — those are the cut-off tail the next
  * window re-transcribes. A skip match needs at least two overlapping
  * words, so a single-word coincidence never drops real words; when
  * nothing matches, the window is appended whole and nothing is lost.
  */
export function mergePartialTranscripts(partials: string[]): string {
  const merged: string[] = [];
  for (const partial of partials) {
    // Whisper ends each segment with a period ("open file."); strip
    // sentence punctuation per word so overlap matching sees the same
    // words across windows and the merged text stays parseable.
    const words = partial
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.replace(/[.!?,;:]+$/, ''))
      .filter(Boolean);
    if (words.length === 0) {
      continue;
    }
    let drop = 0;
    let skip = 0;
    outer: for (let s = 0; s <= 2; s++) {
      if (s > merged.length) {
        break;
      }
      const maxOverlap = Math.min(merged.length - s, words.length);
      for (let k = maxOverlap; k >= (s > 0 ? 2 : 1); k--) {
        let same = true;
        for (let i = 0; i < k; i++) {
          if (merged[merged.length - s - k + i].toLowerCase() !== words[i].toLowerCase()) {
            same = false;
            break;
          }
        }
        if (same) {
          drop = k;
          skip = s;
          break outer;
        }
      }
    }
    if (skip > 0) {
      merged.length -= skip;
    }
    merged.push(...words.slice(drop));
  }
  return merged.join(' ');
}

/**
  * Map the configured source language to an offline TTS voice. espeak-ng
  * ships `en` and `hi` (and more); anything unknown falls back to English
  * rather than failing. "auto" (server-detect) has no local meaning.
  */
/**
 * Normalize a configured language to its base ISO subtag for the
 * offline tools: "hi-IN" -> "hi", "EN_us" -> "en". Anything that is
 * not a plausible language code becomes "auto" (whisper detects),
 * so a hand-edited setting cannot pass junk to whisper's -l flag.
 */
export function normalizeOfflineLanguage(language: string): string {
  const base = (language || 'auto').trim().toLowerCase().split(/[-_]/)[0];
  return /^[a-z]{2,3}$/.test(base) ? base : 'auto';
}

export function resolveTtsVoice(sourceLanguage: string): string {
  const lang = normalizeOfflineLanguage(sourceLanguage);
  if (lang === 'auto' || lang === '') {
    return 'en';
  }
  const known = new Set([
    'en', 'hi', 'es', 'fr', 'de', 'it', 'pt', 'ru', 'ja', 'zh', 'ar', 'bn',
    'ta', 'te', 'mr', 'gu', 'pa', 'kn', 'ml', 'ur',
  ]);
  return known.has(lang) ? lang : 'en';
}

/** Escape text for embedding in a PowerShell single-quoted string. */
export function escapePowerShellString(text: string): string {
  return text.replace(/\r?\n/g, ' ').replace(/'/g, "''");
}

/**
  * Build the OS command that synthesises `text` to `wavPath`.
  * - linux: espeak-ng (needs the `espeak-ng` package; install hint is in
  *   the availability detail).
  * - win32: PowerShell + SAPI, writing a wav via SetOutputToWaveFile.
  * - darwin: `say` speaks straight to the speakers — no wav is produced,
  *   so the caller must run this command and skip the wav/playback steps.
  * Returns undefined when the platform has no offline TTS at all.
  */
export function buildTtsCommand(
  platform: NodeJS.Platform,
  voice: string,
  text: string,
  wavPath: string,
  speechRate?: number,
): { command: string; args: string[]; writesWav: boolean } | undefined {
  // Words per minute (blindCoders.speechRate, clamped 80-400):
  // espeak-ng -s and say -r take wpm directly; SAPI takes a relative
  // -10..10 rate mapped from the same wpm (see settingsVoicePure).
  const wpm = clampSpeechRate(speechRate);
  // Only a plain language tag may reach espeak's -v / SAPI culture:
  // anything else (a path, an option) falls back to English.
  const safeVoice = /^[a-z]{2,3}$/.test(voice.trim().toLowerCase())
    ? voice.trim().toLowerCase()
    : 'en';
  if (platform === 'linux') {
    return {
      command: 'espeak-ng',
      // "--" stops option parsing: readback text starting with "-f"
      // must be spoken, never treated as espeak's speak-a-file flag
      // (verified: "-f/etc/passwd" otherwise reads that file aloud).
      args: ['-v', safeVoice, '-s', String(wpm), '-w', wavPath, '--', text],
      writesWav: true,
    };
  }
  if (platform === 'win32') {
    const culture = safeVoice === 'hi' ? 'hi-IN' : safeVoice;
    const script =
      `Add-Type -AssemblyName System.Speech; ` +
      `$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; ` +
      // Best-effort voice for the language (Hindi readback needs a
      // Hindi SAPI voice when one is installed); never fail speech.
      `try { $s.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::NotSet, ` +
      `[System.Speech.Synthesis.VoiceAge]::NotSet, 0, ` +
      `[System.Globalization.CultureInfo]::new('${culture}')) } catch {}; ` +
      `$s.Rate = ${sapiRate(wpm)}; ` +
      `$s.SetOutputToWaveFile('${wavPath.replace(/'/g, "''")}'); ` +
      `$s.Speak('${escapePowerShellString(text)}'); $s.Dispose()`;
    return {
      command: 'powershell',
      args: ['-NoProfile', '-NonInteractive', '-Command', script],
      writesWav: true,
    };
  }
  if (platform === 'darwin') {
    // A leading space keeps dash-leading text out of say's options.
    return {
      command: 'say',
      args: ['-r', String(wpm), text.startsWith('-') ? ` ${text}` : text],
      writesWav: false,
    };
  }
  return undefined;
}

/** The probe command for a platform, or undefined when unsupported. */
function ttsProbeCommand(
  platform: NodeJS.Platform,
): { command: string; args: string[]; timeoutMs: number } | undefined {
  const spec = buildTtsCommand(platform, 'en', 'test', 'test.wav');
  if (!spec) {
    return undefined;
  }
  if (platform === 'win32') {
    // SAPI ships with Windows; the probe just checks PowerShell can load it.
    return {
      command: 'powershell',
      args: ['-NoProfile', '-NonInteractive', '-Command', 'Add-Type -AssemblyName System.Speech'],
      timeoutMs: 10000,
    };
  }
  // darwin: `say -v '?'` lists voices and exits 0; --version is not a say flag.
  return {
    command: spec.command,
    args: platform === 'darwin' ? ['-v', '?'] : ['--version'],
    timeoutMs: 5000,
  };
}

function ttsProbeResult(
  platform: NodeJS.Platform,
  ok: boolean,
): TtsAvailability {
  if (platform === 'win32') {
    return ok
      ? { available: true, detail: 'Windows SAPI via PowerShell' }
      : { available: false, detail: 'PowerShell could not load System.Speech (SAPI)' };
  }
  if (platform === 'linux') {
    return ok
      ? { available: true, detail: 'espeak-ng' }
      : {
          available: false,
          detail: 'espeak-ng is not installed (sudo apt install espeak-ng)',
        };
  }
  return ok
    ? { available: true, detail: 'macOS say' }
    : { available: false, detail: '`say` is not available' };
}

/** Probe for the platform TTS binary (fast, cached by the caller). */
export function probeTts(platform: NodeJS.Platform): TtsAvailability {
  const probe = ttsProbeCommand(platform);
  if (!probe) {
    return { available: false, detail: `no offline TTS on ${platform}` };
  }
  const result = spawnSync(probe.command, probe.args, {
    timeout: probe.timeoutMs,
    windowsHide: true,
  });
  return ttsProbeResult(platform, !result.error && result.status === 0);
}

/**
 * The same probe without blocking the extension host. Activation
 * used the synchronous version: on Windows that is a ~1 s PowerShell
 * spawn (10 s timeout) during which no command could run.
 */
export function probeTtsAsync(
  platform: NodeJS.Platform,
): Promise<TtsAvailability> {
  const probe = ttsProbeCommand(platform);
  if (!probe) {
    return Promise.resolve({
      available: false,
      detail: `no offline TTS on ${platform}`,
    });
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok: boolean): void => {
      if (!settled) {
        settled = true;
        resolve(ttsProbeResult(platform, ok));
      }
    };
    try {
      const child = spawn(probe.command, probe.args, { windowsHide: true });
      const timer = setTimeout(() => {
        child.kill();
        done(false);
      }, probe.timeoutMs);
      child.on('error', () => {
        clearTimeout(timer);
        done(false);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        done(code === 0);
      });
    } catch {
      done(false);
    }
  });
}

/**
  * Where the prebuilt whisper.cpp binary comes from for this platform.
  * macOS has no upstream prebuilt binary (only an iOS xcframework), so
  * offline STT is unsupported there until someone builds it.
  */
export function whisperDownloadInfo(
  platform: NodeJS.Platform,
  arch: string,
): { binaryUrl: string; binaryFile: string; isZip: boolean } | { unsupported: string } {
  const base = `https://github.com/ggml-org/whisper.cpp/releases/download/${WHISPER_RELEASE}`;
  if (platform === 'linux' && arch === 'x64') {
    return { binaryUrl: `${base}/whisper-bin-ubuntu-x64.tar.gz`, binaryFile: 'whisper-bin.tar.gz', isZip: false };
  }
  if (platform === 'linux' && arch === 'arm64') {
    return { binaryUrl: `${base}/whisper-bin-ubuntu-arm64.tar.gz`, binaryFile: 'whisper-bin.tar.gz', isZip: false };
  }
  if (platform === 'win32' && arch === 'x64') {
    return { binaryUrl: `${base}/whisper-bin-x64.zip`, binaryFile: 'whisper-bin.zip', isZip: true };
  }
  return {
    unsupported: `no prebuilt whisper.cpp binary for ${platform}/${arch} (macOS has none upstream)`,
  };
}

/**
 * Download a URL to a file, following up to 5 redirects.
 *
 * Atomic: bytes land in "<dest>.part" and are renamed onto the
 * destination only after the whole body arrives (and matches
 * Content-Length when the server sent one). A failed or truncated
 * download therefore never leaves a corrupt file at the destination
 * that existsSync-based status checks would mistake for a finished
 * model/binary forever. An https URL may not redirect down to http.
 * A 60 s inactivity timeout stops a stalled connection hanging the
 * setup flow forever (large models on slow links still progress).
 */
export async function downloadFile(
  url: string,
  destPath: string,
  onProgress?: (downloaded: number, total: number | undefined) => void,
  redirectsLeft = 5,
): Promise<void> {
  await downloadFileInner(url, destPath, onProgress, redirectsLeft);
}

async function downloadFileInner(
  url: string,
  destPath: string,
  onProgress: ((downloaded: number, total: number | undefined) => void) | undefined,
  redirectsLeft: number,
): Promise<'downloaded' | 'redirected'> {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`download failed: unsupported protocol ${parsed.protocol}`);
  }
  const get = parsed.protocol === 'https:' ? https.get : http.get;
  const partPath = `${destPath}.part`;
  try {
    const outcome = await new Promise<'downloaded' | 'redirected'>((resolve, reject) => {
      const req = get(url, (res) => {
        const location = res.headers.location;
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && location) {
          res.resume();
          if (redirectsLeft <= 0) {
            reject(new Error(`download failed: too many redirects from ${url}`));
            return;
          }
          const next = new URL(location, url);
          if (parsed.protocol === 'https:' && next.protocol !== 'https:') {
            reject(new Error('download failed: https redirect downgraded to http'));
            return;
          }
          downloadFileInner(next.toString(), destPath, onProgress, redirectsLeft - 1).then(() => resolve('redirected'), reject);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`download failed: ${url} -> HTTP ${res.statusCode}`));
          return;
        }
        const total = res.headers['content-length']
          ? parseInt(res.headers['content-length'], 10)
          : undefined;
        let downloaded = 0;
        res.on('data', (chunk: Buffer) => {
          downloaded += chunk.length;
          onProgress?.(downloaded, total);
        });
        pipeline(res, createWriteStream(partPath))
          .then(() => {
            if (total !== undefined && downloaded !== total) {
              reject(
                new Error(
                  `download failed: ${url} sent ${downloaded} of ${total} bytes`,
                ),
              );
              return;
            }
            resolve('downloaded');
          })
          .catch(reject);
      });
      req.setTimeout(60000, () => {
        req.destroy(new Error(`download failed: ${url} stalled for 60 seconds`));
      });
      req.on('error', reject);
    });
    if (outcome === 'downloaded') {
      fs.renameSync(partPath, destPath);
    }
    return outcome;
  } catch (err) {
    try {
      fs.unlinkSync(partPath);
    } catch {
      // No partial file (redirect path, or rename already happened).
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// OfflineVoice — the fallback provider used by extension.ts.
// ---------------------------------------------------------------------------

/**
 * Wait `ms` for scheduled PCM to finish sounding. Resolves true when
 * the wait completed, false when `signal` aborted it (stop speaking /
 * barge-in) — the caller then reports 'cancelled' immediately
 * instead of holding the speech queue for the full utterance.
 */
function waitForPlayback(
  ms: number,
  signal?: AbortSignal,
): Promise<boolean> {
  if (signal?.aborted) {
    return Promise.resolve(false);
  }
  if (!(ms > 0)) {
    return Promise.resolve(true);
  }
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve(false);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface OfflineVoiceOptions {
  /** Extension global storage dir; whisper files live under <dir>/whisper. */
  storageDir: string;
  /** Play one 48 kHz PCM chunk (the AudioPlayer webview). */
  play: (chunk: Uint8Array) => void;
  /** Optional log sink (the extension output channel). */
  onLog?: (message: string) => void;
  /** Test overrides: point at a fake whisper dir / TTS binary. */
  whisperDirOverride?: string;
  /** Installer-bundled whisper binary + tiny model (zero setup). */
  bundledWhisperDir?: string;
  ttsBinaryOverride?: string;
  /**
    * Test overrides: fetch the models from a local server instead of
    * HuggingFace (used by unit tests; never set in production).
    */
  modelUrlOverrides?: { tiny?: string; base?: string };
}

export class OfflineVoice {
  private readonly whisperDir: string;
  private ttsCache: TtsAvailability | undefined;

  constructor(private readonly opts: OfflineVoiceOptions) {
    this.whisperDir = opts.whisperDirOverride ?? path.join(opts.storageDir, 'whisper');
  }

  private log(message: string): void {
    this.opts.onLog?.(`[offline-voice] ${message}`);
  }

  /**
   * Warm the TTS cache asynchronously (activation path). Resolves
   * with the same value isTtsAvailable() then returns from cache.
   */
  async warmTtsAvailability(): Promise<TtsAvailability> {
    if (!this.ttsCache) {
      this.ttsCache = this.opts.ttsBinaryOverride
        ? { available: true, detail: `test override: ${this.opts.ttsBinaryOverride}` }
        : await probeTtsAsync(process.platform);
    }
    return this.ttsCache;
  }

  /** Cached TTS probe (spawning PowerShell on Windows is ~1 s). */
  isTtsAvailable(): TtsAvailability {
    if (!this.ttsCache) {
      this.ttsCache = this.opts.ttsBinaryOverride
        ? { available: true, detail: `test override: ${this.opts.ttsBinaryOverride}` }
        : probeTts(process.platform);
    }
    return this.ttsCache;
  }

  /** Where the whisper binary / model should live (or already live). */
  get whisperBinaryPath(): string {
    const name = process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli';
    const bundled = this.opts.bundledWhisperDir
      ? path.join(this.opts.bundledWhisperDir, name)
      : undefined;
    return bundled && fs.existsSync(bundled)
      ? bundled
      : path.join(this.whisperDir, name);
  }

  get modelPath(): string {
    const bundled = this.opts.bundledWhisperDir
      ? path.join(this.opts.bundledWhisperDir, WHISPER_MODEL_FILE)
      : undefined;
    return bundled && fs.existsSync(bundled)
      ? bundled
      : path.join(this.whisperDir, WHISPER_MODEL_FILE);
  }

  get baseModelPath(): string {
    return path.join(this.whisperDir, WHISPER_BASE_MODEL_FILE);
  }

  sttStatus(): SttStatus {
    const info = whisperDownloadInfo(process.platform, process.arch);
    if ('unsupported' in info) {
      return { binary: false, model: false, baseModel: false, unsupported: info.unsupported };
    }
    return {
      binary: fs.existsSync(this.whisperBinaryPath),
      model: fs.existsSync(this.modelPath),
      baseModel: fs.existsSync(this.baseModelPath),
    };
  }

  /**
    * Which model to transcribe with. Hindi (and any non-English
    * language) prefers the base model when it is downloaded — the tiny
    * model mangles Hindi — and falls back to tiny. English prefers tiny
    * (same command accuracy on the test clips, about half the latency)
    * and falls back to base. 'auto' behaves like English: detection
    * still runs, the model choice only affects accuracy, not language.
    * Returns undefined when no model is downloaded at all.
    */
  selectModel(language: string): { path: string; model: 'base' | 'tiny' } | undefined {
    const status = this.sttStatus();
    if (!status.binary) {
      return undefined;
    }
    const lang = normalizeOfflineLanguage(language);
    const preferBase = lang !== 'auto' && lang !== 'en';
    if (preferBase) {
      if (status.baseModel) {
        return { path: this.baseModelPath, model: 'base' };
      }
      if (status.model) {
        return { path: this.modelPath, model: 'tiny' };
      }
      return undefined;
    }
    if (status.model) {
      return { path: this.modelPath, model: 'tiny' };
    }
    if (status.baseModel) {
      return { path: this.baseModelPath, model: 'base' };
    }
    return undefined;
  }

  /**
    * Speak `text` with the OS TTS. Returns 'ok' when audio was played (or,
    * on macOS, spoken directly), 'unavailable' on any failure, and
    * 'cancelled' when `signal` aborted (stop speaking / barge-in, see
    * speechQueue.ts) — the TTS process is killed and no audio is
    * played. Never throws, so callers can fall through to the visible
    * message on 'unavailable' while staying silent on 'cancelled'.
    */
  async speak(
    text: string,
    voice: string,
    signal?: AbortSignal,
    speechRate?: number,
  ): Promise<'ok' | 'unavailable' | 'cancelled'> {
    if (signal?.aborted) {
      return 'cancelled';
    }
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean) {
      return 'unavailable';
    }
    const wavPath = this.tempWavPath();
    const spec = buildTtsCommand(process.platform, voice, clean, wavPath, speechRate);
    if (!spec) {
      return 'unavailable';
    }
    try {
      fs.mkdirSync(this.whisperDir, { recursive: true });
    } catch {
      return 'unavailable';
    }
    const command = this.opts.ttsBinaryOverride ?? spec.command;
    try {
      await this.runAndWait(command, spec.args, 30000, signal);
    } catch (err) {
      if (signal?.aborted) {
        return 'cancelled';
      }
      this.log(`offline TTS failed: ${err instanceof Error ? err.message : String(err)}`);
      return 'unavailable';
    }
    if (signal?.aborted) {
      return 'cancelled';
    }
    if (!spec.writesWav) {
      return 'ok'; // macOS `say` already spoke it.
    }
    try {
      const wav = fs.readFileSync(wavPath);
      const { samples, sampleRate } = decodeWav(wav);
      const resampled = resampleTo48k(samples, sampleRate);
      for (const chunk of pcmToChunks(resampled)) {
        if (signal?.aborted) {
          return 'cancelled';
        }
        this.opts.play(chunk);
      }
      // Synthesis is far faster than speech: the PCM above is only
      // scheduled in the audio webview, not yet heard. Wait out its
      // playback duration so the speech queue's idea of "speaking"
      // matches the speakers — otherwise the next utterance (or an
      // error trying to preempt this one) is scheduled behind audio
      // the queue believes already finished. Aborting ends the wait
      // at once; recalling the scheduled PCM is the caller's
      // AudioPlayer.stop() (see speechQueue.ts onCancelCurrent).
      const playbackMs = (resampled.length / 48000) * 1000;
      if (!(await waitForPlayback(playbackMs, signal))) {
        return 'cancelled';
      }
      return 'ok';
    } catch (err) {
      this.log(`offline TTS playback failed: ${err instanceof Error ? err.message : String(err)}`);
      return 'unavailable';
    } finally {
      try {
        fs.unlinkSync(wavPath);
      } catch {
        // Temp file already gone — fine.
      }
    }
  }

  /**
    * Download the whisper binary + tiny model into storage (once), then
    * try the base model as well, with progress callbacks. Returns true
    * when the binary and at least one model are present afterwards.
    * The base-model fetch is best-effort: if it fails (offline, or the
    * release is unreachable) the failure is logged and tiny still
    * works — this method still returns true. Pass
    * `{ includeBaseModel: false }` to skip the base fetch entirely.
    * Never throws — returns false and logs on any failure.
    */
  async ensureStt(
    onProgress?: (label: string, downloaded: number, total: number | undefined) => void,
    opts?: { includeBaseModel?: boolean },
  ): Promise<boolean> {
    const info = whisperDownloadInfo(process.platform, process.arch);
    if ('unsupported' in info) {
      this.log(`offline STT unsupported: ${info.unsupported}`);
      return false;
    }
    try {
      fs.mkdirSync(this.whisperDir, { recursive: true });
      const status = this.sttStatus();
      if (!status.binary) {
        const archive = path.join(this.whisperDir, info.binaryFile);
        this.log(`downloading whisper binary (~10 MB) from ${info.binaryUrl}`);
        await downloadFile(info.binaryUrl, archive, (d, t) => onProgress?.('whisper binary', d, t));
        await this.extractArchive(archive, info.isZip);
        fs.unlinkSync(archive);
      }
      if (!fs.existsSync(this.modelPath)) {
        const tinyUrl = this.opts.modelUrlOverrides?.tiny ?? WHISPER_MODEL_URL;
        this.log(`downloading whisper tiny model (~74 MB) from ${tinyUrl}`);
        await downloadFile(tinyUrl, this.modelPath, (d, t) =>
          onProgress?.('whisper tiny model', d, t),
        );
      }
      if (opts?.includeBaseModel !== false && !fs.existsSync(this.baseModelPath)) {
        // Best-effort: a failed base fetch must not break offline STT.
        try {
          await this.ensureBaseModel(onProgress);
        } catch (err) {
          this.log(
            `base model download failed, continuing with tiny: ` +
              `${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
      const done = this.sttStatus();
      return done.binary && (done.model || done.baseModel);
    } catch (err) {
      this.log(`offline STT setup failed: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  /**
    * Download the base model into storage (once). Returns true when it
    * is present afterwards, false on any failure. Throws nothing — but
    * callers that want to distinguish "already there" from "failed"
    * should check `sttStatus().baseModel` afterwards.
    */
  async ensureBaseModel(
    onProgress?: (label: string, downloaded: number, total: number | undefined) => void,
  ): Promise<boolean> {
    try {
      fs.mkdirSync(this.whisperDir, { recursive: true });
      if (fs.existsSync(this.baseModelPath)) {
        return true;
      }
      const baseUrl = this.opts.modelUrlOverrides?.base ?? WHISPER_BASE_MODEL_URL;
      this.log(`downloading whisper base model (~142 MB) from ${baseUrl}`);
      await downloadFile(baseUrl, this.baseModelPath, (d, t) =>
        onProgress?.('whisper base model', d, t),
      );
      return fs.existsSync(this.baseModelPath);
    } catch (err) {
      this.log(`offline base model setup failed: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  /** Transcribe a wav file (any sample rate) with the local whisper binary. */
  async transcribeWav(wavPath: string, language: string): Promise<string | undefined> {
    const selected = this.selectModel(language);
    if (!selected) {
      return undefined;
    }
    const lang = normalizeOfflineLanguage(language);
    const args = [
      '-m', selected.path,
      '-f', wavPath,
      '--no-prints',
      '-t', '2',
      // Always pass the language explicitly when the user set one:
      // auto-detect mangles Hindi ("Read Me File Colo." instead of
      // "Read me file kholo."). 'auto' means "let whisper decide".
      ...(lang !== 'auto' ? ['-l', lang] : []),
    ];
    try {
      const stdout = await this.runAndCapture(this.whisperBinaryPath, args, 120000);
      const text = parseWhisperOutput(stdout);
      return text || undefined;
    } catch (err) {
      this.log(`offline STT failed: ${err instanceof Error ? err.message : String(err)}`);
      return undefined;
    }
  }

  /**
    * Transcribe mic PCM chunks (24 kHz, 16-bit mono — the format
    * startMicCapture produces). Writes a temp wav, transcribes it, cleans
    * up. Returns undefined when there is nothing to transcribe.
    */
  async transcribePcm(
    chunks: Uint8Array[],
    language: string,
  ): Promise<string | undefined> {
    const pcm = concatPcm(chunks);
    if (pcm.length < OFFLINE_SAMPLE_RATE * 2 * 0.2) {
      return undefined; // under ~0.2 s of audio — almost certainly nothing said
    }
    const wavPath = this.tempWavPath('stt');
    try {
      fs.writeFileSync(wavPath, writeWav(pcm, OFFLINE_SAMPLE_RATE));
      return await this.transcribeWav(wavPath, language);
    } finally {
      try {
        fs.unlinkSync(wavPath);
      } catch {
        // Already gone — fine.
      }
    }
  }

  /**
    * Transcribe mic PCM chunks (24 kHz, 16-bit mono — the format
    * startMicCapture produces) in overlapping windows, calling
    * `onPartial` with the merged transcript so far after each window.
    * The first partial arrives after the first window's transcription
    * instead of after the whole utterance — on a long utterance that
    * is seconds sooner. The final return is the merged transcript of
    * all windows, or undefined when nothing was recognised. Windows
    * overlap by 1 s so words straddling a boundary are still heard;
    * `mergePartialTranscripts` drops the duplicated overlap words.
    * Cost: one whisper-cli spawn (with model load) per window, so this
    * is slower in total wall time than `transcribePcm` — it trades
    * total time for time-to-first-partial.
    */
  async transcribePcmStreaming(
    chunks: Uint8Array[],
    language: string,
    onPartial?: (partial: string, isFinal: boolean) => void,
  ): Promise<string | undefined> {
    const pcm = concatPcm(chunks);
    if (pcm.length < OFFLINE_SAMPLE_RATE * 2 * 0.2) {
      return undefined; // under ~0.2 s of audio — almost certainly nothing said
    }
    const windows = splitPcmWindows(pcm, OFFLINE_SAMPLE_RATE);
    const partials: string[] = [];
    const wavPath = this.tempWavPath('stt-stream');
    try {
      for (const window of windows) {
        const windowPcm = pcm.subarray(window.startByte, window.endByte);
        fs.writeFileSync(wavPath, writeWav(windowPcm, OFFLINE_SAMPLE_RATE));
        const text = await this.transcribeWav(wavPath, language);
        if (text) {
          partials.push(text);
          const merged = mergePartialTranscripts(partials);
          onPartial?.(merged, false);
        }
      }
    } finally {
      try {
        fs.unlinkSync(wavPath);
      } catch {
        // Already gone — fine.
      }
    }
    const merged = mergePartialTranscripts(partials);
    if (merged) {
      onPartial?.(merged, true);
      return merged;
    }
    return undefined;
  }

  private tempCounter = 0;

  private tempWavPath(kind = 'tts'): string {
    // Unique per call: concurrent speak()/transcribe() (a terminal
    // announcement over a command reply) must not share one file.
    this.tempCounter += 1;
    return path.join(
      this.whisperDir,
      `tmp-${kind}-${process.pid}-${this.tempCounter}.wav`,
    );
  }

  private async extractArchive(archivePath: string, isZip: boolean): Promise<void> {
    if (isZip) {
      // Windows: Expand-Archive ships with PowerShell 5+.
      await this.runAndWait('powershell', [
        '-NoProfile', '-NonInteractive', '-Command',
        `Expand-Archive -LiteralPath '${archivePath.replace(/'/g, "''")}' ` +
          `-DestinationPath '${this.whisperDir.replace(/'/g, "''")}' -Force`,
      ], 120000);
    } else {
      // Linux/macOS: tar ships with the OS.
      await this.runAndWait('tar', ['xzf', archivePath, '-C', this.whisperDir], 120000);
    }
    // The upstream tarballs/zip wrap the binaries in a subfolder; hoist
    // only what STT needs (whisper-cli + its shared libraries) up to
    // whisperDir and drop the bundled test/bench binaries.
    const needed = (name: string): boolean =>
      name === 'whisper-cli' ||
      name === 'whisper-cli.exe' ||
      name.startsWith('libwhisper') ||
      name.startsWith('libggml') ||
      name.startsWith('libparakeet') ||
      name.endsWith('.dll');
    for (const entry of fs.readdirSync(this.whisperDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) {
        continue;
      }
      const sub = path.join(this.whisperDir, entry.name);
      for (const file of fs.readdirSync(sub)) {
        if (!needed(file)) {
          continue;
        }
        const src = path.join(sub, file);
        const dst = path.join(this.whisperDir, file);
        if (!fs.existsSync(dst)) {
          fs.renameSync(src, dst);
        }
      }
      fs.rmSync(sub, { recursive: true, force: true });
    }
  }

  /**
    * Spawn and wait for exit code 0 (rejects otherwise). When `signal`
    * aborts the child is killed — this is how "stop speaking" silences
    * macOS `say` mid-sentence instead of letting it finish.
    */
  private runAndWait(
    command: string,
    args: string[],
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason);
        return;
      }
      const child = spawn(command, args, { timeout: timeoutMs, windowsHide: true });
      let stderr = '';
      const onAbort = (): void => {
        child.kill();
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      child.stderr?.on('data', (d: Buffer) => {
        stderr += d.toString();
      });
      child.on('error', (err) => {
        signal?.removeEventListener('abort', onAbort);
        reject(signal?.aborted ? signal.reason : err);
      });
      child.on('close', (code) => {
        signal?.removeEventListener('abort', onAbort);
        if (signal?.aborted) {
          reject(signal.reason);
        } else if (code === 0) {
          resolve();
        } else {
          reject(new Error(`${command} exited with ${code}: ${stderr.slice(0, 300)}`));
        }
      });
    });
  }

  /** Spawn and capture stdout (rejects on non-zero exit / timeout). */
  private runAndCapture(command: string, args: string[], timeoutMs: number): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const child = spawn(command, args, { timeout: timeoutMs, windowsHide: true });
      let stdout = '';
      let stderr = '';
      child.stdout?.on('data', (d: Buffer) => {
        stdout += d.toString();
      });
      child.stderr?.on('data', (d: Buffer) => {
        stderr += d.toString();
      });
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) {
          resolve(stdout);
        } else {
          reject(new Error(`${command} exited with ${code}: ${stderr.slice(0, 300)}`));
        }
      });
    });
  }
}
