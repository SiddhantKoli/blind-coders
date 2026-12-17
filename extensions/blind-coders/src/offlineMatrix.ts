/**
 * The offline capability matrix — pure TypeScript, no VS Code
 * dependency, no network.
 *
 * One table that says, for every thing Blind Coders does, whether it
 * works with no internet, what it needs instead, and what it cannot
 * do. The same table is spoken by the "what works offline" voice
 * command, rendered as Markdown in docs/PLAN.md and the extension
 * README, and used by the local-model scaffold to say what is proven
 * and what is not.
 *
 * Honesty rules for this table:
 * - "offline" means it runs on the machine with no network at all.
 * - "needs Gradium" means it needs the Gradium cloud (STT/TTS/S2S)
 *   and therefore a network connection and an API key.
 * - "needs AI" means it needs a network connection and a Gemini
 *   (free) or Muse API key.
 * - "unproven" means the code exists as a scaffold but nobody has
 *   run it on a real machine yet — it is not claimed to work.
 */

export type OfflineState = 'offline' | 'partial' | 'online' | 'unproven';

export interface CapabilityRow {
  /** What the user can ask for, in plain words. */
  capability: string;
  /** Whether it works with no internet. */
  state: OfflineState;
  /** What it needs instead of (or in addition to) the network. */
  needs: string;
  /** One plain-language note, spoken and written. */
  note: string;
}

export const OFFLINE_MATRIX: CapabilityRow[] = [
  {
    capability: 'Voice commands (open, go to, save, run, git, debug)',
    state: 'offline',
    needs: 'Offline STT download (~85 MB, once)',
    note: 'Commands are parsed and run on the machine. Needs the one-time whisper download; without it, no commands are heard offline.',
  },
  {
    capability: 'Readback (read code, errors, terminal aloud)',
    state: 'offline',
    needs: 'OS text-to-speech (SAPI on Windows)',
    note: 'Windows reads aloud with its built-in SAPI voices. No download and no key needed.',
  },
  {
    capability: 'Explain this function / explain this error',
    state: 'offline',
    needs: 'Nothing',
    note: 'Deterministic explanations grounded in the workspace: comments, README, the built-in error guide, and where the symbol lives.',
  },
  {
    capability: 'File outline, where am I, spell word, where is this used, go to symbol',
    state: 'offline',
    needs: 'Nothing',
    note: 'Uses the language server already in the editor. No network involved.',
  },
  {
    capability: 'Dictate code',
    state: 'partial',
    needs: 'Offline STT download (~85 MB, once)',
    note: 'Short dictation works offline, but the tiny model mishears long or unusual words. Free-form dictation is more reliable through Gradium.',
  },
  {
    capability: 'Hindi voice commands',
    state: 'partial',
    needs: 'Offline STT base model (~142 MB, once)',
    note: 'The tiny model barely understands Romanised Hindi; the base model is better but still not reliable. Full Hindi speech-to-speech needs Gradium.',
  },
  {
    capability: 'Translation (speak Hindi, hear English)',
    state: 'online',
    needs: 'Gradium S2S',
    note: 'Live speech-to-speech translation has no offline equivalent. It needs Gradium and a network connection.',
  },
  {
    capability: 'Voice clone (speak in your own voice)',
    state: 'online',
    needs: 'Gradium',
    note: 'Creating the clone and speaking with it both run on Gradium. Offline readback uses the OS voice instead.',
  },
  {
    capability: 'AI explanations and code review (Gemini or Muse)',
    state: 'online',
    needs: 'Gemini (free) or Muse API key + network',
    note: 'Anything that says "ask Muse" or "review this" calls the selected AI provider. Without a key it falls back to the offline explainer.',
  },
  {
    capability: 'Local small language model',
    state: 'partial',
    needs: 'Runtime + model download (~490 MB, once)',
    note: 'Proven on Linux in December 2026: the runtime runs and a prompt returned a correct answer. Not yet run on Windows, which is the platform this extension targets.',
  },
];

/** Human words for a matrix state, for speech. */
export function stateWords(state: OfflineState): string {
  switch (state) {
    case 'offline':
      return 'works offline';
    case 'partial':
      return 'partly works offline';
    case 'online':
      return 'needs the internet';
    case 'unproven':
      return 'not proven yet';
  }
}

/**
 * Render the matrix as one speakable summary: how many capabilities
 * work offline, then one line per capability. Kept short — a blind
 * user asks this to get oriented, not to hear a manual.
 */
export function formatOfflineMatrix(rows: CapabilityRow[] = OFFLINE_MATRIX): string {
  if (rows.length === 0) {
    return 'No capabilities listed.';
  }
  const offline = rows.filter((r) => r.state === 'offline').length;
  const partial = rows.filter((r) => r.state === 'partial').length;
  const online = rows.filter((r) => r.state === 'online').length;
  const unproven = rows.filter((r) => r.state === 'unproven').length;
  const summary = [
    `${offline} of ${rows.length} work fully`,
    `${partial} partly`,
    `${online} need the internet`,
  ];
  if (unproven > 0) {
    summary.push(`${unproven} ${unproven === 1 ? 'is' : 'are'} not proven yet`);
  }
  const lines = rows.map(
    (r) => `${r.capability}: ${stateWords(r.state)}. ${r.note}`,
  );
  return `Offline, ${summary.join(', ')}. ` + lines.join(' ');
}

/** Render the matrix as a Markdown table for PLAN.md and the README. */
export function offlineMatrixMarkdown(rows: CapabilityRow[] = OFFLINE_MATRIX): string {
  const header =
    '| Capability | Works offline? | Needs | Note |\n' +
    '|---|---|---|---|\n';
  const body = rows
    .map(
      (r) =>
        `| ${r.capability} | ${stateWords(r.state)} | ${r.needs} | ${r.note} |`,
    )
    .join('\n');
  return header + body;
}

/**
 * One-line live status for the offline voice path, to prepend to the
 * spoken matrix. `tts` / `stt` come from the OfflineVoice instance in
 * extension.ts; when the extension cannot provide them (tests, or no
 * offline voice at all) the caller passes undefined and the matrix
 * speaks on its own.
 */
export function formatOfflineVoiceStatus(status?: {
  ttsAvailable: boolean;
  ttsDetail: string;
  sttBinary: boolean;
  sttModel: boolean;
  sttUnsupported?: string;
}): string {
  if (!status) {
    return '';
  }
  const tts = status.ttsAvailable
    ? `Readback is available (${status.ttsDetail}).`
    : `Readback is unavailable (${status.ttsDetail}).`;
  const stt = status.sttUnsupported
    ? `Offline commands are unavailable here (${status.sttUnsupported}).`
    : status.sttBinary && status.sttModel
      ? 'Offline commands are downloaded and ready.'
      : 'Offline commands are not downloaded yet.';
  return `${tts} ${stt}`;
}
