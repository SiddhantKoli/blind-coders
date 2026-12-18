/**
  * Offline voice unit tests — plain node:test, no VS Code host.
  * Run with: npm run test:unit   (after `npm run compile`)
  *
  * The heavyweight proof (real espeak-ng wav + real whisper-cli
  * transcription of a test clip) lives in docs/PLAN.md with numbers —
  * these tests cover the pure logic that wraps those binaries.
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  OfflineVoice,
  STREAM_OVERLAP_SECONDS,
  STREAM_WINDOW_SECONDS,
  buildTtsCommand,
  concatPcm,
  decodeWav,
  downloadFile,
  escapePowerShellString,
  mergePartialTranscripts,
  normalizeOfflineLanguage,
  parseWhisperOutput,
  pcmToChunks,
  probeTts,
  probeTtsAsync,
  resampleTo48k,
  resolveTtsVoice,
  splitPcmWindows,
  whisperDownloadInfo,
  writeWav,
} from '../offlineVoice';

/** A 0.1 s 22050 Hz sine blip, as 16-bit mono PCM bytes. */
function sinePcm(sampleRate = 22050, seconds = 0.1, freq = 440): Uint8Array {
  const n = Math.floor(sampleRate * seconds);
  const out = new Uint8Array(n * 2);
  for (let i = 0; i < n; i++) {
    const v = Math.floor(12000 * Math.sin((2 * Math.PI * freq * i) / sampleRate));
    out[i * 2] = v & 0xff;
    out[i * 2 + 1] = (v >> 8) & 0xff;
  }
  return out;
}

test('writeWav + decodeWav round-trip preserves samples and rate', () => {
  const pcm = sinePcm();
  const wav = writeWav(pcm, 22050);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(24), 22050);
  const decoded = decodeWav(wav);
  assert.equal(decoded.sampleRate, 22050);
  assert.equal(decoded.samples.length, 2205);
  // First sample is ~0 (sine starts at 0); peak is near 12000.
  assert.ok(Math.abs(decoded.samples[0]) < 100);
  assert.ok(Math.max(...decoded.samples) > 11000);
});

test('decodeWav rejects non-wav and non-PCM input', () => {
  assert.throws(() => decodeWav(Buffer.from('not a wav file at all........')), /not a WAV/);
  const bad = Buffer.alloc(44);
  bad.write('RIFF', 0);
  bad.write('WAVE', 8);
  bad.write('fmt ', 12);
  bad.writeUInt32LE(16, 16);
  bad.writeUInt16LE(3, 20); // IEEE float, not PCM
  bad.writeUInt16LE(1, 22);
  bad.writeUInt32LE(22050, 24);
  bad.writeUInt32LE(44100, 28);
  bad.writeUInt16LE(2, 32);
  bad.writeUInt16LE(16, 34);
  bad.write('data', 36);
  assert.throws(() => decodeWav(bad), /only PCM/);
});

test('resampleTo48k stretches 22050 Hz to 48 kHz and passes 48 kHz through', () => {
  const pcm = sinePcm();
  const { samples } = decodeWav(writeWav(pcm, 22050));
  const up = resampleTo48k(samples, 22050);
  assert.equal(up.length, 4800);
  assert.ok(Math.max(...up) > 11000);
  assert.ok(Math.min(...up) < -11000);
  const same = resampleTo48k(samples, 48000);
  assert.equal(same.length, samples.length);
});

test('pcmToChunks splits into byte chunks of the requested size', () => {
  const samples = new Int16Array(25000);
  const chunks = pcmToChunks(samples, 12000);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 24000);
  assert.equal(chunks[2].length, 2000);
});

test('concatPcm joins mic chunks in order', () => {
  const joined = concatPcm([new Uint8Array([1, 2]), new Uint8Array([3]), new Uint8Array([])]);
  assert.deepEqual([...joined], [1, 2, 3]);
});

