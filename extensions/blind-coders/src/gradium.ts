/**
  * Gradium wrapper for Blind Coders.
  *
  * Single place that knows how to talk to Gradium. Everything else in the
  * extension calls this module — never the SDK directly.
  *
  * API key rules (non-negotiable):
  * - The key lives in VS Code SecretStorage (set via "Blind Coders:
  *   Set Gradium API Key"), with the `GRADIUM_API_KEY` environment
  *   variable as a fallback. Never from a file in the repo, and never
  *   from a plain setting: the old `blindCoders.apiKey` setting is
  *   migrated into SecretStorage once on activation and then cleared
  *   (see gradiumKey.ts).
  * - The key is NEVER logged, never written to disk, never sent anywhere
  *   except to Gradium over its own SDK.
  * - With no key set, every method fails gracefully with a human-readable
  *   message. Nothing throws an unhandled error, nothing crashes.
  *
  * SDK surface used (verified against @gradium/sdk 0.2.0):
  * - new GradiumClient({ apiKey })
  * - client.ttsRealtime({ voice_id }).connect() -> sendText / sendEos,
  *   async-iterates { type: 'audio', audio: Uint8Array } (48 kHz PCM)
  * - client.sttRealtime({ json_config: { language } }).connect() ->
  *   sendAudio(chunk), sendFlush(), async-iterates text / end_text
  * - client.s2sRealtime({ model_name, stt_model_name, tts_model_name,
  *   input_format: 'pcm', output_format: 'pcm', voice_id,
  *   json_config: { target_language } }).connect() -> sendAudio(chunk),
  *   async-iterates audio + text. Input PCM is 24 kHz 16-bit mono,
  *   80 ms chunks (1920 samples); output PCM is 48 kHz.
  */

import * as vscode from 'vscode';
// The SDK loads on first voice use, not at activation: a keyless
// offline session should not pay for it (see lazyModule.ts).
type GradiumClient = import('@gradium/sdk').GradiumClient;
import type { S2SSetup, VadPrediction } from '@gradium/sdk';
import { redactErrorMessage, redactSecrets } from './redact';
import {
  GRADIUM_API_KEY_SECRET,
  LEGACY_GRADIUM_API_KEY_SETTING,
  migrateLegacyGradiumKey,
  pickGradiumKey,
} from './gradiumKey';
import type {
  GradiumKeyMigration,
  GradiumSecretStoreLike,
} from './gradiumKey';

export class NoApiKeyError extends Error {
  constructor() {
    super(
      'No Gradium API key set. Run "Blind Coders: Set Gradium API Key" ' +
        'or set the GRADIUM_API_KEY environment variable.',
    );
    this.name = 'NoApiKeyError';
  }
}

export interface VoiceSettings {
  /** Language the user speaks (STT input). "auto" lets the server detect it. */
  sourceLanguage: string;
  targetLanguage: string;
  voiceId: string;
}

/** Handle for a live STT session (returned by startListening). */
export interface SttSession {
  sendAudio(chunk: Uint8Array): Promise<void>;
  flush(): Promise<void>;
  stop(): void;
}

/** Handle for a live S2S session (returned by startSpeechToSpeech). */
export interface S2sSession {
  sendAudio(chunk: Uint8Array): Promise<void>;
  stop(): void;
}

export function readVoiceSettings(): VoiceSettings {
  const cfg = vscode.workspace.getConfiguration('blindCoders');
  return {
    sourceLanguage: (cfg.get<string>('sourceLanguage') ?? 'auto').trim().toLowerCase() || 'auto',
    targetLanguage: (cfg.get<string>('targetLanguage') ?? 'en').trim().toLowerCase() || 'en',
    voiceId: (cfg.get<string>('voiceId') ?? '').trim(),
  };
}


export class GradiumVoice {
  private client: GradiumClient | undefined;
  /** The key the cached client was built with (never logged). */
  private clientKey: string | undefined;
  /**
   * The SecretStorage key, cached in memory after initialize() /
   * refreshKey() so hasKey() and getClient() stay synchronous.
   * Never logged, never returned to callers.
   */
  private storedKey: string | undefined;
  /** Memoized initialize(): migration runs once per activation. */
  private initPromise: Promise<GradiumKeyMigration> | undefined;

  constructor(private readonly secrets?: GradiumSecretStoreLike) {}

  /**
   * Migrate the legacy plain setting into SecretStorage (once), then
   * cache the stored key. Safe to call repeatedly: later calls return
   * the same promise. Every voice entry point awaits this first, so
   * a key that only exists in the old setting works from the first
   * command after the upgrade. The result carries a status only —
   * safe to log.
   */
  initialize(): Promise<GradiumKeyMigration> {
    this.initPromise ??= this.migrateAndLoad();
    return this.initPromise;
  }

  /**
   * Re-run the legacy migration and reload the cached key. Called
   * when the deprecated setting changes (a plain copy pasted back
   * into settings.json must not survive) — not memoized, but a no-op
   * once no legacy value exists.
   */
  async remigrateLegacyKey(): Promise<GradiumKeyMigration> {
    const migration = await this.migrateAndLoad();
    this.initPromise = Promise.resolve(migration);
    return migration;
  }

