/**
  * Earcons — short audio cues for editor events (Phase 3, access stream).
  *
  * Pure TypeScript, no VS Code dependency: each cue is a small pattern of
  * sine tones synthesized locally as 48 kHz 16-bit mono PCM, the same format
  * the Gradium playback path already plays (see audio.ts). Nothing here
  * needs a network call, a key, or a sound file — the tones are generated
  * from the pattern table below.
  *
  * Patterns are deliberately distinct in pitch and rhythm so they can be
  * told apart without looking:
  * - buildPassed: two ascending notes (C5 -> G5), a little "done" chime.
  * - testFailed: two descending notes (E4 -> A3), a low "something broke".
  * - errorFound: two short identical beeps with a gap, an "attention" blip.
  * - commandAccepted: one short high blip — the command was understood.
  * - listeningStarted: one medium blip — the mic is now live.
  */

export type EarconKind =
  | 'buildPassed'
  | 'testFailed'
  | 'errorFound'
  | 'commandAccepted'
  | 'listeningStarted';

/** Same sample rate as the Gradium playback path (audio.ts). */
export const EARCON_SAMPLE_RATE = 48000;

/** One tone in a pattern: a frequency for a duration (0 Hz = silence). */
export interface EarconNote {
  freqHz: number;
  durationMs: number;
}

/**
  * The pattern table. Keep entries short (well under a second total):
  * a cue must inform, not interrupt.
  */
export const EARCON_PATTERNS: Record<EarconKind, EarconNote[]> = {
  buildPassed: [
    { freqHz: 523.25, durationMs: 140 },
    { freqHz: 783.99, durationMs: 220 },
  ],
  testFailed: [
    { freqHz: 329.63, durationMs: 200 },
    { freqHz: 220.0, durationMs: 320 },
  ],
  errorFound: [
    { freqHz: 440.0, durationMs: 90 },
    { freqHz: 0, durationMs: 70 },
    { freqHz: 440.0, durationMs: 90 },
  ],
  commandAccepted: [{ freqHz: 880.0, durationMs: 70 }],
  listeningStarted: [{ freqHz: 659.25, durationMs: 110 }],
};

/** Total length of a cue's pattern, in milliseconds. */
export function earconDurationMs(kind: EarconKind): number {
  return EARCON_PATTERNS[kind].reduce((sum, note) => sum + note.durationMs, 0);
}

/**
  * Synthesize one cue as 48 kHz 16-bit mono PCM (little-endian).
  * Each note is a sine at 50% amplitude with a 5 ms attack and 10 ms
  * release ramp, so tones start and stop cleanly instead of clicking.
  */
const earconCache = new Map<EarconKind, Uint8Array>();

export function earconPcm(kind: EarconKind): Uint8Array {
  // Cues are a fixed set of patterns, synthesized with a sine per
  // sample; the command-accepted blip plays on every understood
  // command. Synthesize each kind once and hand out copies, so a
  // caller mutating its buffer cannot corrupt the cached cue.
  const cached = earconCache.get(kind);
  if (cached) {
    return cached.slice();
  }
  const notes = EARCON_PATTERNS[kind];
  // Size from the per-note sample counts actually written, so a
  // fractional duration can never overflow the buffer by rounding.
  const noteSamplesList = notes.map((note) =>
    Math.max(0, Math.round((note.durationMs / 1000) * EARCON_SAMPLE_RATE)),
  );
  const totalSamples = noteSamplesList.reduce((sum, n) => sum + n, 0);
  const pcm = new Uint8Array(totalSamples * 2);
  const view = new DataView(pcm.buffer);
  const attackSamples = Math.round(0.005 * EARCON_SAMPLE_RATE);
  const releaseSamples = Math.round(0.01 * EARCON_SAMPLE_RATE);
  let offset = 0;
  notes.forEach((note, noteIndex) => {
    const noteSamples = noteSamplesList[noteIndex];
    for (let i = 0; i < noteSamples; i++) {
      const t = i / EARCON_SAMPLE_RATE;
      let envelope = 1;
      if (i < attackSamples) {
        envelope = i / attackSamples;
      } else if (i >= noteSamples - releaseSamples) {
        envelope = Math.max(0, (noteSamples - i) / releaseSamples);
      }
      const value =
        note.freqHz === 0
          ? 0
          : Math.sin(2 * Math.PI * note.freqHz * t) * 0.5 * envelope;
      view.setInt16(offset * 2, Math.round(value * 32767), true);
      offset++;
    }
  });
  earconCache.set(kind, pcm);
  return pcm.slice();
}
