/**
  * Voice-clone sample validation — pure TypeScript, no VS Code dependency.
  *
  * Gradium's voiceCreate needs a short, clean recording of the speaker
  * (about 10 seconds is ideal). This module checks a picked file before
  * anything is uploaded, so the user gets a clear spoken error instead of
  * a failed API call. Unit-tested in src/test/voiceSample.test.ts.
  */

import * as path from 'node:path';

/** File extensions the Gradium voice API accepts for a clone sample. */
export const SUPPORTED_SAMPLE_EXTENSIONS = ['.wav', '.mp3'] as const;

/** Largest sample accepted (25 MiB — a 10 s wav is ~1 MiB, so this is roomy). */
export const MAX_SAMPLE_BYTES = 25 * 1024 * 1024;

/** Smallest sample worth sending (a few hundred ms of audio). */
export const MIN_SAMPLE_BYTES = 1024;

/**
  * Validate a picked voice sample. Returns an error message to speak to the
  * user, or undefined when the file is fine.
  */
export function validateVoiceSample(
  fileName: string,
  sizeBytes: number,
): string | undefined {
  const ext = path.extname(fileName).toLowerCase();
  if (!SUPPORTED_SAMPLE_EXTENSIONS.includes(ext as (typeof SUPPORTED_SAMPLE_EXTENSIONS)[number])) {
    return (
      `That file is ${ext || 'an unknown type'}. ` +
      'Pick a .wav or .mp3 recording of your voice, about 10 seconds long.'
    );
  }
  if (sizeBytes < MIN_SAMPLE_BYTES) {
    return 'That recording is too short to clone a voice from. Record about 10 seconds of clear speech and try again.';
  }
  if (sizeBytes > MAX_SAMPLE_BYTES) {
    return 'That recording is too large. Trim it to about 10 seconds and try again.';
  }
  return undefined;
}

/** Infer the Gradium input format from the sample filename. */
export function sampleInputFormat(fileName: string): string | undefined {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.wav') {
    return 'wav';
  }
  if (ext === '.mp3') {
    return 'mp3';
  }
  return undefined;
}

/** Build the options passed to Gradium voiceCreate for a sample file. */
export function buildVoiceCreateOptions(
  fileName: string,
  language?: string,
): { language?: string; name: string; filename: string; inputFormat?: string } {
  return {
    language: language && language !== 'auto' ? language : undefined,
    name: 'My voice',
    filename: path.basename(fileName),
    inputFormat: sampleInputFormat(fileName),
  };
}