  private async migrateAndLoad(): Promise<GradiumKeyMigration> {
    const cfg = vscode.workspace.getConfiguration('blindCoders');
    // Global (user) value only: the setting is application-scoped, so
    // a workspace value is ignored by VS Code — inspect() makes that
    // explicit here too, a workspace can never inject a key.
    const legacyValue = cfg.inspect<string>(
      LEGACY_GRADIUM_API_KEY_SETTING,
    )?.globalValue;
    const migration = await migrateLegacyGradiumKey({
      secrets: this.secrets,
      readLegacySetting: () => legacyValue,
      clearLegacySetting: async () => {
        await cfg.update(
          LEGACY_GRADIUM_API_KEY_SETTING,
          undefined,
          vscode.ConfigurationTarget.Global,
        );
      },
    });
    if (migration.hasStoredKey) {
      await this.refreshKey();
    } else if (legacyValue?.trim()) {
      // SecretStorage refused or is unavailable: keep voice working
      // this session from the legacy value, in memory only. The
      // plain setting stays put so the next activation retries the
      // migration; extension.ts warns the user from the status.
      this.storedKey = legacyValue.trim();
    } else {
      this.storedKey = undefined;
    }
    return migration;
  }

  /**
   * Reload the cached key from SecretStorage (after the Set/Clear
   * commands, or a secrets change from another window). A cleared
   * key drops the cached client too, so it cannot keep speaking.
   */
  async refreshKey(): Promise<void> {
    let stored: string | undefined;
    try {
      stored =
        (await this.secrets?.get(GRADIUM_API_KEY_SECRET))?.trim() ||
        undefined;
    } catch {
      stored = undefined;
    }
    this.storedKey = stored;
    if (pickGradiumKey(stored) !== this.clientKey) {
      this.client = undefined;
      this.clientKey = undefined;
    }
  }

  /** True when a key is available from SecretStorage or env. */
  hasKey(): boolean {
    return pickGradiumKey(this.storedKey) !== undefined;
  }

  /**
   * Redact this voice's key material from text headed for a log or
   * notification, without ever handing the key itself out.
   */
  redact(text: string): string {
    return redactSecrets(text, [
      this.storedKey,
      this.clientKey,
      process.env.GRADIUM_API_KEY,
    ]);
  }

  /** Lazily build the client; throws NoApiKeyError (caught by callers). */
  private getClient(): GradiumClient {
    const apiKey = pickGradiumKey(this.storedKey);
    if (!apiKey) {
      // Key cleared from SecretStorage/env: drop the cached client too,
      // so a cleared key can never keep speaking.
      this.client = undefined;
      this.clientKey = undefined;
      throw new NoApiKeyError();
    }
    if (this.client && this.clientKey === apiKey) {
      return this.client;
    }
    // First use, or the key changed: rebuild so rotation takes
    // effect without a window reload.
    const { GradiumClient } =
      require('@gradium/sdk') as typeof import('@gradium/sdk');
    this.client = new GradiumClient({ apiKey });
    this.clientKey = apiKey;
    return this.client;
  }

  /** Wrap an SDK/server error so its message can be logged/shown safely. */
  private safeError(err: unknown): Error {
    return new Error(redactErrorMessage(err, [this.clientKey]));
  }

