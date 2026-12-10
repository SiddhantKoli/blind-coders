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
  buildTtsCommand,
  concatPcm,
  decodeWav,
  downloadFile,
  escapePowerShellString,
  parseWhisperOutput,
  pcmToChunks,
  probeTts,
  resampleTo48k,
  resolveTtsVoice,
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

test('probeTts finds espeak-ng on this machine', () => {
  // This VM has espeak-ng installed (see PLAN.md proof); on a machine
  // without it the probe must report unavailable, never throw.
  const result = probeTts(process.platform);
  assert.equal(typeof result.available, 'boolean');
  assert.ok(result.detail.length > 0);
  if (process.platform === 'linux') {
    assert.equal(result.available, true);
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
    assert.deepEqual(voice.sttStatus(), { binary: true, model: true });
    const wavPath = path.join(dir, 'clip.wav');
    fs.writeFileSync(wavPath, writeWav(sinePcm(16000, 0.5), 16000));
    assert.equal(await voice.transcribeWav(wavPath, 'en'), 'go to line 42.');
    // Too-short PCM is ignored without spawning anything.
    assert.equal(await voice.transcribePcm([new Uint8Array(100)], 'en'), undefined);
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
