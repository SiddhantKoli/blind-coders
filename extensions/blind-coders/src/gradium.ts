/**
 * Gradium wrapper for Blind Coders.
 *
 * Single place that knows how to talk to Gradium. Everything else in the
 * extension calls this module — never the SDK directly.
 *
 * API key rules (non-negotiable):
 * - The key comes from the `blindCoders.apiKey` setting or the
 *   `GRADIUM_API_KEY` environment variable. Never from a file in the repo.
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
import { GradiumClient } from '@gradium/sdk';
import type { S2SSetup, VadPrediction } from '@gradium/sdk';

export class NoApiKeyError extends Error {
  constructor() {
    super(
      'No Gradium API key set. Set the blindCoders.apiKey setting or the ' +
        'GRADIUM_API_KEY environment variable, then reload the window.',
    );
    this.name = 'NoApiKeyError';
  }
}

export interface VoiceSettings {
  apiKey: string;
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
    apiKey: (cfg.get<string>('apiKey') ?? '').trim(),
    targetLanguage: (cfg.get<string>('targetLanguage') ?? 'en').trim() || 'en',
    voiceId: (cfg.get<string>('voiceId') ?? '').trim(),
  };
}

/** Resolve the API key: setting wins, env var is the fallback. */
export function resolveApiKey(settings: VoiceSettings): string | undefined {
  if (settings.apiKey) {
    return settings.apiKey;
  }
  const envKey = process.env.GRADIUM_API_KEY?.trim();
  return envKey ? envKey : undefined;
}

export class GradiumVoice {
  private client: GradiumClient | undefined;

  /** True when a key is available from settings or env. */
  hasKey(): boolean {
    return resolveApiKey(readVoiceSettings()) !== undefined;
  }

  /** Lazily build the client; throws NoApiKeyError (caught by callers). */
  private getClient(): GradiumClient {
    if (this.client) {
      return this.client;
    }
    const apiKey = resolveApiKey(readVoiceSettings());
    if (!apiKey) {
      throw new NoApiKeyError();
    }
    this.client = new GradiumClient({ apiKey });
    return this.client;
  }

  /**
   * Speak text aloud (Gradium TTS realtime). `onAudio` receives 48 kHz PCM
   * chunks as they arrive; the caller owns playback.
   */
  async speak(text: string, onAudio: (chunk: Uint8Array) => void): Promise<void> {
    const { voiceId } = readVoiceSettings();
    const tts = this.getClient().ttsRealtime({
      voice_id: voiceId || undefined,
    });
    await tts.connect();
    try {
      await tts.sendText(text);
      await tts.sendEos();
      for await (const msg of tts) {
        if (msg.type === 'audio') {
          onAudio(msg.audio);
        } else if (msg.type === 'end_of_stream') {
          break;
        } else if (msg.type === 'error') {
          throw new Error(`Gradium TTS error: ${msg.message}`);
        }
      }
    } finally {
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
    const { targetLanguage } = readVoiceSettings();
    const stt = this.getClient().sttRealtime({
      json_config: { language: targetLanguage },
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
          }
        }
      } catch (err) {
        // Socket closed / network error: surface once, don't crash.
        void vscode.window.showWarningMessage(
          `Blind Coders: listening stopped (${err instanceof Error ? err.message : String(err)})`,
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
   */
  async startSpeechToSpeech(
    onAudio: (chunk: Uint8Array) => void,
    onText: (text: string) => void,
  ): Promise<S2sSession> {
    const { targetLanguage, voiceId } = readVoiceSettings();
    const setup: S2SSetup = {
      model_name: 's2s-translate',
      stt_model_name: 'stt-translate',
      tts_model_name: 'default',
      input_format: 'pcm',
      output_format: 'pcm',
      voice_id: voiceId || undefined,
      json_config: { target_language: targetLanguage },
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
          }
        }
      } catch (err) {
        void vscode.window.showWarningMessage(
          `Blind Coders: speech-to-speech stopped (${err instanceof Error ? err.message : String(err)})`,
        );
      }
    })();
    return {
      sendAudio: (chunk: Uint8Array) => s2s.sendAudio(chunk),
      stop: () => s2s.close(),
    };
  }
}
