/**
 * Local small-model scaffold — runtime-download only.
 *
 * A local language model is the one offline capability the extension
 * does NOT yet have: everything else on the matrix either runs on the
 * machine already or is honestly marked online-only. This module
 * scaffolds the download-and-run path for a small code model, so a
 * future step can wire it into the explainer without re-doing the
 * plumbing:
 *
 * - Runtime: llama.cpp prebuilt CPU binaries (no build, no Node
 *   native module — the extension host only spawns an ordinary
 *   binary, exactly like the offline whisper fallback).
 * - Model: Qwen2.5-Coder-0.5B-Instruct, Q4_K_M quantisation — a
 *   0.5-billion-parameter code model small enough to run on a laptop
 *   CPU. It is a general code model, not a Blind Coders model: its
 *   answers are ungrounded guesses unless the caller feeds it the
 *   retrieval context from retrieval.ts.
 * - Storage: <global storage>/local-model/, downloaded once on first
 *   use. No model or runtime binary is ever committed to the repo.
 *
 * PROOF STATUS — read this before trusting anything here:
 * - PROVEN 2026-12-11 on this Linux VM: the llama.cpp b13146 binary
 *   downloads (22.8 MB) and `llama-cli --version` runs (1.1.1-dev,
 *   build 13146). The model file downloads from Hugging Face
 *   (469 MB, exact size verified by HEAD and by download).
 * - PROVEN 2026-12-11 on this Linux VM: a real prompt through the
 *   model — "Explain what this function does in one sentence:
 *   function login(user) { return authenticate(user); }" — returned
 *   the correct answer "This function takes a user object as an
 *   argument and returns a result of authentication." in 2.9 s wall
 *   (~28 tokens/s generation, ~97 tokens/s prompt). One quirk:
 *   llama-cli stays in interactive mode after answering, so its
 *   stdin must be closed (spawned with stdin ignored) or the process
 *   never exits — `runPrompt` does this.
 * - NOT PROVEN on Windows: the Windows zip URL is verified to exist
 *   (24.5 MB), but no Windows run has happened, and Windows is the
 *   extension's target platform. The matrix therefore lists the
 *   local model as "partly works offline" (proven on Linux, not yet
 *   on Windows), and `status().proven` stays false until a live run
 *   succeeds through the extension itself.
 *
 * Nothing in this module claims the model is running. `status()` and
 * the spoken status always say "not proven" until a run succeeds.
 */

import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { downloadFile } from './offlineVoice';

/** llama.cpp release whose prebuilt binaries we download. */
export const LLAMA_RELEASE = 'b13146';
export const LLAMA_VERSION = '1.1.1-dev (build 13146)';
/** Qwen2.5-Coder-0.5B-Instruct, Q4_K_M — the smallest usable code model. */
export const MODEL_REPO = 'Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF';
export const MODEL_FILE = 'qwen2.5-coder-0.5b-instruct-q4_k_m.gguf';
export const MODEL_URL =
  `https://huggingface.co/${MODEL_REPO}/resolve/main/${MODEL_FILE}`;
/** Model file size, verified by HEAD 2026-12-11: 491,400,064 bytes. */
export const MODEL_MB = 469;
/** Runtime binary size: ~23 MB Linux, ~25 MB Windows. */
export const RUNTIME_MB = 25;
/** One-time download for runtime + model, rounded up. */
export const LOCAL_MODEL_DOWNLOAD_MB = MODEL_MB + RUNTIME_MB;
/**
 * Minimum RAM to attempt inference: the model file (469 MB) plus
 * runtime overhead and a small context. 2 GB or more is comfortable;
 * below 1 GB, do not attempt it. The probe VM had ~430 MB free, which
 * is why inference is unproven there.
 */
export const LOCAL_MODEL_MIN_RAM_MB = 1024;

export interface LocalModelStatus {
  /** True when the llama.cpp binary is present in storage. */
  runtime: boolean;
  /** True when the model file is present in storage. */
  model: boolean;
  /** Set when this platform has no prebuilt llama.cpp binary at all. */
  unsupported?: string;
  /**
   * True only after a real prompt has run through the model on this
   * machine and returned text. Always false until then — the module
   * never claims the model works on the basis of files existing.
   */
  proven: boolean;
}

// ---------------------------------------------------------------------------
// Pure helpers — unit-tested, no process or vscode dependency.
// ---------------------------------------------------------------------------

/**
 * Where the prebuilt llama.cpp binary comes from for this platform.
 * Linux x64/arm64 and Windows x64 have upstream CPU builds; macOS
 * arm64 has a build too, but this extension is Windows-only work —
 * the macOS entry exists so the status message is honest, not so it
 * is supported here.
 */