  /**
    * Speak text aloud (Gradium TTS realtime). `onAudio` receives 48 kHz PCM
    * chunks as they arrive; the caller owns playback. When `signal`
    * aborts (stop speaking / barge-in / error preemption, see
    * speechQueue.ts) the stream is closed immediately and no further
    * audio is delivered; the promise rejects with the abort reason so
    * the caller can tell cancellation from a TTS failure (a failure
    * falls back to offline speech, a cancellation must not).
    */
  async speak(
    text: string,
    onAudio: (chunk: Uint8Array) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    if (signal?.aborted) {
      throw signal.reason;
    }
    await this.initialize();
    if (signal?.aborted) {
      throw signal.reason;
    }
    const { voiceId } = readVoiceSettings();
    const tts = this.getClient().ttsRealtime({
      voice_id: voiceId || undefined,
    });
    // Hard cap: closing the stream ends a stalled iteration, so a
    // hung TTS cannot block every later spoken confirmation.
    let timedOut = false;
    const cap = setTimeout(() => {
      timedOut = true;
      tts.close();
    }, 30000);
    const onAbort = (): void => tts.close();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      await tts.connect();
      await tts.sendText(text);
      await tts.sendEos();
      for await (const msg of tts) {
        if (signal?.aborted) {
          break;
        }
        if (msg.type === 'audio') {
          onAudio(msg.audio);
        } else if (msg.type === 'end_of_stream') {
          break;
        } else if (msg.type === 'error') {
          throw new Error(
            `Gradium TTS error: ${redactSecrets(msg.message ?? 'unknown error', [this.clientKey])}`,
          );
        }
      }
      if (signal?.aborted) {
        throw signal.reason;
      }
      if (timedOut) {
        throw new Error('Gradium TTS timed out after 30 seconds');
      }
    } catch (err) {
      if (signal?.aborted) {
        throw signal.reason;
      }
      if (timedOut) {
        throw new Error('Gradium TTS timed out after 30 seconds');
      }
      throw err instanceof NoApiKeyError ? err : this.safeError(err);
    } finally {
      clearTimeout(cap);
      signal?.removeEventListener('abort', onAbort);
      tts.close();
    }
  }

  /**
    * Start a realtime speech-to-text session. Feed 24 kHz 16-bit mono PCM
    * (80 ms chunks) via `session.sendAudio`; `onText` gets transcript
    * segments as they arrive. `onVad` gets the server's voice-activity
    * predictions (one `step` message every 80 ms) so the UI can show when
    * the user is actually speaking.
    */
  async startListening(
    onText: (text: string, isFinal: boolean) => void,
    onVad?: (vad: VadPrediction[]) => void,
  ): Promise<SttSession> {
    // STT listens in the source language. "auto" omits the language so the
    // server detects it; previously this (wrongly) used the target language.
    await this.initialize();
    const { sourceLanguage } = readVoiceSettings();
    const stt = this.getClient().sttRealtime({
      json_config:
        sourceLanguage === 'auto' ? {} : { language: sourceLanguage },
    });
    await stt.connect();
    // Pump transcript events in the background; the caller stops the
    // session by calling the returned handle's stop().
    // Note: `end_text` carries no text itself — it finalizes the most
    // recent `text` segment, so we re-emit the last segment as final.
    let lastText = '';
    void (async () => {
      try {
        for await (const msg of stt) {
          if (msg.type === 'text') {
            lastText = msg.text;
            onText(msg.text, false);
          } else if (msg.type === 'step') {
            onVad?.(msg.vad);
          } else if (msg.type === 'end_text') {
            if (lastText) {
              onText(lastText, true);
              lastText = '';
            }
          } else if (msg.type === 'error') {
            throw new Error(msg.message ?? 'unknown error');
          }
        }
      } catch (err) {
        // Socket closed / network error: surface once, don't crash.
        void vscode.window.showWarningMessage(
          `Blind Coders: listening stopped (${redactErrorMessage(err, [this.clientKey])})`,
        );
      }
    })();
    return {
      sendAudio: (chunk: Uint8Array) => stt.sendAudio(chunk),
      flush: () => stt.sendFlush(),
      stop: () => stt.close(),
    };
  }

  /**
    * Start a realtime speech-to-speech session (Phase 2): speak in one
    * language, receive translated voice + transcript. `onAudio` gets 48 kHz
    * PCM output chunks; `onText` gets the translated transcript.
    * `targetLanguageOverride` (from "translate to <language>") wins over the
    * configured target language for this session only.
    */
  async startSpeechToSpeech(
    onAudio: (chunk: Uint8Array) => void,
    onText: (text: string) => void,
    targetLanguageOverride?: string,
  ): Promise<S2sSession> {
    await this.initialize();
    const { targetLanguage, voiceId } = readVoiceSettings();
    const effectiveTarget = (targetLanguageOverride ?? '').trim() || targetLanguage;
    const setup: S2SSetup = {
      model_name: 's2s-translate',
      stt_model_name: 'stt-translate',
      tts_model_name: 'default',
      input_format: 'pcm',
      output_format: 'pcm',
      voice_id: voiceId || undefined,
      json_config: { target_language: effectiveTarget },
    };
    const s2s = this.getClient().s2sRealtime(setup);
    await s2s.connect();
    void (async () => {
      try {
        for await (const msg of s2s) {
          if (msg.type === 'audio') {
            onAudio(msg.audio);
          } else if (msg.type === 'text') {
            onText(msg.text);
          } else if (msg.type === 'end_of_stream') {
            break;
          } else if (msg.type === 'error') {
            throw new Error(msg.message ?? 'unknown error');
          }
        }
      } catch (err) {
        void vscode.window.showWarningMessage(
          `Blind Coders: speech-to-speech stopped (${redactErrorMessage(err, [this.clientKey])})`,
        );
      }
    })();
    return {
      sendAudio: (chunk: Uint8Array) => s2s.sendAudio(chunk),
      stop: () => s2s.close(),
    };
  }

  /**
    * Create a custom voice from a short audio sample (voice clone setup).
    * Verified against @gradium/sdk 0.2.0: `client.voiceCreate(audio,
    * { language, name, filename, inputFormat })` returns a `Voice` with a
    * `uid`. Callers validate the sample first (see voiceSample.ts) and save
    * the returned uid into the `blindCoders.voiceId` setting.
    */
  async cloneVoice(
    audio: Uint8Array,
    options: { language?: string; name?: string; filename?: string; inputFormat?: string },
  ): Promise<{ uid: string; name?: string }> {
    await this.initialize();
    let voice;
    try {
      voice = await this.getClient().voiceCreate(audio, {
      language: options.language,
      name: options.name,
      filename: options.filename ?? 'voice.wav',
        inputFormat: options.inputFormat,
      });
    } catch (err) {
      throw err instanceof NoApiKeyError ? err : this.safeError(err);
    }
    return { uid: voice.uid, name: voice.name };
  }
}
