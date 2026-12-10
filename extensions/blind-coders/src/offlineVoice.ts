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
  *   model (74 MB), downloaded once into the extension's global storage on
  *   first use and then spawned per utterance. No Node native module is
  *   involved anywhere — the extension host only spawns ordinary binaries,
  *   so there is no Electron-ABI rebuild problem.
  *
  * Proven on this VM 2026-12-10 (see docs/PLAN.md, Phase 3): espeak-ng
  * synthesised a fixed string to a real 2.85 s wav in 23 ms; whisper-cli
  * with ggml-tiny transcribed espeak-generated command clips
  * ("go to line forty two" -> "go to line 42.", "open file readme" ->
  * "open file read me.") in ~2.6 s wall per utterance at ~174 MB peak RSS
  * on an idle machine. Hindi via the tiny model is weak
  * ("readme file kholo" -> "Reedme file.co") — English commands are the
  * reliable case; see PLAN.md for the honest limits.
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

/** Whisper input is 16 kHz in the model, but whisper-cli resamples wavs. */
export const OFFLINE_SAMPLE_RATE = 24000;
export const OUTPUT_SAMPLE_RATE = 48000;
/** whisper.cpp build release whose prebuilt binaries we download. */
export const WHISPER_RELEASE = 'b5907';
export const WHISPER_MODEL_FILE = 'ggml-tiny.bin';
export const WHISPER_MODEL_URL =
  'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin';
/** Approximate one-time download: ~10 MB binary + ~74 MB model. */
export const WHISPER_DOWNLOAD_MB = 85;

export interface TtsAvailability {
  available: boolean;
  detail: string;
}