export function llamaDownloadInfo(
  platform: NodeJS.Platform,
  arch: string,
): { runtimeUrl: string; runtimeFile: string; isZip: boolean } | { unsupported: string } {
  const base = `https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA_RELEASE}`;
  if (platform === 'linux' && arch === 'x64') {
    return {
      runtimeUrl: `${base}/llama-${LLAMA_RELEASE}-bin-ubuntu-x64.tar.gz`,
      runtimeFile: 'llama.tar.gz',
      isZip: false,
    };
  }
  if (platform === 'linux' && arch === 'arm64') {
    return {
      runtimeUrl: `${base}/llama-${LLAMA_RELEASE}-bin-ubuntu-arm64.tar.gz`,
      runtimeFile: 'llama.tar.gz',
      isZip: false,
    };
  }
  if (platform === 'win32' && arch === 'x64') {
    return {
      runtimeUrl: `${base}/llama-${LLAMA_RELEASE}-bin-win-cpu-x64.zip`,
      runtimeFile: 'llama.zip',
      isZip: true,
    };
  }
  return {
    unsupported: `no prebuilt llama.cpp binary for ${platform}/${arch}`,
  };
}

/** The llama-cli binary name for this platform. */
export function llamaBinaryName(platform: NodeJS.Platform): string {
  return platform === 'win32' ? 'llama-cli.exe' : 'llama-cli';
}

/**
 * Build the llama-cli arguments for one short offline prompt. Context
 * is deliberately tiny (512 tokens) and output capped (64 tokens):
 * this is a 0.5B model on a laptop CPU, not a chat session. The
 * caller feeds grounded context in the prompt; the model on its own
 * would guess.
 */
export function buildLocalModelArgs(
  modelPath: string,
  prompt: string,
  maxTokens = 64,
): string[] {
  const tokens = Number.isFinite(maxTokens)
    ? Math.min(512, Math.max(1, Math.round(maxTokens)))
    : 64;
  return [
    '-m', modelPath,
    '-c', '512',
    '-n', String(tokens),
    '-p', prompt,
    '--no-display-prompt',
    '-t', '2',
  ];
}

/**
 * Pull just the generated completion out of llama-cli's stdout. The
 * raw output is noisy: a loading spinner, a banner with the build and
 * available commands, the echoed prompt, then the completion, then a
 * "[ Prompt: ... | Generation: ... ]" stats line and the interactive
 * ">" prompt. The completion is the text after the last echo of the
 * prompt, cut at the stats line. Returns undefined when there is no
 * completion to extract.
 */
