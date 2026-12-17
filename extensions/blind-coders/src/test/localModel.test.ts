/**
 * Local small-model scaffold unit tests — plain node:test, no VS Code host.
 * Run with: npm run test:unit   (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  LOCAL_MODEL_DOWNLOAD_MB,
  LOCAL_MODEL_MIN_RAM_MB,
  MODEL_FILE,
  MODEL_MB,
  MODEL_URL,
  buildLocalModelArgs,
  extractLocalModelCompletion,
  formatLocalModelStatus,
  llamaBinaryName,
  llamaDownloadInfo,
  localModelRequirementsText,
  LocalModel,
} from '../localModel';

test('llama download info points at real prebuilt binaries', () => {
  const linux = llamaDownloadInfo('linux', 'x64');
  assert.ok(!('unsupported' in linux));
  if (!('unsupported' in linux)) {
    assert.match(linux.runtimeUrl, /github\.com\/ggml-org\/llama\.cpp\/releases\/download\/b\d+\/llama-b\d+-bin-ubuntu-x64\.tar\.gz/);
    assert.equal(linux.isZip, false);
  }
  const windows = llamaDownloadInfo('win32', 'x64');
  assert.ok(!('unsupported' in windows));
  if (!('unsupported' in windows)) {
    assert.match(windows.runtimeUrl, /llama-b\d+-bin-win-cpu-x64\.zip/);
    assert.equal(windows.isZip, true);
  }
  const unsupported = llamaDownloadInfo('darwin', 'x64');
  assert.ok('unsupported' in unsupported);
});

test('model URL is the Qwen2.5-Coder 0.5B GGUF on Hugging Face', () => {
  assert.equal(
    MODEL_URL,
    'https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF/resolve/main/qwen2.5-coder-0.5b-instruct-q4_k_m.gguf',
  );
  assert.equal(MODEL_FILE, 'qwen2.5-coder-0.5b-instruct-q4_k_m.gguf');
  assert.equal(MODEL_MB, 469);
  assert.equal(LOCAL_MODEL_DOWNLOAD_MB, 494);
  assert.equal(LOCAL_MODEL_MIN_RAM_MB, 1024);
});

test('buildLocalModelArgs keeps context tiny and output capped', () => {
  const args = buildLocalModelArgs('/models/qwen.gguf', 'Explain login.');
  assert.deepEqual(args, [
    '-m', '/models/qwen.gguf',
    '-c', '512',
    '-n', '64',
    '-p', 'Explain login.',
    '--no-display-prompt',
    '-t', '2',
  ]);
  assert.equal(llamaBinaryName('win32'), 'llama-cli.exe');
  assert.equal(llamaBinaryName('linux'), 'llama-cli');
});

test('requirements text states the download size and the unproven status', () => {
  const text = localModelRequirementsText();
  assert.match(text, /494 MB/);
  assert.match(text, /469 MB/);
  assert.match(text, /at least 1 GB of free RAM/);
  assert.match(text, /not proven on the platform this extension targets/);
});

test('status never claims proven from files alone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-local-model-'));
  try {
    const model = new LocalModel({ storageDir: dir, modelDirOverride: dir });
    const empty = model.status();
    assert.equal(empty.runtime, false);
    assert.equal(empty.model, false);
    assert.equal(empty.proven, false);
    // Even with both files present, proven stays false: only a live
    // run through the model may set it.
    fs.writeFileSync(path.join(dir, llamaBinaryName(process.platform)), 'fake');
    fs.writeFileSync(path.join(dir, MODEL_FILE), 'fake');
    const present = model.status();
    assert.equal(present.runtime, true);
    assert.equal(present.model, true);
    assert.equal(present.proven, false);
    assert.match(formatLocalModelStatus(present), /not proven to work/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('formatLocalModelStatus reports missing files and unsupported platforms', () => {
  assert.match(
    formatLocalModelStatus({ runtime: false, model: false, proven: false }),
    /not downloaded/,
  );
  assert.match(
    formatLocalModelStatus({
      runtime: false,
      model: false,
      unsupported: 'no prebuilt llama.cpp binary for darwin/x64',
      proven: false,
    }),
    /unavailable here/,
  );
});

test('extractLocalModelCompletion strips the banner and stats', () => {
  const prompt = 'Explain what this function does in one sentence: function login(user) { return authenticate(user); }';
  const raw =
    'Loading model... |' + '\b-\b\\' + ' build : b13146-ade310008 model : qwen.gguf\n' +
    'available commands:\n  /exit or Ctrl+C     stop or exit\n' +
    `> ${prompt}\n` +
    'This function takes a user object as input and returns the result of the authenticate function.\n' +
    '\n[ Prompt: 96.9 t/s | Generation: 25.2 t/s ]\n\n> \n\nExiting...\n';
  assert.equal(
    extractLocalModelCompletion(raw, prompt),
    'This function takes a user object as input and returns the result of the authenticate function.',
  );
  assert.equal(extractLocalModelCompletion('', prompt), undefined);
  assert.equal(extractLocalModelCompletion('nothing generated', 'other prompt'), 'nothing generated');
});

test('runPrompt returns undefined when nothing is downloaded', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-local-model-'));
  try {
    const model = new LocalModel({ storageDir: dir, modelDirOverride: dir });
    assert.equal(await model.runPrompt('Explain login.'), undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildLocalModelArgs clamps maxTokens to a sane range', () => {
  const n = (args: string[]): string => args[args.indexOf('-n') + 1];
  assert.equal(n(buildLocalModelArgs('/m.gguf', 'hi', 64)), '64');
  assert.equal(n(buildLocalModelArgs('/m.gguf', 'hi', -5)), '1');
  assert.equal(n(buildLocalModelArgs('/m.gguf', 'hi', 100000)), '512');
  assert.equal(n(buildLocalModelArgs('/m.gguf', 'hi', Number.NaN)), '64');
  assert.equal(extractLocalModelCompletion('some answer', ''), 'some answer');
});

test('runPrompt success is the only thing that sets proven', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-local-'));
  try {
    const model = new LocalModel({ storageDir: dir, modelDirOverride: dir });
    assert.equal(model.status().proven, false);
    assert.equal(await model.runPrompt('   '), undefined);
    // Fake runtime: a shell script echoing prompt + completion + stats.
    if (process.platform !== 'win32') {
      const fake = path.join(dir, llamaBinaryName(process.platform));
      fs.writeFileSync(
        fake,
        '#!/bin/sh\necho "explain login"\necho "It logs the user in."\necho "[ Prompt: 1 t/s ]"\n',
        { mode: 0o755 },
      );
      fs.writeFileSync(path.join(dir, MODEL_FILE), 'fake');
      assert.equal(model.status().proven, false, 'files alone never prove it');
      const out = await model.runPrompt('explain login');
      assert.equal(out, 'It logs the user in.');
      assert.equal(model.status().proven, true);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
