/**
 * Sonified code map — hear a file's structure before reading it.
 *
 * Pure TypeScript, no VS Code dependency, no network, no API key: the
 * mapping from code shape to sound is a fixed formula, so the same file
 * always sounds the same and the mapping is unit-testable with plain
 * node (see src/test/sonify.test.ts). The VS Code wiring that reads the
 * active editor and plays the tones lives in sonifyHandlers.ts; the
 * tones themselves go out through the existing audio path (audio.ts),
 * which already plays 48 kHz 16-bit mono PCM.
 *
 * The mapping:
 * - Indentation level -> pitch. Base 220 Hz (A3); one semitone per
 *   indent level, so freq(level) = 220 * 2^(level / 12). Deeper code
 *   sounds higher. Pitch caps at level 12 (440 Hz, one octave up) so
 *   very deep nesting stays comfortable; the spoken summary still
 *   reports the true deepest level.
 * - Function boundaries get a long tone (320 ms) at their level's
 *   pitch, so a new function is unmistakable.
 * - A line that opens a block (`{` without a matching `}`) gets a
 *   medium tone (220 ms); a line that closes a block gets the same
 *   length one octave lower, so scope opening and closing sound
 *   different.
 * - Ordinary code lines get a short tone (160 ms); blank lines are a
 *   short silence (60 ms), a pause between statements.
 *
 * Bracket counting is a plain-text heuristic (braces inside strings or
 * comments count too); it shapes the sound, never the spoken summary,
 * which comes from line counts and the function scan below.
 */

export const SONIFY_SAMPLE_RATE = 48000;
/** Pitch of indent level 0 (A3). One semitone per level above it. */
export const SONIFY_BASE_HZ = 220;
/** Deepest level that still raises the pitch (one octave above base). */
export const SONIFY_MAX_PITCH_LEVEL = 12;

export type SonifyNoteKind =
  | 'code'
  | 'function'
  | 'open'
  | 'close'
  | 'blank';

/** One tone in a sonified walkthrough: one per source line. */
export interface SonifyNote {
  /** 1-based line number. */
  line: number;
  /** Indentation level of the line (0 = top level). */
  indentLevel: number;
  freqHz: number;
  durationMs: number;
  kind: SonifyNoteKind;
}

/**
 * Deterministic pitch for an indent level: 220 Hz at level 0, one
 * semitone higher per level, capped at level 12 (440 Hz).
 */
export function indentToFreqHz(level: number): number {
  const safe = Number.isFinite(level) ? level : 0;
  const capped = Math.max(0, Math.min(SONIFY_MAX_PITCH_LEVEL, safe));
  return SONIFY_BASE_HZ * Math.pow(2, capped / 12);
}

/** Duration of one tone, in milliseconds, by kind. */
export function noteDurationMs(kind: SonifyNoteKind): number {
  switch (kind) {
    case 'function':
      return 320;
    case 'open':
    case 'close':
      return 220;
    case 'blank':
      return 60;
    case 'code':
      return 160;
  }
}

/**
 * Indentation level of one line. Tabs expand to `tabSize` spaces
 * (default 2, the editor default for JavaScript/TypeScript); the level
 * is the count of whole indent units. Blank lines are level 0.
 */
export function indentLevel(line: string, tabSize = 2): number {
  const size = Number.isFinite(tabSize) && tabSize > 0 ? tabSize : 2;
  const leading = line.match(/^[ \t]*/)?.[0] ?? '';
  let spaces = 0;
  for (const ch of leading) {
    spaces += ch === '\t' ? size : 1;
  }
  return Math.floor(spaces / size);
}

/** Count `{` minus `}` on one line (plain-text heuristic). */
export function braceDelta(line: string): number {
  let delta = 0;
  for (const ch of line) {
    if (ch === '{') {
      delta += 1;
    } else if (ch === '}') {
      delta -= 1;
    }
  }
  return delta;
}

/** A function / method / class boundary on one line, or undefined. */
export interface FunctionBoundary {
  name: string;
  kindLabel: 'function' | 'method' | 'class';
}

const FUNCTION_KEYWORDS =
  /^(if|for|while|switch|catch|return|else|do|try|with|class)\b/;