test('parseWhisperOutput strips timestamps, drops blank audio, joins digit hyphens', () => {
  const out = parseWhisperOutput(
    '[00:00:00.000 --> 00:00:02.400]   open-read me. Line 42.\n' +
      '[00:00:02.400 --> 00:00:03.000]   go to line 4-2.\n',
  );
  assert.equal(out, 'open-read me. Line 42. go to line 42.');
  assert.equal(parseWhisperOutput('[00:00:00.000 --> 00:00:01.000]   [BLANK_AUDIO]\n'), '');
  assert.equal(parseWhisperOutput(''), '');
  assert.equal(parseWhisperOutput('plain text without timestamps\n'), 'plain text without timestamps');
});

test('resolveTtsVoice maps auto/unknown to en and keeps known voices', () => {
  assert.equal(resolveTtsVoice('auto'), 'en');
  assert.equal(resolveTtsVoice(''), 'en');
  assert.equal(resolveTtsVoice('hi'), 'hi');
  assert.equal(resolveTtsVoice('EN'), 'en');
  assert.equal(resolveTtsVoice('xx'), 'en');
});

test('buildTtsCommand picks the OS TTS per platform', () => {
  const linux = buildTtsCommand('linux', 'en', 'hello', '/tmp/out.wav');
  assert.equal(linux?.command, 'espeak-ng');
  assert.ok(linux?.args.includes('/tmp/out.wav'));
  assert.equal(linux?.writesWav, true);
  const win = buildTtsCommand('win32', 'en', "it's done", '/tmp/out.wav');
  assert.equal(win?.command, 'powershell');
  assert.match(win?.args.join(' ') ?? '', /System\.Speech/);
  assert.match(win?.args.join(' ') ?? '', /it''s done/);
  assert.equal(win?.writesWav, true);
  const mac = buildTtsCommand('darwin', 'en', 'hello', '/tmp/out.wav');
  assert.equal(mac?.command, 'say');
  assert.equal(mac?.writesWav, false);
  assert.equal(buildTtsCommand('freebsd', 'en', 'hello', '/tmp/out.wav'), undefined);
});

test('buildTtsCommand applies the speech rate per platform', () => {
  const linux = buildTtsCommand('linux', 'en', 'hello', '/tmp/out.wav', 200);
  assert.deepEqual(linux?.args.slice(0, 4), ['-v', 'en', '-s', '200']);
  // Default and junk rates fall back to 150 wpm; extremes clamp.
  assert.ok(buildTtsCommand('linux', 'en', 'hello', '/tmp/out.wav')?.args.includes('150'));
  assert.ok(buildTtsCommand('linux', 'en', 'hello', '/tmp/out.wav', 9999)?.args.includes('400'));
  const win = buildTtsCommand('win32', 'en', 'hello', '/tmp/out.wav', 200);
  assert.match(win?.args.join(' ') ?? '', /\$s\.Rate = 2;/);
  const mac = buildTtsCommand('darwin', 'en', 'hello', '/tmp/out.wav', 200);
  assert.deepEqual(mac?.args, ['-r', '200', 'hello']);
});

test('escapePowerShellString doubles quotes and flattens newlines', () => {
  assert.equal(escapePowerShellString("it's"), "it''s");
  assert.equal(escapePowerShellString('line one\nline two'), 'line one line two');
});

test('whisperDownloadInfo points at the pinned b5907 prebuilts, macOS unsupported', () => {
  const linux = whisperDownloadInfo('linux', 'x64');
  assert.ok('binaryUrl' in linux && linux.binaryUrl.includes('whisper-bin-ubuntu-x64.tar.gz'));
  assert.ok('isZip' in linux && linux.isZip === false);
  const win = whisperDownloadInfo('win32', 'x64');
  assert.ok('binaryUrl' in win && win.binaryUrl.includes('whisper-bin-x64.zip'));
  assert.ok('isZip' in win && win.isZip === true);
  const mac = whisperDownloadInfo('darwin', 'arm64');
  assert.ok('unsupported' in mac);
});