export function extractLocalModelCompletion(
  stdout: string,
  prompt: string,
): string | undefined {
  // Strip control characters (the spinner's backspaces) first.
  const cleaned = stdout.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ');
  const statsAt = cleaned.lastIndexOf('[ Prompt:');
  const body = statsAt >= 0 ? cleaned.slice(0, statsAt) : cleaned;
  const promptAt = prompt ? body.lastIndexOf(prompt) : -1;
  const after = promptAt >= 0 ? body.slice(promptAt + prompt.length) : body;
  const text = after
    .replace(/>\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text || undefined;
}

/** Plain-language note on what the local model needs. Spoken and written. */
export function localModelRequirementsText(): string {
  return (
    `The local small model needs a one-time download of about ` +
    `${LOCAL_MODEL_DOWNLOAD_MB} MB (a ${RUNTIME_MB} MB llama.cpp runtime ` +
    `plus the ${MODEL_MB} MB Qwen2.5-Coder half-billion model) and at ` +
    `least ${LOCAL_MODEL_MIN_RAM_MB / 1024} GB of free RAM to run. ` +
    `A prompt has run through it on Linux, but it has not run on ` +
    `Windows yet, so it is not proven on the platform this extension targets.`
  );
}

/** Spoken status for the local model: files present, proof status. */
export function formatLocalModelStatus(status: LocalModelStatus): string {
  if (status.unsupported) {
    return `The local small model is unavailable here (${status.unsupported}).`;
  }
  if (!status.runtime && !status.model) {
    return (
      `The local small model is not downloaded. ` +
      localModelRequirementsText()
    );
  }
  const files =
    `Runtime ${status.runtime ? 'downloaded' : 'missing'}, ` +
    `model ${status.model ? 'downloaded' : 'missing'}.`;
  const proof = status.proven
    ? 'A prompt has run through it on this machine.'
    : 'It has not run a prompt on this machine yet, so it is not proven to work.';
  return `Local small model: ${files} ${proof}`;
}

// ---------------------------------------------------------------------------
// LocalModel — the download-and-run scaffold used by extension.ts.
// ---------------------------------------------------------------------------

export interface LocalModelOptions {
  /** Extension global storage dir; files live under <dir>/local-model. */
  storageDir: string;
  /** Optional log sink (the extension output channel). */
  onLog?: (message: string) => void;
  /** Test override: point at a fake model dir. */
  modelDirOverride?: string;
}

export class LocalModel {
  private readonly modelDir: string;
  /** Set only by a successful runPrompt on this machine (see status). */
  private provenRun = false;

  constructor(private readonly opts: LocalModelOptions) {
    this.modelDir = opts.modelDirOverride ?? path.join(opts.storageDir, 'local-model');
  }

  private log(message: string): void {
    this.opts.onLog?.(`[local-model] ${message}`);
  }

  get runtimePath(): string {
    return path.join(this.modelDir, llamaBinaryName(process.platform));
  }

  get modelPath(): string {
    return path.join(this.modelDir, MODEL_FILE);
  }

  status(): LocalModelStatus {
    const info = llamaDownloadInfo(process.platform, process.arch);
    if ('unsupported' in info) {
      return { runtime: false, model: false, unsupported: info.unsupported, proven: false };
    }
    return {
      runtime: fs.existsSync(this.runtimePath),
      model: fs.existsSync(this.modelPath),
      // Proven is never inferred from files existing: only a
      // successful runPrompt on this machine sets it.
      proven: this.provenRun,
    };
  }

  /**
   * Download the runtime + model into storage (once), with progress
   * callbacks. Returns true when both are present afterwards. Never
   * throws — returns false and logs on any failure. Does NOT run the
   * model: downloading is not proof it works.
   */
  async ensure(
    onProgress?: (label: string, downloaded: number, total: number | undefined) => void,
  ): Promise<boolean> {
    const info = llamaDownloadInfo(process.platform, process.arch);
    if ('unsupported' in info) {
      this.log(`local model unsupported: ${info.unsupported}`);
      return false;
    }
    try {
      fs.mkdirSync(this.modelDir, { recursive: true });
      const status = this.status();
      if (!status.runtime) {
        const archive = path.join(this.modelDir, info.runtimeFile);
        this.log(`downloading llama.cpp runtime (~${RUNTIME_MB} MB) from ${info.runtimeUrl}`);
        await downloadFile(info.runtimeUrl, archive, (d, t) => onProgress?.('llama.cpp runtime', d, t));
        await this.extractArchive(archive, info.isZip);
        fs.unlinkSync(archive);
      }
      if (!fs.existsSync(this.modelPath)) {
        this.log(`downloading model (~${MODEL_MB} MB) from ${MODEL_URL}`);
        await downloadFile(MODEL_URL, this.modelPath, (d, t) =>
          onProgress?.('Qwen2.5-Coder 0.5B model', d, t),
        );
      }
      const done = this.status();
      return done.runtime && done.model;
    } catch (err) {
      this.log(`local model setup failed: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  /**
   * Run one short prompt through the local model and return its text,
   * or undefined when the model is not downloaded, the run fails, or
   * it times out. A successful return is the only thing that proves
   * the model runs on this machine — callers must not claim otherwise.
   */
  async runPrompt(prompt: string, timeoutMs = 120000): Promise<string | undefined> {
    const status = this.status();
    if (!status.runtime || !status.model) {
      return undefined;
    }
    if (!prompt.trim()) {
      return undefined;
    }
    const args = buildLocalModelArgs(this.modelPath, prompt);
    try {
      const stdout = await this.runAndCapture(this.runtimePath, args, timeoutMs);
      const completion = extractLocalModelCompletion(stdout, prompt);
      if (completion) {
        this.provenRun = true;
      }
      return completion;
    } catch (err) {
      this.log(`local model run failed: ${err instanceof Error ? err.message : String(err)}`);
      return undefined;
    }
  }

  private async extractArchive(archivePath: string, isZip: boolean): Promise<void> {
    if (isZip) {
      await this.runAndWait('powershell', [
        '-NoProfile', '-NonInteractive', '-Command',
        `Expand-Archive -LiteralPath '${archivePath.replace(/'/g, "''")}' ` +
          `-DestinationPath '${this.modelDir.replace(/'/g, "''")}' -Force`,
      ], 120000);
    } else {
      await this.runAndWait('tar', ['xzf', archivePath, '-C', this.modelDir], 120000);
    }
    // The upstream tarballs/zip wrap the binaries in a subfolder;
    // hoist llama-cli AND its shared libraries up to modelDir (the
    // Windows exe will not start without its ggml/llama DLLs beside
    // it) and drop the rest.
    const binary = llamaBinaryName(process.platform);
    const needed = (name: string): boolean =>
      name === binary ||
      name.endsWith('.dll') ||
      name.startsWith('libllama') ||
      name.startsWith('libggml') ||
      name.startsWith('libmtmd');
    for (const entry of fs.readdirSync(this.modelDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) {
        continue;
      }
      const sub = path.join(this.modelDir, entry.name);
      for (const file of fs.readdirSync(sub)) {
        if (!needed(file)) {
          continue;
        }
        const dst = path.join(this.modelDir, file);
        if (!fs.existsSync(dst)) {
          fs.renameSync(path.join(sub, file), dst);
        }
      }
      fs.rmSync(sub, { recursive: true, force: true });
    }
  }

  private runAndWait(command: string, args: string[], timeoutMs: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const child = spawn(command, args, { timeout: timeoutMs, windowsHide: true });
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

  private runAndCapture(command: string, args: string[], timeoutMs: number): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      // stdin ignored (closed): llama-cli stays in interactive mode
      // after answering unless its stdin hits EOF, so without this
      // the process never exits and the call only ends by timeout.
      const child = spawn(command, args, { timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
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