export function detectFunctionBoundary(line: string): FunctionBoundary | undefined {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*')) {
    return undefined;
  }
  let match = trimmed.match(
    /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)\s*\(/,
  );
  if (match) {
    return { name: match[1], kindLabel: 'function' };
  }
  match = trimmed.match(
    /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:function\s*\(|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/,
  );
  if (match) {
    return { name: match[1], kindLabel: 'function' };
  }
  match = trimmed.match(
    /^(?:export\s+)?(?:default\s+)?class\s+([A-Za-z_$][\w$]*)\b/,
  );
  if (match) {
    return { name: match[1], kindLabel: 'class' };
  }
  // Python: `def login(user):` / `async def fetch():`. Without this a
  // Python file sonified as zero functions — a wrong spoken summary.
  match = trimmed.match(/^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/);
  if (match) {
    return { name: match[1], kindLabel: 'function' };
  }
  // Go: `func Login(...)` and receiver methods `func (s *Svc) Login(...)`.
  match = trimmed.match(
    /^func\s+(\([^)]*\)\s*)?([A-Za-z_]\w*)\s*(?:\[[^\]]*\])?\s*\(/,
  );
  if (match) {
    return {
      name: match[2],
      kindLabel: match[1] ? 'method' : 'function',
    };
  }
  // Rust: `fn login(...)`, `pub async fn fetch(...)`.
  match = trimmed.match(
    /^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?fn\s+([A-Za-z_]\w*)\s*[<(]/,
  );
  if (match) {
    return { name: match[1], kindLabel: 'function' };
  }
  // Class-field / property arrows: `handleClick = (e) => {`,
  // `private save = async () => {`, `exports.login = () => {`.
  match = trimmed.match(
    /^(?:(?:public|private|protected|readonly|static)\s+)*([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:function\s*\(|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/,
  );
  if (match && !FUNCTION_KEYWORDS.test(match[1])) {
    return { name: match[1], kindLabel: 'method' };
  }
  match = trimmed.match(
    /^[\w$]+\.([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:function\s*\(|\([^)]*\)\s*=>)/,
  );
  if (match) {
    return { name: match[1], kindLabel: 'function' };
  }
  // Java / C# style: modifiers, a return type, then the name.
  // `public boolean login(String user) {`, `public async Task<int> Fetch() {`.
  match = trimmed.match(
    /^(?:(?:public|private|protected|static|final|async|override|virtual|abstract|sealed|internal|partial|synchronized)\s+)+[A-Za-z_$][\w$]*(?:<[^>]*>)?(?:\[\])?\s+([A-Za-z_$][\w$]*)\s*\([^;]*\)\s*(?:throws[^{]+)?\{\s*$/,
  );
  if (match && !FUNCTION_KEYWORDS.test(match[1])) {
    return { name: match[1], kindLabel: 'method' };
  }
  // Method definition: `name(...) {` — but never a control keyword.
  match = trimmed.match(
    /^(?:(?:public|private|protected|static|async|get|set)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\([^;]*\)\s*(?::\s*[^{]+)?\{\s*$/,
  );
  if (match && !FUNCTION_KEYWORDS.test(match[1])) {
    return { name: match[1], kindLabel: 'method' };
  }
  return undefined;
}

/** Turn one source line into its tone. */
export function sonifyLine(line: string, lineNumber: number, tabSize = 2): SonifyNote {
  if (line.trim() === '') {
    return { line: lineNumber, indentLevel: 0, freqHz: 0, durationMs: noteDurationMs('blank'), kind: 'blank' };
  }
  const level = indentLevel(line, tabSize);
  const boundary = detectFunctionBoundary(line);
  if (boundary) {
    return { line: lineNumber, indentLevel: level, freqHz: indentToFreqHz(level), durationMs: noteDurationMs('function'), kind: 'function' };
  }
  const delta = braceDelta(line);
  if (delta < 0) {
    // Closing a block: same length as opening, one octave lower.
    return { line: lineNumber, indentLevel: level, freqHz: indentToFreqHz(level) / 2, durationMs: noteDurationMs('close'), kind: 'close' };
  }
  if (delta > 0) {
    return { line: lineNumber, indentLevel: level, freqHz: indentToFreqHz(level), durationMs: noteDurationMs('open'), kind: 'open' };
  }
  return { line: lineNumber, indentLevel: level, freqHz: indentToFreqHz(level), durationMs: noteDurationMs('code'), kind: 'code' };
}

/** One function (or method) in a file, with its 1-based line. */
export interface FileFunction {
  name: string;
  kindLabel: 'function' | 'method' | 'class';
  line: number;
}

/** Structural facts about a file, for the spoken summary. */
export interface FileStructure {
  /** Total lines, including blanks. */
  totalLines: number;
  nonBlankLines: number;
  /** Functions + methods (classes are counted separately). */
  functionCount: number;
  classCount: number;
  /** Deepest indent level of any non-blank line. */
  deepestNesting: number;
  functions: FileFunction[];
}

/** Scan a file's lines into structural facts. Pure and deterministic. */
export function analyzeFile(lines: string[], tabSize = 2): FileStructure {
  let nonBlankLines = 0;
  let deepestNesting = 0;
  const functions: FileFunction[] = [];
  let classCount = 0;
  lines.forEach((line, i) => {
    if (line.trim() !== '') {
      nonBlankLines += 1;
      deepestNesting = Math.max(deepestNesting, indentLevel(line, tabSize));
    }
    const boundary = detectFunctionBoundary(line);
    if (boundary) {
      if (boundary.kindLabel === 'class') {
        classCount += 1;
      }
      functions.push({ name: boundary.name, kindLabel: boundary.kindLabel, line: i + 1 });
    }
  });
  return {
    totalLines: lines.length,
    nonBlankLines,
    functionCount: functions.filter((f) => f.kindLabel !== 'class').length,
    classCount,
    deepestNesting,
    functions,
  };
}

/** Turn a whole file into one tone per line. */
export function sonifyFile(lines: string[], tabSize = 2): SonifyNote[] {
  return lines.map((line, i) => sonifyLine(line, i + 1, tabSize));
}

/** Total length of a walkthrough, in milliseconds. */
export function sonifyDurationMs(notes: SonifyNote[]): number {
  return notes.reduce((sum, note) => sum + note.durationMs, 0);
}

function plural(n: number, word: string): string {
  return n === 1 ? `1 ${word}` : `${n} ${word}s`;
}

/**
 * The spoken structural summary, e.g.
 * "auth.js has 2 functions, deepest nesting 2 levels, 50 lines."
 * Classes, when present, are mentioned after the line count.
 */
export function formatStructureSummary(fileName: string, structure: FileStructure): string {
  const base =
    `${fileName} has ${plural(structure.functionCount, 'function')}, ` +
    `deepest nesting ${plural(structure.deepestNesting, 'level')}, ` +
    `${plural(structure.totalLines, 'line')}`;
  if (structure.classCount > 0) {
    return `${base}, including ${plural(structure.classCount, 'class')}.`;
  }
  return `${base}.`;
}

/**
 * Synthesize a walkthrough as 48 kHz 16-bit mono PCM (little-endian),
 * the format the audio path already plays. Same envelope as the
 * earcons (5 ms attack, 10 ms release, 50% amplitude) so tones start
 * and stop cleanly. Blank notes are silence.
 */
export function sonifyPcm(notes: SonifyNote[]): Uint8Array {
  const totalSamples = Math.round(
    (sonifyDurationMs(notes) / 1000) * SONIFY_SAMPLE_RATE,
  );
  const pcm = new Uint8Array(totalSamples * 2);
  const view = new DataView(pcm.buffer);
  const attackSamples = Math.round(0.005 * SONIFY_SAMPLE_RATE);
  const releaseSamples = Math.round(0.01 * SONIFY_SAMPLE_RATE);
  let offset = 0;
  for (const note of notes) {
    const noteSamples = Math.round((note.durationMs / 1000) * SONIFY_SAMPLE_RATE);
    for (let i = 0; i < noteSamples; i++) {
      const t = i / SONIFY_SAMPLE_RATE;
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
  }
  return pcm;
}

/** Longest sonify PCM chunk handed to the player at once. */
export const SONIFY_PCM_CHUNK_MS = 10000;

/**
  * The walkthrough PCM in bounded chunks, so sonifying a huge file
  * never allocates (or base64-posts to the player) one enormous buffer:
  * 10,000 lines is ~27 minutes of tones, ~150 MB as a single chunk.
  * Concatenating the chunks gives exactly `sonifyPcm(notes)`.
  */
export function* sonifyPcmChunks(
  notes: SonifyNote[],
  maxDurationMs: number = SONIFY_PCM_CHUNK_MS,
): Generator<Uint8Array> {
  const limit =
    Number.isFinite(maxDurationMs) && maxDurationMs > 0
      ? maxDurationMs
      : SONIFY_PCM_CHUNK_MS;
  let batch: SonifyNote[] = [];
  let batchMs = 0;
  for (const note of notes) {
    if (batch.length > 0 && batchMs + note.durationMs > limit) {
      yield sonifyPcm(batch);
      batch = [];
      batchMs = 0;
    }
    batch.push(note);
    batchMs += note.durationMs;
  }
  if (batch.length > 0) {
    yield sonifyPcm(batch);
  }
}

/**
 * Navigation state for one sonified map: the walkthrough tones plus
 * the function list, with a cursor over the functions. "Next function"
 * / "previous function" move the cursor; at either end they return
 * undefined so the handler can say so instead of wrapping around
 * silently.
 */
export class SonifySession {
  readonly notes: SonifyNote[];
  readonly functions: FileFunction[];
  private index = -1;

  constructor(notes: SonifyNote[], functions: FileFunction[]) {
    this.notes = notes;
    this.functions = functions;
  }

  get functionCount(): number {
    return this.functions.length;
  }

  /** The function the cursor is on, if any. */
  current(): FileFunction | undefined {
    return this.index >= 0 ? this.functions[this.index] : undefined;
  }

  /** 0-based position of the cursor, or -1 before the first move. */
  currentIndex(): number {
    return this.index;
  }

  nextFunction(): FileFunction | undefined {
    if (this.index + 1 >= this.functions.length) {
      return undefined;
    }
    this.index += 1;
    return this.functions[this.index];
  }

  prevFunction(): FileFunction | undefined {
    if (this.index - 1 < 0) {
      return undefined;
    }
    this.index -= 1;
    return this.functions[this.index];
  }
}