export interface SttStatus {
  /** True when the whisper binary is present in storage. */
  binary: boolean;
  /** True when the model file is present in storage. */
  model: boolean;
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
    if (id === 'fmt ') {
      const audioFormat = bytes.readUInt16LE(offset + 8);
      if (audioFormat !== 1) {
        throw new Error(`unsupported WAV format ${audioFormat} (only PCM)`);
      }
      channels = bytes.readUInt16LE(offset + 10);
      sampleRate = bytes.readUInt32LE(offset + 12);
      bitsPerSample = bytes.readUInt16LE(offset + 22);
    } else if (id === 'data') {
      dataStart = offset + 8;
      dataLength = Math.min(size, bytes.length - dataStart);
      break;
    }
    offset += 8 + size;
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
    if (!text || text === '[BLANK_AUDIO]') {
      continue;
    }
    parts.push(text);
  }
  return parts
    .join(' ')
    .replace(/(\d)-(\d)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
  * Map the configured source language to an offline TTS voice. espeak-ng
  * ships `en` and `hi` (and more); anything unknown falls back to English
  * rather than failing. "auto" (server-detect) has no local meaning.
  */
export function resolveTtsVoice(sourceLanguage: string): string {
  const lang = (sourceLanguage || 'auto').trim().toLowerCase();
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
): { command: string; args: string[]; writesWav: boolean } | undefined {
  if (platform === 'linux') {
    return {
      command: 'espeak-ng',
      args: ['-v', voice, '-s', '150', '-w', wavPath, text],
      writesWav: true,
    };
  }
  if (platform === 'win32') {
    const script =
      `Add-Type -AssemblyName System.Speech; ` +
      `$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; ` +
      `$s.SetOutputToWaveFile('${wavPath.replace(/'/g, "''")}'); ` +
      `$s.Speak('${escapePowerShellString(text)}'); $s.Dispose()`;
    return {
      command: 'powershell',
      args: ['-NoProfile', '-NonInteractive', '-Command', script],
      writesWav: true,
    };
  }
  if (platform === 'darwin') {
    return { command: 'say', args: [text], writesWav: false };
  }
  return undefined;
}

/** Probe for the platform TTS binary (fast, cached by the caller). */
export function probeTts(platform: NodeJS.Platform): TtsAvailability {
  const spec = buildTtsCommand(platform, 'en', 'test', 'test.wav');
  if (!spec) {
    return { available: false, detail: `no offline TTS on ${platform}` };
  }
  if (platform === 'win32') {
    // SAPI ships with Windows; the probe just checks PowerShell can load it.
    const probe = spawnSync(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-Command', 'Add-Type -AssemblyName System.Speech'],
      { timeout: 10000 },
    );
    return probe.error || probe.status !== 0
      ? { available: false, detail: 'PowerShell could not load System.Speech (SAPI)' }
      : { available: true, detail: 'Windows SAPI via PowerShell' };
  }
  // darwin: `say -v '?'` lists voices and exits 0; --version is not a say flag.
  const probe = spawnSync(spec.command, platform === 'darwin' ? ['-v', '?'] : ['--version'], { timeout: 5000 });
  if (platform === 'linux') {
    return probe.error || probe.status !== 0
      ? {
          available: false,
          detail: 'espeak-ng is not installed (sudo apt install espeak-ng)',
        }
      : { available: true, detail: 'espeak-ng' };
  }
  return probe.error || probe.status !== 0
    ? { available: false, detail: '`say` is not available' }
    : { available: true, detail: 'macOS say' };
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

/** Download a URL to a file, following up to 5 redirects. */
export async function downloadFile(
  url: string,
  destPath: string,
  onProgress?: (downloaded: number, total: number | undefined) => void,
  redirectsLeft = 5,
): Promise<void> {
  const get = url.startsWith('https:') ? https.get : http.get;
  await new Promise<void>((resolve, reject) => {
    get(url, (res) => {
      const location = res.headers.location;
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && location && redirectsLeft > 0) {
        res.resume();
        downloadFile(new URL(location, url).toString(), destPath, onProgress, redirectsLeft - 1).then(resolve, reject);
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
      pipeline(res, createWriteStream(destPath)).then(() => resolve()).catch(reject);
    }).on('error', reject);
  });
}

// ---------------------------------------------------------------------------
// OfflineVoice — the fallback provider used by extension.ts.
// ---------------------------------------------------------------------------

export interface OfflineVoiceOptions {
  /** Extension global storage dir; whisper files live under <dir>/whisper. */
  storageDir: string;
  /** Play one 48 kHz PCM chunk (the AudioPlayer webview). */
  play: (chunk: Uint8Array) => void;
  /** Optional log sink (the extension output channel). */
  onLog?: (message: string) => void;
  /** Test overrides: point at a fake whisper dir / TTS binary. */
  whisperDirOverride?: string;
  ttsBinaryOverride?: string;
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
    return path.join(
      this.whisperDir,
      process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli',
    );
  }

  get modelPath(): string {
    return path.join(this.whisperDir, WHISPER_MODEL_FILE);
  }

  sttStatus(): SttStatus {
    const info = whisperDownloadInfo(process.platform, process.arch);
    if ('unsupported' in info) {
      return { binary: false, model: false, unsupported: info.unsupported };
    }
    return {
      binary: fs.existsSync(this.whisperBinaryPath),
      model: fs.existsSync(this.modelPath),
    };
  }

  /**
    * Speak `text` with the OS TTS. Returns 'ok' when audio was played (or,
    * on macOS, spoken directly) and 'unavailable' on any failure — never
    * throws, so callers can fall through to the visible message.
    */
  async speak(text: string, voice: string): Promise<'ok' | 'unavailable'> {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean) {
      return 'unavailable';
    }
    const spec = buildTtsCommand(process.platform, voice, clean, this.tempWavPath());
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
      await this.runAndWait(command, spec.args, 30000);
    } catch (err) {
      this.log(`offline TTS failed: ${err instanceof Error ? err.message : String(err)}`);
      return 'unavailable';
    }
    if (!spec.writesWav) {
      return 'ok'; // macOS `say` already spoke it.
    }
    try {
      const wav = fs.readFileSync(this.tempWavPath());
      const { samples, sampleRate } = decodeWav(wav);
      const resampled = resampleTo48k(samples, sampleRate);
      for (const chunk of pcmToChunks(resampled)) {
        this.opts.play(chunk);
      }
      return 'ok';
    } catch (err) {
      this.log(`offline TTS playback failed: ${err instanceof Error ? err.message : String(err)}`);
      return 'unavailable';
    } finally {
      try {
        fs.unlinkSync(this.tempWavPath());
      } catch {
        // Temp file already gone — fine.
      }
    }
  }

  /**
    * Download the whisper binary + tiny model into storage (once), with
    * progress callbacks. Returns true when both are present afterwards.
    * Never throws — returns false and logs on any failure.
    */
  async ensureStt(
    onProgress?: (label: string, downloaded: number, total: number | undefined) => void,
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
        this.log(`downloading whisper tiny model (~74 MB) from ${WHISPER_MODEL_URL}`);
        await downloadFile(WHISPER_MODEL_URL, this.modelPath, (d, t) =>
          onProgress?.('whisper tiny model', d, t),
        );
      }
      const done = this.sttStatus();
      return done.binary && done.model;
    } catch (err) {
      this.log(`offline STT setup failed: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  /** Transcribe a wav file (any sample rate) with the local whisper binary. */
  async transcribeWav(wavPath: string, language: string): Promise<string | undefined> {
    const status = this.sttStatus();
    if (!status.binary || !status.model) {
      return undefined;
    }
    const lang = (language || 'auto').trim().toLowerCase();
    const args = [
      '-m', this.modelPath,
      '-f', wavPath,
      '--no-prints',
      '-t', '2',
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

  private tempWavPath(kind = 'tts'): string {
    return path.join(this.whisperDir, `tmp-${kind}-${process.pid}.wav`);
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

  /** Spawn and wait for exit code 0 (rejects otherwise). */
  private runAndWait(command: string, args: string[], timeoutMs: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const child = spawn(command, args, { timeout: timeoutMs });
      let stderr = '';
      child.stderr?.on('data', (d: Buffer) => {
        stderr += d.toString();
      });
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) {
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
      const child = spawn(command, args, { timeout: timeoutMs });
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