test('probeTts agrees with espeak-ng presence on this machine', () => {
  // The probe must report unavailable (never throw) on a machine
  // without espeak-ng, and available on one with it. Asserting
  // "linux means available" made the suite fail on any Linux box
  // or CI image that simply lacks the binary.
  const result = probeTts(process.platform);
  assert.equal(typeof result.available, 'boolean');
  assert.ok(result.detail.length > 0);
  if (process.platform === 'linux') {
    const onPath = (process.env.PATH ?? '')
      .split(path.delimiter)
      .some((dir) => dir && fs.existsSync(path.join(dir, 'espeak-ng')));
    assert.equal(result.available, onPath);
  }
});

test('OfflineVoice sttStatus is false with an empty storage dir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-offline-'));
  try {
    const voice = new OfflineVoice({ storageDir: dir, play: () => {} });
    const status = voice.sttStatus();
    assert.equal(status.binary, false);
    assert.equal(status.model, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('OfflineVoice uses installer-bundled whisper and model with no download', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-offline-'));
  const bundled = path.join(dir, 'bundled');
  fs.mkdirSync(bundled);
  const binary = process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli';
  fs.writeFileSync(path.join(bundled, binary), 'stub');
  fs.writeFileSync(path.join(bundled, 'ggml-tiny.bin'), 'stub');
  try {
    const voice = new OfflineVoice({
      storageDir: path.join(dir, 'storage'),
      bundledWhisperDir: bundled,
      play: () => {},
    });
    assert.equal(voice.whisperBinaryPath, path.join(bundled, binary));
    assert.equal(voice.modelPath, path.join(bundled, 'ggml-tiny.bin'));
    assert.deepEqual(voice.sttStatus(), {
      binary: true,
      model: true,
      baseModel: false,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('OfflineVoice speak plays resampled PCM from a stub TTS binary', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-offline-'));
  try {
    // Stub "espeak-ng": writes a 22050 Hz wav (from an env var) to the -w path.
    const wavB64 = writeWav(sinePcm(), 22050).toString('base64');
    const stub = path.join(dir, 'stub-tts.cjs');
    fs.writeFileSync(
      stub,
      `'use strict';\n` +
        `const fs = require('node:fs');\n` +
        `const i = process.argv.indexOf('-w');\n` +
        `fs.writeFileSync(process.argv[i + 1], Buffer.from(process.env.STUB_WAV_B64, 'base64'));\n`,
    );
    const played: Uint8Array[] = [];
    // Shell wrapper so the override behaves like an espeak-style binary:
    // `stub-tts.sh -v en -s 150 -w <path> <text>` runs node on the stub.
    const wrapper = path.join(dir, 'stub-tts.sh');
    fs.writeFileSync(wrapper, `#!/bin/sh\nexec "${process.execPath}" "${stub}" "$@"\n`);
    fs.chmodSync(wrapper, 0o755);
    const voice2 = new OfflineVoice({
      storageDir: path.join(dir, 'storage'),
      play: (chunk) => played.push(chunk),
      ttsBinaryOverride: wrapper,
    });
    process.env.STUB_WAV_B64 = wavB64;
    try {
      const result = await voice2.speak('hello world', 'en');
      assert.equal(result, 'ok');
    } finally {
      delete process.env.STUB_WAV_B64;
    }
    // 0.1 s at 22050 Hz resampled to 48 kHz = 4800 samples = 9600 bytes.
    const total = played.reduce((n, c) => n + c.length, 0);
    assert.equal(total, 9600);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('OfflineVoice speak aborts: kills the TTS process, plays nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-offline-'));
  try {
    // Stub TTS that would "speak" for 30 s (the speak() cap) unless
    // killed — aborting must return 'cancelled' long before that.
    const wrapper = path.join(dir, 'slow-tts.sh');
    fs.writeFileSync(wrapper, '#!/bin/sh\nexec sleep 30\n');
    fs.chmodSync(wrapper, 0o755);
    const played: Uint8Array[] = [];
    const voice = new OfflineVoice({
      storageDir: path.join(dir, 'storage'),
      play: (chunk) => played.push(chunk),
      ttsBinaryOverride: wrapper,
    });
    const controller = new AbortController();
    const startedAt = Date.now();
    const speaking = voice.speak('a very long readback', 'en', controller.signal);
    setTimeout(() => controller.abort(), 100);
    assert.equal(await speaking, 'cancelled');
    assert.ok(
      Date.now() - startedAt < 5000,
      'abort kills the process instead of waiting it out',
    );
    assert.deepEqual(played, [], 'no audio from a cancelled utterance');

    // Already-aborted signal: cancelled without spawning anything.
    assert.equal(
      await voice.speak('never spoken', 'en', controller.signal),
      'cancelled',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('OfflineVoice speak waits out playback, abort cuts the wait', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-offline-'));
  try {
    // Stub TTS synthesises a 2 s wav instantly; speak() must still
    // occupy the speech queue for the playback duration, and an
    // abort during that wait must return 'cancelled' at once (the
    // caller recalls the scheduled PCM via AudioPlayer.stop()).
    const wavB64 = writeWav(sinePcm(22050, 2), 22050).toString('base64');
    const stub = path.join(dir, 'stub-tts.cjs');
    fs.writeFileSync(
      stub,
      `'use strict';\n` +
        `const fs = require('node:fs');\n` +
        `const i = process.argv.indexOf('-w');\n` +
        `fs.writeFileSync(process.argv[i + 1], Buffer.from(process.env.STUB_WAV_B64, 'base64'));\n`,
    );
    const wrapper = path.join(dir, 'stub-tts.sh');
    fs.writeFileSync(wrapper, `#!/bin/sh\nexec "${process.execPath}" "${stub}" "$@"\n`);
    fs.chmodSync(wrapper, 0o755);
    const played: Uint8Array[] = [];
    const voice = new OfflineVoice({
      storageDir: path.join(dir, 'storage'),
      play: (chunk) => played.push(chunk),
      ttsBinaryOverride: wrapper,
    });
    process.env.STUB_WAV_B64 = wavB64;
    try {
      const controller = new AbortController();
      const speaking = voice.speak('two seconds of speech', 'en', controller.signal);
      // Abort only once PCM is scheduled, so the abort lands in the
      // playback wait regardless of stub-process startup time.
      while (played.length === 0) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      const scheduledAt = Date.now();
      controller.abort();
      assert.equal(await speaking, 'cancelled');
      assert.ok(
        Date.now() - scheduledAt < 1000,
        'abort ends the playback wait instead of holding the queue',
      );
      assert.ok(played.length > 0, 'PCM was scheduled before the abort');
    } finally {
      delete process.env.STUB_WAV_B64;
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('OfflineVoice transcribeWav uses a stub whisper binary and parses output', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-offline-'));
  try {
    const whisperDir = path.join(dir, 'whisper');
    fs.mkdirSync(whisperDir, { recursive: true });
    // Fake whisper-cli: prints canned timestamped output for any -f file.
    const stub = path.join(whisperDir, 'whisper-cli');
    fs.writeFileSync(
      stub,
      '#!/bin/sh\n' +
        `printf '[00:00:00.000 --> 00:00:01.000]   go to line 4-2.\\n'\n`,
    );
    fs.chmodSync(stub, 0o755);
    fs.writeFileSync(path.join(whisperDir, 'ggml-tiny.bin'), Buffer.alloc(16));
    const voice = new OfflineVoice({
      storageDir: dir,
      play: () => {},
      whisperDirOverride: whisperDir,
    });
    assert.deepEqual(voice.sttStatus(), { binary: true, model: true, baseModel: false });
    const wavPath = path.join(dir, 'clip.wav');
    fs.writeFileSync(wavPath, writeWav(sinePcm(16000, 0.5), 16000));
    assert.equal(await voice.transcribeWav(wavPath, 'en'), 'go to line 42.');
    // Too-short PCM is ignored without spawning anything.
    assert.equal(await voice.transcribePcm([new Uint8Array(100)], 'en'), undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('splitPcmWindows makes overlapping windows with a short tail', () => {
  assert.equal(STREAM_WINDOW_SECONDS, 4);
  assert.equal(STREAM_OVERLAP_SECONDS, 1);
  // 10 s of 24 kHz mono PCM = 480000 bytes: [0-4s], [3-7s], [6-10s].
  const pcm = new Uint8Array(10 * 24000 * 2);
  const windows = splitPcmWindows(pcm, 24000);
  assert.equal(windows.length, 3);
  assert.deepEqual(windows[0], { startByte: 0, endByte: 192000 });
  assert.deepEqual(windows[1], { startByte: 144000, endByte: 336000 });
  assert.deepEqual(windows[2], { startByte: 288000, endByte: 480000 });
  // A short recording is a single window, not dropped.
  assert.equal(splitPcmWindows(new Uint8Array(14400), 24000).length, 1);
  assert.deepEqual(splitPcmWindows(new Uint8Array(0), 24000), []);
});

test('mergePartialTranscripts drops overlap words, joins the rest', () => {
  assert.equal(mergePartialTranscripts(['go to line', 'line 42']), 'go to line 42');
  assert.equal(
    mergePartialTranscripts(['open file', 'file readme', 'readme']),
    'open file readme',
  );
  assert.equal(mergePartialTranscripts(['hello', 'world']), 'hello world');
  assert.equal(mergePartialTranscripts(['hello world', 'hello world']), 'hello world');
  assert.equal(mergePartialTranscripts([]), '');
  assert.equal(mergePartialTranscripts(['', '  ']), '');
  // A window cut mid-word ("the fun is" for "the function ...") is
  // repaired by the next window: its re-transcribed overlap replaces
  // the cut-off tail instead of duplicating it.
  assert.equal(
    mergePartialTranscripts([
      'Open File Read Me Go to line 42 Read the errors',
      'Open File Read Me go to line 42 Read the errors save the file and run the tests Tell me what the fun is',
      'Tell me what the function does',
    ]),
    'Open File Read Me Go to line 42 Read the errors save the file and run the tests Tell me what the function does',
  );
  // No overlap at all: windows are appended whole, nothing is dropped.
  assert.equal(
    mergePartialTranscripts(['open file readme', 'go to line 42']),
    'open file readme go to line 42',
  );
});

test('selectModel prefers base for Hindi, tiny for English, falls back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-offline-'));
  try {
    const whisperDir = path.join(dir, 'whisper');
    fs.mkdirSync(whisperDir, { recursive: true });
    fs.writeFileSync(path.join(whisperDir, 'whisper-cli'), '');
    const voice = new OfflineVoice({
      storageDir: dir,
      play: () => {},
      whisperDirOverride: whisperDir,
    });
    assert.equal(voice.selectModel('en'), undefined);
    fs.writeFileSync(path.join(whisperDir, 'ggml-tiny.bin'), Buffer.alloc(8));
    assert.deepEqual(voice.selectModel('en')?.model, 'tiny');
    assert.deepEqual(voice.selectModel('hi')?.model, 'tiny');
    fs.writeFileSync(path.join(whisperDir, 'ggml-base.bin'), Buffer.alloc(8));
    assert.deepEqual(voice.selectModel('hi')?.model, 'base');
    assert.deepEqual(voice.selectModel('en')?.model, 'tiny');
    assert.deepEqual(voice.selectModel('auto')?.model, 'tiny');
    // Base-only install still transcribes English.
    fs.unlinkSync(path.join(whisperDir, 'ggml-tiny.bin'));
    assert.deepEqual(voice.selectModel('en')?.model, 'base');
    assert.deepEqual(voice.selectModel('hi')?.model, 'base');
    assert.equal(voice.sttStatus().baseModel, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('transcribeWav passes the selected model and explicit language to whisper', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-offline-'));
  try {
    const whisperDir = path.join(dir, 'whisper');
    fs.mkdirSync(whisperDir, { recursive: true });
    const argsFile = path.join(dir, 'args.json');
    // Fake whisper-cli: records argv, prints canned output.
    const stub = path.join(whisperDir, 'whisper-cli');
    fs.writeFileSync(
      stub,
      '#!/usr/bin/env node\n' +
        `'use strict';\n` +
        `const fs = require('node:fs');\n` +
        `fs.writeFileSync(process.env.STUB_ARGS_FILE, JSON.stringify(process.argv.slice(2)));\n` +
        `process.stdout.write('[00:00:00.000 --> 00:00:01.000]   ok.\\n');\n`,
    );
    fs.chmodSync(stub, 0o755);
    fs.writeFileSync(path.join(whisperDir, 'ggml-tiny.bin'), Buffer.alloc(8));
    fs.writeFileSync(path.join(whisperDir, 'ggml-base.bin'), Buffer.alloc(8));
    const voice = new OfflineVoice({
      storageDir: dir,
      play: () => {},
      whisperDirOverride: whisperDir,
    });
    process.env.STUB_ARGS_FILE = argsFile;
    try {
      const wavPath = path.join(dir, 'clip.wav');
      fs.writeFileSync(wavPath, writeWav(sinePcm(16000, 0.5), 16000));
      assert.equal(await voice.transcribeWav(wavPath, 'hi'), 'ok.');
      let args = JSON.parse(fs.readFileSync(argsFile, 'utf8')) as string[];
      assert.ok(args[args.indexOf('-m') + 1].endsWith('ggml-base.bin'));
      assert.equal(args[args.indexOf('-l') + 1], 'hi');
      assert.equal(await voice.transcribeWav(wavPath, 'en'), 'ok.');
      args = JSON.parse(fs.readFileSync(argsFile, 'utf8')) as string[];
      assert.ok(args[args.indexOf('-m') + 1].endsWith('ggml-tiny.bin'));
      assert.equal(args[args.indexOf('-l') + 1], 'en');
      assert.equal(await voice.transcribeWav(wavPath, 'auto'), 'ok.');
      args = JSON.parse(fs.readFileSync(argsFile, 'utf8')) as string[];
      assert.equal(args.includes('-l'), false);
    } finally {
      delete process.env.STUB_ARGS_FILE;
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ensureBaseModel downloads from the override URL and reports failure', async () => {
  const http = await import('node:http');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-offline-'));
  try {
    const payload = Buffer.from('fake base model');
    const server = http.createServer((req, res) => {
      if (req.url === '/missing') {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { 'content-length': String(payload.length) });
      res.end(payload);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    try {
      const voice = new OfflineVoice({
        storageDir: dir,
        play: () => {},
        modelUrlOverrides: { base: `http://127.0.0.1:${port}/base.bin` },
      });
      assert.equal(await voice.ensureBaseModel(), true);
      assert.deepEqual(
        fs.readFileSync(path.join(dir, 'whisper', 'ggml-base.bin')),
        payload,
      );
      const failing = new OfflineVoice({
        storageDir: path.join(dir, 'other'),
        play: () => {},
        modelUrlOverrides: { base: `http://127.0.0.1:${port}/missing` },
      });
      assert.equal(await failing.ensureBaseModel(), false);
      assert.equal(failing.sttStatus().baseModel, false);
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ensureStt stays usable when the base-model fetch fails', async () => {
  const http = await import('node:http');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-offline-'));
  try {
    const server = http.createServer((_req, res) => {
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    try {
      const whisperDir = path.join(dir, 'whisper');
      fs.mkdirSync(whisperDir, { recursive: true });
      fs.writeFileSync(path.join(whisperDir, 'whisper-cli'), '');
      fs.writeFileSync(path.join(whisperDir, 'ggml-tiny.bin'), Buffer.alloc(8));
      const voice = new OfflineVoice({
        storageDir: dir,
        play: () => {},
        whisperDirOverride: whisperDir,
        modelUrlOverrides: { base: `http://127.0.0.1:${port}/base.bin` },
      });
      // Base fetch 404s, but tiny is present so offline STT is ready.
      assert.equal(await voice.ensureStt(), true);
      assert.equal(voice.sttStatus().baseModel, false);
      assert.equal(voice.selectModel('hi')?.model, 'tiny');
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('transcribePcmStreaming emits growing partials and merges windows', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-offline-'));
  try {
    const whisperDir = path.join(dir, 'whisper');
    fs.mkdirSync(whisperDir, { recursive: true });
    const counterFile = path.join(dir, 'count.txt');
    fs.writeFileSync(counterFile, '0');
    // Fake whisper-cli: each call prints the next canned window text.
    const stub = path.join(whisperDir, 'whisper-cli');
    fs.writeFileSync(
      stub,
      '#!/usr/bin/env node\n' +
        `'use strict';\n` +
        `const fs = require('node:fs');\n` +
        `const texts = ['open file', 'file readme', 'readme'];\n` +
        `const n = parseInt(fs.readFileSync(process.env.STUB_COUNTER, 'utf8'), 10);\n` +
        `fs.writeFileSync(process.env.STUB_COUNTER, String(n + 1));\n` +
        `process.stdout.write('[00:00:00.000 --> 00:00:01.000]   ' + (texts[n] ?? '') + '.\\n');\n`,
    );
    fs.chmodSync(stub, 0o755);
    fs.writeFileSync(path.join(whisperDir, 'ggml-tiny.bin'), Buffer.alloc(8));
    const voice = new OfflineVoice({
      storageDir: dir,
      play: () => {},
      whisperDirOverride: whisperDir,
    });
    process.env.STUB_COUNTER = counterFile;
    try {
      // 10 s of PCM -> 3 windows (see splitPcmWindows test).
      const pcm = sinePcm(24000, 10);
      const partials: { text: string; isFinal: boolean }[] = [];
      const result = await voice.transcribePcmStreaming(
        [pcm],
        'en',
        (text, isFinal) => partials.push({ text, isFinal }),
      );
      assert.equal(result, 'open file readme');
      assert.equal(fs.readFileSync(counterFile, 'utf8'), '3');
      assert.ok(partials.length >= 2);
      assert.equal(partials[0].text, 'open file');
      assert.equal(partials[0].isFinal, false);
      assert.equal(partials[partials.length - 1].text, 'open file readme');
      assert.equal(partials[partials.length - 1].isFinal, true);
    } finally {
      delete process.env.STUB_COUNTER;
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('downloadFile follows redirects and reports progress', async () => {
  const http = await import('node:http');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-offline-'));
  try {
    const payload = Buffer.from('hello offline');
    const server = http.createServer((req, res) => {
      if (req.url === '/redirect') {
        res.writeHead(302, { location: '/file' });
        res.end();
        return;
      }
      res.writeHead(200, { 'content-length': String(payload.length) });
      res.end(payload);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    try {
      const dest = path.join(dir, 'out.bin');
      let lastProgress = 0;
      await downloadFile(`http://127.0.0.1:${port}/redirect`, dest, (d) => {
        lastProgress = d;
      });
      assert.deepEqual(fs.readFileSync(dest), payload);
      assert.equal(lastProgress, payload.length);
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('normalizeOfflineLanguage takes the base subtag and rejects junk', () => {
  assert.equal(normalizeOfflineLanguage('hi-IN'), 'hi');
  assert.equal(normalizeOfflineLanguage('EN_us'), 'en');
  assert.equal(normalizeOfflineLanguage('auto'), 'auto');
  assert.equal(normalizeOfflineLanguage(''), 'auto');
  assert.equal(normalizeOfflineLanguage('-l'), 'auto');
  assert.equal(normalizeOfflineLanguage('../../etc'), 'auto');
  assert.equal(resolveTtsVoice('hi-IN'), 'hi');
});

test('buildTtsCommand never lets readback text become an espeak option', () => {
  const linux = buildTtsCommand('linux', 'en', '-f/etc/passwd', '/tmp/out.wav');
  const args = linux?.args ?? [];
  assert.equal(args[args.length - 2], '--');
  assert.equal(args[args.length - 1], '-f/etc/passwd');
  // A junk voice cannot reach -v either.
  const junk = buildTtsCommand('linux', '../../evil', 'hello', '/tmp/out.wav');
  assert.equal(junk?.args[1], 'en');
  const mac = buildTtsCommand('darwin', 'en', '-v Alex hello', '/tmp/out.wav');
  assert.ok(mac?.args.at(-1)?.startsWith(' '));
  const win = buildTtsCommand('win32', 'hi', 'namaste', "C:\\Users\\o'brien\\out.wav");
  assert.match(win?.args.join(' ') ?? '', /hi-IN/);
  assert.match(win?.args.join(' ') ?? '', /o''brien/);
});

test('decodeWav handles odd-sized chunks and WAVE_FORMAT_EXTENSIBLE', () => {
  const pcm = sinePcm(16000, 0.01);
  const base = writeWav(pcm, 16000);
  // Insert an odd-sized LIST chunk (3 bytes + pad) before data.
  const list = Buffer.alloc(8 + 3 + 1);
  list.write('LIST', 0);
  list.writeUInt32LE(3, 4);
  list.write('abc', 8);
  const withList = Buffer.concat([base.subarray(0, 36), list, base.subarray(36)]);
  const decoded = decodeWav(withList);
  assert.equal(decoded.sampleRate, 16000);
  assert.equal(decoded.samples.length, pcm.length / 2);
  // Extensible fmt: format 0xfffe, SubFormat GUID starts with PCM (1).
  const fmt = Buffer.alloc(8 + 40);
  fmt.write('fmt ', 0);
  fmt.writeUInt32LE(40, 4);
  fmt.writeUInt16LE(0xfffe, 8);
  fmt.writeUInt16LE(1, 10);
  fmt.writeUInt32LE(16000, 12);
  fmt.writeUInt32LE(32000, 16);
  fmt.writeUInt16LE(2, 20);
  fmt.writeUInt16LE(16, 22);
  fmt.writeUInt16LE(1, 8 + 24);
  const extensible = Buffer.concat([
    base.subarray(0, 12), fmt, base.subarray(36),
  ]);
  assert.equal(decodeWav(extensible).samples.length, pcm.length / 2);
});

test('pcm helpers reject impossible arguments instead of looping', () => {
  assert.throws(() => pcmToChunks(new Int16Array(4), 0));
  assert.throws(() => resampleTo48k(new Int16Array(4), 0));
  assert.equal(parseWhisperOutput('[00:00:00.000 --> 00:00:01.000]   [MUSIC]\n'), '');
  assert.equal(
    parseWhisperOutput('[00:00:00.000 --> 00:00:01.000]   go to line 4-2-3.\n'),
    'go to line 423.',
  );
});

test('downloadFile leaves no partial file behind on failure', async () => {
  const http = await import('node:http');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-offline-'));
  try {
    const server = http.createServer((req, res) => {
      if (req.url === '/truncate') {
        // Promise 100 bytes, send 5, then drop the connection.
        res.writeHead(200, { 'content-length': '100' });
        res.write('short');
        res.socket?.destroy();
        return;
      }
      res.writeHead(404);
      res.end('nope');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    try {
      const dest = path.join(dir, 'model.bin');
      await assert.rejects(downloadFile(`http://127.0.0.1:${port}/missing`, dest));
      assert.equal(fs.existsSync(dest), false);
      assert.equal(fs.existsSync(`${dest}.part`), false);
      await assert.rejects(downloadFile(`http://127.0.0.1:${port}/truncate`, dest));
      assert.equal(fs.existsSync(dest), false, 'truncated model must not look downloaded');
      assert.equal(fs.existsSync(`${dest}.part`), false);
      await assert.rejects(downloadFile('file:///etc/passwd', dest), /unsupported protocol/);
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('probeTtsAsync agrees with probeTts and never throws', async () => {
  const sync = probeTts(process.platform);
  const asyncResult = await probeTtsAsync(process.platform);
  assert.deepEqual(asyncResult, sync);
  const unsupported = await probeTtsAsync('aix' as NodeJS.Platform);
  assert.equal(unsupported.available, false);
});
